// Vista rápida para el supervisor en el celular: lo que hay que aprobar (con un toque), quién está trabajando
// y lo que requiere atención. Es la pestaña inicial del panel en pantallas chicas.
import { esc, fFecha, fHora, fNum, dayKey, toast, msgError } from './util.js';
import { sb } from './datos.js';
import { S, render } from './estado.js';

const T = () => S.adm;
const E = () => S.m.empresa_id;
const R = () => (T().rap ||= { datos: null, abierto: null, motivo: '' });
export const esCelular = () => matchMedia('(max-width: 760px)').matches;

export async function cargarRapido() {
  const r = R(), hoy = dayKey(new Date());
  const [mk, vs, cg, as] = await Promise.all([
    sb.from('marcaciones').select('id, tipo, cuando, observacion, nota, miembro_id, persona:miembros!marcaciones_miembro_id_fkey(nombre), obra:obras(nombre)')
      .eq('empresa_id', E()).eq('autorizacion', 'pendiente').is('anulada_en', null).order('cuando', { ascending: false }).limit(30),
    sb.from('vales_combustible').select('id, numero, litros_max, motivo, pedido_por, creado_en, equipo:equipos(codigo), pide:miembros!vales_combustible_pedido_por_fkey(nombre)')
      .eq('empresa_id', E()).eq('estado', 'pedido').order('creado_en', { ascending: false }).limit(30),
    sb.from('cargas_combustible').select('id, litros, cargado_en, origen, alertas, miembro_id, equipo:equipos(codigo), quien:miembros!cargas_combustible_miembro_id_fkey(nombre)')
      .eq('empresa_id', E()).eq('control', 'observada').order('cargado_en', { ascending: false }).limit(30),
    sb.rpc('asistencia', { p_empresa: E(), p_desde: hoy, p_hasta: hoy }),
  ]);
  r.datos = { marcas: mk.data || [], vales: vs.data || [], cargas: cg.data || [], asis: as.error ? null : as.data };
  render();
}

