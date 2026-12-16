// Alquiler de máquinas entre empresas que usan Operapto.
// La dueña ofrece la máquina con el código de empresa del cliente; el cliente la acepta. Mientras dura, la máquina aparece
// en la cuenta del cliente, la dueña ve todo lo de su máquina y decide si el cliente puede liberarla cuando se bloquea.
import { esc, fFecha, fHora, fNum, unidad, dayKey, toast, msgError } from './util.js';
import { sb } from './datos.js';
import { S, render, esAdmin, esGestor } from './estado.js';

const T = () => S.adm;
const E = () => S.m.empresa_id;
const fPeso = v => v == null ? '—' : '$ ' + Number(v).toLocaleString('es-AR', { maximumFractionDigits: 0 });
const ESTADO = { ofrecido: ['Esperando respuesta', 'warn'], activo: ['En curso', 'ok'], terminado: ['Terminado', 'plain'], rechazado: ['Rechazado', 'bad'], cancelado: ['Cancelado', 'plain'] };

// Para mostrar de qué empresa es un registro hecho con una máquina alquilada.
export function otraEmpresa(equipoId, empresaRegistro) {
  if (!empresaRegistro || empresaRegistro === E()) return '';
  const al = (T().d.alquileres || []).find(x => x.equipo_id === equipoId && (x.empresa_cliente === empresaRegistro || x.empresa_duena === empresaRegistro));
  return al ? (al.empresa_cliente === empresaRegistro ? al.nombre_cliente : al.nombre_duena) : 'otra empresa';
}
export const chipOtra = (equipoId, emp) => { const n = otraEmpresa(equipoId, emp); return n ? ` <span class="chip plain">${esc(n)}</span>` : ''; };
// Alquiler activo de un equipo propio (para marcarlo en la lista de equipos).
export const alquilerDe = equipoId => (T().d.alquileres || []).find(x => x.equipo_id === equipoId && x.estado === 'activo' && x.empresa_duena === E());

// Avisos para el resumen: ofertas para responder y máquinas alquiladas bloqueadas.
export function alertas() {
  const d = T().d, out = [];
  (d.alquileres || []).filter(x => x.estado === 'ofrecido' && x.empresa_cliente === E()).forEach(x => out.push(['warn', `${x.nombre_duena} te ofrece alquilar ${x.equipo ? x.equipo.codigo : x.equipo_codigo || 'una máquina'}`,
    `Desde el ${fFecha(x.desde + 'T12:00:00')}${x.tarifa_hora != null ? ` · ${fPeso(x.tarifa_hora)}/h` : ''}${x.tarifa_dia != null ? ` · ${fPeso(x.tarifa_dia)}/día` : ''}`, '<button class="btn sm" data-act="alIr">Ver</button>']));
  (d.alquiladas || []).filter(e => e.estado === 'bloqueado').forEach(e => { const al = (d.alquileres || []).find(x => x.equipo_id === e.id && x.estado === 'activo');
    out.push(['bad', `${e.codigo} bloqueado (alquilado de ${al ? al.nombre_duena : 'otra empresa'})`, `${e.motivo_bloqueo || 'Falla crítica'}${al && al.cliente_libera ? ' · podés liberarlo vos' : ' · lo libera la empresa dueña'}`, '<button class="btn sm" data-act="alIr">Ver</button>']); });
  return out;
}

