-- Alquiler de máquinas entre empresas que usan Operapto.
-- La dueña ofrece la máquina con el código de empresa del cliente; el cliente acepta. Mientras dura:
--   · la máquina aparece en la cuenta del cliente y sus operarios hacen el checklist (con la plantilla de la dueña);
--     los operarios de la dueña también pueden seguir usándola (alquiler con operador);
--   · cada registro (jornada, falla, carga) es de la empresa que la operó;
--   · la dueña ve todo lo de su máquina (también fotos), y nada más del cliente;
--   · el cliente ve lo que los operarios de la dueña hacen con esa máquina, solo durante el alquiler;
--   · si queda bloqueada, la libera la dueña; el cliente solo si la dueña se lo permitió.
-- Para cobrar: horas o km, días de uso y lo estimado a cobrar con la tarifa del alquiler.

create table public.alquileres (
  id              uuid primary key default gen_random_uuid(),
  equipo_id       uuid not null references public.equipos on delete cascade,
  empresa_duena   uuid not null references public.empresas on delete cascade,
  empresa_cliente uuid not null references public.empresas on delete cascade,
  nombre_duena    text not null,          -- copias de los nombres: cada empresa no puede leer la otra
  nombre_cliente  text not null,
  estado          text not null default 'ofrecido' check (estado in ('ofrecido', 'activo', 'terminado', 'rechazado', 'cancelado')),
  desde           date not null,
  hasta           date,                   -- fin previsto (orientativo)
  con_operador    boolean not null default false,
  cliente_libera  boolean not null default false,
  tarifa_hora     numeric(12,2) check (tarifa_hora is null or tarifa_hora >= 0),
  tarifa_dia      numeric(12,2) check (tarifa_dia is null or tarifa_dia >= 0),
  notas           text,
  med_inicio      numeric(12,1),
  med_fin         numeric(12,1),
  ofrecido_por    uuid references public.miembros on delete set null,
  respondido_por  uuid references public.miembros on delete set null,
  terminado_por   uuid references public.miembros on delete set null,
  activado_en     timestamptz,
  terminado_en    timestamptz,
  creado_en       timestamptz not null default now(),
  check (empresa_duena <> empresa_cliente),
  check (hasta is null or hasta >= desde)
);
create unique index alquileres_uno_por_equipo on public.alquileres (equipo_id) where estado in ('ofrecido', 'activo');
create index on public.alquileres (empresa_cliente, estado);
create index on public.alquileres (empresa_duena, estado);
alter table public.alquileres enable row level security;
create policy alq_ver on public.alquileres for select to authenticated using (public.es_gestor(empresa_duena) or public.es_gestor(empresa_cliente));
revoke all on public.alquileres from anon, authenticated;
grant select on public.alquileres to authenticated;     -- se escriben solo por las funciones de abajo

-- ================================================================ ayudantes
create function public.duena_de(p_equipo uuid) returns uuid language sql stable security definer set search_path = public as $$
  select empresa_id from equipos where id = p_equipo
$$;
-- Empresa con la que quien llama opera la máquina: la dueña si es de ella; si no, el cliente de un alquiler activo.
create function public.empresa_operadora(p_equipo uuid) returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (select e.empresa_id from equipos e where e.id = p_equipo and mi_miembro_id(e.empresa_id) is not null),
    (select a.empresa_cliente from alquileres a where a.equipo_id = p_equipo and a.estado = 'activo' and mi_miembro_id(a.empresa_cliente) is not null and mi_rol(a.empresa_cliente) is not null limit 1))
$$;
-- El cliente (supervisión) ve lo hecho con la máquina mientras la tuvo alquilada.
create function public.ve_por_alquiler(p_equipo uuid, p_cuando timestamptz) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from alquileres a where a.equipo_id = p_equipo and a.estado in ('activo', 'terminado') and es_gestor(a.empresa_cliente)
                  and p_cuando >= a.activado_en and p_cuando <= coalesce(a.terminado_en, now() + interval '1 day'))
