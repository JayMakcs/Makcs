# Agent Woonkamer

Een kleine web-app waarin vier agents (Ada, Bram, Cleo en Dex) door hun woonkamer lopen.
Ze zoeken zelf iets te doen: tv kijken, koffie zetten, code schrijven, de plant water geven of een power-nap doen.
Af en toe kletsen ze met elkaar.

## Starten

Geen build-stap nodig. Het is gewone HTML, CSS en JavaScript-modules, dus elke statische webserver werkt:

```bash
python3 -m http.server 8000
```

Open daarna http://localhost:8000. Rechtstreeks openen via `file://` werkt niet, omdat browsers dan geen ES-modules laden.

## Wat zit erin

- `src/room.js`: indeling van de kamer (meubels, activiteitsplekken) en het tekenen ervan
- `src/pathfinding.js`: A*-padzoeken over een tegelgrid, zodat agents om meubels heen lopen
- `src/agents.js`: gedrag van de agents (kiezen, lopen, activiteit, praatwolkjes) en hun uiterlijk
- `src/main.js`: game-loop, dag/nacht-cyclus, zijpaneel en bediening

## Bediening

- Klik op een agent of een kaart in het zijpaneel om die te markeren
- Pauze-knop of spatiebalk om te pauzeren, snelheidsknop voor 1×/2×/4×
- `?tijd=22` in de URL om op een ander uur te starten (bijvoorbeeld om de avond te zien)
