-- =====================================================================
-- Guiana Explorer · Ahorro (calculadora de descuentos)
-- Operaciones, puntos, premios, vales y cierre mensual
-- =====================================================================
-- Cómo usarlo: ejecuta PRIMERO supabase/schema.sql y DESPUÉS este archivo,
-- en Supabase > SQL Editor. Se puede volver a ejecutar sin romper nada.
--
-- Cómo funciona:
--  * El comercio (con su usuario) teclea el importe. El SERVIDOR calcula el
--    descuento y la comisión con el acuerdo guardado en "comercios"; la app
--    no puede falsearlos.
--  * El cliente escanea el QR (lleva solo un código corto), ve el ahorro y
--    confirma. Solo las operaciones confirmadas cuentan para la factura.
--  * El cliente no tiene cuenta: su móvil genera un identificador secreto
--    (un UUID) que hace de llave. Los puntos y vales cuelgan de él.
--  * Las tablas NO tienen acceso directo (RLS activado y sin políticas):
--    todo pasa por las funciones de abajo, que comprueban sus propios
--    permisos. Así, volver a ejecutar schema.sql (que borra las políticas)
--    no abre nada.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Parámetros (se cambian con un update, sin tocar la app)
-- ---------------------------------------------------------------------
create table if not exists public.ahorro_config (
  id                   boolean primary key default true check (id),   -- una sola fila
  pts_por_euro         numeric not null default 10,    -- puntos por cada euro ahorrado
  pts_min              int     not null default 0,     -- mínimo de puntos por compra
  bonus_invitacion     int     not null default 100,   -- puntos al que invita, cuando su amigo confirma su primera compra
  min_importe_bonus    numeric not null default 10,    -- ticket mínimo de esa primera compra para que cuente
  max_bonus_mes        int     not null default 10,    -- invitaciones premiadas por persona y mes
  caduca_min           int     not null default 15,    -- minutos de vida de un QR
  max_importe          numeric not null default 1000,  -- ticket máximo
  max_pct              numeric not null default 10,    -- descuento máximo que se puede teclear
  max_ops_dia          int     not null default 5,     -- compras con descuento por cliente y día
  max_ops_comercio_dia int     not null default 2,     -- ... en el mismo comercio
  vale_dias            int     not null default 30     -- caducidad de un vale
);
insert into public.ahorro_config (id) values (true) on conflict (id) do nothing;

-- Primer año gratis: hasta esa fecha la comisión se registra pero no se cobra.
alter table public.comercios add column if not exists gratis_hasta date;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
-- Qué usuario (email + contraseña) maneja qué comercio.
create table if not exists public.comercio_usuarios (
  user_id     uuid not null references auth.users(id) on delete cascade,
  comercio_id uuid not null references public.comercios(id) on delete cascade,
  creado      timestamptz not null default now(),
  primary key (user_id, comercio_id)
);

-- Clientes anónimos. "id" es la llave secreta que guarda su móvil;
-- "ref" es el código público para invitar a amigos.
create table if not exists public.clientes (
  id           uuid primary key,
  ref          text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
  invitado_por uuid references public.clientes(id) on delete set null,
  creado       timestamptz not null default now()
);

create table if not exists public.operaciones (
  id             uuid primary key default gen_random_uuid(),
  codigo         text not null unique,
  comercio_id    uuid not null references public.comercios(id),
  creada_por     uuid references auth.users(id) on delete set null,
  importe        numeric(10,2) not null check (importe > 0),
  pct_descuento  numeric(4,1)  not null check (pct_descuento >= 0 and pct_descuento <= 50),
  descuento      numeric(10,2) not null check (descuento >= 0),
  pct_comision   numeric(4,1)  not null default 0,
  comision_tarifa numeric(10,2) not null default 0,   -- lo que costaría con la tarifa normal
  comision       numeric(10,2) not null default 0,    -- lo que se cobra (0 durante el año gratis)
  tipo           text,
  estado         text not null default 'pendiente' check (estado in ('pendiente','confirmada')),
  creada         timestamptz not null default now(),
  confirmada     timestamptz,
  cliente_id     uuid references public.clientes(id) on delete set null,
  puntos         int not null default 0
);
create index if not exists operaciones_comercio on public.operaciones(comercio_id, confirmada);
create index if not exists operaciones_cliente  on public.operaciones(cliente_id, confirmada);

