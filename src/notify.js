// Meldingen en "zet op beginscherm".
//
// - Android (Chrome): meldingen werken in de browser en als geïnstalleerde app.
// - iPhone/iPad: alleen als de app op het beginscherm staat (iOS 16.4 of nieuwer).
// - Meldingen komen uit de app zelf; de agents werken alleen terwijl de app open is.

const STORAGE_KEY = 'woonkamer-meldingen';

const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let registration = null;
let installPrompt = null;

export async function setupApp({ notifyBtn, installBtn, onMessage }) {
  if ('serviceWorker' in navigator) {
    try {
      registration = await navigator.serviceWorker.register('./sw.js');
    } catch (err) {
      console.warn('Service worker niet geregistreerd:', err);
    }
  }

  // Installeerknop (Android/desktop Chrome geven hiervoor een event).
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    installBtn.hidden = false;
  });
  window.addEventListener('appinstalled', () => { installBtn.hidden = true; });
  installBtn.addEventListener('click', async () => {
    if (installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      installBtn.hidden = true;
    } else if (isIOS) {
      onMessage('Tik in Safari op het deel-icoon (vierkant met pijl) en kies “Zet op beginscherm”.');
    }
  });
  // Op iOS bestaat dat event niet: laat daar de knop zien met uitleg.
  if (isIOS && !isStandalone) installBtn.hidden = false;

  const refresh = () => {
    const state = notifyState();
    notifyBtn.textContent = state === 'on' ? '🔔' : '🔕';
    notifyBtn.title = {
      on: 'Meldingen staan aan (klik om uit te zetten)',
      off: 'Meldingen aanzetten',
      denied: 'Meldingen zijn geblokkeerd in je instellingen',
      unsupported: isIOS ? 'Zet de app eerst op je beginscherm' : 'Deze browser ondersteunt geen meldingen',
    }[state];
    notifyBtn.classList.toggle('active', state === 'on');
  };

  notifyBtn.addEventListener('click', async () => {
    const state = notifyState();
    if (state === 'unsupported') {
      onMessage(isIOS
        ? 'Meldingen werken op iPhone alleen vanaf het beginscherm: tik op het deel-icoon en kies “Zet op beginscherm”.'
        : 'Deze browser ondersteunt geen meldingen.');
      return;
    }
    if (state === 'denied') {
      onMessage('Meldingen zijn geblokkeerd. Zet ze aan via de instellingen van je browser of telefoon.');
      return;
    }
    if (state === 'on') {
      save(false);
      onMessage('Meldingen uitgezet.');
    } else {
      const result = await Notification.requestPermission();
      if (result === 'granted') {
        save(true);
        notify('Meldingen staan aan 🔔', 'Je krijgt een seintje als een agent jouw taak af heeft.');
      } else {
        onMessage('Geen toestemming gekregen voor meldingen.');
      }
    }
    refresh();
  });

  refresh();
}

function notifyState() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission === 'granted' && load()) return 'on';
  return 'off';
}

export async function notify(title, body) {
  if (notifyState() !== 'on') return;
  const options = { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: `taak-${Date.now()}`, lang: 'nl' };
  try {
    // Via de service worker: verplicht op Android, en werkt ook als de app op de achtergrond staat.
    const reg = registration || (await navigator.serviceWorker?.ready);
    if (reg) return await reg.showNotification(title, options);
    new Notification(title, options);
  } catch (err) {
    console.warn('Melding mislukt:', err);
  }
}

function load() {
  try { return localStorage.getItem(STORAGE_KEY) === '1'; } catch { return true; }
}
function save(on) {
  try { localStorage.setItem(STORAGE_KEY, on ? '1' : '0'); } catch { /* privé-modus */ }
}
