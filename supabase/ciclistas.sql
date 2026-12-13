-- =====================================================================
-- Guiana Explorer · Cuentas de ciclista (registro y datos de contacto)
-- =====================================================================
-- Cómo usarlo: ejecuta PRIMERO supabase/schema.sql, DESPUÉS
-- supabase/cashback.sql y por último este archivo, en Supabase > SQL Editor.
-- Se puede volver a ejecutar sin romper nada. Ver docs/CUENTAS.md.
--
-- Principios:
--  * La app se usa sin cuenta. La cuenta se pide al usar el cashback o las
--    funciones personales, y sirve para no perder los tokens al cambiar de
--    móvil.
--  * Alta sin contraseña: código de 6 cifras por email (Supabase Auth).
--    El usuario se crea con user_metadata.tipo = 'ciclista', así NO entra
--    en "perfiles" (que es para gestores, editores e instituciones).
--  * Datos mínimos: email y nombre. Teléfono y redes son opcionales.
--  * Cada consentimiento se guarda aparte, con fecha y versión del texto,
--    para poder demostrarlo (RGPD, art. 7.1). Retirarlo es igual de fácil.
--  * El ciclista puede descargar sus datos y borrar su cuenta desde la app.
--  * Tablas cerradas (RLS activado y sin políticas): todo pasa por las
--    funciones de abajo, que comprueban sus propios permisos.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Ficha del ciclista
-- ---------------------------------------------------------------------
create table if not exists public.cl_perfiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  nombre       text not null check (length(nombre) between 1 and 80),
  telefono     text check (telefono is null or telefono ~ '^\+?[0-9 ]{6,20}$'),
  instagram    text check (instagram is null or length(instagram) <= 60),
  strava       text check (strava is null or length(strava) <= 120),
  -- consentimientos vigentes (el detalle con fechas está en cl_consentimientos)
  novedades    boolean not null default false,   -- recibir novedades y ofertas de Guiana
  prestadores  boolean not null default false,   -- que los locales donde compra vean su nombre y email
  mayor_14     boolean not null default false,   -- declara tener 14 años o más (LOPDGDD, art. 7)
  politica     text    not null,                 -- versión del texto de privacidad aceptado
  creado       timestamptz not null default now(),
  actualizado  timestamptz not null default now()
);

create table if not exists public.cl_consentimientos (
  id       bigint generated always as identity primary key,
  user_id  uuid not null references auth.users(id) on delete cascade,
  tipo     text not null check (tipo in ('privacidad','novedades','prestadores')),
  valor    boolean not null,
  politica text not null,
  fecha    timestamptz not null default now()
);
create index if not exists cl_consent_user on public.cl_consentimientos(user_id, fecha);

-- La llave del cashback del móvil queda unida a la cuenta: así los tokens
-- se recuperan al entrar desde otro móvil.
alter table public.cb_ciclistas add column if not exists user_id uuid unique references auth.users(id) on delete set null;

alter table public.cl_perfiles        enable row level security;
alter table public.cl_consentimientos enable row level security;
revoke all on public.cl_perfiles, public.cl_consentimientos from anon, authenticated;

-- Los ciclistas no son gestores: que el alta no les cree un perfil "pendiente".
-- (Misma función que en schema.sql, con esa excepción.)
create or replace function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.raw_user_meta_data->>'tipo', '') = 'ciclista' then return new; end if;
  insert into public.perfiles (id, email, nombre)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Funciones
-- ---------------------------------------------------------------------
-- La app pregunta esto antes de pedir el código: si no existe, usa el modo prueba.
create or replace function public.cl_activo() returns json
language sql stable as $$ select json_build_object('ok', true) $$;

create or replace function public.cl_json(u uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('ok', true,
    'email', (select email from auth.users where id = u),
    'perfil', (select json_build_object('nombre', p.nombre, 'telefono', p.telefono, 'instagram', p.instagram, 'strava', p.strava,
                 'novedades', p.novedades, 'prestadores', p.prestadores, 'politica', p.politica, 'creado', p.creado, 'actualizado', p.actualizado)
               from public.cl_perfiles p where p.user_id = u),
    'ref', (select ref from public.cb_ciclistas where user_id = u))
$$;

create or replace function public.cl_cuenta() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return json_build_object('ok', false, 'error', 'sin_sesion'); end if;
  return public.cl_json(auth.uid());
end $$;

-- Crea o actualiza la ficha. Los vacíos se guardan como null.
create or replace function public.cl_guardar(p_nombre text, p_telefono text, p_instagram text, p_strava text,
  p_novedades boolean, p_prestadores boolean, p_mayor_14 boolean, p_politica text) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); ant public.cl_perfiles; nuevo boolean;
  tel text := nullif(regexp_replace(coalesce(p_telefono, ''), '[^0-9+ ]', '', 'g'), '');