$$;
-- La dueña (supervisión) ve todo lo de su máquina.
create function public.es_gestor_duena(p_equipo uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(es_gestor(duena_de(p_equipo)), false)
$$;
-- Personas que operaron una máquina visible por alquiler (nombre del operario en las jornadas de la otra empresa).
create function public.miembro_visible_por_alquiler(p_miembro uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from jornadas j where j.operario_id = p_miembro and (es_gestor_duena(j.equipo_id) or ve_por_alquiler(j.equipo_id, j.inicio)))
      or exists (select 1 from cargas_combustible c where c.miembro_id = p_miembro and (es_gestor_duena(c.equipo_id) or ve_por_alquiler(c.equipo_id, c.cargado_en)))
$$;
-- Fotos que la dueña puede ver: las de checklists, fallas y cargas hechas por el cliente con su máquina.
create function public.foto_por_alquiler(p_nombre text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from jornadas j where (p_nombre in (j.selfie_path, j.firma_path, j.medidor_foto_path) or position(p_nombre in j.respuestas::text) > 0)
                    and j.empresa_id <> duena_de(j.equipo_id) and (es_gestor_duena(j.equipo_id) or ve_por_alquiler(j.equipo_id, j.inicio)))
      or exists (select 1 from fallas f where f.foto_path = p_nombre and f.empresa_id <> duena_de(f.equipo_id) and es_gestor_duena(f.equipo_id))
      or exists (select 1 from cargas_combustible c where c.foto_path = p_nombre and c.empresa_id <> duena_de(c.equipo_id) and es_gestor_duena(c.equipo_id))
$$;

-- Para las reglas de acceso (la tabla de alquileres solo la lee la supervisión; estas funciones la leen por dentro).
create function public.alquilada_a_mi(p_equipo uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from alquileres a where a.equipo_id = p_equipo and a.estado = 'activo' and es_miembro(a.empresa_cliente))
$$;
create function public.me_alquila(p_empresa uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from alquileres a where a.empresa_duena = p_empresa and a.estado = 'activo' and es_miembro(a.empresa_cliente))
$$;
create function public.obra_visible_por_alquiler(p_empresa uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from alquileres a where a.estado in ('activo', 'terminado')
                  and ((a.empresa_cliente = p_empresa and es_gestor(a.empresa_duena)) or (a.empresa_duena = p_empresa and es_gestor(a.empresa_cliente))))
$$;

-- ================================================================ quién ve qué
create policy equipos_ver_alquiler on public.equipos for select to authenticated using (alquilada_a_mi(id));
create policy plantillas_ver_alquiler on public.plantillas for select to authenticated using (empresa_id is not null and me_alquila(empresa_id));
create policy jornadas_ver_alquiler on public.jornadas for select to authenticated using (es_gestor_duena(equipo_id) or ve_por_alquiler(equipo_id, inicio));
create policy fallas_ver_alquiler on public.fallas for select to authenticated using (es_gestor_duena(equipo_id) or ve_por_alquiler(equipo_id, creada_en));
create policy cargas_ver_alquiler on public.cargas_combustible for select to authenticated using (es_gestor_duena(equipo_id) or ve_por_alquiler(equipo_id, cargado_en));
create policy eventos_ver_alquiler on public.eventos_equipo for select to authenticated using (es_gestor_duena(equipo_id) or ve_por_alquiler(equipo_id, creado_en));
create policy miembros_ver_alquiler on public.miembros for select to authenticated using (miembro_visible_por_alquiler(id));
create policy obras_ver_alquiler on public.obras for select to authenticated using (obra_visible_por_alquiler(empresa_id));
create policy evidencias_ver_alquiler on storage.objects for select to authenticated using (bucket_id = 'evidencias' and public.foto_por_alquiler(name));

-- Máquinas alquiladas de una empresa, para armar las listas: entrantes (que tiene alquiladas) y salientes (propias alquiladas a otros).
create function public.ids_alquiler(p_empresa uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'activos', coalesce((select jsonb_agg(distinct equipo_id) from alquileres where empresa_cliente = p_empresa and estado = 'activo' and es_miembro(p_empresa)), '[]'),
    'todos', coalesce((select jsonb_agg(distinct equipo_id) from alquileres where (empresa_cliente = p_empresa or empresa_duena = p_empresa) and estado in ('activo', 'terminado') and es_gestor(p_empresa)), '[]'))
$$;

-- ================================================================ el acuerdo
-- p: { equipo_id, empresa_codigo, desde, hasta?, con_operador?, cliente_libera?, tarifa_hora?, tarifa_dia?, notas? }
create function public.ofrecer_alquiler(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_eq equipos; v_cli empresas; v_id uuid; v_desde date := coalesce((p->>'desde')::date, (now() at time zone 'America/Argentina/Buenos_Aires')::date);
begin
  select * into v_eq from equipos where id = (p->>'equipo_id')::uuid and activo;
  if v_eq.id is null or not es_admin(v_eq.empresa_id) then raise exception 'Solo el dueño o administración puede alquilar sus equipos' using errcode = '42501'; end if;
  select * into v_cli from empresas where slug = lower(trim(coalesce(p->>'empresa_codigo', '')));
  if v_cli.id is null then raise exception 'No hay ninguna empresa con el código "%" en Operapto', trim(coalesce(p->>'empresa_codigo', '')) using errcode = '22023'; end if;
  if v_cli.id = v_eq.empresa_id then raise exception 'Ese es el código de tu propia empresa' using errcode = '22023'; end if;
  if exists (select 1 from alquileres where equipo_id = v_eq.id and estado in ('ofrecido', 'activo')) then
    raise exception '% ya tiene un alquiler ofrecido o en curso', v_eq.codigo using errcode = '22023';
  end if;
  if (p->>'hasta') is not null and (p->>'hasta')::date < v_desde then raise exception 'El fin no puede ser antes del inicio' using errcode = '22023'; end if;
  insert into alquileres (equipo_id, empresa_duena, empresa_cliente, nombre_duena, nombre_cliente, desde, hasta, con_operador, cliente_libera, tarifa_hora, tarifa_dia, notas, ofrecido_por)
  values (v_eq.id, v_eq.empresa_id, v_cli.id, (select nombre from empresas where id = v_eq.empresa_id), v_cli.nombre, v_desde, (p->>'hasta')::date,
          coalesce((p->>'con_operador')::boolean, false), coalesce((p->>'cliente_libera')::boolean, false),
          (p->>'tarifa_hora')::numeric, (p->>'tarifa_dia')::numeric, left(nullif(trim(coalesce(p->>'notas', '')), ''), 500), mi_miembro_id(v_eq.empresa_id))
  returning id into v_id;
  perform auditar(v_eq.empresa_id, 'ofrecer_alquiler', 'equipos', v_eq.id::text, v_eq.codigo, null, jsonb_build_object('cliente', v_cli.nombre, 'desde', v_desde, 'hasta', p->>'hasta'));
  return v_id;
end $$;

create function public.responder_alquiler(p_id uuid, p_aceptar boolean) returns void language plpgsql security definer set search_path = public as $$
declare a alquileres; v_eq equipos;
begin
  select * into a from alquileres where id = p_id for update;
  if a.id is null or not es_admin(a.empresa_cliente) then raise exception 'Solo el dueño o administración de la empresa cliente puede responder' using errcode = '42501'; end if;
  if a.estado <> 'ofrecido' then raise exception 'Ese alquiler ya no está pendiente' using errcode = '22023'; end if;
  select * into v_eq from equipos where id = a.equipo_id;
  update alquileres set estado = case when p_aceptar then 'activo' else 'rechazado' end, respondido_por = mi_miembro_id(a.empresa_cliente),
         activado_en = case when p_aceptar then now() end, med_inicio = case when p_aceptar then v_eq.ultimo_medidor end where id = p_id;
  perform auditar(a.empresa_cliente, case when p_aceptar then 'aceptar_alquiler' else 'rechazar_alquiler' end, 'equipos', v_eq.id::text, v_eq.codigo || ' de ' || a.nombre_duena, null, null);
  perform auditar(a.empresa_duena, case when p_aceptar then 'aceptar_alquiler' else 'rechazar_alquiler' end, 'equipos', v_eq.id::text, v_eq.codigo, null, jsonb_build_object('cliente', a.nombre_cliente));
end $$;

-- Terminar (cualquiera de las dos, si no hay una jornada abierta del cliente) o cancelar una oferta (la dueña).
create function public.terminar_alquiler(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare a alquileres; v_eq equipos; v_por uuid;
begin
  select * into a from alquileres where id = p_id for update;
  if a.id is null or not (es_admin(a.empresa_duena) or es_admin(a.empresa_cliente)) then raise exception 'No tenés permiso' using errcode = '42501'; end if;
  select * into v_eq from equipos where id = a.equipo_id;
  v_por := coalesce(mi_miembro_id(a.empresa_duena), mi_miembro_id(a.empresa_cliente));
  if a.estado = 'ofrecido' then
    if not es_admin(a.empresa_duena) then raise exception 'Para no aceptarlo, tocá Rechazar' using errcode = '22023'; end if;
    update alquileres set estado = 'cancelado', terminado_por = v_por, terminado_en = now() where id = p_id;
    return;
  end if;
  if a.estado <> 'activo' then raise exception 'Ese alquiler ya terminó' using errcode = '22023'; end if;
  if exists (select 1 from jornadas where equipo_id = a.equipo_id and empresa_id = a.empresa_cliente and estado = 'abierta') then
    raise exception 'Hay una jornada abierta del cliente con %: hay que cerrarla antes de terminar el alquiler', v_eq.codigo using errcode = '22023';
  end if;
  update alquileres set estado = 'terminado', terminado_por = v_por, terminado_en = now(), med_fin = v_eq.ultimo_medidor where id = p_id;
  perform auditar(a.empresa_duena, 'terminar_alquiler', 'equipos', v_eq.id::text, v_eq.codigo, null, jsonb_build_object('cliente', a.nombre_cliente));
  perform auditar(a.empresa_cliente, 'terminar_alquiler', 'equipos', v_eq.id::text, v_eq.codigo || ' de ' || a.nombre_duena, null, null);
end $$;

-- La dueña decide si el cliente puede liberar la máquina bloqueada.
create function public.permiso_liberar_alquiler(p_id uuid, p_permitir boolean) returns void language plpgsql security definer set search_path = public as $$
declare a alquileres;
begin
  select * into a from alquileres where id = p_id;
  if a.id is null or not es_gestor(a.empresa_duena) then raise exception 'Solo la empresa dueña de la máquina decide esto' using errcode = '42501'; end if;
  if a.estado not in ('ofrecido', 'activo') then raise exception 'Ese alquiler ya terminó' using errcode = '22023'; end if;
  update alquileres set cliente_libera = p_permitir where id = p_id;
  perform auditar(a.empresa_duena, 'permiso_liberar_alquiler', 'equipos', a.equipo_id::text, (select codigo from equipos where id = a.equipo_id), null, jsonb_build_object('cliente_libera', p_permitir));
end $$;

-- Resumen para cobrar: uso de la máquina durante el alquiler (todas las empresas), días con uso, fallas, bloqueos y combustible.
create function public.resumen_alquiler(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a alquileres; v jsonb; t0 timestamptz; t1 timestamptz;
begin
  select * into a from alquileres where id = p_id;
  if a.id is null or not (es_gestor(a.empresa_duena) or es_gestor(a.empresa_cliente)) then raise exception 'No tenés permiso' using errcode = '42501'; end if;
  t0 := a.activado_en; t1 := coalesce(a.terminado_en, now());
  if t0 is null then return jsonb_build_object('uso', 0, 'dias', 0, 'jornadas', 0); end if;
  select jsonb_build_object(
    'jornadas', count(*) filter (where j.estado <> 'rechazada'),
    'uso', coalesce(sum(j.uso), 0),
    'dias', count(distinct (j.inicio at time zone 'America/Argentina/Buenos_Aires')::date) filter (where j.estado <> 'rechazada'),
    'dias_calendario', greatest(1, (t1::date - t0::date) + 1),
    'jornadas_cliente', count(*) filter (where j.empresa_id = a.empresa_cliente and j.estado <> 'rechazada'),
    'jornadas_duena', count(*) filter (where j.empresa_id = a.empresa_duena and j.estado <> 'rechazada'),
    'fallas', (select count(*) from fallas f where f.equipo_id = a.equipo_id and f.creada_en between t0 and t1),
    'criticas', (select count(*) from fallas f where f.equipo_id = a.equipo_id and f.creada_en between t0 and t1 and f.critica),
    'bloqueos', (select count(*) from eventos_equipo ev where ev.equipo_id = a.equipo_id and ev.tipo = 'bloqueo' and ev.creado_en between t0 and t1),
    'litros', (select coalesce(sum(litros), 0) from cargas_combustible c where c.equipo_id = a.equipo_id and c.cargado_en between t0 and t1),
    'med_inicio', a.med_inicio, 'med_actual', coalesce(a.med_fin, (select ultimo_medidor from equipos where id = a.equipo_id)))
    into v from jornadas j where j.equipo_id = a.equipo_id and j.inicio between t0 and t1;
  return v || jsonb_build_object('a_cobrar', case when a.tarifa_hora is not null and (select medidor from equipos where id = a.equipo_id) = 'horas' then round((v->>'uso')::numeric * a.tarifa_hora)
                                                  when a.tarifa_dia is not null then round((v->>'dias')::numeric * a.tarifa_dia) end);
end $$;

-- ================================================================ liberar, reparar, avisos y asignaciones
create or replace function public.liberar_equipo(p_equipo uuid, p_reparacion text)
returns void language plpgsql security definer set search_path = public as $$
declare v_eq equipos; v_m uuid; v_emp uuid;
begin
  select * into v_eq from equipos where id = p_equipo for update;
  if v_eq.id is null then raise exception 'Equipo no encontrado' using errcode = 'P0002'; end if;
  if es_gestor(v_eq.empresa_id) then v_emp := v_eq.empresa_id;
  else
    select a.empresa_cliente into v_emp from alquileres a where a.equipo_id = p_equipo and a.estado = 'activo' and es_gestor(a.empresa_cliente);
    if v_emp is null then raise exception 'Equipo no encontrado' using errcode = 'P0002'; end if;
    if not exists (select 1 from alquileres where equipo_id = p_equipo and estado = 'activo' and empresa_cliente = v_emp and cliente_libera) then
      raise exception 'La empresa dueña de % no te permitió liberarlo: avisale para que lo revise', v_eq.codigo using errcode = '42501';
    end if;
  end if;
  if v_eq.estado <> 'bloqueado' then raise exception 'El equipo no está bloqueado' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reparacion, ''))) < 3 then raise exception 'Contá qué se reparó antes de liberar' using errcode = 'P0001'; end if;
  v_m := mi_miembro_id(v_emp);
  update fallas set estado = 'reparada', reparada_por = v_m, reparada_en = now(), reparacion = trim(p_reparacion)
   where equipo_id = p_equipo and estado = 'abierta' and critica;
  perform set_config('checkobra.rpc', 'on', true);
  update equipos set estado = 'operativo', motivo_bloqueo = null, bloqueado_en = null, bloqueo_jornada_id = null where id = p_equipo;
  perform set_config('checkobra.rpc', 'off', true);
  insert into eventos_equipo (empresa_id, equipo_id, tipo, detalle, miembro_id, jornada_id)
  values (v_emp, p_equipo, 'liberacion', trim(p_reparacion), v_m, v_eq.bloqueo_jornada_id);
end $$;

create or replace function public.reparar_falla(p_falla uuid, p_reparacion text)
returns void language plpgsql security definer set search_path = public as $$
declare v_f fallas; v_emp uuid;
begin
  select * into v_f from fallas where id = p_falla for update;
  if v_f.id is null then raise exception 'Falla no encontrada' using errcode = 'P0002'; end if;
  v_emp := case when es_gestor(v_f.empresa_id) then v_f.empresa_id when es_gestor_duena(v_f.equipo_id) then duena_de(v_f.equipo_id) end;
  if v_emp is null then raise exception 'Falla no encontrada' using errcode = 'P0002'; end if;
  -- En una máquina alquilada, una falla crítica la da por reparada la dueña (o el cliente si ella lo permitió).
  if v_f.critica and v_emp <> duena_de(v_f.equipo_id)
     and not exists (select 1 from alquileres where equipo_id = v_f.equipo_id and estado = 'activo' and empresa_cliente = v_emp and cliente_libera) then
    raise exception 'Esta falla crítica la tiene que dar por reparada la empresa dueña de la máquina' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reparacion, ''))) < 3 then raise exception 'Contá qué se reparó' using errcode = 'P0001'; end if;
  update fallas set estado = 'reparada', reparada_por = mi_miembro_id(v_emp), reparada_en = now(), reparacion = trim(p_reparacion)
   where id = p_falla and estado = 'abierta';