export function vAlquileres() {
  const a = T(), d = a.d, adm = esAdmin(), f = a.alqForm, lista = d.alquileres || [];
  const ofrecidos = lista.filter(x => x.estado === 'ofrecido'), activos = lista.filter(x => x.estado === 'activo'), viejos = lista.filter(x => !['ofrecido', 'activo'].includes(x.estado)).slice(0, 15);
  const libres = d.equipos.filter(e => e.activo && !lista.some(x => x.equipo_id === e.id && ['ofrecido', 'activo'].includes(x.estado)));
  const resumen = x => { const r = (a.alqRes || {})[x.id]; if (!r) return '';
    const u = unidad(x.equipo && x.equipo.medidor);
    return `<div class="alq-res"><div><b>${fNum(r.uso)} ${u}</b><span>Uso</span></div><div><b>${r.dias}</b><span>Días con uso (de ${r.dias_calendario})</span></div>
      <div><b>${r.jornadas}</b><span>Checklists${r.jornadas_duena ? ` (${r.jornadas_duena} de operarios de ${esc(x.nombre_duena)})` : ''}</span></div>
      <div><b>${r.fallas}</b><span>Fallas${r.criticas ? ` · ${r.criticas} críticas` : ''}${r.bloqueos ? ` · ${r.bloqueos} bloqueos` : ''}</span></div>
      <div><b>${fNum(r.litros)} L</b><span>Combustible</span></div><div><b>${fPeso(r.a_cobrar)}</b><span>${x.empresa_duena === E() ? 'A cobrar' : 'A pagar'} (estimado)</span></div></div>
      <p class="small muted">Medidor al empezar ${fNum(r.med_inicio)} ${u} · ${x.estado === 'activo' ? 'hoy' : 'al terminar'} ${fNum(r.med_actual)} ${u}.</p>`; };
  const fila = x => { const soyDuena = x.empresa_duena === E(), [et, ec] = ESTADO[x.estado], e = x.equipo || (x.equipo_codigo ? { codigo: x.equipo_codigo, nombre: x.equipo_nombre } : null);
    const otra = soyDuena ? x.nombre_cliente : x.nombre_duena, abierto = (a.alqRes || {})[x.id];
    return `<div class="alq"><div class="alq-cab"><div><b>${esc(e ? `${e.codigo} · ${e.nombre}` : 'Máquina')}</b> <span class="chip ${ec}">${et}</span>
        <div class="small">${soyDuena ? `Alquilada a <b>${esc(otra)}</b>` : `Alquilada de <b>${esc(otra)}</b>`} · desde ${fFecha(x.desde + 'T12:00:00')}${x.hasta ? ` hasta ${fFecha(x.hasta + 'T12:00:00')}` : ''}${x.terminado_en ? ` · terminó el ${fFecha(x.terminado_en)}` : ''}</div>
        <div class="small muted">${x.tarifa_hora != null ? `${fPeso(x.tarifa_hora)} por hora` : ''}${x.tarifa_hora != null && x.tarifa_dia != null ? ' · ' : ''}${x.tarifa_dia != null ? `${fPeso(x.tarifa_dia)} por día` : ''}${x.tarifa_hora == null && x.tarifa_dia == null ? 'Sin tarifa' : ''}
          · ${x.con_operador ? 'con operador' : 'sin operador'} · ${x.cliente_libera ? 'el cliente puede liberarla' : 'si se bloquea, la libera la dueña'}${x.notas ? ` · ${esc(x.notas)}` : ''}</div>
        ${!soyDuena && x.estado === 'activo' && e && e.estado === 'bloqueado' ? `<div class="badbox small"><b>Bloqueada:</b> ${esc(e.motivo_bloqueo || 'falla crítica')}.</div>` : ''}</div>
      <div class="row">${x.estado === 'ofrecido' && !soyDuena && adm ? `<button class="btn sm primary" data-act="alResponder" data-id="${x.id}" data-k="1">Aceptar</button><button class="btn sm ghost" data-act="alResponder" data-id="${x.id}" data-k="0">Rechazar</button>` : ''}
        ${x.estado === 'ofrecido' && soyDuena && adm ? `<button class="btn sm ghost" data-act="alTerminar" data-id="${x.id}">${a.confirm === 'alq' + x.id ? 'Tocá de nuevo para cancelar' : 'Cancelar oferta'}</button>` : ''}
        ${x.estado === 'activo' && soyDuena && esGestor() ? `<button class="btn sm ghost" data-act="alPermiso" data-id="${x.id}">${x.cliente_libera ? 'Quitarle al cliente el permiso de liberar' : 'Permitir que el cliente la libere'}</button>` : ''}
        ${!soyDuena && x.estado === 'activo' && e && e.estado === 'bloqueado' && x.cliente_libera ? `<button class="btn sm primary" data-act="alLiberar" data-id="${x.equipo_id}">Liberar</button>` : ''}
        ${['activo', 'terminado'].includes(x.estado) ? `<button class="btn sm" data-act="alResumen" data-id="${x.id}">${abierto ? 'Ocultar resumen' : 'Resumen para cobrar'}</button>` : ''}
        ${x.estado === 'activo' && adm ? `<button class="btn sm ghost" data-act="alTerminar" data-id="${x.id}">${a.confirm === 'alq' + x.id ? 'Tocá de nuevo para terminar' : 'Terminar alquiler'}</button>` : ''}</div>
      ${a.alqLib && a.alqLib.id === x.equipo_id ? `<div class="row"><input class="inp" id="al-rep" data-alq="reparacion" value="${esc(a.alqLib.txt)}" placeholder="Qué se reparó" style="flex:1 1 200px"><button class="btn sm" data-act="alLiberarCancelar">Cancelar</button><button class="btn sm primary" data-act="alLiberarOk">Liberar</button></div>` : ''}
      ${resumen(x)}</div>`; };
  const form = f ? `<div class="alq-form"><h3>Alquilar una máquina a otra empresa</h3>
      <p class="small muted">La otra empresa tiene que usar Operapto. Pedile su <b>código de empresa</b> (el que usan sus operarios para entrar). Recién cuando acepte, la máquina aparece en su cuenta.</p>
      <div class="form-grid"><label class="f">Máquina<select class="inp" id="al-eq" data-alq="equipo"><option value="">Elegí</option>${libres.map(e => `<option value="${e.id}" ${f.equipo === e.id ? 'selected' : ''}>${esc(e.codigo)} · ${esc(e.nombre)}</option>`).join('')}</select></label>
        <label class="f">Código de empresa del cliente<input class="inp" id="al-cod" data-alq="codigo" value="${esc(f.codigo)}" autocapitalize="none" placeholder="ej.: constructora-norte"></label>
        <label class="f">Desde<input class="inp" type="date" id="al-des" data-alq="desde" value="${esc(f.desde)}"></label><label class="f">Hasta <small>Previsto, opcional</small><input class="inp" type="date" id="al-has" data-alq="hasta" value="${esc(f.hasta)}"></label>
        <label class="f">Tarifa por hora ($) <small>Opcional</small><input class="inp num" type="number" id="al-th" data-alq="th" value="${esc(f.th)}"></label><label class="f">Tarifa por día ($) <small>Opcional</small><input class="inp num" type="number" id="al-td" data-alq="td" value="${esc(f.td)}"></label>
        <label class="f">Notas <small>Opcional</small><input class="inp" id="al-not" data-alq="notas" value="${esc(f.notas)}" maxlength="500" placeholder="Obra, condiciones, contrato…"></label></div>
      <label class="check"><input type="checkbox" id="al-op" data-alq="operador" ${f.operador ? 'checked' : ''}><span>Con operador (tus operarios también la pueden usar)</span></label>
      <label class="check"><input type="checkbox" id="al-lib" data-alq="libera" ${f.libera ? 'checked' : ''}><span>Si se bloquea por una falla crítica, el cliente puede liberarla</span></label>
      ${f.err ? `<p class="err">${esc(f.err)}</p>` : ''}<div class="row"><button class="btn sm" data-act="alCancelar">Cancelar</button><button class="btn sm primary" data-act="alOfrecer" ${f.ocupado ? 'disabled' : ''}>Enviar la oferta</button></div></div>` : '';
  const hay = lista.length;
  return `<section class="card" id="alquileres"><div class="row" style="justify-content:space-between"><div><h2>Alquiler de máquinas${activos.length ? ` (${activos.length} en curso)` : ''}</h2>
      <p class="small muted">Alquilá una máquina a otra empresa que use Operapto (o recibí una): durante el alquiler sus operarios hacen el checklist y la dueña ve todo lo de su máquina.</p></div>
      ${adm && !f ? '<button class="btn sm dark" data-act="alNuevo">Alquilar una máquina</button>' : ''}</div>
    ${form}${ofrecidos.length ? `<h3>Ofertas pendientes</h3>${ofrecidos.map(fila).join('')}` : ''}${activos.length ? `<h3>En curso</h3>${activos.map(fila).join('')}` : ''}
    ${viejos.length ? `<details><summary class="small">Anteriores (${viejos.length})</summary>${viejos.map(fila).join('')}</details>` : ''}
    ${!hay && !f ? '<p class="muted small">Todavía no hay alquileres.</p>' : ''}</section>`;
}

