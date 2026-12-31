-- Pruebas de permisos y reglas de negocio. Correr con: supabase/tests/correr.sh
\set ON_ERROR_STOP on
\set QUIET on

-- usuarios
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'duena-a@ejemplo.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'operario-a@ejemplo.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'operario2-a@ejemplo.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'dueno-b@ejemplo.com');

-- Sesiones con segundo factor verificado (dueño y administración lo necesitan); ver la sección de segundo factor al final.
set request.jwt.claims = '{"aal":"aal2"}';
create temp table ctx (k text primary key, v uuid);
grant all on ctx to authenticated;

create function pg_temp.esperar_error(sql text, fragmento text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'FALLÓ: se esperaba error "%" y no hubo', fragmento;
exception when others then
  if sqlerrm like 'FALLÓ:%' then raise; end if;
  if position(fragmento in sqlerrm) = 0 then
    raise exception 'FALLÓ: se esperaba "%", vino "%"', fragmento, sqlerrm;
  end if;
end $$;

create function pg_temp.foto_medidor() returns text language sql as $$
  select (select empresa_id::text from public.miembros where user_id = auth.uid() limit 1) || '/' || auth.uid()::text || '/m.jpg'
$$;
create function pg_temp.respuestas(p_clave text, p_fallas jsonb default '{}') returns jsonb language sql as $$
  with pl as (select secciones from public.plantillas where empresa_id is null and clave = p_clave order by version desc limit 1),
  pref as (select (select empresa_id::text from public.miembros where user_id = auth.uid() limit 1) || '/' || auth.uid()::text || '/f.jpg' as f)
  select jsonb_object_agg(it->>'id',
           coalesce(p_fallas->(it->>'id'), '{"v":"ok"}'::jsonb)
           || case when it->>'foto' = 'obligatoria' then jsonb_build_object('foto', (select f from pref)) else '{}'::jsonb end)
    from pl, jsonb_array_elements(pl.secciones) s, jsonb_array_elements(s->'items') it
$$;

-- ===== Empresa A: la crea su dueña
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into ctx values ('A', public.crear_empresa('Constructora A', 'constructora-a', 'construccion', 'Duena A'));
insert into public.miembros (empresa_id, user_id, nombre, rol)
  select v, '00000000-0000-0000-0000-0000000000a2', 'Operario A', 'operario' from ctx where k = 'A';
insert into public.miembros (empresa_id, user_id, nombre, rol)
  select v, '00000000-0000-0000-0000-0000000000a3', 'Operario A2', 'operario' from ctx where k = 'A';
insert into public.obras (empresa_id, nombre) select v, 'Ruta 5' from ctx where k = 'A' returning id \gset obraA_
insert into ctx values ('obraA', :'obraA_id');
insert into public.equipos (empresa_id, codigo, nombre, plantilla_clave, ultimo_medidor)
  select v, 'EX-01', 'Excavadora 320', 'excavadora', 100 from ctx where k = 'A' returning id \gset eqA_
insert into ctx values ('eqA', :'eqA_id');
select pg_temp.esperar_error($$select public.crear_empresa('Otra empresa', 'constructora-a', 'agro', 'Otro dueño')$$, 'duplicate');
reset role;

-- ===== Empresa B: otro cliente
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into ctx values ('B', public.crear_empresa('Minera B', 'minera-b', 'mineria', 'Dueno B'));
insert into public.equipos (empresa_id, codigo, nombre, plantilla_clave)
  select v, 'CM-01', 'Camioneta B', 'camioneta' from ctx where k = 'B' returning id \gset eqB_
insert into ctx values ('eqB', :'eqB_id');

-- B no ve nada de A
do $$ begin
  if (select count(*) from public.empresas) <> 1 then raise exception 'FALLÓ: B ve otras empresas'; end if;
  if exists (select 1 from public.equipos where codigo = 'EX-01') then raise exception 'FALLÓ: B ve equipos de A'; end if;
  if exists (select 1 from public.miembros where nombre like 'Operario A%') then raise exception 'FALLÓ: B ve personal de A'; end if;
  if (select count(*) from public.plantillas) <> 28 then raise exception 'FALLÓ: B no ve las 28 plantillas base (v1, v2, grúa y autoelevador)'; end if;
end $$;
-- B no puede meterse en A
select pg_temp.esperar_error($$insert into public.miembros (empresa_id, user_id, nombre, rol)
  select v, '00000000-0000-0000-0000-0000000000b1', 'Intruso', 'admin' from ctx where k = 'A'$$, 'row-level security');
select pg_temp.esperar_error($$insert into public.equipos (empresa_id, codigo, nombre, plantilla_clave)
  select v, 'ZZ-01', 'Intruso', 'excavadora' from ctx where k = 'A'$$, 'row-level security');
-- B no puede liberar ni cerrar cosas de A
select pg_temp.esperar_error($$select public.cambiar_servicio((select v from ctx where k = 'eqA'), true, 'x')$$, 'no encontrado');
reset role;

-- ===== Operario A: checklist con falla crítica
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
do $$ begin
  if (select count(*) from public.equipos) <> 1 then raise exception 'FALLÓ: operario no ve su equipo'; end if;
  if exists (select 1 from public.miembros where nombre = 'Duena A') then raise exception 'FALLÓ: operario ve todo el personal'; end if;
end $$;
-- no puede tocar el estado del equipo directamente (ni ninguna columna)
update public.equipos set estado = 'operativo', ultimo_medidor = 0;
do $$ begin if (select ultimo_medidor from public.equipos) <> 100 then raise exception 'FALLÓ: operario editó el equipo'; end if; end $$;
-- no puede crear jornadas a mano
select pg_temp.esperar_error($$insert into public.jornadas (empresa_id) values (gen_random_uuid())$$, 'permission denied');

select (select v from ctx where k = 'A')::text || '/00000000-0000-0000-0000-0000000000a2/' as pref \gset
-- validaciones del RPC
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object(
  'client_id', gen_random_uuid(), 'equipo_id', %L, 'obra_id', %L, 'med_ini', 50, 'lat', -31.4, 'lng', -64.2,
  'selfie_path', %L, 'firma_path', %L, 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora')))$$,
  (select v from ctx where k = 'eqA'), (select v from ctx where k = 'obraA'), :'pref' || 's.jpg', :'pref' || 'f.png'), 'menor al último');
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object(
  'client_id', gen_random_uuid(), 'equipo_id', %L, 'med_ini', 120, 'lat', -31.4, 'lng', -64.2,
  'selfie_path', %L, 'firma_path', %L, 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora') - 'cabina.3'))$$,
  (select v from ctx where k = 'eqA'), :'pref' || 's.jpg', :'pref' || 'f.png'), 'Falta responder');
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object(
  'client_id', gen_random_uuid(), 'equipo_id', %L, 'med_ini', 120, 'lat', -31.4, 'lng', -64.2,
  'selfie_path', %L, 'firma_path', %L, 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora', '{"cabina.1":{"v":"na"}}')))$$,
  (select v from ctx where k = 'eqA'), :'pref' || 's.jpg', :'pref' || 'f.png'), 'No aplica');
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object(
  'client_id', gen_random_uuid(), 'equipo_id', %L, 'med_ini', 120, 'lat', -31.4, 'lng', -64.2,
  'selfie_path', 'otra-empresa/x/s.jpg', 'firma_path', %L, 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora')))$$,
  (select v from ctx where k = 'eqA'), :'pref' || 'f.png'), 'Foto o firma inválida');

-- sin aceptar la política de privacidad no se guarda nada
do $$ begin if not public.privacidad_pendiente((select v from ctx where k = 'A')) then raise exception 'FALLÓ: privacidad no pendiente'; end if; end $$;
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object(
  'client_id', gen_random_uuid(), 'equipo_id', %L, 'med_ini', 120, 'lat', -31.4, 'lng', -64.2,
  'selfie_path', %L, 'firma_path', %L, 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora')))$$,
  (select v from ctx where k = 'eqA'), :'pref' || 's.jpg', :'pref' || 'f.png'), 'política de privacidad');
select public.aceptar_privacidad((select v from ctx where k = 'A'), 'prueba');
select public.aceptar_privacidad((select v from ctx where k = 'A'), 'prueba');   -- repetir no falla
do $$ begin if public.privacidad_pendiente((select v from ctx where k = 'A')) then raise exception 'FALLÓ: privacidad sigue pendiente'; end if; end $$;
-- el operario no puede desbloquearse ni tocar sus intentos
select pg_temp.esperar_error(format($$select public.desbloquear_miembro(%L)$$, (select id from public.miembros where nombre = 'Operario A')), 'permiso');

-- envío válido con falla crítica → no apto y equipo bloqueado
select gen_random_uuid() as cid \gset
select public.enviar_checklist(jsonb_build_object(
  'client_id', :'cid', 'equipo_id', (select v from ctx where k = 'eqA'), 'obra_id', (select v from ctx where k = 'obraA'),
  'med_ini', 120, 'lat', -31.4, 'lng', -64.2, 'precision_m', 8,
  'selfie_path', :'pref' || 's.jpg', 'firma_path', :'pref' || 'f.png', 'medidor_foto_path', :'pref' || 'f.png', 'declaracion', true, 'dur_checklist_s', 70,
  'respuestas', pg_temp.respuestas('excavadora', '{"fluidos.5":{"v":"falla","nota":"pierde aceite"},"trabajo.3":{"v":"falla","nota":"sin traba"}}')
)) ->> 'resultado' as r \gset
\echo resultado esperado no_apto: :r
-- reenvío idéntico (sin señal) no duplica
select (public.enviar_checklist(jsonb_build_object(
  'client_id', :'cid', 'equipo_id', (select v from ctx where k = 'eqA'), 'med_ini', 120, 'lat', -31.4, 'lng', -64.2,
  'selfie_path', :'pref' || 's.jpg', 'firma_path', :'pref' || 'f.png', 'medidor_foto_path', :'pref' || 'f.png', 'declaracion', true, 'dur_checklist_s', 70,
  'respuestas', pg_temp.respuestas('excavadora')))->>'repetido') as rep \gset
\echo reenvío marcado como repetido: :rep
reset role;

do $$ declare j public.jornadas; e public.equipos; begin
  select * into j from public.jornadas;
  select * into e from public.equipos where codigo = 'EX-01';
  if (select count(*) from public.jornadas) <> 1 then raise exception 'FALLÓ: jornadas duplicadas'; end if;
  if j.resultado <> 'no_apto' or j.estado <> 'rechazada' or j.n_fallas <> 2 or j.n_criticas <> 1 or j.n_alertas <> 1 or not j.rapido then
    raise exception 'FALLÓ: jornada mal calculada %', row_to_json(j); end if;
  if e.estado <> 'bloqueado' or e.ultimo_medidor <> 120 then raise exception 'FALLÓ: equipo no bloqueado %', row_to_json(e); end if;
  if (select count(*) from public.fallas where jornada_id = j.id) <> 2 then raise exception 'FALLÓ: fallas no registradas'; end if;
  if (select count(*) from public.fallas where jornada_id = j.id and grave and not critica) <> 1 then raise exception 'FALLÓ: la pérdida de aceite debe quedar como advertencia'; end if;
  if (select count(*) from public.eventos_equipo where tipo = 'bloqueo') <> 1 then raise exception 'FALLÓ: falta evento de bloqueo'; end if;
  if (select count(*) from public.notificaciones where tipo = 'equipo_bloqueado' and estado = 'pendiente' and datos->>'codigo' = 'EX-01'
        and datos->>'operario' = 'Operario A' and datos->>'obra' = 'Ruta 5') <> 1 then raise exception 'FALLÓ: falta aviso de bloqueo'; end if;
end $$;

-- ===== Otro operario no puede usar el equipo bloqueado ni ver la jornada ajena
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
do $$ begin if exists (select 1 from public.jornadas) then raise exception 'FALLÓ: operario ve jornadas ajenas'; end if; end $$;
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object(
  'client_id', gen_random_uuid(), 'equipo_id', %L, 'med_ini', 130, 'lat', 1, 'lng', 1,
  'selfie_path', 'x', 'firma_path', 'x', 'medidor_foto_path', 'x', 'declaracion', true, 'respuestas', '{}'::jsonb))$$,
  (select v from ctx where k = 'eqA')), 'bloqueado');
select pg_temp.esperar_error(format($$select public.liberar_equipo(%L, 'lo arreglé yo')$$, (select v from ctx where k = 'eqA')), 'no encontrado');
reset role;

-- ===== La dueña libera el equipo
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.esperar_error(format($$update public.equipos set estado = 'operativo' where id = %L$$, (select v from ctx where k = 'eqA')), 'Liberar');
select public.liberar_equipo((select v from ctx where k = 'eqA'), 'Se cambió el retén de la bomba');
do $$ begin
  if (select estado from public.equipos where codigo = 'EX-01') <> 'operativo' then raise exception 'FALLÓ: no se liberó'; end if;
  if exists (select 1 from public.fallas where critica and estado = 'abierta') then raise exception 'FALLÓ: falla crítica sigue abierta'; end if;
  if (select count(*) from public.fallas where not critica and estado = 'abierta') <> 1 then raise exception 'FALLÓ: la falla no crítica debía seguir abierta'; end if;
end $$;
reset role;

-- ===== Operario A2: jornada apta y cierre
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select (select v from ctx where k = 'A')::text || '/00000000-0000-0000-0000-0000000000a3/' as pref2 \gset
select public.aceptar_privacidad((select v from ctx where k = 'A'), 'prueba');
select (public.enviar_checklist(jsonb_build_object(
  'client_id', gen_random_uuid(), 'equipo_id', (select v from ctx where k = 'eqA'), 'med_ini', 121, 'ubic_ref', 'Obrador km 12',
  'selfie_path', :'pref2' || 's.jpg', 'firma_path', :'pref2' || 'f.png', 'medidor_foto_path', :'pref2' || 'f.png', 'declaracion', true, 'dur_checklist_s', 400,
  'respuestas', pg_temp.respuestas('excavadora')))->>'jornada_id') as jid \gset
