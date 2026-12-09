-- Métricas de uso de Operapto, semana por semana (para seguir un piloto con números y no con impresiones).
-- Solo supervisión. Semanas de lunes a domingo, hora de Argentina.
create function public.metricas_uso(p_empresa uuid, p_semanas integer default 8)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tz constant text := 'America/Argentina/Buenos_Aires'; v jsonb;
        v_desde date := (date_trunc('week', now() at time zone tz))::date - 7 * (least(greatest(p_semanas, 1), 26) - 1);
begin
  if not es_gestor(p_empresa) then raise exception 'No tenés permiso' using errcode = '42501'; end if;
  with sem as (select generate_series(v_desde, (now() at time zone tz)::date, interval '7 days')::date as s),
  j as (select (date_trunc('week', inicio at time zone tz))::date as s, * from jornadas where empresa_id = p_empresa and inicio >= v_desde::timestamp at time zone tz),
  f as (select (date_trunc('week', creada_en at time zone tz))::date as s, * from fallas where empresa_id = p_empresa and creada_en >= v_desde::timestamp at time zone tz),
  c as (select (date_trunc('week', cargado_en at time zone tz))::date as s, * from cargas_combustible where empresa_id = p_empresa and cargado_en >= v_desde::timestamp at time zone tz),
  m as (select (date_trunc('week', cuando at time zone tz))::date as s, * from marcaciones where empresa_id = p_empresa and cuando >= v_desde::timestamp at time zone tz),
  act as (    -- quién hizo algo con la app, por semana
    select s, operario_id as miembro from j union select s, miembro_id from c where miembro_id is not null union select s, miembro_id from m where modo <> 'manual'),
  personal as (select count(*) as n from miembros where empresa_id = p_empresa and activo and rol::text in ('operario', 'mecanico', 'personal'))
  select jsonb_build_object(
    'desde', v_desde,
    'personal', (select n from personal),
    'equipos', (select count(*) from equipos where empresa_id = p_empresa and activo),
    'semanas', (select jsonb_agg(jsonb_build_object(
        's', sem.s,
        'checklists', (select count(*) from j where j.s = sem.s),
        'dias_equipo', (select count(distinct (equipo_id, (inicio at time zone tz)::date)) from j where j.s = sem.s),
        'dur_mediana_s', (select round(percentile_cont(0.5) within group (order by dur_checklist_s)) from j where j.s = sem.s),
        'rapidos', (select count(*) from j where j.s = sem.s and rapido),
        'sin_gps', (select count(*) from j where j.s = sem.s and lat is null),
        'sin_cerrar', (select count(*) from j where j.s = sem.s and estado = 'abierta' and inicio < now() - interval '20 hours'),
        'tarde_envio', (select count(*) from j where j.s = sem.s and recibido_en - inicio > interval '30 minutes'),
        'no_apto', (select count(*) from j where j.s = sem.s and resultado = 'no_apto'),
        'fallas', (select count(*) from f where f.s = sem.s),
        'reparadas', (select count(*) from f where f.s = sem.s and estado = 'reparada'),
        'horas_reparacion', (select round((percentile_cont(0.5) within group (order by extract(epoch from reparada_en - creada_en) / 3600))::numeric, 1) from f where f.s = sem.s and estado = 'reparada'),
        'cargas', (select count(*) from c where c.s = sem.s),
        'cargas_observadas', (select count(*) from c where c.s = sem.s and control <> 'ok'),
        'cargas_con_foto', (select count(*) from c where c.s = sem.s and foto_path is not null),
        'marcaciones', (select count(*) from m where m.s = sem.s and anulada_en is null),
        'marcaciones_pendientes', (select count(*) from m where m.s = sem.s and (autorizacion in ('pendiente', 'rechazada') or not verificada)),
        'activos', (select count(distinct miembro) from act where act.s = sem.s and miembro in (select id from miembros where empresa_id = p_empresa and rol::text in ('operario', 'mecanico', 'personal')))
      ) order by sem.s) from sem),
    -- personal que no usó la app en los últimos 7 días (con su última actividad)
    'inactivos', coalesce((select jsonb_agg(jsonb_build_object('id', mi.id, 'nombre', mi.nombre, 'legajo', mi.legajo, 'rol', mi.rol::text, 'ultima', u.ultima) order by u.ultima nulls first, mi.nombre)
       from miembros mi
       left join lateral (select max(x) as ultima from (select max(inicio) x from jornadas where operario_id = mi.id union all select max(cargado_en) from cargas_combustible where miembro_id = mi.id
                                                        union all select max(cuando) from marcaciones where miembro_id = mi.id and modo <> 'manual') z) u on true
      where mi.empresa_id = p_empresa and mi.activo and mi.rol::text in ('operario', 'mecanico', 'personal') and (u.ultima is null or u.ultima < now() - interval '7 days')), '[]')
  ) into v;
  return v;
end $$;
revoke execute on function public.metricas_uso(uuid, integer) from public, anon;
grant execute on function public.metricas_uso(uuid, integer) to authenticated;