export const A = {
  alIr: () => { const a = T(); a.tab = 'equipos'; render(); setTimeout(() => { const el = document.getElementById('alquileres'); el && el.scrollIntoView({ block: 'start' }); }, 50); },
  alNuevo: () => { T().alqForm = { equipo: '', codigo: '', desde: dayKey(new Date()), hasta: '', th: '', td: '', notas: '', operador: false, libera: false, err: '' }; render(); },
  alCancelar: () => { T().alqForm = null; render(); },
  alOfrecer: async () => {
    const a = T(), f = a.alqForm; f.err = '';
    const n = v => v === '' || v == null ? null : +v;
    if (!f.equipo) f.err = 'Elegí la máquina.'; else if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(f.codigo.trim().toLowerCase())) f.err = 'Escribí el código de empresa del cliente.';
    else if ([n(f.th), n(f.td)].some(v => v != null && !(v >= 0))) f.err = 'Las tarifas tienen que ser números positivos.';
    if (f.err) return render();
    f.ocupado = true; render();
    const { error } = await sb.rpc('ofrecer_alquiler', { p: { equipo_id: f.equipo, empresa_codigo: f.codigo.trim().toLowerCase(), desde: f.desde, hasta: f.hasta || null,
      con_operador: !!f.operador, cliente_libera: !!f.libera, tarifa_hora: n(f.th), tarifa_dia: n(f.td), notas: f.notas || null } });
    f.ocupado = false;
    if (error) { f.err = msgError(error); return render(); }
    a.alqForm = null; toast('Oferta enviada. Cuando la acepten, la máquina aparece en su cuenta.', 6000); a.recargar();
  },
  alResponder: async b => {
    const { error } = await sb.rpc('responder_alquiler', { p_id: b.dataset.id, p_aceptar: b.dataset.k === '1' });
    if (error) return toast(msgError(error));
    toast(b.dataset.k === '1' ? 'Alquiler aceptado: la máquina ya está en tu cuenta.' : 'Oferta rechazada.'); T().recargar();
  },
  alTerminar: async b => {
    const a = T(); if (a.confirm !== 'alq' + b.dataset.id) { a.confirm = 'alq' + b.dataset.id; return render(); }
    a.confirm = null;
    const { error } = await sb.rpc('terminar_alquiler', { p_id: b.dataset.id });
    if (error) return toast(msgError(error), 6000);
    toast('Listo.'); a.recargar();
  },
  alPermiso: async b => {
    const x = T().d.alquileres.find(q => q.id === b.dataset.id);
    const { error } = await sb.rpc('permiso_liberar_alquiler', { p_id: x.id, p_permitir: !x.cliente_libera });
    if (error) return toast(msgError(error));
    toast(x.cliente_libera ? 'El cliente ya no puede liberarla.' : 'El cliente ahora puede liberarla.'); T().recargar();
  },
  alResumen: async b => {
    const a = T(); a.alqRes ||= {};
    if (a.alqRes[b.dataset.id]) { delete a.alqRes[b.dataset.id]; return render(); }
    const { data, error } = await sb.rpc('resumen_alquiler', { p_id: b.dataset.id });
    if (error) return toast(msgError(error));
    a.alqRes[b.dataset.id] = data; render();
  },
  alLiberar: b => { T().alqLib = { id: b.dataset.id, txt: '' }; render(); },
  alLiberarCancelar: () => { T().alqLib = null; render(); },
  alLiberarOk: async () => {
    const a = T(), l = a.alqLib; if (l.txt.trim().length < 3) return toast('Contá qué se reparó.');
    const { error } = await sb.rpc('liberar_equipo', { p_equipo: l.id, p_reparacion: l.txt.trim() });
    if (error) return toast(msgError(error), 6000);
    a.alqLib = null; toast('Máquina liberada.'); a.recargar();
  },
};
export function alEscribir(el, v) {
  const a = T(); if (!a) return false;
  if (el.dataset.alq && a.alqLib && el.dataset.alq === 'reparacion') { a.alqLib.txt = v; return true; }
  if (el.dataset.alq && a.alqForm) { a.alqForm[el.dataset.alq] = v; return true; }
  return false;
}