select pg_temp.esperar_error(format($$select public.cerrar_jornada(%L, 200, null, null, false, true)$$, :'jid'), 'demasiado grande');
select pg_temp.esperar_error(format($$select public.cerrar_jornada(%L, 129, null, null, false, false)$$, :'jid'), 'Confirmá');
select public.cerrar_jornada(:'jid', 129.5, 90, 'Ruido en el giro', true, true);
reset role;
do $$ begin
  if (select uso from public.jornadas where estado = 'cerrada') <> 8.5 then raise exception 'FALLÓ: uso mal calculado'; end if;
  if (select ultimo_medidor from public.equipos where codigo = 'EX-01') <> 129.5 then raise exception 'FALLÓ: medidor no actualizado'; end if;
  if not exists (select 1 from public.fallas where origen = 'cierre') then raise exception 'FALLÓ: falla de cierre no registrada'; end if;
end $$;

-- ===== Almacenamiento: cada uno sube solo a su carpeta
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into storage.objects (bucket_id, name) values ('evidencias', :'pref' || 'ok.jpg');
select pg_temp.esperar_error(format($$insert into storage.objects (bucket_id, name) values ('evidencias', %L)$$,
  (select v from ctx where k = 'A')::text || '/00000000-0000-0000-0000-0000000000a3/x.jpg'), 'row-level security');
select pg_temp.esperar_error(format($$insert into storage.objects (bucket_id, name) values ('evidencias', %L)$$,
  (select v from ctx where k = 'B')::text || '/00000000-0000-0000-0000-0000000000a2/x.jpg'), 'row-level security');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin if exists (select 1 from storage.objects) then raise exception 'FALLÓ: B ve fotos de A'; end if; end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ begin if (select count(*) from storage.objects) <> 1 then raise exception 'FALLÓ: la dueña no ve las fotos de su empresa'; end if; end $$;
reset role;

-- ===== Tokens de telemetría: invisibles para la app
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.esperar_error($$select * from public.telemetria_tokens$$, 'permission denied');
reset role;

-- ===== Telemetría: alertas cruzadas con los checklists
insert into public.telemetria_lecturas (empresa_id, equipo_id, proveedor, medido_en, horas, lat, lng)
select (select v from ctx where k = 'A'), (select v from ctx where k = 'eqA'), 'john_deere', t, h, la, lo
  from (values (now() - interval '10 minutes', 110::numeric, -31.5, -64.2),
               (date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires' - interval '20 hours', 100, null, null),
               (date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires' - interval '12 hours', 104, null, null)) v(t, h, la, lo);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ declare n_h int; n_l int; n_s int; begin
  select count(*) filter (where tipo = 'horometro'), count(*) filter (where tipo = 'lejos'), count(*) filter (where tipo = 'sin_checklist')
    into n_h, n_l, n_s from public.alertas_telemetria((select v from ctx where k = 'A'));
  if (n_h, n_l, n_s) <> (2, 1, 1) then raise exception 'FALLÓ: alertas de telemetría % % %', n_h, n_l, n_s; end if;
  if (select horas from public.telemetria_ultimas((select v from ctx where k = 'A'))) <> 110 then raise exception 'FALLÓ: última lectura'; end if;
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin
  if exists (select 1 from public.alertas_telemetria((select v from ctx where k = 'A'))) then raise exception 'FALLÓ: B ve alertas de A'; end if;
  if exists (select 1 from public.telemetria_lecturas) then raise exception 'FALLÓ: B ve lecturas de A'; end if;
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
do $$ begin if exists (select 1 from public.alertas_telemetria((select v from ctx where k = 'A'))) then raise exception 'FALLÓ: operario ve alertas'; end if; end $$;
select pg_temp.esperar_error($$select * from public.telemetria_oauth$$, 'permission denied');
reset role;

-- ===== Bloqueo de PIN: la dueña ve y desbloquea; nadie toca los campos a mano
update public.miembros set intentos_fallidos = 5, bloqueado_en = now() where nombre = 'Operario A';   -- lo hace el servidor
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.esperar_error($$update public.miembros set bloqueado_en = null where nombre = 'Operario A'$$, 'Desbloquear');
select public.desbloquear_miembro((select id from public.miembros where nombre = 'Operario A'));
do $$ begin if (select bloqueado_en from public.miembros where nombre = 'Operario A') is not null then raise exception 'FALLÓ: no se desbloqueó'; end if; end $$;
-- la dueña ve los consentimientos y los avisos de su empresa
do $$ begin
  if (select count(*) from public.consentimientos) <> 2 then raise exception 'FALLÓ: consentimientos visibles %', (select count(*) from public.consentimientos); end if;
  if (select count(*) from public.notificaciones) <> 1 then raise exception 'FALLÓ: avisos visibles'; end if;
end $$;
-- ===== Plantillas propias
insert into public.plantillas (empresa_id, clave, nombre, rubro, medidor, version, secciones)
  select v, 'p-excavadora-propia', 'Excavadora Propia', 'construccion', 'horas', 1,
         '[{"titulo":"Seguridad","items":[{"id":"doc.1","texto":"Operador habilitado","critico":true},{"id":"c.x1","texto":"Arnés","critico":false}]}]'
    from ctx where k = 'A';
update public.equipos set plantilla_clave = 'p-excavadora-propia' where id = (select v from ctx where k = 'eqA');
do $$ begin
  if (public.plantilla_vigente((select v from ctx where k = 'A'), 'p-excavadora-propia')).nombre <> 'Excavadora Propia' then raise exception 'FALLÓ: no usa la plantilla propia'; end if;
  if (public.plantilla_vigente((select v from ctx where k = 'A'), 'excavadora')).empresa_id is not null then raise exception 'FALLÓ: la estándar tiene que seguir igual'; end if;
end $$;
select pg_temp.esperar_error($$insert into public.plantillas (empresa_id, clave, nombre, rubro, version, secciones)
  select v, 'mala', 'Mala', 'construccion', 1, '[{"titulo":"X","items":[{"id":"a","texto":"Uno","critico":false},{"id":"a","texto":"Dos","critico":false}]}]' from ctx where k = 'A'$$, 'repetidos');
select pg_temp.esperar_error($$insert into public.plantillas (empresa_id, clave, nombre, rubro, version, secciones)
  select v, 'mala', 'Mala', 'construccion', 1, '[{"titulo":"X","items":[]}]' from ctx where k = 'A'$$, 'no tiene puntos');
-- una versión base usada en jornadas no se puede cambiar (además, la base no es editable por empresas)
reset role;
select pg_temp.esperar_error($$update public.plantillas set secciones = '[{"titulo":"X","items":[{"id":"a","texto":"Uno","critico":false}]}]' where empresa_id is null and clave = 'excavadora'$$, 'versión nueva');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin
  if exists (select 1 from public.plantillas where nombre = 'Excavadora Propia') then raise exception 'FALLÓ: B ve plantillas de A'; end if;
  if exists (select 1 from public.notificaciones) or exists (select 1 from public.consentimientos) then raise exception 'FALLÓ: B ve datos de A'; end if;
end $$;
select pg_temp.esperar_error($$select public.destinatarios_avisos(gen_random_uuid())$$, 'permission denied');
reset role;
do $$ begin
  if (select count(*) from public.destinatarios_avisos((select v from ctx where k = 'A'))) <> 1 then raise exception 'FALLÓ: destinatarios (solo la dueña, sin operarios)'; end if;
end $$;

-- ===== Mantenimiento, vencimientos e indicadores
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.planes_mantenimiento (empresa_id, equipo_id, nombre, cada, anticipo, ultimo_medidor)
  select (select v from ctx where k = 'A'), (select v from ctx where k = 'eqA'), 'Service 50 h', 50, 10, 100;
do $$ declare r record; begin
  select * into r from public.estado_mantenimiento((select v from ctx where k = 'A'));
  if r.estado <> 'al_dia' or r.proximo <> 150 or r.faltan <> 20.5 then raise exception 'FALLÓ: estado de service %', row_to_json(r); end if;
end $$;
update public.planes_mantenimiento set cada = 30;
do $$ begin if (select estado from public.estado_mantenimiento((select v from ctx where k = 'A'))) <> 'proximo' then raise exception 'FALLÓ: service próximo'; end if; end $$;
update public.planes_mantenimiento set cada = 20;
do $$ begin if (select estado from public.estado_mantenimiento((select v from ctx where k = 'A'))) <> 'vencido' then raise exception 'FALLÓ: service vencido'; end if; end $$;
insert into public.mantenimientos (empresa_id, equipo_id, plan_id, tipo, descripcion, medidor)
  select (select v from ctx where k = 'A'), (select v from ctx where k = 'eqA'), (select id from public.planes_mantenimiento), 'service', 'Cambio de aceite y filtros', 129.5;
do $$ declare r record; begin
  select * into r from public.estado_mantenimiento((select v from ctx where k = 'A'));
  if r.estado <> 'al_dia' or r.ultimo_medidor <> 129.5 then raise exception 'FALLÓ: el service no reinició el plan %', row_to_json(r); end if;
  if (select registrado_por from public.mantenimientos) is null then raise exception 'FALLÓ: falta quién registró'; end if;
end $$;
-- documento vencido que bloquea el equipo
insert into public.documentos (empresa_id, equipo_id, tipo, vence, bloquea)
  select (select v from ctx where k = 'A'), (select v from ctx where k = 'eqA'), 'seguro', current_date - 5, true;
insert into public.documentos (empresa_id, miembro_id, tipo, vence, bloquea)
  select (select v from ctx where k = 'A'), (select id from public.miembros where nombre = 'Operario A2'), 'licencia', current_date + 20, true;
do $$ begin
  if (public.indicadores((select v from ctx where k = 'A'), current_date - 7, current_date)->>'total')::int <> 2 then raise exception 'FALLÓ: indicadores total'; end if;
  if (public.indicadores((select v from ctx where k = 'A'), current_date - 7, current_date)->'por_resultado'->>'no_apto')::int <> 1 then raise exception 'FALLÓ: indicadores por resultado'; end if;
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object(
  'client_id', gen_random_uuid(), 'equipo_id', %L, 'med_ini', 130, 'ubic_ref', 'Obrador km 12',
  'selfie_path', %L, 'firma_path', %L, 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 400,
  'respuestas', '{"doc.1":{"v":"ok"},"c.x1":{"v":"ok"}}'::jsonb))$$, (select v from ctx where k = 'eqA'), :'pref2' || 's2.jpg', :'pref2' || 'f2.png'), 'documentación vencida');
do $$ begin
  if (select count(*) from public.documentos) <> 2 then raise exception 'FALLÓ: el operario debe ver el doc del equipo y el suyo'; end if;
  if exists (select 1 from public.estado_mantenimiento((select v from ctx where k = 'A'))) then raise exception 'FALLÓ: operario ve mantenimiento'; end if;
  if exists (select 1 from public.mantenimientos) then raise exception 'FALLÓ: operario ve mantenimientos'; end if;
end $$;
select pg_temp.esperar_error($$select public.indicadores((select v from ctx where k = 'A'), current_date - 7, current_date)$$, 'permiso');
select pg_temp.esperar_error($$insert into public.documentos (empresa_id, miembro_id, tipo, vence) select (select v from ctx where k = 'A'), (select id from public.miembros where nombre = 'Operario A2'), 'licencia', current_date + 900$$, 'row-level security');
reset role;
-- licencia del operario vencida
update public.documentos set vence = current_date + 30 where tipo = 'seguro';
update public.documentos set vence = current_date - 5 where tipo = 'licencia';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object(
  'client_id', gen_random_uuid(), 'equipo_id', %L, 'med_ini', 130, 'ubic_ref', 'Obrador km 12',
  'selfie_path', %L, 'firma_path', %L, 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 400,
  'respuestas', '{"doc.1":{"v":"ok"},"c.x1":{"v":"ok"}}'::jsonb))$$, (select v from ctx where k = 'eqA'), :'pref2' || 's2.jpg', :'pref2' || 'f2.png'), 'Tu licencia venció');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin
  if exists (select 1 from public.planes_mantenimiento) or exists (select 1 from public.documentos) or exists (select 1 from public.mantenimientos) then raise exception 'FALLÓ: B ve flota de A'; end if;
  if exists (select 1 from public.estado_mantenimiento((select v from ctx where k = 'A'))) then raise exception 'FALLÓ: B ve estado de A'; end if;
  if public.medidor_actual((select v from ctx where k = 'eqA')) is not null then raise exception 'FALLÓ: B ve medidor de A'; end if;
end $$;
select pg_temp.esperar_error($$select public.indicadores((select v from ctx where k = 'A'), current_date - 7, current_date)$$, 'permiso');
select pg_temp.esperar_error($$insert into public.planes_mantenimiento (empresa_id, equipo_id, nombre, cada) select (select v from ctx where k = 'B'), (select v from ctx where k = 'eqA'), 'Truco', 10$$, 'row-level security');
reset role;

