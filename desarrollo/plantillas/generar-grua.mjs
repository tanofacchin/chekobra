// Genera la migración con la plantilla estándar "Grúa / hidroelevador (camión)": node plantillas/generar-grua.mjs
// Camión con hidrogrúa o con brazo hidroelevador (canasto). Parte de los puntos de la camioneta y suma grúa, canasto,
// elementos dieléctricos y señalización. Es un punto de partida: cada empresa la revisa con su responsable de
// seguridad e higiene (la nota se muestra en el panel).
import { writeFileSync } from 'node:fs';

const C = (id, texto, extra = {}) => ({ id, texto, critico: true, ...extra });
const N = (id, texto, extra = {}) => ({ id, texto, critico: false, ...extra });
const A = (id, texto, extra = {}) => ({ id, texto, critico: false, alerta: true, ...extra });
const FOTO = { foto: 'obligatoria' };
const SI_APLICA = 'Si el equipo no tiene canasto (es una hidrogrúa), marcá "No aplica".';

const secciones = [
  { clave: 'fotos', titulo: 'Recorrida exterior: fotos', items: [
    N('fotos.1', 'Foto del frente del equipo', FOTO), N('fotos.2', 'Foto del lado izquierdo', FOTO),
    N('fotos.3', 'Foto del lado derecho', FOTO), N('fotos.4', 'Foto de atrás', FOTO),
    N('fotos.5', 'Foto de la grúa o el brazo plegado en posición de traslado', FOTO)] },
  { clave: 'doc', titulo: 'Documentación y habilitaciones', items: [
    C('doc.1', 'Licencia de conducir profesional vigente y con la categoría correcta'),
    C('doc.2', 'Operador habilitado para operar la grúa o el hidroelevador'),
    C('doc.3', 'Certificación de la grúa o del hidroelevador vigente, con copia a bordo'),
    N('doc.4', 'VTV / RTO vigente'), N('doc.5', 'Cédula del vehículo y seguro a bordo'),
    N('doc.6', 'Matafuego cargado y vigente'), N('doc.7', 'Botiquín completo'),
    N('doc.8', 'Caja de herramientas completa', { foto: 'obligatoria', ayuda: 'Abrí la caja y sacale una foto donde se vean todas las herramientas.' })] },
  { clave: 'exterior', titulo: 'Camión: exterior', items: [
    C('exterior.1', 'Neumáticos con presión y dibujo correctos'), N('exterior.2', 'Rueda de auxilio, gato y llave de rueda'),
    N('exterior.3', 'Espejos sanos y regulados'), N('exterior.4', 'Parabrisas sin roturas en el campo visual'),
    N('exterior.5', 'Carga, herramientas y materiales asegurados en la caja'), N('exterior.6', 'Balizas triangulares (2)')] },
  { clave: 'fluidos', titulo: 'Motor y fluidos', items: [
    N('fluidos.1', 'Aceite de motor en nivel'), N('fluidos.2', 'Refrigerante en nivel'), N('fluidos.3', 'Líquido de frenos en nivel'),
    N('fluidos.4', 'Combustible suficiente'), A('fluidos.5', 'Sin pérdidas debajo del vehículo')] },
  { clave: 'grua', titulo: 'Grúa o brazo hidráulico (con el equipo apagado)', items: [
    C('grua.1', 'Estabilizadores y gatos sin golpes ni pérdidas', { ayuda: 'Mirá los cilindros de los estabilizadores: no tienen que gotear ni tener el vástago rayado o golpeado.' }),
    C('grua.2', 'Calzas o placas de apoyo de los estabilizadores a bordo'),
    C('grua.3', 'Mangueras, conexiones y cilindros de la grúa sin pérdidas ni daños', { ayuda: 'Recorré las mangueras del brazo: sin goteos, fisuras, abultamientos ni roces con la estructura.' }),
    N('grua.4', 'Aceite hidráulico en nivel'),
    C('grua.5', 'Cable sin hilos cortados, aplastamientos ni deformaciones', { foto: 'obligatoria', ayuda: 'Si el equipo no tiene cable (brazo articulado con gancho fijo), marcá "No aplica".' }),
    C('grua.6', 'Gancho sin deformaciones y con la traba de seguridad que cierra', FOTO),
    C('grua.7', 'Pernos, pasadores y estructura del brazo sin fisuras ni juego'),
    C('grua.8', 'Tabla de cargas visible en el puesto de comando'),
    N('grua.9', 'Eslingas, grilletes y accesorios de izaje en buen estado e identificados con su carga máxima')] },
  { clave: 'canasto', titulo: 'Canasto del hidroelevador (si tiene)', items: [
    C('canasto.1', 'Piso, barandas y puerta del canasto sanos y trabados', { ayuda: SI_APLICA }),
    C('canasto.2', 'Punto de anclaje del arnés firme', { ayuda: SI_APLICA }),
    C('canasto.3', 'Arnés y cola de amarre sin cortes, costuras rotas ni herrajes dañados', { ayuda: SI_APLICA })] },
  { clave: 'dielectricos', titulo: 'Elementos dieléctricos y protección personal', items: [
    A('dielectricos.1', 'Guantes dieléctricos con ensayo vigente, sin cortes ni pinchaduras', { ayuda: 'Hacé la prueba de inflado: enrollá el puño y fijate que no pierdan aire.' }),
    A('dielectricos.2', 'Mantas y cubiertas aislantes limpias y sin daños'),
    A('dielectricos.3', 'Pértiga aislante limpia, seca y con ensayo vigente'),
    N('dielectricos.4', 'Detector de tensión funcionando'),
    N('dielectricos.5', 'Protección personal de la cuadrilla: casco con barbijo, anteojos, ropa ignífuga y calzado dieléctrico')] },
  { clave: 'senal', titulo: 'Señalización de la zona de trabajo', items: [
    N('senal.1', 'Conos, cinta y carteles para delimitar la zona de izaje')] },
  { clave: 'cabina', titulo: 'Cabina (con el equipo apagado)', items: [
    C('cabina.1', 'Cinturones de seguridad funcionan'), N('cabina.2', 'Radio o celular cargado para comunicación'), N('cabina.3', 'Kit antiderrame')] },
  { clave: 'encendido', titulo: 'Con el equipo encendido', items: [
    C('encendido.1', 'Luces altas, bajas, giros, freno y retroceso'), C('encendido.2', 'Bocina funciona'),
    C('encendido.3', 'Tablero sin testigos de falla', FOTO), N('encendido.4', 'Limpiaparabrisas funciona'),
    N('encendido.5', 'Baliza giratoria funciona'), C('encendido.6', 'Alarma de retroceso funciona'),
    C('encendido.7', 'Toma de fuerza engancha y los comandos de la grúa responden suave, sin tirones'),
    C('encendido.8', 'Parada de emergencia de la grúa corta el movimiento'),
    C('encendido.9', 'Limitador de carga o de momento funciona (prueba de la alarma)', { ayuda: 'Hacé la prueba que indica el fabricante: tiene que sonar la alarma y frenar el movimiento que aumenta la carga.' }),
    C('encendido.10', 'Comandos del canasto y su parada de emergencia funcionan', { ayuda: SI_APLICA })] },
  { clave: 'prueba', titulo: 'Prueba de manejo', items: [
    C('prueba.1', 'Frenos responden de forma pareja'), C('prueba.2', 'Freno de mano retiene'), C('prueba.3', 'Dirección sin juego ni ruidos')] },
];
const NOTA = 'Plantilla de partida para camiones con hidrogrúa o hidroelevador. Revisala con tu responsable de seguridad e higiene y adaptala (Copiar y editar) a tus equipos, al fabricante y a tus procedimientos antes de usarla.';

const ids = secciones.flatMap(s => s.items.map(i => i.id));
if (new Set(ids).size !== ids.length) throw new Error('IDs repetidos');
const lit = s => "'" + String(s).replace(/'/g, "''") + "'";
const sql = `-- Generado por plantillas/generar-grua.mjs: no editar a mano.
-- Plantilla estándar para camión con hidrogrúa o hidroelevador, y nota visible en el panel para las plantillas estándar.
alter table public.plantillas add column if not exists nota text;

insert into public.plantillas (empresa_id, clave, nombre, rubro, medidor, version, secciones, nota) values
  (null, 'grua', 'Grúa / hidroelevador (camión)', 'construccion', 'km', 1, ${lit(JSON.stringify(secciones))}::jsonb, ${lit(NOTA)})
on conflict (empresa_id, clave, version) do nothing;
`;
writeFileSync(new URL('../supabase/migrations/20261207000031_plantilla_grua.sql', import.meta.url), sql);
const it = secciones.flatMap(s => s.items);
console.log(`grua: ${it.length} puntos · ${it.filter(i => i.critico).length} críticos · ${it.filter(i => i.alerta).length} advertencias · ${it.filter(i => i.foto).length} fotos`);
