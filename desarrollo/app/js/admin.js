// Panel de supervisión y administración.
import { esc, fFecha, fHora, fDur, fNum, unidad, fechaLarga, mapsUrl, dayKey, RES, toast, msgError, descargar, normal, filtrar } from './util.js';
import { sb, vigentes, idsAlquiler, deEmpresaOAlquiler } from './datos.js';
import { S, render, esAdmin } from './estado.js';
import * as Ed from './editor.js';
import { vEtiquetas } from './etiquetas.js';
import { VERSION_PRIVACIDAD } from './politica.js';
import * as Mt from './mantenimiento.js';
import * as Ind from './indicadores.js';
import * as Rep from './reportes.js';
import { jornadasParaExcel, cargasParaExcel, generarExcel } from './excel.js';
import * as Cb from './combustible.js';
import * as Tal from './taller.js';
import * as Cs from './costos.js';
import * as Mapa from './mapa.js';
import * as Rd from './resumen.js';
import * as Seg from './seguridad.js';
import * as Au from './auditoria.js';
import * as Cat from './caterpillar.js';
import * as Dep from './deposito.js';
import * as Imp from './importar.js';
import * as Tj from './tarjetero.js';
import * as Rap from './rapido.js';
import * as Met from './metricas.js';
import * as Kit from './kit.js';
import * as Alq from './alquileres.js';
import * as Cr from './credenciales.js';

const T = () => S.adm;
export function reiniciar() {
  const d = new Date(); d.setDate(d.getDate() - 6);
  S.adm = {
    tab: Rap.esCelular() ? 'rapido' : 'resumen', cargando: false, err: '', d: null, detalle: null, det: null, confirm: null,
    f: { desde: dayKey(d), hasta: dayKey(new Date()), equipo: '', operario: '', resultado: '' }, jornadas: null,
    liberar: null, nota: '', reparar: null, addEq: null, addPer: null, pin: null, nuevaObra: '',
    recargar: () => cargar(), recargarDetalle: id => cargarDetalle(id),
  };
}
export const clave = () => { const a = T(); return a ? [a.tab, a.detalle, a.ficha && a.ficha.id, !!a.etiquetas, !!a.rd, !!a.kit, a.as && a.as.vista, !!(a.as && a.as.cartel)].join(',') : ''; };
export const despues = () => { Ind.despues(); Mapa.despues(); };
const E = () => S.m.empresa_id;

export async function cargar() {
  const a = T(); if (!a || a.cargando) return;
  a.cargando = true;
  try {
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const desde30 = new Date(); desde30.setDate(desde30.getDate() - 29);
    const alq = a.alq = await idsAlquiler(E());
    const [eq, mi, ob, pl, fa, ab, jh, tc, tu, ta, co, no, sv, dc, cb, ot, fr, asg, tq, ar, cp, lf, mp, co2, vp, al, alE] = await Promise.all([
      sb.from('equipos').select('*').eq('empresa_id', E()).order('codigo'),
      sb.from('miembros').select('id, nombre, legajo, rol, activo, user_id, intentos_fallidos, bloqueado_en, recibir_avisos').eq('empresa_id', E()).order('nombre'),
      sb.from('obras').select('*').eq('empresa_id', E()).order('nombre'),
      sb.from('plantillas').select('id, empresa_id, clave, nombre, medidor, version, rubro').eq('activa', true),
      deEmpresaOAlquiler(sb.from('fallas').select('*, equipo:equipos(codigo, nombre, empresa_id), jornada:jornadas(inicio, empresa_id, operario:miembros(nombre))'), E(), alq.todos).eq('estado', 'abierta').order('creada_en', { ascending: false }),
      deEmpresaOAlquiler(sb.from('jornadas').select('id, inicio, equipo_id, empresa_id, resultado, operario:miembros(nombre), obra:obras(nombre), equipo:equipos(codigo)'), E(), alq.todos).eq('estado', 'abierta'),
      deEmpresaOAlquiler(sb.from('jornadas').select('id, inicio, equipo_id, empresa_id, resultado, rapido, dur_checklist_s, operario:miembros(nombre)'), E(), alq.todos).gte('inicio', hoy.toISOString()),
      sb.from('telemetria_conexiones').select('*').eq('empresa_id', E()),
      sb.rpc('telemetria_ultimas', { p_empresa: E() }),
      sb.rpc('alertas_telemetria', { p_empresa: E() }),
      sb.from('consentimientos').select('miembro_id, aceptado_en').eq('empresa_id', E()).eq('version', VERSION_PRIVACIDAD),
      sb.from('notificaciones').select('id, tipo, estado, datos, creada_en, enviada_en, error').eq('empresa_id', E()).order('creada_en', { ascending: false }).limit(8),
      sb.rpc('estado_mantenimiento', { p_empresa: E() }),
      sb.from('documentos').select('*').eq('empresa_id', E()),
      sb.rpc('consumo_combustible', { p_empresa: E(), p_desde: dayKey(desde30), p_hasta: dayKey(new Date()) }),
      sb.from('ordenes_trabajo').select('id, numero, titulo, estado, prioridad, asignado_a, creada_en, equipo_id, equipo:equipos(codigo), fallas(id)').eq('empresa_id', E()).in('estado', Tal.ABIERTAS).order('numero'),
      sb.rpc('fallas_repetidas', { p_empresa: E(), p_dias: 30 }),
      sb.from('asignaciones').select('miembro_id, equipo_id, obra_id').eq('empresa_id', E()),
      sb.rpc('stock_tanques', { p_empresa: E() }),
      sb.from('articulos').select('id, descripcion, unidad, stock, minimo, activo').eq('empresa_id', E()).eq('activo', true),
      esAdmin() ? sb.from('costos_personal').select('miembro_id, costo_hora').eq('empresa_id', E()) : Promise.resolve({ data: [] }),
      sb.rpc('lecturas_diferentes', { p_empresa: E(), p_dias: 7 }),
      sb.from('marcaciones').select('id', { count: 'exact', head: true }).eq('empresa_id', E()).eq('autorizacion', 'pendiente').is('anulada_en', null),
      sb.from('cargas_combustible').select('id', { count: 'exact', head: true }).eq('empresa_id', E()).eq('control', 'observada'),
      sb.from('vales_combustible').select('id', { count: 'exact', head: true }).eq('empresa_id', E()).eq('estado', 'pedido'),
      sb.from('alquileres').select('*, equipo:equipos(codigo, nombre, medidor, estado, motivo_bloqueo)').or(`empresa_duena.eq.${E()},empresa_cliente.eq.${E()}`).order('creado_en', { ascending: false }).limit(100),
      alq.activos.length ? sb.from('equipos').select('*').in('id', alq.activos).order('codigo') : Promise.resolve({ data: [] }),
    ]);
    for (const r of [eq, mi, ob, pl, fa, ab, jh, tc, tu, ta, co, no, sv, dc, cb, ot, fr, asg]) if (r.error) throw r.error;
    a.d = { equipos: eq.data, miembros: mi.data, obras: ob.data, plantillas: vigentes(pl.data, E()), fallas: fa.data, abiertas: ab.data, hoy: jh.data,
      jd: tc.data.find(c => c.proveedor === 'john_deere') || null, cat: tc.data.find(c => c.proveedor === 'caterpillar') || null, tele: Object.fromEntries(tu.data.map(l => [l.equipo_id, l])), alertasTele: ta.data,
      consent: Object.fromEntries(co.data.map(c => [c.miembro_id, c.aceptado_en])), avisos: no.data, services: sv.data, docs: dc.data, combustible: cb.data, ordenes: ot.data, repetidas: fr.data, asig: asg.data, tanques: tq.error ? [] : tq.data, articulos: ar.error ? [] : ar.data,
      costoPersonal: Object.fromEntries((cp.data || []).map(x => [x.miembro_id, x.costo_hora])), lecturas: lf.error ? [] : lf.data, marcasPendientes: mp.count || 0, cargasObservadas: co2.count || 0, valesPedidos: vp.count || 0, alquileres: al.error ? [] : al.data, alquiladas: alE.data || [] };
    if (a.tab === 'mantenimiento' && !a.mt) Mt.cargarMant();
    if (a.tab === 'indicadores' && !(a.ind && a.ind.datos)) Ind.cargarIndicadores();
    if (a.tab === 'rapido') Rap.cargarRapido();
    if (a.tab === 'combustible' && !(a.cb && a.cb.datos)) Cb.cargarCombustible();
    if (a.tab === 'taller' && !(a.ot && a.ot.lista)) Tal.cargarTaller();
    if (a.tab === 'costos' && !(a.cs && a.cs.datos)) Cs.cargarCostos();
    if (a.tab === 'mapa') Mapa.cargarMapa();
    if (a.tab === 'personal' && !a.seg) Seg.cargarSeguridad();
    if (a.tab === 'asistencia' && a.as) { a.as.hoy = null; a.as.per.datos = null; a.as.rev = null; }
    Seg.sugerencia().then(v => { if (a.d) { a.d.sug2fa = v; render(); } }).catch(() => {});
    presupuestosDelMes();
    a.err = '';
    if (a.tab === 'jornadas') await cargarJornadas();
  } catch (e) { a.err = msgError(e); }
  a.cargando = false; render();
}