-- ===== Combustible
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
update public.equipos set capacidad_tanque = 300 where codigo = 'EX-01';
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
create temp table cid as select gen_random_uuid() v;
grant select on cid to authenticated;
select public.registrar_carga(jsonb_build_object('client_id', (select v from cid), 'equipo_id', (select v from ctx where k = 'eqA'), 'cargado_en', now() - interval '4 days', 'litros', 200, 'medidor', 130, 'tanque_lleno', true, 'precio_litro', 1500));
do $$ begin if (public.registrar_carga(jsonb_build_object('client_id', (select v from cid), 'equipo_id', (select v from ctx where k = 'eqA'), 'litros', 200)) ->> 'repetido')::boolean is not true then raise exception 'FALLÓ: carga repetida'; end if; end $$;
select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', (select v from ctx where k = 'eqA'), 'cargado_en', now() - interval '3 days', 'litros', 150, 'medidor', 140, 'tanque_lleno', true));
select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', (select v from ctx where k = 'eqA'), 'cargado_en', now() - interval '2 days', 'litros', 160, 'medidor', 150, 'tanque_lleno', true));
select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', (select v from ctx where k = 'eqA'), 'cargado_en', now() - interval '1 day', 'litros', 300, 'medidor', 160, 'tanque_lleno', true));
select pg_temp.esperar_error($$select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', (select v from ctx where k = 'eqA'), 'litros', 400, 'medidor', 170))$$, 'Revisá el número');
select pg_temp.esperar_error($$select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', (select v from ctx where k = 'eqA'), 'litros', 50, 'medidor', 120))$$, 'menor al de la carga anterior');
select pg_temp.esperar_error($$select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', (select v from ctx where k = 'eqA'), 'litros', 50, 'foto_path', 'otra/empresa/x.jpg'))$$, 'Foto inválida');
select pg_temp.esperar_error($$insert into public.cargas_combustible (empresa_id, client_id, equipo_id, cargado_en, litros) values ((select v from ctx where k = 'A'), gen_random_uuid(), (select v from ctx where k = 'eqA'), now(), 10)$$, 'permission denied');
do $$ begin
  if (select count(*) from public.cargas_combustible) <> 4 then raise exception 'FALLÓ: el operario debe ver sus 4 cargas'; end if;
  if exists (select 1 from public.consumo_combustible((select v from ctx where k = 'A'), current_date - 30, current_date)) then raise exception 'FALLÓ: operario ve consumo'; end if;
  if (select ultimo_medidor from public.equipos where codigo = 'EX-01') <> 160 then raise exception 'FALLÓ: la carga no actualizó el horómetro'; end if;
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ declare r record; begin
  select * into r from public.consumo_combustible((select v from ctx where k = 'A'), current_date - 30, current_date);
  if r.litros <> 810 or r.cargas <> 4 or r.costo <> 300000 then raise exception 'FALLÓ: totales %', row_to_json(r); end if;
  if r.ultimo_tramo <> 30 or r.referencia <> 15.5 or r.origen_referencia <> 'historial' or r.alerta <> 'consumo_alto' then raise exception 'FALLÓ: alerta de consumo %', row_to_json(r); end if;
  if r.consumo_periodo <> round(610 / 30.0, 2) then raise exception 'FALLÓ: consumo del período %', r.consumo_periodo; end if;
end $$;
update public.equipos set consumo_referencia = 35 where codigo = 'EX-01';
do $$ declare r record; begin
  select * into r from public.consumo_combustible((select v from ctx where k = 'A'), current_date - 30, current_date);
  if r.alerta is not null or r.origen_referencia <> 'cargada' then raise exception 'FALLÓ: con referencia cargada no debía alertar %', row_to_json(r); end if;
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin
  if exists (select 1 from public.cargas_combustible) or exists (select 1 from public.consumo_combustible((select v from ctx where k = 'A'), current_date - 30, current_date))
     or exists (select 1 from public.tramos_combustible((select v from ctx where k = 'A'))) then raise exception 'FALLÓ: B ve combustible de A'; end if;
end $$;
select pg_temp.esperar_error($$select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', (select v from ctx where k = 'eqA'), 'litros', 10))$$, 'no es de tu empresa');
reset role;

-- ===== Checklist v2: controles semanales, fotos obligatorias, foto del horómetro, advertencia roja
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select public.aceptar_privacidad((select v from ctx where k = 'B'), 'prueba');
insert into public.equipos (empresa_id, codigo, nombre, plantilla_clave, ultimo_medidor)
  select v, 'EX-B', 'Excavadora B', 'excavadora', 10 from ctx where k = 'B' returning id \gset eqB2_
insert into ctx values ('eqB2', :'eqB2_id');
select (select v from ctx where k = 'B')::text || '/00000000-0000-0000-0000-0000000000b1/' as prefB \gset
do $$ begin
  if public.dia_iso('2026-11-06 10:00-03') <> 5 then raise exception 'FALLÓ: el 6/11/2026 es viernes'; end if;
  if public.periodicos_pendientes((select v from ctx where k = 'eqB2'), '2026-11-06') <> array['rodaje.2'] then raise exception 'FALLÓ: zapatas pendientes el viernes'; end if;
  if public.periodicos_pendientes((select v from ctx where k = 'eqB2'), '2026-11-05') <> array['rodaje.2'] then raise exception 'FALLÓ: zapatas atrasadas del viernes anterior'; end if;
end $$;
-- jueves: el control semanal no es obligatorio
select (public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', (select v from ctx where k = 'eqB2'), 'inicio', '2026-11-05 07:00-03',
  'med_ini', 10, 'ubic_ref', 'Obrador', 'selfie_path', :'prefb' || 's.jpg', 'firma_path', :'prefb' || 'f.png', 'medidor_foto_path', :'prefb' || 'm.jpg', 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora') - 'rodaje.2'))->>'jornada_id') as jb1 \gset
select public.cerrar_jornada(:'jb1', 18, null, null, false, true);
-- viernes: sin las zapatas no se acepta
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', %L, 'inicio', '2026-11-06 07:00-03',
  'med_ini', 18, 'ubic_ref', 'Obrador', 'selfie_path', %L, 'firma_path', %L, 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora') - 'rodaje.2'))$$, (select v from ctx where k = 'eqB2'), :'prefb' || 's.jpg', :'prefb' || 'f.png', :'prefb' || 'm.jpg'), 'Falta responder: Zapatas');
-- sin la foto obligatoria del balde
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', %L, 'inicio', '2026-11-06 07:00-03',
  'med_ini', 18, 'ubic_ref', 'Obrador', 'selfie_path', %L, 'firma_path', %L, 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora') || '{"trabajo.1":{"v":"ok"}}'))$$, (select v from ctx where k = 'eqB2'), :'prefb' || 's.jpg', :'prefb' || 'f.png', :'prefb' || 'm.jpg'), 'Falta la foto: Balde');
-- sin la foto del horómetro
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', %L, 'inicio', '2026-11-06 07:00-03',
  'med_ini', 18, 'ubic_ref', 'Obrador', 'selfie_path', %L, 'firma_path', %L, 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora')))$$, (select v from ctx where k = 'eqB2'), :'prefb' || 's.jpg', :'prefb' || 'f.png'), 'Falta la foto del horómetro');
-- viernes completo, con una pérdida de aceite: advertencia roja, el equipo NO se bloquea
select public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', (select v from ctx where k = 'eqB2'), 'inicio', '2026-11-06 07:00-03',
  'med_ini', 18, 'ubic_ref', 'Obrador', 'selfie_path', :'prefb' || 's.jpg', 'firma_path', :'prefb' || 'f.png', 'medidor_foto_path', :'prefb' || 'm.jpg', 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora', '{"fluidos.5":{"v":"falla","nota":"gotea el cárter"}}'))) ->> 'resultado' as rb \gset
\echo resultado con advertencia (esperado observaciones): :rb
do $$ declare j public.jornadas; begin
  select * into j from public.jornadas where equipo_id = (select v from ctx where k = 'eqB2') and estado = 'abierta';
  if j.resultado <> 'observaciones' or j.n_alertas <> 1 or j.n_criticas <> 0 or j.medidor_foto_path is null then raise exception 'FALLÓ: advertencia %', row_to_json(j); end if;
  if (select estado from public.equipos where id = j.equipo_id) <> 'operativo' then raise exception 'FALLÓ: la advertencia no debe bloquear'; end if;
  if not (select grave from public.fallas where jornada_id = j.id) then raise exception 'FALLÓ: falla grave'; end if;
  if public.periodicos_pendientes(j.equipo_id, '2026-11-07') <> '{}' then raise exception 'FALLÓ: las zapatas ya se controlaron esta semana'; end if;
end $$;
-- segundo checklist del mismo viernes (otro turno): ya no pide las zapatas
select public.cerrar_jornada((select id from public.jornadas where equipo_id = (select v from ctx where k = 'eqB2') and estado = 'abierta'), 26, null, null, false, true);
select public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', (select v from ctx where k = 'eqB2'), 'inicio', '2026-11-06 15:00-03',
  'med_ini', 26, 'ubic_ref', 'Obrador', 'selfie_path', :'prefb' || 's.jpg', 'firma_path', :'prefb' || 'f.png', 'medidor_foto_path', :'prefb' || 'm.jpg', 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora') - 'rodaje.2')) ->> 'resultado' as rb2 \gset
\echo segundo turno del viernes sin repetir el semanal (esperado apto): :rb2
-- plantilla propia con campos nuevos válidos e inválidos
insert into public.plantillas (empresa_id, clave, nombre, rubro, version, secciones)
  select v, 'p-ok', 'Con campos nuevos', 'construccion', 1, '[{"titulo":"X","items":[{"id":"a","texto":"Uno","critico":false,"alerta":true,"foto":"obligatoria","frecuencia":{"tipo":"semanal","dia":5},"ayuda":"Mirá bien"}]}]' from ctx where k = 'B';
select pg_temp.esperar_error($$insert into public.plantillas (empresa_id, clave, nombre, rubro, version, secciones)
  select v, 'p-mal', 'Mal', 'construccion', 1, '[{"titulo":"X","items":[{"id":"a","texto":"Uno","critico":true,"alerta":true}]}]' from ctx where k = 'B'$$, 'crítico y advertencia');
select pg_temp.esperar_error($$insert into public.plantillas (empresa_id, clave, nombre, rubro, version, secciones)
  select v, 'p-mal', 'Mal', 'construccion', 1, '[{"titulo":"X","items":[{"id":"a","texto":"Uno","critico":false,"frecuencia":{"tipo":"semanal","dia":9}}]}]' from ctx where k = 'B'$$, 'Frecuencia inválida');
reset role;
-- la base v2 no tiene el seguro, el matafuego no es crítico y la pérdida es advertencia
do $$ declare it jsonb; begin
  select x into it from public.plantillas p, jsonb_array_elements(p.secciones) s, jsonb_array_elements(s->'items') x where p.empresa_id is null and p.clave = 'excavadora' and p.version = 2 and x->>'texto' ilike 'matafuego%';
  if (it->>'critico')::boolean then raise exception 'FALLÓ: matafuego crítico'; end if;
  if exists (select 1 from public.plantillas p, jsonb_array_elements(p.secciones) s, jsonb_array_elements(s->'items') x where p.empresa_id is null and p.version = 2 and x->>'texto' ilike 'seguro%') then raise exception 'FALLÓ: quedó el seguro'; end if;
  if (select s->>'clave' from public.plantillas p, jsonb_array_elements(p.secciones) with ordinality s(s, n) where p.empresa_id is null and p.clave = 'excavadora' and p.version = 2 and n = 1) <> 'fotos' then raise exception 'FALLÓ: el orden debe empezar por las fotos'; end if;
end $$;


-- ===== Taller: órdenes de trabajo con mecánico, y costos por obra
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a4', 'mecanico-a@ejemplo.com'),
  ('00000000-0000-0000-0000-0000000000a5', 'operario3-a@ejemplo.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.miembros (empresa_id, user_id, nombre, rol)
  select v, '00000000-0000-0000-0000-0000000000a4', 'Mecánico A', 'mecanico' from ctx where k = 'A' returning id \gset mecA_
insert into public.miembros (empresa_id, user_id, nombre, rol)
  select v, '00000000-0000-0000-0000-0000000000a5', 'Operario A3', 'operario' from ctx where k = 'A' returning id \gset opA3_
insert into public.equipos (empresa_id, codigo, nombre, plantilla_clave, ultimo_medidor, tarifa_hora)
  select v, 'RE-OT', 'Retro taller', 'retroexcavadora', 500, 1000 from ctx where k = 'A' returning id \gset eqOT_
insert into public.obras (empresa_id, nombre) select v, 'Ruta 9' from ctx where k = 'A' returning id \gset obraA2_
reset role;

-- el operario encuentra dos fallas (una crítica) y el equipo queda bloqueado
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
select public.aceptar_privacidad((select v from ctx where k = 'A'), 'prueba');
select (select v from ctx where k = 'A')::text || '/00000000-0000-0000-0000-0000000000a5/' as prefo \gset
select (public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'eqOT_id', 'obra_id', :'obraA_id', 'inicio', '2026-11-10 07:00-03',
  'med_ini', 500, 'ubic_ref', 'Obrador', 'selfie_path', :'prefo' || 's.jpg', 'firma_path', :'prefo' || 'f.png', 'medidor_foto_path', :'prefo' || 'm.jpg', 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('retroexcavadora', jsonb_build_object('cabina.1', jsonb_build_object('v','falla','nota','cinturón cortado','foto', :'prefo' || 'c.jpg'),
                                                                    'fluidos.5', '{"v":"falla","nota":"gotea"}'::jsonb))))->>'jornada_id') as jot1 \gset
reset role;
do $$ begin
  if (select estado from public.equipos where codigo = 'RE-OT') <> 'bloqueado' then raise exception 'FALLÓ: RE-OT debería estar bloqueado'; end if;
end $$;

-- el mecánico no ve nada que no le asignaron y no puede crear órdenes
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
select pg_temp.esperar_error(format($$select public.crear_orden(jsonb_build_object('equipo_id', %L, 'titulo', 'Yo solo'))$$, :'eqOT_id'), 'No tenés permiso');
do $$ begin
  if exists (select 1 from public.fallas) then raise exception 'FALLÓ: el mecánico ve fallas sin orden'; end if;
end $$;
reset role;

-- la supervisión crea la orden con las fallas del equipo
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select string_agg(id::text, ',') as fallas_ot from public.fallas where equipo_id = :'eqOT_id' \gset
select public.crear_orden(jsonb_build_object('equipo_id', :'eqOT_id', 'falla_ids', string_to_array(:'fallas_ot', ','), 'titulo', 'Cinturón y pérdida',
  'prioridad', 'alta', 'asignado_a', :'mecA_id'))->>'orden_id' as ot1 \gset
select pg_temp.esperar_error(format($$select public.crear_orden(jsonb_build_object('equipo_id', %L, 'falla_ids', string_to_array(%L, ','), 'titulo', 'Otra'))$$, :'eqOT_id', :'fallas_ot'), 'otra orden abierta');
select pg_temp.esperar_error(format($$select public.crear_orden(jsonb_build_object('equipo_id', %L, 'falla_ids', string_to_array(%L, ','), 'titulo', 'Mezcla'))$$, (select v from ctx where k = 'eqA'), :'fallas_ot'), 'mismo equipo');
-- orden preventiva sin fallas, numerada 2
select (public.crear_orden(jsonb_build_object('equipo_id', :'eqOT_id', 'titulo', 'Engrase general', 'prioridad', 'baja'))->>'numero') as n2 \gset
\echo número de la segunda orden (esperado 2): :n2
reset role;

-- B no ve ni toca las órdenes de A
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin if exists (select 1 from public.ordenes_trabajo) then raise exception 'FALLÓ: B ve órdenes de A'; end if; end $$;
select pg_temp.esperar_error(format($$select public.agregar_repuesto(%L, 'Intruso', 1, 1)$$, :'ot1'), 'No tenés permiso');
select pg_temp.esperar_error(format($$select public.terminar_orden(%L, '{"trabajo_realizado":"intruso total"}')$$, :'ot1'), 'No tenés permiso');
select pg_temp.esperar_error(format($$select public.costos_por_obra(%L, '2026-11-01', '2026-11-30')$$, (select v from ctx where k = 'A')), 'No tenés permiso');
reset role;

-- otro operario no puede trabajar la orden
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
select pg_temp.esperar_error(format($$select public.cambiar_estado_orden(%L, 'en_curso')$$, :'ot1'), 'No tenés permiso');
reset role;

-- el mecánico la trabaja
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
select (select v from ctx where k = 'A')::text || '/00000000-0000-0000-0000-0000000000a4/' as prefm \gset
do $$ begin
  if (select count(*) from public.ordenes_trabajo) <> 1 then raise exception 'FALLÓ: el mecánico debe ver solo su orden'; end if;
  if (select count(*) from public.fallas) <> 2 then raise exception 'FALLÓ: el mecánico debe ver las fallas de su orden'; end if;
  if not public.foto_de_mi_orden((select foto_path from public.fallas where critica)) then raise exception 'FALLÓ: el mecánico debe ver la foto de la falla'; end if;
  if public.foto_de_mi_orden((select selfie_path from public.jornadas limit 1)) then raise exception 'FALLÓ: el mecánico no debe ver selfies'; end if;
end $$;
select public.cambiar_estado_orden(:'ot1', 'en_curso');
select pg_temp.esperar_error(format($$select public.cambiar_estado_orden(%L, 'cancelada')$$, :'ot1'), 'Solo la supervisión');
select public.agregar_repuesto(:'ot1', 'Cinturón de seguridad', 1, 45000) as rep1 \gset
select public.agregar_repuesto(:'ot1', 'Junta del cárter', 2, 5000);
select public.agregar_repuesto(:'ot1', 'Repuesto equivocado', 1, 99999) as rep3 \gset
select public.quitar_repuesto(:'rep3');
select pg_temp.esperar_error(format($$select public.terminar_orden(%L, '{"trabajo_realizado":"ok"}')$$, :'ot1'), 'Contá qué trabajo');
select pg_temp.esperar_error(format($$select public.terminar_orden(%L, jsonb_build_object('trabajo_realizado', 'Cambio de cinturón', 'foto_path', %L))$$, :'ot1', :'prefo' || 'x.jpg'), 'Foto inválida');
select public.terminar_orden(:'ot1', jsonb_build_object('trabajo_realizado', 'Cambio de cinturón y junta del cárter', 'horas', 3, 'costo_mano_obra', 30000,
  'medidor', 508, 'foto_path', :'prefm' || 'ot.jpg'))->>'libero_equipo' as libero \gset
\echo la orden liberó el equipo (esperado true): :libero
select pg_temp.esperar_error(format($$select public.agregar_repuesto(%L, 'Tarde', 1, 1)$$, :'ot1'), 'ya está cerrada');
reset role;

do $$ declare o public.ordenes_trabajo; m public.mantenimientos; begin
  select * into o from public.ordenes_trabajo where numero = 1 and empresa_id = (select v from ctx where k = 'A');
  if o.estado <> 'terminada' or not o.libero_equipo or o.iniciada_en is null then raise exception 'FALLÓ: orden %', row_to_json(o); end if;
  if exists (select 1 from public.fallas where orden_id = o.id and estado = 'abierta') then raise exception 'FALLÓ: quedaron fallas abiertas'; end if;
  if (select reparacion from public.fallas where orden_id = o.id limit 1) not like 'OT 1:%' then raise exception 'FALLÓ: la reparación cita la OT'; end if;
  select * into m from public.mantenimientos where equipo_id = o.equipo_id;
  if m.tipo <> 'reparacion' or m.costo <> 85000 or m.responsable <> 'Mecánico A' then raise exception 'FALLÓ: historial %', row_to_json(m); end if;
  if (select estado from public.equipos where id = o.equipo_id) <> 'operativo' then raise exception 'FALLÓ: el equipo no se liberó'; end if;
  if not exists (select 1 from public.eventos_equipo where equipo_id = o.equipo_id and tipo = 'liberacion' and detalle like 'OT 1:%') then raise exception 'FALLÓ: falta el evento de liberación'; end if;
end $$;

-- cancelar libera las fallas para otra orden; el mecánico no ve las órdenes de otro
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select (select id from public.ordenes_trabajo where numero = 2 and empresa_id = (select v from ctx where k = 'A')) as ot2 \gset
select public.editar_orden(:'ot2', jsonb_build_object('prioridad', 'media', 'asignado_a', :'mecA_id'));
select public.cambiar_estado_orden(:'ot2', 'cancelada');
select pg_temp.esperar_error(format($$select public.cambiar_estado_orden(%L, 'en_curso')$$, :'ot2'), 'ya está cerrada');

-- costos: segunda jornada en otra obra, carga de combustible sin obra y tarifa por hora
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
select (public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'eqOT_id', 'obra_id', :'obraA2_id', 'inicio', '2026-11-11 07:00-03',
  'med_ini', 508, 'ubic_ref', 'Obrador', 'selfie_path', :'prefo' || 's.jpg', 'firma_path', :'prefo' || 'f.png', 'medidor_foto_path', :'prefo' || 'm.jpg', 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('retroexcavadora')))->>'jornada_id') as jot2 \gset
select public.cerrar_jornada(:'jot2', 532, null, null, false, true);
select (public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'eqOT_id', 'obra_id', :'obraA_id', 'inicio', '2026-11-12 07:00-03',
  'med_ini', 532, 'ubic_ref', 'Obrador', 'selfie_path', :'prefo' || 's.jpg', 'firma_path', :'prefo' || 'f.png', 'medidor_foto_path', :'prefo' || 'm.jpg', 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('retroexcavadora')))->>'jornada_id') as jot3 \gset
