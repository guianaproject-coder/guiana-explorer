-- =====================================================================
-- Guiana Explorer · Esquema de base de datos (Supabase / PostgreSQL)
-- =====================================================================
-- Cómo usarlo: en Supabase > SQL Editor, pega este archivo entero y pulsa
-- "Run". Se puede volver a ejecutar sin romper nada (es idempotente).
--
-- Principios:
--  * Todo el contenido vive aquí. La app y la web leen de esta base de datos,
--    así que añadir un trail, un comercio o un coto NO requiere publicar app.
--  * La app pública (usuarios sin cuenta) solo ve lo que está "publicado".
--  * Cada editor solo puede tocar los destinos que tiene asignados.
--  * Todo cambio queda registrado en "historial" (quién, cuándo, qué).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Perfiles y roles
-- ---------------------------------------------------------------------
create table if not exists public.perfiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  nombre      text,
  -- pendiente: se ha registrado pero aún no tiene permisos
  -- editor: experto local, edita sus destinos
  -- coordinador: coordina varios destinos y a sus editores
  -- admin: acceso total
  -- institucion: administración pública del territorio, solo ve la monitorización
  rol         text not null default 'pendiente'
              check (rol in ('pendiente','editor','coordinador','admin','institucion')),
  telefono    text,
  activo      boolean not null default true,
  creado      timestamptz not null default now()
);

-- Al registrarse un usuario, se crea su perfil en estado "pendiente".
create or replace function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Los ciclistas (alta con código por email desde la app) no son gestores: ver supabase/ciclistas.sql.
  if coalesce(new.raw_user_meta_data->>'tipo', '') = 'ciclista' then return new; end if;
  insert into public.perfiles (id, email, nombre)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists al_registrarse on auth.users;
create trigger al_registrarse after insert on auth.users
for each row execute function public.crear_perfil();

-- ---------------------------------------------------------------------
-- Destinos
-- ---------------------------------------------------------------------
create table if not exists public.destinos (
  id           text primary key,                -- slug: 'gran-corta'
  nombre       text not null,
  corto        text,
  pais         text default 'ES',
  region       text,
  actividades  text[] not null default '{mtb}', -- mtb, senderismo, autocaravana, moto, 4x4...
  descripcion  text,
  lat          double precision,
  lng          double precision,
  web          text,
  -- estado operativo en tiempo real (lo cambia el editor en segundos)
  estado       text not null default 'abierto' check (estado in ('abierto','precaucion','cerrado')),
  nota         text,                             -- explicación del estado
  aviso        text,                             -- aviso destacado en la app
  publicado    boolean not null default false,
  traducciones jsonb not null default '{}',     -- {"en":{"descripcion":"..."}}
  actualizado  timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id)
);

-- Qué destinos lleva cada editor o coordinador
create table if not exists public.perfil_destinos (
  perfil_id  uuid references public.perfiles(id) on delete cascade,
  destino_id text references public.destinos(id) on delete cascade,
  primary key (perfil_id, destino_id)
);

-- ---------------------------------------------------------------------
-- Trails / rutas
-- ---------------------------------------------------------------------
create table if not exists public.trails (
  id            text primary key,                -- slug: 'el-aprendiz'
  destino_id    text not null references public.destinos(id) on delete cascade,
  nombre        text not null,
  zona          text,
  actividad     text not null default 'mtb',
  dificultad    text,                            -- verde, azul, roja, negra, doble-negra
  tipo          text,
  sentido       text,                            -- bajada, subida, ambos
  distancia_km  numeric,
  desnivel_positivo_m numeric,
  desnivel_negativo_m numeric,
  tiempo_medio  text,                            -- hh:mm:ss
  elementos     text[] not null default '{}',
  descripcion   text,
  aviso         text,
  acceso        text,
  trailforks_url text,
  itrs          text,                            -- clasificación ITRS
  video_url     text,                            -- YouTube, Vimeo o .mp4
  fotos         jsonb not null default '[]',     -- [{url, pie, credito}], la primera es la portada
  aforo_hora    int,                             -- usuarios por hora antes de considerarlo saturado
  -- trazado: [[lat,lng,alt], ...]
  trazado       jsonb not null default '[]',
  estado        text not null default 'abierto' check (estado in ('abierto','precaucion','cerrado')),
  estado_nota   text,
  orden         int not null default 0,
  publicado     boolean not null default false,
  traducciones  jsonb not null default '{}',
  actualizado   timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id)
);
create index if not exists trails_destino on public.trails(destino_id);