begin
  if u is null then return json_build_object('ok', false, 'error', 'sin_sesion'); end if;
  if coalesce(trim(p_nombre), '') = '' then return json_build_object('ok', false, 'error', 'nombre'); end if;
  if tel is not null and tel !~ '^\+?[0-9 ]{6,20}$' then return json_build_object('ok', false, 'error', 'telefono'); end if;
  select * into ant from public.cl_perfiles where user_id = u;
  nuevo := not found;
  if nuevo and not coalesce(p_mayor_14, false) then return json_build_object('ok', false, 'error', 'privacidad'); end if;
  insert into public.cl_perfiles as p (user_id, nombre, telefono, instagram, strava, novedades, prestadores, mayor_14, politica)
  values (u, left(trim(p_nombre), 80), tel, nullif(left(trim(coalesce(p_instagram, '')), 60), ''), nullif(left(trim(coalesce(p_strava, '')), 120), ''),
          coalesce(p_novedades, false), coalesce(p_prestadores, false), true, coalesce(nullif(p_politica, ''), '?'))
  on conflict (user_id) do update set nombre = excluded.nombre, telefono = excluded.telefono, instagram = excluded.instagram,
     strava = excluded.strava, novedades = excluded.novedades, prestadores = excluded.prestadores, actualizado = now();
  if nuevo then
    insert into public.cl_consentimientos (user_id, tipo, valor, politica) values (u, 'privacidad', true, coalesce(nullif(p_politica, ''), '?'));
  end if;
  if nuevo or ant.novedades is distinct from coalesce(p_novedades, false) then
    insert into public.cl_consentimientos (user_id, tipo, valor, politica) values (u, 'novedades', coalesce(p_novedades, false), coalesce(nullif(p_politica, ''), '?'));
  end if;
  if nuevo or ant.prestadores is distinct from coalesce(p_prestadores, false) then
    insert into public.cl_consentimientos (user_id, tipo, valor, politica) values (u, 'prestadores', coalesce(p_prestadores, false), coalesce(nullif(p_politica, ''), '?'));
  end if;
  return public.cl_json(u);
end $$;

-- Une la llave del cashback de este móvil a la cuenta.
--  * Primera vez: la llave del móvil pasa a ser la de la cuenta.
--  * La cuenta ya tenía otra llave (otro móvil): se juntan las compras y los
--    tokens en la de la cuenta, y el móvil recibe esa llave para seguir con ella.
create or replace function public.cl_vincular(p_secreto uuid) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); cur public.cb_ciclistas; ph public.cb_ciclistas; cfg public.cb_config;
  vc boolean; vp boolean;
begin
  if u is null then return json_build_object('ok', false, 'error', 'sin_sesion'); end if;
  if p_secreto is null then return json_build_object('ok', false, 'error', 'ciclista'); end if;
  perform public.cb_alta(p_secreto);
  select * into ph from public.cb_ciclistas where secreto = p_secreto for update;
  select * into cur from public.cb_ciclistas where user_id = u for update;
  if cur.id is null then
    if ph.user_id is not null and ph.user_id <> u then
      -- Esta llave es de otra cuenta (móvil compartido): el móvil empieza una nueva.
      return json_build_object('ok', false, 'error', 'otra_cuenta');
    end if;
    update public.cb_ciclistas set user_id = u where id = ph.id;
    return json_build_object('ok', true, 'secreto', ph.secreto, 'ref', ph.ref, 'fusion', false);
  end if;
  if cur.id = ph.id then return json_build_object('ok', true, 'secreto', cur.secreto, 'ref', cur.ref, 'fusion', false); end if;
  if ph.user_id is not null then
    -- La llave del móvil es de otra cuenta: no se mezcla, el móvil pasa a la de esta cuenta.
    return json_build_object('ok', true, 'secreto', cur.secreto, 'ref', cur.ref, 'fusion', false);
  end if;
  select * into cfg from public.cb_config;
  vc := cur.ultimo_consumo is not null and cur.ultimo_consumo + make_interval(days => cfg.vigencia_dias) >= now();
  vp := ph.ultimo_consumo  is not null and ph.ultimo_consumo  + make_interval(days => cfg.vigencia_dias) >= now();
  update public.cb_operaciones set ciclista_id = cur.id where ciclista_id = ph.id;
  update public.cb_ciclistas set
    tokens = case when vc then cur.tokens else 0 end + case when vp then ph.tokens else 0 end,
    tokens_caducados = cur.tokens_caducados + ph.tokens_caducados + case when vc then 0 else cur.tokens end + case when vp then 0 else ph.tokens end,
    ultimo_consumo = greatest(cur.ultimo_consumo, ph.ultimo_consumo)
   where id = cur.id;
  delete from public.cb_ciclistas where id = ph.id;
  return json_build_object('ok', true, 'secreto', cur.secreto, 'ref', cur.ref, 'fusion', true);