select public.cerrar_jornada(:'jot3', 540, null, null, false, true);
select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'eqOT_id', 'cargado_en', '2026-11-11 18:00-03',
  'litros', 320, 'medidor', 532, 'tanque_lleno', true, 'precio_litro', 1000));
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ declare c jsonb; r1 jsonb; r2 jsonb; begin
  c := public.costos_por_obra((select v from ctx where k = 'A'), '2026-11-01', greatest(current_date, '2026-11-30'));
  select x into r1 from jsonb_array_elements(c->'filas') x where x->>'codigo' = 'RE-OT' and x->>'obra' = 'Ruta 5';
  select x into r2 from jsonb_array_elements(c->'filas') x where x->>'codigo' = 'RE-OT' and x->>'obra' = 'Ruta 9';
  -- Ruta 5: 8 h (la jornada no apta no cuenta), Ruta 9: 24 h. Combustible 320 l / $320.000 y reparación $85.000 se reparten 25 % / 75 %
  if (r1->>'uso')::numeric <> 8 or (r1->>'costo_equipo')::numeric <> 8000 or (r1->>'litros')::numeric <> 80
     or (r1->>'combustible')::numeric <> 80000 or (r1->>'reparaciones')::numeric <> 21250 or (r1->>'total')::numeric <> 109250 then
    raise exception 'FALLÓ: costos Ruta 5 %', r1; end if;
  if (r2->>'dias')::int <> 1 or (r2->>'costo_equipo')::numeric <> 24000 or (r2->>'total')::numeric <> 24000 + 240000 + 63750 then
    raise exception 'FALLÓ: costos Ruta 9 %', r2; end if;
  if c->'sin_tarifa' ? 'RE-OT' then raise exception 'FALLÓ: RE-OT tiene tarifa'; end if;
end $$;
reset role;


-- ===== Supervisión: historial, fallas repetidas, mapa, asignaciones y resumen diario
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ declare n int; r record; c jsonb; begin
  -- historial del equipo del taller: checklists, fallas, orden creada y terminada, liberación, carga
  select count(*) into n from public.historial_equipo((select id from public.equipos where codigo = 'RE-OT'), 3650);
  if n < 8 then raise exception 'FALLÓ: historial corto (%)', n; end if;
  for r in select * from (values ('checklist'), ('falla'), ('orden'), ('orden_terminada'), ('evento'), ('combustible')) v(t) loop
    if not exists (select 1 from public.historial_equipo((select id from public.equipos where codigo = 'RE-OT'), 3650) h where h.tipo = r.t) then raise exception 'FALLÓ: falta % en el historial', r.t; end if;
  end loop;
  if exists (select 1 from public.historial_equipo((select id from public.equipos where codigo = 'RE-OT'), 3650) h where h.tipo = 'mantenimiento') then raise exception 'FALLÓ: la reparación de la OT sale duplicada'; end if;
  -- resumen del día 11/11: una jornada en Ruta 9, 24 h, 320 L
  c := public.resumen_diario((select v from ctx where k = 'A'), '2026-11-11');
  if (c->>'litros')::numeric < 320 or not exists (select 1 from jsonb_array_elements(c->'por_obra') x where x->>'obra' = 'Ruta 9' and (x->>'horas')::numeric = 24) then raise exception 'FALLÓ: resumen %', c; end if;
  c := public.resumen_diario((select v from ctx where k = 'A'), '2026-11-10');
  if (c->>'no_aptos')::int < 1 or jsonb_array_length(c->'fallas_nuevas') < 2 then raise exception 'FALLÓ: resumen del 10/11 %', c; end if;
end $$;
-- asignaciones: el operario A3 solo puede usar RE-OT y la obra Ruta 9
select public.asignar(:'opA3_id', array[:'eqOT_id']::uuid[], array[:'obraA2_id']::uuid[]);
select pg_temp.esperar_error(format($$select public.asignar(%L, array[%L]::uuid[], '{}')$$, :'opA3_id', (select v from ctx where k = 'eqB')), 'otra empresa');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.esperar_error(format($$select public.asignar(%L, '{}', '{}')$$, :'opA3_id'), 'No tenés permiso');
select pg_temp.esperar_error(format($$select * from public.historial_equipo(%L)$$, :'eqOT_id'), 'No tenés permiso');
do $$ begin
  if exists (select 1 from public.asignaciones) then raise exception 'FALLÓ: B ve asignaciones de A'; end if;
  if exists (select 1 from public.ubicaciones_flota((select v from ctx where k = 'A'))) then raise exception 'FALLÓ: B ve el mapa de A'; end if;
  if exists (select 1 from public.fallas_repetidas((select v from ctx where k = 'A'), 3650)) then raise exception 'FALLÓ: B ve fallas de A'; end if;
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
do $$ begin if (select count(*) from public.asignaciones) <> 2 then raise exception 'FALLÓ: el operario debe ver sus 2 asignaciones'; end if; end $$;
-- obra no asignada
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', %L, 'obra_id', %L, 'inicio', '2026-11-13 07:00-03',
  'med_ini', 540, 'ubic_ref', 'Obrador', 'selfie_path', %L, 'firma_path', %L, 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('retroexcavadora')))$$, :'eqOT_id', :'obraA_id', :'prefo' || 's.jpg', :'prefo' || 'f.png'), 'No tenés asignada la obra Ruta 5');
-- equipo no asignado
select pg_temp.esperar_error(format($$select public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', %L, 'inicio', '2026-11-13 07:00-03',
  'med_ini', 99999, 'ubic_ref', 'Obrador', 'selfie_path', %L, 'firma_path', %L, 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', '{"doc.1":{"v":"ok"},"c.x1":{"v":"ok"}}'::jsonb))$$, (select v from ctx where k = 'eqA'), :'prefo' || 's.jpg', :'prefo' || 'f.png'), 'No tenés asignado el equipo EX-01');
-- lo asignado sí: y vuelve a fallar el cinturón (ya reparado por la OT 1) → falla que reaparece
select public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'eqOT_id', 'obra_id', :'obraA2_id', 'inicio', '2026-11-13 07:00-03',
  'med_ini', 540, 'lat', -31.4, 'lng', -64.2, 'precision_m', 8, 'selfie_path', :'prefo' || 's.jpg', 'firma_path', :'prefo' || 'f.png', 'medidor_foto_path', :'prefo' || 'm.jpg', 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('retroexcavadora', jsonb_build_object('cabina.1', jsonb_build_object('v','falla','nota','otra vez el cinturón','foto', :'prefo' || 'c.jpg'))))) ->> 'resultado' as rrep \gset
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ declare r record; begin
  select * into r from public.fallas_repetidas((select v from ctx where k = 'A'), 3650) where codigo = 'RE-OT';
  if r.veces <> 2 or r.motivo <> 'reaparecio' or not r.abierta then raise exception 'FALLÓ: falla repetida %', row_to_json(r); end if;
  select * into r from public.ubicaciones_flota((select v from ctx where k = 'A')) where codigo = 'RE-OT';
  if r.lat <> -31.4 or r.origen <> 'checklist' or r.operario <> 'Operario A3' or r.estado <> 'bloqueado' then raise exception 'FALLÓ: mapa %', row_to_json(r); end if;
end $$;
select public.asignar(:'opA3_id', '{}', '{}');
reset role;
-- cola del correo diario: una sola vez por empresa y día
do $$ declare n int; begin
  n := public.encolar_resumenes('2026-11-11');
  if n <> 1 then raise exception 'FALLÓ: se esperaba 1 resumen encolado para el 11/11 (solo A trabajó), vinieron %', n; end if;
  if public.encolar_resumenes('2026-11-11') <> 0 then raise exception 'FALLÓ: el resumen se encoló dos veces'; end if;
end $$;


-- ===== Segundo factor y auditoría
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a6', 'supervisor-a@ejemplo.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.miembros (empresa_id, user_id, nombre, rol)
  select v, '00000000-0000-0000-0000-0000000000a6', 'Supervisora A', 'supervisor' from ctx where k = 'A';