create table if not exists public.puntos_mov (
  id          bigint generated always as identity primary key,
  cliente_id  uuid not null references public.clientes(id) on delete cascade,
  delta       int  not null,
  motivo      text not null check (motivo in ('compra','invitacion','canje','ajuste')),
  operacion_id uuid references public.operaciones(id) on delete set null,
  creado      timestamptz not null default now()
);
create index if not exists puntos_cliente on public.puntos_mov(cliente_id);

-- Regalos que aportan los comercios (por ejemplo al pagar su comisión en especie).
create table if not exists public.premios (
  id          uuid primary key default gen_random_uuid(),
  comercio_id uuid not null references public.comercios(id) on delete cascade,
  nombre      text not null,
  puntos      int  not null check (puntos > 0),
  valor       numeric(8,2),
  stock       int,                       -- null = sin límite
  activo      boolean not null default true,
  creado      timestamptz not null default now()
);

create table if not exists public.canjes (
  id          uuid primary key default gen_random_uuid(),
  codigo      text not null unique,
  cliente_id  uuid not null references public.clientes(id) on delete cascade,
  premio_id   uuid not null references public.premios(id),
  puntos      int  not null,
  creado      timestamptz not null default now(),
  caduca      timestamptz not null,
  usado       timestamptz
);
create index if not exists canjes_cliente on public.canjes(cliente_id);

-- Cerradas: nadie entra a las tablas directamente.
alter table public.ahorro_config     enable row level security;
alter table public.comercio_usuarios enable row level security;
alter table public.clientes          enable row level security;
alter table public.operaciones       enable row level security;
alter table public.puntos_mov        enable row level security;
alter table public.premios           enable row level security;
alter table public.canjes            enable row level security;
revoke all on public.ahorro_config, public.comercio_usuarios, public.clientes, public.operaciones,
              public.puntos_mov, public.premios, public.canjes from anon, authenticated;

-- ---------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------
-- Código aleatorio sin caracteres que se confunden (0/o, 1/l/i).
create or replace function public.ahorro_cod(n int, alfabeto text) returns text
language plpgsql volatile set search_path = public as $$
declare b bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex'); s text := ''; i int;
begin
  for i in 0..least(n, 16) - 1 loop
    s := s || substr(alfabeto, 1 + (get_byte(b, i) % length(alfabeto)), 1);
  end loop;
  return s;
end $$;

create or replace function public.mi_comercio() returns uuid
language sql stable security definer set search_path = public as $$
  select comercio_id from public.comercio_usuarios where user_id = auth.uid() order by creado limit 1
$$;

create or replace function public.ahorro_saldo(p_cliente uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(delta), 0)::int from public.puntos_mov where cliente_id = p_cliente
$$;

-- Asegura que el cliente existe. Solo al crearlo puede quedar invitado por alguien.
create or replace function public.ahorro_cliente(p_cliente uuid, p_ref text default null) returns public.clientes
language plpgsql security definer set search_path = public as $$
declare cl public.clientes; inv uuid;
begin
  select * into cl from public.clientes where id = p_cliente;
  if found then return cl; end if;
  if p_ref is not null and length(p_ref) between 4 and 16 then
    select id into inv from public.clientes where ref = lower(p_ref);
  end if;
  insert into public.clientes (id, invitado_por) values (p_cliente, inv)
  on conflict (id) do nothing;
  select * into cl from public.clientes where id = p_cliente;
  return cl;
end $$;

-- ---------------------------------------------------------------------
-- Comercio: quién soy, nueva venta, canjear vales, resumen del mes
-- ---------------------------------------------------------------------
create or replace function public.comercio_info() returns json
language plpgsql stable security definer set search_path = public as $$
declare c public.comercios; cid uuid := public.mi_comercio();
begin
  if auth.uid() is null or cid is null then return json_build_object('ok', false, 'error', 'sin_comercio'); end if;
  select * into c from public.comercios where id = cid;
  return json_build_object('ok', true, 'id', c.id, 'nombre', c.nombre, 'activo', c.estado = 'activo',
    'descuento_pct', c.descuento_pct, 'comision_pct', c.comision_pct, 'gratis_hasta', c.gratis_hasta,
    'max_pct', (select max_pct from public.ahorro_config));
end $$;

