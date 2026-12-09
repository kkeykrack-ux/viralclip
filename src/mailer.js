// Envío de correo por SMTP (cualquier proveedor: Brevo, SendGrid, Amazon SES, Gmail Workspace…).
import nodemailer from 'nodemailer';

export function createMailer(cfg) {
  if (!cfg.smtp.host || !cfg.smtp.from) return null;
  const transport = nodemailer.createTransport({
    host: cfg.smtp.host,
    port: cfg.smtp.port,
    secure: cfg.smtp.port === 465,
    auth: cfg.smtp.user ? { user: cfg.smtp.user, pass: cfg.smtp.pass } : undefined,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return { send: (msg) => transport.sendMail({ from: cfg.smtp.from, ...msg }) };
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function resetEmail({ name, link }) {
  return {
    subject: 'Restablece tu contraseña de VIRALCLIP AI',
    text: `Hola ${name}:\n\nRecibimos una solicitud para restablecer tu contraseña. Abre este enlace (válido durante 1 hora):\n\n${link}\n\nSi no fuiste tú, ignora este correo: tu contraseña no cambiará.\n\n— VIRALCLIP AI`,
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#111">
      <h2 style="color:#ff2d55">VIRALCLIP AI</h2>
      <p>Hola ${escHtml(name)}:</p>
      <p>Recibimos una solicitud para restablecer tu contraseña. El enlace es válido durante 1 hora.</p>
      <p><a href="${escHtml(link)}" style="display:inline-block;background:#ff2d55;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">Restablecer contraseña</a></p>
      <p style="color:#666;font-size:13px">Si no fuiste tú, ignora este correo: tu contraseña no cambiará.</p></div>`,
  };
}

export function verifyEmail({ name, link }) {
  return {
    subject: 'Confirma tu correo en VIRALCLIP AI',
    text: `Hola ${name}:\n\nGracias por registrarte. Confirma tu correo abriendo este enlace (válido durante 24 horas):\n\n${link}\n\nSi no creaste esta cuenta, ignora este correo.\n\n— VIRALCLIP AI`,
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#111">
      <h2 style="color:#ff2d55">VIRALCLIP AI</h2>
      <p>Hola ${escHtml(name)}:</p>
      <p>Gracias por registrarte. Confirma tu correo para empezar a crear clips. El enlace es válido durante 24 horas.</p>
      <p><a href="${escHtml(link)}" style="display:inline-block;background:#ff2d55;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">Confirmar correo</a></p>
      <p style="color:#666;font-size:13px">Si no creaste esta cuenta, ignora este correo.</p></div>`,
  };
}
