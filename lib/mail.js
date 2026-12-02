// Mail versturen via Outlook (Microsoft 365) met de Microsoft Graph API. Gratis bij je Microsoft 365-abonnement.
// Nodig op Vercel (zie README):
//   MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET  → van de app-registratie in Microsoft Entra
//   MAIL_FROM                                     → de Outlook-mailbox waarvandaan gemaild wordt
// Lokaal testen zonder Outlook: zet MAIL_LOG=1, dan komt de mail in de terminal in plaats van in de mailbox.

export class MailError extends Error {}

const env = (k) => (process.env[k] || '').trim();

const REQUIRED = ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MAIL_FROM'];

// Namen van de instellingen die nog ontbreken (alleen de namen, nooit de waarden).
export function missingMailSettings() {
  return REQUIRED.filter((k) => !env(k));
}

function outlookConfigured() {
  return missingMailSettings().length === 0;
}

export function mailConfigured() {
  return outlookConfigured() || env('MAIL_LOG') === '1';
}

// Toegangssleutel van Microsoft, bewaard tot vlak voordat hij verloopt (meestal 1 uur).
let token = null;

async function getToken() {
  if (token && token.expires > Date.now() + 60_000) return token.value;
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(env('MS_TENANT_ID'))}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: env('MS_CLIENT_ID'),
      client_secret: env('MS_CLIENT_SECRET'),
      scope: 'https://graph.microsoft.com/.default',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    console.error('Microsoft weigerde de aanmelding:', res.status, data.error, data.error_description);
    throw new MailError('Aanmelden bij Outlook mislukt. Controleer MS_TENANT_ID, MS_CLIENT_ID en MS_CLIENT_SECRET.');
  }
  token = { value: data.access_token, expires: Date.now() + data.expires_in * 1000 };
  return token.value;
}

export async function sendMail({ to, toName, subject, text, html }) {
  if (!outlookConfigured()) {
    if (env('MAIL_LOG') === '1') {
      console.log(`\n--- mail aan ${to} ---\nOnderwerp: ${subject}\n\n${text}\n---------------------\n`);
      return;
    }
    throw new MailError('Mail versturen is nog niet ingesteld (zie de README: Outlook instellen).');
  }

  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(env('MAIL_FROM'))}/sendMail`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await getToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject,
        body: { contentType: 'HTML', content: html },
        toRecipients: [{ emailAddress: { address: to, name: toName } }],
      },
      saveToSentItems: true,
    }),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    console.error('Outlook weigerde de mail:', res.status, detail.error?.code, detail.error?.message);
    if (res.status === 401) token = null;
    throw new MailError(res.status === 403
      ? 'Outlook staat het versturen niet toe. Controleer de toestemming Mail.Send (met beheerderstoestemming).'
      : 'De mail kon niet worden verstuurd. Controleer de Outlook-instellingen en MAIL_FROM.');
  }
}
