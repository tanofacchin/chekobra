-- Credenciales de asistencia: tarjeta con chip NFC y QR impreso para marcar en el reloj del obrador sin legajo ni PIN.
-- La credencial lleva un código al azar (sin datos personales) que se graba en el chip y se imprime en el QR.
-- La supervisión la emite, la graba, la imprime y la da de baja si se pierde; todo queda en la auditoría.
-- La foto en cada marcación sigue siendo obligatoria, y cada persona tiene una foto de referencia para comparar.

alter table public.miembros add column foto_ref text;    -- foto de referencia (para la credencial y para comparar)

create table public.credenciales (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references public.empresas on delete cascade,
  miembro_id  uuid not null references public.miembros on delete cascade,
  codigo      text not null unique check (codigo ~ '^[0-9a-f]{32}$'),
  nfc_uid     text,                    -- número de serie del chip grabado (informativo; también lo leen los lectores USB)
  grabada_en  timestamptz,
  estado      text not null default 'activa' check (estado in ('activa', 'baja')),
  baja_motivo text,
  baja_en     timestamptz,
  baja_por    uuid references public.miembros on delete set null,
  emitida_por uuid references public.miembros on delete set null,
  emitida_en  timestamptz not null default now()
);
create unique index credenciales_una_activa on public.credenciales (miembro_id) where estado = 'activa';
create index on public.credenciales (empresa_id, estado);
create index on public.credenciales (nfc_uid) where estado = 'activa';
alter table public.credenciales enable row level security;
create policy cred_ver on public.credenciales for select to authenticated using (public.es_gestor(empresa_id));
revoke all on public.credenciales from anon, authenticated;
grant select on public.credenciales to authenticated;      -- se escriben solo por las funciones de abajo

-- Emitir (o reemplazar) la credencial de una persona. Devuelve el código para grabar e imprimir.
create function public.emitir_credencial(p_miembro uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_m miembros; v_c credenciales; v_yo uuid; v_reemp boolean;
begin
  select * into v_m from miembros where id = p_miembro;
  if v_m.id is null or not es_gestor(v_m.empresa_id) then raise exception 'No tenés permiso' using errcode = '42501'; end if;
  if not v_m.activo or v_m.rol::text in ('reloj', 'dueno') then raise exception 'A esa persona no se le emite credencial' using errcode = '22023'; end if;
  v_yo := mi_miembro_id(v_m.empresa_id);
  update credenciales set estado = 'baja', baja_motivo = 'Reemplazada por una nueva', baja_en = now(), baja_por = v_yo where miembro_id = p_miembro and estado = 'activa';
  v_reemp := found;
  insert into credenciales (empresa_id, miembro_id, codigo, emitida_por) values (v_m.empresa_id, p_miembro, replace(gen_random_uuid()::text, '-', ''), v_yo)
  returning * into v_c;
  perform auditar(v_m.empresa_id, case when v_reemp then 'reemplazar_credencial' else 'emitir_credencial' end, 'miembros', p_miembro::text, v_m.nombre, null, null);
  return jsonb_build_object('id', v_c.id, 'codigo', v_c.codigo, 'reemplazo', v_reemp);
end $$;

-- Después de grabar el chip: queda anotado su número de serie (si ese chip era de otra credencial activa, se libera).
create function public.registrar_grabado(p_id uuid, p_uid text) returns void language plpgsql security definer set search_path = public as $$
declare v_c credenciales; v_uid text := nullif(lower(regexp_replace(coalesce(p_uid, ''), '[^0-9a-fA-F]', '', 'g')), '');
begin
  select * into v_c from credenciales where id = p_id;
  if v_c.id is null or not es_gestor(v_c.empresa_id) then raise exception 'No tenés permiso' using errcode = '42501'; end if;
  if v_c.estado <> 'activa' then raise exception 'Esa credencial está dada de baja' using errcode = '22023'; end if;
  if v_uid is not null then update credenciales set nfc_uid = null where nfc_uid = v_uid and id <> p_id and empresa_id = v_c.empresa_id; end if;
  update credenciales set nfc_uid = v_uid, grabada_en = now() where id = p_id;
end $$;

create function public.baja_credencial(p_id uuid, p_motivo text) returns void language plpgsql security definer set search_path = public as $$
declare v_c credenciales;
begin
  select * into v_c from credenciales where id = p_id;
  if v_c.id is null or not es_gestor(v_c.empresa_id) then raise exception 'No tenés permiso' using errcode = '42501'; end if;
  if v_c.estado <> 'activa' then raise exception 'Esa credencial ya está dada de baja' using errcode = '22023'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribí el motivo (por ejemplo: perdida)' using errcode = '22023'; end if;
  update credenciales set estado = 'baja', baja_motivo = trim(p_motivo), baja_en = now(), baja_por = mi_miembro_id(v_c.empresa_id) where id = p_id;
  perform auditar(v_c.empresa_id, 'baja_credencial', 'miembros', v_c.miembro_id::text, (select nombre from miembros where id = v_c.miembro_id), null, jsonb_build_object('motivo', trim(p_motivo)));
end $$;

-- Foto de referencia de una persona (la sube la supervisión).
create function public.foto_referencia(p_miembro uuid, p_path text) returns void language plpgsql security definer set search_path = public as $$
declare v_m miembros;
begin
  select * into v_m from miembros where id = p_miembro;
  if v_m.id is null or not es_gestor(v_m.empresa_id) then raise exception 'No tenés permiso' using errcode = '42501'; end if;
  if p_path is not null and p_path not like v_m.empresa_id::text || '/' || auth.uid()::text || '/%' then raise exception 'Foto inválida' using errcode = '22023'; end if;
  update miembros set foto_ref = p_path where id = p_miembro;
end $$;

-- Lista para el reloj (funciona sin señal): un resumen del código (no el código), el chip y el nombre de quien tiene credencial activa.
create function public.credenciales_reloj(p_empresa uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when coalesce(mi_rol(p_empresa)::text in ('reloj', 'dueno', 'admin', 'supervisor'), false) then
    coalesce((select jsonb_agg(jsonb_build_object('h', encode(sha256(convert_to(c.codigo, 'UTF8')), 'hex'), 'u', c.nfc_uid, 'nombre', m.nombre, 'legajo', m.legajo))
                from credenciales c join miembros m on m.id = c.miembro_id where c.empresa_id = p_empresa and c.estado = 'activa' and m.activo), '[]')
  else '[]'::jsonb end
$$;

-- La foto de referencia la ve la supervisión (está en la carpeta de quien la subió).
create function public.foto_ref_visible(p_nombre text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from miembros m where m.foto_ref = p_nombre and es_gestor(m.empresa_id))
$$;
create policy evidencias_ver_foto_ref on storage.objects for select to authenticated using (bucket_id = 'evidencias' and public.foto_ref_visible(name));

revoke execute on function public.emitir_credencial(uuid), public.registrar_grabado(uuid, text), public.baja_credencial(uuid, text), public.foto_referencia(uuid, text),
  public.credenciales_reloj(uuid), public.foto_ref_visible(text) from public, anon;
grant execute on function public.emitir_credencial(uuid), public.registrar_grabado(uuid, text), public.baja_credencial(uuid, text), public.foto_referencia(uuid, text),
  public.credenciales_reloj(uuid), public.foto_ref_visible(text) to authenticated;