-- ---------------------------------------------------------------------
-- Avisos del audioguiado (lo que "dice" el guía en cada punto)
-- ---------------------------------------------------------------------
create table if not exists public.avisos (
  id          uuid primary key default gen_random_uuid(),
  destino_id  text not null references public.destinos(id) on delete cascade,
  trail_id    text references public.trails(id) on delete cascade,  -- null = aviso del destino
  -- seg: seguridad · pil: pilotaje · dir: dirección · ser: servicio · his: punto de interés
  tipo        text not null check (tipo in ('seg','pil','dir','ser','his')),
  lat         double precision not null,
  lng         double precision not null,
  radio_m     int not null default 40,
  texto       text not null,                      -- la app genera la voz si no hay audio
  audio_url   text,
  publicado   boolean not null default true,
  traducciones jsonb not null default '{}',
  actualizado timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id)
);
create index if not exists avisos_destino on public.avisos(destino_id);

-- ---------------------------------------------------------------------
-- Comercios adheridos (cashback / ofertas)
-- ---------------------------------------------------------------------
create table if not exists public.comercios (
  id          uuid primary key default gen_random_uuid(),
  destino_id  text not null references public.destinos(id) on delete cascade,
  nombre      text not null,
  categoria   text not null default 'comer',       -- comer, dormir, taller, tienda, alquiler, guia, otro
  lat         double precision,
  lng         double precision,
  direccion   text,
  telefono    text,
  email       text,
  web         text,
  horario     text,
  oferta      text,                                -- "10 % en menú del día"
  descuento_pct numeric,
  comision_pct  numeric,                           -- lo que paga el comercio a la plataforma
  -- contacto: en conversación · activo: adherido · pausado · baja
  estado      text not null default 'contacto' check (estado in ('contacto','activo','pausado','baja')),
  codigo      text unique default upper(substr(md5(random()::text),1,8)),  -- se imprime como QR
  notas_internas text,                             -- nunca se muestra en la app
  publicado   boolean not null default false,
  traducciones jsonb not null default '{}',
  actualizado timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id)
);
create index if not exists comercios_destino on public.comercios(destino_id);

-- ---------------------------------------------------------------------
-- Cotos de caza y cacerías
-- ---------------------------------------------------------------------
create table if not exists public.cotos (
  codigo      text primary key,                    -- 'LE-10858'
  nombre      text,
  municipio   text,
  fuente      text,
  actualizado timestamptz not null default now()
);

create table if not exists public.trail_cotos (
  trail_id   text references public.trails(id) on delete cascade,
  coto       text references public.cotos(codigo) on delete cascade,
  porcentaje numeric not null default 100,         -- % del trail dentro del coto
  primary key (trail_id, coto)
);

create table if not exists public.cacerias (
  id          uuid primary key default gen_random_uuid(),
  destino_id  text not null references public.destinos(id) on delete cascade,
  coto        text references public.cotos(codigo),
  fecha       date not null,
  hora_inicio time,
  hora_fin    time,
  notas       text,
  actualizado timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id)
);
create index if not exists cacerias_destino_fecha on public.cacerias(destino_id, fecha);

-- ---------------------------------------------------------------------
-- Historial de cambios (automático)
-- ---------------------------------------------------------------------
create table if not exists public.historial (
  id         bigserial primary key,
  tabla      text not null,
  registro   text not null,
  destino_id text,
  accion     text not null,           -- INSERT, UPDATE, DELETE
  usuario    uuid,
  email      text,
  fecha      timestamptz not null default now(),
  antes      jsonb,
  despues    jsonb
);
create index if not exists historial_fecha on public.historial(fecha desc);

create or replace function public.registrar_cambio() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  fila jsonb := to_jsonb(coalesce(new, old));
  clave text := coalesce(fila->>'id', fila->>'codigo', fila->>'trail_id');
  dest text := case when tg_table_name = 'destinos' then fila->>'id' else fila->>'destino_id' end;
