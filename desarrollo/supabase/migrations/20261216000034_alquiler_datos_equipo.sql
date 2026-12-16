-- La oferta de alquiler guarda el código y el nombre de la máquina: el cliente todavía no puede ver el equipo hasta aceptar.
alter table public.alquileres add column equipo_codigo text, add column equipo_nombre text;
update public.alquileres a set equipo_codigo = e.codigo, equipo_nombre = e.nombre from public.equipos e where e.id = a.equipo_id;

create or replace function public.ofrecer_alquiler(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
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
  insert into alquileres (equipo_id, equipo_codigo, equipo_nombre, empresa_duena, empresa_cliente, nombre_duena, nombre_cliente, desde, hasta, con_operador, cliente_libera, tarifa_hora, tarifa_dia, notas, ofrecido_por)
  values (v_eq.id, v_eq.codigo, v_eq.nombre, v_eq.empresa_id, v_cli.id, (select nombre from empresas where id = v_eq.empresa_id), v_cli.nombre, v_desde, (p->>'hasta')::date,
          coalesce((p->>'con_operador')::boolean, false), coalesce((p->>'cliente_libera')::boolean, false),
          (p->>'tarifa_hora')::numeric, (p->>'tarifa_dia')::numeric, left(nullif(trim(coalesce(p->>'notas', '')), ''), 500), mi_miembro_id(v_eq.empresa_id))
  returning id into v_id;
  perform auditar(v_eq.empresa_id, 'ofrecer_alquiler', 'equipos', v_eq.id::text, v_eq.codigo, null, jsonb_build_object('cliente', v_cli.nombre, 'desde', v_desde, 'hasta', p->>'hasta'));
  return v_id;
end $$;