// Obras con presupuesto: cuánto van gastando en el mes (avisa desde el 80 %). Lo ve administración y supervisión.
async function presupuestosDelMes() {
  const a = T(), conP = a.d.obras.filter(o => o.activa && o.presupuesto_mensual > 0);
  if (!conP.length) { a.d.presuMes = []; return; }
  const h = new Date(), d1 = new Date(h.getFullYear(), h.getMonth(), 1);
  try {
    const c = await Cs.costosPorObra(dayKey(d1), dayKey(h));
    a.d.presuMes = conP.map(o => { const gastado = c.filas.filter(r => r.obra_id === o.id).reduce((s, r) => s + Number(r.total || 0), 0), presu = Number(o.presupuesto_mensual);
      return { obra: o.nombre, gastado, presu, pct: Math.round(100 * gastado / presu) }; }).filter(p => p.pct >= 80);
    render();
  } catch { a.d.presuMes = []; }
}
async function cargarJornadas() {
  const a = T(), f = a.f;
  let q = sb.from('jornadas').select('id, inicio, fin, estado, resultado, med_ini, med_fin, uso, n_fallas, n_criticas, n_alertas, rapido, dur_checklist_s, lectura_estado, lat, lng, precision_m, ubic_ref, litros, novedades, equipo:equipos(id, codigo, nombre, medidor, plantilla_clave, empresa_id), empresa_id, operario:miembros(id, nombre, legajo), obra:obras(nombre), fallas(texto, nota, critica, estado)')
    .order('inicio', { ascending: false }).limit(1000);
  q = deEmpresaOAlquiler(q, E(), (a.alq || {}).todos);
  if (f.desde) q = q.gte('inicio', new Date(f.desde + 'T00:00:00').toISOString());
  if (f.hasta) q = q.lt('inicio', new Date(new Date(f.hasta + 'T00:00:00').getTime() + 864e5).toISOString());
  if (f.equipo) q = q.eq('equipo_id', f.equipo);
  if (f.operario) q = q.eq('operario_id', f.operario);
  if (f.resultado) q = q.eq('resultado', f.resultado);
  const { data, error } = await q;
  if (error) { a.err = msgError(error); return; }
  a.jornadas = data;
}

async function cargarDetalle(id) {
  const a = T(); a.det = null; render();
  const { data: j, error } = await sb.from('jornadas')
    .select('*, equipo:equipos(codigo, nombre, medidor), operario:miembros(nombre, legajo), obra:obras(nombre), plantilla:plantillas(nombre, version, secciones), fallas(*)')
    .eq('id', id).single();
  if (error) { a.det = { err: msgError(error) }; return render(); }
  const fotosPuntos = Object.values(j.respuestas || {}).map(r => r && r.foto).filter(Boolean);
  const paths = [...new Set([j.selfie_path, j.firma_path, j.medidor_foto_path, ...j.fallas.map(f => f.foto_path), ...fotosPuntos].filter(Boolean))];
  const urls = {};
  if (paths.length) {
    const { data } = await sb.storage.from('evidencias').createSignedUrls(paths, 3600);
    (data || []).forEach(u => { if (u.signedUrl) urls[u.path] = u.signedUrl; });
  }
  a.det = { j, urls }; render();
}

/* ------------------------------------------------------------ vistas */
const chipRes = r => { const [t, c] = RES[r] || ['—', '']; return `<span class="chip ${c}">${t}</span>`; };
function chipEquipo(e) {
  if (e.estado === 'bloqueado') return '<span class="chip bad">Bloqueado</span>';
  if (e.estado === 'fuera_servicio') return '<span class="chip">Fuera de servicio</span>';
  if (T().d.abiertas.some(j => j.equipo_id === e.id)) return '<span class="chip acc">En uso</span>';
  return '<span class="chip ok">Operativo</span>';
}

export function vista() {
  const a = T();
  if (!a.d) return `<main class="wrap wide">${a.err ? `<div class="badbox">${esc(a.err)}</div><button class="btn" data-act="admRecargar">Reintentar</button>` : '<p class="muted">Cargando panel…</p>'}</main>`;
  if (a.rd) return Rd.vResumenDia();
  if (a.ficha) return Rep.vFicha();
  if (a.kit) return Kit.vKit();
  if (Cr.imprimiendo()) return Cr.vImprimir();
  if (a.as && a.as.cartel) return Tj.vCartel();
  if (a.etiquetas) return vEtiquetas(a.d.equipos.filter(e => a.etiquetas.includes(e.id)), S.m.empresa.nombre);
  if (a.detalle) return `<main class="wrap wide"><button class="btn ghost sm no-print" data-act="admVolver" style="align-self:flex-start">← Volver</button>${vDetalle()}</main>`;
  const tabs = [...(Rap.esCelular() || a.tab === 'rapido' ? [['rapido', 'Vista rápida']] : []), ['resumen', 'Resumen'], ['jornadas', 'Jornadas'], ['fallas', `Fallas${a.d.fallas.length ? ` (${a.d.fallas.length})` : ''}`], ['equipos', 'Equipos'], ['mapa', 'Mapa'], ['taller', `Taller${a.d.ordenes.length ? ` (${a.d.ordenes.length})` : ''}`], ['mantenimiento', `Mantenimiento${alertasFlota().length ? ` (${alertasFlota().length})` : ''}`], ['combustible', `Combustible${Cb.alertasCombustible(a.d.combustible).length ? ` (${Cb.alertasCombustible(a.d.combustible).length})` : ''}`], ['asistencia', 'Asistencia'], ['costos', 'Costos por obra'], ['indicadores', 'Indicadores'], ['plantillas', 'Plantillas'], ['personal', 'Personal y obras'], ...(esAdmin() ? [['auditoria', 'Auditoría']] : [])]
    .map(([k, l]) => `<button class="tab ${a.tab === k ? 'on' : ''}" data-act="admTab" data-k="${k}">${l}</button>`).join('');
  const body = { resumen: vResumen, jornadas: vJornadas, fallas: vFallas, equipos: vEquipos, mapa: Mapa.vMapa, taller: Tal.vTallerPanel, costos: Cs.vCostos, auditoria: Au.vAuditoria, mantenimiento: Mt.vMantenimiento, indicadores: Ind.vIndicadores, combustible: Cb.vCombustible, plantillas: Ed.vPlantillas, personal: vPersonal, asistencia: Tj.vAsistencia, rapido: () => Rap.vRapido(listaAtencion()) }[a.tab]();
  return `<main class="wrap wide"><section class="row no-print" style="justify-content:space-between;align-items:flex-end"><div><p class="eyebrow">${esc(fechaLarga())}</p><h1>${esc(S.m.empresa.nombre)}</h1></div>
    <div class="row"><button class="btn sm" data-act="rdAbrir">Resumen del día</button><button class="btn sm ghost" data-act="admRecargar">${a.cargando ? 'Actualizando…' : 'Actualizar'}</button></div></section>
    ${a.err ? `<div class="badbox">${esc(a.err)}</div>` : ''}<nav class="tabs">${tabs}</nav>${body}</main>`;
}

// Services vencidos o próximos y documentos vencidos o por vencer.
function alertasFlota() {
  const d = T().d; if (!d) return [];
  const out = [];
  d.services.filter(s => s.estado !== 'al_dia').forEach(s => out.push([s.estado === 'vencido' ? 'bad' : 'warn', `${s.estado === 'vencido' ? 'Service vencido' : 'Service próximo'} · ${s.codigo}`,
    `${s.plan} · ${s.faltan <= 0 ? `pasado por ${fNum(-s.faltan)} ${unidad(s.medidor)}` : `faltan ${fNum(s.faltan)} ${unidad(s.medidor)}`}`, `<button class="btn sm" data-act="admTab" data-k="mantenimiento">Ver</button>`]));
  d.docs.map(x => ({ x, st: Mt.estadoDoc(x) })).filter(({ st }) => st.clave !== 'vigente').sort((p, q) => p.st.dias - q.st.dias).forEach(({ x, st }) => {
    const quien = x.equipo_id ? (d.equipos.find(e => e.id === x.equipo_id) || {}).codigo : (d.miembros.find(m => m.id === x.miembro_id) || {}).nombre;
    out.push([st.clave === 'vencido' ? 'bad' : 'warn', `${Mt.nombreDoc(x)} · ${quien || ''}`, `${st.texto}${x.bloquea && st.clave === 'vencido' ? ' · bloquea el inicio de jornada' : ''}`, `<button class="btn sm" data-act="admTab" data-k="mantenimiento">Ver</button>`]);
  });
  return out;
}

