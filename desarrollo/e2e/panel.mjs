// Prueba de la ayuda de bienvenida, la vista rápida del celular, la puesta en marcha con el kit de arranque y las métricas de uso.
// Se corre con CON_AYUDA=1 (las demás pruebas cierran la ayuda solas).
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
  if (!process.env.CON_AYUDA) throw new Error('Correr con CON_AYUDA=1');
  await p.goto(APP); await ver('Operario');
  duenaId = (await api('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email: correo, password: clave, email_confirm: true }) })).id;
  const salir = async () => { await p.click('[data-act="salir"]'); await ver('Supervisión'); };
  // ---------- la dueña, desde el celular
  await p.setViewportSize({ width: 390, height: 844 });
  await p.click('[data-act="modoLogin"][data-m="correo"]'); await p.fill('#l-mail', correo); await p.fill('#l-pass', clave); await p.click('button[type="submit"]');
  await p.waitForSelector('#o-nom'); await p.fill('#o-nom', 'Prueba panel'); await p.fill('#o-slug', slug); await p.fill('#o-mi', 'Dueña Prueba'); await p.click('button[type="submit"]');
  await p.waitForSelector('#priv-ok'); await p.check('#priv-ok'); await p.click('[data-act="aceptarPrivacidad"]');
  await ver('Qué mirar cada día'); await p.screenshot({ path: DIR + 'ayuda-gestor.png' });
  for (let i = 0; i < 3; i++) await p.click('[data-act="ayMas"]');
  await ver('Para empezar'); await p.click('[data-act="ayMas"]');
  await ver('Para aprobar (0)'); await ver('No hay nada pendiente');
  paso('ayuda de bienvenida del supervisor y vista rápida como inicio en el celular');
  // ---------- puesta en marcha: obra, operario y equipo
  await p.click('[data-act="admTab"][data-k="resumen"]'); await ver('Puesta en marcha'); await ver('0 de 9');
  await p.click('[data-act="admTab"][data-k="personal"]'); await sleep(1000);
  await p.fill('#nueva-obra', 'Base Norte'); await p.click('[data-act="admObraNueva"]'); await ver('Base Norte');
  await p.click('[data-act="admPerNuevo"]'); await p.fill('#np-nom', 'Juan Operario'); await p.fill('#np-leg', '101'); await p.fill('#np-pin', '123456'); await p.click('[data-act="admPerGuardar"]'); await ver('Juan Operario');
  const [emp] = await api(`/rest/v1/empresas?slug=eq.${slug}&select=id`);
  await api('/rest/v1/equipos', { method: 'POST', body: JSON.stringify({ empresa_id: emp.id, codigo: 'CA-01', nombre: 'Camioneta', plantilla_clave: 'camioneta', medidor: 'km', ultimo_medidor: 1000, capacidad_tanque: 80, consumo_referencia: 12 }) });
  await p.click('[data-act="admRecargar"]'); await sleep(2500);
  await p.click('[data-act="admTab"][data-k="resumen"]'); await ver('4 de 9');
  await p.screenshot({ path: DIR + 'puesta-en-marcha.png', fullPage: true });
  // ---------- kit de arranque
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.click('[data-act="kitAbrir"] >> nth=0'); await ver('Kit de arranque'); await p.waitForSelector('.acceso'); await ver('CA-01'); await p.waitForSelector('.cartel .cartel-qr svg');
  if (!(await p.textContent('.acceso')).includes(slug)) throw new Error('la tarjeta de acceso no tiene el código de empresa');
  await p.screenshot({ path: DIR + 'kit.png', fullPage: true });
  await p.pdf({ path: DIR + 'kit.pdf', format: 'A4', printBackground: true }).catch(() => {});
  await p.click('[data-act="kitCerrar"]');
  paso('puesta en marcha con el avance real y kit: tarjeta de acceso, etiqueta QR y cartel de la obra');
  // ---------- métricas de uso
  await p.click('[data-act="admTab"][data-k="indicadores"]'); await sleep(1000); await p.click('[data-act="inSub"][data-k="uso"]');
  await ver('Semana por semana'); await ver('Personal que no usa la app (1)'); await ver('Nunca usó la app');
  await p.screenshot({ path: DIR + 'metricas.png', fullPage: true });
  paso('métricas de uso por semana y personal sin usar la app');
  // ---------- vista rápida: aprobar un pedido de vale con un toque
  const [op] = await api(`/rest/v1/miembros?empresa_id=eq.${emp.id}&legajo=eq.101&select=id`), [eq] = await api(`/rest/v1/equipos?empresa_id=eq.${emp.id}&select=id`);
  await api('/rest/v1/vales_combustible', { method: 'POST', body: JSON.stringify({ empresa_id: emp.id, numero: 1, codigo: 'ABCDEF', equipo_id: eq.id, litros_max: 60, estado: 'pedido', pedido_por: op.id, motivo: 'Viaje a la obra' }) });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.click('[data-act="admTab"][data-k="resumen"]'); await sleep(800);   // redibuja con el ancho del celular
  await p.click('[data-act="admTab"][data-k="rapido"]'); await ver('Pedido de vale'); await ver('Viaje a la obra');
  await p.screenshot({ path: DIR + 'vista-rapida.png', fullPage: true });
  await p.click('[data-act="rpSi"]'); await ver('Vale aprobado.'); await ver('No hay nada pendiente');
  paso('vista rápida: pedido de vale aprobado con un toque'); await salir();
  // ---------- el operario: su ayuda de bienvenida, y se puede volver a abrir
  await p.click('[data-act="modoLogin"][data-m="operario"]'); await p.fill('#l-slug', slug); await p.fill('#l-leg', '101'); await p.fill('#l-pin', '123456'); await p.click('button[type="submit"]');
  await p.waitForSelector('#priv-ok'); await p.check('#priv-ok'); await p.click('[data-act="aceptarPrivacidad"]');
  await ver('Antes de operar, el checklist'); await p.screenshot({ path: DIR + 'ayuda-operario.png' });
  await p.click('[data-act="ayFin"]'); await p.waitForSelector('[data-act="opNueva"]');
  await p.click('.ayuda-btn'); await ver('Antes de operar, el checklist'); await p.click('[data-act="ayFin"]');
  await salir(); await legajo2();
  paso('ayuda del operario: aparece la primera vez, no vuelve sola y se abre con el botón Ayuda');

  console.log(`\n${ok} pasos bien · errores en la página: ${errores.length ? errores.join(' | ') : 'ninguno'}`);
  if (errores.length) process.exitCode = 1;
  async function legajo2() {   // al volver a entrar, la ayuda no aparece de nuevo
    await p.click('[data-act="modoLogin"][data-m="operario"]'); await p.fill('#l-slug', slug); await p.fill('#l-leg', '101'); await p.fill('#l-pin', '123456'); await p.click('button[type="submit"]');
    await p.waitForSelector('[data-act="opNueva"]'); if (await p.$('[data-act="ayFin"]')) throw new Error('la ayuda volvió a aparecer');
  }
} catch (e) {
  console.log('FALLÓ:', e.message.split('\n')[0]);
  if (process.env.DEPURAR) { const ms = await api(`/rest/v1/marcaciones?select=tipo,cuando,modo,verificada,observacion,miembro:miembros!marcaciones_miembro_id_fkey(nombre),empresa:empresas!inner(slug)&empresa.slug=eq.${slug}&order=cuando`).catch(x => x.message); console.log(JSON.stringify(ms)); } if (errores.length) console.log('errores en la página:', errores.join(' | ')); process.exitCode = 1;
  await p.screenshot({ path: DIR + 'error.png', fullPage: true }).catch(() => {});
} finally {
  try {
    const ms = await api(`/rest/v1/miembros?select=user_id,empresa:empresas!inner(slug)&empresa.slug=eq.${slug}`);
    await api(`/rest/v1/empresas?slug=eq.${slug}`, { method: 'DELETE' });
    for (const id of new Set([duenaId, ...(ms || []).map(m => m.user_id)].filter(Boolean))) await api(`/auth/v1/admin/users/${id}`, { method: 'DELETE' });
    console.log('limpieza: empresa y usuarios de prueba borrados');
  } catch (e) { console.log('limpieza incompleta:', e.message); process.exitCode = 1; }
  await b.close();
}
