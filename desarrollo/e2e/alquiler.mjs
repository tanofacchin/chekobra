// Prueba del alquiler de máquinas entre dos empresas de Operapto: oferta, aceptación, checklist del operario del cliente
// con falla crítica, lo que ve la dueña, permiso para liberar, liberación por el cliente, resumen para cobrar y fin del alquiler.
// Crea una empresa nueva con nombre al azar y al final la borra.
//
//   APP_URL=http://localhost:8080/ SUPABASE_URL=https://xxx.supabase.co SUPABASE_SERVICE_KEY=... node e2e/tarjetero.mjs
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const APP = process.env.APP_URL || 'http://localhost:8080/';
const SB = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_SERVICE_KEY || '';
if (!SB || !KEY) { console.error('Faltan SUPABASE_URL y SUPABASE_SERVICE_KEY'); process.exit(2); }
const DIR = new URL('./capturas/', import.meta.url).pathname; mkdirSync(DIR, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const slug = 'e2e-' + randomBytes(4).toString('hex');
const correo = `duena@${slug}.invalid`, clave = 'E2e-' + randomBytes(9).toString('base64url');
const slug2 = slug + '-c', correo2 = `cliente@${slug2}.invalid`;
async function api(path, opts = {}) {
  const r = await fetch(SB + path, { ...opts, headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(opts.headers || {}) } });
  const t = await r.text(); if (!r.ok) throw new Error(`${path}: ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

let duenaId = null, ok = 0;
const paso = n => { ok++; console.log('✔', n); };
const OBRA = { latitude: -31.42, longitude: -64.19, accuracy: 8 }, LEJOS = { latitude: -31.48, longitude: -64.19, accuracy: 8 };
const b = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {});
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, geolocation: OBRA, permissions: ['geolocation'], timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block', acceptDownloads: true });
// SERVIR_LOCAL=app: la app se sirve desde esta carpeta pero bajo la dirección de APP_URL (la publicada),
// para probar la huella con el origen real cuando la red no llega al sitio publicado.
if (process.env.SERVIR_LOCAL) {
  const { readFile } = await import('node:fs/promises'), { join, extname } = await import('node:path');
  const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
  await ctx.route(APP + '**', async r => {
    let ruta = new URL(r.request().url()).pathname.slice(new URL(APP).pathname.length) || 'index.html';
    if (ruta.endsWith('/')) ruta += 'index.html';
    try { await r.fulfill({ body: await readFile(join(process.env.SERVIR_LOCAL, ruta)), contentType: TIPOS[extname(ruta)] || 'application/octet-stream' }); }
    catch { await r.fulfill({ status: 404, body: 'no encontrado' }); }
  });
}
// La ayuda de bienvenida se cierra sola en las pruebas (tiene su propia prueba en e2e/panel.mjs).
if (!process.env.CON_AYUDA) await ctx.addInitScript(() => { new MutationObserver(() => { const b = document.querySelector('[data-act="ayFin"]'); if (b) b.click(); }).observe(document, { childList: true, subtree: true }); });
const p = await ctx.newPage(); const errores = [];
p.on('pageerror', e => errores.push(e.message + ' @ ' + (e.stack || '').split('\n').slice(1, 3).join(' ').trim()));
p.on('console', m => { if (m.type() === 'error' && !/the server responded with a status of 4\d\d|tile\.openstreetmap|ERR_/.test(m.text())) errores.push(m.text()); });
const ver = (t, timeout = 25000) => p.getByText(t, { exact: false }).first().waitFor({ timeout });
const tab = async k => { await p.click(`[data-act="admTab"][data-k="${k}"]`); await sleep(1200); };
const sub = async k => { await p.click(`[data-act="asVista"][data-k="${k}"]`); await sleep(1500); };
const foto = DIR + 'foto.png';

try {
  await p.goto(APP); await ver('Operario');
  writeFileSync(foto, Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const x = c.getContext('2d'); x.fillStyle = '#556'; x.fillRect(0, 0, 600, 400); return c.toDataURL('image/png').split(',')[1]; }), 'base64'));
  duenaId = (await api('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email: correo, password: clave, email_confirm: true }) })).id;
  const clienteId = (await api('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email: correo2, password: clave, email_confirm: true }) })).id;
  globalThis.__extra = [clienteId];
  const salir = async () => { await p.click('[data-act="salir"]'); await ver('Supervisión'); };
  const entrar = async (mail) => { await p.setViewportSize({ width: 1280, height: 900 }); await p.click('[data-act="modoLogin"][data-m="correo"]'); await p.fill('#l-mail', mail); await p.fill('#l-pass', clave); await p.click('button[type="submit"]'); };
  const crear = async (nombre, sl) => { await p.waitForSelector('#o-nom'); await p.fill('#o-nom', nombre); await p.fill('#o-slug', sl); await p.fill('#o-mi', 'Dueño ' + nombre); await p.click('button[type="submit"]');
    await p.waitForSelector('#priv-ok'); await p.check('#priv-ok'); await p.click('[data-act="aceptarPrivacidad"]'); await ver('Puesta en marcha'); };
  // ---------- dos empresas: la dueña de la máquina y el cliente (con un operario y una obra)
  await entrar(correo); await crear('Alquileres Dueña', slug); await salir();
  await entrar(correo2); await crear('Cliente Obras', slug2); await tab('personal');
  await p.fill('#nueva-obra', 'Obra del cliente'); await p.click('[data-act="admObraNueva"]'); await ver('Obra del cliente');
  await p.click('[data-act="admPerNuevo"]'); await p.fill('#np-nom', 'Pedro Cliente'); await p.fill('#np-leg', '301'); await p.fill('#np-pin', '123456'); await p.click('[data-act="admPerGuardar"]'); await ver('Pedro Cliente');
  await salir();
  const [emp] = await api(`/rest/v1/empresas?slug=eq.${slug}&select=id`);
  await api('/rest/v1/equipos', { method: 'POST', body: JSON.stringify({ empresa_id: emp.id, codigo: 'AL-01', nombre: 'Retro de alquiler', plantilla_clave: 'excavadora', medidor: 'horas', ultimo_medidor: 1000 }) });
  paso('dos empresas: la dueña con su máquina y el cliente con operario y obra');
  // ---------- la dueña ofrece la máquina; el cliente la acepta
  await entrar(correo); await tab('equipos'); await p.click('[data-act="alNuevo"]');
  await p.selectOption('#al-eq', { label: 'AL-01 · Retro de alquiler' }); await p.fill('#al-cod', slug2); await p.fill('#al-th', '50000');
  await p.click('[data-act="alOfrecer"]'); await ver('Oferta enviada'); await ver('Esperando respuesta'); await salir();
  await entrar(correo2); await ver('te ofrece alquilar AL-01'); await p.click('[data-act="alIr"] >> nth=0'); await sleep(1000);
  await p.screenshot({ path: DIR + 'alquiler-oferta.png', fullPage: true });
  await p.click('[data-act="alResponder"][data-k="1"]'); await ver('la máquina ya está en tu cuenta'); await ver('En curso'); await salir();
  paso('oferta de la dueña y aceptación del cliente');
  // ---------- el operario del cliente hace el checklist de la máquina alquilada con una falla crítica
  await p.setViewportSize({ width: 390, height: 844 }); await p.click('[data-act="modoLogin"][data-m="operario"]');
  await p.fill('#l-slug', slug2); await p.fill('#l-leg', '301'); await p.fill('#l-pin', '123456'); await p.click('button[type="submit"]');
  await p.waitForSelector('#priv-ok'); await p.check('#priv-ok'); await p.click('[data-act="aceptarPrivacidad"]');
  await p.click('[data-act="opNueva"]'); await ver('alquilada'); await p.click('.eq:not([disabled])'); await p.selectOption('#f-obra', { index: 1 }); await p.fill('#f-med', '1000');
  await p.setInputFiles('#f-medfoto', foto); await p.waitForSelector('label[for="f-medfoto"] img');
  await p.click('#nextBtn'); await p.click('[data-act="opGps"]'); await ver('Ubicación registrada'); await p.click('#nextBtn');
  await p.setInputFiles('#f-selfie', foto); await p.waitForSelector('.photo img'); await p.click('#nextBtn'); await sleep(1500);
  for (const i of await p.$$eval('[data-act="opResp"][data-v="ok"]', bs => bs.map(x => x.dataset.id)))
    await p.click(`[data-act="opResp"][data-id="${i}"][data-v="${i === 'cabina.1' ? 'falla' : 'ok'}"]`);
  await p.fill('[data-nota="cabina.1"]', 'Cinturón cortado');
  for (const id of await p.$$eval('input[data-file="item"]', xs => xs.filter(x => x.id.startsWith('fi-')).map(x => x.id))) { await p.setInputFiles('#' + id, foto); await sleep(150); }
  await p.click('#nextBtn'); await ver('Revisá y firmá'); await p.check('#f-decl');
  await p.$eval('#sig', e => e.scrollIntoView({ block: 'center' })); const bx = await (await p.$('#sig')).boundingBox();
  await p.mouse.move(bx.x + 30, bx.y + 100); await p.mouse.down(); await p.mouse.move(bx.x + 150, bx.y + 60, { steps: 6 }); await p.mouse.up(); await sleep(300);
  await p.click('#nextBtn'); await ver('No apto'); await ver('Registro enviado', 60000);
  await p.click('[data-act="opInicio"]'); await salir();
  paso('el operario del cliente hace el checklist de la máquina alquilada: falla crítica y queda bloqueada');
  // ---------- la dueña ve todo: equipo bloqueado, falla y jornada del cliente; le da permiso para liberar
  await entrar(correo); await ver('AL-01 bloqueado · alquilada a Cliente Obras');
  await tab('fallas'); await ver('Cinturón cortado');
  await tab('jornadas'); await ver('Cliente Obras'); await ver('Pedro Cliente');
  await tab('equipos'); await ver('Alquilada a Cliente Obras');
  await p.click('[data-act="alResumen"]'); await ver('A cobrar');
  await p.click('[data-act="alPermiso"]'); await ver('El cliente ahora puede liberarla');
  await p.screenshot({ path: DIR + 'alquiler-duena.png', fullPage: true }); await salir();
  paso('la dueña ve la falla, el bloqueo y la jornada del cliente, el resumen para cobrar, y le da permiso para liberar');
  // ---------- el cliente libera la máquina y termina el alquiler
  await entrar(correo2); await ver('podés liberarlo vos'); await p.click('[data-act="alIr"] >> nth=0'); await sleep(800);
  await p.click('[data-act="alLiberar"]'); await p.fill('#al-rep', 'Se cambió el cinturón de seguridad'); await p.click('[data-act="alLiberarOk"]'); await ver('Máquina liberada');
  await p.click('[data-act="alTerminar"] >> text=Terminar alquiler'); await p.click('[data-act="alTerminar"] >> text=Tocá de nuevo'); await ver('Anteriores (1)');
  await salir();
  const [eq] = await api(`/rest/v1/equipos?empresa_id=eq.${emp.id}&select=estado`), [al] = await api(`/rest/v1/alquileres?empresa_duena=eq.${emp.id}&select=estado`);
  if (eq.estado !== 'operativo' || al.estado !== 'terminado') throw new Error('estado final: ' + JSON.stringify([eq, al]));
  paso('el cliente libera la máquina (con permiso) y termina el alquiler');

  console.log(`\n${ok} pasos bien · errores en la página: ${errores.length ? errores.join(' | ') : 'ninguno'}`);
  if (errores.length) process.exitCode = 1;
} catch (e) {
  console.log('FALLÓ:', e.message.split('\n')[0]);
  if (process.env.DEPURAR) { const ms = await api(`/rest/v1/marcaciones?select=tipo,cuando,modo,verificada,observacion,miembro:miembros!marcaciones_miembro_id_fkey(nombre),empresa:empresas!inner(slug)&empresa.slug=eq.${slug}&order=cuando`).catch(x => x.message); console.log(JSON.stringify(ms)); } if (errores.length) console.log('errores en la página:', errores.join(' | ')); process.exitCode = 1;
  await p.screenshot({ path: DIR + 'error.png', fullPage: true }).catch(() => {});
} finally {
  try {
    const ms = [...await api(`/rest/v1/miembros?select=user_id,empresa:empresas!inner(slug)&empresa.slug=eq.${slug}`), ...await api(`/rest/v1/miembros?select=user_id,empresa:empresas!inner(slug)&empresa.slug=eq.${slug2}`)];
    await api(`/rest/v1/empresas?slug=eq.${slug}`, { method: 'DELETE' }); await api(`/rest/v1/empresas?slug=eq.${slug2}`, { method: 'DELETE' });
    for (const id of new Set([duenaId, ...(globalThis.__extra || []), ...(ms || []).map(m => m.user_id)].filter(Boolean))) await api(`/auth/v1/admin/users/${id}`, { method: 'DELETE' });
    console.log('limpieza: empresa y usuarios de prueba borrados');
  } catch (e) { console.log('limpieza incompleta:', e.message); process.exitCode = 1; }
  await b.close();
}