create or replace function public.op_crear(p_importe numeric, p_pct numeric default null, p_tipo text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  cfg public.ahorro_config; c public.comercios; cid uuid := public.mi_comercio();
  imp numeric; pct numeric; dsc numeric; com_t numeric; com numeric; op public.operaciones; cod text;
begin
  if auth.uid() is null or cid is null then return json_build_object('ok', false, 'error', 'sin_comercio'); end if;
  select * into cfg from public.ahorro_config;
  select * into c from public.comercios where id = cid;
  if c.estado <> 'activo' then return json_build_object('ok', false, 'error', 'comercio_inactivo'); end if;
  imp := round(p_importe, 2);
  if imp is null or imp <= 0 or imp > cfg.max_importe then return json_build_object('ok', false, 'error', 'importe'); end if;
  pct := round(coalesce(p_pct, c.descuento_pct, 0), 1);
  if pct < 0 or pct > cfg.max_pct then return json_build_object('ok', false, 'error', 'descuento'); end if;
  if (select count(*) from public.operaciones where comercio_id = cid and creada > now() - interval '1 hour') >= 120 then
    return json_build_object('ok', false, 'error', 'demasiadas');
  end if;
  dsc   := round(imp * pct / 100, 2);
  com_t := round(imp * coalesce(c.comision_pct, 0) / 100, 2);
  com   := case when c.gratis_hasta is not null and current_date <= c.gratis_hasta then 0 else com_t end;
  loop
    cod := public.ahorro_cod(8, 'abcdefghjkmnpqrstuvwxyz23456789');
    begin
      insert into public.operaciones (codigo, comercio_id, creada_por, importe, pct_descuento, descuento,
                                      pct_comision, comision_tarifa, comision, tipo)
      values (cod, cid, auth.uid(), imp, pct, dsc, coalesce(c.comision_pct, 0), com_t, com, left(p_tipo, 20))
      returning * into op;
      exit;
    exception when unique_violation then null;
    end;
  end loop;
  return json_build_object('ok', true, 'codigo', op.codigo, 'importe', op.importe, 'pct', op.pct_descuento,
    'descuento', op.descuento, 'pagar', op.importe - op.descuento,
    'caduca', op.creada + make_interval(mins => cfg.caduca_min));
end $$;

create or replace function public.usar_vale(p_codigo text) returns json
language plpgsql security definer set search_path = public as $$
declare cv public.canjes; p public.premios; cid uuid := public.mi_comercio();
begin
  if auth.uid() is null or cid is null then return json_build_object('ok', false, 'error', 'sin_comercio'); end if;
  select * into cv from public.canjes where codigo = upper(trim(p_codigo)) for update;
  if not found then return json_build_object('ok', false, 'error', 'no_existe'); end if;
  select * into p from public.premios where id = cv.premio_id;
  if p.comercio_id <> cid then return json_build_object('ok', false, 'error', 'otro_comercio'); end if;
  if cv.usado is not null then return json_build_object('ok', false, 'error', 'ya_usado'); end if;
  if cv.caduca < now() then return json_build_object('ok', false, 'error', 'caducado'); end if;
  update public.canjes set usado = now() where id = cv.id;
  return json_build_object('ok', true, 'premio', p.nombre);
end $$;

-- Resumen de un mes del comercio (por defecto, el mes actual).
create or replace function public.cierre_mes(p_mes date default null) returns json
language plpgsql stable security definer set search_path = public as $$
declare
  cid uuid := public.mi_comercio(); c public.comercios;
  ini timestamptz; fin timestamptz; mes date := date_trunc('month', coalesce(p_mes, current_date))::date;
  r record; sem json; nuevos int;
begin
  if auth.uid() is null or cid is null then return json_build_object('ok', false, 'error', 'sin_comercio'); end if;
  select * into c from public.comercios where id = cid;
  ini := mes::timestamp at time zone 'Europe/Madrid';
  fin := (mes + interval '1 month')::timestamp at time zone 'Europe/Madrid';
  select count(*) n, coalesce(sum(importe), 0) ventas, coalesce(sum(descuento), 0) descuentos,
         coalesce(sum(comision), 0) comision, coalesce(sum(comision_tarifa), 0) tarifa,
         count(distinct cliente_id) clientes
    into r
    from public.operaciones where comercio_id = cid and estado = 'confirmada' and confirmada >= ini and confirmada < fin;
  select count(*) into nuevos from (
    select cliente_id, min(confirmada) primera from public.operaciones
     where comercio_id = cid and estado = 'confirmada' and cliente_id is not null group by cliente_id
  ) t where primera >= ini and primera < fin;
  select json_agg(coalesce(s.ventas, 0) order by g.semana) into sem
    from generate_series(1, 5) g(semana)
    left join (
      select (floor((extract(day from confirmada at time zone 'Europe/Madrid') - 1) / 7) + 1)::int semana, sum(importe) ventas
        from public.operaciones where comercio_id = cid and estado = 'confirmada' and confirmada >= ini and confirmada < fin
       group by 1
    ) s on s.semana = g.semana;
  return json_build_object('ok', true, 'comercio', c.nombre, 'mes', mes, 'operaciones', r.n, 'ventas', r.ventas,
    'descuentos', r.descuentos, 'comision_cobrar', r.comision, 'comision_tarifa', r.tarifa,
    'clientes', r.clientes, 'clientes_nuevos', nuevos, 'semanas', sem, 'gratis_hasta', c.gratis_hasta,
    'ventas_por_euro', case when r.tarifa > 0 then round(r.ventas / r.tarifa, 1) end);
end $$;

-- ---------------------------------------------------------------------
-- Cliente (sin cuenta): ver una operación, confirmarla, mi ahorro, premios
-- ---------------------------------------------------------------------
create or replace function public.ahorro_puntos(p_descuento numeric) returns int
language sql stable security definer set search_path = public as $$
  select greatest(pts_min, round(p_descuento * pts_por_euro))::int from public.ahorro_config
$$;

create or replace function public.op_ver(p_codigo text) returns json
language plpgsql stable security definer set search_path = public as $$
declare o public.operaciones; c public.comercios; cfg public.ahorro_config;
begin
  select * into o from public.operaciones where codigo = lower(trim(p_codigo));
  if not found then return json_build_object('ok', false, 'error', 'no_existe'); end if;
  select * into c from public.comercios where id = o.comercio_id;
  select * into cfg from public.ahorro_config;
  return json_build_object('ok', true, 'comercio', c.nombre, 'importe', o.importe, 'pct', o.pct_descuento,
    'descuento', o.descuento, 'pagar', o.importe - o.descuento, 'estado', o.estado,
    'caducada', o.estado = 'pendiente' and o.creada + make_interval(mins => cfg.caduca_min) < now(),
    'puntos', public.ahorro_puntos(o.descuento));
end $$;

create or replace function public.op_confirmar(p_codigo text, p_cliente uuid, p_ref text default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  cfg public.ahorro_config; o public.operaciones; cl public.clientes; c public.comercios;
  hoy timestamptz := date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';
  pts int; primera boolean;
begin
  if p_cliente is null then return json_build_object('ok', false, 'error', 'cliente'); end if;
  select * into cfg from public.ahorro_config;
  select * into o from public.operaciones where codigo = lower(trim(p_codigo)) for update;
  if not found then return json_build_object('ok', false, 'error', 'no_existe'); end if;
  if o.estado = 'confirmada' then
    return json_build_object('ok', false, 'error', case when o.cliente_id = p_cliente then 'ya_confirmada_por_ti' else 'ya_confirmada' end);
  end if;
  if o.creada + make_interval(mins => cfg.caduca_min) < now() then return json_build_object('ok', false, 'error', 'caducada'); end if;

  cl := public.ahorro_cliente(p_cliente, p_ref);
  -- Un cliente nuevo no puede invitarse a sí mismo: el invitador es siempre otro cliente ya existente.
  if (select count(*) from public.operaciones where cliente_id = cl.id and confirmada >= hoy) >= cfg.max_ops_dia then
    return json_build_object('ok', false, 'error', 'limite_dia');
  end if;
  if (select count(*) from public.operaciones where cliente_id = cl.id and comercio_id = o.comercio_id and confirmada >= hoy) >= cfg.max_ops_comercio_dia then
    return json_build_object('ok', false, 'error', 'limite_comercio');
  end if;

  primera := not exists (select 1 from public.operaciones where cliente_id = cl.id and estado = 'confirmada');
  pts := public.ahorro_puntos(o.descuento);
  update public.operaciones set estado = 'confirmada', confirmada = now(), cliente_id = cl.id, puntos = pts where id = o.id;
  if pts > 0 then
    insert into public.puntos_mov (cliente_id, delta, motivo, operacion_id) values (cl.id, pts, 'compra', o.id);
  end if;
  -- Bonus al que invitó: cuando su amigo confirma su primera compra (de un mínimo) y sin pasarse del tope mensual.
  if primera and cl.invitado_por is not null and o.importe >= cfg.min_importe_bonus
     and (select count(*) from public.puntos_mov where cliente_id = cl.invitado_por and motivo = 'invitacion'
            and creado > now() - interval '30 days') < cfg.max_bonus_mes then
    insert into public.puntos_mov (cliente_id, delta, motivo, operacion_id) values (cl.invitado_por, cfg.bonus_invitacion, 'invitacion', o.id);
  end if;
  select * into c from public.comercios where id = o.comercio_id;
  return json_build_object('ok', true, 'comercio', c.nombre, 'importe', o.importe, 'ahorro', o.descuento,
    'puntos_ganados', pts, 'saldo', public.ahorro_saldo(cl.id),
    'ahorro_total', (select coalesce(sum(descuento), 0) from public.operaciones where cliente_id = cl.id and estado = 'confirmada'));
end $$;

create or replace function public.cliente_resumen(p_cliente uuid, p_ref text default null) returns json
language plpgsql security definer set search_path = public as $$
declare cl public.clientes;
begin
  if p_cliente is null then return json_build_object('ok', false, 'error', 'cliente'); end if;
  cl := public.ahorro_cliente(p_cliente, p_ref);
  return json_build_object('ok', true, 'ref', cl.ref,
    'ahorro_total', (select coalesce(sum(descuento), 0) from public.operaciones where cliente_id = cl.id and estado = 'confirmada'),
    'puntos', public.ahorro_saldo(cl.id),
    'amigos', (select count(*) from public.puntos_mov where cliente_id = cl.id and motivo = 'invitacion'),
    'ops', coalesce((select json_agg(x order by x.t desc) from (
        select c.nombre comercio, o.descuento ahorro, o.confirmada t
          from public.operaciones o join public.comercios c on c.id = o.comercio_id
         where o.cliente_id = cl.id and o.estado = 'confirmada' order by o.confirmada desc limit 10) x), '[]'::json),
    'vales', coalesce((select json_agg(x order by x.t desc) from (
        select v.codigo, p.nombre premio, c.nombre comercio, v.caduca, v.usado, v.creado t
          from public.canjes v join public.premios p on p.id = v.premio_id join public.comercios c on c.id = p.comercio_id
         where v.cliente_id = cl.id order by v.creado desc limit 20) x), '[]'::json));
end $$;

create or replace function public.premios_lista() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.puntos), '[]'::json) from (
    select p.id, p.nombre, p.puntos, c.nombre comercio
      from public.premios p join public.comercios c on c.id = p.comercio_id
     where p.activo and (p.stock is null or p.stock > 0) and c.estado = 'activo' and c.publicado) x