update public.equipos set tarifa_hora = 1500, nombre = 'Retro del taller' where codigo = 'RE-OT';
delete from public.obras where nombre = 'Ruta 9' and not exists (select 1 from public.jornadas j where j.obra_id = obras.id);
select public.asignar(:'opA3_id', array[:'eqOT_id']::uuid[], '{}');
select public.liberar_equipo(:'eqOT_id', 'Se cambió el cinturón');
do $$ declare r public.auditoria; begin
  select * into r from public.auditoria where tabla = 'equipos' and accion = 'cambio' order by id desc limit 1;
  if r.quien <> 'Duena A' or r.registro <> 'RE-OT' or (r.despues->>'tarifa_hora')::numeric <> 1500 or r.antes->>'nombre' <> 'Retro taller' or r.despues ? 'ultimo_medidor' then
    raise exception 'FALLÓ: auditoría del cambio de equipo %', row_to_json(r); end if;
  if not exists (select 1 from public.auditoria where accion = 'alta' and tabla = 'miembros' and registro = 'Supervisora A') then raise exception 'FALLÓ: falta el alta de la supervisora'; end if;
  if not exists (select 1 from public.auditoria where accion = 'asignacion' and registro = 'Operario A3' and despues->'equipos' = '["RE-OT"]') then raise exception 'FALLÓ: falta la asignación'; end if;
  if not exists (select 1 from public.auditoria where accion = 'liberacion' and registro = 'RE-OT') then raise exception 'FALLÓ: falta la liberación'; end if;
  if exists (select 1 from public.auditoria where tabla = 'jornadas') then raise exception 'FALLÓ: los checklists no deben auditarse al crearse'; end if;
end $$;
select public.asignar(:'opA3_id', '{}', '{}');
-- nadie puede escribir ni borrar la auditoría
select pg_temp.esperar_error($$delete from public.auditoria$$, 'permission denied');
select pg_temp.esperar_error($$update public.auditoria set quien = 'otro'$$, 'permission denied');
select pg_temp.esperar_error($$select public.auditar((select v from ctx where k = 'A'), 'x', 'x', null, null, null, null)$$, 'permission denied');
reset role;
-- un supervisor ve el panel pero no la auditoría
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
set request.jwt.claims = '{"aal":"aal1"}';
do $$ begin
  if not public.es_gestor((select v from ctx where k = 'A')) then raise exception 'FALLÓ: supervisor sin segundo factor debe poder entrar con aal1'; end if;
  if exists (select 1 from public.auditoria) then raise exception 'FALLÓ: el supervisor ve la auditoría'; end if;
  if public.segundo_factor_pendiente() <> 'nada' then raise exception 'FALLÓ: el supervisor no está obligado'; end if;
end $$;
reset role;
-- el supervisor activa el segundo factor: desde ahí lo necesita
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-0000000000a6', 'verified');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
do $$ begin
  if public.es_gestor((select v from ctx where k = 'A')) then raise exception 'FALLÓ: con factor activado, aal1 no alcanza'; end if;
  if public.segundo_factor_pendiente() <> 'verificar' then raise exception 'FALLÓ: debe pedir el código'; end if;
end $$;
set request.jwt.claims = '{"aal":"aal2"}';
do $$ begin if not public.es_gestor((select v from ctx where k = 'A')) then raise exception 'FALLÓ: con el código vale'; end if; end $$;
reset role;
-- la verificación es opcional: la dueña sin ninguna forma activada entra con aal1
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
set request.jwt.claims = '{"aal":"aal1","session_id":"11111111-1111-1111-1111-111111111111"}';
do $$ begin
  if not public.es_admin((select v from ctx where k = 'A')) then raise exception 'FALLÓ: sin verificación activada, la dueña debe poder entrar'; end if;
  if public.segundo_factor_pendiente() <> 'nada' then raise exception 'FALLÓ: no debe pedir nada'; end if;
  if (public.mis_metodos_2fa()->>'correo')::boolean then raise exception 'FALLÓ: correo no activado'; end if;
end $$;
reset role;
-- código por correo: el servidor guarda solo el hash (acá lo cargamos como lo haría la función 'verificacion')
insert into public.codigos_correo (user_id, hash, expira)
values ('00000000-0000-0000-0000-0000000000a1', encode(sha256(convert_to('00000000-0000-0000-0000-0000000000a1:482913', 'UTF8')), 'hex'), now() + interval '10 minutes');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ begin
  if public.verificar_codigo_correo('111111', true) then raise exception 'FALLÓ: código equivocado aceptado'; end if;
  if (public.mis_metodos_2fa()->>'correo')::boolean then raise exception 'FALLÓ: un código equivocado no activa nada'; end if;
  if not public.verificar_codigo_correo('482913', true) then raise exception 'FALLÓ: el código correcto debe valer'; end if;
  if not (public.mis_metodos_2fa()->>'correo')::boolean or not public.sesion_verificada() then raise exception 'FALLÓ: correo activado y sesión verificada'; end if;
  if not public.es_admin((select v from ctx where k = 'A')) then raise exception 'FALLÓ: sesión verificada por correo'; end if;
end $$;
select pg_temp.esperar_error($$select public.verificar_codigo_correo('482913')$$, 'venció o no se pidió');
-- con el correo activado, otra sesión sin verificar no entra
set request.jwt.claims = '{"aal":"aal1","session_id":"22222222-2222-2222-2222-222222222222"}';
do $$ begin
  if public.es_miembro((select v from ctx where k = 'A')) or exists (select 1 from public.equipos) then raise exception 'FALLÓ: sesión nueva sin código'; end if;
  if public.segundo_factor_pendiente() <> 'verificar' then raise exception 'FALLÓ: debe pedir el código'; end if;
end $$;
select pg_temp.esperar_error($$select public.desactivar_correo_2fa()$$, 'Primero verificá');
-- la app autenticadora (aal2) también verifica esa sesión
set request.jwt.claims = '{"aal":"aal2","session_id":"22222222-2222-2222-2222-222222222222"}';
do $$ begin if not public.es_admin((select v from ctx where k = 'A')) then raise exception 'FALLÓ: aal2 vale'; end if; end $$;
-- cinco intentos y se corta
reset role;
insert into public.codigos_correo (user_id, hash, expira) values ('00000000-0000-0000-0000-0000000000a1', 'x', now() + interval '10 minutes');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ begin for i in 1..5 loop perform public.verificar_codigo_correo('000000'); end loop; end $$;
select pg_temp.esperar_error($$select public.verificar_codigo_correo('000000')$$, 'Demasiados intentos');
-- nadie lee los códigos ni las sesiones verificadas
select pg_temp.esperar_error($$select * from public.codigos_correo$$, 'permission denied');
select pg_temp.esperar_error($$select * from public.sesiones_verificadas$$, 'permission denied');
set request.jwt.claims = '{"aal":"aal1","session_id":"11111111-1111-1111-1111-111111111111"}';
select public.desactivar_correo_2fa();
select public.olvidar_sesion();
do $$ begin
  if (public.mis_metodos_2fa()->>'correo')::boolean then raise exception 'FALLÓ: correo desactivado'; end if;
  if not public.es_admin((select v from ctx where k = 'A')) then raise exception 'FALLÓ: sin formas activadas vuelve a entrar sin código'; end if;
end $$;
reset role;
-- huella o cara: una llave registrada exige verificación; quitarla también la exige
insert into public.huellas (user_id, credencial, clave_publica, nombre, rp_id) values ('00000000-0000-0000-0000-0000000000a1', 'cred-1', 'pk', 'Celular', 'localhost');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
set request.jwt.claims = '{"aal":"aal1","session_id":"33333333-3333-3333-3333-333333333333"}';
do $$ begin
  if public.es_miembro((select v from ctx where k = 'A')) then raise exception 'FALLÓ: con huella registrada, sin verificar no entra'; end if;
  if (public.mis_metodos_2fa()->>'huella')::int <> 1 then raise exception 'FALLÓ: cuenta la huella'; end if;
  if (select nombre from public.huellas) <> 'Celular' then raise exception 'FALLÓ: ve el nombre de su huella'; end if;
end $$;
select pg_temp.esperar_error($$select clave_publica from public.huellas$$, 'permission denied');
select pg_temp.esperar_error(format($$select public.quitar_huella(%L)$$, (select id from public.huellas)), 'Primero verificá');
reset role;
-- el servidor marca la sesión como verificada después de comprobar la firma de la huella
insert into public.sesiones_verificadas (session_id, user_id) values ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-0000000000a1');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ begin if not public.es_admin((select v from ctx where k = 'A')) then raise exception 'FALLÓ: sesión verificada con huella'; end if; end $$;
select public.quitar_huella((select id from public.huellas));
do $$ begin if (public.mis_metodos_2fa()->>'huella')::int <> 0 then raise exception 'FALLÓ: huella quitada'; end if; end $$;
reset role;
set request.jwt.claims = '{"aal":"aal2"}';
-- los operarios (legajo y PIN) no cambian
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
do $$ begin if not public.es_miembro((select v from ctx where k = 'A')) then raise exception 'FALLÓ: el operario con aal1 debe seguir entrando'; end if; end $$;
reset role;
set request.jwt.claims = '{"aal":"aal2"}';

-- borrar una empresa entera no choca con su auditoría
do $$ begin
  delete from public.empresas where slug = 'minera-b';
  if exists (select 1 from public.auditoria where empresa_id = (select v from ctx where k = 'B')) then raise exception 'FALLÓ: quedó auditoría de una empresa borrada'; end if;
end $$;

-- ===== Plantillas estándar intocables; las copias son plantillas nuevas
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.esperar_error($$insert into public.plantillas (empresa_id, clave, nombre, rubro, version, secciones)
  select v, 'cargadora', 'Pisando la estándar', 'construccion', 9, '[{"titulo":"X","items":[{"id":"a","texto":"Uno","critico":false}]}]' from ctx where k = 'A'$$, 'no se modifican');
insert into public.plantillas (empresa_id, clave, nombre, rubro, medidor, version, secciones, basada_en)
  select v, 'p-cargadora-a', 'Cargadora (Constructora A)', 'construccion', 'horas', 1, '[{"titulo":"X","items":[{"id":"a","texto":"Uno","critico":false}]}]', 'cargadora' from ctx where k = 'A';
insert into public.equipos (empresa_id, codigo, nombre, plantilla_clave, ultimo_medidor)
  select v, 'CF-A', 'Cargadora A', 'cargadora', 10 from ctx where k = 'A' returning id \gset cfa_
update public.equipos set plantilla_clave = 'p-cargadora-a' where id = :'cfa_id';
do $$ begin
  if (public.plantilla_vigente((select v from ctx where k = 'A'), 'cargadora')).empresa_id is not null then raise exception 'FALLÓ: la estándar sigue siendo la estándar'; end if;
  if (public.plantilla_vigente((select v from ctx where k = 'A'), 'p-cargadora-a')).nombre <> 'Cargadora (Constructora A)' then raise exception 'FALLÓ: la copia es otra plantilla'; end if;
end $$;
select pg_temp.esperar_error(format($$update public.equipos set plantilla_clave = 'camioneta' where id = %L$$, :'cfa_id'), 'se mide en km');
select pg_temp.esperar_error(format($$update public.equipos set plantilla_clave = 'no-existe' where id = %L$$, :'cfa_id'), 'no existe');
select pg_temp.esperar_error($$update public.plantillas set activa = false where clave = 'p-cargadora-a'$$, 'La usan equipos');
update public.equipos set plantilla_clave = 'cargadora' where id = :'cfa_id';
update public.plantillas set activa = false where clave = 'p-cargadora-a';
-- B no ve la copia de A
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin if exists (select 1 from public.plantillas where clave = 'p-cargadora-a') then raise exception 'FALLÓ: B ve plantillas de A'; end if; end $$;
reset role;

-- ===== Combustible: tanque propio con stock, precio de referencia y precio estimado en los costos
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.tanques (empresa_id, nombre, capacidad) select v, 'Tanque obrador', 5000 from ctx where k = 'A' returning id \gset tq_
select (select id from public.miembros where user_id = '00000000-0000-0000-0000-0000000000a1') as mid \gset
insert into public.movimientos_tanque (empresa_id, tanque_id, tipo, fecha, litros, miembro_id) select v, :'tq_id', 'medicion', now() - interval '5 days', 1000, :'mid' from ctx where k = 'A';
insert into public.movimientos_tanque (empresa_id, tanque_id, tipo, fecha, litros, precio_litro, miembro_id) select v, :'tq_id', 'ingreso', now() - interval '4 days', 2000, 1200, :'mid' from ctx where k = 'A';
-- con un solo tanque, la carga del surtidor propio se le asigna sola; sin precio, toma el del tanque
select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'eqOT_id', 'cargado_en', now() - interval '3 days', 'litros', 300, 'origen', 'surtidor_propio'))->>'tanque_id' as tq_asig \gset
select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'eqOT_id', 'cargado_en', now() - interval '2 days', 'litros', 200, 'tanque_id', :'tq_id'));
-- una carga en estación sin precio no es del tanque: toma el precio de referencia
update public.empresas set precio_gasoil = 1500 where id = (select v from ctx where k = 'A');
select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'eqOT_id', 'cargado_en', now() - interval '2 days', 'litros', 40, 'origen', 'estacion', 'tanque_id', :'tq_id'));
insert into public.movimientos_tanque (empresa_id, tanque_id, tipo, fecha, litros, miembro_id) select v, :'tq_id', 'medicion', now() - interval '1 day', 2400, :'mid' from ctx where k = 'A';
do $$ declare t jsonb; c jsonb; begin
  if (select count(*) from public.cargas_combustible where tanque_id = (select id from public.tanques where nombre = 'Tanque obrador')) <> 2 then raise exception 'FALLÓ: las cargas del surtidor van al tanque y la de estación no'; end if;
  select x into t from jsonb_array_elements(public.stock_tanques((select v from ctx where k = 'A'))) x;
  -- 1000 + 2000 − 500 = 2500 esperados; se midieron 2400 → faltan 100 L (más de 50 y del 2 % de lo despachado)
  if (t->>'esperado_en_medicion')::numeric <> 2500 or (t->>'diferencia')::numeric <> -100 or not (t->>'faltante')::boolean or (t->>'stock')::numeric <> 2400 or (t->>'precio')::numeric <> 1200 then
    raise exception 'FALLÓ: stock del tanque %', t; end if;
  c := public.costos_por_obra((select v from ctx where k = 'A'), (current_date - 10), current_date);
  if (c->>'litros_sin_precio')::numeric <> 0 or (c->>'precio_referencia')::numeric <> 1500 then raise exception 'FALLÓ: precios %', c - 'filas'; end if;
  -- 500 L a $1200 (tanque) + 40 L a $1500 (referencia) = $660.000, todo estimado; el equipo no trabajó en el período
  if (c->>'combustible_sin_uso')::numeric <> 660000 then raise exception 'FALLÓ: combustible sin uso %', c->>'combustible_sin_uso'; end if;
