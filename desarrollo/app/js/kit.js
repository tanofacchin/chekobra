// Kit de arranque de un cliente nuevo: la puesta en marcha paso a paso (con lo que ya está hecho)
// y todo lo que se imprime en una sola hoja: tarjetas de acceso del personal, etiquetas QR de los equipos y carteles de las obras.
import { esc, toast, msgError, ls } from './util.js';
import { sb } from './datos.js';
import { S, render, esAdmin } from './estado.js';
import { qrSvg, urlEquipo } from './etiquetas.js';
import { urlMarcar, A as TjA } from './tarjetero.js';

const T = () => S.adm;
const urlApp = () => `${location.origin}${location.pathname.replace(/index\.html$/, '')}`;
const ROL = { operario: 'Operario', mecanico: 'Mecánico', personal: 'Personal de obra', supervisor: 'Supervisor', reloj: 'Reloj del obrador' };
const kOcultar = () => 'co_kit_oculto_' + S.m.empresa_id;

// Pasos de la puesta en marcha, con lo que ya está hecho según los datos de la empresa.
export function pasos() {
  const d = T().d, obras = d.obras.filter(o => o.activa), eqs = d.equipos.filter(e => e.activo);
  const gente = d.miembros.filter(m => m.activo && ['operario', 'mecanico', 'personal'].includes(m.rol));
  const entraron = gente.filter(m => d.consent[m.id]).length;
  return [
    { k: 'obras', t: 'Cargar las obras o bases', ok: obras.length > 0, ir: ['admTab', 'personal'], s: `${obras.length} cargada${obras.length === 1 ? '' : 's'}` },
    { k: 'ubic', t: 'Marcar la ubicación de cada obra', ok: obras.length > 0 && obras.every(o => o.lat != null), ir: ['asIrAjustes'], s: `${obras.filter(o => o.lat != null).length} de ${obras.length} con ubicación (para el tarjetero y el GPS del checklist)` },
    { k: 'equipos', t: 'Cargar los equipos', ok: eqs.length > 0, ir: ['admTab', 'equipos'], s: `${eqs.length} equipo${eqs.length === 1 ? '' : 's'} · se puede importar todo desde Excel` },
    { k: 'comb', t: 'Tanque y consumo de cada equipo', ok: eqs.length > 0 && eqs.every(e => e.capacidad_tanque && e.consumo_referencia), ir: ['admTab', 'equipos'], s: `${eqs.filter(e => e.capacidad_tanque && e.consumo_referencia).length} de ${eqs.length} (para controlar el combustible)` },
    { k: 'gente', t: 'Dar de alta al personal', ok: gente.length > 0, ir: ['admTab', 'personal'], s: `${gente.length} persona${gente.length === 1 ? '' : 's'} con legajo y PIN` },
    { k: 'venc', t: 'Cargar vencimientos (seguros, VTV, licencias, certificaciones)', ok: d.docs.length > 0, ir: ['admTab', 'mantenimiento'], s: `${d.docs.length} cargado${d.docs.length === 1 ? '' : 's'}` },
    { k: 'serv', t: 'Programar los services', ok: (d.services || []).length > 0, ir: ['admTab', 'mantenimiento'], s: `${(d.services || []).length} plan${(d.services || []).length === 1 ? '' : 'es'}` },
    { k: 'imp', t: 'Imprimir el kit: tarjetas de acceso, etiquetas QR y carteles', ok: !!ls.get('co_kit_impreso_' + S.m.empresa_id, false), ir: ['kitAbrir'], s: 'Pegá las etiquetas en los equipos y los carteles en los obradores' },
    { k: 'entraron', t: 'Que el personal entre por primera vez', ok: gente.length > 0 && entraron === gente.length, ir: ['admTab', 'personal'], s: `${entraron} de ${gente.length} ya entraron a la app` },
  ];
}