$$;

create or replace function public.canjear(p_cliente uuid, p_premio uuid) returns json
language plpgsql security definer set search_path = public as $$
declare cfg public.ahorro_config; cl public.clientes; p public.premios; c public.comercios; cod text; cv public.canjes; saldo int;
begin
  select * into cfg from public.ahorro_config;
  select * into cl from public.clientes where id = p_cliente for update;     -- bloquea al cliente: sin gastar dos veces
  if not found then return json_build_object('ok', false, 'error', 'cliente'); end if;
  select * into p from public.premios where id = p_premio and activo for update;
  if not found then return json_build_object('ok', false, 'error', 'premio'); end if;
  select * into c from public.comercios where id = p.comercio_id;
  if c.estado <> 'activo' then return json_build_object('ok', false, 'error', 'premio'); end if;
  if p.stock is not null and p.stock <= 0 then return json_build_object('ok', false, 'error', 'agotado'); end if;
  saldo := public.ahorro_saldo(cl.id);
  if saldo < p.puntos then return json_build_object('ok', false, 'error', 'puntos', 'faltan', p.puntos - saldo); end if;
  loop
    cod := public.ahorro_cod(6, 'ABCDEFGHJKMNPQRSTUVWXYZ23456789');
    begin
      insert into public.canjes (codigo, cliente_id, premio_id, puntos, caduca)
      values (cod, cl.id, p.id, p.puntos, now() + make_interval(days => cfg.vale_dias)) returning * into cv;
      exit;
    exception when unique_violation then null;
    end;
  end loop;
  insert into public.puntos_mov (cliente_id, delta, motivo) values (cl.id, -p.puntos, 'canje');
  if p.stock is not null then update public.premios set stock = stock - 1 where id = p.id; end if;
  return json_build_object('ok', true, 'codigo', cv.codigo, 'premio', p.nombre, 'comercio', c.nombre,
    'caduca', cv.caduca, 'saldo', saldo - p.puntos);
