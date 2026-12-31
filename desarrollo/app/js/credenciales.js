// Credenciales de asistencia: una tarjeta por persona con chip NFC y QR impreso, para marcar en el reloj del obrador sin legajo ni PIN.
// - La supervisión emite la credencial (un código al azar, sin datos personales), la graba en el chip desde un Android con NFC y la imprime.
// - Si se pierde: se da de baja (deja de servir al instante) y se emite otra.
// - Cada marcación con credencial lleva foto; la foto de referencia de la tarjeta sirve para comparar.
import { $, esc, fFecha, toast, msgError, comprimir, uuid, normal } from './util.js';
import { sb } from './datos.js';
import { S, render } from './estado.js';
import { qrSvg } from './etiquetas.js';

const P = () => S.adm, E = () => S.m.empresa_id;
const C = () => (P().cr ||= { lista: null, fotos: {}, sel: new Set(), busca: '', grabar: null, baja: null, imprimir: false, ocupado: false });
export const contenidoQr = codigo => `OPERAPTO-C:${codigo}`;
const ROL = { operario: 'Operario', mecanico: 'Mecánico', personal: 'Personal de obra', supervisor: 'Supervisor', admin: 'Administración' };
const hayNfc = () => 'NDEFReader' in window;
const personas = () => P().d.miembros.filter(m => m.activo && m.user_id && !['dueno', 'reloj'].includes(m.rol));

export async function cargarCredenciales() {
  const c = C();
  const [cr, mf] = await Promise.all([
    sb.from('credenciales').select('id, miembro_id, codigo, nfc_uid, grabada_en, estado, baja_motivo, baja_en, emitida_en').eq('empresa_id', E()).order('emitida_en', { ascending: false }),
    sb.from('miembros').select('id, foto_ref').eq('empresa_id', E()).not('foto_ref', 'is', null)]);
  if (cr.error) { toast(msgError(cr.error)); c.lista = []; return render(); }
  c.lista = cr.data; c.refs = Object.fromEntries((mf.data || []).map(m => [m.id, m.foto_ref]));
  const paths = Object.values(c.refs).filter(p => !c.fotos[p]);
  if (paths.length) { const { data } = await sb.storage.from('evidencias').createSignedUrls(paths, 3600); (data || []).forEach(x => { if (x.signedUrl) c.fotos[x.path] = x.signedUrl; }); }
  render();
}
const activa = id => (C().lista || []).find(x => x.miembro_id === id && x.estado === 'activa');

