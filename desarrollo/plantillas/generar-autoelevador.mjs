// Genera la migración con la plantilla estándar "Autoelevador": node plantillas/generar-autoelevador.mjs
// Autoelevador de galpón, depósito o empaque: eléctrico, a gas o diésel/nafta (lo que no corresponde se marca "No aplica";
// por eso los puntos de energía no son críticos: un punto crítico no puede quedar como No aplica).
import { writeFileSync } from 'node:fs';

const C = (id, texto, extra = {}) => ({ id, texto, critico: true, ...extra });
const N = (id, texto, extra = {}) => ({ id, texto, critico: false, ...extra });
const A = (id, texto, extra = {}) => ({ id, texto, critico: false, alerta: true, ...extra });
const FOTO = { foto: 'obligatoria' };
const SEGUN = 'Marcá "No aplica" si tu autoelevador no es de este tipo.';

const secciones = [
  { clave: 'fotos', titulo: 'Recorrida: fotos', items: [
    N('fotos.1', 'Foto del frente (mástil y horquillas)', FOTO), N('fotos.2', 'Foto del lado izquierdo', FOTO),
    N('fotos.3', 'Foto del lado derecho', FOTO), N('fotos.4', 'Foto de atrás (contrapeso)', FOTO)] },
  { clave: 'entorno', titulo: 'Lugar de trabajo', items: [
    N('entorno.1', 'Pasillos libres y piso sin desniveles, pozos ni derrames'),
    N('entorno.2', 'Sendas peatonales señalizadas y respetadas'),
    N('entorno.3', 'Zona de carga de baterías o de garrafas ventilada y ordenada')] },
  { clave: 'doc', titulo: 'Documentación y elementos de seguridad', items: [
    C('doc.1', 'Operador habilitado para conducir autoelevadores (carnet vigente)'),
    C('doc.2', 'Placa o tabla de capacidad de carga legible'),
    N('doc.3', 'Service / mantenimiento al día según registro'),
    N('doc.4', 'Matafuego cargado y vigente'),
    N('doc.5', 'Manual del operador disponible')] },
  { clave: 'mastil', titulo: 'Mástil, horquillas y carga (con el equipo apagado)', items: [
    C('mastil.1', 'Horquillas sin fisuras, dobladuras ni desgaste excesivo, con sus trabas', FOTO),
    C('mastil.2', 'Cadenas de elevación sin eslabones dañados, lubricadas y con tensión pareja', { ayuda: 'Mirá las dos cadenas del mástil: tienen que estar igual de tensas, sin óxido ni eslabones abiertos o duros.' }),
    C('mastil.3', 'Mástil sin fisuras; rodillos y guías en buen estado'),
    C('mastil.4', 'Respaldo de carga colocado y firme'),
    C('mastil.5', 'Cilindros y mangueras hidráulicas sin pérdidas ni roces'),
    C('mastil.6', 'Techo protector sin daños ni modificaciones')] },
  { clave: 'rodado', titulo: 'Ruedas', items: [
    N('rodado.1', 'Ruedas sin cortes, desprendimientos ni desgaste excesivo'),
    N('rodado.2', 'Tuercas de rueda completas y ajustadas')] },
  { clave: 'energia', titulo: 'Energía (según el tipo de autoelevador)', items: [
    N('energia.1', 'Eléctrico: batería cargada, con nivel de agua y bornes limpios', { ayuda: SEGUN }),
    N('energia.2', 'Eléctrico: cargador desconectado y cable guardado', { ayuda: SEGUN }),
    N('energia.3', 'Gas: garrafa bien sujeta y con la válvula en buen estado', { ayuda: SEGUN }),
    A('energia.4', 'Gas: sin olor a gas ni pérdidas en manguera y conexiones', { ayuda: SEGUN + ' Si hay olor a gas, no lo arranques y avisá.' }),
    N('energia.5', 'Diésel o nafta: combustible suficiente para la jornada', { ayuda: SEGUN })] },
  { clave: 'fluidos', titulo: 'Fluidos', items: [
    N('fluidos.1', 'Aceite hidráulico en nivel'), N('fluidos.2', 'Aceite de motor y refrigerante en nivel (si tiene motor)'),
    A('fluidos.3', 'Sin pérdidas debajo del equipo')] },
  { clave: 'cabina', titulo: 'Puesto del operador', items: [
    C('cabina.1', 'Cinturón de seguridad en buen estado y abrocha'), N('cabina.2', 'Asiento firme y regulado'),
    N('cabina.3', 'Espejos sanos y bien orientados')] },
  { clave: 'encendido', titulo: 'Con el equipo encendido', items: [
    C('encendido.1', 'Tablero sin testigos de falla', FOTO), C('encendido.2', 'Bocina funciona'),
    C('encendido.3', 'Alarma de retroceso y luz de advertencia (baliza o luz azul) funcionan'), N('encendido.4', 'Luces de trabajo funcionan')] },
  { clave: 'prueba', titulo: 'Prueba de funcionamiento (sin carga)', items: [
    C('prueba.1', 'Frenos de servicio responden'), C('prueba.2', 'Freno de estacionamiento retiene'),
    C('prueba.3', 'Dirección responde sin juego'), C('prueba.4', 'Elevación y descenso suaves, sin tirones ni ruidos'),
    C('prueba.5', 'Inclinación del mástil funciona en los dos sentidos'), N('prueba.6', 'Desplazador lateral funciona (si tiene)')] },
];
const NOTA = 'Plantilla de partida para autoelevadores eléctricos, a gas o diésel. Revisala con tu responsable de seguridad e higiene y adaptala (Copiar y editar) a tus equipos y al fabricante.';

const ids = secciones.flatMap(s => s.items.map(i => i.id));
if (new Set(ids).size !== ids.length) throw new Error('IDs repetidos');
const lit = s => "'" + String(s).replace(/'/g, "''") + "'";
writeFileSync(new URL('../supabase/migrations/20261217000035_plantilla_autoelevador.sql', import.meta.url), `-- Generado por plantillas/generar-autoelevador.mjs: no editar a mano.
-- Plantilla estándar para autoelevadores (galpón, depósito, empaque).
insert into public.plantillas (empresa_id, clave, nombre, rubro, medidor, version, secciones, nota) values
  (null, 'autoelevador', 'Autoelevador', 'otro', 'horas', 1, ${lit(JSON.stringify(secciones))}::jsonb, ${lit(NOTA)})
on conflict (empresa_id, clave, version) do nothing;
`);
const it = secciones.flatMap(s => s.items);
console.log(`autoelevador: ${it.length} puntos · ${it.filter(i => i.critico).length} críticos · ${it.filter(i => i.alerta).length} advertencias · ${it.filter(i => i.foto).length} fotos`);