// Tarjeta del resumen: se muestra mientras falte algo (y se puede ocultar).
export function vPuestaEnMarcha() {
  if (!esAdmin() || ls.get(kOcultar(), false)) return '';
  const ps = pasos(), hechos = ps.filter(p => p.ok).length;
  if (hechos === ps.length) return '';
  // Una empresa que ya está en marcha (casi todo hecho y el personal usando la app) no necesita la guía.
  if (hechos >= ps.length - 2 && ps.find(p => p.k === 'entraron').ok) return '';
  const btn = p => p.ir[0] === 'admTab' ? `data-act="admTab" data-k="${p.ir[1]}"` : `data-act="${p.ir[0]}"`;
  return `<section class="card kit-card"><div class="row" style="justify-content:space-between"><div><h2>Puesta en marcha</h2><p class="small muted">${hechos} de ${ps.length} pasos listos.</p></div>
      <div class="row"><button class="btn sm dark" data-act="kitAbrir">Kit para imprimir</button><button class="btn sm ghost" data-act="kitOcultar">Ocultar</button></div></div>
    <span class="nivel"><span style="width:${Math.round(100 * hechos / ps.length)}%"></span></span>
    <ol class="kit-pasos">${ps.map(p => `<li class="${p.ok ? 'hecho' : ''}"><span class="kit-tilde" aria-hidden="true">${p.ok ? '✓' : ''}</span><div><b>${esc(p.t)}</b><div class="small muted">${esc(p.s)}</div></div>
      ${p.ok ? '' : `<button class="btn sm" ${btn(p)}>Hacer</button>`}</li>`).join('')}</ol>
    ${esAdmin() ? '<p class="small">¿Muchos equipos o personas? <button class="linkbtn" data-act="impAbrir">Importar todo desde Excel</button></p>' : ''}</section>`;
}

