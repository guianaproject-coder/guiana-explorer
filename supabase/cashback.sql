-- =====================================================================
-- Guiana Explorer · Cashback (sistema base)
-- QR del ciclista, modo prestador, confirmación y liquidación mensual
-- =====================================================================
-- Cómo usarlo: ejecuta PRIMERO supabase/schema.sql y DESPUÉS este archivo,
-- en Supabase > SQL Editor. Se puede volver a ejecutar sin romper nada.
--
-- Principios (ver docs/CASHBACK.md):
--  * Guiana no toca el dinero. El prestador cobra con su TPV, efectivo o
--    Bizum. La app solo registra el importe y aplica el descuento.
--  * El ciclista enseña SU QR. Se genera en el móvil, sin cobertura, con un
--    código que cambia cada minuto (firmado con la llave secreta del móvil).
--  * El prestador escanea, teclea el importe y el servidor calcula
--    descuento, aportación a senderos, aportación a la plataforma y tokens
--    con el acuerdo guardado en "comercios". La app no puede falsearlos.
--  * El ciclista confirma en su móvil. Solo lo confirmado cuenta.
--  * Los tokens son un registro de lo aportado a los senderos: no valen
--    dinero, no se transfieren y no se canjean. Valen un año y se prorrogan
--    otro año cada vez que el ciclista vuelve a consumir en la red.
--  * Cada mes se liquida con una factura al prestador por su aportación
--    (senderos + plataforma). El adeudo SEPA llegará después.
--  * Las tablas están cerradas (RLS activado y sin políticas): todo pasa por
--    las funciones de abajo, que comprueban sus propios permisos.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Parámetros (se cambian con un update, sin tocar la app)
-- ---------------------------------------------------------------------
create table if not exists public.cb_config (
  id                   boolean primary key default true check (id),   -- una sola fila
  fase                 text    not null default 'pruebas' check (fase in ('pruebas','piloto')),
  qr_validez_min       int     not null default 10,    -- minutos que vale un código del QR del ciclista
  confirmar_min        int     not null default 15,    -- minutos que tiene el ciclista para confirmar
  max_importe          numeric not null default 1000,  -- ticket máximo
  max_pct_usuario      numeric not null default 10,    -- descuento máximo que puede poner el prestador
  max_ops_dia          int     not null default 6,     -- compras por ciclista y día (pendientes + confirmadas)
  max_ops_prestador_dia int    not null default 3,     -- ... en el mismo prestador
  max_fallos_hora      int     not null default 30,    -- QR erróneos por prestador y hora antes de bloquear
  tokens_por_euro      numeric not null default 100,   -- tokens por cada euro aportado a los senderos
  vigencia_dias        int     not null default 365,   -- vida de los tokens desde el último consumo
  iva_pct              numeric not null default 21     -- IVA de la factura (a confirmar con la gestoría)
);
insert into public.cb_config (id) values (true) on conflict (id) do nothing;

-- Reparto del acuerdo con cada prestador. descuento_pct (ya existía) es la parte del ciclista.
alter table public.comercios add column if not exists pct_senderos   numeric not null default 1;
alter table public.comercios add column if not exists pct_plataforma numeric not null default 1;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
-- Qué usuario (email + contraseña) maneja qué prestador.
create table if not exists public.cb_prestador_usuarios (
  user_id     uuid not null references auth.users(id) on delete cascade,
  comercio_id uuid not null references public.comercios(id) on delete cascade,
  creado      timestamptz not null default now(),
  primary key (user_id, comercio_id)
);

-- Ciclistas sin cuenta: "secreto" es la llave que guarda su móvil (nunca sale
-- en el QR). "ref" es su identificador público: los 8 primeros caracteres del
-- SHA-256 del secreto, así el móvil lo conoce sin preguntar al servidor.
create table if not exists public.cb_ciclistas (
  id               uuid primary key default gen_random_uuid(),
  secreto          uuid not null unique,
  ref              text not null unique,
  tokens           int  not null default 0,          -- tokens vigentes (si no han caducado)
  tokens_caducados int  not null default 0,
  ultimo_consumo   timestamptz,
  creado           timestamptz not null default now()
);