export function vCredenciales(una) {
  const c = C();
  if (!c.lista) { una('cred', cargarCredenciales); return '<p class="muted">Cargando…</p>'; }
  if (c.grabar) return vGrabar();
  const gente = personas(), conCred = gente.filter(m => activa(m.id)), q = normal(c.busca);
  const sinGrabar = conCred.filter(m => !activa(m.id).grabada_en).length, sinFoto = gente.filter(m => !c.refs[m.id]).length;
  const filas = gente.filter(m => !q || normal(m.nombre + ' ' + (m.legajo || '')).includes(q)).map(m => {
    const k = activa(m.id), foto = c.refs[m.id] && c.fotos[c.refs[m.id]];
    const bajas = c.lista.filter(x => x.miembro_id === m.id && x.estado === 'baja').length;
    return `<div class="att cr-fila"><input type="checkbox" class="cr-sel" data-act="crSel" data-id="${m.id}" ${c.sel.has(m.id) ? 'checked' : ''} ${k ? '' : 'disabled'} aria-label="Elegir para imprimir">
      <label class="cr-foto" title="Foto de referencia">${foto ? `<img src="${esc(foto)}" alt="">` : '<span>+ Foto</span>'}<input type="file" accept="image/*" capture="user" class="vh" data-cr-foto="${m.id}"></label>
      <div><div class="t">${esc(m.nombre)} <span class="small muted">${esc(m.legajo || '')} · ${esc(ROL[m.rol] || m.rol)}</span></div>
        <div class="s">${k ? `Emitida el ${fFecha(k.emitida_en)} · ${k.grabada_en ? `<span class="chip ok">Chip grabado</span>` : '<span class="chip warn">Sin chip (solo QR)</span>'}` : '<span class="muted">Sin credencial</span>'}${bajas ? ` · ${bajas} dada${bajas === 1 ? '' : 's'} de baja` : ''}</div>
        ${c.baja === k?.id ? `<div class="row"><input class="inp" id="cr-motivo" placeholder="Motivo: perdida, robada, se fue…" data-vivo><button class="btn sm danger" data-act="crBajaOk" data-id="${k.id}">Dar de baja</button><button class="btn sm ghost" data-act="crBaja">Cancelar</button></div>` : ''}</div>
      <div class="row">${k ? `${hayNfc() ? `<button class="btn sm" data-act="crGrabar" data-id="${m.id}">${k.grabada_en ? 'Grabar otro chip' : 'Grabar chip'}</button>` : ''}
          <button class="btn sm ghost" data-act="crBaja" data-id="${k.id}">Baja</button><button class="btn sm ghost" data-act="crEmitir" data-id="${m.id}" data-r="1">Reemplazar</button>`
        : `<button class="btn sm dark" data-act="crEmitir" data-id="${m.id}">Emitir</button>`}</div></div>`;
  }).join('');
  return `<section class="card"><div class="row" style="justify-content:space-between"><div><h2>Credenciales para el reloj</h2>
      <p class="small muted">Una tarjeta por persona, con chip NFC y QR. En el reloj del obrador se apoya la tarjeta (o se muestra el QR) y se marca sin legajo ni PIN; se saca la foto y la persona acepta. Si no tiene foto general, se la saca el reloj la primera vez: conviene que haya un encargado presente.</p></div>
      <div class="row"><button class="btn sm" data-act="crEmitirTodas" ${gente.length > conCred.length ? '' : 'disabled'}>Emitir a todos los que faltan (${gente.length - conCred.length})</button>
        <button class="btn sm primary" data-act="crImprimir" ${conCred.length ? '' : 'disabled'}>Imprimir ${c.sel.size ? `${c.sel.size} elegida${c.sel.size === 1 ? '' : 's'}` : 'todas'}</button></div></div>
    <div class="kpis"><div class="kpi"><b>${conCred.length} de ${gente.length}</b><span>Con credencial</span></div><div class="kpi"><b>${sinGrabar}</b><span>Sin chip grabado (marcan con el QR)</span></div><div class="kpi"><b>${sinFoto}</b><span>Sin foto general (la saca el reloj la primera vez)</span></div></div>
    ${hayNfc() ? '' : '<div class="infobox small">Para grabar los chips abrí esta pantalla en un Android con NFC y Chrome. Desde acá podés emitir e imprimir: el QR ya sirve para marcar.</div>'}
    <div class="filters"><label>Buscar<input class="inp" data-cr="busca" value="${esc(c.busca)}" placeholder="Nombre o legajo" data-vivo></label></div>
    <div class="cr-lista">${filas || '<p class="muted">No hay personas activas para emitir credenciales.</p>'}</div>
    <p class="small muted">Tarjetas: NTAG213 o NTAG215 tamaño CR80 (85,6 × 54 mm), imprimibles o con un sticker. Una credencial dada de baja deja de funcionar al instante en todos los relojes. Si reemplazás una credencial, el chip viejo ya no sirve (queda bloqueado contra escritura): usá un chip nuevo.</p></section>`;
}