export function vRapido(atencion) {
  const a = T(), d = a.d, r = R();
  if (!r.datos) { if (!r.cargando) { r.cargando = true; setTimeout(() => cargarRapido().finally(() => { r.cargando = false; }), 0); } return '<p class="muted">Cargando…</p>'; }
  const x = r.datos, bloq = d.equipos.filter(e => e.activo && e.estado === 'bloqueado');
  const adentro = x.asis ? x.asis.dias.filter(q => q.adentro) : [], nom = id => ((x.asis && x.asis.personas.find(p => p.id === id)) || {}).nombre || '';
  const items = [
    ...x.marcas.map(m => ({ k: 'marca', id: m.id, propia: m.miembro_id === S.m.id, t: `${m.persona ? m.persona.nombre : ''} · ${m.tipo === 'entrada' ? 'entrada' : 'salida'} ${fHora(m.cuando)} h`,
      s: `${fFecha(m.cuando)}${m.obra ? ' · ' + m.obra.nombre : ''} · ${m.observacion || ''}${m.nota ? ` · “${m.nota}”` : ''}`, ok: 'Autorizar', no: 'Rechazar', chip: 'Marcación fuera de lugar' })),
    ...x.vales.map(v => ({ k: 'vale', id: v.id, propia: v.pedido_por === S.m.id, t: `${v.equipo ? v.equipo.codigo : ''} · vale de ${fNum(v.litros_max)} L`,
      s: `${v.pide ? v.pide.nombre : ''} · ${fFecha(v.creado_en)} ${fHora(v.creado_en)}${v.motivo ? ` · “${v.motivo}”` : ''}`, ok: 'Aprobar', no: 'Rechazar', chip: 'Pedido de vale' })),
    ...x.cargas.map(c => ({ k: 'carga', id: c.id, propia: c.miembro_id === S.m.id, t: `${c.equipo ? c.equipo.codigo : ''} · ${fNum(c.litros)} L`,
      s: `${c.quien ? c.quien.nombre : ''} · ${fFecha(c.cargado_en)} ${fHora(c.cargado_en)} · ${(c.alertas || []).map(q => q.t).join(' · ')}`, ok: 'Aprobar', no: 'Irregular', chip: 'Carga observada' })),
  ];
  const tarjeta = it => { const ab = r.abierto && r.abierto.id === it.id;
    return `<div class="rp-item"><span class="chip ${it.k === 'marca' ? 'bad' : 'warn'}">${it.chip}</span><b>${esc(it.t)}</b><span class="small muted">${esc(it.s)}</span>
      ${it.propia ? '<span class="small muted">Es tuyo: lo tiene que resolver otra persona.</span>'
        : ab ? `<div class="rp-acc"><input class="inp" id="rp-mot" data-rp="motivo" value="${esc(r.motivo)}" placeholder="Motivo"><button class="btn sm" data-act="rpCancelar">Cancelar</button><button class="btn sm dark" data-act="rpNo">${it.no}</button></div>`
        : `<div class="rp-acc"><button class="btn primary" data-act="rpSi" data-k="${it.k}" data-id="${it.id}">${it.ok}</button><button class="btn ghost" data-act="rpAbrir" data-k="${it.k}" data-id="${it.id}">${it.no}</button></div>`}</div>`; };
  const trabajando = d.abiertas.map(j => { const e = d.equipos.find(q => q.id === j.equipo_id);
    return `<div class="rp-fila"><span class="eqcode">${esc(e ? e.codigo : '')}</span><span>${esc(j.operario ? j.operario.nombre : '')}<span class="small muted"> · desde ${fHora(j.inicio)}${j.obra ? ' · ' + esc(j.obra.nombre) : ''}</span></span></div>`; }).join('');
  const att = (atencion || []).filter(q => !/vale|carga.*observada|marcaci/i.test(q[1])).slice(0, 8);
  return `<div class="kpis rp-kpis"><div class="kpi ${items.length ? 'warn' : ''}"><b>${items.length}</b><span>Para aprobar</span></div><div class="kpi"><b>${d.abiertas.length}</b><span>Equipos trabajando</span></div>
      <div class="kpi"><b>${adentro.length}</b><span>Personas en obra</span></div><div class="kpi ${bloq.length ? 'bad' : ''}"><b>${bloq.length}</b><span>Equipos bloqueados</span></div></div>
    <section class="card"><div class="row" style="justify-content:space-between"><h2>Para aprobar (${items.length})</h2><button class="btn sm ghost" data-act="rpRecargar">Actualizar</button></div>
      ${items.length ? `<div class="rp-lista">${items.map(tarjeta).join('')}</div>` : '<p class="muted">No hay nada pendiente.</p>'}</section>
    ${bloq.length ? `<section class="card"><h2>Equipos bloqueados</h2>${bloq.map(e => `<div class="rp-fila"><span class="eqcode">${esc(e.codigo)}</span><span>${esc(e.motivo_bloqueo || 'Falla crítica')}<span class="small muted"> · desde ${e.bloqueado_en ? fFecha(e.bloqueado_en) : '—'}</span></span></div>`).join('')}
      <button class="btn sm" data-act="admTab" data-k="equipos">Ver y liberar</button></section>` : ''}
    <section class="card"><h2>Trabajando ahora</h2>${trabajando || '<p class="muted small">Ningún equipo con jornada abierta.</p>'}
      ${adentro.length ? `<h3>En obra (tarjetero)</h3><p class="small">${adentro.map(q => esc(nom(q.miembro_id))).join(', ')}</p>` : ''}</section>
    ${att.length ? `<section class="card"><h2>Requiere atención</h2><div>${att.map(([s, t, dd, b]) => `<div class="att"><span class="sev ${s}"></span><div><div class="t">${esc(t)}</div><div class="s">${esc(dd)}</div></div>${b}</div>`).join('')}</div>
      <button class="btn sm ghost" data-act="admTab" data-k="resumen">Ver todo</button></section>` : ''}`;
}

const accion = async (k, id, ok, motivo) => {
  const q = ok
    ? { marca: () => sb.rpc('validar_marcacion', { p_id: id }), vale: () => sb.rpc('aprobar_vale', { p_id: id }), carga: () => sb.rpc('controlar_carga', { p_id: id, p_aprobar: true, p_nota: null }) }[k]
    : { marca: () => sb.rpc('anular_marcacion', { p_id: id, p_motivo: motivo }), vale: () => sb.rpc('anular_vale', { p_id: id, p_motivo: motivo }), carga: () => sb.rpc('controlar_carga', { p_id: id, p_aprobar: false, p_nota: motivo }) }[k];
  const { error } = await q();
  if (error) return toast(msgError(error));
  toast(ok ? { marca: 'Marcación autorizada.', vale: 'Vale aprobado.', carga: 'Carga aprobada.' }[k] : { marca: 'Marcación rechazada.', vale: 'Pedido rechazado.', carga: 'Carga marcada como irregular.' }[k]);
  R().abierto = null; R().motivo = ''; cargarRapido(); T().recargar();
};
export const A = {
  rpSi: b => accion(b.dataset.k, b.dataset.id, true),
  rpAbrir: b => { const r = R(); r.abierto = { k: b.dataset.k, id: b.dataset.id }; r.motivo = ''; render(); setTimeout(() => { const i = document.getElementById('rp-mot'); i && i.focus(); }, 30); },
  rpCancelar: () => { R().abierto = null; render(); },
  rpNo: () => { const r = R(); if (r.motivo.trim().length < 3) return toast('Escribí el motivo.'); accion(r.abierto.k, r.abierto.id, false, r.motivo.trim()); },
  rpRecargar: () => { R().datos = null; render(); cargarRapido(); T().recargar(); },
};
export function alEscribir(el, v) { if (el.dataset.rp && T() && T().rap) { T().rap.motivo = v; return true; } return false; }