end $$;

-- El aviso de equipo bloqueado le llega también a la dueña cuando la bloqueó el cliente.
create or replace function public.avisar_bloqueo() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'bloqueo' then
    insert into notificaciones (empresa_id, tipo, equipo_id, jornada_id, datos)
    select x.emp, 'equipo_bloqueado', new.equipo_id, new.jornada_id,
           jsonb_build_object('codigo', e.codigo, 'equipo', e.nombre, 'motivo', new.detalle, 'operario', m.nombre, 'obra', o.nombre, 'cuando', new.creado_en,
                              'empresa', (select nombre from empresas where id = x.emp),
                              'cliente', case when x.emp <> new.empresa_id then (select nombre from empresas where id = new.empresa_id) end)
      from equipos e
      cross join lateral (select new.empresa_id as emp union select e.empresa_id) x
      left join miembros m on m.id = new.miembro_id
      left join jornadas j on j.id = new.jornada_id
      left join obras o on o.id = j.obra_id
     where e.id = new.equipo_id;
  end if;
  return new;
end $$;

-- Las asignaciones de equipos son de la propia flota: una máquina alquilada no las exige.
create or replace function public.exigir_asignacion() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if duena_de(new.equipo_id) = new.empresa_id
     and exists (select 1 from asignaciones where miembro_id = new.operario_id and equipo_id is not null)
     and not exists (select 1 from asignaciones where miembro_id = new.operario_id and equipo_id = new.equipo_id) then
    raise exception 'No tenés asignado el equipo %', (select codigo from equipos where id = new.equipo_id) using errcode = 'P0001';
  end if;
  if new.obra_id is not null and exists (select 1 from asignaciones where miembro_id = new.operario_id and obra_id is not null)
     and not exists (select 1 from asignaciones where miembro_id = new.operario_id and obra_id = new.obra_id) then
    raise exception 'No tenés asignada la obra %', (select nombre from obras where id = new.obra_id) using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Equipos en uso: también los alquilados (los usa la otra empresa) y los propios que usa el cliente.