begin
  insert into public.historial (tabla, registro, destino_id, accion, usuario, email, antes, despues)
  values (tg_table_name, clave, dest, tg_op, auth.uid(),
          (select email from public.perfiles where id = auth.uid()),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

-- Marca fecha y autor en cada guardado
create or replace function public.sellar() returns trigger
language plpgsql as $$
begin
  new.actualizado := now();
  new.actualizado_por := auth.uid();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['destinos','trails','avisos','comercios','cacerias'] loop
    execute format('drop trigger if exists sellar on public.%I', t);
    execute format('create trigger sellar before insert or update on public.%I for each row execute function public.sellar()', t);
  end loop;
  foreach t in array array['destinos','trails','avisos','comercios','cacerias','cotos'] loop
    execute format('drop trigger if exists historial on public.%I', t);
    execute format('create trigger historial after insert or update or delete on public.%I for each row execute function public.registrar_cambio()', t);
  end loop;
end $$;

-- Actualización de bases creadas con versiones anteriores de este archivo
alter table public.trails add column if not exists fotos jsonb not null default '[]';
alter table public.trails add column if not exists aforo_hora int;
alter table public.perfiles drop constraint if exists perfiles_rol_check;
alter table public.perfiles add constraint perfiles_rol_check
  check (rol in ('pendiente','editor','coordinador','admin','institucion'));

-- ---------------------------------------------------------------------
-- Métricas de uso (monitorización). Las escribe la app o un proceso del
-- servidor con la clave de servicio; aquí solo se definen y se protegen.
-- Agregadas por trail y hora: nunca se guardan recorridos individuales.
-- Mientras esté vacía, el panel muestra datos simulados.
-- ---------------------------------------------------------------------
create table if not exists public.metricas_trail (
  trail_id    text not null references public.trails(id) on delete cascade,
  destino_id  text not null references public.destinos(id) on delete cascade,
  fecha       date not null,
  hora        smallint not null check (hora between 0 and 23),
  pasos       int not null default 0,      -- usuarios que recorren el trail en esa hora
  visitantes  int not null default 0,      -- usuarios distintos
  primary key (trail_id, fecha, hora)
);
create index if not exists metricas_destino_fecha on public.metricas_trail(destino_id, fecha);

-- ---------------------------------------------------------------------
-- Funciones de permisos
-- ---------------------------------------------------------------------
create or replace function public.mi_rol() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select rol from public.perfiles where id = auth.uid() and activo), 'anonimo')
$$;

