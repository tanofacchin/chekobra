// Uso de Operapto, semana por semana: para seguir un piloto con números.
// ¿Se hacen los checklists? ¿Cuánto tardan? ¿Se cierran las jornadas? ¿Llegan tarde por falta de señal?
// ¿Se reparan las fallas? ¿Se registra el combustible? ¿Quién dejó de usar la app?
import { esc, fFecha, fNum, toast, msgError } from './util.js';
import { sb } from './datos.js';
import { S, render } from './estado.js';

const T = () => S.adm;
const pct = (a, b) => b ? Math.round(100 * a / b) : null;
const ROL = { operario: 'Operario', mecanico: 'Mecánico', personal: 'Personal de obra' };

export async function cargarMetricas() {
  const a = T(); a.met = { datos: null };
  render();
  const { data, error } = await sb.rpc('metricas_uso', { p_empresa: S.m.empresa_id, p_semanas: 8 });
  if (error) { toast(msgError(error)); a.met.datos = { semanas: [], inactivos: [] }; } else a.met.datos = data;
  render();
}

// Semáforo de cada indicador: ok, warn o bad según lo esperable en un piloto.
const sem = (v, bien, mal, alReves = false) => v == null ? '' : (alReves ? v <= bien : v >= bien) ? 'ok' : (alReves ? v >= mal : v <= mal) ? 'bad' : 'warn';
const celda = (txt, clase = '', l = '') => `<td class="n ${clase ? 'm-' + clase : ''}" data-l="${l}">${txt}</td>`;
const durTxt = s => s == null ? '—' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s`;
const semanaTxt = s => { const d = new Date(s + 'T12:00:00'), h = new Date(d); h.setDate(h.getDate() + 6); return `${fFecha(d).slice(0, 5)} al ${fFecha(h).slice(0, 5)}`; };

export function vMetricas() {
  const a = T(), m = a.met;
  if (!m || !m.datos) { if (!m) { a.met = { datos: null }; setTimeout(cargarMetricas, 0); } return '<p class="muted">Calculando…</p>'; }
  const x = m.datos, ss = x.semanas || [], ult = ss[ss.length - 1] || {}, ant = ss[ss.length - 2] || {};
  const tot = k => ss.reduce((s, w) => s + Number(w[k] || 0), 0);
  const filas = [...ss].reverse().map(w => {
    const cerr = pct(w.checklists - w.sin_cerrar, w.checklists), envio = pct(w.tarde_envio, w.checklists), rap = pct(w.rapidos, w.checklists);
    const rep = pct(w.reparadas, w.fallas), obs = pct(w.cargas_observadas, w.cargas), act = pct(w.activos, x.personal);
    return `<tr><td data-l="Semana"><b>${semanaTxt(w.s)}</b></td>
      ${celda(fNum(w.checklists), '', 'Checklists')}${celda(durTxt(w.dur_mediana_s), sem(w.dur_mediana_s, 120, 60), 'Tiempo')}${celda(rap == null ? '—' : rap + ' %', sem(rap, 5, 20, true), 'Muy rápidos')}
      ${celda(cerr == null ? '—' : cerr + ' %', sem(cerr, 95, 80), 'Jornadas cerradas')}${celda(envio == null ? '—' : envio + ' %', sem(envio, 10, 30, true), 'Enviado tarde')}
      ${celda(w.fallas ? `${w.reparadas} de ${w.fallas}` : '—', sem(rep, 80, 50), 'Fallas reparadas')}${celda(w.horas_reparacion == null ? '—' : fNum(w.horas_reparacion) + ' h', sem(w.horas_reparacion, 24, 72, true), 'Tiempo de reparación')}
      ${celda(fNum(w.cargas), '', 'Cargas de comb.')}${celda(obs == null ? '—' : obs + ' %', sem(obs, 5, 20, true), 'Observadas')}${celda(fNum(w.marcaciones), '', 'Marcaciones')}
      ${celda(x.personal ? `${w.activos} de ${x.personal}` : '—', sem(act, 80, 50), 'Personal activo')}</tr>`;
  }).join('');
  const kpi = (v, t, k, vAnt, mejorSube = true) => { const d = vAnt != null && v != null ? v - vAnt : null;
    return `<div class="kpi"><b>${v == null ? '—' : v}${k}</b><span>${t}${d ? ` <span class="var ${(d > 0) === mejorSube ? 'baja' : 'sube'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}${k.trim() === '%' ? ' pts' : ''} vs. la anterior</span>` : ''}</span></div>`; };
  const cerrU = pct(ult.checklists - ult.sin_cerrar, ult.checklists), cerrA = pct(ant.checklists - ant.sin_cerrar, ant.checklists);
  const inact = (x.inactivos || []).map(p => `<div class="att" style="grid-template-columns:1fr auto"><div><div class="t">${esc(p.nombre)} <span class="small muted">${esc(p.legajo || '')} · ${esc(ROL[p.rol] || p.rol)}</span></div>
      <div class="s">${p.ultima ? `Último uso: ${fFecha(p.ultima)}` : 'Nunca usó la app'}</div></div><span class="chip ${p.ultima ? 'warn' : 'bad'}">${p.ultima ? 'Sin uso hace más de 7 días' : 'Sin usar'}</span></div>`).join('');
  return `<section class="solo-print"><p class="eyebrow">Uso de Operapto · ${esc(S.m.empresa.nombre)}</p><h1>Últimas ${ss.length} semanas</h1></section>
    <div class="kpis">${kpi(ult.checklists ?? 0, 'Checklists esta semana', '', ant.checklists)}${kpi(pct(ult.activos, x.personal), 'Del personal usó la app esta semana', ' %', pct(ant.activos, x.personal))}
      ${kpi(cerrU, 'Jornadas cerradas', ' %', cerrA)}${kpi(tot('fallas') ? pct(tot('reparadas'), tot('fallas')) : null, `Fallas reparadas (${ss.length} semanas)`, ' %', null)}</div>
    <section class="card"><h2>Semana por semana</h2>
      <p class="small muted">Verde: bien · amarillo: para mirar · rojo: hay que hablarlo con el equipo. El tiempo del checklist es la mediana: menos de 1 minuto suele ser un checklist hecho sin mirar.
        "Enviado tarde" es el checklist que llegó más de 30 minutos después de hacerse (sin señal en la obra).</p>
      ${ss.length ? `<div class="tabla tabla-cel met"><table><thead><tr><th>Semana</th><th class="n">Checklists</th><th class="n">Tiempo</th><th class="n">Muy rápidos</th><th class="n">Jornadas cerradas</th><th class="n">Enviado tarde</th>
        <th class="n">Fallas reparadas</th><th class="n">Tiempo de reparación</th><th class="n">Cargas de comb.</th><th class="n">Observadas</th><th class="n">Marcaciones</th><th class="n">Personal activo</th></tr></thead><tbody>${filas}</tbody></table></div>` : '<div class="empty">Todavía no hay datos.</div>'}</section>
    <section class="card"><h2>Personal que no usa la app (${(x.inactivos || []).length})</h2>
      <p class="small muted">Operarios, mecánicos y personal de obra sin checklists, cargas ni marcaciones en los últimos 7 días. Puede ser que no trabajó, o que trabajó sin registrarlo.</p>
      ${inact ? `<div>${inact}</div>` : '<p class="muted">Todos usaron la app en la última semana.</p>'}</section>`;
}
