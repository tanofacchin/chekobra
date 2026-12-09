// Ayuda de bienvenida: 4 pantallas según el rol, la primera vez que alguien entra (y siempre desde el botón "Ayuda").
import { esc, ls } from './util.js';
import { S, render, esGestor } from './estado.js';

const VERSION = 1;   // subirla si cambia el contenido y conviene volver a mostrarla
const k = () => `co_ayuda_${S.m.id}_${VERSION}`;
const ICONO = {
  check: '<path d="M9 12.5l2.5 2.5L16 9.5"/><rect x="4" y="4" width="16" height="16" rx="3"/>',
  falla: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  senal: '<path d="M4 18h2M9 18v-4M14 18V10M19 18V6"/>',
  fin: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  reloj: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4h3"/>',
  mapa: '<path d="M12 21s-6-5.5-6-10a6 6 0 1112 0c0 4.5-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>',
  qr: '<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h2"/>',
  llave: '<path d="M14 7a4 4 0 10-1 5l7 7 2-2-2-2 1-1-2-2-1 1-3-3"/>',
  panel: '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="4"/><rect x="13" y="10" width="7" height="10"/><rect x="4" y="13" width="7" height="7"/>',
  cel: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
  candado: '<rect x="6" y="11" width="12" height="9" rx="2"/><path d="M9 11V8a3 3 0 016 0v3"/>',
  caja: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
};
const PANTALLAS = {
  operario: [
    ['check', 'Antes de operar, el checklist', 'Tocá <b>Iniciar jornada</b>: elegí el equipo (o escaneá su QR), la obra, sacale foto al horómetro y una foto tuya con el equipo, y recorré los puntos. Lleva de 3 a 5 minutos.'],
    ['falla', 'Si algo está mal, marcalo', 'Tocá <b>Falla</b> y contá qué pasa; podés dictarlo con el micrófono. Si es un punto crítico, el equipo queda bloqueado hasta que lo revise el supervisor: es para cuidarte a vos y a la máquina.'],
    ['senal', 'Sin señal también funciona', 'Todo queda guardado en el teléfono y se envía solo cuando vuelve la señal. El punto de arriba a la derecha: <b>verde</b>, conectado; <b>amarillo</b>, esperando para enviar.'],
    ['fin', 'Al terminar, cerrá la jornada', 'Cargá el horómetro final y las novedades. El combustible se registra con <b>Registrar carga</b> (con el vale, si tu empresa lo usa), y arriba marcás entrada y salida en el tarjetero.'],
  ],
  personal: [
    ['reloj', 'Marcá al llegar y al irte', 'Tocá <b>Marcar entrada</b> cuando llegás y <b>Marcar salida</b> cuando te vas. La app toma tu ubicación y te pide una foto.'],
    ['mapa', 'Marcá desde la obra', 'Si marcás lejos de la obra o de un lugar permitido, la marcación queda pendiente hasta que la autorice el supervisor. Podés escribir el motivo.'],
    ['qr', 'Con el QR del obrador, más rápido', 'Escaneá el cartel con la cámara del celular y marcá. Sin señal, la marcación se guarda y se envía sola cuando vuelve.'],
    ['fin', 'Tus horas, a la vista', 'Abajo ves las horas de la quincena: normales y extras al 50 % y al 100 %. Son las mismas que ve la administración para el sueldo.'],
  ],
  mecanico: [
    ['llave', 'Tus órdenes de trabajo', 'Ves lo que te asignó el supervisor, con las fallas que hay que reparar y la prioridad.'],
    ['caja', 'Cargá lo que hiciste', 'Repuestos (salen del depósito con su costo), horas de trabajo y fotos. Todo suma al costo del equipo y de la obra.'],
    ['candado', 'Al terminar, el equipo se libera', 'Si no quedan fallas críticas, el equipo vuelve a estar operativo solo. Si queda alguna, el equipo sigue bloqueado.'],
    ['check', 'Checklist y tarjetero', 'Con el botón <b>Checklist</b> de arriba hacés el control de un equipo, y en la franja de arriba marcás entrada y salida.'],
  ],
  gestor: [
    ['panel', 'Qué mirar cada día', 'El <b>Resumen</b> te dice qué requiere atención: equipos bloqueados, fallas, services y vencimientos, combustible y marcaciones.'],
    ['cel', 'En el celular, la vista rápida', 'Desde el teléfono, la <b>Vista rápida</b> junta lo que hay que aprobar (vales, cargas observadas, marcaciones fuera de lugar) para resolverlo con un toque.'],
    ['candado', 'Equipo bloqueado', 'Cuando un operario marca una falla crítica, el equipo se bloquea. Se libera desde <b>Equipos</b> o al terminar la orden de trabajo en el <b>Taller</b>.'],
    ['caja', 'Para empezar', 'La tarjeta <b>Puesta en marcha</b> te guía paso a paso, y el <b>Kit de arranque</b> imprime las tarjetas de acceso, las etiquetas QR y los carteles de las obras.'],
  ],
};
const rolAyuda = () => !S.m ? null : S.m.rol === 'reloj' ? null : esGestor() && !S.modoOperario ? 'gestor' : S.m.rol === 'personal' ? 'personal' : S.m.rol === 'mecanico' && !S.modoOperario ? 'mecanico' : 'operario';

export function alEntrar() { const r = rolAyuda(); if (r && !ls.get(k(), false)) S.ayuda = { rol: r, i: 0 }; }
export const hayAyuda = () => !!rolAyuda();
export function vAyuda() {
  const a = S.ayuda, ps = PANTALLAS[a.rol], [ic, t, txt] = ps[a.i], ult = a.i === ps.length - 1;
  return `<main class="wrap ayuda"><section class="card ayuda-card" role="dialog" aria-label="Ayuda">
    <div class="ayuda-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONO[ic]}</svg></div>
    <p class="eyebrow">${a.i + 1} de ${ps.length}</p><h1>${esc(t)}</h1><p class="ayuda-txt">${txt}</p>
    <div class="ayuda-puntos">${ps.map((_, i) => `<span class="${i === a.i ? 'on' : ''}"></span>`).join('')}</div>
    <div class="row"><button class="btn" data-act="ayAtras" ${a.i ? '' : 'disabled'}>Anterior</button><button class="btn primary" data-act="ayMas">${ult ? 'Empezar' : 'Siguiente'}</button></div>
    ${ult ? '' : '<button class="linkbtn" data-act="ayFin">Saltar</button>'}</section></main>`;
}
export const A = {
  ayAbrir: () => { const r = rolAyuda(); if (r) { S.ayuda = { rol: r, i: 0 }; render(); scrollTo(0, 0); } },
  ayAtras: () => { S.ayuda.i = Math.max(0, S.ayuda.i - 1); render(); },
  ayMas: () => { const a = S.ayuda; if (a.i < PANTALLAS[a.rol].length - 1) { a.i++; render(); } else A.ayFin(); },
  ayFin: () => { ls.set(k(), true); S.ayuda = null; render(); },
};