create or replace function public.puedo_editar(destino text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.mi_rol() = 'admin'
      or (public.mi_rol() in ('editor','coordinador')
          and exists (select 1 from public.perfil_destinos
                      where perfil_id = auth.uid() and destino_id = destino))
$$;

-- Puede ver la monitorización: el equipo del destino y la administración pública asignada
create or replace function public.puedo_ver_metricas(destino text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.puedo_editar(destino)
      or (public.mi_rol() = 'institucion'
          and exists (select 1 from public.perfil_destinos
                      where perfil_id = auth.uid() and destino_id = destino))
$$;

-- ---------------------------------------------------------------------
-- Seguridad por filas (RLS)
-- ---------------------------------------------------------------------
alter table public.perfiles        enable row level security;
alter table public.perfil_destinos enable row level security;
alter table public.destinos        enable row level security;
alter table public.trails          enable row level security;
alter table public.avisos          enable row level security;
alter table public.comercios       enable row level security;
alter table public.cotos           enable row level security;
alter table public.trail_cotos     enable row level security;
alter table public.cacerias        enable row level security;
alter table public.historial       enable row level security;
alter table public.metricas_trail  enable row level security;

-- Borra políticas anteriores para poder re-ejecutar el archivo
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy if exists %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- Perfiles: cada uno ve el suyo; coordinadores y admin ven todos; solo admin cambia roles
create policy perfiles_leer on public.perfiles for select
  using (id = auth.uid() or public.mi_rol() in ('admin','coordinador'));
create policy perfiles_admin on public.perfiles for all
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');
create policy perfiles_propio on public.perfiles for update
  using (id = auth.uid()) with check (id = auth.uid() and rol = public.mi_rol());

create policy pd_leer on public.perfil_destinos for select
  using (perfil_id = auth.uid() or public.mi_rol() in ('admin','coordinador'));
create policy pd_admin on public.perfil_destinos for all
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');
-- el coordinador puede asignar editores a sus propios destinos
create policy pd_coord on public.perfil_destinos for insert
  with check (public.mi_rol() = 'coordinador' and public.puedo_editar(destino_id));
create policy pd_coord_borrar on public.perfil_destinos for delete
  using (public.mi_rol() = 'coordinador' and public.puedo_editar(destino_id) and perfil_id <> auth.uid());

-- Destinos: público ve publicados; equipo ve los suyos; solo admin crea/borra
create policy destinos_publico on public.destinos for select using (publicado or public.puedo_editar(id));
create policy destinos_editar on public.destinos for update using (public.puedo_editar(id)) with check (public.puedo_editar(id));
create policy destinos_admin on public.destinos for all using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');

-- Contenido de cada destino: mismo patrón
create policy trails_leer on public.trails for select
  using ((publicado and exists (select 1 from public.destinos d where d.id = destino_id and d.publicado)) or public.puedo_editar(destino_id));
create policy trails_editar on public.trails for all
  using (public.puedo_editar(destino_id)) with check (public.puedo_editar(destino_id));

create policy avisos_leer on public.avisos for select using (publicado or public.puedo_editar(destino_id));
create policy avisos_editar on public.avisos for all
  using (public.puedo_editar(destino_id)) with check (public.puedo_editar(destino_id));

-- La tabla completa (con notas internas y comisión) solo la ve el equipo.
-- La app pública lee la vista comercios_publicos (más abajo).
create policy comercios_leer on public.comercios for select
  using (public.puedo_editar(destino_id));
create policy comercios_editar on public.comercios for all
  using (public.puedo_editar(destino_id)) with check (public.puedo_editar(destino_id));

create policy cacerias_leer on public.cacerias for select using (true);
create policy cacerias_editar on public.cacerias for all
  using (public.puedo_editar(destino_id)) with check (public.puedo_editar(destino_id));

create policy cotos_leer on public.cotos for select using (true);
create policy cotos_editar on public.cotos for all
  using (public.mi_rol() in ('admin','coordinador','editor')) with check (public.mi_rol() in ('admin','coordinador','editor'));

create policy tc_leer on public.trail_cotos for select using (true);
create policy tc_editar on public.trail_cotos for all
  using (exists (select 1 from public.trails t where t.id = trail_id and public.puedo_editar(t.destino_id)))
  with check (exists (select 1 from public.trails t where t.id = trail_id and public.puedo_editar(t.destino_id)));

create policy metricas_leer on public.metricas_trail for select
  using (public.puedo_ver_metricas(destino_id));

create policy historial_leer on public.historial for select
  using (public.mi_rol() = 'admin' or (destino_id is not null and public.puedo_editar(destino_id)));

-- Vista pública de comercios: sin notas internas ni comisión. Se ejecuta con
-- permisos del propietario a propósito, para que la app la lea sin acceder a
-- la tabla completa. Solo muestra comercios activos y publicados de destinos publicados.
drop view if exists public.comercios_publicos;
create view public.comercios_publicos as
  select c.id, c.destino_id, c.nombre, c.categoria, c.lat, c.lng, c.direccion, c.telefono, c.web,
         c.horario, c.oferta, c.descuento_pct, c.codigo, c.traducciones
  from public.comercios c join public.destinos d on d.id = c.destino_id
  where c.publicado and c.estado = 'activo' and d.publicado;
grant select on public.comercios_publicos to anon, authenticated;

-- ---------------------------------------------------------------------
-- Almacenamiento de audios e imágenes
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('medios','medios', true)
on conflict (id) do nothing;

drop policy if exists medios_subir on storage.objects;
create policy medios_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'medios' and public.mi_rol() in ('editor','coordinador','admin'));
drop policy if exists medios_borrar on storage.objects;
create policy medios_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'medios' and public.mi_rol() in ('coordinador','admin'));

-- ---------------------------------------------------------------------
-- Acceso de la API a las tablas. Los proyectos nuevos de Supabase ya no
-- siempre lo conceden solos; lo que cada usuario puede ver o cambiar lo
-- deciden las reglas RLS de arriba, no estos permisos.
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
grant execute on all functions in schema public to anon, authenticated;

-- ---------------------------------------------------------------------
-- Primer administrador
-- ---------------------------------------------------------------------
-- Después de registrarte en el panel con tu email, ejecuta (cambiando el email):
--   update public.perfiles set rol = 'admin' where email = 'tu@email.com';
