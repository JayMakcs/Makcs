// Intro na het inloggen: het logo valt groot in beeld stukje bij beetje in elkaar.
// Eerst het lichaam (met de arm), dan de benen, en als laatste stuitert het hoofdje het scherm in
// en landt op het lichaam. Daarna vervaagt de intro en zie je de startpagina.
// Klik, tik of druk een toets om hem over te slaan. Bij "minder beweging" (toestelinstelling) speelt hij niet.

const FLAG = 'makcs-intro';
const DURATION = 3300; // ms tot het wegvagen begint

// Na een geslaagde login aanroepen; de startpagina speelt de intro dan één keer af.
export function queueIntro() {
  try { sessionStorage.setItem(FLAG, '1'); } catch { /* opslag geblokkeerd: dan geen intro */ }
}

export function playIntroIfQueued() {
  let queued = false;
  try { queued = sessionStorage.getItem(FLAG) === '1'; sessionStorage.removeItem(FLAG); } catch { /* geen opslag */ }
  if (!queued || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();

  const el = document.createElement('div');
  el.className = 'intro';
  el.setAttribute('role', 'presentation');
  el.innerHTML =
    '<div class="intro-logo" aria-hidden="true">' +
      '<img class="intro-part intro-lichaam" src="/img/intro/lichaam.png" alt="">' +
      '<img class="intro-part intro-benen" src="/img/intro/benen.png" alt="">' +
      '<img class="intro-part intro-hoofd" src="/img/intro/hoofd.png" alt="">' +
    '</div>' +
    '<p class="intro-skip">Klik om door te gaan</p>';
  document.body.append(el);
  document.documentElement.classList.add('intro-on');

  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.classList.add('intro-out');
      setTimeout(() => {
        el.remove();
        document.documentElement.classList.remove('intro-on');
        resolve();
      }, 550);
      removeEventListener('keydown', finish, true);
    };
    // Pas beginnen als de plaatjes er zijn, zodat de animatie niet halverwege start.
    const imgs = [...el.querySelectorAll('img')];
    Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; }))))
      .then(() => {
        el.classList.add('intro-play');
        setTimeout(finish, DURATION);
      });
    el.addEventListener('click', finish);
    addEventListener('keydown', finish, true);
  });
}