create or replace function public.equipos_en_uso(p_empresa uuid)
returns table (equipo_id uuid, operario text, desde timestamptz) language sql stable security definer set search_path = public as $$
  select j.equipo_id, m.nombre, j.inicio
    from jornadas j join miembros m on m.id = j.operario_id
   where j.estado = 'abierta' and es_miembro(p_empresa)
     and (j.empresa_id = p_empresa or duena_de(j.equipo_id) = p_empresa
          or j.equipo_id in (select equipo_id from alquileres where empresa_cliente = p_empresa and estado = 'activo'))
$$;

-- ================================================================ checklist, carga y costos con máquinas alquiladas

create or replace function public.enviar_checklist(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare
  v_eq        equipos;
  v_pl        plantillas;
  v_miembro   uuid;
  v_existente jornadas;
  v_sec       jsonb;
  v_item      jsonb;
  v_r         jsonb;
  v_v         text;
  v_total     int := 0;
  v_fallas    int := 0;
  v_crit      int := 0;
  v_alertas   int := 0;
  v_motivos   text[] := '{}';
  v_resultado resultado_checklist;
  v_jid       uuid;
  v_dur       int := coalesce((p->>'dur_checklist_s')::int, 0);
  v_med       numeric := (p->>'med_ini')::numeric;
  v_prefijo   text;
  v_inicio    timestamptz := least(coalesce((p->>'inicio')::timestamptz, now()), now());
  v_semanal   boolean;
  v_pend      text[];
  v_toca      boolean;
  v_emp       uuid;
begin
  select * into v_eq from equipos where id = (p->>'equipo_id')::uuid and activo for update;
  if not found then raise exception 'Equipo no encontrado' using errcode = 'P0002'; end if;

  v_emp := empresa_operadora(v_eq.id);
  v_miembro := mi_miembro_id(v_emp);
  if v_miembro is null then raise exception 'El equipo % no es de tu empresa (o ya no lo tenés alquilado)', v_eq.codigo using errcode = '42501'; end if;

  select * into v_existente from jornadas where empresa_id = v_emp and client_id = (p->>'client_id')::uuid;
  if found then
    return jsonb_build_object('jornada_id', v_existente.id, 'resultado', v_existente.resultado, 'repetido', true);
  end if;

  if v_eq.estado = 'bloqueado' then raise exception 'El equipo % está bloqueado: %', v_eq.codigo, v_eq.motivo_bloqueo using errcode = 'P0001'; end if;
  if v_eq.estado = 'fuera_servicio' then raise exception 'El equipo % está fuera de servicio', v_eq.codigo using errcode = 'P0001'; end if;
  if exists (select 1 from jornadas where equipo_id = v_eq.id and estado = 'abierta') then
    raise exception 'El equipo % ya tiene una jornada abierta', v_eq.codigo using errcode = 'P0001';
  end if;
  if exists (select 1 from jornadas where operario_id = v_miembro and estado = 'abierta') then
    raise exception 'Tenés una jornada abierta: cerrala antes de iniciar otra' using errcode = 'P0001';
  end if;
  if (p->>'obra_id') is not null and not exists (select 1 from obras where id = (p->>'obra_id')::uuid and empresa_id = v_emp and activa) then
    raise exception 'Obra no válida' using errcode = 'P0001';
  end if;
  if v_med is null or v_med < 0 then raise exception 'Falta el medidor inicial' using errcode = 'P0001'; end if;
  if v_eq.ultimo_medidor is not null and v_med < v_eq.ultimo_medidor then
    raise exception 'El medidor inicial (%) es menor al último registrado (%)', v_med, v_eq.ultimo_medidor using errcode = 'P0001';
  end if;
  if coalesce((p->>'declaracion')::boolean, false) is not true then
    raise exception 'Falta aceptar la declaración' using errcode = 'P0001';
  end if;

  v_prefijo := v_emp::text || '/' || auth.uid()::text || '/';
  if left(coalesce(p->>'selfie_path', ''), length(v_prefijo)) <> v_prefijo
     or left(coalesce(p->>'firma_path', ''), length(v_prefijo)) <> v_prefijo then
    raise exception 'Foto o firma inválida' using errcode = 'P0001';
  end if;
  if left(coalesce(p->>'medidor_foto_path', ''), length(v_prefijo)) <> v_prefijo then
    raise exception 'Falta la foto del % ', case v_eq.medidor when 'km' then 'odómetro' else 'horómetro' end using errcode = 'P0001';
  end if;

  v_pl := plantilla_vigente(v_eq.empresa_id, v_eq.plantilla_clave);   -- el checklist de la máquina lo define la dueña
  if v_pl.id is null then raise exception 'El equipo no tiene plantilla de checklist' using errcode = 'P0001'; end if;

  -- Semanales que todavía no se controlaron esta semana (un segundo checklist del mismo día no los repite).
  v_pend := periodicos_pendientes(v_eq.id, (v_inicio at time zone 'America/Argentina/Buenos_Aires')::date);
  for v_sec in select * from jsonb_array_elements(v_pl.secciones) loop
    for v_item in select * from jsonb_array_elements(v_sec->'items') loop
      v_r := p->'respuestas'->(v_item->>'id');
      v_v := v_r->>'v';
      -- Un punto semanal es obligatorio el día que le toca; otro día se acepta si viene (control atrasado).
      v_semanal := v_item->'frecuencia'->>'tipo' = 'semanal';
      v_toca := not v_semanal or (dia_iso(v_inicio) = (v_item->'frecuencia'->>'dia')::int and (v_item->>'id') = any(v_pend));
      if v_v is null and not v_toca then continue; end if;
      v_total := v_total + 1;
      if v_v is null or v_v not in ('ok', 'falla', 'na') then
        raise exception 'Falta responder: %', v_item->>'texto' using errcode = 'P0001';
      end if;
      if v_v = 'na' and coalesce((v_item->>'critico')::boolean, false) then
        raise exception 'Un punto crítico no puede quedar como No aplica: %', v_item->>'texto' using errcode = 'P0001';
      end if;
      if (v_r->>'foto') is not null and left(v_r->>'foto', length(v_prefijo)) <> v_prefijo then
        raise exception 'Foto inválida en: %', v_item->>'texto' using errcode = 'P0001';
      end if;
      if v_item->>'foto' = 'obligatoria' and v_v <> 'na' and (v_r->>'foto') is null then
        raise exception 'Falta la foto: %', v_item->>'texto' using errcode = 'P0001';
      end if;
      if v_v = 'falla' then
        if length(trim(coalesce(v_r->>'nota', ''))) = 0 then
          raise exception 'Describí la falla: %', v_item->>'texto' using errcode = 'P0001';
        end if;
        v_fallas := v_fallas + 1;
        if coalesce((v_item->>'critico')::boolean, false) then
          v_crit := v_crit + 1;
          v_motivos := v_motivos || (v_item->>'texto');
        elsif coalesce((v_item->>'alerta')::boolean, false) then
          v_alertas := v_alertas + 1;
        end if;
      end if;
    end loop;
  end loop;

  v_resultado := case when v_crit > 0 then 'no_apto' when v_fallas > 0 then 'observaciones' else 'apto' end;

  insert into jornadas (empresa_id, client_id, equipo_id, operario_id, obra_id, plantilla_id, estado, resultado,
    inicio, med_ini, lat, lng, precision_m, ubic_ref, selfie_path, firma_path, medidor_foto_path, respuestas, total_items,
    n_fallas, n_criticas, n_alertas, dur_checklist_s, rapido, motivo_rapido)
  values (v_emp, (p->>'client_id')::uuid, v_eq.id, v_miembro, (p->>'obra_id')::uuid, v_pl.id,
    case when v_resultado = 'no_apto' then 'rechazada'::estado_jornada else 'abierta'::estado_jornada end, v_resultado,
    v_inicio, v_med,
    (p->>'lat')::double precision, (p->>'lng')::double precision, (p->>'precision_m')::double precision,
    nullif(trim(coalesce(p->>'ubic_ref', '')), ''), p->>'selfie_path', p->>'firma_path', p->>'medidor_foto_path', p->'respuestas', v_total,
    v_fallas, v_crit, v_alertas, v_dur, v_dur < 120, nullif(trim(coalesce(p->>'motivo_rapido', '')), ''))
  returning id into v_jid;

  insert into fallas (empresa_id, jornada_id, equipo_id, origen, item_id, seccion, texto, critica, grave, nota, foto_path)
  select v_emp, v_jid, v_eq.id, 'checklist', it->>'id', s->>'titulo', it->>'texto',
         coalesce((it->>'critico')::boolean, false), coalesce((it->>'alerta')::boolean, false),
         trim(p->'respuestas'->(it->>'id')->>'nota'), p->'respuestas'->(it->>'id')->>'foto'
    from jsonb_array_elements(v_pl.secciones) s, jsonb_array_elements(s->'items') it
   where p->'respuestas'->(it->>'id')->>'v' = 'falla';

  perform set_config('checkobra.rpc', 'on', true);
  if v_resultado = 'no_apto' then
    update equipos set estado = 'bloqueado', motivo_bloqueo = array_to_string(v_motivos, ' · '),
           bloqueado_en = now(), bloqueo_jornada_id = v_jid, ultimo_medidor = v_med
     where id = v_eq.id;
    insert into eventos_equipo (empresa_id, equipo_id, tipo, detalle, miembro_id, jornada_id)
    values (v_emp, v_eq.id, 'bloqueo', array_to_string(v_motivos, ' · '), v_miembro, v_jid);
  else
    update equipos set ultimo_medidor = v_med where id = v_eq.id;
  end if;
  perform set_config('checkobra.rpc', 'off', true);

  return jsonb_build_object('jornada_id', v_jid, 'resultado', v_resultado, 'fallas', v_fallas, 'criticas', v_crit, 'alertas', v_alertas, 'repetido', false);
end $$;

create or replace function public.registrar_carga(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare v_eq equipos; v_m uuid; v_ex cargas_combustible; v_id uuid; v_l numeric := (p->>'litros')::numeric; v_med numeric := (p->>'medidor')::numeric;
        v_pref text; v_ult numeric; v_tq uuid := (p->>'tanque_id')::uuid; v_origen text := coalesce(p->>'origen', 'surtidor_propio');
        v_cuando timestamptz; a ajustes_combustible; v_vale vales_combustible; v_al jsonb := '[]'; v_ant cargas_combustible; v_esp numeric; v_ref numeric; v_precio numeric;
        v_tot numeric; v_emp uuid;
begin
  select * into v_eq from equipos where id = (p->>'equipo_id')::uuid and activo;
  if not found then raise exception 'Equipo no encontrado' using errcode = 'P0002'; end if;
  v_emp := empresa_operadora(v_eq.id);
  v_m := mi_miembro_id(v_emp);
  if v_m is null then raise exception 'El equipo % no es de tu empresa (o ya no lo tenés alquilado)', v_eq.codigo using errcode = '42501'; end if;
  select * into v_ex from cargas_combustible where empresa_id = v_emp and client_id = (p->>'client_id')::uuid;
  if found then return jsonb_build_object('carga_id', v_ex.id, 'repetido', true, 'control', v_ex.control, 'alertas', v_ex.alertas); end if;
  if v_l is null or v_l <= 0 then raise exception 'Indicá los litros cargados' using errcode = 'P0001'; end if;
  if v_eq.capacidad_tanque is not null and v_l > v_eq.capacidad_tanque * 1.05 then
    raise exception 'Se cargaron % L y el tanque de % es de % L. Revisá el número.', v_l, v_eq.codigo, v_eq.capacidad_tanque using errcode = 'P0001';
  end if;
  v_cuando := least(coalesce((p->>'cargado_en')::timestamptz, now()), now());
  if v_med is not null then
    select max(medidor) into v_ult from cargas_combustible where equipo_id = v_eq.id and cargado_en < v_cuando;
    if v_ult is not null and v_med < v_ult then
      raise exception 'El % (%) es menor al de la carga anterior (%)', case v_eq.medidor when 'km' then 'odómetro' else 'horómetro' end, v_med, v_ult using errcode = 'P0001';
    end if;
  end if;
  if (p->>'obra_id') is not null and not exists (select 1 from obras where id = (p->>'obra_id')::uuid and empresa_id = v_emp) then
    raise exception 'Obra no válida' using errcode = 'P0001';
  end if;
  if v_tq is not null and not exists (select 1 from tanques where id = v_tq and empresa_id = v_emp and activo) then
    raise exception 'Tanque no válido' using errcode = 'P0001';
  end if;
  if v_tq is null and v_origen in ('surtidor_propio', 'cisterna') and (select count(*) from tanques where empresa_id = v_emp and activo) = 1 then
    select id into v_tq from tanques where empresa_id = v_emp and activo;
  end if;
  if v_tq is not null and v_origen not in ('surtidor_propio', 'cisterna') then v_tq := null; end if;
  v_pref := v_emp::text || '/' || auth.uid()::text || '/';
  if (p->>'foto_path') is not null and left(p->>'foto_path', length(v_pref)) <> v_pref then raise exception 'Foto inválida' using errcode = 'P0001'; end if;
  a := ajustes_combustible_de(v_emp);

  -- ---------- vale (nunca rechaza la carga: el combustible ya está en el equipo; lo que no cierra queda observado)
  if (p->>'vale_id') is not null then select * into v_vale from vales_combustible where id = (p->>'vale_id')::uuid and empresa_id = v_emp;
  elsif nullif(p->>'vale_codigo', '') is not null then select * into v_vale from vales_combustible where empresa_id = v_emp and codigo = upper(trim(p->>'vale_codigo'));
  end if;
  if (p->>'vale_id') is not null or nullif(p->>'vale_codigo', '') is not null then
    if v_vale.id is null then v_al := v_al || jsonb_build_object('k', 'vale_invalido', 't', 'El vale no existe');
    elsif v_vale.estado = 'usado' then v_al := v_al || jsonb_build_object('k', 'vale_usado', 't', format('El vale %s ya se había usado', v_vale.numero)); v_vale.id := null;
    elsif v_vale.estado = 'anulado' then v_al := v_al || jsonb_build_object('k', 'vale_anulado', 't', format('El vale %s estaba anulado', v_vale.numero)); v_vale.id := null;
    elsif v_vale.estado = 'pedido' then v_al := v_al || jsonb_build_object('k', 'vale_sin_aprobar', 't', format('El vale %s todavía no estaba aprobado', v_vale.numero));
    elsif v_vale.vence_en is not null and v_vale.vence_en < v_cuando then v_al := v_al || jsonb_build_object('k', 'vale_vencido', 't', format('El vale %s estaba vencido', v_vale.numero));
    end if;
    if v_vale.id is not null then
      if v_vale.equipo_id <> v_eq.id then v_al := v_al || jsonb_build_object('k', 'vale_otro_equipo', 't', format('El vale %s era para %s', v_vale.numero, (select codigo from equipos where id = v_vale.equipo_id))); end if;
      if v_l > v_vale.litros_max * 1.02 then v_al := v_al || jsonb_build_object('k', 'vale_excedido', 't', format('Cargó %s L con un vale de %s L', fnum(v_l), fnum(v_vale.litros_max))); end if;
      if v_vale.origen is not null and v_vale.origen <> v_origen then v_al := v_al || jsonb_build_object('k', 'vale_origen', 't', 'Cargó en otro lugar que el indicado en el vale'); end if;
    end if;
  elsif a.exigir_vale then
    v_al := v_al || jsonb_build_object('k', 'sin_vale', 't', 'Carga sin vale');
  end if;

  -- ---------- cupos del equipo (con esta carga)
  if v_eq.cupo_dia_l is not null then v_tot := litros_equipo(v_eq.id, inicio_periodo('day', v_cuando)) + v_l;
    if v_tot > v_eq.cupo_dia_l then v_al := v_al || jsonb_build_object('k', 'cupo_dia', 't', format('Pasó el cupo diario: %s L de %s L', fnum(v_tot), fnum(v_eq.cupo_dia_l))); end if; end if;
  if v_eq.cupo_semana_l is not null then v_tot := litros_equipo(v_eq.id, inicio_periodo('week', v_cuando)) + v_l;
    if v_tot > v_eq.cupo_semana_l then v_al := v_al || jsonb_build_object('k', 'cupo_semana', 't', format('Pasó el cupo semanal: %s L de %s L', fnum(v_tot), fnum(v_eq.cupo_semana_l))); end if; end if;
  if v_eq.cupo_mes_l is not null then v_tot := litros_equipo(v_eq.id, inicio_periodo('month', v_cuando)) + v_l;
    if v_tot > v_eq.cupo_mes_l then v_al := v_al || jsonb_build_object('k', 'cupo_mes', 't', format('Pasó el cupo mensual: %s L de %s L', fnum(v_tot), fnum(v_eq.cupo_mes_l))); end if; end if;

  -- ---------- consumo: litros contra lo que avanzó el medidor desde la carga anterior
  select * into v_ant from cargas_combustible where equipo_id = v_eq.id and cargado_en < v_cuando order by cargado_en desc limit 1;
  if v_ant.id is not null and v_cuando - v_ant.cargado_en < interval '2 hours' then
    v_al := v_al || jsonb_build_object('k', 'seguida', 't', format('Otra carga de %s L hace %s min', fnum(v_ant.litros), round(extract(epoch from v_cuando - v_ant.cargado_en) / 60)));
  end if;
  if v_med is not null and v_ant.medidor is not null then
    if v_med <= v_ant.medidor and v_l > greatest(20, coalesce(v_eq.capacidad_tanque, 200) * 0.1) then
      v_al := v_al || jsonb_build_object('k', 'sin_avance', 't', format('El %s no avanzó desde la carga anterior', case v_eq.medidor when 'km' then 'odómetro' else 'horómetro' end));
    elsif v_eq.consumo_referencia is not null and v_med > v_ant.medidor then
      v_esp := (v_med - v_ant.medidor) * v_eq.consumo_referencia / case v_eq.medidor when 'km' then 100 else 1 end;
      if v_l > v_esp * 1.5 + coalesce(v_eq.capacidad_tanque, 200) * 0.1 then
        v_al := v_al || jsonb_build_object('k', 'consumo_alto', 't', format('Cargó %s L y, por lo que trabajó (%s %s), se esperaban unos %s L',
                  fnum(v_l), fnum(v_med - v_ant.medidor), case v_eq.medidor when 'km' then 'km' else 'h' end, round(v_esp)));
      end if;
    end if;
  end if;

  -- ---------- precio
  v_precio := (p->>'precio_litro')::numeric;
  if v_precio is not null then
    v_ref := coalesce(precio_tanque(v_tq, v_cuando), (select precio_gasoil from empresas where id = v_emp));
    if v_ref is not null and v_precio > v_ref * (1 + a.tolerancia_precio / 100.0) then
      v_al := v_al || jsonb_build_object('k', 'precio_alto', 't', format('Precio $ %s por litro: %s %% más que el de referencia ($ %s)', fnum(v_precio), round(100 * (v_precio / v_ref - 1)), fnum(v_ref)));
    end if;
  end if;

  insert into cargas_combustible (empresa_id, client_id, equipo_id, miembro_id, obra_id, cargado_en, litros, medidor, tanque_lleno, origen, proveedor, precio_litro,
                                  foto_path, notas, tanque_id, vale_id, control, alertas)
  values (v_emp, (p->>'client_id')::uuid, v_eq.id, v_m, coalesce((p->>'obra_id')::uuid, v_vale.obra_id), v_cuando, v_l, v_med,
          coalesce((p->>'tanque_lleno')::boolean, true), v_origen, coalesce(nullif(trim(coalesce(p->>'proveedor', '')), ''), v_vale.proveedor),
          v_precio, p->>'foto_path', nullif(trim(coalesce(p->>'notas', '')), ''), v_tq, v_vale.id,
          case when jsonb_array_length(v_al) > 0 then 'observada' else 'ok' end, v_al)
  returning id into v_id;
  if v_vale.id is not null and v_vale.estado in ('emitido', 'pedido') then
    update vales_combustible set estado = 'usado', usado_en = v_cuando, carga_id = v_id where id = v_vale.id;
  end if;

  if v_med is not null then
    perform set_config('checkobra.rpc', 'on', true);
    update equipos set ultimo_medidor = greatest(coalesce(ultimo_medidor, 0), v_med) where id = v_eq.id;
    perform set_config('checkobra.rpc', 'off', true);
  end if;
  return jsonb_build_object('carga_id', v_id, 'repetido', false, 'tanque_id', v_tq, 'control', case when jsonb_array_length(v_al) > 0 then 'observada' else 'ok' end, 'alertas', v_al);
end $$;

create or replace function public.costos_por_obra(p_empresa uuid, p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; tz constant text := 'America/Argentina/Buenos_Aires'; v_admin boolean := es_admin(p_empresa);
        v_tarjetero boolean := exists (select 1 from marcaciones where empresa_id = p_empresa and anulada_en is null
                                        and cuando >= (p_desde::timestamp at time zone tz) and cuando < ((p_hasta + 1)::timestamp at time zone tz));
begin
  if not es_gestor(p_empresa) then raise exception 'No tenés permiso' using errcode = '42501'; end if;
  with j as (
    select j.equipo_id, coalesce(j.obra_id::text, '-') as obra, (j.inicio at time zone tz)::date as dia, coalesce(j.uso, 0) as uso,
           -- mano de obra: horas reales de la jornada (inicio a cierre, hasta 16 h) × costo por hora del operario (solo administración)
           case when v_admin and not v_tarjetero and j.fin is not null then least(extract(epoch from (j.fin - j.inicio)) / 3600, 16) * cp.costo_hora end as mano_obra
      from jornadas j left join costos_personal cp on cp.miembro_id = j.operario_id where j.empresa_id = p_empresa and (j.inicio at time zone tz)::date between p_desde and p_hasta and j.estado <> 'rechazada'
  ),
  c0 as (
    select c.equipo_id, coalesce(c.obra_id::text, '-') as obra, c.litros, public.precio_carga(c) as precio, c.precio_litro is null as estimado
      from cargas_combustible c where c.empresa_id = p_empresa and (c.cargado_en at time zone tz)::date between p_desde and p_hasta
  ),
  comb as (
    select equipo_id, obra, sum(litros) as litros, sum(litros * precio) as pesos,
           sum(case when estimado and precio is not null then litros * precio else 0 end) as pesos_est,
           sum(case when precio is null then litros else 0 end) as litros_sin_precio
      from c0 group by 1, 2
  ),
  eo as (    -- equipo × obra: donde trabajó, y donde se le cargó combustible aunque no haya jornada
    select equipo_id, obra, count(distinct dia) as dias, sum(uso) as uso, sum(mano_obra) as mano_obra from j group by 1, 2
    union all
    select c.equipo_id, c.obra, 0, 0, null from comb c
     where c.obra <> '-' and not exists (select 1 from j where j.equipo_id = c.equipo_id and j.obra = c.obra)
  ),
  tot as (select equipo_id, sum(uso) as uso, sum(dias) as dias from eo group by 1),
  rep as (
    select equipo_id, sum(costo) as pesos from mantenimientos where empresa_id = p_empresa and realizado_en between p_desde and p_hasta and costo is not null group by 1
  ),
  fila as (
    select eo.equipo_id, eo.obra, eo.dias, eo.uso, eo.mano_obra, e.medidor, case when al.hay then al.tarifa_hora else e.tarifa_hora end as tarifa_hora, case when al.hay then al.tarifa_dia else e.tarifa_dia end as tarifa_dia,
           case when coalesce(t.uso, 0) > 0 then eo.uso / t.uso when t.dias > 0 then eo.dias::numeric / t.dias else 0 end as prop,
           case when (case when al.hay then al.tarifa_hora else e.tarifa_hora end) is not null and e.medidor = 'horas' then eo.uso * (case when al.hay then al.tarifa_hora else e.tarifa_hora end)
                when (case when al.hay then al.tarifa_dia else e.tarifa_dia end) is not null then eo.dias * (case when al.hay then al.tarifa_dia else e.tarifa_dia end) end as costo_equipo
      from eo join equipos e on e.id = eo.equipo_id join tot t on t.equipo_id = eo.equipo_id
      -- máquina alquilada a esta empresa: vale la tarifa del alquiler, no la interna de la dueña
      left join lateral (select true as hay, x.tarifa_hora, x.tarifa_dia from alquileres x
                          where x.equipo_id = eo.equipo_id and x.empresa_cliente = p_empresa and x.estado in ('activo', 'terminado')
                          order by x.activado_en desc limit 1) al on true
  ),
  final as (
    select f.*,
           coalesce((select litros from comb c where c.equipo_id = f.equipo_id and c.obra = f.obra), 0)
             + f.prop * coalesce((select litros from comb c where c.equipo_id = f.equipo_id and c.obra = '-'), 0) as litros,
           coalesce((select pesos from comb c where c.equipo_id = f.equipo_id and c.obra = f.obra), 0)
             + f.prop * coalesce((select pesos from comb c where c.equipo_id = f.equipo_id and c.obra = '-'), 0) as combustible,
           coalesce((select pesos_est from comb c where c.equipo_id = f.equipo_id and c.obra = f.obra), 0)
             + f.prop * coalesce((select pesos_est from comb c where c.equipo_id = f.equipo_id and c.obra = '-'), 0) as combustible_est,
           f.prop * coalesce((select pesos from rep r where r.equipo_id = f.equipo_id), 0) as reparaciones
      from fila f
  ),
  mo as (    -- tarjetero: horas y pesos por obra (pesos solo para administración)
    select coalesce(t.obra_id::text, '-') as obra, sum(t.horas) as horas, count(distinct t.miembro_id) as personas,
           sum((t.normales + 1.5 * t.al50 + 2 * t.al100) * cp.costo_hora) as pesos,
           sum(t.horas) filter (where cp.costo_hora is null) as horas_sin_costo
      from asistencia_tramos(p_empresa, p_desde, p_hasta) t left join costos_personal cp on cp.miembro_id = t.miembro_id
     where v_tarjetero group by 1
  )
  select jsonb_build_object(
    'filas', coalesce((select jsonb_agg(jsonb_build_object(
        'obra_id', nullif(f.obra, '-'), 'obra', coalesce(o.nombre, 'Sin obra'),
        'equipo_id', f.equipo_id, 'codigo', e.codigo, 'equipo', e.nombre, 'medidor', f.medidor,
        'dias', f.dias, 'uso', round(f.uso, 1), 'tarifa_hora', f.tarifa_hora, 'tarifa_dia', f.tarifa_dia,
        'costo_equipo', round(f.costo_equipo, 0), 'litros', round(f.litros, 1), 'combustible', round(f.combustible, 0),
        'combustible_estimado', round(f.combustible_est, 0), 'reparaciones', round(f.reparaciones, 0), 'mano_obra', round(f.mano_obra, 0),
        'total', round(coalesce(f.costo_equipo, 0) + f.combustible + f.reparaciones + coalesce(f.mano_obra, 0), 0)) order by o.nombre nulls last, e.codigo)
      from final f join equipos e on e.id = f.equipo_id left join obras o on o.id::text = f.obra), '[]'),
    'sin_tarifa', coalesce((select jsonb_agg(distinct e.codigo) from eo join equipos e on e.id = eo.equipo_id
                              where eo.uso > 0 and e.tarifa_dia is null and (e.tarifa_hora is null or e.medidor = 'km')), '[]'),
    'reparaciones_sin_uso', coalesce((select sum(r.pesos) from rep r where not exists (select 1 from eo where eo.equipo_id = r.equipo_id)), 0),
    'combustible_sin_uso', coalesce((select sum(c.pesos) from comb c where not exists (select 1 from eo where eo.equipo_id = c.equipo_id)), 0),
    'litros_sin_precio', coalesce((select sum(litros_sin_precio) from comb), 0),
    'precio_referencia', (select precio_gasoil from empresas where id = p_empresa),
    'con_mano_obra', v_admin and exists (select 1 from costos_personal where empresa_id = p_empresa),
    'mano_obra_fuente', case when v_tarjetero then 'tarjetero' else 'jornadas' end,
    'mano_obra_obras', coalesce((select jsonb_object_agg(mo.obra, jsonb_build_object(
        'obra', coalesce((select nombre from obras where id::text = mo.obra), 'Sin obra'), 'horas', round(mo.horas, 1), 'personas', mo.personas,
        'pesos', case when v_admin then round(mo.pesos, 0) end, 'horas_sin_costo', case when v_admin then round(coalesce(mo.horas_sin_costo, 0), 1) end)) from mo), '{}'),
    'presupuestos', coalesce((select jsonb_object_agg(o.id, jsonb_build_object('mensual', o.presupuesto_mensual, 'total', o.presupuesto_total))
                              from obras o where o.empresa_id = p_empresa and (o.presupuesto_mensual is not null or o.presupuesto_total is not null)), '{}')
  ) into v;
  return v;
end $$;

-- ================================================================ permisos
revoke execute on function public.alquilada_a_mi(uuid), public.me_alquila(uuid), public.obra_visible_por_alquiler(uuid), public.duena_de(uuid), public.empresa_operadora(uuid), public.ve_por_alquiler(uuid, timestamptz), public.es_gestor_duena(uuid),
  public.miembro_visible_por_alquiler(uuid), public.foto_por_alquiler(text), public.ids_alquiler(uuid), public.ofrecer_alquiler(jsonb),
  public.responder_alquiler(uuid, boolean), public.terminar_alquiler(uuid), public.permiso_liberar_alquiler(uuid, boolean), public.resumen_alquiler(uuid) from public, anon;
grant execute on function public.alquilada_a_mi(uuid), public.me_alquila(uuid), public.obra_visible_por_alquiler(uuid), public.duena_de(uuid), public.empresa_operadora(uuid), public.ve_por_alquiler(uuid, timestamptz), public.es_gestor_duena(uuid),
  public.miembro_visible_por_alquiler(uuid), public.foto_por_alquiler(text), public.ids_alquiler(uuid), public.ofrecer_alquiler(jsonb),
  public.responder_alquiler(uuid, boolean), public.terminar_alquiler(uuid), public.permiso_liberar_alquiler(uuid, boolean), public.resumen_alquiler(uuid) to authenticated;