/* ------------------------------------------------------------ grabar el chip (Web NFC, Android) */
function vGrabar() {
  const g = C().grabar;
  return `<section class="card cr-grabar"><p class="eyebrow">Grabar chip</p><h2>${esc(g.nombre)}</h2>
    ${g.estado === 'ok' ? `<div class="okbox">Chip grabado${g.bloqueado ? ' y bloqueado contra escritura' : ''}. Ya puede marcar en el reloj.</div><div class="row"><button class="btn primary" data-act="crGrabarFin">Listo</button></div>`
      : `<div class="cr-nfc ${g.estado === 'esperando' ? 'activo' : ''}" aria-live="polite">${g.estado === 'esperando' ? 'Apoyá la tarjeta en la parte de atrás del teléfono y no la muevas…' : 'Tené la tarjeta en blanco a mano.'}</div>
        <label class="check"><input type="checkbox" data-act="crBloq" ${g.bloquear ? 'checked' : ''}><span>Bloquear el chip contra escritura después de grabarlo (recomendado: nadie puede cambiarlo ni copiarle otro código encima). No se puede deshacer.</span></label>
        ${g.err ? `<p class="err" role="alert">${esc(g.err)}</p>` : ''}
        <div class="row"><button class="btn" data-act="crGrabarFin">Cancelar</button><button class="btn primary" data-act="crGrabarYa" ${g.estado === 'esperando' ? 'disabled' : ''}>${g.estado === 'esperando' ? 'Esperando la tarjeta…' : 'Grabar'}</button></div>`}</section>`;
}
async function grabar() {
  const g = C().grabar; if (!g) return;
  g.err = ''; g.estado = 'esperando'; render();
  const ctl = new AbortController(); g.ctl = ctl;
  try {
    const nfc = new window.NDEFReader();
    // Primero se lee la tarjeta para tener su número de serie; después se escribe el código y (si se eligió) se bloquea.
    const uid = await new Promise((ok, no) => { nfc.onreading = ev => ok(ev.serialNumber || ''); nfc.onreadingerror = () => no(new Error('No se pudo leer la tarjeta. Apoyala de nuevo, quieta.')); nfc.scan({ signal: ctl.signal }).catch(no); });
    await nfc.write({ records: [{ recordType: 'text', lang: 'es', data: contenidoQr(g.codigo) }] }, { overwrite: true, signal: ctl.signal });
    if (g.bloquear) await nfc.makeReadOnly({ signal: ctl.signal });
    ctl.abort();
    const { error } = await sb.rpc('registrar_grabado', { p_id: g.id, p_uid: uid || null });
    if (error) throw error;
    g.estado = 'ok'; g.bloqueado = g.bloquear; C().lista = null; render();
  } catch (e) {
    ctl.abort(); if (!C().grabar) return;
    g.estado = ''; g.err = e && e.name === 'NotAllowedError' ? 'Hay que permitir el NFC (y tenerlo prendido en el teléfono).' : e && e.name === 'NotSupportedError' ? 'Esta tarjeta no sirve (¿ya está bloqueada?). Probá con una tarjeta NTAG213/215 en blanco.' : (e && e.name === 'AbortError') ? '' : msgError(e);
    render();
  }
}

/* ------------------------------------------------------------ tarjetas para imprimir (CR80) */
export function vImprimir() {
  const c = C(), emp = S.m.empresa, gente = personas().filter(m => activa(m.id) && (!c.sel.size || c.sel.has(m.id)));
  const tarjetas = gente.map(m => { const k = activa(m.id), foto = c.refs[m.id] && c.fotos[c.refs[m.id]];
    return `<div class="cr80"><div class="cr80-cab"><span class="etq-marca">Operapto</span><span>${esc(emp.nombre)}</span></div>
      <div class="cr80-cuerpo"><div class="cr80-foto">${foto ? `<img src="${esc(foto)}" alt="">` : ''}</div>
        <div class="cr80-datos"><b>${esc(m.nombre)}</b><span>Legajo ${esc(m.legajo || '—')}</span><span>${esc(ROL[m.rol] || '')}</span></div>
        <div class="cr80-qr">${qrSvg(contenidoQr(k.codigo))}</div></div>
      <div class="cr80-pie">Apoyá la tarjeta en el reloj del obrador o mostrá el QR. Es personal: si la perdés, avisá.</div></div>`; }).join('');
  return `<main class="wrap wide"><div class="no-print"><div class="row" style="justify-content:space-between"><div><h1>Credenciales para imprimir</h1>
      <p class="muted">Tamaño tarjeta (85,6 × 54 mm), con líneas de corte. Imprimí al 100 % (sin "ajustar a la página") en cartulina o papel autoadhesivo para pegar sobre la tarjeta NFC.</p></div>
      <div class="row"><button class="btn" data-act="crImprimirFin">Volver</button><button class="btn primary" data-act="crImprimirYa">Imprimir</button></div></div>
      ${gente.some(m => !c.refs[m.id]) ? '<div class="warnbox small">Algunas personas no tienen foto de referencia: la tarjeta sale sin foto.</div>' : ''}</div>
    <div class="cr80s">${tarjetas}</div></main>`;
}

