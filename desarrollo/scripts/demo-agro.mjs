// Empresa de demostración hortícola con datos ficticios (nunca datos de clientes): Orán, Salta. Tomate y choclo dulce,
// fincas, invernaderos y galpón de empaque; tractores, pulverizadora, autoelevador, camiones y camionetas; operarios,
// encargado y una cuadrilla de temporada que marca en el reloj del galpón o con el QR de la finca. ~4 semanas de historial.
//
//   NODE_USE_ENV_PROXY=1 SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_KEY=... SUPABASE_ANON_KEY=... \
//   SUPABASE_REF=<ref> [DEMO_CLAVE=...] node scripts/demo-agro.mjs [--borrar]
//
// Sin --borrar: si la demo ya existe, la borra y la vuelve a crear con las fechas al día.
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';

const SB = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), KEY = process.env.SUPABASE_SERVICE_KEY, ANON = process.env.SUPABASE_ANON_KEY, REF = process.env.SUPABASE_REF;
if (!SB || !KEY || !ANON || !REF) { console.error('Faltan SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY y SUPABASE_REF'); process.exit(2); }
const SLUG = 'demo-agro', NOMBRE = 'Demo · Agro Orán', CORREO = 'demo-agro@operapto.invalid', PIN = '123456';
const CLAVE = process.env.DEMO_CLAVE || 'Agro-' + randomBytes(6).toString('base64url');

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
  if (e) {
    const ls = await api('/storage/v1/object/list/evidencias', { method: 'POST', body: JSON.stringify({ prefix: `${e.id}/demo`, limit: 100 }) }).catch(() => []);
    if (ls.length) await api('/storage/v1/object/evidencias', { method: 'DELETE', body: JSON.stringify({ prefixes: ls.map(f => `${e.id}/demo/${f.name}`) }) });
  }
  console.log(e ? 'demo anterior borrada' : 'no había demo');
}
await borrar();
if (process.argv.includes('--borrar')) process.exit(0);