// Lo que requiere atención (resumen y vista rápida del celular): [severidad, título, detalle, botón].
export function listaAtencion() {
  const d = T().d, activos = d.equipos.filter(e => e.activo);
  const bloq = activos.filter(e => e.estado === 'bloqueado');
  const att = [];
  bloq.forEach(e => att.push(['bad', `${e.codigo} bloqueado${(al => al ? ` · alquilada a ${al.nombre_cliente}` : '')(Alq.alquilerDe(e.id))}`, `${e.motivo_bloqueo || 'Falla crítica'} · desde ${e.bloqueado_en ? fFecha(e.bloqueado_en) + ' ' + fHora(e.bloqueado_en) : '—'}`, `<button class="btn sm" data-act="admTab" data-k="equipos">Liberar</button>`]));
  d.fallas.filter(f => !f.critica).sort((a, b) => b.grave - a.grave).slice(0, 8).forEach(f => att.push([f.grave ? 'bad' : 'warn', `${f.grave ? 'Advertencia · ' : ''}${f.equipo.codigo} · ${f.texto}`, `${f.nota} · ${f.jornada && f.jornada.operario ? f.jornada.operario.nombre + ' · ' : ''}${fFecha(f.creada_en)}`, `<button class="btn sm" data-act="admTab" data-k="fallas">Ver</button>`]));
  d.hoy.filter(j => j.rapido).forEach(j => { const e = activos.find(x => x.id === j.equipo_id); att.push(['warn', `Checklist muy rápido · ${e ? e.codigo : ''}`, `${(j.operario || {}).nombre} lo completó en ${fDur(j.dur_checklist_s)}`, `<button class="btn sm" data-act="admVer" data-id="${j.id}">Ver</button>`]); });
  d.abiertas.filter(j => Date.now() - new Date(j.inicio) > 14 * 36e5).forEach(j => { const e = activos.find(x => x.id === j.equipo_id); att.push(['warn', `Jornada sin cerrar · ${e ? e.codigo : ''}`, `${(j.operario || {}).nombre} · desde ${fFecha(j.inicio)} ${fHora(j.inicio)}`, `<button class="btn sm" data-act="admVer" data-id="${j.id}">Ver</button>`]); });
  const TIT = { horometro: 'Horómetro distinto al de la máquina', lejos: 'Checklist lejos de la máquina', sin_checklist: 'Máquina usada sin checklist' };
  d.alertasTele.forEach(x => { const e = d.equipos.find(q => q.id === x.equipo_id); att.push([x.tipo === 'sin_checklist' ? 'bad' : 'warn', `${TIT[x.tipo]} · ${e ? e.codigo : ''}`, `${x.detalle} · ${fFecha(x.fecha + 'T12:00:00')} · dato de telemetría`, x.jornada_id ? `<button class="btn sm" data-act="admVer" data-id="${x.jornada_id}">Ver</button>` : '']); });
  Tal.alertasTaller(d.ordenes).forEach(x => att.push(x));
  d.repetidas.forEach(r => att.push(['warn', `Falla repetida · ${r.codigo}`, `${r.texto} · ${textoRepetida(r)}`, `<button class="btn sm" data-act="equipoFicha" data-id="${r.equipo_id}">Historial</button>`]));
  Alq.alertas().forEach(x => att.push(x));
  if (d.cargasObservadas) att.push(['warn', `${d.cargasObservadas} carga${d.cargasObservadas === 1 ? '' : 's'} de combustible observada${d.cargasObservadas === 1 ? '' : 's'}`, 'No pasaron los controles (vale, cupo, consumo, precio). Aprobalas o marcalas como irregulares.', '<button class="btn sm" data-act="vaIrPanel">Revisar</button>']);
  if (d.valesPedidos) att.push(['warn', `${d.valesPedidos} pedido${d.valesPedidos === 1 ? '' : 's'} de vale de combustible`, 'Pasan el cupo o el equipo ya tiene otro vale abierto.', '<button class="btn sm" data-act="vaIrPanel">Ver</button>']);
  if (d.marcasPendientes) att.push(['bad', `${d.marcasPendientes} marcación${d.marcasPendientes === 1 ? '' : 'es'} fuera de las ubicaciones permitidas`, 'No suman horas hasta que las autorice el dueño o un supervisor.', '<button class="btn sm" data-act="asIrAutorizar">Autorizar</button>']);
  if (d.sug2fa) att.push(['warn', 'Tu cuenta no tiene verificación en dos pasos', 'Recomendada para quien administra la empresa: con la huella, una app del celular o un código por correo.', `<button class="btn sm" data-act="admTab" data-k="personal">Activar</button>`]);
  alertasFlota().forEach(x => att.push(x));
  Cb.alertasCombustible(d.combustible).forEach(x => att.push(x));
  d.lecturas.forEach(l => att.push(['warn', `${l.medidor === 'km' ? 'Odómetro' : 'Horómetro'} distinto a la foto · ${l.codigo}`,
    `${l.operario} cargó ${fNum(l.cargado)} ${unidad(l.medidor)} y la foto dice ${fNum(l.foto)} ${unidad(l.medidor)} · ${fFecha(l.inicio)}`, `<button class="btn sm" data-act="admVer" data-id="${l.jornada_id}">Ver</button>`]));
  Dep.alertasDeposito(d.articulos).forEach(x => att.push(x));
  (d.presuMes || []).forEach(p => att.push([p.pct >= 100 ? 'bad' : 'warn', `${p.pct >= 100 ? 'Presupuesto pasado' : 'Presupuesto al ' + p.pct + ' %'} · ${p.obra}`,
    `Este mes van $ ${fNum(Math.round(p.gastado))} de $ ${fNum(Math.round(p.presu))} (${p.pct} %).`, `<button class="btn sm" data-act="admTab" data-k="costos">Ver</button>`]));
  Cb.alertasTanques(d.tanques).forEach(([s, t, x]) => att.push([s, t, x, `<button class="btn sm" data-act="admTab" data-k="combustible">Ver</button>`]));
  d.miembros.filter(m => m.bloqueado_en).forEach(m => att.push(['bad', `Legajo bloqueado · ${m.nombre}`, `${m.intentos_fallidos} intentos fallidos de PIN · ${fFecha(m.bloqueado_en)} ${fHora(m.bloqueado_en)}`, `<button class="btn sm" data-act="admTab" data-k="personal">Desbloquear</button>`]));
  return att;
}

function vResumen() {
  const d = T().d, activos = d.equipos.filter(e => e.activo);
  const bloq = activos.filter(e => e.estado === 'bloqueado');
  const att = listaAtencion();
  const sinCheck = activos.filter(e => e.estado === 'operativo' && !d.hoy.some(j => j.equipo_id === e.id));
  const vacio = Kit.vPuestaEnMarcha();
  return `${vacio}<div class="kpis">
      <div class="kpi"><b>${d.hoy.length}</b><span>Checklists hoy</span></div>
      <div class="kpi"><b>${d.abiertas.length}</b><span>Equipos trabajando ahora</span></div>
      <div class="kpi ${bloq.length ? 'bad' : ''}"><b>${bloq.length}</b><span>Equipos bloqueados</span></div>
      <div class="kpi ${d.fallas.length ? 'warn' : ''}"><b>${d.fallas.length}</b><span>Fallas sin reparar</span></div></div>
    <div class="cols">
      <section class="card"><h2>Requiere atención</h2>${att.length ? `<div>${att.map(([s, t, x, b]) => `<div class="att"><span class="sev ${s}"></span><div><div class="t">${esc(t)}</div><div class="s">${esc(x)}</div></div>${b}</div>`).join('')}</div>` : '<div class="empty">Nada pendiente. Todos los equipos están en orden.</div>'}</section>
      <div class="stack">
        <section class="card"><h2>En obra ahora</h2>${d.abiertas.length ? `<div>${d.abiertas.map(j => { const e = d.equipos.find(x => x.id === j.equipo_id) || j.equipo; return `<button class="li" data-act="admVer" data-id="${j.id}"><span class="t">${esc(e ? e.codigo : '')} · ${esc((j.operario || {}).nombre)}${Alq.chipOtra(j.equipo_id, j.empresa_id)}</span>${chipRes(j.resultado)}<span class="s">${esc(j.obra ? j.obra.nombre : '')} · desde ${fHora(j.inicio)} h</span></button>`; }).join('')}</div>` : '<p class="muted">Ningún equipo con jornada abierta.</p>'}</section>
        ${vAvisos()}
        <section class="card flat"><h3>Sin checklist hoy (${sinCheck.length})</h3><p class="small">${sinCheck.length ? sinCheck.map(e => `<span class="eqcode">${esc(e.codigo)}</span>`).join(' ') : 'Todos los equipos operativos ya tienen checklist.'}</p></section>
      </div></div>`;
}

function vJornadas() {
  const a = T(), f = a.f, d = a.d;
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
  const rows = a.jornadas;
  return `<section class="card"><div class="filters">
      <label>Desde<input class="inp" type="date" id="fl-desde" data-fa="desde" data-vivo value="${f.desde}"></label>
      <label>Hasta<input class="inp" type="date" id="fl-hasta" data-fa="hasta" data-vivo value="${f.hasta}"></label>
      <label>Equipo<select class="inp" id="fl-eq" data-fa="equipo" data-vivo>${opt('', 'Todos', f.equipo)}${d.equipos.map(e => opt(e.id, e.codigo + ' · ' + e.nombre, f.equipo)).join('')}</select></label>
      <label>Operario<select class="inp" id="fl-op" data-fa="operario" data-vivo>${opt('', 'Todos', f.operario)}${d.miembros.map(m => opt(m.id, m.nombre, f.operario)).join('')}</select></label>
      <label>Resultado<select class="inp" id="fl-res" data-fa="resultado" data-vivo>${opt('', 'Todos', f.resultado)}${Object.entries(RES).map(([k, [l]]) => opt(k, l, f.resultado)).join('')}</select></label>
    </div><div class="row" style="justify-content:space-between"><span class="muted">${rows ? `${rows.length} jornada${rows.length === 1 ? '' : 's'}${rows.length === 1000 ? ' (máximo; acotá las fechas)' : ''}` : 'Cargando…'}</span>
    <button class="btn sm dark" data-act="admExcel" ${rows && !a.excelOcupado ? '' : 'disabled'}>${a.excelOcupado ? 'Armando el Excel…' : 'Descargar Excel'}</button></div></section>
    ${!rows ? '' : rows.length ? `<div class="list">${rows.map(j => `<button class="jrow" data-act="admVer" data-id="${j.id}">
      <span class="d">${fFecha(j.inicio)}<br>${fHora(j.inicio)}${j.fin ? '–' + fHora(j.fin) : ''}</span>
      <span><span class="t" style="display:block">${esc(j.equipo.codigo)} · ${esc(j.equipo.nombre)}</span><span class="s" style="display:block">${esc(j.obra ? j.obra.nombre : '—')}</span></span>
      <span class="t">${esc((j.operario || {}).nombre)}${Alq.chipOtra(j.equipo.id, j.empresa_id)}</span>
      <span class="s">${j.n_fallas ? `${j.n_fallas} falla${j.n_fallas > 1 ? 's' : ''}${j.n_criticas ? ` (${j.n_criticas} crít.)` : ''}` : 'Sin fallas'} · ${j.estado === 'abierta' ? 'en curso' : j.estado === 'cerrada' ? 'cerrada' : 'rechazada'}</span>
      <span class="flags">${j.lectura_estado === 'diferente' ? '<span class="chip bad">Medidor ≠ foto</span>' : ''}${j.n_alertas ? '<span class="chip bad">Advertencia</span>' : ''}${j.rapido ? '<span class="chip warn">Rápido</span>' : ''}${chipRes(j.resultado)}</span></button>`).join('')}</div>`
      : '<div class="empty">No hay jornadas con estos filtros.</div>'}`;
}

