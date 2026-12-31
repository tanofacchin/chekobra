// Prueba de punta a punta de las credenciales: emitir, foto de referencia, imprimir, marcar en el reloj con el QR (cámara)
// y con un lector externo (código y número de chip), dar de baja y que deje de servir.
// Crea una empresa nueva con nombre al azar y al final la borra.
//
//   APP_URL=http://localhost:8080/ SUPABASE_URL=https://xxx.supabase.co SUPABASE_SERVICE_KEY=... node e2e/credenciales.mjs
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
const DIR0 = new URL('./capturas/', import.meta.url).pathname; mkdirSync(DIR0, { recursive: true });
const VIDEO = DIR0 + 'cred-qr.y4m';
writeFileSync(VIDEO, Buffer.alloc(0));
const lanzar = () => chromium.launch({ ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {}),
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + VIDEO] });
let b = await lanzar();
let ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, geolocation: OBRA, permissions: ['geolocation', 'camera'], timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block', acceptDownloads: true });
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
let p = await ctx.newPage(); const errores = [];
p.on('pageerror', e => errores.push(e.message + ' @ ' + (e.stack || '').split('\n').slice(1, 3).join(' ').trim()));
p.on('console', m => { if (m.type() === 'error' && !/the server responded with a status of 4\d\d|tile\.openstreetmap|ERR_/.test(m.text())) errores.push(m.text()); });
const ver = (t, timeout = 25000) => p.getByText(t, { exact: false }).first().waitFor({ timeout });
const tab = async k => { await p.click(`[data-act="admTab"][data-k="${k}"]`); await sleep(1200); };
const sub = async k => { await p.click(`[data-act="asVista"][data-k="${k}"]`); await sleep(1500); };
const foto = DIR + 'foto.png';


// Video de la cámara falsa (formato y4m, gris) con el QR de la credencial en el centro.
async function videoConQr(texto) {
  const { createRequire } = await import('node:module'); const { readFileSync } = await import('node:fs'); const qrcode = new Function(readFileSync(new URL('../app/vendor/qrcode-generator-1.4.4.js', import.meta.url), 'utf8') + ';return qrcode;')();
  const q = qrcode(0, 'M'); q.addData(texto); q.make();
  const W = 640, H = 480, n = q.getModuleCount(), cel = 8, lado = n * cel, x0 = (W - lado) >> 1, y0 = (H - lado) >> 1;
  const Y = Buffer.alloc(W * H, 235);
  for (let y = 0; y < lado; y++) for (let x = 0; x < lado; x++) if (q.isDark(Math.floor(y / cel), Math.floor(x / cel))) Y[(y0 + y) * W + x0 + x] = 16;
  const UV = Buffer.alloc((W / 2) * (H / 2) * 2, 128), cuadro = Buffer.concat([Buffer.from('FRAME\n'), Y, UV]);
  writeFileSync(VIDEO, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), cuadro, cuadro]));
}

