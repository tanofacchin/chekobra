// Prueba en navegador del reloj con credencial: tarjeta → 3 segundos → foto → comparar → aceptar.
// No usa Supabase: el servidor está simulado acá, así que corre sin claves ni datos reales.
//
//   node e2e/reloj-fotos.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { extname, join } from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const RAIZ = new URL('../app/', import.meta.url).pathname, DIR = new URL('./capturas/', import.meta.url).pathname; mkdirSync(DIR, { recursive: true });
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const web = createServer(async (q, r) => { const f = new URL(q.url, 'http://x').pathname; try { const b = await readFile(join(RAIZ, f === '/' ? 'index.html' : f)); r.writeHead(200, { 'Content-Type': TIPOS[extname(f)] || 'text/html' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(ok => web.listen(0, ok));
const APP = `http://localhost:${web.address().port}/`;
const afirmar = (c, m) => { if (!c) throw new Error(m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- servidor simulado
const EMP = '11111111-1111-4111-8111-111111111111', USU = '22222222-2222-4222-8222-222222222222', OBRA = '33333333-3333-4333-8333-333333333333';
const ANA = 'a'.repeat(32), BETO = 'b'.repeat(32), h = c => createHash('sha256').update(c).digest('hex');
const lista = [{ h: h(ANA), u: null, nombre: 'Ana Personal', legajo: '301', f: null }, { h: h(BETO), u: '04a1b2c3d4e5f6', nombre: 'Beto Personal', legajo: '302', f: `${EMP}/sup/ref-beto.jpg` }];
const marcas = [], subidas = []; let sinSenal = false, descargas = 0;
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), exp = Math.floor(Date.now() / 1000) + 86400;
const usuario = { id: USU, aud: 'authenticated', role: 'authenticated', email: 'reloj1@prueba.operarios.invalid' };
const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USU, exp, role: 'authenticated', aud: 'authenticated' })}.${Buffer.from('firma').toString('base64url')}`;
const sesion = { access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: usuario };
let caraJpg = null;
async function servidor(r) {
  const q = r.request(), u = new URL(q.url()), p = u.pathname, C = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  const dar = (o, status = 200) => r.fulfill({ status, headers: C, contentType: 'application/json', body: JSON.stringify(o) });
  if (sinSenal) return r.abort('internetdisconnected');
  if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: C });
  if (p.endsWith('/functions/v1/ingresar')) return dar(sesion);
  if (p.includes('/auth/v1/user')) return dar(usuario);
  if (p.includes('/auth/v1/')) return dar(sesion);
  if (p.endsWith('/rest/v1/miembros')) return dar([{ id: '44444444-4444-4444-8444-444444444444', empresa_id: EMP, rol: 'reloj', nombre: 'Reloj obrador', legajo: 'RELOJ1', empresa: { id: EMP, nombre: 'Constructora Prueba', slug: 'prueba', rubro: 'construccion' } }]);
  if (p.endsWith('/rest/v1/obras')) return dar([{ id: OBRA, nombre: 'Ruta 5' }]);
  if (p.endsWith('/rpc/credenciales_reloj')) return dar(lista);
  if (p.includes('/storage/v1/object/') && q.method() === 'POST') { subidas.push(p.split('/evidencias/')[1]); return dar({ Key: p }); }
  if (p.includes('/storage/v1/object/')) { descargas++; return r.fulfill({ status: 200, headers: C, contentType: 'image/jpeg', body: caraJpg }); }
  if (p.endsWith('/functions/v1/reloj')) {
    const b = q.postDataJSON(), x = lista.find(y => (b.credencial && y.h === h(b.credencial)) || (b.uid && y.u === b.uid));
    marcas.push(b); const referencia = !!(b.ref_path && !x.f); if (referencia) x.f = b.ref_path;
    return dar({ nombre: x.nombre, tipo: 'entrada', cuando: b.cuando || new Date().toISOString(), obra: 'Ruta 5', referencia });
  }
  return dar(/maybeSingle|pgrst\.object/.test(q.headers().accept || '') ? null : []);
}

const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const ctx = await b.newContext({ viewport: { width: 800, height: 1100 }, permissions: ['camera'], serviceWorkers: 'block' });
await ctx.route(/supabase\.co/, servidor); await ctx.route(/fonts\.g/, r => r.abort());
const p = await ctx.newPage(), errores = []; p.on('pageerror', e => errores.push(e.message));
const paso = n => console.log('✔', n), ver = t => p.getByText(t, { exact: false }).first().waitFor({ timeout: 15000 });
const tarjeta = async c => { await p.keyboard.type(c); await p.keyboard.press('Enter'); };
const lista0 = () => p.waitForSelector('#rl-wedge', { state: 'attached', timeout: 12000 }).then(() => p.waitForFunction(() => { const v = document.querySelector('#rl-video'); return v && v.videoWidth; })).then(() => p.evaluate(() => document.querySelector('#rl-wedge').focus()));
try {
  await p.goto(APP);
  caraJpg = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#5a7a8a'; x.fillRect(0, 0, 600, 600); x.fillStyle = '#e8b98a'; x.beginPath(); x.arc(300, 280, 150, 0, 7); x.fill(); return c.toDataURL('image/jpeg').split(',')[1]; }), 'base64');
  await p.fill('#l-slug', 'prueba'); await p.fill('#l-leg', 'RELOJ1'); await p.fill('#l-pin', '222222'); await p.click('button[type="submit"]');
  await p.click('[data-act="rlObra"]'); await lista0();

  // primera vez: foto general
  const t0 = Date.now(); await tarjeta(ANA); await ver('Es tu primera vez'); await p.waitForSelector('.rl-caras.una img');
  afirmar(Date.now() - t0 >= 2800 && Date.now() - t0 < 6500, 'la foto tiene que salir a los 3 segundos: ' + (Date.now() - t0));
  afirmar(!marcas.length && !subidas.length, 'no se manda nada antes de aceptar');
  await p.screenshot({ path: DIR + 'reloj-primera-vez.png' });
  await p.click('[data-act="rlAceptar"]'); await p.waitForSelector('.rl-res.ok');
  afirmar(marcas.length === 1 && marcas[0].ref_path && subidas.includes(marcas[0].ref_path) && subidas.includes(marcas[0].foto_path), 'marca con foto general');
  paso('primera vez: 3 segundos, foto, aceptar y queda como foto general');

  // día a día: dos fotos; el botón físico (Enter) acepta y otra tarjeta no
  await lista0(); await tarjeta(BETO); await ver('Mirá a la cámara'); await p.screenshot({ path: DIR + 'reloj-cuenta.png' });
  await p.waitForFunction(() => document.querySelectorAll('.rl-caras img').length === 2); await p.screenshot({ path: DIR + 'reloj-comparar.png' });
  await tarjeta(ANA); await sleep(700); afirmar(marcas.length === 1 && await p.$('.rl-caras'), 'otra tarjeta no puede aceptar por Beto');
  await p.click('[data-act="rlRepetir"]'); await p.waitForSelector('#rl-video'); await p.waitForFunction(() => document.querySelectorAll('.rl-caras img').length === 2);
  await p.keyboard.press('Enter'); await p.waitForSelector('.rl-res.ok');
  afirmar(marcas.length === 2 && marcas[1].credencial === BETO && !marcas[1].ref_path, 'marca de Beto');
  paso('día a día: compara las dos fotos, repite la foto y acepta con el botón físico');

  // cancelar y credencial inválida
  await lista0(); await tarjeta('0123456789abcdef'.repeat(2)); await ver('Credencial no válida'); await p.click('[data-act="rlListo"]');
  afirmar(marcas.length === 2, 'inválida no marca'); paso('credencial inválida: avisa sin sacar foto');

  // sin aceptar: a los 20 segundos se cancela (se borra lo recordado de hace un minuto recargando)
  await p.reload(); await lista0(); await tarjeta(BETO); await p.waitForSelector('.rl-caras'); await p.getByText('No se tocó Aceptar').waitFor({ timeout: 24000 });
  afirmar(marcas.length === 2, 'sin aceptar no marca'); paso('sin aceptar en 20 segundos: no se marca');

  // sin señal: compara con la copia local y queda en la cola
  await p.reload(); await lista0(); const d = descargas; sinSenal = true; await tarjeta(ANA);
  await p.waitForFunction(() => document.querySelectorAll('.rl-caras img').length === 2); afirmar(descargas === d, 'usa la foto guardada');
  await p.click('[data-act="rlAceptar"]'); await ver('Guardada sin señal'); afirmar(marcas.length === 2, 'todavía no llegó');
  sinSenal = false; await p.evaluate(() => dispatchEvent(new Event('online')));
  for (let i = 0; i < 40 && marcas.length < 3; i++) await sleep(250);
  afirmar(marcas.length === 3 && marcas[2].cuando && marcas[2].credencial === ANA, 'se envía al volver la señal'); paso('sin señal: compara con la foto guardada y se envía al volver la conexión');
  afirmar(!errores.length, 'errores en la página: ' + errores.join(' | '));
  console.log('\nTODO BIEN');
} catch (e) { console.log('FALLÓ:', e.message, errores); process.exitCode = 1; await p.screenshot({ path: DIR + 'error.png' }); }
finally { await b.close(); web.close(); }
