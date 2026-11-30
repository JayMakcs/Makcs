# Agent Woonkamer

Een kleine web-app met links een vierkante woonkamer waarin vier agents (Ada, Bram, Cleo en Dex) rondlopen,
en rechts een strook met de bewoners en een takenbord (Bezig / Open / Klaar).
De agents pakken zelf taken op en lopen naar de juiste plek (bureau, eettafel, boekenkast, serverkast, keuken, planten).
Tussendoor nemen ze pauze op de bank, kijken uit het raam of doen een power-nap, en kletsen ze met elkaar.

## Starten

Geen build-stap nodig. Het is gewone HTML, CSS en JavaScript-modules, dus elke statische webserver werkt:

```bash
python3 -m http.server 8000
```

Open daarna http://localhost:8000. Rechtstreeks openen via `file://` werkt niet, omdat browsers dan geen ES-modules laden.

## Wat zit erin

- `src/room.js`: indeling van de kamer (meubels, activiteitsplekken) en het tekenen ervan
- `src/pathfinding.js`: A*-padzoeken over een tegelgrid, zodat agents om meubels heen lopen
- `src/voice.js`: push-to-talk met de spraakherkenning van de browser
- `src/commands.js`: zet gesproken tekst om in taken (trefwoorden, geen AI)
- `src/tasks.js`: het takenbord (voorbeeldtaken, oppakken, afronden)
- `src/agents.js`: gedrag van de agents (kiezen, lopen, activiteit, praatwolkjes) en hun uiterlijk
- `src/notify.js` + `sw.js` + `manifest.webmanifest`: installeerbaar op het beginscherm, offline en meldingen
- `src/main.js`: game-loop, dag/nacht-cyclus, de strook rechts en bediening

## Op je telefoon (app + meldingen)

De app is een PWA: je kunt hem op je beginscherm zetten en hij werkt dan als een losse app.

- **Android (Chrome):** tik op 📲 rechtsboven, of in het menu op "App installeren".
- **iPhone (Safari):** tik op het deel-icoon en kies "Zet op beginscherm". Op iPhone werken meldingen *alleen* vanaf het beginscherm (iOS 16.4+).
- Tik daarna op 🔕 om meldingen aan te zetten. Je krijgt een seintje als een agent een taak van jou heeft afgerond.

De agents werken in de app zelf, dus alleen zolang de app open is (op de achtergrond loopt hij nog even door, maar de telefoon zet hem na een tijdje stil).
Meldingen terwijl de app helemaal dicht is, vragen om een server met Web Push.

Na een wijziging aan de bestanden: verhoog `VERSION` in `sw.js`, zodat telefoons de nieuwe versie offline opslaan.

## Bediening

- **Houd `T` ingedrukt** (of de 🎙-knop) en spreek een opdracht in; bij loslaten stopt de microfoon en worden het taken.
  Noem je een naam ("Bram, fix de bug in het loginscherm"), dan doet die agent het. Meerdere opdrachten kan ook:
  "Cleo zoek uit hoe caching werkt en Dex check de servers". De plek (bureau, keuken, …) volgt uit de woorden.
  Werkt in Chrome, Edge en Safari, via https of localhost. Kost geen API-credits.
- Voeg zelf een taak toe via "Nieuwe taak"; die gaat voor op de voorbeeldtaken
- Klik op een agent of een kaart in het zijpaneel om die te markeren
- Pauze-knop of spatiebalk om te pauzeren, snelheidsknop voor 1×/2×/4×
- `?tijd=22` in de URL om op een ander uur te starten (bijvoorbeeld om de avond te zien)