create table if not exists public.cb_operaciones (
  id               uuid primary key default gen_random_uuid(),
  codigo           text not null unique,              -- corto, para hablar de ella
  comercio_id      uuid not null references public.comercios(id),
  ciclista_id      uuid not null references public.cb_ciclistas(id) on delete cascade,
  creada_por       uuid references auth.users(id) on delete set null,
  qr_ventana       bigint not null,                   -- minuto del código del QR que se escaneó
  importe          numeric(10,2) not null check (importe > 0),
  pct_usuario      numeric(4,1)  not null check (pct_usuario >= 0 and pct_usuario <= 50),
  descuento        numeric(10,2) not null check (descuento >= 0),
  pct_senderos     numeric(4,1)  not null default 0,
  aport_senderos   numeric(10,2) not null default 0,
  pct_plataforma   numeric(4,1)  not null default 0,
  aport_plataforma numeric(10,2) not null default 0,
  tokens           int not null default 0,
  estado           text not null default 'pendiente'
                   check (estado in ('pendiente','confirmada','rechazada','caducada','anulada')),
  motivo           text,                              -- por qué la rechazó el ciclista
  creada           timestamptz not null default now(),
  resuelta         timestamptz
);
create index if not exists cb_ops_comercio on public.cb_operaciones(comercio_id, creada);
create index if not exists cb_ops_ciclista on public.cb_operaciones(ciclista_id, creada);
create index if not exists cb_ops_pendientes on public.cb_operaciones(creada) where estado = 'pendiente';

-- Foto fija de cada liquidación emitida (la factura no cambia aunque cambien los datos).
create table if not exists public.cb_liquidaciones (
  comercio_id      uuid not null references public.comercios(id) on delete cascade,
  mes              date not null,                     -- primer día del mes
  operaciones      int not null,
  importe          numeric(12,2) not null,
  descuentos       numeric(12,2) not null,
  aport_senderos   numeric(12,2) not null,
  aport_plataforma numeric(12,2) not null,
  base             numeric(12,2) not null,
  iva              numeric(12,2) not null,
  total            numeric(12,2) not null,
  factura          text not null,
  estado           text not null default 'emitida' check (estado in ('emitida','cobrada')),
  emitida          timestamptz not null default now(),
  emitida_por      uuid references auth.users(id) on delete set null,
  cobrada          timestamptz,
  primary key (comercio_id, mes)
);

-- QR erróneos (para frenar a quien pruebe códigos al azar).
create table if not exists public.cb_fallos (
  id          bigint generated always as identity primary key,
  comercio_id uuid not null,
  creado      timestamptz not null default now()
);
create index if not exists cb_fallos_comercio on public.cb_fallos(comercio_id, creado);

-- Cerradas: nadie entra a las tablas directamente.
alter table public.cb_config             enable row level security;
alter table public.cb_prestador_usuarios enable row level security;
alter table public.cb_ciclistas          enable row level security;
alter table public.cb_operaciones        enable row level security;
alter table public.cb_liquidaciones      enable row level security;
alter table public.cb_fallos             enable row level security;
revoke all on public.cb_config, public.cb_prestador_usuarios, public.cb_ciclistas, public.cb_operaciones,
              public.cb_liquidaciones, public.cb_fallos from anon, authenticated;

-- ---------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------
create or replace function public.cb_cod(n int) returns text
language plpgsql volatile set search_path = public as $$
declare a text := 'abcdefghjkmnpqrstuvwxyz23456789'; b bytea := extensions.gen_random_bytes(n); s text := ''; i int;
begin
  for i in 0..n - 1 loop s := s || substr(a, 1 + (get_byte(b, i) % length(a)), 1); end loop;
  return s;
end $$;

create or replace function public.cb_ref(p_secreto uuid) returns text
language sql immutable set search_path = public as $$
  select left(encode(extensions.digest(lower(p_secreto::text), 'sha256'), 'hex'), 8)
$$;

-- Código de 6 cifras del QR para un minuto ("ventana") dado. El móvil calcula lo mismo.
create or replace function public.cb_codigo_qr(p_secreto uuid, p_ref text, p_ventana bigint) returns text
language plpgsql immutable set search_path = public as $$
declare h bytea := extensions.hmac(p_ref || ':' || p_ventana::text, lower(p_secreto::text), 'sha256');
begin
  return lpad((((get_byte(h,0)::bigint << 24) | (get_byte(h,1)::bigint << 16) | (get_byte(h,2)::bigint << 8) | get_byte(h,3)::bigint) % 1000000)::text, 6, '0');
end $$;

