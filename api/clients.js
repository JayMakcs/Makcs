// Klanten (Werving → Klanten), alleen voor beheerder en medewerker. Zie lib/records.js.
import { recordsApi } from '../lib/records.js';

const api = recordsApi('clients', 'klant');
export const GET = api.GET;
export const POST = api.POST;
export const PUT = api.PUT;
export const DELETE = api.DELETE;
