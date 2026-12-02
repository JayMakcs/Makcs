// Mail versturen via Brevo (gratis: 300 mails per dag).
// Nodig op Vercel: BREVO_API_KEY en MAIL_FROM (een afzenderadres dat je in Brevo hebt bevestigd).
// Lokaal testen zonder Brevo: zet MAIL_LOG=1, dan komt de mail in de terminal in plaats van in de mailbox.

export class MailError extends Error {}

export function mailConfigured() {
  return Boolean((process.env.BREVO_API_KEY && process.env.MAIL_FROM) || process.env.MAIL_LOG === '1');
}

export async function sendMail({ to, toName, subject, text, html }) {
  if (process.env.MAIL_LOG === '1' && !process.env.BREVO_API_KEY) {
    console.log(`\n--- mail aan ${to} ---\nOnderwerp: ${subject}\n\n${text}\n---------------------\n`);
    return;
  }
  if (!mailConfigured()) throw new MailError('Mail versturen is nog niet ingesteld (BREVO_API_KEY of MAIL_FROM ontbreekt).');

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: process.env.MAIL_FROM, name: process.env.MAIL_FROM_NAME || 'Makcs' },
      to: [{ email: to, name: toName }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
  });
  if (!res.ok) {
    console.error('Brevo weigerde de mail:', res.status, await res.text().catch(() => ''));
    throw new MailError('De mail kon niet worden verstuurd. Controleer de Brevo-instellingen.');
  }
}