const textoRepetida = r => r.motivo === 'reaparecio' ? `volvió a aparecer después de repararse (${r.veces} veces en 30 días)` : `${r.veces} veces en 30 días`;
function vFallas() {
  const a = T(), fs = a.d.fallas, reps = a.d.repetidas;
  const rep = f => reps.find(r => r.equipo_id === f.equipo_id && r.texto === f.texto);
  const cab = reps.length ? `<section class="card"><h2>Fallas repetidas (${reps.length})</h2>
    <p class="small muted">La misma falla en el mismo equipo 3 veces o más en 30 días, o que volvió después de marcarse como reparada. Suele ser una reparación que no resolvió el problema.</p>
    <div>${reps.map(r => `<div class="att"><span class="sev ${r.motivo === 'reaparecio' ? 'bad' : 'warn'}"></span><div><div class="t">${esc(r.codigo)} · ${esc(r.texto)}</div><div class="s">${textoRepetida(r)} · última ${fFecha(r.ultima)}${r.abierta ? ' · abierta' : ' · hoy reparada'}</div></div><button class="btn sm" data-act="equipoFicha" data-id="${r.equipo_id}">Historial</button></div>`).join('')}</div></section>` : '';
  if (!fs.length) return cab + '<div class="empty">No hay fallas abiertas.</div>';
  return `${cab}<div class="list">${fs.map(f => `<div class="eqrow"><span class="eqcode">${esc(f.equipo.codigo)}</span><div>
      <div>${f.critica ? '<span class="crit">CRÍTICO</span>' : f.grave ? '<span class="crit alerta">ADVERTENCIA</span>' : ''}<b>${esc(f.texto)}</b>${rep(f) ? ` <span class="chip ${rep(f).motivo === 'reaparecio' ? 'bad' : 'warn'}">${rep(f).motivo === 'reaparecio' ? 'Volvió tras reparación' : 'Repetida ×' + rep(f).veces}</span>` : ''}</div><div class="small">${esc(f.nota)}</div>
      <div class="small muted">${f.jornada && f.jornada.operario ? esc(f.jornada.operario.nombre) + ' · ' : ''}${fFecha(f.creada_en)} ${fHora(f.creada_en)}${f.origen === 'cierre' ? ' · al cierre' : ''}</div></div>
      <div class="row" style="justify-content:flex-end"><button class="btn sm" data-act="admVer" data-id="${f.jornada_id}">Ver jornada</button>${(() => { const o = f.orden_id && a.d.ordenes.find(x => x.id === f.orden_id);
        return o ? `<button class="btn sm ghost" data-act="otAbrirPanel" data-id="${o.id}">OT ${o.numero} · ${Tal.ESTADO[o.estado][0].toLowerCase()}</button>` : `<button class="btn sm dark" data-act="otDesdeFalla" data-id="${f.id}">Orden de trabajo</button>`; })()}${f.critica ? '' : `<button class="btn sm primary" data-act="admReparar" data-id="${f.id}">Reparada</button>`}</div>
      ${a.reparar === f.id ? `<div style="grid-column:1/-1;display:flex;flex-direction:column;gap:8px"><label class="f">¿Qué se hizo?<textarea class="inp" id="rep-nota" data-ad="nota" placeholder="Ej.: se cambió el neumático">${esc(a.nota)}</textarea></label>
        <div class="row"><button class="btn sm" data-act="admCancelar">Cancelar</button><button class="btn sm primary" data-act="admRepararOk" data-id="${f.id}">Guardar</button></div></div>` : ''}</div>`).join('')}</div>
    <p class="small muted">Las fallas críticas se cierran al terminar su orden de trabajo o al liberar el equipo desde la pestaña Equipos.</p>`;
}

function vEquipos() {
  const a = T(), d = a.d, qEq = normal(a.buscaEq).trim();
  const rows = d.equipos.map(e => {
    const pl = d.plantillas[e.plantilla_clave], ot = d.ordenes.find(o => o.equipo_id === e.id);
    const dq = normal([e.codigo, e.nombre, e.patente, e.serie, pl && pl.nombre].filter(Boolean).join(' '));
    return `<div class="eqrow" data-q="${esc(dq)}" ${qEq && !dq.includes(qEq) ? 'hidden' : ''}><span class="eqcode">${esc(e.codigo)}</span><div><b>${esc(e.nombre)}</b> ${chipEquipo(e)}${(al => al ? ` <span class="chip plain">Alquilada a ${esc(al.nombre_cliente)}</span>` : '')(Alq.alquilerDe(e.id))}${e.activo ? '' : ' <span class="chip">Dado de baja</span>'}
      <div class="small muted">${esc(pl ? pl.nombre : e.plantilla_clave)}${e.serie ? ' · Serie ' + esc(e.serie) : ''}${e.patente ? ' · ' + esc(e.patente) : ''} · <span class="num">${fNum(e.ultimo_medidor)} ${unidad(e.medidor)}</span></div>
      ${d.tele[e.id] ? lineaTele(d.tele[e.id], e) : ''}
      ${e.estado === 'bloqueado' ? `<div class="small" style="color:var(--bad);font-weight:600">Motivo: ${esc(e.motivo_bloqueo || '')}</div>` : ''}
      ${e.estado === 'fuera_servicio' && e.motivo_bloqueo ? `<div class="small muted">Motivo: ${esc(e.motivo_bloqueo)}</div>` : ''}</div>
      <div class="row" style="justify-content:flex-end"><button class="btn sm ghost" data-act="admEqPl" data-id="${e.id}">Checklist</button><button class="btn sm ghost" data-act="equipoFicha" data-id="${e.id}">Ficha</button><button class="btn sm ghost" data-act="etqUno" data-id="${e.id}">QR</button>${ot ? `<button class="btn sm ghost" data-act="otAbrirPanel" data-id="${ot.id}">OT ${ot.numero}</button>` : e.estado === 'bloqueado' ? `<button class="btn sm dark" data-act="otDesdeEquipo" data-id="${e.id}">Orden de trabajo</button>` : ''}${e.estado === 'bloqueado' ? `<button class="btn sm primary" data-act="admLiberar" data-id="${e.id}">Liberar</button>`
        : `<button class="btn sm ghost" data-act="admServicio" data-id="${e.id}">${e.estado === 'fuera_servicio' ? 'Volver a servicio' : 'Fuera de servicio'}</button>`}</div>
      ${a.eqPl && a.eqPl.id === e.id ? `<div style="grid-column:1/-1" class="row"><label class="f" style="flex:1 1 260px">Checklist de ${esc(e.codigo)}<select class="inp" id="eqpl-sel" data-eqpl="clave">${opcionesPlantilla(Object.values(d.plantillas).filter(p => p.medidor === e.medidor), a.eqPl.clave)}</select></label>
        <button class="btn sm" data-act="admCancelar">Cancelar</button><button class="btn sm primary" data-act="admEqPlOk">Guardar</button></div>` : ''}
      ${a.liberar === e.id ? `<div style="grid-column:1/-1;display:flex;flex-direction:column;gap:8px"><label class="f">¿Qué se reparó?<textarea class="inp" id="lib-nota" data-ad="nota" placeholder="Ej.: se cambió la manguera del cilindro de pluma">${esc(a.nota)}</textarea></label>
        <div class="row"><button class="btn sm" data-act="admCancelar">Cancelar</button><button class="btn sm primary" data-act="admLiberarOk" data-id="${e.id}">Liberar equipo</button></div></div>` : ''}</div>`;
  }).join('');
  const n = a.addEq, pls = Object.values(d.plantillas).sort((x, y) => x.nombre.localeCompare(y.nombre));
  const form = n ? `<section class="card"><h2>Nuevo equipo</h2><div class="form-grid">
      <label class="f">Código interno<input class="inp" id="ne-cod" data-ne="codigo" value="${esc(n.codigo)}" placeholder="EX-01" maxlength="16"></label>
      <label class="f">Checklist<select class="inp" id="ne-tipo" data-ne="plantilla" data-vivo>${opcionesPlantilla(pls, n.plantilla)}</select></label>
      <label class="f">Nombre (marca y modelo)<input class="inp" id="ne-nom" data-ne="nombre" value="${esc(n.nombre)}" placeholder="Excavadora John Deere 210G"></label>
      <label class="f">N.º de serie / PIN <small>Para vincular con John Deere o Caterpillar</small><input class="inp" id="ne-serie" data-ne="serie" value="${esc(n.serie)}"></label>
      <label class="f">Patente <small>Si tiene</small><input class="inp" id="ne-pat" data-ne="patente" value="${esc(n.patente)}"></label>
      <label class="f">${(d.plantillas[n.plantilla] || {}).medidor === 'km' ? 'Odómetro actual (km)' : 'Horómetro actual (h)'}<input class="inp num" id="ne-med" type="number" inputmode="decimal" data-ne="med" value="${esc(n.med)}"></label></div>
      ${n.err ? `<p class="err">${esc(n.err)}</p>` : ''}<div class="row"><button class="btn sm" data-act="admEqCancelar">Cancelar</button><button class="btn sm primary" data-act="admEqGuardar">Guardar equipo</button></div></section>` : '';
  return `${Alq.vAlquileres()}${vJd()}${Cat.vCat()}${form}<section class="card"><div class="row" style="justify-content:space-between"><h2>Flota (${d.equipos.length})</h2><div class="row">${d.equipos.length ? '<button class="btn sm" data-act="etqTodas">Etiquetas QR</button>' : ''}${n ? '' : '<button class="btn sm dark" data-act="admEqNuevo">Agregar equipo</button>'}</div></div>
    ${d.equipos.length > 8 ? `<input class="inp" id="adm-busca-eq" type="search" data-buscar=".eqrow[data-q]" placeholder="Buscar por código, nombre, patente o serie" value="${esc(a.buscaEq || '')}" autocomplete="off"><p class="muted small" data-sin-resultados hidden>Ningún equipo coincide con la búsqueda.</p>` : ''}
    ${d.equipos.length ? `<div>${rows}</div>` : '<div class="empty">Todavía no hay equipos. Agregá el primero.</div>'}</section>`;
}