/* ------------------------------------------------------------ kit para imprimir */
export function vKit() {
  const k = T().kit, d = T().d, emp = S.m.empresa;
  const gente = d.miembros.filter(m => m.activo && m.legajo && m.rol !== 'dueno' && m.rol !== 'admin');
  const eqs = d.equipos.filter(e => e.activo), obras = d.obras.filter(o => o.activa);
  const tarjetas = gente.map(m => `<div class="acceso"><div class="acc-cab"><span class="etq-marca">Operapto</span><span class="small">${esc(emp.nombre)}</span></div>
      <div class="acc-cuerpo"><div class="acc-qr">${qrSvg(urlApp())}</div><dl><dt>Nombre</dt><dd data-t="Nombre" style="grid-column:1/-1"><b>${esc(m.nombre)}</b></dd><dt>Código de empresa</dt><dd data-t="Código de empresa" class="mono"><b>${esc(emp.slug)}</b></dd>
        <dt>Legajo</dt><dd data-t="Legajo" class="mono"><b>${esc(m.legajo)}</b></dd><dt>PIN</dt><dd data-t="PIN" class="acc-pin" style="grid-column:1/-1">__ __ __ __ __ __</dd></dl></div>
      <ol class="acc-pasos"><li>Escaneá el QR o abrí <b>${esc(urlApp().replace(/^https?:\/\//, ''))}</b> e instalá la app.</li><li>Entrá como <b>Operario</b> con estos datos.</li>
        <li>${m.rol === 'personal' ? 'Al llegar y al irte: <b>Marcar entrada / salida</b>.' : m.rol === 'reloj' ? 'Elegí la obra y dejá el teléfono a la vista.' : m.rol === 'mecanico' ? 'Ahí ves tus órdenes de trabajo.' : 'Antes de operar: <b>Iniciar jornada</b>.'}</li></ol>
      <p class="acc-pie">${esc(ROL[m.rol] || m.rol)} · El PIN es personal: no lo compartas.</p></div>`).join('');
  const etiquetas = eqs.map(e => `<div class="etiqueta"><div class="etq-qr">${qrSvg(urlEquipo(e.id))}</div><div class="etq-txt"><span class="etq-marca">Operapto</span><b class="etq-cod">${esc(e.codigo)}</b>
      <span class="etq-nom">${esc(e.nombre)}</span><span class="etq-ins">Escaneá antes de operar</span><span class="etq-emp">${esc(emp.nombre)}</span></div></div>`).join('');
  const carteles = obras.map(o => k.tokens && k.tokens[o.id] ? `<div class="cartel kit-pag"><span class="etq-marca">Operapto · Tarjetero</span><h1>${esc(o.nombre)}</h1><div class="cartel-qr">${qrSvg(urlMarcar(k.tokens[o.id]))}</div>
      <p class="cartel-ins">Al llegar y al irte, escaneá este código con la cámara del celular y marcá tu entrada o salida.</p><p class="small">${esc(emp.nombre)}</p></div>` : '').join('');
  const sec = (id, tit, n) => `<label class="check"><input type="checkbox" data-kit="${id}" ${k[id] ? 'checked' : ''}><span>${tit} (${n})</span></label>`;
  return `<main class="wrap wide kit-pag-wrap"><div class="no-print"><div class="row" style="justify-content:space-between"><div><h1>Kit de arranque</h1>
      <p class="muted">Todo lo que se imprime para empezar. Elegí qué incluir e imprimí (mejor en A4; las etiquetas, en papel autoadhesivo).</p></div>
      <div class="row"><button class="btn" data-act="kitCerrar">Volver</button><button class="btn primary" data-act="kitImprimir">Imprimir</button></div></div>
      <section class="card"><div class="kit-opciones">${sec('guia', 'Guía de puesta en marcha', 1)}${sec('acceso', 'Tarjetas de acceso del personal', gente.length)}${sec('etq', 'Etiquetas QR de los equipos', eqs.length)}${sec('cart', 'Carteles del tarjetero para las obras', obras.length)}</div>
        <p class="small muted">Las tarjetas llevan el PIN en blanco: Operapto no lo guarda a la vista. Escribilo a mano al entregarla, o usá la lista de PIN que bajaste al importar.</p>
        <div class="row"><button class="btn sm ghost" data-act="impModelo">Planilla de carga en Excel</button></div></section></div>
    ${k.guia ? `<section class="kit-sec guia"><span class="etq-marca">Operapto</span><h1>Puesta en marcha · ${esc(emp.nombre)}</h1>
      <ol class="kit-pasos imp">${pasos().map(p => `<li class="${p.ok ? 'hecho' : ''}"><span class="kit-tilde">${p.ok ? '✓' : ''}</span><div><b>${esc(p.t)}</b><div class="small">${esc(p.s)}</div></div></li>`).join('')}</ol>
      <h2>Para cada persona</h2><ul><li>Su tarjeta de acceso y su PIN (en mano, no por mensaje).</li><li>5 minutos de práctica: un checklist completo con su equipo, y marcar entrada y salida.</li><li>Qué pasa si marca una falla crítica: el equipo queda bloqueado hasta que lo libere el supervisor.</li></ul>
      <h2>En cada equipo y obra</h2><ul><li>La etiqueta QR pegada cerca del asiento del operador.</li><li>El cartel del tarjetero en el obrador, a la altura de la vista.</li></ul>
      <p class="small">Código de empresa: <b class="mono">${esc(emp.slug)}</b> · App: ${esc(urlApp())}</p></section>` : ''}
    ${k.acceso && tarjetas ? `<section class="kit-sec"><h2 class="no-print">Tarjetas de acceso</h2><div class="accesos">${tarjetas}</div></section>` : ''}
    ${k.etq && etiquetas ? `<section class="kit-sec"><h2 class="no-print">Etiquetas QR de los equipos</h2><div class="etiquetas">${etiquetas}</div></section>` : ''}
    ${k.cart ? (k.tokens ? `<section class="kit-sec"><h2 class="no-print">Carteles del tarjetero</h2>${carteles || '<p class="muted">No hay obras activas.</p>'}</section>` : '<p class="muted no-print">Preparando los carteles…</p>') : ''}</main>`;
}

async function tokens() {
  const k = T().kit, obras = T().d.obras.filter(o => o.activa), t = {};
  for (const o of obras) { const { data, error } = await sb.rpc('qr_de_obra', { p_obra: o.id, p_renovar: false }); if (error) { toast(msgError(error)); break; } t[o.id] = data; }
  if (T().kit === k) { k.tokens = t; render(); }
}
export const A = {
  kitAbrir: () => { const a = T(); a.kit = { guia: true, acceso: true, etq: true, cart: true, tokens: null }; render(); scrollTo(0, 0); tokens(); },
  kitCerrar: () => { T().kit = null; render(); },
  kitImprimir: () => { ls.set('co_kit_impreso_' + S.m.empresa_id, true); print(); },
  kitOcultar: () => { ls.set(kOcultar(), true); render(); toast('Listo. El kit sigue en Personal y obras.'); },
  asIrAjustes: () => { T().tab = 'asistencia'; TjA.asVista({ dataset: { k: 'ajustes' } }); },
};
export function alEscribir(el, v) { const k = T() && T().kit; if (el.dataset.kit && k) { k[el.dataset.kit] = v; render(); return true; } return false; }
