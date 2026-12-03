// Klaargezette social-mediaberichten (Kanalen → Social media), alleen voor beheerder en medewerker. Zie lib/records.js.
// Plaatsen kan nog niet: een bericht wordt bewaard met status "wacht" (en bij inplannen scheduledAt, ms sinds 1970),
// zodat het later via de Claude API in Zoho Social geplaatst kan worden.
// Velden: { text, channels: [{ id, name, network }], when: 'now' | 'plan', scheduledAt, status, files: [{ id, name }] }.
// Afbeeldingen staan in /api/files met owner=social_posts.
import { recordsApi } from '../lib/records.js';

const api = recordsApi('social_posts', 'bericht');
export const GET = api.GET;
export const POST = api.POST;
export const PUT = api.PUT;
export const DELETE = api.DELETE;
