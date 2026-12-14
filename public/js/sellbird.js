// Connecties → Sellbird. Sellbird (open source, github.com/ethanplusai/sellbird) draait op de eigen computer
// op 127.0.0.1 en wordt hier in de pagina getoond. Het werkt met het eigen Claude-abonnement, dus zonder extra kosten.
// Makcs levert het koppelscript (lib/api/sellbird.js): Sellbird mag zich dan in Makcs tonen en slaat alle
// Makcs-klanten over. De sleutel van Sellbird gaat nooit naar de Makcs-server: hij blijft in deze browser.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc } from './werving.js';

await setupPage();
const $ = (id) => document.getElementById(id);
const dlg = $('sb-dlg');
const frame = $('sb-frame');
const KEY = 'makcs-sellbird-port';

const getPort = () => { try { return Number(localStorage.getItem(KEY)) || 5555; } catch { return 5555; } };
const setPort = (p) => { try { localStorage.setItem(KEY, String(p)); } catch { /* geen opslag: dan 5555 */ } };
const base = (p = getPort()) => `http://127.0.0.1:${p}/`;

function open(url = base()) {
  frame.src = url;
  $('sb-tab').href = url.split('#')[0];
}

function steps(info) {
  const n = info ? `${info.count} domeinen en adressen van ${info.clients} klanten` : 'alle klanten';
  return '<div class="vr-card"><div class="vr-card-head"><h2>Sellbird instellen</h2><button type="button" class="vr-x" data-act="close" aria-label="Sluiten">×</button></div>' +
    '<ol class="sb-steps">' +
    '<li><b>Eenmalig installeren</b> op de computer waarop je werkt (Python 3.11 of nieuwer, en Claude Code ingelogd met je Claude-abonnement):' +
    '<pre>git clone https://github.com/ethanplusai/sellbird.git\ncd sellbird\npython3 -m venv .venv\nsource .venv/bin/activate\npip install -e .\nsellbird setup</pre>' +
    '<span class="sb-note">Op Windows: <code>py -m venv .venv</code> en <code>.venv\\Scripts\\activate</code>. Koppel bij <code>sellbird setup</code> de Outlook-mailbox van Makcs (Microsoft 365).</span></li>' +
    `<li><b>Koppelen met Makcs.</b> Download het koppelscript en draai het in je Sellbird-map (PowerShell; op een Mac: <code>.venv/bin/python ~/Downloads/makcs-sellbird.txt ~/sellbird</code>). Sellbird mag zich dan hier tonen en slaat ${esc(n)} over: die worden nooit gemaild.` +
    '<div class="sb-acts"><a class="btn primary" href="/api/sellbird?script=1" download>makcs-sellbird.txt downloaden</a></div>' +
    '<pre>.venv\\Scripts\\python.exe $HOME\\Downloads\\makcs-sellbird.txt $HOME\\sellbird</pre><span class="sb-note">Nieuwe klanten in Makcs? Download het script opnieuw en draai het nog een keer.</span></li>' +
    '<li><b>Starten:</b> <pre>sellbird dashboard</pre>Plak de link die Sellbird laat zien (met <code>#token=</code>) hieronder. De sleutel blijft in deze browser en gaat niet naar Makcs.' +
    '<form class="vr-form sb-form" id="sb-link"><label>Link van Sellbird<input type="text" name="link" autocomplete="off" placeholder="http://127.0.0.1:5555/#token=…"></label>' +
    `<label>Poort<input type="number" name="port" min="1024" max="65535" value="${getPort()}"></label>` +
    '<p class="msg bad"></p><div class="vr-card-acts"><button type="submit" class="btn primary">Openen in Makcs</button></div></form></li>' +
    '</ol></div>';
}

async function setup() {
  dlg.innerHTML = steps(null);
  if (!dlg.open) dlg.showModal();
  const r = await api('/api/sellbird');
  if (r.ok && dlg.open) {
    const keep = dlg.querySelector('[name=link]')?.value || '';
    dlg.innerHTML = steps(r.data);
    dlg.querySelector('[name=link]').value = keep;
  }
}

dlg.addEventListener('click', (e) => {
  if (e.target === dlg || e.target.closest('[data-act=close]')) dlg.close();
});
dlg.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const m = f.querySelector('.msg');
  const link = f.link.value.trim();
  let port = Number(f.port.value) || 5555;
  if (link) {
    let u;
    try { u = new URL(link); } catch { m.textContent = 'Dit is geen link van Sellbird.'; return; }
    if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(u.hostname)) { m.textContent = 'De link moet met http://127.0.0.1 of http://localhost beginnen.'; return; }
    port = Number(u.port) || 80;
    setPort(port);
    open(`http://127.0.0.1:${port}/${u.hash}`);
  } else {
    if (port < 1024 || port > 65535) { m.textContent = 'Kies een poort tussen 1024 en 65535.'; return; }
    setPort(port);
    open();
  }
  dlg.close();
});
$('sb-setup').addEventListener('click', setup);

if (matchMedia('(max-width: 700px)').matches) $('sb-hint').textContent = 'Sellbird draait op je computer en is alleen daar te zien, niet op de telefoon.';
open();