-- Primer día del mes en hora de Madrid, y sus límites como instantes.
create or replace function public.cb_mes(p_mes date) returns date
language sql stable as $$
  select date_trunc('month', coalesce(p_mes, (now() at time zone 'Europe/Madrid')::date))::date
$$;

create or replace function public.cb_mi_prestador() returns uuid
language sql stable security definer set search_path = public as $$
  select comercio_id from public.cb_prestador_usuarios where user_id = auth.uid() order by creado limit 1
$$;

-- Puede ver y cerrar la liquidación de un destino: admin, o coordinador de ese destino.
create or replace function public.cb_puedo_liquidar(p_destino text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.mi_rol() = 'admin' or (public.mi_rol() = 'coordinador' and public.puedo_editar(p_destino))
$$;

-- Las operaciones pendientes que han pasado de plazo pasan a caducadas.
create or replace function public.cb_caducar() returns void
language sql security definer set search_path = public as $$
  update public.cb_operaciones set estado = 'caducada', resuelta = now()
   where estado = 'pendiente'
     and creada < now() - make_interval(mins => (select confirmar_min from public.cb_config));
$$;

create or replace function public.cb_op_json(o public.cb_operaciones) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', o.id, 'codigo', o.codigo, 'prestador', c.nombre, 'prestador_id', o.comercio_id,
    'importe', o.importe, 'pct_usuario', o.pct_usuario, 'descuento', o.descuento, 'pagar', o.importe - o.descuento,
    'pct_senderos', o.pct_senderos, 'aport_senderos', o.aport_senderos,
    'pct_plataforma', o.pct_plataforma, 'aport_plataforma', o.aport_plataforma,
    'tokens', o.tokens, 'estado', o.estado, 'motivo', o.motivo, 'creada', o.creada, 'resuelta', o.resuelta,
    'caduca', o.creada + make_interval(mins => (select confirmar_min from public.cb_config)))
    from public.comercios c where c.id = o.comercio_id
$$;

-- ---------------------------------------------------------------------
-- Ciclista (sin cuenta, con la llave de su móvil)
-- ---------------------------------------------------------------------
-- Alta (o recuperación) del ciclista. Hace falta una vez con cobertura antes de
-- que su QR funcione; la app la hace sola al abrir la pestaña.
create or replace function public.cb_alta(p_secreto uuid) returns json
language plpgsql security definer set search_path = public as $$
declare cl public.cb_ciclistas;
begin
  if p_secreto is null then return json_build_object('ok', false, 'error', 'ciclista'); end if;
  insert into public.cb_ciclistas (secreto, ref) values (p_secreto, public.cb_ref(p_secreto))
  on conflict (secreto) do nothing;
  select * into cl from public.cb_ciclistas where secreto = p_secreto;
  return json_build_object('ok', true, 'ref', cl.ref, 'fase', (select fase from public.cb_config));
end $$;

create or replace function public.cb_resumen(p_secreto uuid) returns json
language plpgsql security definer set search_path = public as $$
declare cl public.cb_ciclistas; cfg public.cb_config; vence timestamptz; vig boolean;
begin
  select * into cl from public.cb_ciclistas where secreto = p_secreto;
  if not found then return json_build_object('ok', false, 'error', 'ciclista'); end if;
  perform public.cb_caducar();
  select * into cfg from public.cb_config;
  vence := cl.ultimo_consumo + make_interval(days => cfg.vigencia_dias);
  vig := vence is not null and vence >= now();
  return json_build_object('ok', true, 'ref', cl.ref, 'fase', cfg.fase,
    'tokens', case when vig then cl.tokens else 0 end,
    'tokens_caducados', cl.tokens_caducados + case when vig then 0 else cl.tokens end,
    'vence', case when vig then vence end,
    'ahorro_total', (select coalesce(sum(descuento), 0) from public.cb_operaciones where ciclista_id = cl.id and estado = 'confirmada'),
    'aportado_senderos', (select coalesce(sum(aport_senderos), 0) from public.cb_operaciones where ciclista_id = cl.id and estado = 'confirmada'),
    'compras', (select count(*) from public.cb_operaciones where ciclista_id = cl.id and estado = 'confirmada'),
    'pendientes', coalesce((select json_agg(public.cb_op_json(o) order by o.creada) from public.cb_operaciones o
                             where o.ciclista_id = cl.id and o.estado = 'pendiente'), '[]'::json),
    'ops', coalesce((select json_agg(public.cb_op_json(x) order by x.creada desc) from (
                       select * from public.cb_operaciones where ciclista_id = cl.id and estado <> 'pendiente'
                        order by creada desc limit 20) x), '[]'::json));