end $$;

-- ---------------------------------------------------------------------
-- Administración: a quién se factura y cómo se da acceso a un comercio
-- ---------------------------------------------------------------------
-- Base de la factura mensual: una fila por comercio.
create or replace function public.cierre_admin(p_mes date default null) returns json
language plpgsql stable security definer set search_path = public as $$
declare mes date := date_trunc('month', coalesce(p_mes, current_date))::date; ini timestamptz; fin timestamptz;
begin
  if public.mi_rol() <> 'admin' then return json_build_object('ok', false, 'error', 'permiso'); end if;
  ini := mes::timestamp at time zone 'Europe/Madrid';
  fin := (mes + interval '1 month')::timestamp at time zone 'Europe/Madrid';
  return json_build_object('ok', true, 'mes', mes, 'comercios', coalesce((select json_agg(x order by x.nombre) from (
    select c.id, c.nombre, c.destino_id, c.email, c.gratis_hasta, count(o.id) operaciones,
           coalesce(sum(o.importe), 0) ventas, coalesce(sum(o.comision), 0) comision_cobrar,
           coalesce(sum(o.comision_tarifa), 0) comision_tarifa
      from public.comercios c
      join public.operaciones o on o.comercio_id = c.id and o.estado = 'confirmada' and o.confirmada >= ini and o.confirmada < fin
     group by c.id) x), '[]'::json));