end $$;
select pg_temp.esperar_error(format($$update public.movimientos_tanque set litros = 9999 where tanque_id = %L$$, :'tq_id'), 'permission denied');
reset role;
-- B no ve ni carga en el tanque de A
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin if exists (select 1 from public.tanques) or exists (select 1 from public.movimientos_tanque) then raise exception 'FALLÓ: B ve tanques de A'; end if; end $$;
select pg_temp.esperar_error(format($$select public.stock_tanques(%L)$$, (select v from ctx where k = 'A')), 'No tenés permiso');
select pg_temp.esperar_error(format($$insert into public.movimientos_tanque (empresa_id, tanque_id, tipo, litros) values (%L, %L, 'ingreso', 10)$$, (select v from ctx where k = 'B'), :'tq_id'), 'row-level security');
reset role;

-- ===== Mano de obra (solo administración), presupuestos y stock del taller
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.costos_personal (miembro_id, empresa_id, costo_hora) select :'opA3_id', v, 5000 from ctx where k = 'A';
update public.obras set presupuesto_mensual = 1000000 where id = :'obraA_id';
do $$ declare c jsonb; r jsonb; begin
  c := public.costos_por_obra((select v from ctx where k = 'A'), '2026-11-01', greatest(current_date, '2026-11-30'));
  -- jornada del 12/11 de Operario A3 en Ruta 5 (RE-OT): de 07:00 a la hora del cierre → mano de obra > 0 y suma al total
  select x into r from jsonb_array_elements(c->'filas') x where x->>'codigo' = 'RE-OT' and x->>'obra' = 'Ruta 5';
  if not (c->>'con_mano_obra')::boolean or coalesce((r->>'mano_obra')::numeric, 0) <= 0 then raise exception 'FALLÓ: mano de obra %', r; end if;
  if (r->>'total')::numeric <> (r->>'costo_equipo')::numeric + (r->>'combustible')::numeric + (r->>'reparaciones')::numeric + (r->>'mano_obra')::numeric then raise exception 'FALLÓ: total con mano de obra %', r; end if;
  if (c->'presupuestos'->((select v from ctx where k = 'obraA')::text)->>'mensual')::numeric <> 1000000 then raise exception 'FALLÓ: presupuesto %', c->'presupuestos'; end if;
end $$;
reset role;
-- la supervisora no ve el costo de las personas ni la mano de obra
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
do $$ declare c jsonb; begin
  if exists (select 1 from public.costos_personal) then raise exception 'FALLÓ: supervisora ve costos del personal'; end if;
  c := public.costos_por_obra((select v from ctx where k = 'A'), '2026-11-01', greatest(current_date, '2026-11-30'));
  if (c->>'con_mano_obra')::boolean or exists (select 1 from jsonb_array_elements(c->'filas') x where x->>'mano_obra' is not null) then raise exception 'FALLÓ: supervisora ve mano de obra'; end if;
end $$;
reset role;
-- depósito: alta, compra con costo promedio, salida por OT, devolución y ajuste
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.articulos (empresa_id, codigo, descripcion, unidad, minimo) select v, 'FIL-01', 'Filtro de aceite', 'u', 2 from ctx where k = 'A' returning id \gset art_
insert into public.movimientos_stock (empresa_id, articulo_id, tipo, cantidad, costo_unitario, miembro_id) select v, :'art_id', 'ingreso', 4, 10000, :'mid' from ctx where k = 'A';
insert into public.movimientos_stock (empresa_id, articulo_id, tipo, cantidad, costo_unitario, miembro_id) select v, :'art_id', 'ingreso', 4, 14000, :'mid' from ctx where k = 'A';
select pg_temp.esperar_error(format($$update public.articulos set stock = 99 where id = %L$$, :'art_id'), 'permission denied');
select public.crear_orden(jsonb_build_object('equipo_id', :'eqOT_id', 'titulo', 'Service con filtro', 'asignado_a', :'mecA_id'))->>'orden_id' as ot9 \gset
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
select pg_temp.esperar_error(format($$select public.agregar_repuesto(%L, null, 20, null, %L)$$, :'ot9', :'art_id'), 'En el depósito hay');
select public.agregar_repuesto(:'ot9', null, 3, null, :'art_id') as rep9 \gset
do $$ declare a public.articulos; r public.repuestos_orden; begin
  select * into a from public.articulos where codigo = 'FIL-01';
  select * into r from public.repuestos_orden where articulo_id = a.id;
  if a.stock <> 5 or a.costo_promedio <> 12000 or r.costo_unitario <> 12000 or r.descripcion <> 'Filtro de aceite' then raise exception 'FALLÓ: salida del depósito % %', row_to_json(a), row_to_json(r); end if;
end $$;
select pg_temp.esperar_error(format($$insert into public.movimientos_stock (empresa_id, articulo_id, tipo, cantidad) values (%L, %L, 'ingreso', 5)$$, (select v from ctx where k = 'A'), :'art_id'), 'row-level security');
select public.quitar_repuesto(:'rep9');
do $$ begin if (select stock from public.articulos where codigo = 'FIL-01') <> 8 then raise exception 'FALLÓ: devolución al depósito'; end if; end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.movimientos_stock (empresa_id, articulo_id, tipo, cantidad, miembro_id, notas) select v, :'art_id', 'ajuste', 1, :'mid', 'Conteo' from ctx where k = 'A';
do $$ begin
  if (select stock from public.articulos where codigo = 'FIL-01') <> 1 then raise exception 'FALLÓ: ajuste por conteo'; end if;
  if exists (select 1 from public.auditoria where tabla = 'articulos' and accion = 'cambio') then raise exception 'FALLÓ: los movimientos de stock no van a la auditoría'; end if;
end $$;
select public.cambiar_estado_orden(:'ot9', 'cancelada');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin if exists (select 1 from public.articulos) or exists (select 1 from public.costos_personal) then raise exception 'FALLÓ: B ve datos de A'; end if; end $$;
reset role;