end $$;

-- El ciclista confirma (p_ok = true) o rechaza una operación pendiente suya.
create or replace function public.cb_responder(p_secreto uuid, p_op uuid, p_ok boolean, p_motivo text default null) returns json
language plpgsql security definer set search_path = public as $$
declare cl public.cb_ciclistas; o public.cb_operaciones; cfg public.cb_config;
begin
  select * into cl from public.cb_ciclistas where secreto = p_secreto for update;
  if not found then return json_build_object('ok', false, 'error', 'ciclista'); end if;
  perform public.cb_caducar();
  select * into cfg from public.cb_config;
  select * into o from public.cb_operaciones where id = p_op and ciclista_id = cl.id for update;
  if not found then return json_build_object('ok', false, 'error', 'no_existe'); end if;
  if o.estado <> 'pendiente' then return json_build_object('ok', false, 'error', o.estado, 'op', public.cb_op_json(o)); end if;
  if p_ok then
    update public.cb_operaciones set estado = 'confirmada', resuelta = now() where id = o.id returning * into o;
    -- Tokens: si los anteriores ya habían caducado, pasan a caducados; este consumo prorroga todo un año.
    update public.cb_ciclistas set
      tokens_caducados = tokens_caducados + case when ultimo_consumo is not null
                           and ultimo_consumo + make_interval(days => cfg.vigencia_dias) < now() then tokens else 0 end,
      tokens = case when ultimo_consumo is not null
                 and ultimo_consumo + make_interval(days => cfg.vigencia_dias) < now() then 0 else tokens end + o.tokens,
      ultimo_consumo = now()
     where id = cl.id;
  else
    update public.cb_operaciones set estado = 'rechazada', resuelta = now(),
           motivo = left(coalesce(nullif(trim(p_motivo), ''), 'importe'), 40)
     where id = o.id returning * into o;
  end if;
  return json_build_object('ok', true, 'op', public.cb_op_json(o));
end $$;

-- ---------------------------------------------------------------------
-- Prestador (con usuario y contraseña)
-- ---------------------------------------------------------------------
create or replace function public.cb_prestador_info() returns json
language plpgsql stable security definer set search_path = public as $$
declare c public.comercios; cid uuid := public.cb_mi_prestador(); cfg public.cb_config;
begin
  if auth.uid() is null or cid is null then return json_build_object('ok', false, 'error', 'sin_prestador'); end if;
  select * into c from public.comercios where id = cid;
  select * into cfg from public.cb_config;
  return json_build_object('ok', true, 'id', c.id, 'nombre', c.nombre, 'activo', c.estado = 'activo', 'fase', cfg.fase,
    'pct_usuario', coalesce(c.descuento_pct, 0), 'pct_senderos', c.pct_senderos, 'pct_plataforma', c.pct_plataforma,
    'max_pct', cfg.max_pct_usuario, 'max_importe', cfg.max_importe, 'confirmar_min', cfg.confirmar_min);
end $$;

