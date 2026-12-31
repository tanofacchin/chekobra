// Política de privacidad y texto del consentimiento.
// BORRADOR: revisarlo con un abogado antes del piloto. Lo marcado entre [corchetes] hay que completarlo.
// Al cambiar el texto, subir la versión acá y en public.version_privacidad() (migración nueva): todos vuelven a aceptar.
export const VERSION_PRIVACIDAD = 'v2-2026-12';
export const TITULAR = '[NOMBRE O RAZÓN SOCIAL DEL TITULAR DE OPERAPTO]';
export const CONTACTO = '[CORREO DE CONTACTO PARA PRIVACIDAD]';

// Lo que ve el operario antes de aceptar: corto y claro.
export const RESUMEN = [
  ['Qué se guarda', 'Tu nombre y legajo; una foto, la ubicación GPS y tu firma al hacer el checklist, con tus respuestas y el horómetro u odómetro; tus entradas y salidas, con hora, lugar y foto; tu foto de referencia y tu credencial, si tu empresa las usa; y las cargas de combustible, los trabajos y las novedades que registres.'],
  ['Para qué', 'Para controlar que el equipo se revisó antes de usarlo, cuidar la seguridad de todos, registrar la asistencia y calcular las horas trabajadas, controlar combustible, taller y costos, y cumplir las normas laborales y de seguridad. No se usa para publicidad ni se vende.'],
  ['Cuándo', 'La ubicación y la foto se toman solo cuando hacés un checklist, marcás entrada o salida, o cargás un registro que las pide. La app no te sigue durante la jornada. No hay reconocimiento facial automático.'],
  ['Quién lo ve', 'Los supervisores y administradores de tu empresa. Si usás una máquina alquilada a otra empresa que usa Operapto, la dueña también ve los registros hechos con esa máquina.'],
  ['Dónde', 'En servidores de Brasil. Algunas funciones usan proveedores de Estados Unidos. Esos países no están en la lista argentina de países con protección adecuada: al aceptar, consentís ese envío.'],
  ['Cuánto tiempo', 'Las fotos y ubicaciones, como máximo [PLAZO A DEFINIR]. Los demás registros, mientras tu empresa los necesite para cumplir las normas laborales y de seguridad.'],
  ['Tus derechos', 'Podés pedir ver, corregir o borrar tus datos, o retirar este consentimiento, a tu empresa o escribiendo a ' + CONTACTO + '. Si no querés aceptar, hablá con tu empresa para registrar tu trabajo de otra forma.'],
];