// ---------- dueño, empresa y personal
const duena = await api('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email: CORREO, password: CLAVE, email_confirm: true, user_metadata: { nombre: 'Dueño Demo Agro' } }) });
const [emp] = await sql(`insert into empresas (nombre, slug, rubro, precio_gasoil) values (${L(NOMBRE)}, '${SLUG}', 'agro', 1170) returning id`);
const E = emp.id;
await sql(`insert into miembros (empresa_id, user_id, nombre, rol) values ('${E}', '${duena.id}', 'Dueño Demo Agro', 'dueno')`);
// Cuentas reales que ya veían la demo, y las que se pidan con DEMO_SUMAR=<id de usuario>,<id>… (dueños: la ven desde su usuario)
for (const id of (process.env.DEMO_SUMAR || '').split(',').map(x => x.trim()).filter(x => /^[0-9a-f-]{36}$/.test(x))) if (!extras.some(x => x.user_id === id)) extras.push({ user_id: id, nombre: null, rol: 'dueno' });
for (const x of extras) await sql(`insert into miembros (empresa_id, user_id, nombre, rol) select '${E}', id, coalesce(${L(x.nombre)}, raw_user_meta_data->>'nombre', split_part(email, '@', 1)), '${x.rol}' from auth.users where id = '${x.user_id}' on conflict do nothing`);
const tok = await (await fetch(`${SB}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: CORREO, password: CLAVE }) })).json();
if (!tok.access_token) throw new Error('No se pudo entrar con el dueño: ' + JSON.stringify(tok).slice(0, 200));
const NOMBRES = ['Juan Choque', 'Rosa Mamaní', 'Luis Tolaba', 'María Quispe', 'Pedro Vilte', 'Ana Cruz', 'Carlos Gutiérrez', 'Lucía Flores', 'Jorge Copa', 'Silvia Aramayo',
  'Raúl Cari', 'Norma Condorí', 'Hugo Sajama', 'Elena Ríos', 'Néstor Ibáñez', 'Gladys Torres', 'Omar Liquín', 'Patricia Ruiz', 'Walter Apaza', 'Mirta Llanos'];
const PERSONAS = [['Ernesto Saravia', '100', 'supervisor'], ['Matías Chocobar', '201', 'operario'], ['Daniel Ovejero', '202', 'operario'], ['Gustavo Arroyo', '203', 'operario'],
  ['Ramón Cardozo', '204', 'operario'], ['Fabián Pereyra', '205', 'operario'], ['Diego Alanís', '206', 'operario'],
  ...NOMBRES.map((n, i) => [n, String(401 + i), 'personal']), ['Reloj del galpón', 'RELOJ1', 'reloj']];
for (const [nombre, legajo, rol] of PERSONAS) {
  const r = await fetch(`${SB}/functions/v1/operarios`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ accion: 'alta', empresa_id: E, nombre, legajo, pin: PIN, rol }) });
  if (!r.ok) throw new Error(`alta de ${nombre}: ${await r.text()}`);
}
const miembros = await sql(`select id, user_id, nombre, legajo, rol from miembros where empresa_id = '${E}'`);
const M = Object.fromEntries(miembros.filter(m => m.legajo).map(m => [m.legajo, m])), DUENO = miembros.find(m => m.rol === 'dueno');

// ---------- fotos de ejemplo
const dir = mkdtempSync(join(tmpdir(), 'demo-'));
const img = (args, out) => { execFileSync('convert', [...args, join(dir, out)]); return readFileSync(join(dir, out)); };
const fotos = {
  selfie: img(['-size', '480x640', 'gradient:#6c8a5b-#2f4a2c', '-gravity', 'center', '-fill', 'white', '-pointsize', '30', '-annotate', '0', 'Foto de ejemplo\n(demo)'], 'selfie.jpg'),
  equipo: img(['-size', '800x600', 'gradient:#9a8a5a-#4a5a3a', '-gravity', 'center', '-fill', 'white', '-pointsize', '34', '-annotate', '0', 'Foto del equipo\n(ejemplo)'], 'equipo.jpg'),
  firma: img(['-size', '600x200', 'xc:white', '-stroke', '#1a1e22', '-strokewidth', '4', '-fill', 'none', '-draw', 'bezier 40,140 120,30 200,170 280,60', '-draw', 'bezier 280,60 360,150 440,40 560,120'], 'firma.png'),
};
const P = { selfie: `${E}/demo/selfie.jpg`, equipo: `${E}/demo/equipo.jpg`, firma: `${E}/demo/firma.png` };
for (const [k, buf] of Object.entries(fotos)) {
  const r = await fetch(`${SB}/storage/v1/object/evidencias/${P[k]}`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': k === 'firma' ? 'image/png' : 'image/jpeg', 'x-upsert': 'true' }, body: buf });
  if (!r.ok) throw new Error('foto: ' + await r.text());
}

// ---------- fincas (obras), equipos, plantillas, tanque y horario
const OB = {
  norte: { nombre: 'Finca Norte', lat: -23.0810, lng: -64.2985, presu: 14000000 },
  sur: { nombre: 'Finca Sur', lat: -23.1960, lng: -64.3520, presu: 12000000 },
  inv: { nombre: 'Invernaderos', lat: -23.1205, lng: -64.3110, presu: 9000000 },
  gal: { nombre: 'Galpón de empaque', lat: -23.1352, lng: -64.3248, presu: 30000000 },
};
for (const o of Object.values(OB)) { const [r] = await sql(`insert into obras (empresa_id, nombre, lat, lng, radio_m, presupuesto_mensual) values ('${E}', ${L(o.nombre)}, ${o.lat}, ${o.lng}, 500, ${o.presu}) returning id`); o.id = r.id; }
const pls = await sql(`select distinct on (clave) id, clave, secciones from plantillas where empresa_id is null and clave in ('tractor', 'pulverizadora', 'autoelevador', 'volcador', 'camioneta') and activa order by clave, version desc`);
const PL = Object.fromEntries(pls.map(p => [p.clave, p]));
if (!PL.autoelevador) throw new Error('Falta la plantilla estándar de autoelevador (migración 35)');
// [código, nombre, marca, modelo, patente, plantilla, medidor, inicial, tanque, consumo (L/h o L/100 km), tarifa hora, tarifa día, uso por día [min, max], operario y finca por día de semana]
const EQS = [
  ['TR-01', 'Tractor 110 HP', 'John Deere', '6110J', null, 'tractor', 'horas', 4120, 220, 12, 26000, null, [6, 9], { 1: ['201', 'norte'], 2: ['201', 'norte'], 3: ['201', 'norte'], 4: ['201', 'norte'], 5: ['201', 'norte'] }],
  ['TR-02', 'Tractor 85 HP', 'John Deere', '5090E', null, 'tractor', 'horas', 2738, 150, 9, 22000, null, [5, 8], { 1: ['202', 'sur'], 2: ['202', 'sur'], 3: ['202', 'sur'], 4: ['202', 'sur'], 5: ['202', 'sur'] }],
  ['TR-03', 'Tractor frutero 75 HP', 'Massey Ferguson', '4275', null, 'tractor', 'horas', 6340, 120, 8, 18000, null, [4, 7], { 1: ['203', 'inv'], 3: ['203', 'inv'], 5: ['203', 'inv'] }],
  ['PU-01', 'Pulverizadora autopropulsada 2.500 L', 'Metalfor', 'Multiple 2500', null, 'pulverizadora', 'horas', 1890, 250, 11, 38000, null, [4, 7], { 2: ['203', 'sur'], 4: ['203', 'norte'] }],
  ['AE-01', 'Autoelevador a gas 2,5 t', 'Toyota', '8FG25', null, 'autoelevador', 'horas', 7420, null, null, 15000, null, [6, 8], { 1: ['204', 'gal'], 2: ['204', 'gal'], 3: ['204', 'gal'], 4: ['204', 'gal'], 5: ['204', 'gal'] }],
  ['CM-01', 'Camión de carga', 'Mercedes-Benz', 'Atego 1726', 'AC 431 RT', 'volcador', 'km', 186200, 300, 30, null, 190000, [90, 260], { 1: ['205', 'gal'], 2: ['205', 'gal'], 3: ['205', 'gal'], 4: ['205', 'gal'], 5: ['205', 'gal'] }],
  ['CM-02', 'Camión de carga', 'Iveco', 'Tector 170E25', 'AD 220 PM', 'volcador', 'km', 243500, 300, 31, null, 180000, [80, 240], { 1: ['206', 'gal'], 3: ['206', 'gal'], 5: ['206', 'gal'] }],
  ['CA-01', 'Camioneta 4x4', 'Toyota', 'Hilux DX 2.4', 'AE 612 LK', 'camioneta', 'km', 88400, 80, 12, null, 65000, [60, 150], { 1: ['100', 'norte'], 2: ['100', 'inv'], 3: ['100', 'sur'], 4: ['100', 'norte'], 5: ['100', 'gal'] }],
  ['CA-02', 'Camioneta 4x4', 'Ford', 'Ranger XL 2.2', 'AF 054 ZB', 'camioneta', 'km', 61300, 80, 11.5, null, 60000, [50, 130], { 2: ['206', 'sur'], 4: ['206', 'sur'] }],
];
const eqId = {};
for (const [cod, nom, marca, modelo, pat, pl, med, ini, cap, cons, th, td] of EQS) {
  const [r] = await sql(`insert into equipos (empresa_id, codigo, nombre, plantilla_clave, marca, modelo, patente, medidor, ultimo_medidor, capacidad_tanque, consumo_referencia, tarifa_hora, tarifa_dia)
    values ('${E}', '${cod}', ${L(nom)}, '${pl}', ${L(marca)}, ${L(modelo)}, ${L(pat)}, '${med}', ${ini}, ${L(cap)}, ${L(cons)}, ${L(th)}, ${L(td)}) returning id`);
  eqId[cod] = r.id;
}
const [tq] = await sql(`insert into tanques (empresa_id, nombre, capacidad, obra_id) values ('${E}', 'Tanque de gasoil del galpón', 20000, '${OB.gal.id}') returning id`);
await sql(`insert into ajustes_asistencia (empresa_id, hora_entrada, tolerancia_min, horas_semana, horas_sabado, sabado_100_desde, descanso_min, radio_m, pedir_foto)
  values ('${E}', '06:30', 10, 8, 4, '13:00', 0, 500, true)`);

// ---------- historial
let semilla = 11; const azar = () => { semilla = (semilla * 16807) % 2147483647; return (semilla - 1) / 2147483646; };
const entre = (a, b) => a + (b - a) * azar(), entero = (a, b) => Math.round(entre(a, b));
const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' }));
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ts = (dia, hh, mm) => `${dia}T${String(hh).padStart(2, '0')}:${String(Math.round(mm)).padStart(2, '0')}:00-03:00`;
const todos = []; for (let k = 28; k >= 1; k--) { const d = new Date(hoy); d.setDate(d.getDate() - k); todos.push({ ymd: ymd(d), w: d.getDay(), k }); }
const dias = todos.filter(d => d.w >= 1 && d.w <= 5), conSabado = todos.filter(d => d.w >= 1 && d.w <= 6);
const items = pl => PL[pl].secciones.flatMap(s => s.items.map(i => ({ ...i, sec: s.titulo })));
// En el autoelevador a gas, lo eléctrico y lo diésel no aplica.
const NA = { 'AE-01': ['energia.1', 'energia.2', 'energia.5', 'fluidos.2'] };
const NOTAS = [[/botiqu/i, 'Botiquín incompleto: faltan gasas y guantes'], [/matafuego/i, 'Tarjeta del matafuego vencida'], [/espejo/i, 'Espejo derecho flojo'], [/baliza/i, 'Falta una baliza triangular'],
  [/picos|filtros/i, 'Dos picos tapados en el botalón izquierdo'], [/agua limpia/i, 'Tanque de agua limpia vacío, cargar'], [/correas/i, 'Correa del alternador con fisuras, cambiar en el service'],
  [/caja de herramientas/i, 'Falta la llave de ruedas'], [/asiento/i, 'Asiento con la regulación floja'], [/luces de trabajo/i, 'Una luz de trabajo quemada']];
const obsPara = pl => { const xs = items(pl).filter(i => !i.critico && !i.alerta && !i.foto).map(i => [i, (NOTAS.find(([re]) => re.test(i.texto)) || [])[1]]).filter(x => x[1]);
  return xs.length ? xs[entero(0, xs.length - 1)] : null; };
const NOVEDADES = { tractor: ['Preparación de suelo para choclo', 'Rastreada en el lote 4', 'Traslado de bins a la cabecera', 'Sin novedades', 'Siembra de choclo dulce, lote 7'],
  pulverizadora: ['Aplicación de fungicida en tomate', 'Aplicación de insecticida en choclo, lote 3', 'Sin novedades'],
  autoelevador: ['Carga de 2 camiones a Buenos Aires', 'Movimiento de pallets de tomate', 'Sin novedades'],
  volcador: ['Viaje a Mercado Central de Salta', 'Traslado de cosecha de la finca al galpón', 'Viaje a Jujuy', 'Sin novedades'],
  camioneta: ['Recorrida de fincas', 'Compra de insumos en Orán', 'Sin novedades', 'Traslado de personal'] };
const S = []; let litrosCargados = 0;
const med = Object.fromEntries(EQS.map(e => [e[0], e[7]])), desdeCarga = Object.fromEntries(EQS.map(e => [e[0], 0]));
const iB = Math.max(0, dias.length - 11);
const pulvDias = dias.filter(d => d.w === 2 || d.w === 4), dBloq = pulvDias[Math.max(0, pulvDias.length - 4)], dLib = dias[dias.indexOf(dBloq) + 1];
let fallasAbiertas = 0;
for (const d of dias) {
  for (const [cod, , , , , pl, unidadMed, , cap, cons, , , [u0, u1], quien] of EQS) {
    if (!quien[d.w]) continue;
    const [leg, ob] = quien[d.w], op = M[leg], O = OB[ob];
    const bloqueo = cod === 'PU-01' && d === dBloq;
    const h0 = 6, m0 = entero(35, 59), ini = ts(d.ymd, h0, m0);
    const m = Math.round(med[cod] * 10) / 10, uso = unidadMed === 'horas' ? Math.round(entre(u0, u1) * 10) / 10 : entero(u0, u1);
    const it = items(pl), resp = {}, fallas = [];
    for (const i of it) { resp[i.id] = (NA[cod] || []).includes(i.id) ? { v: 'na' } : { v: 'ok' }; if (i.foto && resp[i.id].v === 'ok') resp[i.id].foto = P.equipo; }
    let abierta = false, ob2 = !bloqueo && azar() < 0.1 ? obsPara(pl) : null;
    if (d === dias[dias.length - 1] && cod === 'TR-02') { ob2 = obsPara('tractor'); abierta = true; }
    if (d === dias[dias.length - 2] && cod === 'CM-01') { ob2 = obsPara('volcador'); abierta = true; }
    if (ob2) { resp[ob2[0].id] = { v: 'falla', nota: ob2[1] }; fallas.push({ i: ob2[0], nota: ob2[1], critica: false }); }
    if (bloqueo) { const i = it.find(x => x.id === 'aplicacion.2'), nota = 'Pierde producto la manguera de la bomba al botalón'; resp[i.id] = { v: 'falla', nota, foto: P.equipo }; fallas.push({ i, nota, critica: true }); }
    const jid = randomUUID(), hFin = unidadMed === 'horas' ? h0 + Math.ceil(uso) + 1 : 15, fin = bloqueo ? null : ts(d.ymd, Math.min(hFin, 18), entero(0, 50));
    const lat = O.lat + entre(-0.003, 0.003), lng = O.lng + entre(-0.003, 0.003);
    S.push(`insert into jornadas (id, empresa_id, client_id, equipo_id, operario_id, obra_id, plantilla_id, estado, resultado, inicio, recibido_en, fin, med_ini, med_fin, uso,
      lat, lng, precision_m, selfie_path, firma_path, respuestas, total_items, n_fallas, n_criticas, n_alertas, dur_checklist_s, rapido, novedades)
      values ('${jid}', '${E}', '${randomUUID()}', '${eqId[cod]}', '${op.id}', '${O.id}', '${PL[pl].id}', '${bloqueo ? 'rechazada' : 'cerrada'}', '${bloqueo ? 'no_apto' : fallas.length ? 'observaciones' : 'apto'}',
      '${ini}', '${ini}', ${L(fin)}, ${m}, ${bloqueo ? 'null' : Math.round((m + uso) * 10) / 10}, ${bloqueo ? 'null' : uso}, ${lat.toFixed(6)}, ${lng.toFixed(6)}, ${entero(5, 15)},
      '${P.selfie}', '${P.firma}', ${J(resp)}, ${it.length}, ${fallas.length}, ${fallas.filter(f => f.critica).length}, 0, ${entero(240, 520)}, false,
      ${bloqueo ? 'null' : L(NOVEDADES[pl][entero(0, NOVEDADES[pl].length - 1)])})`);
    for (const f of fallas) {
      const repara = f.critica || (!abierta && azar() < (d.k > 6 ? 0.97 : 0.6));
      const repEn = f.critica ? ts(dLib.ymd, 10, 40) : repara ? ts(d.ymd, 17, 10) : null;
      S.push(`insert into fallas (empresa_id, jornada_id, equipo_id, origen, item_id, seccion, texto, critica, grave, nota, foto_path, estado, reparada_por, reparada_en, reparacion, creada_en)
        values ('${E}', '${jid}', '${eqId[cod]}', 'checklist', '${f.i.id}', ${L(f.i.sec)}, ${L(f.i.texto)}, ${f.critica}, false, ${L(f.nota)}, ${f.critica ? `'${P.equipo}'` : 'null'},
        '${repEn ? 'reparada' : 'abierta'}', ${repEn ? `'${DUENO.id}'` : 'null'}, ${L(repEn)}, ${repEn ? L(f.critica ? 'Se cambió la manguera y la abrazadera; se probó con agua: sin pérdidas.' : 'Resuelto.') : 'null'}, '${ini}')`);
      if (!repEn) fallasAbiertas++;
    }
    if (bloqueo) {
      S.push(`insert into eventos_equipo (empresa_id, equipo_id, tipo, detalle, miembro_id, jornada_id, creado_en) values ('${E}', '${eqId[cod]}', 'bloqueo', 'Falla crítica: Mangueras y conexiones de producto sin pérdidas', '${op.id}', '${jid}', '${ini}')`);
      S.push(`insert into mantenimientos (empresa_id, equipo_id, tipo, descripcion, medidor, realizado_en, costo, responsable, registrado_por) values ('${E}', '${eqId[cod]}', 'reparacion', 'Cambio de manguera de producto de la bomba al botalón', ${m}, '${dLib.ymd}', 95000, 'Agroservicios Orán', '${DUENO.id}')`);
      S.push(`insert into eventos_equipo (empresa_id, equipo_id, tipo, detalle, miembro_id, creado_en) values ('${E}', '${eqId[cod]}', 'liberacion', 'Se cambió la manguera y la abrazadera; se probó con agua: sin pérdidas.', '${DUENO.id}', '${ts(dLib.ymd, 11, 5)}')`);
      continue;
    }
    med[cod] = m + uso; desdeCarga[cod] += uso;
    if (!cap) continue;   // el autoelevador es a gas: no carga gasoil
    const gastado = desdeCarga[cod] * cons / (unidadMed === 'km' ? 100 : 1);
    const anomalia = cod === 'TR-01' && d === dias[dias.length - 4];
    if (gastado >= cap * 0.55 || anomalia) {
      const litros = anomalia ? Math.round(gastado + 95) : Math.round(gastado * entre(0.96, 1.05) * 10) / 10;
      const alertas = anomalia ? [{ k: 'consumo_alto', t: `Cargó ${litros} L y, por lo que trabajó (${Math.round(desdeCarga[cod] * 10) / 10} h), se esperaban unos ${Math.round(gastado)} L` }] : [];
      S.push(`insert into cargas_combustible (empresa_id, client_id, equipo_id, miembro_id, obra_id, cargado_en, litros, medidor, tanque_lleno, origen, tanque_id, foto_path, control, alertas)
        values ('${E}', '${randomUUID()}', '${eqId[cod]}', '${op.id}', '${O.id}', '${fin}', ${litros}, ${Math.round(med[cod] * 10) / 10}, true, 'surtidor_propio', '${tq.id}', '${P.equipo}', '${anomalia ? 'observada' : 'ok'}', ${J(alertas)})`);
      desdeCarga[cod] = 0; litrosCargados += litros;
    }
  }
}
// Compras de gasoil al tanque (precio para valuar las cargas) y una medición.
S.push(`insert into movimientos_tanque (empresa_id, tanque_id, tipo, fecha, litros, precio_litro, proveedor, remito, miembro_id) values
  ('${E}', '${tq.id}', 'ingreso', '${ts(todos[0].ymd, 9, 0)}', 12000, 1150, 'YPF Agro Orán', 'R-0001-00045812', '${DUENO.id}'),
  ('${E}', '${tq.id}', 'ingreso', '${ts(todos[14].ymd, 9, 30)}', 8000, 1185, 'YPF Agro Orán', 'R-0001-00046377', '${DUENO.id}'),
  ('${E}', '${tq.id}', 'medicion', '${ts(todos[todos.length - 1].ymd, 18, 0)}', ${Math.round(20000 - litrosCargados - 25)}, null, null, null, '${DUENO.id}')`);

// ---------- tarjetero: cuadrilla en el reloj del galpón o con el QR de su finca; operarios desde el celular
const reloj = M.RELOJ1, marcas = [];
const grupos = [...NOMBRES.map((_, i) => [String(401 + i), i < 10 ? 'gal' : i < 16 ? 'inv' : 'norte', i < 10 ? 'reloj' : 'qr']),
  ['201', 'norte', 'celular'], ['202', 'sur', 'celular'], ['203', 'inv', 'celular'], ['204', 'gal', 'reloj'], ['205', 'gal', 'reloj'], ['206', 'gal', 'reloj']];
for (const d of conSabado) for (const [leg, ob, modo] of grupos) {
  if (azar() < 0.04) continue;                                   // falta algún día
  const O = OB[ob], tarde = azar() < 0.06;
  const hE = 6, mE = tarde ? entero(42, 58) : entero(15, 38);
  const [hS, mS] = d.w === 6 ? [12, entero(0, 30)] : azar() < 0.35 ? [16, entero(0, 40)] : [14, entero(30, 59)];   // algunas tardes, extras
  for (const [tipo, h, mm] of [['entrada', hE, mE], ['salida', hS, mS]]) {
    const lat = modo === 'reloj' ? null : O.lat + entre(-0.002, 0.002), lng = modo === 'reloj' ? null : O.lng + entre(-0.002, 0.002);
    marcas.push(`('${E}', '${M[leg].id}', '${O.id}', '${tipo}', '${ts(d.ymd, h, mm)}', '${modo}', ${L(lat && +lat.toFixed(6))}, ${L(lng && +lng.toFixed(6))}, ${modo === 'reloj' ? 'null' : entero(5, 20)},
      ${modo === 'reloj' ? 'null' : entero(20, 180)}, ${modo === 'reloj' ? 'null' : 'true'}, '${P.selfie}', ${modo === 'reloj' ? `'${reloj.id}'` : `'${M[leg].id}'`}, true, null, null, ${modo === 'reloj' ? 'null' : L(O.nombre)})`);
  }
}
// Pendientes de autorizar: marcaciones recientes desde el celular, lejos de las fincas (por ejemplo, en el pueblo).
for (const [leg, k, tipo] of [['417', 1, 'entrada'], ['418', 1, 'entrada'], ['419', 2, 'salida']]) {
  const d = todos.find(x => x.k === k) || todos[todos.length - 1], hh = tipo === 'entrada' ? 6 : 15;
  marcas.push(`('${E}', '${M[leg].id}', '${OB.norte.id}', '${tipo}', '${ts(d.ymd, hh, entero(20, 40))}', 'celular', -23.1340, -64.3260, 15, 6310, false, '${P.selfie}', '${M[leg].id}', false,
    'Fuera de las ubicaciones permitidas (a 6,3 km de Finca Norte)', 'pendiente', null)`);
}
const COLS = 'empresa_id, miembro_id, obra_id, tipo, cuando, modo, lat, lng, precision_m, distancia_m, dentro, foto_path, registrado_por, verificada, observacion, autorizacion, lugar';
for (let i = 0; i < marcas.length; i += 200) S.push(`insert into marcaciones (${COLS}) values ${marcas.slice(i, i + 200).join(',\n')}`);
// Credenciales (tarjeta NFC + QR) para quienes marcan en el reloj del galpón: casi todas con el chip grabado,
// dos solo con el QR, y una perdida (dada de baja) que se reemplazó.
const hex = () => randomBytes(16).toString('hex'), uidChip = () => '04' + randomBytes(6).toString('hex');
for (const [leg, , modo] of grupos) if (modo === 'reloj') {
  const chip = !['409', '410'].includes(leg);
  if (leg === '403') S.push(`insert into credenciales (empresa_id, miembro_id, codigo, nfc_uid, grabada_en, estado, baja_motivo, baja_en, baja_por, emitida_por, emitida_en)
    values ('${E}', '${M[leg].id}', '${hex()}', null, now() - interval '25 days', 'baja', 'Perdida en la finca', now() - interval '9 days', '${M['100'].id}', '${M['100'].id}', now() - interval '26 days')`);
  S.push(`insert into credenciales (empresa_id, miembro_id, codigo, nfc_uid, grabada_en, emitida_por, emitida_en)
    values ('${E}', '${M[leg].id}', '${hex()}', ${chip ? `'${uidChip()}'` : 'null'}, ${chip ? `now() - interval '${leg === '403' ? 9 : 25} days'` : 'null'}, '${M['100'].id}', now() - interval '${leg === '403' ? 9 : 26} days')`);
  S.push(`update miembros set foto_ref = '${P.selfie}' where id = '${M[leg].id}'`);
}
// Costo por hora del personal (solo lo ve administración): la mano de obra por finca sale del tarjetero.
S.push(`insert into costos_personal (miembro_id, empresa_id, costo_hora) select id, '${E}', case rol::text when 'personal' then 4300 when 'operario' then 6200 else 8800 end
  from miembros where empresa_id = '${E}' and rol::text in ('personal', 'operario', 'supervisor')`);

// Services: TR-02 próximo (faltan ~12 h); un service hecho al TR-01.
for (const [cod, , , , , , unidadMed] of EQS) {
  const [nombre, cada, ant] = unidadMed === 'km' ? ['Service 10.000 km', 10000, 1000] : cod === 'AE-01' ? ['Service 500 h', 500, 50] : ['Service 250 h', 250, 25];
  const ult = cod === 'TR-02' ? Math.round(med[cod]) - (cada - 12) : Math.round(med[cod]) - entero(Math.round(cada * 0.15), Math.round(cada * 0.6));
  S.push(`insert into planes_mantenimiento (empresa_id, equipo_id, nombre, cada, anticipo, ultimo_medidor, ultimo_en) values ('${E}', '${eqId[cod]}', '${nombre}', ${cada}, ${ant}, ${ult}, current_date - ${entero(10, 70)})`);
}
S.push(`insert into mantenimientos (empresa_id, equipo_id, plan_id, tipo, descripcion, medidor, realizado_en, costo, responsable, registrado_por)
  select '${E}', '${eqId['TR-01']}', id, 'service', 'Service 250 h: aceite, filtros de aceite, aire y combustible', ultimo_medidor, current_date - 10, 185000, 'Concesionario John Deere (Orán)', '${DUENO.id}' from planes_mantenimiento where equipo_id = '${eqId['TR-01']}'`);
// Vencimientos: carnet del autoelevadorista en 20 días; VTV de un camión en 15.
const docs = [...EQS.filter(e => e[6] === 'km').map(e => [e[0], 'vtv', 'VTV / RTO', e[0] === 'CM-02' ? 15 : entero(60, 300), false]), ...EQS.map(e => [e[0], 'seguro', 'Seguro', entero(40, 220), true])];
for (const [cod, tipo, desc, dd, bloq] of docs) S.push(`insert into documentos (empresa_id, equipo_id, tipo, descripcion, vence, aviso_dias, bloquea) values ('${E}', '${eqId[cod]}', '${tipo}', ${L(desc)}, current_date + ${dd}, 30, ${bloq})`);
S.push(`insert into documentos (empresa_id, miembro_id, tipo, descripcion, vence, aviso_dias, bloquea) values ('${E}', '${M['204'].id}', 'habilitacion_operador', 'Carnet de autoelevadorista', current_date + 20, 30, true)`);
for (const [leg, dd] of [['205', 240], ['206', 130], ['100', 410]]) S.push(`insert into documentos (empresa_id, miembro_id, tipo, descripcion, vence, aviso_dias, bloquea) values ('${E}', '${M[leg].id}', 'licencia', 'Licencia de conducir profesional', current_date + ${dd}, 30, true)`);
S.push(`insert into feriados (empresa_id, fecha, nombre) values ('${E}', '${new Date().getFullYear()}-12-25', 'Navidad'), ('${E}', '${new Date().getFullYear() + 1}-01-01', 'Año Nuevo') on conflict do nothing`);

const pre = `select set_config('checkobra.rpc', 'on', true);
insert into consentimientos (empresa_id, miembro_id, version, agente) select '${E}', id, version_privacidad(), 'demo' from miembros where empresa_id = '${E}' and rol::text <> 'reloj' and user_id in (select id from auth.users where email like '%.invalid');`;
const post = `update equipos set ultimo_medidor = x.m from (values ${Object.entries(med).map(([c, v]) => `('${eqId[c]}'::uuid, ${Math.round(v * 10) / 10})`).join(', ')}) x(id, m) where equipos.id = x.id;
delete from notificaciones where empresa_id = '${E}';
delete from auditoria where empresa_id = '${E}' and user_id is null;
select set_config('checkobra.rpc', 'off', true);`;
const tandas = []; for (let i = 0; i < S.length; i += 50) tandas.push(S.slice(i, i + 50));
await sql(pre);
for (const t of tandas) await sql(`select set_config('checkobra.rpc', 'on', true);\n` + t.join(';\n') + ';');
await sql(post);
const [res] = await sql(`select (select count(*) from jornadas where empresa_id = '${E}') j, (select count(*) from fallas where empresa_id = '${E}') f, (select count(*) from cargas_combustible where empresa_id = '${E}') c,
  (select count(*) from marcaciones where empresa_id = '${E}') m, (select count(*) from miembros where empresa_id = '${E}') p`);
console.log(`Demo lista: ${res.p} personas, ${res.j} jornadas, ${res.f} fallas (${fallasAbiertas} abiertas), ${res.c} cargas de gasoil, ${res.m} marcaciones.`);
console.log(`DUEÑO     → Supervisión · correo ${CORREO} · contraseña ${CLAVE}`);
console.log(`ENCARGADO → Operario · código ${SLUG} · legajo 100 (Ernesto Saravia) · PIN ${PIN}`);
console.log(`OPERARIO  → Operario · código ${SLUG} · legajo 201 (Matías Chocobar, tractor TR-01) · PIN ${PIN}   (operarios 201 a 206; cuadrilla 401 a 420; mismo PIN)`);
console.log(`RELOJ     → Operario · código ${SLUG} · legajo RELOJ1 · PIN ${PIN}   (teléfono fijo del galpón)`);