-- ===== Tarjetero: marcaciones, horas para sueldos, ausentes y mano de obra por obra
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a7', 'reloj-a@ejemplo.com');
update public.miembros set creado_en = '2026-10-01' where id = :'opA3_id';
create function pg_temp.afirmar(ok boolean, que text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FALLÓ: %', que; end if; end $$;   -- dado de alta antes del período (antes de eso no hay ausencias)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
update public.obras set lat = -31.4, lng = -64.2, radio_m = 200 where id = :'obraA_id';
insert into public.miembros (empresa_id, user_id, nombre, legajo, rol) select v, '00000000-0000-0000-0000-0000000000a7', 'Reloj obrador', 'R1', 'reloj' from ctx where k = 'A';
insert into public.ajustes_asistencia (empresa_id) select v from ctx where k = 'A';
insert into public.feriados (empresa_id, fecha, nombre) select v, '2026-11-23', 'Soberanía Nacional' from ctx where k = 'A';
-- marcaciones cargadas a mano (con motivo) para Operario A3 en Ruta 5
select public.marcacion_manual(v, :'opA3_id', x.t, x.c::timestamptz, :'obraA_id', 'Prueba de horas') from ctx, (values
  ('entrada', '2026-11-02 08:30-03'), ('salida', '2026-11-02 12:00-03'),     -- lunes: llegó tarde
  ('entrada', '2026-11-04 07:00-03'), ('salida', '2026-11-04 18:00-03'),     -- miércoles: 11 h → 9 normales + 2 al 50 %
  ('entrada', '2026-11-07 07:00-03'), ('salida', '2026-11-07 15:00-03'),     -- sábado: 4 normales + 2 al 50 % + 2 al 100 % (desde las 13)
  ('entrada', '2026-11-08 08:00-03'), ('salida', '2026-11-08 12:00-03')      -- domingo: 4 al 100 %
) x(t, c) where k = 'A';
select pg_temp.esperar_error(format($$select public.marcacion_manual(%L, %L, 'entrada', now(), null, '')$$, (select v from ctx where k = 'A'), :'opA3_id'), 'motivo');
do $$ declare r jsonb; d jsonb; begin
  r := public.asistencia((select v from ctx where k = 'A'), '2026-11-02', '2026-11-08');
  select x into d from jsonb_array_elements(r->'dias') x where x->>'fecha' = '2026-11-04' and x->>'miembro_id' = (select id::text from public.miembros where nombre = 'Operario A3');
  if (d->>'normales')::numeric <> 9 or (d->>'al50')::numeric <> 2 or (d->>'al100')::numeric <> 0 or (d->>'tarde')::boolean then raise exception 'FALLÓ: día de semana %', d; end if;
  select x into d from jsonb_array_elements(r->'dias') x where x->>'fecha' = '2026-11-07' and x->>'miembro_id' = (select id::text from public.miembros where nombre = 'Operario A3');
  if (d->>'normales')::numeric <> 4 or (d->>'al50')::numeric <> 2 or (d->>'al100')::numeric <> 2 then raise exception 'FALLÓ: sábado %', d; end if;
  select x into d from jsonb_array_elements(r->'dias') x where x->>'fecha' = '2026-11-08' and x->>'miembro_id' = (select id::text from public.miembros where nombre = 'Operario A3');
  if (d->>'normales')::numeric <> 0 or (d->>'al100')::numeric <> 4 then raise exception 'FALLÓ: domingo %', d; end if;
  select x into d from jsonb_array_elements(r->'dias') x where x->>'fecha' = '2026-11-02' and x->>'miembro_id' = (select id::text from public.miembros where nombre = 'Operario A3');
  if not (d->>'tarde')::boolean or (d->>'horas')::numeric <> 3.5 then raise exception 'FALLÓ: llegada tarde %', d; end if;
  -- martes 3 y jueves 5 sin marcar: ausente; el reloj y la dueña no se cuentan
  if not exists (select 1 from jsonb_array_elements(r->'ausencias') x where x->>'fecha' = '2026-11-03' and x->>'miembro_id' = (select id::text from public.miembros where nombre = 'Operario A3'))
    then raise exception 'FALLÓ: ausencia %', r->'ausencias'; end if;
  if exists (select 1 from jsonb_array_elements(r->'ausencias') x where x->>'miembro_id' in (select id::text from public.miembros where rol::text in ('reloj', 'dueno')))
    then raise exception 'FALLÓ: cuenta ausente al reloj o a la dueña'; end if;
  if exists (select 1 from jsonb_array_elements(r->'ausencias') x where x->>'fecha' = '2026-11-08') then raise exception 'FALLÓ: el domingo no es ausencia'; end if;
  -- feriado del 23: no es ausencia
  r := public.asistencia((select v from ctx where k = 'A'), '2026-11-23', '2026-11-23');
  if jsonb_array_length(r->'ausencias') <> 0 then raise exception 'FALLÓ: feriado contado como ausencia %', r->'ausencias'; end if;
  -- mano de obra por obra desde el tarjetero: (9 + 1,5×2) + (4 + 1,5×2 + 2×2) + 2×4 + 3,5 = 34,5 h equivalentes × $ 5000
  r := public.costos_por_obra((select v from ctx where k = 'A'), '2026-11-01', '2026-11-10');
  if r->>'mano_obra_fuente' <> 'tarjetero' or (r->'mano_obra_obras'->((select v from ctx where k = 'obraA')::text)->>'pesos')::numeric <> 172500
    or exists (select 1 from jsonb_array_elements(r->'filas') x where x->>'mano_obra' is not null) then raise exception 'FALLÓ: mano de obra del tarjetero %', r->'mano_obra_obras'; end if;
  if (select count(*) from public.auditoria where accion = 'marcacion_manual') <> 8 then raise exception 'FALLÓ: auditoría de marcaciones manuales'; end if;
end $$;
select public.qr_de_obra(:'obraA_id') as qra \gset
reset role;

-- el operario marca desde su celular: entrada, salida, fuera de la obra, QR, foto obligatoria, sin duplicar
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select (select empresa_id::text from public.miembros where user_id = auth.uid()) || '/' || auth.uid()::text || '/marca.jpg' as fm \gset
select gen_random_uuid() as cid \gset
select public.marcar(jsonb_build_object('empresa_id', v, 'obra_id', :'obraA_id', 'lat', -31.4005, 'lng', -64.2005, 'precision_m', 20, 'foto_path', :'fm', 'client_id', :'cid')) as m1 from ctx where k = 'A' \gset
select pg_temp.afirmar(r->>'tipo' = 'entrada' and (r->>'dentro')::boolean and (r->>'verificada')::boolean, 'entrada desde el celular ' || r::text) from (select :'m1'::jsonb as r) x;
-- reenviar lo mismo (bandeja sin señal) no duplica
select public.marcar(jsonb_build_object('empresa_id', v, 'obra_id', :'obraA_id', 'lat', -31.4005, 'lng', -64.2005, 'foto_path', :'fm', 'client_id', :'cid'))->>'ya' as ya from ctx where k = 'A' \gset
select pg_temp.afirmar(:'ya' = 'true' and (select count(*) from public.marcaciones where modo = 'celular') = 1, 'idempotencia de marcar');
select public.marcar(jsonb_build_object('empresa_id', v, 'lat', -31.4005, 'lng', -64.2005, 'foto_path', :'fm'))->>'tipo' as t2 from ctx where k = 'A' \gset
select pg_temp.afirmar(:'t2' = 'salida' and (select obra_id from public.marcaciones where tipo = 'salida' and modo = 'celular') is not null, 'la salida va a la obra de la entrada');
select pg_temp.esperar_error(format($$select public.marcar(jsonb_build_object('empresa_id', %L, 'tipo', 'salida', 'foto_path', %L))$$, (select v from ctx where k = 'A'), :'fm'), 'hace un momento');
select pg_temp.esperar_error(format($$select public.marcar(jsonb_build_object('empresa_id', %L, 'obra_id', %L))$$, (select v from ctx where k = 'A'), :'obraA_id'), 'Falta la foto');
select pg_temp.esperar_error(format($$select public.marcar(jsonb_build_object('empresa_id', %L, 'foto_path', %L))$$, (select v from ctx where k = 'A'), (select v from ctx where k = 'A')::text || '/otro/x.jpg'), 'Foto inválida');
-- a 5 km de la obra: queda para revisar
select public.marcar(jsonb_build_object('empresa_id', v, 'tipo', 'entrada', 'obra_id', :'obraA_id', 'lat', -31.45, 'lng', -64.2, 'precision_m', 10, 'foto_path', :'fm')) as m3 from ctx where k = 'A' \gset
select pg_temp.afirmar(not (r->>'dentro')::boolean and not (r->>'verificada')::boolean and r->>'observacion' like 'Fuera de las ubicaciones permitidas (a 5,6 km de Ruta 5)%' and r->>'autorizacion' = 'pendiente', 'fuera de la obra ' || r::text) from (select :'m3'::jsonb as r) x;
-- con el QR de la obra (el operario no puede leer los QR)
select public.marcar(jsonb_build_object('empresa_id', v, 'tipo', 'salida', 'qr', :'qra', 'foto_path', :'fm'))->>'obra' as oq from ctx where k = 'A' \gset
select pg_temp.afirmar(:'oq' = 'Ruta 5' and exists (select 1 from public.marcaciones where modo = 'qr'), 'marcar con QR');
select pg_temp.esperar_error(format($$select public.marcar(jsonb_build_object('empresa_id', %L, 'qr', 'falso', 'foto_path', %L))$$, (select v from ctx where k = 'A'), :'fm'), 'QR');
do $$ begin if exists (select 1 from public.obras_qr) then raise exception 'FALLÓ: el operario ve los QR de las obras'; end if; end $$;
select pg_temp.esperar_error(format($$select public.qr_de_obra(%L)$$, :'obraA_id'), 'No tenés permiso');
-- hasta 3 días sin señal vale la hora del teléfono (queda para revisar); más, no
select public.marcar(jsonb_build_object('empresa_id', v, 'tipo', 'entrada', 'cuando', now() - interval '1 day', 'foto_path', :'fm'))->>'verificada' as vd from ctx where k = 'A' \gset
select pg_temp.afirmar(:'vd' = 'false', 'marcación diferida sin revisar');
select pg_temp.esperar_error(format($$select public.marcar(jsonb_build_object('empresa_id', %L, 'cuando', now() - interval '5 days', 'foto_path', %L))$$, (select v from ctx where k = 'A'), :'fm'), 'más de 3 días');
-- no puede escribir directo, ni ver el reporte de la empresa (solo el suyo), ni las marcaciones de otros
select pg_temp.esperar_error(format($$insert into public.marcaciones (empresa_id, miembro_id, tipo, cuando, modo) values (%L, %L, 'entrada', now(), 'manual')$$, (select v from ctx where k = 'A'), :'opA3_id'), 'permission denied');
select pg_temp.esperar_error(format($$select public.asistencia(%L, '2026-11-01', '2026-11-30')$$, (select v from ctx where k = 'A')), 'No tenés permiso');
select pg_temp.esperar_error(format($$select public.marcacion_manual(%L, %L, 'entrada', now(), null, 'me olvidé')$$, (select v from ctx where k = 'A'), :'opA3_id'), 'No tenés permiso');
select pg_temp.esperar_error(format($$select public.registrar_marcacion(%L, %L, null, 'entrada', null, 'reloj', null, null, null, null, null, null, true, null)$$, (select v from ctx where k = 'A'), :'opA3_id'), 'permission denied');
do $$ begin
  perform public.asistencia((select v from ctx where k = 'A'), '2026-11-01', '2026-11-30', public.mi_miembro_id((select v from ctx where k = 'A')));
  if exists (select 1 from public.marcaciones where miembro_id <> public.mi_miembro_id((select v from ctx where k = 'A'))) then raise exception 'FALLÓ: el operario ve marcaciones de otros'; end if;
end $$;
reset role;
-- el reloj del obrador no marca por sí mismo
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a7';
select pg_temp.esperar_error(format($$select public.marcar(jsonb_build_object('empresa_id', %L, 'foto_path', %L))$$, (select v from ctx where k = 'A'), (select v from ctx where k = 'A')::text || '/00000000-0000-0000-0000-0000000000a7/x.jpg'), 'reloj');
reset role;
-- la supervisora revisa: valida la de fuera de la obra y anula la diferida (con motivo); todo a la auditoría
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
select pg_temp.esperar_error(format($$select public.anular_marcacion(%L, '')$$, (select id from public.marcaciones where observacion like 'Marcada sin señal%')), 'motivo');
select public.anular_marcacion((select id from public.marcaciones where observacion like 'Marcada sin señal%'), 'No vino ese día');
select public.validar_marcacion((select id from public.marcaciones where observacion like 'Fuera de las ubicaciones%'));
do $$ begin
  if exists (select 1 from public.marcaciones where not verificada and anulada_en is null) then raise exception 'FALLÓ: quedaron marcaciones sin revisar'; end if;
  if (select count(*) from public.obras_qr) <> 1 then raise exception 'FALLÓ: la supervisora no ve el QR'; end if;
end $$;
do $$ begin
  update public.ajustes_asistencia set horas_semana = 12;
  if (select horas_semana from public.ajustes_asistencia limit 1) <> 9 then raise exception 'FALLÓ: la supervisora cambia el horario'; end if;
end $$;
reset role;
select pg_temp.afirmar((select count(*) from public.auditoria where accion in ('anular_marcacion', 'rechazar_marcacion', 'autorizar_marcacion') and quien = 'Supervisora A') = 2, 'auditoría de la revisión');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin if exists (select 1 from public.marcaciones) or exists (select 1 from public.obras_qr) or exists (select 1 from public.feriados) then raise exception 'FALLÓ: B ve el tarjetero de A'; end if; end $$;
select pg_temp.esperar_error(format($$select public.asistencia(%L, '2026-11-01', '2026-11-30')$$, (select v from ctx where k = 'A')), 'No tenés permiso');
reset role;

-- ===== Ubicaciones permitidas y autorización de lo marcado afuera
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
insert into public.lugares_marcacion (empresa_id, nombre, lat, lng, radio_m) select v, 'Taller central', -31.30, -64.30, 150 from ctx where k = 'A';
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
-- en el taller (lugar permitido, sin elegir obra): vale y no necesita autorización
select public.marcar(jsonb_build_object('empresa_id', v, 'tipo', 'entrada', 'lat', -31.3002, 'lng', -64.3001, 'precision_m', 10, 'foto_path', :'fm')) as mt from ctx where k = 'A' \gset
select pg_temp.afirmar(r->>'autorizacion' is null and r->>'lugar' = 'Taller central' and (r->>'dentro')::boolean, 'marca en lugar permitido ' || r::text) from (select :'mt'::jsonb as r) x;
-- un día de hace dos días: entrada afuera (pendiente) y salida en la obra → no suma horas hasta autorizarla
select public.marcar(jsonb_build_object('empresa_id', v, 'tipo', 'entrada', 'obra_id', :'obraA_id', 'lat', -31.6, 'lng', -64.2, 'foto_path', :'fm', 'nota', 'Fui al corralón a buscar material',
  'cuando', ((current_date - 2) + time '08:00') at time zone 'America/Argentina/Buenos_Aires'))->>'id' as mpend from ctx where k = 'A' \gset
select public.marcar(jsonb_build_object('empresa_id', v, 'tipo', 'salida', 'obra_id', :'obraA_id', 'lat', -31.4, 'lng', -64.2, 'foto_path', :'fm',
  'cuando', ((current_date - 2) + time '17:00') at time zone 'America/Argentina/Buenos_Aires')) from ctx where k = 'A';
select pg_temp.afirmar((select nota from public.marcaciones where id = :'mpend') = 'Fui al corralón a buscar material', 'nota de quien marcó');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
select pg_temp.afirmar(coalesce((select sum((x->>'horas')::numeric) from jsonb_array_elements(public.asistencia((select v from ctx where k = 'A'), current_date - 2, current_date - 2)->'dias') x
  where x->>'miembro_id' = (select id::text from public.miembros where nombre = 'Operario A2')), 0) = 0
  and exists (select 1 from jsonb_array_elements(public.asistencia((select v from ctx where k = 'A'), current_date - 2, current_date - 2)->'dias') x where (x->>'pendiente')::boolean), 'lo pendiente no suma horas');
select public.validar_marcacion(:'mpend');
select pg_temp.afirmar((select sum((x->>'horas')::numeric) from jsonb_array_elements(public.asistencia((select v from ctx where k = 'A'), current_date - 2, current_date - 2)->'dias') x
  where x->>'miembro_id' = (select id::text from public.miembros where nombre = 'Operario A2')) = 9, 'autorizada suma sus horas');
select pg_temp.afirmar((select autorizacion = 'autorizada' and autorizada_por is not null from public.marcaciones where id = :'mpend'), 'queda registrado quién autorizó');
-- la supervisora no puede autorizar su propia marcación afuera; la dueña sí
select (select empresa_id::text from public.miembros where user_id = auth.uid()) || '/' || auth.uid()::text || '/m.jpg' as fs \gset
select public.marcar(jsonb_build_object('empresa_id', v, 'lat', -31.9, 'lng', -64.9, 'foto_path', :'fs'))->>'id' as msup from ctx where k = 'A' \gset
select pg_temp.esperar_error(format($$select public.validar_marcacion(%L)$$, :'msup'), 'propia marcación');
-- rechazar: queda anulada como rechazada
select public.marcar(jsonb_build_object('empresa_id', v, 'tipo', 'salida', 'lat', -31.9, 'lng', -64.9, 'foto_path', :'fs'))->>'id' as msup2 from ctx where k = 'A' \gset
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.validar_marcacion(:'msup');
select public.anular_marcacion(:'msup2', 'No estaba trabajando');
select pg_temp.afirmar((select autorizacion = 'rechazada' and anulada_en is not null from public.marcaciones where id = :'msup2'), 'rechazo');
reset role;
-- el operario no puede cargar lugares permitidos
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.esperar_error(format($$insert into public.lugares_marcacion (empresa_id, nombre, lat, lng) values (%L, 'Mi casa', -31, -64)$$, (select v from ctx where k = 'A')), 'row-level security');
reset role;

-- ===== Combustible: vales, cupos y controles automáticos
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.equipos (empresa_id, codigo, nombre, plantilla_clave, ultimo_medidor, capacidad_tanque, consumo_referencia, cupo_dia_l)
  select v, 'CB-01', 'Cargadora de prueba', 'excavadora', 1000, 300, 20, 250 from ctx where k = 'A' returning id \gset cb_
reset role;
update public.empresas set precio_gasoil = 1000 where id = (select v from ctx where k = 'A');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
-- pedido dentro del cupo y sin otro vale abierto: se aprueba solo; el segundo queda pedido
select public.pedir_vale(jsonb_build_object('equipo_id', :'cb_id', 'litros', 200, 'origen', 'estacion', 'motivo', 'Arranque de la semana')) as v1 \gset
select pg_temp.afirmar(r->>'estado' = 'emitido' and (r->>'aprobado_solo')::boolean and r->>'codigo' ~ '^[A-HJ-NP-Z2-9]{6}$', 'vale aprobado solo ' || r::text) from (select :'v1'::jsonb as r) x;
select public.pedir_vale(jsonb_build_object('equipo_id', :'cb_id', 'litros', 100))->>'id' as v2 \gset
select pg_temp.afirmar((select estado from public.vales_combustible where id = :'v2') = 'pedido', 'con otro vale abierto queda pedido');
select pg_temp.esperar_error(format($$select public.aprobar_vale(%L)$$, :'v2'), 'No tenés permiso');
select pg_temp.esperar_error(format($$insert into public.vales_combustible (empresa_id, numero, codigo, equipo_id, litros_max) values (%L, 99, 'ABCDEF', %L, 10)$$, (select v from ctx where k = 'A'), :'cb_id'), 'permission denied');
-- carga con el vale: sin alertas y el vale queda usado
select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'cb_id', 'litros', 200, 'medidor', 1010, 'origen', 'estacion',
  'vale_codigo', (:'v1'::jsonb)->>'codigo', 'cargado_en', greatest(public.inicio_periodo('day'), now() - interval '3 hours'))) as c1 \gset
select pg_temp.afirmar(r->>'control' = 'ok', 'carga con vale ' || r::text) from (select :'c1'::jsonb as r) x;
select pg_temp.afirmar((select estado = 'usado' and carga_id is not null from public.vales_combustible where id = ((:'v1'::jsonb)->>'id')::uuid), 'vale usado');
-- otra carga enseguida, con el mismo vale, sin trabajar casi nada y a precio alto: observada con varias alertas
select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'cb_id', 'litros', 100, 'medidor', 1012, 'origen', 'estacion',
  'vale_codigo', (:'v1'::jsonb)->>'codigo', 'precio_litro', 1300, 'cargado_en', greatest(public.inicio_periodo('day') + interval '1 second', now() - interval '2 hours'))) as c2 \gset
select pg_temp.afirmar(r->>'control' = 'observada' and (select array_agg(a->>'k' order by a->>'k') from jsonb_array_elements(r->'alertas') a) @> array['consumo_alto', 'cupo_dia', 'precio_alto', 'vale_usado'], 'controles ' || r::text) from (select :'c2'::jsonb as r) x;
-- el operario no controla cargas
select pg_temp.esperar_error(format($$select public.controlar_carga(%L, true)$$, (:'c2'::jsonb)->>'carga_id'), 'No tenés permiso');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
select public.aprobar_vale(:'v2', 80);
select pg_temp.afirmar((select estado = 'emitido' and litros_max = 80 and vence_en > now() from public.vales_combustible where id = :'v2'), 'supervisora aprueba el pedido');
select pg_temp.esperar_error(format($$select public.controlar_carga(%L, false, '')$$, (:'c2'::jsonb)->>'carga_id'), 'motivo');
select public.controlar_carga(((:'c2'::jsonb)->>'carga_id')::uuid, false, 'Se investiga: no coincide con las horas');
select pg_temp.afirmar((select control = 'rechazada' from public.cargas_combustible where id = ((:'c2'::jsonb)->>'carga_id')::uuid), 'carga rechazada');
-- exigir vale: la carga de la supervisora sin vale queda observada y no la puede aprobar ella misma
insert into public.ajustes_combustible (empresa_id, exigir_vale) select v, true from ctx where k = 'A';
select (public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'cb_id', 'litros', 30, 'origen', 'surtidor_propio')))->>'carga_id' as c3 \gset
select pg_temp.afirmar((select control = 'observada' and alertas @> '[{"k":"sin_vale"}]' from public.cargas_combustible where id = :'c3'), 'sin vale queda observada');
select pg_temp.esperar_error(format($$select public.controlar_carga(%L, true)$$, :'c3'), 'propia carga');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.controlar_carga(:'c3', true, 'Carga de emergencia');
select pg_temp.esperar_error(format($$select public.anular_vale(%L, '')$$, :'v2'), 'motivo');
select public.anular_vale(:'v2', 'Ya no hace falta');
reset role;
select pg_temp.afirmar((select count(*) from public.auditoria where accion in ('aprobar_vale', 'rechazar_carga', 'aprobar_carga', 'anular_vale')) = 4, 'auditoría de vales y controles');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
do $$ begin if exists (select 1 from public.vales_combustible) or exists (select 1 from public.ajustes_combustible) then raise exception 'FALLÓ: B ve vales de A'; end if; end $$;
reset role;

