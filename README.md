# Agent Kantoor

Een web-app met vijf agents die samen een klein sales- en recruitmentteam vormen:

| Agent | Vak | Werkplek |
|---|---|---|
| ✉️ **Dex** | Outreach: koude mails, follow-ups, LinkedIn-berichten, bellijsten | eigen bureau (Sales) |
| 📣 **Sem** | Marketing: posts, nieuwsbrieven, campagnes, contentkalender | eigen bureau of de vergadertafel |
| 🤝 **Tom** | Recruitment: vacatures, CV's screenen, gesprekken | eigen bureau of de vergadertafel |
| 🎯 **Max** | Leads: leads zoeken en kwalificeren, CRM, offertes | eigen bureau (Sales) |
| 🔔 **Pim** | Notificaties: herinneringen, samenvattingen, de activiteitenfeed en pushmeldingen | meldingenhoek |

Het werk is (nog) gesimuleerd: de agents pakken taken op en ronden ze af, maar er gaan geen echte mails of berichten de deur uit.

## Twee schermen

Wissel met de tabbladen bovenaan (of via `#kantoor` / `#commandocentrum` in de URL).

**🏢 Kantoor:** het kantoor van bovenaf. Elke agent loopt naar zijn werkplek, werkt aan zijn taak (het ringetje naast zijn hoofd is de voortgang) en neemt tussendoor pauze op de bank, bij de waterkoeler of bij het raam. Onder elke agent staan zijn naam en vak-icoontje. Klik op een agent om hem te markeren; met de muis erboven zie je wat hij doet.

**🧭 Commandocentrum:**
- **Agentkaarten** met status (bezig / onderweg / pauze / beschikbaar), de huidige taak met voortgang, de wachtrij en cijfers (afgerond en doorgegeven aan een collega). Klik op een naam om hem in het kantoor te bekijken.
- **Pijplijn** met de overdrachten tussen agents. Sales: Sem → Max → Dex → Pim (een campagne levert leads op, een gekwalificeerde lead wordt gemaild, en Pim zet een herinnering voor de follow-up). Recruitment: Tom → Pim. Bij elke overdracht licht de pijl op.
- **Activiteitenfeed van Pim**: alles wat er afgerond en doorgegeven wordt, en jouw opdrachten.
- **Opdrachtveld** onderaan.

## Opdrachten geven

Typ een opdracht en druk op Enter. Hij gaat vanzelf naar de juiste agent:

- Noem je een naam, dan doet die het: “Max, zoek leads in de horeca”.
- Noem je geen naam, dan bepalen trefwoorden het vak: “schrijf een vacature voor een monteur” gaat naar Tom, “stuur een herinnering naar het team” naar Pim, “mail Vanderberg BV” naar Dex.
- Meerdere opdrachten tegelijk kan ook: “Sem plan een campagne en Pim stuur een herinnering”, of met “daarna” / “vervolgens”.
- Herkent de app geen naam en geen vak, dan krijgt de agent met de kortste wachtrij hem.

Jouw opdrachten gaan voor op het gewone werk. De trefwoorden per vak staan in `src/team.js`.

## Starten

Geen build-stap nodig. Het is gewone HTML, CSS en JavaScript-modules, dus elke statische webserver werkt:

```bash
python3 -m http.server 8000
```

Open daarna http://localhost:8000. Rechtstreeks openen via `file://` werkt niet, omdat browsers dan geen ES-modules laden.

De klok rechtsboven is de echte tijd op je apparaat. 's Avonds en 's nachts wordt het kantoor donker en gaan de lampen aan.

## Wat zit erin

- `src/team.js`: de vijf agents: vak, kleuren, trefwoorden, voorbeeldtaken en welke taak een vervolgtaak voor een collega oplevert
- `src/office.js`: indeling van het kantoor (bureaus, vergadertafel, meldingenhoek, lounge) en het tekenen ervan
- `src/pathfinding.js`: A*-padzoeken over een tegelgrid, zodat agents om meubels heen lopen
- `src/agents.js`: gedrag (taak kiezen, lopen, werken, pauze) en uiterlijk van de agents
- `src/tasks.js`: het takenbord (voorbeeldtaken per vak, oppakken, afronden, overdrachten)
- `src/commands.js`: zet een getypte opdracht om in taken voor de juiste agent (trefwoorden, geen AI)
- `src/command-center.js`: agentkaarten, pijplijn en activiteitenfeed
- `src/notify.js` + `sw.js` + `manifest.webmanifest`: installeerbaar op het beginscherm, offline en meldingen
- `src/main.js`: game-loop, dag/nacht-cyclus, schermen wisselen en bediening

## Op je telefoon (app + meldingen)

De app is een PWA: je kunt hem op je beginscherm zetten en hij werkt dan als een losse app.

- **Android (Chrome):** tik op 📲 rechtsboven, of in het menu op "App installeren".
- **iPhone (Safari):** tik op het deel-icoon en kies "Zet op beginscherm". Op iPhone werken meldingen *alleen* vanaf het beginscherm (iOS 16.4+).
- Tik daarna op 🔕 om meldingen aan te zetten. Pim stuurt je een seintje als een agent een opdracht van jou heeft afgerond.

De agents werken in de app zelf, dus alleen zolang de app open is (op de achtergrond loopt hij nog even door, maar de telefoon zet hem na een tijdje stil).
Meldingen terwijl de app helemaal dicht is, vragen om een server met Web Push.

Na een wijziging aan de bestanden: verhoog `VERSION` in `sw.js`, zodat telefoons de nieuwe versie offline opslaan.

## Bediening

- Pauze-knop of spatiebalk om te pauzeren, snelheidsknop voor 1×/2×/4× (de agents werken dan sneller; de klok blijft gewoon de echte tijd)
