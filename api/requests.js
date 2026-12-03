// Aanvragen (Verkoop → Aanvragen), alleen voor beheerder en medewerker. Zie lib/records.js.
// Een aanvraag hoort bij een klant: clientId = id van een record in clients.
import { recordsApi } from '../lib/records.js';

const api = recordsApi('requests', 'aanvraag');
export const GET = api.GET;
export const POST = api.POST;
export const PUT = api.PUT;
export const DELETE = api.DELETE;