end $$;

-- Derecho de acceso y portabilidad: todo lo que guardamos del ciclista.
create or replace function public.cl_mis_datos() returns json
language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid(); cl public.cb_ciclistas;
begin
  if u is null then return json_build_object('ok', false, 'error', 'sin_sesion'); end if;
  select * into cl from public.cb_ciclistas where user_id = u;
  return json_build_object('ok', true, 'generado', now(), 'cuenta', public.cl_json(u),
    'consentimientos', coalesce((select json_agg(json_build_object('tipo', tipo, 'valor', valor, 'politica', politica, 'fecha', fecha) order by fecha)
                                 from public.cl_consentimientos where user_id = u), '[]'::json),
    'cashback', case when cl.id is null then null else json_build_object('ref', cl.ref, 'tokens', cl.tokens, 'tokens_caducados', cl.tokens_caducados,
      'ultimo_consumo', cl.ultimo_consumo,
      'compras', coalesce((select json_agg(public.cb_op_json(o) order by o.creada) from public.cb_operaciones o where o.ciclista_id = cl.id), '[]'::json)) end);
end $$;

-- Derecho de supresión: borra la cuenta y la ficha. Las compras se quedan
-- sin nombre (las necesita la factura del prestador) en la llave del móvil.
create or replace function public.cl_borrar(p_confirmo text) returns json
language plpgsql security definer set search_path = public, auth as $$
declare u uuid := auth.uid();
begin
  if u is null then return json_build_object('ok', false, 'error', 'sin_sesion'); end if;
  if p_confirmo is distinct from 'BORRAR' then return json_build_object('ok', false, 'error', 'confirmar'); end if;
  if exists (select 1 from public.perfiles where id = u) then return json_build_object('ok', false, 'error', 'es_gestor'); end if;
  delete from auth.users where id = u;   -- en cascada: cl_perfiles, cl_consentimientos; cb_ciclistas.user_id queda en null
  return json_build_object('ok', true);
end $$;

-- Para el equipo de Guiana (rol admin): ciclistas que aceptaron recibir novedades.
create or replace function public.cl_contactos() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if public.mi_rol() <> 'admin' then return json_build_object('ok', false, 'error', 'permiso'); end if;
  return json_build_object('ok', true,
    'total', (select count(*) from public.cl_perfiles),
    'con_novedades', (select count(*) from public.cl_perfiles where novedades),
    'contactos', coalesce((select json_agg(json_build_object('nombre', p.nombre, 'email', u.email, 'telefono', p.telefono,
                    'instagram', p.instagram, 'strava', p.strava, 'alta', p.creado) order by p.creado)
                  from public.cl_perfiles p join auth.users u on u.id = p.user_id where p.novedades), '[]'::json));
end $$;

-- ---------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------
revoke execute on function
  public.cl_activo(), public.cl_json(uuid), public.cl_cuenta(),
  public.cl_guardar(text, text, text, text, boolean, boolean, boolean, text),
  public.cl_vincular(uuid), public.cl_mis_datos(), public.cl_borrar(text), public.cl_contactos()
from public, anon, authenticated;

grant execute on function public.cl_activo() to anon, authenticated;
grant execute on function
  public.cl_cuenta(), public.cl_guardar(text, text, text, text, boolean, boolean, boolean, text),
  public.cl_vincular(uuid), public.cl_mis_datos(), public.cl_borrar(text), public.cl_contactos()
to authenticated;