/* ------------------------------------------------------------ acciones */
async function emitir(ids, reemplazo) {
  const c = C(); if (c.ocupado) return; c.ocupado = true;
  let n = 0;
  try { for (const id of ids) { const { error } = await sb.rpc('emitir_credencial', { p_miembro: id }); if (error) throw error; n++; } }
  catch (e) { toast(msgError(e)); }
  c.ocupado = false; c.lista = null;
  if (n) toast(reemplazo ? 'Credencial reemplazada: la anterior ya no sirve.' : n === 1 ? 'Credencial emitida.' : `${n} credenciales emitidas.`);
  await cargarCredenciales();
}
async function subirFoto(input) {
  const id = input.dataset.crFoto, f = input.files && input.files[0]; if (!f) return;
  try {
    const blob = await comprimir(f, 600, 0.8), path = `${E()}/${S.user.id}/ref-${id}-${uuid()}.jpg`;
    const up = await sb.storage.from('evidencias').upload(path, blob, { contentType: 'image/jpeg', upsert: false }); if (up.error) throw up.error;
    const { error } = await sb.rpc('foto_referencia', { p_miembro: id, p_path: path }); if (error) throw error;
    toast('Foto de referencia guardada.'); await cargarCredenciales();
  } catch (e) { toast(msgError(e)); }
}
document.addEventListener('change', e => { const t = e.target; if (t && t.dataset && t.dataset.crFoto) subirFoto(t); });

export const A = {
  crSel: b => { const s = C().sel; s.has(b.dataset.id) ? s.delete(b.dataset.id) : s.add(b.dataset.id); render(); },
  crEmitir: b => { if (b.dataset.r && !confirm('¿Reemplazar la credencial? La tarjeta actual deja de servir y hay que entregar una nueva.')) return; emitir([b.dataset.id], !!b.dataset.r); },
  crEmitirTodas: () => { const ids = personas().filter(m => !activa(m.id)).map(m => m.id); if (ids.length && confirm(`¿Emitir ${ids.length} credencial${ids.length === 1 ? '' : 'es'}?`)) emitir(ids); },
  crBaja: b => { C().baja = b.dataset.id || null; render(); setTimeout(() => { const i = $('#cr-motivo'); i && i.focus(); }, 30); },
  crBajaOk: async b => {
    const motivo = ($('#cr-motivo') || {}).value || '';
    const { error } = await sb.rpc('baja_credencial', { p_id: b.dataset.id, p_motivo: motivo });
    if (error) return toast(msgError(error));
    C().baja = null; toast('Credencial dada de baja: ya no sirve para marcar.'); await cargarCredenciales();
  },
  crGrabar: b => { const m = P().d.miembros.find(x => x.id === b.dataset.id), k = activa(b.dataset.id); if (!m || !k) return; C().grabar = { id: k.id, codigo: k.codigo, nombre: m.nombre, bloquear: true, estado: '', err: '' }; render(); },
  crGrabarYa: () => grabar(),
  crBloq: () => { const g = C().grabar; if (g) { g.bloquear = !g.bloquear; render(); } },
  crGrabarFin: () => { const g = C().grabar; if (g && g.ctl) g.ctl.abort(); C().grabar = null; if (!C().lista) cargarCredenciales(); render(); },
  crImprimir: () => { C().imprimir = true; render(); scrollTo(0, 0); },
  crImprimirFin: () => { C().imprimir = false; render(); },
  crImprimirYa: () => print(),
};
export function alEscribir(el, v) { if (el.dataset.cr) { C()[el.dataset.cr] = v; render(); return true; } return false; }
export const imprimiendo = () => !!(S.adm && S.adm.cr && S.adm.cr.imprimir);