// Las plantillas de la empresa primero; después las estándar de Operapto.
function opcionesPlantilla(pls, actual) {
  const o = p => `<option value="${esc(p.clave)}" ${actual === p.clave ? 'selected' : ''}>${esc(p.nombre)}</option>`;
  const ord = (x, y) => x.nombre.localeCompare(y.nombre), propias = pls.filter(p => p.empresa_id).sort(ord), est = pls.filter(p => !p.empresa_id).sort(ord);
  return (propias.length ? `<optgroup label="Plantillas de tu empresa">${propias.map(o).join('')}</optgroup>` : '') + `<optgroup label="Estándar de Operapto">${est.map(o).join('')}</optgroup>`;
}
function hace(t) {
  const m = Math.round((Date.now() - new Date(t)) / 60000);
  return m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `el ${fFecha(t)}`;
}
function lineaTele(l, e) {
  const p = [];
  if (l.horas != null) p.push(`<span class="num">${fNum(l.horas)} h</span>`);
  if (l.odometro_km != null && e.medidor === 'km') p.push(`<span class="num">${fNum(l.odometro_km)} km</span>`);
  if (l.combustible_pct != null) p.push(`combustible ${fNum(l.combustible_pct)}%`);
  if (l.lat != null) p.push(`<a href="${mapsUrl(l.lat, l.lng)}" target="_blank" rel="noopener">ubicación ↗</a>`);
  return `<div class="small tele">${l.proveedor === 'caterpillar' ? 'Cat VisionLink' : 'JDLink'} ${hace(l.medido_en)}: ${p.join(' · ')}</div>`;
}
function vJd() {
  const a = T(), c = a.d.jd, adm = esAdmin();
  const est = !c || c.estado === 'desconectada' ? ['', 'No conectado'] : c.estado === 'conectada' ? ['ok', 'Conectado'] : c.estado === 'pendiente' ? ['warn', 'Autorización pendiente'] : ['bad', 'Error'];
  const sinV = c && c.maquinas_sin_vincular && c.maquinas_sin_vincular.length ? c.maquinas_sin_vincular : [];
  return `<section class="card"><div class="row" style="justify-content:space-between"><div><h2>John Deere JDLink</h2>
      <p class="small muted">Horas de motor, ubicación y combustible de cada máquina, para controlar los checklists. Se vincula por N.º de serie / PIN.</p></div>
      <span class="chip ${est[0]}">${est[1]}</span></div>
    ${c && c.error ? `<div class="badbox">${esc(c.error)}</div>` : ''}
    ${c && c.ultima_sync ? `<p class="small muted">Última actualización ${hace(c.ultima_sync)}.</p>` : ''}
    ${sinV.length ? `<div class="warnbox"><b>${sinV.length} máquina${sinV.length > 1 ? 's' : ''} de JDLink sin vincular.</b> Cargá su número de serie en el equipo correspondiente:
      <ul style="margin:6px 0 0;padding-left:18px">${sinV.slice(0, 10).map(m => `<li><span class="mono">${esc(m.pin || m.serie || '—')}</span> ${esc([m.oem, m.modelo].filter(Boolean).join(' '))}</li>`).join('')}</ul></div>` : ''}
    <div class="row">${c && ['conectada', 'error'].includes(c.estado) ? `<button class="btn sm dark" data-act="admJdSync" ${a.jdOcupado ? 'disabled' : ''}>${a.jdOcupado ? 'Actualizando…' : 'Actualizar ahora'}</button>` : ''}
      ${adm ? `<button class="btn sm ${c && c.estado === 'conectada' ? 'ghost' : 'primary'}" data-act="admJdConectar" ${a.jdOcupado ? 'disabled' : ''}>${c && c.estado !== 'desconectada' ? 'Volver a conectar' : 'Conectar John Deere'}</button>` : ''}
      ${adm && c && c.estado !== 'desconectada' ? `<button class="btn sm ghost" data-act="admJdDesconectar">${a.confirm === 'jd' ? 'Tocá de nuevo para desconectar' : 'Desconectar'}</button>` : ''}</div></section>`;
}

function vAvisos() {
  const av = T().d.avisos;
  if (!av.length) return '';
  const est = { pendiente: ['warn', 'Pendiente'], enviada: ['ok', 'Enviado'], sin_destinatarios: ['', 'Sin destinatarios'], error: ['bad', 'Error'] };
  const sinEnvio = av.some(x => x.estado === 'pendiente' && Date.now() - new Date(x.creada_en) > 10 * 60000);
  return `<section class="card flat"><h3>Avisos por correo</h3>
    ${sinEnvio ? '<p class="small warnbox">Hay avisos sin enviar. El envío de correos todavía no está configurado (ver operaciones).</p>' : ''}
    <div>${av.map(x => `<div class="att" style="grid-template-columns:1fr auto"><div><div class="t">${x.tipo === 'resumen_diario' ? 'Resumen del día' : esc(x.datos.codigo || '') + ' bloqueado'}</div><div class="s">${fFecha(x.creada_en)} ${fHora(x.creada_en)}${x.tipo === 'resumen_diario' ? '' : ' · ' + esc(x.datos.operario || '')}</div></div><span class="chip ${est[x.estado][0]}">${est[x.estado][1]}</span></div>`).join('')}</div></section>`;
}

