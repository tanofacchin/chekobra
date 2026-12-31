// Empresa de demostración con datos ficticios (nunca datos de clientes): servicios eléctricos en Salta,
// 2 camiones con hidrogrúa / hidroelevador, 4 camionetas, 2 bases, 7 operarios y ~4 semanas de historial.
//
//   NODE_USE_ENV_PROXY=1 SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_KEY=... SUPABASE_ANON_KEY=... \
//   SUPABASE_REF=<ref> [DEMO_CLAVE=...] node scripts/demo.mjs [--borrar]
//
// Las consultas SQL van por la API de administración de Supabase (necesita SUPABASE_ACCESS_TOKEN o el proxy que la agrega).
// Sin --borrar: si la demo ya existe, la borra y la vuelve a crear (las fechas quedan al día).
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';

const SB = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), KEY = process.env.SUPABASE_SERVICE_KEY, ANON = process.env.SUPABASE_ANON_KEY, REF = process.env.SUPABASE_REF;
if (!SB || !KEY || !ANON || !REF) { console.error('Faltan SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY y SUPABASE_REF'); process.exit(2); }
const SLUG = 'demo-electrica', NOMBRE = 'Demo · Servicios Eléctricos Salta', CORREO = 'demo@operapto.invalid', PIN = '123456';
const CLAVE = process.env.DEMO_CLAVE || 'Demo-' + randomBytes(6).toString('base64url');

async function api(path, opts = {}) {
  const r = await fetch(SB + path, { ...opts, headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const t = await r.text(); if (!r.ok) throw new Error(`${path}: ${r.status} ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}
async function sql(q) {
  const h = { 'Content-Type': 'application/json' }; if (process.env.SUPABASE_ACCESS_TOKEN) h.Authorization = `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`;
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: 'POST', headers: h, body: JSON.stringify({ query: q }) });
  const t = await r.text(); if (!r.ok) throw new Error('SQL: ' + t.slice(0, 600));
  return JSON.parse(t);
}
const L = v => v == null ? 'null' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
const J = v => L(JSON.stringify(v)) + '::jsonb';

// ---------- borrar la demo anterior
let extras = [];
async function borrar() {
  const [e] = await sql(`select id from empresas where slug = '${SLUG}'`);
  // Solo se borran los usuarios de la demo (correos .invalid: el dueño de la demo y los operarios). Las cuentas reales que se sumaron
  // como dueñas o administración (para ver la demo desde su usuario) se conservan y se vuelven a sumar a la demo nueva.
  const us = e ? await sql(`select m.user_id, m.nombre, m.rol::text rol, u.email from miembros m join auth.users u on u.id = m.user_id where m.empresa_id = '${e.id}'`) : [];
  extras = us.filter(u => !/\.invalid$/i.test(u.email || '') && ['dueno', 'admin'].includes(u.rol)).map(u => ({ user_id: u.user_id, nombre: u.nombre, rol: u.rol }));
  const [d] = await sql(`select id from auth.users where email = '${CORREO}'`);
  if (e) await sql(`delete from empresas where id = '${e.id}'`);
  for (const id of new Set([...us.filter(u => /\.invalid$/i.test(u.email || '')).map(u => u.user_id), d && d.id].filter(Boolean))) await api(`/auth/v1/admin/users/${id}`, { method: 'DELETE' }).catch(() => {});
  if (e) {   // fotos de la demo
    const ls = await api('/storage/v1/object/list/evidencias', { method: 'POST', body: JSON.stringify({ prefix: `${e.id}/demo`, limit: 100 }) }).catch(() => []);
    if (ls.length) await api('/storage/v1/object/evidencias', { method: 'DELETE', body: JSON.stringify({ prefixes: ls.map(f => `${e.id}/demo/${f.name}`) }) });
  }
  console.log(e ? 'demo anterior borrada' : 'no había demo');
}
await borrar();
if (process.argv.includes('--borrar')) process.exit(0);

// ---------- dueña, empresa y personal
const duena = await api('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email: CORREO, password: CLAVE, email_confirm: true, user_metadata: { nombre: 'Dueño Demo' } }) });
const [emp] = await sql(`insert into empresas (nombre, slug, rubro, precio_gasoil) values (${L(NOMBRE)}, '${SLUG}', 'otro', 1180) returning id`);
const E = emp.id;
await sql(`insert into miembros (empresa_id, user_id, nombre, rol) values ('${E}', '${duena.id}', 'Dueño Demo', 'dueno')`);
// Cuentas reales que ya veían la demo, y las que se pidan con DEMO_SUMAR=<id de usuario>,<id>… (dueños: la ven desde su usuario)
for (const id of (process.env.DEMO_SUMAR || '').split(',').map(x => x.trim()).filter(x => /^[0-9a-f-]{36}$/.test(x))) if (!extras.some(x => x.user_id === id)) extras.push({ user_id: id, nombre: null, rol: 'dueno' });
for (const x of extras) await sql(`insert into miembros (empresa_id, user_id, nombre, rol) select '${E}', id, coalesce(${L(x.nombre)}, raw_user_meta_data->>'nombre', split_part(email, '@', 1)), '${x.rol}' from auth.users where id = '${x.user_id}' on conflict do nothing`);
const tok = await (await fetch(`${SB}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: CORREO, password: CLAVE }) })).json();
if (!tok.access_token) throw new Error('No se pudo entrar con la dueña: ' + JSON.stringify(tok).slice(0, 200));
const PERSONAS = [['Martín Quispe', '201'], ['Diego Flores', '202'], ['Ramiro Cruz', '203'], ['Sergio Mamaní', '204'], ['Lucas Vargas', '205'], ['Facundo Tolaba', '206'], ['Hernán Guzmán', '207']];
for (const [nombre, legajo] of PERSONAS) {
  const r = await fetch(`${SB}/functions/v1/operarios`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ accion: 'alta', empresa_id: E, nombre, legajo, pin: PIN, rol: 'operario' }) });
  if (!r.ok) throw new Error(`alta de ${nombre}: ${await r.text()}`);
}
const miembros = await sql(`select id, user_id, nombre, legajo, rol from miembros where empresa_id = '${E}'`);
const M = Object.fromEntries(miembros.filter(m => m.legajo).map(m => [m.legajo, m])), DUENO = miembros.find(m => m.rol === 'dueno');

