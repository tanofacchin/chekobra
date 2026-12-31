-- Reloj con credencial: la primera vez que la persona apoya la tarjeta, la foto que se saca queda como su foto general (la de comparación).
-- Desde ahí, en cada marcación el reloj muestra las dos fotos y la persona acepta.
-- - El reloj solo puede poner la PRIMERA foto general; para cambiarla hace falta la supervisión (foto_referencia). Queda en la auditoría.
-- - El reloj ve las fotos generales de quienes tienen credencial activa en su empresa, y ninguna otra foto ajena.

-- La llama la función 'reloj' (clave de servicio), después de comprobar la credencial y registrar la marcación. Devuelve si quedó como foto general.
create function public.foto_referencia_inicial(p_empresa uuid, p_miembro uuid, p_path text, p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_nombre text;
begin
  if p_path is null or p_path not like p_empresa::text || '/' || p_user::text || '/%' then raise exception 'Foto inválida' using errcode = '22023'; end if;
  update miembros set foto_ref = p_path where id = p_miembro and empresa_id = p_empresa and activo and foto_ref is null returning nombre into v_nombre;
  if v_nombre is null then return false; end if;
  perform auditar_servidor(p_empresa, p_user, 'foto_general_reloj', 'miembros', p_miembro::text, v_nombre, null);
  return true;
end $$;
revoke execute on function public.foto_referencia_inicial(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.foto_referencia_inicial(uuid, uuid, text, uuid) to service_role;

-- La lista del reloj suma 'f': dónde está la foto general (null si todavía no tiene).
create or replace function public.credenciales_reloj(p_empresa uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when coalesce(mi_rol(p_empresa)::text in ('reloj', 'dueno', 'admin', 'supervisor'), false) then
    coalesce((select jsonb_agg(jsonb_build_object('h', encode(sha256(convert_to(c.codigo, 'UTF8')), 'hex'), 'u', c.nfc_uid, 'nombre', m.nombre, 'legajo', m.legajo, 'f', m.foto_ref))
                from credenciales c join miembros m on m.id = c.miembro_id where c.empresa_id = p_empresa and c.estado = 'activa' and m.activo), '[]')
  else '[]'::jsonb end
$$;

create or replace function public.foto_ref_visible(p_nombre text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from miembros m where m.foto_ref = p_nombre and (es_gestor(m.empresa_id)
    or (coalesce(mi_rol(m.empresa_id)::text = 'reloj', false) and m.activo
        and exists (select 1 from credenciales c where c.miembro_id = m.id and c.estado = 'activa'))))
$$;