try {
  await p.goto(APP); await ver('Operario');
  writeFileSync(foto, Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#5a7a8a'; x.fillRect(0, 0, 600, 600); x.fillStyle = '#f0b400'; x.beginPath(); x.arc(300, 260, 120, 0, 7); x.fill(); return c.toDataURL('image/png').split(',')[1]; }), 'base64'));
  duenaId = (await api('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email: correo, password: clave, email_confirm: true }) })).id;
  const salir = async () => { await p.click('[data-act="salir"]'); await ver('Supervisión', 10000); };
  const duena = async () => {
    await p.setViewportSize({ width: 1280, height: 900 }); await p.click('[data-act="modoLogin"][data-m="correo"]');
    await p.fill('#l-mail', correo); await p.fill('#l-pass', clave); await p.click('button[type="submit"]');
  };
  const legajo = async (leg, pin) => {
    await p.setViewportSize({ width: 390, height: 844 }); await p.click('[data-act="modoLogin"][data-m="operario"]');
    await p.fill('#l-slug', slug); await p.fill('#l-leg', leg); await p.fill('#l-pin', pin); await p.click('button[type="submit"]');
    await p.waitForSelector('#priv-ok, [data-act="rlObra"], .rl-cred, #rl-leg', { timeout: 25000 });
    if (await p.$('#priv-ok')) { await p.check('#priv-ok'); await p.click('[data-act="aceptarPrivacidad"]'); }
  };

  // ---------- la dueña crea la empresa, la obra, el personal y un reloj
  await duena();
  await p.waitForSelector('#o-nom'); await p.fill('#o-nom', 'Prueba credenciales'); await p.fill('#o-slug', slug); await p.fill('#o-mi', 'Dueña Prueba'); await p.click('button[type="submit"]');
  await p.waitForSelector('#priv-ok'); await p.check('#priv-ok'); await p.click('[data-act="aceptarPrivacidad"]'); await ver('Puesta en marcha');
  await tab('personal');
  await p.fill('#nueva-obra', 'Ruta 5'); await p.click('[data-act="admObraNueva"]'); await ver('Ruta 5');
  for (const [nom, leg, pin, rol] of [['Ana Personal', '301', '111111', 'personal'], ['Beto Personal', '302', '333333', 'personal'], ['Reloj obrador', 'RELOJ1', '222222', 'reloj']]) {
    await p.click('[data-act="admPerNuevo"]'); await p.fill('#np-nom', nom); await p.fill('#np-leg', leg); await p.fill('#np-pin', pin); await p.selectOption('#np-rol', rol);
    await p.click('[data-act="admPerGuardar"]'); await ver(nom);
  }
  const [emp] = await api(`/rest/v1/empresas?slug=eq.${slug}&select=id`);

  // ---------- credenciales: emitir a todos, foto de referencia, imprimir
  await tab('asistencia'); await sub('credenciales'); await ver('Credenciales para el reloj'); await ver('0 de 2');
  p.once('dialog', d => d.accept()); await p.click('[data-act="crEmitirTodas"]'); await ver('2 credenciales emitidas'); await ver('2 de 2');
  await p.setInputFiles('[data-cr-foto]', foto); await ver('Foto de referencia guardada'); await p.waitForSelector('.cr-foto img');
  await p.screenshot({ path: DIR + 'credenciales-lista.png', fullPage: true });
  paso('emitir credenciales a todos y foto de referencia');
  await p.click('[data-act="crImprimir"]'); await ver('Credenciales para imprimir'); await p.waitForSelector('.cr80 .cr80-qr svg');
  if ((await p.$$('.cr80')).length !== 2) throw new Error('faltan tarjetas para imprimir');
  const t = await p.$eval('.cr80', e => { const r = e.getBoundingClientRect(); return [Math.round(r.width / 96 * 25.4 * 10) / 10, Math.round(r.height / 96 * 25.4 * 10) / 10]; });
  if (Math.abs(t[0] - 85.6) > 0.5 || Math.abs(t[1] - 54) > 0.5) throw new Error('tamaño de tarjeta ' + t);
  await p.screenshot({ path: DIR + 'credenciales-imprimir.png', fullPage: true });
  await p.click('[data-act="crImprimirFin"]');
  paso('tarjetas para imprimir en tamaño CR80 (' + t.join(' × ') + ' mm) con QR');
  const creds = await api(`/rest/v1/credenciales?empresa_id=eq.${emp.id}&estado=eq.activa&select=id,codigo,miembro:miembros!credenciales_miembro_id_fkey(legajo)`);
  const ana = creds.find(c => c.miembro.legajo === '301'), beto = creds.find(c => c.miembro.legajo === '302');
  // Beto tiene el chip grabado (lo simula la prueba: Web NFC no existe en la computadora)
  await api(`/rest/v1/credenciales?id=eq.${beto.id}`, { method: 'PATCH', body: JSON.stringify({ nfc_uid: '04a1b2c3d4e5f6', grabada_en: new Date().toISOString() }) });
  await salir();

  // ---------- reloj: Ana muestra el QR a la cámara (se reinicia el navegador con el video del QR)
  await videoConQr('OPERAPTO-C:' + ana.codigo);
  await legajo('RELOJ1', '222222'); await p.click('[data-act="rlObra"]'); await p.waitForSelector('.rl-cred');
  await ver('Ana Personal', 40000); await p.waitForSelector('.rl-caras img[alt="Foto general"]', { timeout: 20000 }); await p.click('[data-act="rlAceptar"]'); await p.waitForSelector('.rl-res.ok');
  await p.screenshot({ path: DIR + 'credenciales-reloj-qr.png', fullPage: true });
  paso('reloj: marca la entrada de Ana leyendo el QR con la cámara (foto automática)');
  await sleep(4500); await p.waitForSelector('.rl-cred');
  // ---------- lector externo: Beto con el número del chip
  await p.keyboard.type('04:A1:B2:C3:D4:E5:F6'); await p.keyboard.press('Enter');
  await ver('Es tu primera vez', 30000); await p.waitForSelector('.rl-caras.una img', { timeout: 20000 }); await p.keyboard.press('Enter'); await p.waitForSelector('.rl-res.ok');
  if (!(await api(`/rest/v1/miembros?empresa_id=eq.${emp.id}&legajo=eq.302&select=foto_ref`))[0].foto_ref) throw new Error('Beto quedó sin foto general');
  paso('reloj: lector externo con el número del chip (Beto)');
  await sleep(4500); await p.waitForSelector('.rl-cred');
  await p.keyboard.type('0123456789abcdef0123456789abcdef'); await p.keyboard.press('Enter');
  await ver('Credencial no válida', 30000); await p.waitForSelector('.rl-res.bad');
  paso('reloj: una credencial inventada no sirve');
  const marcas = await api(`/rest/v1/marcaciones?empresa_id=eq.${emp.id}&select=tipo,modo,verificada,foto_path`);
  if (marcas.length !== 2 || marcas.some(m => !m.foto_path || m.modo !== 'reloj' || !m.verificada)) throw new Error('marcaciones: ' + JSON.stringify(marcas));
  await sleep(6500); await salir();

  // ---------- la dueña da de baja la de Ana; ya no sirve
  await duena(); await p.waitForSelector('[data-act="admTab"][data-k="asistencia"]');
  await tab('asistencia'); await sub('credenciales'); await ver('Chip grabado');
  await p.click(`[data-act="crBaja"][data-id="${ana.id}"]`); await p.fill('#cr-motivo', 'Perdida'); await p.click('[data-act="crBajaOk"]'); await ver('ya no sirve para marcar'); await ver('1 de 2');
  await tab('auditoria'); await ver('credencial');
  await p.screenshot({ path: DIR + 'credenciales-auditoria.png', fullPage: true });
  await salir();
  await legajo('RELOJ1', '222222'); await p.waitForSelector('.rl-cred');
  await ver('Credencial no válida', 40000);
  paso('dada de baja (perdida): el QR de Ana ya no marca, y queda en la auditoría');

  console.log(`\n${ok} pasos bien · errores en la página: ${errores.length ? errores.join(' | ') : 'ninguno'}`);
  if (errores.length) process.exitCode = 1;
} catch (e) {
  console.log('FALLÓ:', e.message.split('\n')[0]);
  if (errores.length) console.log('errores en la página:', errores.join(' | ')); process.exitCode = 1;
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