end $$;

-- El equipo del destino da acceso a un comercio: el usuario debe haberse registrado antes (email + contraseña).
create or replace function public.vincular_usuario_comercio(p_comercio uuid, p_email text) returns json
language plpgsql security definer set search_path = public as $$
declare c public.comercios; u uuid;
begin
  select * into c from public.comercios where id = p_comercio;
  if not found then return json_build_object('ok', false, 'error', 'comercio'); end if;
  if not public.puedo_editar(c.destino_id) then return json_build_object('ok', false, 'error', 'permiso'); end if;
  select id into u from public.perfiles where lower(email) = lower(trim(p_email));
  if u is null then return json_build_object('ok', false, 'error', 'sin_usuario'); end if;
  insert into public.comercio_usuarios (user_id, comercio_id) values (u, c.id) on conflict do nothing;
  return json_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
-- Permisos de ejecución (cada función comprueba además los suyos dentro)
-- ---------------------------------------------------------------------
revoke execute on function
  public.ahorro_cod(int, text), public.mi_comercio(), public.ahorro_saldo(uuid), public.ahorro_cliente(uuid, text),
  public.comercio_info(), public.op_crear(numeric, numeric, text), public.usar_vale(text), public.cierre_mes(date),
  public.ahorro_puntos(numeric), public.op_ver(text), public.op_confirmar(text, uuid, text),
  public.cliente_resumen(uuid, text), public.premios_lista(), public.canjear(uuid, uuid),
  public.cierre_admin(date), public.vincular_usuario_comercio(uuid, text)
from public, anon, authenticated;

grant execute on function
  public.op_ver(text), public.op_confirmar(text, uuid, text), public.cliente_resumen(uuid, text),
  public.premios_lista(), public.canjear(uuid, uuid)
to anon, authenticated;

grant execute on function
  public.mi_comercio(), public.comercio_info(), public.op_crear(numeric, numeric, text), public.usar_vale(text),
  public.cierre_mes(date), public.cierre_admin(date), public.vincular_usuario_comercio(uuid, text)
to authenticated;

-- ---------------------------------------------------------------------
-- Dar acceso a un comercio (también se puede hacer desde el panel, en la ficha del comercio):
--   1. El dueño se registra en el panel con su email y contraseña (queda "pendiente", no ve nada del panel).
--   2. select public.vincular_usuario_comercio('<id del comercio>', 'email@del.comercio');
-- Primer año gratis para un comercio:
--   update public.comercios set gratis_hasta = current_date + 365 where id = '<id del comercio>';
-- Añadir un regalo al catálogo de premios:
--   insert into public.premios (comercio_id, nombre, puntos, valor) values ('<id del comercio>', 'Menú del día', 150, 12);
-- ---------------------------------------------------------------------