-- Registra una venta con el QR del ciclista. p_pct = descuento de esta venta (null = el del acuerdo).
create or replace function public.cb_registrar(p_qr text, p_importe numeric, p_pct numeric default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  cfg public.cb_config; c public.comercios; cid uuid := public.cb_mi_prestador(); cl public.cb_ciclistas;
  m text[]; ref text; cod text; w bigint; w0 bigint; vent bigint; imp numeric; pct numeric; hoy timestamptz;
  o public.cb_operaciones; k text;
begin
  if auth.uid() is null or cid is null then return json_build_object('ok', false, 'error', 'sin_prestador'); end if;
  select * into cfg from public.cb_config;
  select * into c from public.comercios where id = cid;
  if c.estado <> 'activo' then return json_build_object('ok', false, 'error', 'prestador_inactivo'); end if;
  if (select count(*) from public.cb_fallos where comercio_id = cid and creado > now() - interval '1 hour') >= cfg.max_fallos_hora then
    return json_build_object('ok', false, 'error', 'bloqueado');
  end if;
  -- El QR lleva "ref-código" (dentro de un enlace o tecleado a mano).
  m := regexp_match(lower(coalesce(substring(p_qr from 'c=([^&]*)'), p_qr, '')), '([0-9a-f]{8})[^0-9a-f]*([0-9]{3})[^0-9]?([0-9]{3})');
  if m is null then return json_build_object('ok', false, 'error', 'qr_invalido'); end if;
  ref := m[1]; cod := m[2] || m[3];
  select * into cl from public.cb_ciclistas where cb_ciclistas.ref = m[1];
  if not found then
    insert into public.cb_fallos (comercio_id) values (cid);
    return json_build_object('ok', false, 'error', 'ciclista_desconocido');
  end if;
  w0 := floor(extract(epoch from now()) / 60);
  for w in reverse (w0 + 1)..(w0 - cfg.qr_validez_min) loop
    if public.cb_codigo_qr(cl.secreto, cl.ref, w) = cod then vent := w; exit; end if;
  end loop;
  if vent is null then
    insert into public.cb_fallos (comercio_id) values (cid);
    -- ¿Es un código de verdad pero viejo? Así el prestador sabe qué decir al ciclista.
    for w in reverse (w0 - cfg.qr_validez_min - 1)..(w0 - 24 * 60) loop
      if public.cb_codigo_qr(cl.secreto, cl.ref, w) = cod then return json_build_object('ok', false, 'error', 'qr_caducado'); end if;
    end loop;
    return json_build_object('ok', false, 'error', 'qr_invalido');
  end if;
  perform public.cb_caducar();
  if exists (select 1 from public.cb_operaciones where ciclista_id = cl.id and qr_ventana = vent
               and estado in ('pendiente','confirmada')) then
    return json_build_object('ok', false, 'error', 'qr_usado');
  end if;
  imp := round(p_importe, 2);
  if imp is null or imp <= 0 or imp > cfg.max_importe then return json_build_object('ok', false, 'error', 'importe'); end if;
  pct := round(coalesce(p_pct, c.descuento_pct, 0), 1);
  if pct < 0 or pct > cfg.max_pct_usuario then return json_build_object('ok', false, 'error', 'descuento'); end if;
  hoy := date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';
  if (select count(*) from public.cb_operaciones where ciclista_id = cl.id and creada >= hoy
        and estado in ('pendiente','confirmada')) >= cfg.max_ops_dia then
    return json_build_object('ok', false, 'error', 'limite_dia');
  end if;
  if (select count(*) from public.cb_operaciones where ciclista_id = cl.id and comercio_id = cid and creada >= hoy
        and estado in ('pendiente','confirmada')) >= cfg.max_ops_prestador_dia then
    return json_build_object('ok', false, 'error', 'limite_prestador');
  end if;
  loop
    k := public.cb_cod(6);
    begin
      insert into public.cb_operaciones (codigo, comercio_id, ciclista_id, creada_por, qr_ventana, importe,
        pct_usuario, descuento, pct_senderos, aport_senderos, pct_plataforma, aport_plataforma, tokens)
      values (k, cid, cl.id, auth.uid(), vent, imp,
        pct, round(imp * pct / 100, 2),
        c.pct_senderos, round(imp * c.pct_senderos / 100, 2),
        c.pct_plataforma, round(imp * c.pct_plataforma / 100, 2),
        round(round(imp * c.pct_senderos / 100, 2) * cfg.tokens_por_euro)::int)
      returning * into o;
      exit;
    exception when unique_violation then null;
    end;
  end loop;
  return json_build_object('ok', true, 'op', public.cb_op_json(o));
end $$;

create or replace function public.cb_estado(p_op uuid) returns json
language plpgsql security definer set search_path = public as $$
declare o public.cb_operaciones; cid uuid := public.cb_mi_prestador();
begin
  if auth.uid() is null or cid is null then return json_build_object('ok', false, 'error', 'sin_prestador'); end if;
  perform public.cb_caducar();
  select * into o from public.cb_operaciones where id = p_op and comercio_id = cid;
  if not found then return json_build_object('ok', false, 'error', 'no_existe'); end if;
  return json_build_object('ok', true, 'op', public.cb_op_json(o));
end $$;

create or replace function public.cb_anular(p_op uuid) returns json
language plpgsql security definer set search_path = public as $$
declare o public.cb_operaciones; cid uuid := public.cb_mi_prestador();
begin
  if auth.uid() is null or cid is null then return json_build_object('ok', false, 'error', 'sin_prestador'); end if;
  update public.cb_operaciones set estado = 'anulada', resuelta = now()
   where id = p_op and comercio_id = cid and estado = 'pendiente' returning * into o;
  if not found then return json_build_object('ok', false, 'error', 'no_pendiente'); end if;
  return json_build_object('ok', true, 'op', public.cb_op_json(o));
end $$;

-- Cifras de un prestador en un mes (lo usan el prestador y la liquidación).
create or replace function public.cb_cifras(p_comercio uuid, p_mes date) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_mes date := public.cb_mes(p_mes); ini timestamptz; fin timestamptz; r record; cfg public.cb_config;
begin
  select * into cfg from public.cb_config;
  ini := v_mes::timestamp at time zone 'Europe/Madrid';
  fin := (v_mes + interval '1 month')::timestamp at time zone 'Europe/Madrid';
  select count(*) filter (where estado = 'confirmada') n,
         coalesce(sum(importe) filter (where estado = 'confirmada'), 0) importe,
         coalesce(sum(descuento) filter (where estado = 'confirmada'), 0) descuentos,
         coalesce(sum(aport_senderos) filter (where estado = 'confirmada'), 0) senderos,
         coalesce(sum(aport_plataforma) filter (where estado = 'confirmada'), 0) plataforma,
         count(*) filter (where estado = 'rechazada') rechazadas,
         count(*) filter (where estado = 'caducada') caducadas,
         count(*) filter (where estado = 'anulada') anuladas,
         count(*) filter (where estado = 'pendiente') pendientes,
         count(distinct ciclista_id) filter (where estado = 'confirmada') ciclistas
    into r from public.cb_operaciones where comercio_id = p_comercio and creada >= ini and creada < fin;
  return json_build_object('operaciones', r.n, 'importe', r.importe, 'descuentos', r.descuentos,
    'aport_senderos', r.senderos, 'aport_plataforma', r.plataforma, 'base', r.senderos + r.plataforma,
    'iva', round((r.senderos + r.plataforma) * cfg.iva_pct / 100, 2),
    'total', r.senderos + r.plataforma + round((r.senderos + r.plataforma) * cfg.iva_pct / 100, 2),
    'rechazadas', r.rechazadas, 'caducadas', r.caducadas, 'anuladas', r.anuladas, 'pendientes', r.pendientes,
    'ciclistas', r.ciclistas);
end $$;

create or replace function public.cb_mes_prestador(p_mes date default null) returns json
language plpgsql security definer set search_path = public as $$
declare cid uuid := public.cb_mi_prestador(); v_mes date := public.cb_mes(p_mes); ini timestamptz; fin timestamptz; l public.cb_liquidaciones;
begin
  if auth.uid() is null or cid is null then return json_build_object('ok', false, 'error', 'sin_prestador'); end if;
  perform public.cb_caducar();
  ini := v_mes::timestamp at time zone 'Europe/Madrid';
  fin := (v_mes + interval '1 month')::timestamp at time zone 'Europe/Madrid';
  select * into l from public.cb_liquidaciones where comercio_id = cid and cb_liquidaciones.mes = v_mes;
  return json_build_object('ok', true, 'mes', v_mes, 'cifras', public.cb_cifras(cid, v_mes),
    'liquidacion', case when l.factura is not null then json_build_object('estado', l.estado, 'factura', l.factura,
                    'total', l.total, 'emitida', l.emitida, 'cobrada', l.cobrada) end,
    'ops', coalesce((select json_agg(public.cb_op_json(x) order by x.creada desc) from (
              select * from public.cb_operaciones where comercio_id = cid and creada >= ini and creada < fin
               order by creada desc limit 200) x), '[]'::json));
end $$;

-- ---------------------------------------------------------------------
-- Liquidación mensual (admin y coordinadores)
-- ---------------------------------------------------------------------
create or replace function public.cb_liquidacion(p_mes date default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_mes date := public.cb_mes(p_mes); ini timestamptz; fin timestamptz; hoy date := public.cb_mes(null);
begin
  if public.mi_rol() not in ('admin','coordinador') then return json_build_object('ok', false, 'error', 'permiso'); end if;
  perform public.cb_caducar();
  ini := v_mes::timestamp at time zone 'Europe/Madrid';
  fin := (v_mes + interval '1 month')::timestamp at time zone 'Europe/Madrid';
  return json_build_object('ok', true, 'mes', v_mes, 'cerrable', v_mes < hoy,
    'iva_pct', (select iva_pct from public.cb_config), 'fase', (select fase from public.cb_config),
    'prestadores', coalesce((select json_agg(x order by x.nombre) from (
      select c.id, c.nombre, c.destino_id, c.email, c.estado,
             coalesce(c.descuento_pct, 0) pct_usuario, c.pct_senderos, c.pct_plataforma,
             public.cb_cifras(c.id, v_mes) cifras,
             case when l.factura is not null then json_build_object('estado', l.estado, 'factura', l.factura,
               'operaciones', l.operaciones, 'importe', l.importe, 'descuentos', l.descuentos,
               'aport_senderos', l.aport_senderos, 'aport_plataforma', l.aport_plataforma,
               'base', l.base, 'iva', l.iva, 'total', l.total, 'emitida', l.emitida, 'cobrada', l.cobrada) end liquidacion
        from public.comercios c
        left join public.cb_liquidaciones l on l.comercio_id = c.id and l.mes = v_mes
       where public.cb_puedo_liquidar(c.destino_id)
         and (l.factura is not null
              or exists (select 1 from public.cb_operaciones o where o.comercio_id = c.id and o.creada >= ini and o.creada < fin)
              or exists (select 1 from public.cb_prestador_usuarios u where u.comercio_id = c.id))) x), '[]'::json));
end $$;

-- Emitir (foto fija + nº de factura), marcar cobrada o volver a abrir.
create or replace function public.cb_liquidacion_estado(p_comercio uuid, p_mes date, p_estado text, p_factura text default null) returns json
language plpgsql security definer set search_path = public as $$
declare c public.comercios; v_mes date := public.cb_mes(p_mes); cf json; l public.cb_liquidaciones; fac text;
begin
  select * into c from public.comercios where id = p_comercio;
  if not found or not public.cb_puedo_liquidar(c.destino_id) then return json_build_object('ok', false, 'error', 'permiso'); end if;
  select * into l from public.cb_liquidaciones where comercio_id = c.id and cb_liquidaciones.mes = v_mes for update;
  if p_estado = 'emitida' then
    if v_mes >= public.cb_mes(null) then return json_build_object('ok', false, 'error', 'mes_abierto'); end if;
    if l.factura is not null then return json_build_object('ok', false, 'error', 'ya_emitida'); end if;
    perform public.cb_caducar();
    cf := public.cb_cifras(c.id, v_mes);
    if (cf->>'operaciones')::int = 0 then return json_build_object('ok', false, 'error', 'sin_operaciones'); end if;
    fac := coalesce(nullif(trim(p_factura), ''), 'GE-' || to_char(v_mes, 'YYYYMM') || '-' || upper(left(replace(c.id::text, '-', ''), 6)));
    insert into public.cb_liquidaciones (comercio_id, mes, operaciones, importe, descuentos, aport_senderos, aport_plataforma,
                                         base, iva, total, factura, emitida_por)
    values (c.id, v_mes, (cf->>'operaciones')::int, (cf->>'importe')::numeric, (cf->>'descuentos')::numeric,
            (cf->>'aport_senderos')::numeric, (cf->>'aport_plataforma')::numeric, (cf->>'base')::numeric,
            (cf->>'iva')::numeric, (cf->>'total')::numeric, left(fac, 40), auth.uid());
  elsif p_estado = 'cobrada' then
    if l.factura is null then return json_build_object('ok', false, 'error', 'no_emitida'); end if;
    update public.cb_liquidaciones set estado = 'cobrada', cobrada = now() where comercio_id = c.id and cb_liquidaciones.mes = l.mes;
  elsif p_estado = 'emitida_sin_cobrar' then
    update public.cb_liquidaciones set estado = 'emitida', cobrada = null where comercio_id = c.id and cb_liquidaciones.mes = l.mes;
  elsif p_estado = 'abierta' then
    if l.estado = 'cobrada' then return json_build_object('ok', false, 'error', 'cobrada'); end if;
    delete from public.cb_liquidaciones where comercio_id = c.id and cb_liquidaciones.mes = l.mes;
  else
    return json_build_object('ok', false, 'error', 'estado');
  end if;
  return json_build_object('ok', true);
end $$;

-- Detalle de operaciones de un mes (para el CSV de la liquidación).
create or replace function public.cb_ops_mes(p_mes date default null, p_comercio uuid default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_mes date := public.cb_mes(p_mes); ini timestamptz; fin timestamptz;
begin
  if public.mi_rol() not in ('admin','coordinador') then return json_build_object('ok', false, 'error', 'permiso'); end if;
  ini := v_mes::timestamp at time zone 'Europe/Madrid';
  fin := (v_mes + interval '1 month')::timestamp at time zone 'Europe/Madrid';
  return json_build_object('ok', true, 'ops', coalesce((select json_agg(public.cb_op_json(o) order by o.creada)
    from public.cb_operaciones o join public.comercios c on c.id = o.comercio_id
   where o.creada >= ini and o.creada < fin and (p_comercio is null or o.comercio_id = p_comercio)
     and public.cb_puedo_liquidar(c.destino_id)), '[]'::json));
end $$;

-- Acceso de una persona al modo prestador (debe haberse registrado antes en el panel).
create or replace function public.cb_vincular(p_comercio uuid, p_email text, p_quitar boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare c public.comercios; u uuid;
begin
  select * into c from public.comercios where id = p_comercio;
  if not found or not public.puedo_editar(c.destino_id) then return json_build_object('ok', false, 'error', 'permiso'); end if;
  select id into u from public.perfiles where lower(email) = lower(trim(p_email));
  if u is null then return json_build_object('ok', false, 'error', 'sin_usuario'); end if;
  if p_quitar then
    delete from public.cb_prestador_usuarios where user_id = u and comercio_id = c.id;
  else
    insert into public.cb_prestador_usuarios (user_id, comercio_id) values (u, c.id) on conflict do nothing;
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.cb_vinculados(p_comercio uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare c public.comercios;
begin
  select * into c from public.comercios where id = p_comercio;
  if not found or not public.puedo_editar(c.destino_id) then return json_build_object('ok', false, 'error', 'permiso'); end if;
  return json_build_object('ok', true, 'emails', coalesce((select json_agg(p.email order by p.email)
    from public.cb_prestador_usuarios u join public.perfiles p on p.id = u.user_id where u.comercio_id = c.id), '[]'::json));
end $$;

-- Solo en fase de pruebas: borra operaciones, liquidaciones y ciclistas de prueba.
create or replace function public.cb_borrar_pruebas(p_confirmo text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if public.mi_rol() <> 'admin' then return json_build_object('ok', false, 'error', 'permiso'); end if;
  if (select fase from public.cb_config) <> 'pruebas' then return json_build_object('ok', false, 'error', 'fase'); end if;
  if p_confirmo <> 'BORRAR' then return json_build_object('ok', false, 'error', 'confirmacion'); end if;
  delete from public.cb_liquidaciones; delete from public.cb_operaciones; delete from public.cb_fallos; delete from public.cb_ciclistas;
  return json_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
-- Permisos de ejecución (cada función comprueba además los suyos dentro)
-- ---------------------------------------------------------------------
revoke execute on function
  public.cb_cod(int), public.cb_ref(uuid), public.cb_codigo_qr(uuid, text, bigint), public.cb_mes(date),
  public.cb_mi_prestador(), public.cb_puedo_liquidar(text), public.cb_caducar(), public.cb_op_json(public.cb_operaciones),
  public.cb_alta(uuid), public.cb_resumen(uuid), public.cb_responder(uuid, uuid, boolean, text),
  public.cb_prestador_info(), public.cb_registrar(text, numeric, numeric), public.cb_estado(uuid), public.cb_anular(uuid),
  public.cb_cifras(uuid, date), public.cb_mes_prestador(date), public.cb_liquidacion(date),
  public.cb_liquidacion_estado(uuid, date, text, text), public.cb_ops_mes(date, uuid),
  public.cb_vincular(uuid, text, boolean), public.cb_vinculados(uuid), public.cb_borrar_pruebas(text)
from public, anon, authenticated;

grant execute on function
  public.cb_alta(uuid), public.cb_resumen(uuid), public.cb_responder(uuid, uuid, boolean, text)
to anon, authenticated;

grant execute on function
  public.cb_prestador_info(), public.cb_registrar(text, numeric, numeric), public.cb_estado(uuid), public.cb_anular(uuid),
  public.cb_mes_prestador(date), public.cb_liquidacion(date), public.cb_liquidacion_estado(uuid, date, text, text),
  public.cb_ops_mes(date, uuid), public.cb_vincular(uuid, text, boolean), public.cb_vinculados(uuid),
  public.cb_borrar_pruebas(text)
to authenticated;