function vPersonal() {
  const a = T(), d = a.d, adm = esAdmin(), n = a.addPer;
  const roles = Tj.ROL_TXT;
  const gestor = m => ['dueno', 'admin', 'supervisor'].includes(m.rol);
  const asigDe = m => { const xs = d.asig.filter(x => x.miembro_id === m.id); return { eq: xs.filter(x => x.equipo_id).map(x => x.equipo_id), ob: xs.filter(x => x.obra_id).map(x => x.obra_id) }; };
  const txtAsig = m => { const s = asigDe(m); if (!s.eq.length && !s.ob.length) return '';
    const cod = s.eq.map(id => (d.equipos.find(e => e.id === id) || {}).codigo).filter(Boolean), nom = s.ob.map(id => (d.obras.find(o => o.id === id) || {}).nombre).filter(Boolean);
    return `<div class="small">${cod.length ? `Solo equipos: ${cod.map(c => `<span class="eqcode">${esc(c)}</span>`).join(' ')}` : ''}${cod.length && nom.length ? ' · ' : ''}${nom.length ? `Solo obras: ${nom.map(esc).join(', ')}` : ''}</div>`; };
  const edAsig = m => { const s = a.asig; if (!s || s.id !== m.id) return '';
    return `<div style="grid-column:1/-1;display:flex;flex-direction:column;gap:10px"><p class="small muted">Marcá los equipos y las obras que puede usar ${esc(m.nombre)}. Sin marcar nada en una lista, puede usar todos.</p>
      <fieldset class="f"><legend class="small"><b>Equipos</b></legend><div class="asig">${d.equipos.filter(e => e.activo).map(e => `<label class="check"><input type="checkbox" data-asig="eq" data-id="${e.id}" ${s.eq.includes(e.id) ? 'checked' : ''}><span>${esc(e.codigo)} <span class="small muted">${esc(e.nombre)}</span></span></label>`).join('')}</div></fieldset>
      <fieldset class="f"><legend class="small"><b>Obras</b></legend><div class="asig">${d.obras.filter(o => o.activa).map(o => `<label class="check"><input type="checkbox" data-asig="ob" data-id="${o.id}" ${s.ob.includes(o.id) ? 'checked' : ''}><span>${esc(o.nombre)}</span></label>`).join('') || '<span class="muted small">Sin obras cargadas.</span>'}</div></fieldset>
      <div class="row"><button class="btn sm" data-act="admAsigCancelar">Cancelar</button><button class="btn sm primary" data-act="admAsigGuardar">Guardar</button></div></div>`; };
  const per = d.miembros.map(m => `<div class="eqrow"><span class="eqcode">${esc(m.legajo || '—')}</span><div><b>${esc(m.nombre)}</b> <span class="chip plain">${roles[m.rol]}</span>${m.activo ? '' : ' <span class="chip">Inactivo</span>'}${m.bloqueado_en ? ' <span class="chip bad">Bloqueado por PIN</span>' : ''}
      <div class="small muted">${m.rol === 'reloj' ? 'Teléfono fijo del obrador para marcar entrada y salida' : d.consent[m.id] ? `Aceptó la política de privacidad el ${fFecha(d.consent[m.id])}` : 'Todavía no aceptó la política de privacidad'}${gestor(m) ? ` · ${m.recibir_avisos ? 'recibe avisos por correo' : 'no recibe avisos'}` : ''}</div>${txtAsig(m)}</div>
      <div class="row" style="justify-content:flex-end">${adm && m.bloqueado_en ? `<button class="btn sm primary" data-act="admDesbloquear" data-id="${m.id}">Desbloquear</button>` : ''}
      ${!gestor(m) && m.rol !== 'reloj' && m.activo ? `<button class="btn sm ghost" data-act="admAsig" data-id="${m.id}">Equipos y obras</button>` : ''}
      ${adm && gestor(m) && m.rol !== 'dueno' ? `<button class="btn sm ghost" data-act="admAvisos" data-id="${m.id}">${m.recibir_avisos ? 'Sin avisos' : 'Con avisos'}</button>` : ''}${adm && m.rol !== 'dueno' && m.legajo ? `<button class="btn sm ghost" data-act="admPin" data-id="${m.id}">Cambiar PIN</button>` : ''}${adm && !m.legajo && m.user_id !== S.user.id && (m.rol !== 'dueno' || S.m.rol === 'dueno') ? `<button class="btn sm ghost" data-act="admReset2fa" data-id="${m.id}">${a.confirm === '2fa' + m.id ? 'Tocá de nuevo para quitarle la verificación' : 'Restablecer verificación'}</button>` : ''}
      ${adm && ['operario', 'mecanico', 'personal', 'supervisor'].includes(m.rol) ? `<button class="btn sm ghost" data-act="admCosto" data-id="${m.id}">${d.costoPersonal[m.id] != null ? `$ ${fNum(d.costoPersonal[m.id])}/h` : 'Costo/h'}</button>` : ''}
      ${adm && m.rol !== 'dueno' ? `<button class="btn sm ghost" data-act="admActivo" data-id="${m.id}">${m.activo ? 'Desactivar' : 'Activar'}</button>` : ''}</div>
      ${a.pin && a.pin.id === m.id ? `<div style="grid-column:1/-1" class="row"><input class="inp num" id="pin-nuevo" data-pin="pin" inputmode="numeric" maxlength="6" placeholder="Nuevo PIN (6 números)" value="${esc(a.pin.pin)}" style="flex:1 1 180px">
        <button class="btn sm" data-act="admCancelar">Cancelar</button><button class="btn sm primary" data-act="admPinOk">Guardar</button></div>` : ''}${edAsig(m)}${a.costo && a.costo.id === m.id ? `<div style="grid-column:1/-1" class="row"><label class="f" style="flex:1 1 220px">Costo por hora de ${esc(m.nombre)} <small>Sueldo y cargas sociales divididos por las horas del mes. Solo lo ve administración.</small><input class="inp num" id="costo-h" type="number" inputmode="decimal" data-costo="v" value="${esc(a.costo.v)}"></label>
        <button class="btn sm" data-act="admCancelar">Cancelar</button><button class="btn sm primary" data-act="admCostoOk">Guardar</button></div>` : ''}</div>`).join('');
  const form = n ? `<div class="form-grid"><label class="f">Nombre y apellido<input class="inp" id="np-nom" data-np="nombre" value="${esc(n.nombre)}"></label>
      <label class="f">Legajo<input class="inp" id="np-leg" data-np="legajo" value="${esc(n.legajo)}" autocapitalize="none"></label>
      <label class="f">PIN de 6 números<input class="inp num" id="np-pin" data-np="pin" inputmode="numeric" maxlength="6" value="${esc(n.pin)}"></label>
      <label class="f">Rol<select class="inp" id="np-rol" data-np="rol"><option value="operario" ${n.rol === 'operario' ? 'selected' : ''}>Operario</option><option value="mecanico" ${n.rol === 'mecanico' ? 'selected' : ''}>Mecánico (taller)</option><option value="supervisor" ${n.rol === 'supervisor' ? 'selected' : ''}>Supervisor</option><option value="personal" ${n.rol === 'personal' ? 'selected' : ''}>Personal de obra (solo marca entrada y salida)</option><option value="reloj" ${n.rol === 'reloj' ? 'selected' : ''}>Reloj del obrador (teléfono fijo para marcar)</option></select></label></div>
      ${n.err ? `<p class="err">${esc(n.err)}</p>` : ''}<div class="row"><button class="btn sm" data-act="admPerCancelar">Cancelar</button><button class="btn sm primary" data-act="admPerGuardar" ${n.ocupado ? 'disabled' : ''}>Dar de alta</button></div>`
    : adm ? '<button class="btn sm dark" data-act="admPerNuevo" style="align-self:flex-start">Dar de alta a una persona</button>' : '';
  return `${Imp.vImportar()}<div class="cols"><section class="card"><div class="row" style="justify-content:space-between"><h2>Personal (${d.miembros.length})</h2><div class="row">${adm && !a.imp ? '<button class="btn sm ghost" data-act="impAbrir">Importar desde Excel</button>' : ''}<button class="btn sm ghost" data-act="kitAbrir">Kit de arranque</button></div></div>
      <p class="small muted">Operarios, mecánicos, personal de obra y relojes del obrador entran con el código de empresa <b class="mono">${esc(S.m.empresa.slug)}</b>, su legajo y su PIN.</p>${form}${per ? `<div>${per}</div>` : ''}</section>
    <div class="stack">${Seg.vSeguridad()}<section class="card"><h2>Obras</h2>${d.obras.length ? `<div>${d.obras.map(o => `<div class="att" style="grid-template-columns:1fr auto"><div><div class="t">${esc(o.nombre)}${o.activa ? '' : ' <span class="chip">Cerrada</span>'}</div><div class="s">${o.presupuesto_mensual != null ? `Presupuesto $ ${fNum(o.presupuesto_mensual)} por mes` : 'Sin presupuesto'}</div>
        ${a.presu && a.presu.id === o.id ? `<div class="row"><input class="inp num" id="presu-v" type="number" inputmode="decimal" data-presu="v" value="${esc(a.presu.v)}" placeholder="$ por mes" style="width:160px"><button class="btn sm" data-act="admCancelar">Cancelar</button><button class="btn sm primary" data-act="admPresuOk">Guardar</button></div>` : ''}</div>
        <div class="row">${adm ? `<button class="btn sm ghost" data-act="admPresu" data-id="${o.id}">Presupuesto</button>` : ''}<button class="btn sm ghost" data-act="admObra" data-id="${o.id}">${o.activa ? 'Cerrar' : 'Reabrir'}</button></div></div>`).join('')}</div>` : '<p class="muted">Sin obras cargadas.</p>'}
      <div class="row"><input class="inp" id="nueva-obra" data-ad="nuevaObra" value="${esc(a.nuevaObra)}" placeholder="Nombre de la obra" style="flex:1 1 200px"><button class="btn sm dark" data-act="admObraNueva">Agregar</button></div></section></div></div>`;
}

function vDetalle() {
  const a = T(), det = a.det;
  if (!det) return '<p class="muted">Cargando…</p>';
  if (det.err) return `<div class="badbox">${esc(det.err)}</div>`;
  const j = det.j, u = unidad(j.equipo.medidor), url = p => p && det.urls[p];
  const flags = [j.rapido ? `<span class="chip warn">Checklist en ${fDur(j.dur_checklist_s)}</span>` : '', j.lat == null ? '<span class="chip warn">Sin GPS</span>' : ''].join('');
  const fallas = j.fallas.map(f => `<div class="fl">${f.critica ? '<span class="crit">CRÍTICO</span>' : f.grave ? '<span class="crit alerta">ADVERTENCIA</span>' : ''}<b>${esc(f.texto)}</b><span class="small muted">${esc(f.seccion || (f.origen === 'cierre' ? 'Reportada al cierre' : ''))}</span><span>${esc(f.nota)}</span>
    ${url(f.foto_path) ? `<img src="${url(f.foto_path)}" alt="Foto de la falla" style="max-width:260px;border-radius:8px">` : ''}
    ${f.estado === 'reparada' ? `<span class="chip ok">Reparada ${fFecha(f.reparada_en)}${f.reparacion ? ': ' + esc(f.reparacion) : ''}</span>` : '<span class="chip warn">Abierta</span>'}</div>`).join('');
  const all = j.plantilla.secciones.map(s => s.items.map(i => { const r = j.respuestas[i.id] || {}; return `<div><span>${i.critico ? '<span class="crit">C</span>' : ''}${esc(i.texto)}</span><span class="chip ${r.v === 'ok' ? 'ok' : r.v === 'falla' ? 'bad' : 'plain'}">${r.v === 'ok' ? 'Bien' : r.v === 'falla' ? 'Falla' : r.v === 'na' ? 'N/A' : '—'}</span></div>`; }).join('')).join('');
  return `<section class="card"><div class="row" style="justify-content:space-between"><div><p class="eyebrow">${fFecha(j.inicio)} · ${fHora(j.inicio)} h</p><h1>${esc(j.equipo.codigo)} · ${esc(j.equipo.nombre)}</h1></div><div class="row">${chipRes(j.resultado)}<button class="btn sm ghost no-print" data-act="jornadaImprimir">Imprimir / PDF</button></div></div>
    ${flags ? `<div class="row">${flags}</div>` : ''}
    <dl class="kv"><dt>Operario</dt><dd>${esc((j.operario || {}).nombre)}${(j.operario || {}).legajo ? ' · legajo ' + esc((j.operario || {}).legajo) : ''}</dd><dt>Obra</dt><dd>${esc(j.obra ? j.obra.nombre : '—')}</dd>
      <dt>Plantilla</dt><dd>${esc(j.plantilla.nombre)} v${j.plantilla.version} · ${j.total_items} puntos</dd>
      <dt>Checklist</dt><dd>${fDur(j.dur_checklist_s)}${j.motivo_rapido ? ` · "${esc(j.motivo_rapido)}"` : ''}</dd>
      <dt>Estado</dt><dd>${j.estado === 'abierta' ? 'Jornada en curso' : j.estado === 'cerrada' ? `Cerrada ${fHora(j.fin)} h` : 'Rechazada: equipo bloqueado'}</dd>
      <dt>${j.equipo.medidor === 'km' ? 'Odómetro' : 'Horómetro'}</dt><dd class="num">${fNum(j.med_ini)} → ${j.med_fin != null ? fNum(j.med_fin) : '…'} ${u}${j.uso != null ? ` (${fNum(j.uso)} ${u})` : ''}</dd>
      ${j.lectura_estado ? `<dt>Lectura de la foto</dt><dd>${{ ok: `<span class="chip ok">Coincide</span> la foto dice ${fNum(j.lectura_foto)} ${u}`, diferente: `<span class="chip bad">No coincide</span> la foto dice <b>${fNum(j.lectura_foto)} ${u}</b>`,
        ilegible: '<span class="chip plain">No se pudo leer</span>', error: '<span class="chip plain">No se pudo leer</span>', omitida: '<span class="chip plain">Sin foto</span>' }[j.lectura_estado]}${j.lectura_nota ? ` <span class="small muted">· ${esc(j.lectura_nota)}</span>` : ''}</dd>` : ''}
      ${j.litros != null ? `<dt>Combustible</dt><dd class="num">${fNum(j.litros)} L</dd>` : ''}
      <dt>Ubicación</dt><dd>${j.lat != null ? `<span class="num">${j.lat.toFixed(5)}, ${j.lng.toFixed(5)}</span> ±${Math.round(j.precision_m || 0)} m · <a href="${mapsUrl(j.lat, j.lng)}" target="_blank" rel="noopener">Ver mapa ↗</a>` : `Sin GPS · ${esc(j.ubic_ref || '—')}`}</dd>
      <dt>Recibido</dt><dd>${fFecha(j.recibido_en)} ${fHora(j.recibido_en)} h</dd></dl>
    ${j.novedades ? `<div class="card flat"><b>Novedades al cierre:</b> ${esc(j.novedades)}</div>` : ''}</section>
    <div class="det-grid">
      ${(() => {
        const items = j.plantilla.secciones.flatMap(s => s.items);
        const fotos = [j.medidor_foto_path ? [j.medidor_foto_path, j.equipo.medidor === 'km' ? 'Odómetro' : 'Horómetro'] : null,
          ...items.map(i => j.respuestas[i.id] && j.respuestas[i.id].foto ? [j.respuestas[i.id].foto, i.texto] : null)].filter(x => x && url(x[0]));
        return fotos.length ? `<section class="card flat galeria-card" style="grid-column:1/-1"><h3>Fotos del checklist (${fotos.length})</h3><div class="galeria">${fotos.map(([pth, t]) =>
          `<a href="${url(pth)}" target="_blank" rel="noopener"><img src="${url(pth)}" alt="${esc(t)}" loading="lazy"><span>${esc(t)}</span></a>`).join('')}</div></section>` : '';
      })()}

      <section class="card flat"><h3>Fallas (${j.fallas.length})</h3>${fallas || '<p class="muted">Sin fallas registradas.</p>'}
        <details><summary>Ver los ${j.total_items} puntos</summary><div class="allitems">${all}</div></details></section>
      <section class="card flat"><h3>Foto y firma</h3>${url(j.selfie_path) ? `<img src="${url(j.selfie_path)}" alt="Foto del operario con el equipo">` : '<div class="empty">Foto no disponible</div>'}
        ${url(j.firma_path) ? `<div class="firma-img"><img src="${url(j.firma_path)}" alt="Firma del operario"></div>` : ''}<p class="small muted">Firmó la declaración jurada de revisión personal.</p></section>
    </div>`;
}