-- ===== Métricas de uso (solo supervisión)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
select pg_temp.afirmar(jsonb_array_length(r->'semanas') = 8 and (select sum((x->>'cargas')::int) from jsonb_array_elements(r->'semanas') x) >= 3
  and (r->>'personal')::int >= 3 and jsonb_typeof(r->'inactivos') = 'array', 'métricas de uso ' || left(r::text, 300))
  from (select public.metricas_uso((select v from ctx where k = 'A')) as r) x;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.esperar_error(format($$select public.metricas_uso(%L)$$, (select v from ctx where k = 'A')), 'No tenés permiso');
reset role;

-- ===== Alquiler de máquinas entre empresas (A alquila AL-01 a C)
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c1', 'dueno-c@ejemplo.com'), ('00000000-0000-0000-0000-0000000000b2', 'operario-b@ejemplo.com'), ('00000000-0000-0000-0000-0000000000a8', 'operario4-a@ejemplo.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
insert into ctx values ('C', public.crear_empresa('Grúas C', 'gruas-c', 'construccion', 'Dueno C'));
reset role;
insert into public.miembros (empresa_id, user_id, nombre, legajo, rol) select v, '00000000-0000-0000-0000-0000000000b2', 'Operario B', 'B1', 'operario' from ctx where k = 'C';
insert into public.miembros (empresa_id, user_id, nombre, legajo, rol) select v, '00000000-0000-0000-0000-0000000000a8', 'Operario A4', 'A4', 'operario' from ctx where k = 'A';
insert into public.consentimientos (empresa_id, miembro_id, version) select empresa_id, id, public.version_privacidad() from public.miembros where legajo in ('B1', 'A4');
insert into public.equipos (empresa_id, codigo, nombre, plantilla_clave, ultimo_medidor) select v, 'AL-01', 'Excavadora para alquilar', 'excavadora', 500 from ctx where k = 'A' returning id \gset al_
insert into public.obras (empresa_id, nombre) select v, 'Mina Norte' from ctx where k = 'C' returning id \gset obB_
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.esperar_error(format($$select public.ofrecer_alquiler(jsonb_build_object('equipo_id', %L, 'empresa_codigo', 'constructora-a'))$$, :'al_id'), 'propia empresa');
select pg_temp.esperar_error(format($$select public.ofrecer_alquiler(jsonb_build_object('equipo_id', %L, 'empresa_codigo', 'no-existe'))$$, :'al_id'), 'No hay ninguna empresa');
select public.ofrecer_alquiler(jsonb_build_object('equipo_id', :'al_id', 'empresa_codigo', 'gruas-c', 'tarifa_hora', 50000, 'con_operador', true)) as alq \gset
select pg_temp.esperar_error(format($$select public.ofrecer_alquiler(jsonb_build_object('equipo_id', %L, 'empresa_codigo', 'gruas-c'))$$, :'al_id'), 'ya tiene un alquiler');
reset role;
-- antes de aceptar, el operario de B no ve la máquina
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.afirmar(not exists (select 1 from public.equipos where codigo = 'AL-01'), 'B no ve la máquina antes de aceptar');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.afirmar((select nombre_duena from public.alquileres where id = :'alq') = 'Constructora A', 'C ve la oferta');
select public.responder_alquiler(:'alq', true);
reset role;
-- el operario de B hace el checklist con una falla crítica: la máquina de A queda bloqueada; la jornada es de B
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select (select empresa_id::text from public.miembros where user_id = auth.uid()) || '/' || auth.uid()::text || '/' as prefb \gset
select pg_temp.afirmar(exists (select 1 from public.equipos where codigo = 'AL-01') and (select (r->'activos') ? :'al_id' from (select public.ids_alquiler((select v from ctx where k = 'C')) r) x), 'B ve la máquina alquilada');
select public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'al_id', 'obra_id', :'obB_id', 'med_ini', 500, 'lat', -24.1, 'lng', -65.3,
  'selfie_path', :'prefb' || 's.jpg', 'firma_path', :'prefb' || 'f.png', 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora', '{"cabina.1": {"v": "falla", "nota": "Cinturón roto"}}'))) as jb \gset
select pg_temp.afirmar((:'jb'::jsonb)->>'resultado' = 'no_apto' and (select empresa_id from public.jornadas where id = ((:'jb'::jsonb)->>'jornada_id')::uuid) = (select v from ctx where k = 'C'), 'checklist de B en la máquina de A');
select pg_temp.afirmar(not exists (select 1 from public.jornadas where equipo_id <> :'al_id' and empresa_id = (select v from ctx where k = 'A')), 'B no ve las jornadas de A');
reset role;
select pg_temp.afirmar((select estado from public.equipos where id = :'al_id') = 'bloqueado', 'la máquina de A quedó bloqueada');
select pg_temp.afirmar((select count(*) from public.notificaciones where equipo_id = :'al_id' and tipo = 'equipo_bloqueado') = 2, 'el aviso de bloqueo le llega a las dos empresas');
-- la dueña ve todo lo de su máquina: jornada, falla, quién la operó y la foto
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.afirmar((select count(*) from public.jornadas where equipo_id = :'al_id') = 1 and (select count(*) from public.fallas where equipo_id = :'al_id' and critica) = 1
  and exists (select 1 from public.miembros where nombre = 'Operario B') and public.foto_por_alquiler(:'prefb' || 's.jpg')
  and not exists (select 1 from public.miembros where nombre = 'Dueno C'), 'la dueña ve lo de su máquina y nada más de B');
reset role;
-- B no puede liberarla hasta que la dueña lo permita
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.esperar_error(format($$select public.liberar_equipo(%L, 'Se cambió el cinturón')$$, :'al_id'), 'no te permitió');
select pg_temp.esperar_error(format($$select public.permiso_liberar_alquiler(%L, true)$$, :'alq'), 'Solo la empresa dueña');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.permiso_liberar_alquiler(:'alq', true);
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select public.liberar_equipo(:'al_id', 'Se cambió el cinturón');
reset role;
select pg_temp.afirmar((select estado from public.equipos where id = :'al_id') = 'operativo', 'B la liberó con permiso');
-- con operador: el operario de A la usa y B lo ve; después la usa B y su costo va con la tarifa del alquiler
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a8';
select (select empresa_id::text from public.miembros where user_id = auth.uid()) || '/' || auth.uid()::text || '/' as prefa \gset
select public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'al_id', 'med_ini', 500, 'lat', -24.1, 'lng', -65.3,
  'selfie_path', :'prefa' || 's.jpg', 'firma_path', :'prefa' || 'f.png', 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora')))->>'jornada_id' as ja \gset
select public.cerrar_jornada(:'ja', 503, null, null, false, true);
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select public.enviar_checklist(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'al_id', 'obra_id', :'obB_id', 'med_ini', 503, 'lat', -24.1, 'lng', -65.3,
  'selfie_path', :'prefb' || 's2.jpg', 'firma_path', :'prefb' || 'f2.png', 'medidor_foto_path', pg_temp.foto_medidor(), 'declaracion', true, 'dur_checklist_s', 300,
  'respuestas', pg_temp.respuestas('excavadora')))->>'jornada_id' as jb2 \gset
select public.cerrar_jornada(:'jb2', 508, null, null, false, true);
select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', :'al_id', 'litros', 120, 'medidor', 508, 'origen', 'estacion'));
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.afirmar(exists (select 1 from public.jornadas where id = :'ja') and exists (select 1 from public.miembros where nombre = 'Operario A4'), 'B ve lo que hizo el operario de A con la máquina');
select pg_temp.afirmar((select x->>'costo_equipo' from jsonb_array_elements(public.costos_por_obra((select v from ctx where k = 'C'), current_date - 1, current_date + 1)->'filas') x where x->>'codigo' = 'AL-01')::numeric = 250000,
  'costo de B con la tarifa del alquiler (5 h × 50.000)');
select pg_temp.afirmar((r->>'uso')::numeric = 8 and (r->>'jornadas')::int = 2 and (r->>'criticas')::int = 1 and (r->>'litros')::numeric = 120 and (r->>'a_cobrar')::numeric = 400000, 'resumen para cobrar ' || r::text)
  from (select public.resumen_alquiler(:'alq') r) x;
select public.terminar_alquiler(:'alq');
reset role;
-- terminado: B ya no ve ni usa la máquina (pero conserva sus jornadas)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.afirmar(not exists (select 1 from public.equipos where id = :'al_id') and exists (select 1 from public.jornadas where id = :'jb2'), 'al terminar, B deja de ver la máquina');
select pg_temp.esperar_error(format($$select public.registrar_carga(jsonb_build_object('client_id', gen_random_uuid(), 'equipo_id', %L, 'litros', 10))$$, :'al_id'), 'ya no lo tenés alquilado');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.afirmar((select estado = 'terminado' and med_fin = 508 from public.alquileres where id = :'alq'), 'alquiler terminado con el medidor final');
reset role;

-- ===== Credenciales de asistencia (tarjeta NFC + QR)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
select public.emitir_credencial(:'opA3_id') as cr1 \gset
select pg_temp.afirmar((r->>'codigo') ~ '^[0-9a-f]{32}$' and not (r->>'reemplazo')::boolean, 'credencial emitida ' || r::text) from (select :'cr1'::jsonb r) x;
select public.registrar_grabado(((:'cr1'::jsonb)->>'id')::uuid, '04:A2:3B:1C:55:80:01');
select pg_temp.afirmar((select nfc_uid = '04a23b1c558001' and grabada_en is not null from public.credenciales where id = ((:'cr1'::jsonb)->>'id')::uuid), 'chip anotado');
-- reemplazar: la anterior queda dada de baja
select public.emitir_credencial(:'opA3_id') as cr2 \gset
select pg_temp.afirmar((select estado = 'baja' and baja_motivo like 'Reemplazada%' from public.credenciales where id = ((:'cr1'::jsonb)->>'id')::uuid)
  and (select count(*) from public.credenciales where miembro_id = :'opA3_id' and estado = 'activa') = 1, 'reemplazo');
-- la lista del reloj no lleva el código
select pg_temp.afirmar(jsonb_array_length(r) = 1 and r->0->>'h' = encode(sha256(convert_to((:'cr2'::jsonb)->>'codigo', 'UTF8')), 'hex') and position((:'cr2'::jsonb)->>'codigo' in r::text) = 0, 'lista del reloj ' || r::text)
  from (select public.credenciales_reloj((select v from ctx where k = 'A')) r) x;
-- foto general sacada en el reloj la primera vez: el reloj la ve, no la puede cambiar y no ve las de quien no tiene credencial activa
reset role;
update public.miembros set foto_ref = null where id = :'opA3_id';
select (select v from ctx where k = 'A')::text || '/00000000-0000-0000-0000-0000000000a7/ref-1.jpg' as ref1 \gset
select pg_temp.esperar_error(format($$select public.foto_referencia_inicial(%L, %L, 'otra/carpeta/x.jpg', '00000000-0000-0000-0000-0000000000a7')$$, (select v from ctx where k = 'A'), :'opA3_id'), 'Foto inválida');
select pg_temp.afirmar(public.foto_referencia_inicial((select v from ctx where k = 'A'), :'opA3_id', :'ref1', '00000000-0000-0000-0000-0000000000a7'), 'primera foto general');
select pg_temp.afirmar(not public.foto_referencia_inicial((select v from ctx where k = 'A'), :'opA3_id', replace(:'ref1', 'ref-1', 'ref-2'), '00000000-0000-0000-0000-0000000000a7')
  and (select foto_ref = :'ref1' from public.miembros where id = :'opA3_id'), 'el reloj no pisa la foto general');
select pg_temp.afirmar((select count(*) from public.auditoria where accion = 'foto_general_reloj') = 1, 'auditoría de la foto general');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a7';
select pg_temp.afirmar(public.credenciales_reloj((select v from ctx where k = 'A'))->0->>'f' = :'ref1' and public.foto_ref_visible(:'ref1'), 'el reloj ve la foto general');
select pg_temp.esperar_error(format($$select public.foto_referencia_inicial(%L, %L, 'x', '00000000-0000-0000-0000-0000000000a7')$$, (select v from ctx where k = 'A'), :'opA3_id'), 'permission denied');
select pg_temp.esperar_error(format($$select public.foto_referencia(%L, null)$$, :'opA3_id'), 'No tenés permiso');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.afirmar(not public.foto_ref_visible(:'ref1'), 'un operario no ve fotos generales');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.afirmar(not public.foto_ref_visible(:'ref1'), 'otra empresa no ve la foto general');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
select pg_temp.esperar_error(format($$select public.baja_credencial(%L, '')$$, (:'cr2'::jsonb)->>'id'), 'motivo');
select public.baja_credencial(((:'cr2'::jsonb)->>'id')::uuid, 'Perdida');
select pg_temp.afirmar(jsonb_array_length(public.credenciales_reloj((select v from ctx where k = 'A'))) = 0, 'dada de baja ya no está en el reloj');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a7';
select pg_temp.afirmar(not public.foto_ref_visible(:'ref1'), 'sin credencial activa, el reloj deja de ver la foto general');
reset role;
select pg_temp.afirmar((select count(*) from public.auditoria where accion in ('emitir_credencial', 'reemplazar_credencial', 'baja_credencial')) = 3, 'auditoría de credenciales');
-- un operario no emite credenciales ni ve códigos
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.esperar_error(format($$select public.emitir_credencial(%L)$$, :'opA3_id'), 'No tenés permiso');
select pg_temp.afirmar(not exists (select 1 from public.credenciales) and jsonb_array_length(public.credenciales_reloj((select v from ctx where k = 'A'))) = 0, 'el operario no ve credenciales');
reset role;

\echo TODAS LAS PRUEBAS PASARON
