// Textos legales. Describen el funcionamiento REAL de la plataforma.
// IMPORTANTE: son una base de trabajo; deben ser revisados por un abogado de tu país antes de vender.
// El nombre legal, el país y el correo de contacto vienen de LEGAL_NAME, LEGAL_COUNTRY y CONTACT_EMAIL (.env).
export const LEGAL_UPDATED = '9 de diciembre de 2026';

const pro = (cfg) => `US$${cfg.billing.monthly.price} al mes o US$${cfg.billing.yearly.price} al año`;

// Proveedores de IA que intervienen según la configuración real del servidor.
const COMPANY = { OpenAI: 'OpenAI', Groq: 'Groq', Claude: 'Anthropic' };
function aiProviders(cfg) {
  const t = cfg?.ai?.transcriptionProvider, a = cfg?.ai?.aiProvider;
  const items = [];
  if (t) items.push(`<li><b>${COMPANY[t]}:</b> recibe el audio de tus videos para transcribirlo (subtítulos).</li>`);
  if (a) {
    const use = 'recibe la transcripción con marcas de tiempo para elegir los mejores momentos y, si lo pides, el texto de un clip para escribir el título, la descripción y los hashtags';
    if (a === t) items[0] = `<li><b>${COMPANY[a]}:</b> recibe el audio de tus videos para transcribirlo (subtítulos) y ${use.replace('recibe ', '')}.</li>`;
    else items.push(`<li><b>${COMPANY[a]}:</b> ${use}.</li>`);
  }
  return items.join('\n      ');
}