/* ------------------------------------------------------------ acciones */
async function rpc(nombre, args, ok) {
  const { error } = await sb.rpc(nombre, args);
  if (error) { toast(msgError(error), 6000); return false; }
  if (ok) toast(ok);
  await cargar(); return true;
}
export const A = {
  admRecargar: () => cargar(),
  admTab: async b => {
    const a = T(); a.tab = b.dataset.k; a.confirm = null; a.ed = null; render();
    if (a.tab === 'jornadas') { a.jornadas = null; render(); await cargarJornadas(); render(); }
    if (a.tab === 'plantillas') Ed.cargarPlantillas();
    if (a.tab === 'mantenimiento') Mt.cargarMant();
    if (a.tab === 'indicadores') Ind.cargarIndicadores();
    if (a.tab === 'combustible') Cb.cargarCombustible();
    if (a.tab === 'taller') { a.ot ||= { filtro: 'abiertas', lista: null, det: null, nueva: null }; a.ot.det = null; Tal.cargarTaller(); }
    if (a.tab === 'costos') Cs.cargarCostos();
    if (a.tab === 'mapa') Mapa.cargarMapa();
    if (a.tab === 'personal') Seg.cargarSeguridad();
    if (a.tab === 'auditoria') Au.cargarAuditoria();
    if (a.tab === 'asistencia') Tj.cargarAsistencia();
    if (a.tab === 'rapido') Rap.cargarRapido();
    if (a.tab === 'indicadores' && a.indSub === 'uso') Met.cargarMetricas();
  },
  ...Rap.A, ...Cr.A, ...Kit.A, ...Alq.A, ...Ed.A, ...Mt.A, ...Ind.A, ...Rep.A, ...Cb.A, ...Cs.A, ...Mapa.A, ...Rd.A, ...Au.A, ...Cat.A, ...Imp.A,
  admAsig: b => { const a = T(), xs = a.d.asig.filter(x => x.miembro_id === b.dataset.id); a.asig = { id: b.dataset.id, eq: xs.filter(x => x.equipo_id).map(x => x.equipo_id), ob: xs.filter(x => x.obra_id).map(x => x.obra_id) }; render(); },
  admAsigCancelar: () => { T().asig = null; render(); },
  admAsigGuardar: async () => { const a = T(), s = a.asig; if (await rpc('asignar', { p_miembro: s.id, p_equipos: s.eq, p_obras: s.ob }, s.eq.length || s.ob.length ? 'Asignación guardada.' : 'Sin restricciones: puede usar todos los equipos y obras.')) { a.asig = null; render(); } },
  csExcel: () => { const c = T().cs; return exportarExcel({ desde: c.desde, hasta: c.hasta, obra: c.obra || '', obraNombre: c.obra && (T().d.obras.find(o => o.id === c.obra) || {}).nombre }); },
  etqUno: b => { T().etiquetas = [b.dataset.id]; render(); },
  etqTodas: () => { T().etiquetas = T().d.equipos.filter(e => e.activo).map(e => e.id); render(); },
  etqCerrar: () => { T().etiquetas = null; render(); },
  etqImprimir: () => window.print(),
  admDesbloquear: async b => { await rpc('desbloquear_miembro', { p_miembro: b.dataset.id }, 'Legajo desbloqueado. Ya puede volver a entrar.'); },
  admAvisos: async b => {
    const m = T().d.miembros.find(x => x.id === b.dataset.id);
    const { error } = await sb.from('miembros').update({ recibir_avisos: !m.recibir_avisos }).eq('id', m.id);
    if (error) return toast(msgError(error)); cargar();
  },
  admVer: b => { T().detalle = b.dataset.id; cargarDetalle(b.dataset.id); },
  admVolver: () => { T().detalle = null; T().det = null; render(); },
  admExcel: () => {
    const a = T(), f = a.f, d = a.d;
    return exportarExcel({ ...f, equipoNombre: f.equipo && (d.equipos.find(e => e.id === f.equipo) || {}).codigo,
      operarioNombre: f.operario && (d.miembros.find(m => m.id === f.operario) || {}).nombre });
  },
  inExcel: () => {
    const a = T(), f = a.ind;
    return exportarExcel({ desde: f.desde, hasta: f.hasta, obra: f.obra, obraNombre: f.obra && (a.d.obras.find(o => o.id === f.obra) || {}).nombre });
  },
  admEqPl: b => { const e = T().d.equipos.find(x => x.id === b.dataset.id); T().eqPl = { id: e.id, clave: e.plantilla_clave }; render(); },
  admEqPlOk: async () => {
    const a = T(), x = a.eqPl, e = a.d.equipos.find(q => q.id === x.id);
    if (x.clave === e.plantilla_clave) { a.eqPl = null; return render(); }
    const { error } = await sb.from('equipos').update({ plantilla_clave: x.clave }).eq('id', x.id);
    if (error) return toast(msgError(error), 6000);
    a.eqPl = null; toast(`${e.codigo} usa ahora "${(a.d.plantillas[x.clave] || {}).nombre || x.clave}" en los checklists nuevos.`, 6000); cargar();
  },
  admCosto: b => { const a = T(); a.costo = { id: b.dataset.id, v: a.d.costoPersonal[b.dataset.id] ?? '' }; render(); },
  admCostoOk: async () => {
    const a = T(), c = a.costo;
    const { error } = c.v === '' ? await sb.from('costos_personal').delete().eq('miembro_id', c.id)
      : await sb.from('costos_personal').upsert({ miembro_id: c.id, empresa_id: E(), costo_hora: +c.v, actualizado_en: new Date().toISOString() });
    if (error) return toast(msgError(error), 6000);
    a.costo = null; toast('Costo por hora guardado. Se suma como mano de obra en Costos por obra.'); if (a.cs) a.cs.datos = null; cargar();
  },
  admPresu: b => { const a = T(), o = a.d.obras.find(x => x.id === b.dataset.id); a.presu = { id: o.id, v: o.presupuesto_mensual ?? '' }; render(); },
  admPresuOk: async () => {
    const a = T(), p = a.presu;
    const { error } = await sb.from('obras').update({ presupuesto_mensual: p.v === '' ? null : +p.v }).eq('id', p.id);
    if (error) return toast(msgError(error), 6000);
    a.presu = null; toast('Presupuesto guardado.'); if (a.cs) a.cs.datos = null; cargar();
  },
  admCancelar: () => { const a = T(); a.eqPl = null; a.costo = null; a.presu = null; a.liberar = null; a.reparar = null; a.pin = null; a.nota = ''; render(); },
  admLiberar: b => { const a = T(); a.liberar = b.dataset.id; a.nota = ''; render(); },
  admLiberarOk: async b => { const a = T(); if (a.nota.trim().length < 3) return toast('Contá qué se reparó antes de liberar.'); if (await rpc('liberar_equipo', { p_equipo: b.dataset.id, p_reparacion: a.nota }, 'Equipo liberado.')) { a.liberar = null; a.nota = ''; render(); } },
  admReparar: b => { const a = T(); a.reparar = b.dataset.id; a.nota = ''; render(); },
  admRepararOk: async b => { const a = T(); if (a.nota.trim().length < 3) return toast('Contá qué se hizo.'); if (await rpc('reparar_falla', { p_falla: b.dataset.id, p_reparacion: a.nota }, 'Falla marcada como reparada.')) { a.reparar = null; a.nota = ''; render(); } },
  admServicio: async b => { const e = T().d.equipos.find(x => x.id === b.dataset.id); await rpc('cambiar_servicio', { p_equipo: e.id, p_fuera: e.estado !== 'fuera_servicio', p_motivo: null }, e.estado === 'fuera_servicio' ? 'Equipo de vuelta en servicio.' : 'Equipo fuera de servicio.'); },
  admEqNuevo: () => { T().addEq = { codigo: '', plantilla: 'excavadora', nombre: '', serie: '', patente: '', med: '', err: '' }; render(); },
  admEqCancelar: () => { T().addEq = null; render(); },
  admEqGuardar: async () => {
    const a = T(), n = a.addEq, cod = n.codigo.trim().toUpperCase().replace(/\s+/g, '-'), pl = a.d.plantillas[n.plantilla];
    n.err = !/^[A-Z0-9-]{2,16}$/.test(cod) ? 'El código lleva letras, números o guiones (ej.: EX-01).' : a.d.equipos.some(e => e.codigo === cod) ? 'Ya existe un equipo con ese código.' : !n.nombre.trim() ? 'Escribí marca y modelo.' : '';
    if (n.err) return render();
    const { error } = await sb.from('equipos').insert({ empresa_id: E(), codigo: cod, nombre: n.nombre.trim(), plantilla_clave: n.plantilla, medidor: pl.medidor,
      serie: n.serie.trim() || null, patente: n.patente.trim().toUpperCase() || null, ultimo_medidor: n.med === '' ? null : +n.med });
    if (error) { n.err = msgError(error); return render(); }
    a.addEq = null; toast('Equipo agregado.'); cargar();
  },
  admJdConectar: async () => {
    const a = T(); a.jdOcupado = true; render();
    const { data, error } = await sb.functions.invoke('johndeere', { body: { accion: 'conectar', empresa_id: E(), volver_a: location.origin + location.pathname } });
    a.jdOcupado = false;
    if (error || (data && data.error)) { render(); return toast((data && data.error) || await errorFuncion(error), 7000); }
    location.href = data.url;
  },
  admJdSync: async () => {
    const a = T(); a.jdOcupado = true; render();
    const { data, error } = await sb.functions.invoke('johndeere', { body: { accion: 'sincronizar', empresa_id: E() } });
    a.jdOcupado = false;
    if (error || (data && data.error)) toast((data && data.error) || await errorFuncion(error), 7000);
    else toast(`JDLink: ${data.vinculadas} de ${data.maquinas} máquinas actualizadas.`);
    cargar();
  },
  admJdDesconectar: async () => {
    const a = T(); if (a.confirm !== 'jd') { a.confirm = 'jd'; return render(); } a.confirm = null;
    const { data, error } = await sb.functions.invoke('johndeere', { body: { accion: 'desconectar', empresa_id: E() } });
    if (error || (data && data.error)) return toast((data && data.error) || await errorFuncion(error));
    toast('John Deere desconectado.'); cargar();
  },
  admPerNuevo: () => { T().addPer = { nombre: '', legajo: '', pin: '', rol: 'operario', err: '', ocupado: false }; render(); },
  admPerCancelar: () => { T().addPer = null; render(); },
  admPerGuardar: async () => {
    const n = T().addPer;
    n.err = n.nombre.trim().length < 2 ? 'Escribí el nombre.' : !/^[A-Za-z0-9._-]{1,30}$/.test(n.legajo.trim()) ? 'El legajo admite letras, números, punto y guion.' : !/^\d{6}$/.test(n.pin) ? 'El PIN tiene que tener 6 números.' : '';
    if (n.err) return render();
    n.ocupado = true; render();
    const { data, error } = await sb.functions.invoke('operarios', { body: { accion: 'alta', empresa_id: E(), nombre: n.nombre, legajo: n.legajo.trim(), pin: n.pin, rol: n.rol } });
    n.ocupado = false;
    if (error || (data && data.error)) { n.err = (data && data.error) || await errorFuncion(error); return render(); }
    T().addPer = null; toast(`Alta lista. Entra con: ${S.m.empresa.slug} · legajo ${n.legajo.trim()} · su PIN.`, 7000); cargar();
  },
  admReset2fa: async b => {
    const a = T(), k = '2fa' + b.dataset.id; if (a.confirm !== k) { a.confirm = k; return render(); } a.confirm = null; render();
    const { data, error } = await sb.functions.invoke('operarios', { body: { accion: 'restablecer_2fa', miembro_id: b.dataset.id } });
    if (error || (data && data.error)) return toast((data && data.error) || await errorFuncion(error), 7000);
    toast(data.factores ? 'Verificación restablecida: ya puede entrar solo con su contraseña y volver a activarla.' : 'Esa persona no tenía verificación activada.', 7000);
  },
  admPin: b => { T().pin = { id: b.dataset.id, pin: '' }; render(); },
  admPinOk: async () => {
    const p = T().pin; if (!/^\d{6}$/.test(p.pin)) return toast('El PIN tiene que tener 6 números.');
    const { data, error } = await sb.functions.invoke('operarios', { body: { accion: 'pin', miembro_id: p.id, pin: p.pin } });
    if (error || (data && data.error)) return toast((data && data.error) || await errorFuncion(error), 6000);
    T().pin = null; toast('PIN cambiado.'); render();
  },
  admActivo: async b => {
    const m = T().d.miembros.find(x => x.id === b.dataset.id);
    const { error } = await sb.from('miembros').update({ activo: !m.activo }).eq('id', m.id);
    if (error) return toast(msgError(error)); cargar();
  },
  admObraNueva: async () => {
    const a = T(), v = a.nuevaObra.trim(); if (v.length < 2) return toast('Escribí el nombre de la obra.');
    const { error } = await sb.from('obras').insert({ empresa_id: E(), nombre: v });
    if (error) return toast(msgError(error)); a.nuevaObra = ''; cargar();
  },
  admObra: async b => {
    const o = T().d.obras.find(x => x.id === b.dataset.id);
    const { error } = await sb.from('obras').update({ activa: !o.activa }).eq('id', o.id);
    if (error) return toast(msgError(error)); cargar();
  },
};
// Excel con hojas, formato y gráficos (ver excel.js).
async function exportarExcel(f) {
  const a = T(); a.excelOcupado = true; render();
  try {
    // Los costos se calculan para toda la empresa: solo van si no hay filtro de equipo u operario.
    const conCostos = !f.equipo && !f.operario;
    const [js, cargas, costos] = await Promise.all([jornadasParaExcel(f), cargasParaExcel(f), conCostos ? Cs.costosPorObra(f.desde, f.hasta) : null]);
    if (!js.length && !cargas.length) { toast('No hay datos en ese período.'); return; }
    if (costos) costos.filas = Cs.conTarjetero(costos).map(c => c.tarjetero ? { ...c, equipo: `Mano de obra del tarjetero (${fNum(c.horas)} h)`, costo_equipo: 0, tarifa_hora: null, tarifa_dia: null } : c);
    if (costos && f.obra) costos.filas = costos.filas.filter(c => c.obra_id === f.obra);
    const blob = await generarExcel(js, f, cargas, costos);
    const slug = S.m.empresa.slug;
    descargar(`operapto-${slug}-${f.desde}-al-${f.hasta}.xlsx`, blob, blob.type);
    toast(`Excel descargado: ${js.length} jornada${js.length === 1 ? '' : 's'}.`);
  } catch (e) { toast('No se pudo armar el Excel: ' + msgError(e), 6000); }
  finally { a.excelOcupado = false; render(); }
}
async function errorFuncion(error) {
  try { const b = await error.context.json(); return b.error || error.message; } catch { return msgError(error); }
}

