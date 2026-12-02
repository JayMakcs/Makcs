// Importbestand uit de Recruitment Hub inlezen (in de browser) en in stukjes naar de server sturen.
// Vorm van het bestand: { candidates: [...], clients: [...], files: [{ id, owner, ownerId, name, mime, base64 }] }
import { api } from './api.js';

const $ = (id) => document.getElementById(id);
const status = (t) => { $('import-status').textContent = t; $('import-status').hidden = !t; };
const fail = (t) => { $('import-error').textContent = t; $('import-error').hidden = !t; };

const CHUNK = 200; // records per aanvraag

async function sendRecords(type, items, label, totals, source) {
  for (let i = 0; i < items.length; i += CHUNK) {
    status(`${label}: ${Math.min(i + CHUNK, items.length)} van ${items.length}…`);
    const { ok, data } = await api('/api/import', { type, source, items: items.slice(i, i + CHUNK) });
    if (!ok) throw new Error(data.error || `${label} importeren mislukt.`);
    totals.added += data.added;
    totals.skipped += data.skipped;
    totals.updated = (totals.updated || 0) + (data.updated || 0);
  }
}

async function sendFiles(files, totals) {
  for (const [i, f] of files.entries()) {
    status(`Bestanden: ${i + 1} van ${files.length}…`);
    const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
    const q = new URLSearchParams({ file: f.id, owner: f.owner, ownerId: f.ownerId, name: f.name });
    const res = await fetch(`/api/import?${q}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': f.mime }, body: bytes });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${f.name}: ${data.error || 'uploaden mislukt.'}`);
    totals.added += data.added;
    totals.skipped += data.skipped;
  }
}

$('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  fail('');
  status('Importbestand lezen…');
  let bundle;
  try {
    bundle = JSON.parse(await file.text());
  } catch {
    return fail('Dit is geen geldig importbestand.');
  }
  const cand = { added: 0, skipped: 0 };
  const cli = { added: 0, skipped: 0 };
  const fil = { added: 0, skipped: 0 };
  try {
    await sendRecords('candidates', bundle.candidates || [], 'Kandidaten', cand, bundle.bron);
    await sendRecords('clients', bundle.clients || [], 'Klanten', cli, bundle.bron);
    let removed = 0;
    const rm = bundle.removeContacts || [];
    if (rm.length) {
      status('Contactpersonen opschonen…');
      const { ok, data } = await api('/api/import', { type: 'removeContacts', items: rm });
      if (!ok) throw new Error(data.error || 'Opschonen mislukt.');
      removed = data.removed;
    }
    await sendFiles(bundle.files || [], fil);
    status(`Klaar. Kandidaten: ${cand.added} nieuw, ${cand.skipped} overgeslagen. `
      + `Klanten: ${cli.added} nieuw, ${cli.updated ? `${cli.updated} aangevuld met contactpersonen, ` : ''}${cli.skipped} overgeslagen.`
      + (removed ? ` ${removed} contactperso${removed === 1 ? 'on' : 'nen'} verwijderd.` : '')
      + ((bundle.files || []).length ? ` Bestanden: ${fil.added} nieuw, ${fil.skipped} overgeslagen.` : ''));
  } catch (err) {
    status('');
    fail(`${err.message} Wat al gelukt was, is bewaard; kies het bestand opnieuw om verder te gaan.`);
  }
});