export const LEGAL = {
  terminos: ({ name, contact, country, plans }) => `
    <h1>Términos del servicio</h1>
    <p>Estos términos regulan el uso de VIRALCLIP AI (el «Servicio»), ofrecido por ${name}${country ? `, con domicilio en ${country}` : ''}. Al crear una cuenta aceptas estos términos.</p>
    <h2>1. El Servicio</h2>
    <p>VIRALCLIP AI permite subir videos, detectar fragmentos destacados, recortarlos, convertirlos a formato vertical, añadir subtítulos automáticos y descargarlos. La detección con inteligencia artificial y los subtítulos dependen de proveedores externos y pueden contener errores: revisa cada clip antes de publicarlo.</p>
    <h2>2. Tu cuenta</h2>
    <p>Debes ser mayor de edad en tu país (o contar con autorización de tu tutor) y dar datos veraces. Eres responsable de mantener tu contraseña en secreto y de la actividad de tu cuenta.</p>
    <h2>3. Tu contenido</h2>
    <ul>
      <li>Conservas todos los derechos sobre los videos que subes y los clips que generas.</li>
      <li>Nos concedes únicamente el permiso necesario para almacenar y procesar tu contenido con el fin de prestarte el Servicio.</li>
      <li>Declaras que tienes los derechos necesarios sobre el contenido (imagen, música, voz y material de terceros).</li>
      <li>Está prohibido subir contenido ilegal, que infrinja derechos de terceros, que explote a menores, que incite al odio o a la violencia, o que contenga software malicioso. Podemos suspender cuentas que incumplan estas normas y retirar contenido ante una notificación válida de infracción.</li>
    </ul>
    <h2>4. Planes y pagos</h2>
    <p>El plan Gratis tiene los límites que se muestran en la página de planes. El plan Pro cuesta ${pro(plans)}. Se cobra por adelantado mediante PayPal y se renueva automáticamente hasta que lo canceles. Puedes cancelar la renovación en cualquier momento desde tu cuenta: conservas Pro hasta el final del periodo pagado. Si un cobro falla, PayPal puede suspender la suscripción, y con ella el acceso Pro. Los precios pueden cambiar con aviso previo, y el cambio se aplica a partir de la siguiente renovación.</p>
    <h2>5. Disponibilidad</h2>
    <p>Trabajamos para que el Servicio esté disponible y funcione correctamente, pero no garantizamos que esté libre de interrupciones o errores. Guarda copia de los clips que quieras conservar.</p>
    <h2>6. Responsabilidad</h2>
    <p>En la medida permitida por la ley, nuestra responsabilidad total frente a ti se limita al importe que nos hayas pagado en los 12 meses anteriores a la reclamación. No respondemos del uso que hagas de los clips ni de las decisiones de las plataformas donde los publiques.</p>
    <h2>7. Baja</h2>
    <p>Puedes eliminar tu cuenta en cualquier momento desde «Cuenta». Al hacerlo se cancela la renovación y se borran tus videos y clips.</p>
    <h2>8. Cambios y contacto</h2>
    <p>Si cambiamos estos términos te lo avisaremos con antelación razonable. Para cualquier consulta escribe a ${contact}.</p>`,

  privacidad: ({ name, contact, plans: cfg }) => `
    <h1>Política de privacidad</h1>
    <p>${name} es responsable del tratamiento de los datos personales que se recogen en VIRALCLIP AI.</p>
    <h2>Qué datos tratamos</h2>
    <ul>
      <li><b>Cuenta:</b> nombre, correo electrónico y contraseña (guardada solo como hash cifrado con scrypt).</li>
      <li><b>Contenido:</b> los videos que subes, sus transcripciones y los clips generados.</li>
      <li><b>Pagos:</b> el identificador y el estado de tu suscripción en PayPal. <b>No recibimos ni guardamos los datos de tu tarjeta ni de tu cuenta de PayPal.</b></li>
      <li><b>Técnicos:</b> una cookie de sesión imprescindible para mantenerte conectado. No usamos cookies publicitarias ni de seguimiento.</li>
    </ul>
    <h2>Para qué los usamos</h2>
    <p>Para prestarte el Servicio (procesar tus videos y entregarte los clips), gestionar tu suscripción, enviarte correos necesarios (como confirmar tu correo o restablecer tu contraseña) y proteger la plataforma frente a abusos. No vendemos tus datos.</p>
    <h2>Proveedores que intervienen</h2>
    <ul>
      ${aiProviders(cfg)}
      <li><b>PayPal:</b> procesa los pagos de las suscripciones.</li>
      <li><b>Proveedor de alojamiento y de correo electrónico:</b> almacenan los datos y envían los correos del Servicio.</li>
    </ul>
    <p>Estos proveedores tratan los datos solo para prestarnos su servicio, según sus propias condiciones de protección de datos. Algunos pueden estar fuera de tu país.</p>
    <h2>Cuánto tiempo los conservamos</h2>
    <p>En el plan Gratis, cada proyecto (video original y clips) se borra automáticamente a los 30 días de subirlo. En el plan Pro se conserva mientras la suscripción esté activa y hasta 30 días después de que termine. Tu cuenta se conserva mientras no la elimines. Si borras un proyecto, eliminamos su video y sus clips. Si eliminas tu cuenta, borramos tus datos y archivos de inmediato, salvo la información de facturación que la ley nos obligue a conservar.</p>
    <h2>Tus derechos</h2>
    <p>Puedes acceder a tus datos, corregirlos, exportarlos u oponerte a su tratamiento escribiendo a ${contact}. También puedes eliminar tu cuenta tú mismo desde «Cuenta». Si no estás conforme con nuestra respuesta, puedes acudir a la autoridad de protección de datos de tu país.</p>`,

  reembolsos: ({ contact, plans }) => `
    <h1>Política de cancelación y reembolsos</h1>
    <h2>Cancelación</h2>
    <p>Puedes cancelar la renovación de tu plan Pro (${pro(plans)}) en cualquier momento desde la página de Planes. No se te volverá a cobrar, y conservas el acceso Pro hasta el final del periodo ya pagado.</p>
    <h2>Reembolsos</h2>
    <ul>
      <li><b>Primer pago:</b> si el Servicio no te funciona, puedes pedir el reembolso completo dentro de los 14 días siguientes a tu primer cobro.</li>
      <li><b>Fallos del Servicio:</b> si un problema técnico atribuible a nosotros te impidió usar Pro durante una parte importante del periodo, te reembolsaremos la parte proporcional.</li>
      <li><b>Renovaciones:</b> en los demás casos no se reembolsan periodos ya iniciados, salvo que la ley de tu país lo exija.</li>
    </ul>
    <p>Para solicitar un reembolso escribe a ${contact} con el correo de tu cuenta. Los reembolsos se devuelven por PayPal al mismo medio de pago.</p>`,
};