export function alEscribir(el, v) {
  const a = T(); if (!a) return false;
  if (Cr.alEscribir(el, v) || Alq.alEscribir(el, v) || Kit.alEscribir(el, v) || Rap.alEscribir(el, v) || Ed.alEscribir(el, v) || Mt.alEscribir(el, v) || Ind.alEscribir(el, v) || Cb.alEscribir(el, v) || Cs.alEscribir(el, v) || Rd.alEscribir(el, v) || Au.alEscribir(el, v) || Cat.alEscribir(el, v) || Dep.alEscribir(el, v)) return true;
  if (el.dataset.asig && a.asig) { const k = el.dataset.asig, id = el.dataset.id; a.asig[k] = v ? [...a.asig[k], id] : a.asig[k].filter(x => x !== id); return true; }
  if (el.id === 'adm-busca-eq') { a.buscaEq = v; filtrar(el.dataset.buscar, v); return true; }
  if (el.dataset.fa) { a.f[el.dataset.fa] = v; a.jornadas = null; render(); cargarJornadas().then(render); return true; }
  if (el.dataset.ne && a.addEq) { a.addEq[el.dataset.ne] = v; if (el.dataset.ne === 'plantilla') render(); return true; }
  if (el.dataset.eqpl && a.eqPl) { a.eqPl.clave = v; return true; }
  if (el.dataset.costo && a.costo) { a.costo.v = v; return true; }
  if (el.dataset.presu && a.presu) { a.presu.v = v; return true; }
  if (el.dataset.np && a.addPer) { a.addPer[el.dataset.np] = v; return true; }
  if (el.dataset.pin && a.pin) { a.pin.pin = v; return true; }
  if (el.dataset.ad) { a[el.dataset.ad] = v; return true; }
  return false;
}