export function politicaHtml() {
  return `
<h1>Política de privacidad de Operapto</h1>
<p class="muted">Versión ${VERSION_PRIVACIDAD}. Borrador sujeto a revisión legal.</p>

<h2>1. Quiénes somos</h2>
<p>Operapto es un servicio de ${TITULAR} ("Operapto") que permite a empresas de construcción, minería y agro registrar
el control pre-operacional de sus máquinas y vehículos, la asistencia del personal, el combustible, el taller y los costos.</p>
<p>La <b>empresa empleadora o contratante</b> del operario es la <b>responsable</b> de los datos que se cargan en su cuenta.
Operapto actúa como <b>encargado del tratamiento</b>: guarda y procesa los datos por cuenta de esa empresa y según sus
instrucciones, en los términos de la Ley 25.326 de Protección de los Datos Personales.</p>

<h2>2. Qué datos se tratan</h2>
<ul>
  <li><b>Identificación:</b> nombre, apellido y legajo del operario; nombre y correo de supervisores y administradores.</li>
  <li><b>Fotografía:</b> una foto del operario con el equipo al iniciar la jornada; una foto al marcar entrada o salida, si la
      empresa la pide; una foto de referencia para la credencial; y fotos de equipos, fallas, medidores y trabajos.</li>
  <li><b>Ubicación:</b> coordenadas GPS y su precisión, tomadas solo al hacer un checklist, al marcar asistencia desde el celular
      o al cargar un registro que la pide. No hay seguimiento continuo.</li>
  <li><b>Firma:</b> la firma dibujada en la pantalla al confirmar el checklist.</li>
  <li><b>Asistencia:</b> entradas y salidas, forma de marcar, horas trabajadas, llegadas tarde y ausencias. La credencial lleva en
      el chip y en el QR solo un código al azar; la tarjeta impresa muestra nombre, legajo y foto.</li>
  <li><b>Datos del trabajo:</b> equipo, obra, respuestas del checklist, horómetro u odómetro, horarios de inicio y cierre,
      novedades, combustible, vales, reparaciones y vencimientos de licencias y habilitaciones.</li>
  <li><b>Costo por hora</b> de cada persona, si la empresa lo carga. Lo ve solo la administración.</li>
  <li><b>Datos técnicos:</b> fecha y hora, tipo de navegador o dispositivo, y registros de acceso.</li>
  <li><b>Datos de las máquinas</b> (si la empresa conecta telemetría, por ejemplo John Deere JDLink o Caterpillar VisionLink): horas de motor,
      ubicación y combustible de los equipos. No son datos del operario, pero se cruzan con los checklists.</li>
</ul>
<p>Operapto no pide datos sensibles en los términos del artículo 2 de la Ley 25.326 y no hace reconocimiento facial
automático. Si usás la huella o la cara para entrar, esa verificación la hace tu teléfono y tus datos biométricos no salen de él.</p>

<h2>3. Para qué se usan</h2>
<ul>
  <li>Registrar que cada equipo se inspeccionó antes de operar, por quién, cuándo y dónde.</li>
  <li>Bloquear equipos con fallas críticas y avisar a los supervisores.</li>
  <li>Cumplir las obligaciones de higiene y seguridad en el trabajo (Ley 19.587, Decreto 351/79, Decreto 911/96 y,
      en minería, Decreto 249/07).</li>
  <li>Registrar la asistencia y calcular horas normales y extras como ayuda para la liquidación de sueldos.</li>
  <li>Controlar combustible, mantenimiento y costos por obra.</li>
  <li>Detectar inconsistencias entre los checklists, los datos de las máquinas y las fotos del medidor. La lectura automática de
      la foto del medidor puede equivocarse: solo genera un aviso para que lo revise una persona.</li>
  <li>Dar soporte técnico y mantener la seguridad del servicio.</li>
</ul>
<p>Los datos <b>no se venden</b>, no se usan con fines publicitarios y no se comparten con terceros, salvo lo
indicado en los puntos 5 y 6 o cuando lo exija una autoridad competente.</p>

<h2>4. Base legal y consentimiento</h2>
<p>El tratamiento se basa en el consentimiento libre, expreso e informado del titular (art. 5, Ley 25.326), que se pide
la primera vez que ingresa y cada vez que esta política cambia, y en las obligaciones laborales y de seguridad de la empresa. Dar estos datos es voluntario, pero sin ellos no
se puede usar la app: en ese caso, la empresa define otra forma de registro. El consentimiento se puede retirar en cualquier
momento, sin efecto sobre lo ya registrado.
Queda registro de la fecha, la hora y la versión aceptada.</p>

<h2>5. Quién accede</h2>
<ul>
  <li>Los supervisores y administradores de la empresa del operario. Cada empresa ve solo sus propios datos, con la
      excepción del punto siguiente.</li>
  <li>Si una máquina se alquila entre dos empresas que usan Operapto, la <b>dueña</b> ve los registros hechos con esa máquina durante
      el alquiler, incluido el nombre de quien la operó.</li>
  <li>El operario ve sus propias jornadas.</li>
  <li>Personal técnico de Operapto, solo cuando sea necesario para dar soporte o mantener el servicio, bajo
      confidencialidad.</li>
</ul>

<h2>6. Dónde se guardan y qué proveedores intervienen</h2>
<ul>
  <li><b>Supabase:</b> base de datos, usuarios y archivos, en São Paulo, Brasil, con cifrado en tránsito y en reposo.</li>
  <li><b>Anthropic</b> (Estados Unidos): si la función está activa, lee el número en la foto del medidor. La foto lleva impresos el
      equipo, el nombre y la fecha.</li>
  <li><b>Resend</b> (Estados Unidos): si la función está activa, envía por correo los avisos a supervisores y administradores.</li>
  <li><b>GitHub, Google Fonts y OpenStreetMap:</b> publican la app, las tipografías y los mapas. Reciben datos técnicos de la conexión,
      como la dirección IP.</li>
</ul>
<p>Esto implica una transferencia internacional de datos. Brasil y Estados Unidos no figuran en la lista de países con protección
adecuada de la Agencia de Acceso a la Información Pública. Por eso la transferencia se basa en tu consentimiento expreso
(Decreto 1558/2001, art. 12). [CONFIRMAR CON ASESOR LEGAL y agregar, cuando estén firmadas, las cláusulas contractuales modelo
de la Agencia.]</p>

<h2>7. Cuánto tiempo se guardan</h2>
<p>Los registros de checklist se conservan mientras la empresa mantenga su cuenta y lo exija la normativa de seguridad
laboral. Las fotografías y ubicaciones se conservan como máximo [PLAZO A DEFINIR] y luego se eliminan. Si la empresa da
de baja su cuenta, sus datos se eliminan dentro de los [PLAZO] días siguientes, salvo obligación legal de conservarlos.</p>

<h2>8. Seguridad</h2>
<p>Se aplican medidas técnicas y organizativas para proteger los datos: separación de datos por empresa, acceso solo con
usuario y clave, bloqueo por intentos fallidos, almacenamiento privado de fotos y firmas con enlaces temporales,
registro de quién bloquea o libera cada equipo, y acceso restringido del personal técnico.</p>

<h2>9. Tus derechos</h2>
<p>Como titular de los datos podés solicitar el <b>acceso</b>, la <b>rectificación</b>, la <b>actualización</b> y la
<b>supresión</b> de tus datos (arts. 14, 15 y 16 de la Ley 25.326). El derecho de acceso puede ejercerse en forma
gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo. Podés hacerlo a través de
tu empresa o escribiendo a ${CONTACTO}. La supresión puede no proceder cuando la empresa deba conservar los registros
por obligación legal.</p>
<p>LA AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la
atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por
incumplimiento de las normas vigentes en materia de protección de datos personales.</p>

<h2>10. Cambios</h2>
<p>Si esta política cambia, la app te va a mostrar la nueva versión y te va a pedir que la aceptes antes de seguir.</p>

<h2>11. Contacto</h2>
<p>${TITULAR} · ${CONTACTO}</p>`;
}