// ---------- fotos de ejemplo (una sola vez, en la carpeta de la demo)
const dir = mkdtempSync(join(tmpdir(), 'demo-'));
const img = (args, out) => { execFileSync('convert', [...args, join(dir, out)]); return readFileSync(join(dir, out)); };
const fotos = {
  selfie: img(['-size', '480x640', 'gradient:#5b7a8c-#2c3e4a', '-gravity', 'center', '-fill', 'white', '-pointsize', '30', '-annotate', '0', 'Foto de ejemplo\n(demo)'], 'selfie.jpg'),
  equipo: img(['-size', '800x600', 'gradient:#8a9a6a-#4a5a3a', '-gravity', 'center', '-fill', 'white', '-pointsize', '34', '-annotate', '0', 'Foto del equipo\n(ejemplo)'], 'equipo.jpg'),
  firma: img(['-size', '600x200', 'xc:white', '-stroke', '#1a1e22', '-strokewidth', '4', '-fill', 'none', '-draw', 'bezier 40,140 120,30 200,170 280,60', '-draw', 'bezier 280,60 360,150 440,40 560,120'], 'firma.png'),
};
const P = { selfie: `${E}/demo/selfie.jpg`, equipo: `${E}/demo/equipo.jpg`, firma: `${E}/demo/firma.png` };
for (const [k, buf] of Object.entries(fotos)) {
  const r = await fetch(`${SB}/storage/v1/object/evidencias/${P[k]}`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': k === 'firma' ? 'image/png' : 'image/jpeg', 'x-upsert': 'true' }, body: buf });
  if (!r.ok) throw new Error('foto: ' + await r.text());
}

// ---------- bases, equipos, plantillas
const BASES = { cap: { nombre: 'Base Salta Capital', lat: -24.7859, lng: -65.4117 }, gue: { nombre: 'Base Güemes', lat: -24.6667, lng: -65.0478 } };
const [ob1] = await sql(`insert into obras (empresa_id, nombre, lat, lng, radio_m, presupuesto_mensual) values ('${E}', '${BASES.cap.nombre}', ${BASES.cap.lat}, ${BASES.cap.lng}, 300, 18000000) returning id`);
const [ob2] = await sql(`insert into obras (empresa_id, nombre, lat, lng, radio_m, presupuesto_mensual) values ('${E}', '${BASES.gue.nombre}', ${BASES.gue.lat}, ${BASES.gue.lng}, 300, 9000000) returning id`);
BASES.cap.id = ob1.id; BASES.gue.id = ob2.id;
const pls = await sql(`select distinct on (clave) id, clave, secciones from plantillas where empresa_id is null and clave in ('grua', 'camioneta') and activa order by clave, version desc`);
const PL = Object.fromEntries(pls.map(p => [p.clave, p]));
if (!PL.grua) throw new Error('Falta la plantilla estándar de grúa (migración 31)');
// [código, nombre, marca, modelo, patente, plantilla, km inicial, tanque, consumo L/100 km, tarifa por día, base, operarios por día de semana (1-5)]
const EQS = [
  ['GR-01', 'Camión con hidrogrúa', 'Iveco', 'Tector 170E28 + Hiab 166', 'AD 512 KR', 'grua', 141200, 300, 32, 420000, 'cap', { 1: '201', 2: '201', 3: '201', 4: '201', 5: '201' }],
  ['HE-01', 'Camión con hidroelevador 14 m', 'Ford', 'Cargo 1723 + elevador 14 m', 'AE 087 TS', 'grua', 96100, 200, 28, 340000, 'cap', { 1: '203', 2: '204', 3: '203', 4: '204', 5: '203' }],
  ['CA-01', 'Camioneta 4x4', 'Toyota', 'Hilux DX 2.4', 'AF 330 PL', 'camioneta', 58200, 80, 12, 95000, 'cap', { 1: '205', 2: '205', 3: '205', 4: '205', 5: '205' }],
  ['CA-02', 'Camioneta 4x4', 'Toyota', 'Hilux SR 2.8', 'AE 771 MN', 'camioneta', 104300, 80, 12.5, 95000, 'gue', { 1: '206', 2: '206', 3: '206', 4: '206', 5: '206' }],
  ['CA-03', 'Camioneta 4x4', 'Ford', 'Ranger XL 2.2', 'AD 905 JG', 'camioneta', 121800, 80, 11.5, 90000, 'gue', { 1: '207', 2: '207', 3: '207', 4: '207', 5: '207' }],
  ['CA-04', 'Camioneta', 'Volkswagen', 'Amarok Trendline', 'AF 118 BC', 'camioneta', 73500, 80, 11, 90000, 'cap', { 1: '202', 2: '202', 3: '202', 4: '202', 5: '202' }],
];
const eqId = {};
for (const [cod, nom, marca, modelo, pat, pl, km, cap, cons, tdia, base] of EQS) {
  const [r] = await sql(`insert into equipos (empresa_id, codigo, nombre, plantilla_clave, marca, modelo, patente, medidor, ultimo_medidor, capacidad_tanque, consumo_referencia, tarifa_dia, cupo_dia_l)
    values ('${E}', '${cod}', ${L(nom)}, '${pl}', ${L(marca)}, ${L(modelo)}, '${pat}', 'km', ${km}, ${cap}, ${cons}, ${tdia}, ${pl === 'grua' ? 200 : 'null'}) returning id`);
  eqId[cod] = r.id;
}

// ---------- historial
let semilla = 7; const azar = () => { semilla = (semilla * 16807) % 2147483647; return (semilla - 1) / 2147483646; };
const entre = (a, b) => a + (b - a) * azar(), entero = (a, b) => Math.round(entre(a, b));
const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' }));
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ts = (dia, hh, mm) => `${dia}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00-03:00`;
const dias = []; for (let k = 28; k >= 1; k--) { const d = new Date(hoy); d.setDate(d.getDate() - k); const w = d.getDay(); if (w >= 1 && w <= 5) dias.push({ ymd: ymd(d), w, k }); }
const items = pl => PL[pl].secciones.flatMap(s => s.items.map(i => ({ ...i, sec: s.titulo })));
const NA = { 'GR-01': ['canasto.1', 'canasto.2', 'canasto.3', 'encendido.10'], 'HE-01': ['grua.5'] };
// Observaciones (fallas no críticas) que aparecen de vez en cuando, por plantilla.
const OBS = { grua: [['senal.1', 'Faltan 2 conos, quedaron en la obra de ayer'], ['cabina.3', 'Se usó el kit antiderrame, falta reponer'], ['grua.9', 'Una eslinga con la etiqueta ilegible'], ['dielectricos.5', 'Falta un barbijo de casco']],
  camioneta: [['exterior.7', 'Falta una baliza triangular'], ['doc.6', 'Botiquín incompleto: faltan gasas'], ['cabina.6', 'Kit antiderrame usado, reponer'], ['exterior.4', 'Espejo derecho flojo']] };
const NOVEDADES = ['Sin novedades', 'Trabajo en línea de media tensión, barrio Tres Cerritos', 'Cambio de transformador en Av. Paraguay', 'Corte programado, zona sur', 'Reclamo por poste inclinado', 'Poda en línea de baja tensión', 'Conexión nueva en loteo'];
const S = [];   // sentencias
const km = Object.fromEntries(EQS.map(e => [e[0], e[6]])), desdeCarga = Object.fromEntries(EQS.map(e => [e[0], 0]));
const iB = Math.max(0, dias.length - 9), BLOQUEO = { eq: 'HE-01', k: dias[iB].k, kLib: dias[iB + 1].k, libYmd: dias[iB + 1].ymd };   // falla crítica unas dos semanas atrás; se libera el día hábil siguiente
const fallasAbiertas = [];
for (const d of dias) {
  for (const [cod, , , , , pl, , cap, cons, , base] of EQS) {
    const leg = EQS.find(e => e[0] === cod)[11][d.w], op = M[leg], B = BASES[base];
    const bloqueo = cod === BLOQUEO.eq && d.k === BLOQUEO.k, liberado = cod === BLOQUEO.eq && d.k === BLOQUEO.kLib;
    if (cod === 'CA-03' && d.k % 9 === 4) continue;   // algún día sin usar
    const h0 = liberado ? 13 : 7, m0 = entero(20, 55), ini = ts(d.ymd, h0, m0);
    const med = Math.round(km[cod]), uso = pl === 'grua' ? entero(18, 70) : entero(55, 170);
    const it = items(pl), resp = {}, fallas = [];
    let obs = !bloqueo && azar() < 0.12 ? OBS[pl][entero(0, OBS[pl].length - 1)] : null;
    // dos observaciones recientes que quedan abiertas, para que la pestaña Fallas tenga algo que mostrar
    let abierta = false;
    if (d === dias[dias.length - 1] && cod === 'CA-02') { obs = OBS.camioneta[1]; abierta = true; }
    if (d === dias[dias.length - 2] && cod === 'GR-01') { obs = OBS.grua[0]; abierta = true; }
    for (const i of it) {
      resp[i.id] = (NA[cod] || []).includes(i.id) ? { v: 'na' } : { v: 'ok' };
      if (i.foto && resp[i.id].v === 'ok') resp[i.id].foto = P.equipo;
    }
    if (obs) { resp[obs[0]] = { v: 'falla', nota: obs[1] }; const i = it.find(x => x.id === obs[0]); fallas.push({ i, nota: obs[1], critica: false }); }
    if (bloqueo) { const i = it.find(x => x.id === 'grua.3'); const nota = 'Pierde aceite la manguera del cilindro de elevación del brazo'; resp['grua.3'] = { v: 'falla', nota, foto: P.equipo }; fallas.push({ i, nota, critica: true }); }
    const jid = randomUUID(), fin = bloqueo ? null : ts(d.ymd, h0 + (liberado ? 4 : 9), entero(0, 50));
    const resultado = bloqueo ? 'no_apto' : fallas.length ? 'observaciones' : 'apto';
    const lat = B.lat + entre(-0.0015, 0.0015), lng = B.lng + entre(-0.0015, 0.0015);
    S.push(`insert into jornadas (id, empresa_id, client_id, equipo_id, operario_id, obra_id, plantilla_id, estado, resultado, inicio, recibido_en, fin, med_ini, med_fin, uso,
      lat, lng, precision_m, selfie_path, firma_path, respuestas, total_items, n_fallas, n_criticas, n_alertas, dur_checklist_s, rapido, novedades)
      values ('${jid}', '${E}', '${randomUUID()}', '${eqId[cod]}', '${op.id}', '${B.id}', '${PL[pl].id}', '${bloqueo ? 'rechazada' : 'cerrada'}', '${resultado}', '${ini}', '${ini}', ${L(fin)},
      ${med}, ${bloqueo ? 'null' : med + uso}, ${bloqueo ? 'null' : uso}, ${lat.toFixed(6)}, ${lng.toFixed(6)}, ${entero(5, 15)}, '${P.selfie}', '${P.firma}', ${J(resp)}, ${it.length},
      ${fallas.length}, ${fallas.filter(f => f.critica).length}, 0, ${entero(260, 540)}, false, ${bloqueo ? 'null' : L(NOVEDADES[entero(0, NOVEDADES.length - 1)])})`);
    for (const f of fallas) {
      const fid = randomUUID(), repara = f.critica || (!abierta && azar() < (d.k > 6 ? 0.97 : 0.6));
      const repEn = f.critica ? ts(BLOQUEO.libYmd, 11, 30) : repara ? ts(d.ymd, 17, 30) : null;
      S.push(`insert into fallas (id, empresa_id, jornada_id, equipo_id, origen, item_id, seccion, texto, critica, grave, nota, foto_path, estado, reparada_por, reparada_en, reparacion, creada_en)
        values ('${fid}', '${E}', '${jid}', '${eqId[cod]}', 'checklist', '${f.i.id}', ${L(f.i.sec)}, ${L(f.i.texto)}, ${f.critica}, false, ${L(f.nota)}, ${f.critica ? `'${P.equipo}'` : 'null'},
        '${repEn ? 'reparada' : 'abierta'}', ${repEn ? `'${DUENO.id}'` : 'null'}, ${L(repEn)}, ${repEn ? L(f.critica ? 'Se cambió la manguera y se probó el brazo con carga: sin pérdidas.' : 'Repuesto.') : 'null'}, '${ini}')`);
      if (!repEn) fallasAbiertas.push(f);
    }
    if (bloqueo) {
      S.push(`insert into eventos_equipo (empresa_id, equipo_id, tipo, detalle, miembro_id, jornada_id, creado_en) values ('${E}', '${eqId[cod]}', 'bloqueo', 'Falla crítica: Mangueras, conexiones y cilindros de la grúa sin pérdidas ni daños', '${op.id}', '${jid}', '${ini}')`);
      const dl = BLOQUEO.libYmd;
      S.push(`insert into mantenimientos (empresa_id, equipo_id, tipo, descripcion, medidor, realizado_en, costo, responsable, registrado_por) values ('${E}', '${eqId[cod]}', 'reparacion', 'Cambio de manguera hidráulica del cilindro de elevación del brazo', ${med}, '${dl}', 185000, 'Hidráulica Norte (taller externo)', '${DUENO.id}')`);
      S.push(`insert into eventos_equipo (empresa_id, equipo_id, tipo, detalle, miembro_id, creado_en) values ('${E}', '${eqId[cod]}', 'liberacion', 'Se cambió la manguera y se probó el brazo con carga: sin pérdidas.', '${DUENO.id}', '${ts(dl, 12, 10)}')`);
    } else {
      km[cod] = med + uso; desdeCarga[cod] += uso;
      // carga de combustible cuando gastó ~60 % del tanque
      const gastado = desdeCarga[cod] * cons / 100;
      const anomalia = cod === 'CA-02' && d.k === dias[dias.length - 5].k;
      if (gastado >= cap * 0.6 || anomalia) {
        const litros = anomalia ? 68 : Math.round(gastado * entre(0.96, 1.06) * 10) / 10, precio = Math.round(entre(1150, 1195));
        const alertas = anomalia ? [{ k: 'consumo_alto', t: `Cargó 68 L y, por lo que trabajó (${desdeCarga[cod]} km), se esperaban unos ${Math.round(desdeCarga[cod] * cons / 100)} L` }] : [];
        S.push(`insert into cargas_combustible (empresa_id, client_id, equipo_id, miembro_id, obra_id, cargado_en, litros, medidor, tanque_lleno, origen, proveedor, precio_litro, foto_path, control, alertas)
          values ('${E}', '${randomUUID()}', '${eqId[cod]}', '${op.id}', '${B.id}', '${fin}', ${litros}, ${km[cod]}, true, 'estacion', ${L(base === 'cap' ? 'YPF Av. Tavella, Salta' : 'YPF Ruta 34, Güemes')}, ${precio}, '${P.equipo}', '${anomalia ? 'observada' : 'ok'}', ${J(alertas)})`);
        desdeCarga[cod] = 0;
      }
    }
  }
}
// Hoy: una jornada en curso (CA-04) desde las 7:40, para que se vea "en uso" (solo en horario de trabajo, días hábiles).
if (hoy.getDay() >= 1 && hoy.getDay() <= 5 && hoy.getHours() >= 8 && hoy.getHours() < 19) { const it = items('camioneta'), resp = Object.fromEntries(it.map(i => [i.id, i.foto ? { v: 'ok', foto: P.equipo } : { v: 'ok' }]));
  S.push(`insert into jornadas (empresa_id, client_id, equipo_id, operario_id, obra_id, plantilla_id, estado, resultado, inicio, recibido_en, med_ini, lat, lng, precision_m, selfie_path, firma_path, respuestas, total_items, n_fallas, n_criticas, n_alertas, dur_checklist_s, rapido)
    values ('${E}', '${randomUUID()}', '${eqId['CA-04']}', '${M['202'].id}', '${BASES.cap.id}', '${PL.camioneta.id}', 'abierta', 'apto', '${ts(ymd(hoy), 7, 40)}', '${ts(ymd(hoy), 7, 44)}', ${Math.round(km['CA-04'])},
    ${BASES.cap.lat}, ${BASES.cap.lng}, 8, '${P.selfie}', '${P.firma}', ${J(resp)}, ${it.length}, 0, 0, 0, 312, false)`); }
// Services: GR-01 próximo (faltan ~600 km), el resto al día; un service hecho a CA-01.
for (const [cod] of EQS) {
  const ult = cod === 'GR-01' ? Math.round(km[cod]) - 9400 : Math.round(km[cod]) - entero(1500, 6000);
  S.push(`insert into planes_mantenimiento (empresa_id, equipo_id, nombre, cada, anticipo, ultimo_medidor, ultimo_en) values ('${E}', '${eqId[cod]}', 'Service 10.000 km', 10000, 1000, ${ult}, current_date - ${entero(20, 80)})`);
}
S.push(`insert into mantenimientos (empresa_id, equipo_id, plan_id, tipo, descripcion, medidor, realizado_en, costo, responsable, registrado_por)
  select '${E}', '${eqId['CA-01']}', id, 'service', 'Service 10.000 km: aceite, filtros de aceite, aire y combustible', ultimo_medidor, current_date - 15, 210000, 'Toyota Salta (concesionario)', '${DUENO.id}' from planes_mantenimiento where equipo_id = '${eqId['CA-01']}'`);
// Vencimientos: la certificación de la hidrogrúa vence en 9 días; VTV de CA-03 en 18; habilitación de un operador en 25.
const docs = [['GR-01', 'habilitacion_equipo', 'Certificación de la hidrogrúa (inspección anual)', 9, true], ['HE-01', 'habilitacion_equipo', 'Certificación del hidroelevador (inspección anual)', 152, true],
  ...EQS.map(e => [e[0], 'vtv', 'VTV / RTO', e[0] === 'CA-03' ? 18 : entero(60, 300), false]), ...EQS.map(e => [e[0], 'seguro', 'Seguro del vehículo', entero(40, 200), true])];
for (const [cod, tipo, desc, dd, bloq] of docs) S.push(`insert into documentos (empresa_id, equipo_id, tipo, descripcion, vence, aviso_dias, bloquea) values ('${E}', '${eqId[cod]}', '${tipo}', ${L(desc)}, current_date + ${dd}, 30, ${bloq})`);
S.push(`insert into documentos (empresa_id, miembro_id, tipo, descripcion, vence, aviso_dias, bloquea) values ('${E}', '${M['203'].id}', 'habilitacion_operador', 'Habilitación para operar hidroelevador', current_date + 25, 30, false)`);
for (const [leg, dd] of [['201', 210], ['203', 95], ['205', 400], ['206', 330]]) S.push(`insert into documentos (empresa_id, miembro_id, tipo, descripcion, vence, aviso_dias, bloquea) values ('${E}', '${M[leg].id}', 'licencia', 'Licencia de conducir profesional', current_date + ${dd}, 30, true)`);
// Asignaciones: cada operario con su equipo (y su base).
const asig = { '201': ['GR-01'], '202': ['CA-04', 'GR-01'], '203': ['HE-01'], '204': ['HE-01'], '205': ['CA-01'], '206': ['CA-02'], '207': ['CA-03'] };
for (const [leg, cods] of Object.entries(asig)) for (const c of cods) S.push(`insert into asignaciones (empresa_id, miembro_id, equipo_id) values ('${E}', '${M[leg].id}', '${eqId[c]}')`);

const pre = `select set_config('checkobra.rpc', 'on', true);
insert into consentimientos (empresa_id, miembro_id, version, agente) select '${E}', id, version_privacidad(), 'demo' from miembros where empresa_id = '${E}' and user_id in (select id from auth.users where email like '%.invalid');`;
const post = `update equipos set ultimo_medidor = x.km from (values ${Object.entries(km).map(([c, v]) => `('${eqId[c]}'::uuid, ${Math.round(v)})`).join(', ')}) x(id, km) where equipos.id = x.id;
delete from notificaciones where empresa_id = '${E}';
delete from auditoria where empresa_id = '${E}' and user_id is null;   -- la carga del historial no es actividad de nadie
select set_config('checkobra.rpc', 'off', true);`;
// En tandas (la API acepta consultas grandes, pero así un error es más fácil de ubicar). Las asignaciones van al final:
// si fueran antes, los triggers de jornadas exigirían el equipo asignado (que ya coincide, pero así es más simple).
const tandas = []; for (let i = 0; i < S.length; i += 60) tandas.push(S.slice(i, i + 60));
await sql(pre);
for (const t of tandas) await sql(`select set_config('checkobra.rpc', 'on', true);\n` + t.join(';\n') + ';');
await sql(post);
const [res] = await sql(`select (select count(*) from jornadas where empresa_id = '${E}') j, (select count(*) from fallas where empresa_id = '${E}') f, (select count(*) from cargas_combustible where empresa_id = '${E}') c`);
console.log(`Demo lista: ${res.j} jornadas, ${res.f} fallas, ${res.c} cargas de combustible, ${fallasAbiertas.length} fallas abiertas.`);
console.log(`DUEÑO   → Supervisión · correo ${CORREO} · contraseña ${CLAVE}`);
console.log(`OPERARIO → código de empresa ${SLUG} · legajo 201 (Martín Quispe, hidrogrúa GR-01) · PIN ${PIN}  (todos los operarios 201 a 207 usan el mismo PIN)`);
