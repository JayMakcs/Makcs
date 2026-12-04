// App-versie (PWA): registreert de service worker en regelt de knop "App installeren".
// In Edge en Chrome (Windows, Mac, Android) geeft de browser een installatievenster; daarna opent
// Makcs als eigen app met een icoon in het Startmenu en op de taakbalk.
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => { /* geen app-functies, verder werkt alles */ }));
}

let promptEvent = null;
const buttons = new Set();
const sync = () => { for (const b of buttons) b.hidden = !promptEvent || standalone(); };

addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); promptEvent = e; sync(); });
addEventListener('appinstalled', () => { promptEvent = null; sync(); });

// Een knop die vanzelf verschijnt zodra installeren kan (en verdwijnt in de app zelf).
export function installButton(className = 'install-btn', label = 'App installeren') {
  const b = Object.assign(document.createElement('button'), { type: 'button', className, hidden: true, title: 'Installeer Makcs als app op deze computer' });
  b.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>';
  b.append(label);
  b.addEventListener('click', async () => {
    if (!promptEvent) return;
    const ev = promptEvent; promptEvent = null; sync();
    await ev.prompt();
    const { outcome } = await ev.userChoice.catch(() => ({ outcome: 'dismissed' }));
    if (outcome !== 'accepted') { promptEvent = null; } // de browser biedt het later vanzelf opnieuw aan
  });
  buttons.add(b); sync();
  return b;
}
