// Eén serverfunctie voor alle /api/<naam>-adressen.
// Vercel (gratis plan) staat maximaal 12 functies toe; zo blijft het er altijd één, hoeveel routes er ook bijkomen.
// De eigenlijke code per route staat in lib/api/<naam>.js (met GET/POST/PUT/DELETE).
import * as r_agenda from '../lib/api/agenda.js';
import * as r_tasks from '../lib/api/tasks.js';
import * as r_stock from '../lib/api/stock.js';
import * as r_prices from '../lib/api/prices.js';
import * as r_calendly from '../lib/api/calendly.js';
import * as r_beschikbaarheid from '../lib/api/beschikbaarheid.js';
import * as r_candidates from '../lib/api/candidates.js';
import * as r_clients from '../lib/api/clients.js';
import * as r_files from '../lib/api/files.js';
import * as r_import from '../lib/api/import.js';
import * as r_login from '../lib/api/login.js';
import * as r_logout from '../lib/api/logout.js';
import * as r_me from '../lib/api/me.js';
import * as r_notes from '../lib/api/notes.js';
import * as r_onboarding from '../lib/api/onboarding.js';
import * as r_password from '../lib/api/password.js';
import * as r_plaud from '../lib/api/plaud.js';
import * as r_plaud_calls from '../lib/api/plaud-calls.js';
import * as r_plaud_cron from '../lib/api/plaud-cron.js';
import * as r_portal from '../lib/api/portal.js';
import * as r_rapportage from '../lib/api/rapportage.js';
import * as r_requests from '../lib/api/requests.js';
import * as r_social from '../lib/api/social.js';
import * as r_social_posts from '../lib/api/social-posts.js';
import * as r_users from '../lib/api/users.js';
import * as r_zoom from '../lib/api/zoom.js';
import * as r_whatsapp from '../lib/api/whatsapp.js';
import * as r_wa_webhook from '../lib/api/wa-webhook.js';
import * as r_sellbird from '../lib/api/sellbird.js';
import * as r_calls from '../lib/api/calls.js';
import { json } from '../lib/http.js';

const ROUTES = {
  'agenda': r_agenda,
  'tasks': r_tasks,
  'stock': r_stock,
  'prices': r_prices,
  'calendly': r_calendly,
  'beschikbaarheid': r_beschikbaarheid,
  'candidates': r_candidates,
  'clients': r_clients,
  'files': r_files,
  'import': r_import,
  'login': r_login,
  'logout': r_logout,
  'me': r_me,
  'notes': r_notes,
  'onboarding': r_onboarding,
  'password': r_password,
  'plaud': r_plaud,
  'plaud-calls': r_plaud_calls,
  'plaud-cron': r_plaud_cron,
  'portal': r_portal,
  'rapportage': r_rapportage,
  'requests': r_requests,
  'social': r_social,
  'social-posts': r_social_posts,
  'users': r_users,
  'zoom': r_zoom,
  'whatsapp': r_whatsapp,
  'wa-webhook': r_wa_webhook,
  'sellbird': r_sellbird,
  'calls': r_calls,
};

function dispatch(method) {
  return (request) => {
    const name = new URL(request.url).pathname.replace(/^\/api\//, '').replace(/\/+$/, '');
    const route = Object.prototype.hasOwnProperty.call(ROUTES, name) ? ROUTES[name] : null;
    if (!route) return json({ error: 'Niet gevonden.' }, 404);
    const fn = route[method];
    if (typeof fn !== 'function') return json({ error: 'Methode niet toegestaan.' }, 405);
    return fn(request);
  };
}

export const GET = dispatch('GET');
export const POST = dispatch('POST');
export const PUT = dispatch('PUT');
export const DELETE = dispatch('DELETE');
