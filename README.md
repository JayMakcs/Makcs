# Web app

Een simpele web app die we pagina voor pagina opbouwen. Draait gratis op **Vercel** met een gratis **Neon**-database (Postgres).

## Rollen en pagina's

Er zijn vijf Makcs-rollen: **beheerder**, **medewerker**, **klant**, **kandidaat** en **zaterdag** (plus twee module-rollen, zie Modules). Een kandidaat ziet alleen Start (notities en de tegel Wachtwoord wijzigen). Zaterdag (de mensen die op zaterdag kandidaten nabellen) ziet daarnaast alleen Werving → Beschikbaarheid: per kandidaat naam, telefoonnummer en beschikbaarheid; de rest van het profiel blijft bewaard maar is voor hen verborgen. Een kandidaat doet na het inloggen eerst de **onboarding** (zie hieronder). Wie welke pagina ziet, staat op één plek: `public/js/roles.js`. Het menu bovenaan past zich daar vanzelf op aan, en de server gebruikt hetzelfde bestand om te controleren wie welke gegevens mag ophalen.

**Modules.** Naast Makcs zijn er de modules **Iron Tools** en **Afterdark Interiors**, elk met een eigen startpagina en een eigen menu. **Iron Tools → Start** heeft **Taken**: beheerders en mensen met de rol Iron Tools geven elkaar (of zichzelf) een taak, met een optionele uiterste datum. Links staat "Voor mij" (afvinken), rechts "Door mij gegeven" (zie je wat al is afgerond; weghalen kan wie de taak gaf, of een beheerder). Te laat staat in rood. Op de computer past alles op één scherm. **Iron Tools → Scanner** (alleen op een telefoon in het menu; op de computer staat er uitleg): een camera in de app. Richt op een streepjescode of QR-code; bij een bekend product kies je een aantal en tik je Toevoegen of Verwijderen in de **lokale voorraad** (nooit onder nul). **Nieuw product (foto)** in de Scanner: maak een foto van het etiket van een product zonder sticker; de app leest naam en maat. Staat er al een product met dezelfde naam en maat, dan zie je dat product (of kies je toch "nieuw"). Is het nieuw, dan krijgt het de eerstvolgende vrije code uit de map (is de map op, dan komen er vanzelf 500 bij) en druk je meteen een A4 af met 24 stickers van dat product (3 × 8, 70 × 37 mm; aantal aan te passen): `irontools-stickers.html`, ook te openen via "Stickers" in Voorraad → Lokaal. Plak de sticker erop; de eerstvolgende scan opent op Tellen. De foto wordt de **productfoto**: op de telefoon zelf netjes gemaakt (product uitgeknipt met U²-Net via onnxruntime-web, gratis, `public/js/vendor/onnx/` en `u2net/`; witte achtergrond zonder schaduw, glans weggewerkt, belichting gelijkgetrokken, 1:1 met het Iron Tools-logo rechtsonder) en bewaard in `stock_photos`. **Voorraad → Lokaal** toont alleen de naam en de huidige voorraad; tik op een product voor de productkaart met foto, maat, streepjescode en stickernummer, wanneer geteld/gewijzigd en door wie, de laatste wijzigingen en "Stickers afdrukken". De scanner opent op volledig scherm (geen bovenbalk, niet scrollen of inzoomen). **Voorraad → Streepjescodes** is een map met eigen stickers (EAN-13, beginnend met 21; de eerste 500 worden vanzelf aangemaakt, met een knop maak je er 500 bij). Druk ze af op A4-stickervellen van 3 × 8 (70 × 37 mm). Scan je een vrije sticker, dan maak je een foto van het etiket van het product: de app leest de naam en de maat (optioneel) en koppelt de sticker aan dat product; daarmee verdwijnt hij uit de vrije codes. De tekst wordt op de telefoon zelf gelezen met Tesseract (gratis, `public/js/vendor/tesseract/`, Apache-2.0; de foto gaat nergens heen). Een andere onbekende code krijgt hetzelfde formulier. Meteen na het opslaan vul je de eerste voorraad in ("Tellen" zet het aantal precies goed); kies je "Later tellen", dan opent de volgende scan daarop. daarna kun je ook aantallen erbij of eraf doen. Herkennen gebeurt in de telefoon zelf (`public/js/barcode.js`: BarcodeDetector van de browser, of ZXing van onze eigen server in een worker, `barcode-worker.js`, op bijv. een iPhone; ook rechtop, schuin tot ±45° en wazig, met een zoomknop als de camera dat kan); er gaat alleen de code naar de server. Een code telt pas als hij klopt: EAN/UPC met een goed controlecijfer (UPC-A wordt EAN-13 met een 0 ervoor), codes zonder controlecijfer en EAN-8 pas na twee keer hetzelfde lezen. Elke wijziging wordt vastgelegd (wie, wanneer, hoeveel).  Afterdark Interiors is nog in te richten. Rechtsboven staat bij iedereen een profielfoto: een rondje met de eerste letter van de naam. Alleen beheerders kunnen erop klikken om van module te wisselen; voor alle anderen doet hij niets. Er zijn twee rollen bij: **irontools** en **afterdark**. Wie zo'n rol heeft, komt na het inloggen in die module en ziet alleen die module (geen Makcs-pagina's of -gegevens). Modules, hun startpagina en wie erin mag staan ook in `public/js/roles.js` (`MODULES`, `MENUS`).

Het menu bovenaan (tabbladen met ▾ klappen uit met keuzes):

| Tabblad | Keuzes | Beheerder | Medewerker | Klant | Kandidaat | Zaterdag |
|---|---|---|---|---|---|---|
| Start | notities voor iedereen (beheerders plaatsen ze); beheerders en medewerkers: blokjes Wachtwoord wijzigen + mini-agenda (3 belangrijkste afspraken van vandaag uit de Makcs Agenda); klanten, kandidaten en zaterdag: tegels | ✓ | ✓ | ✓ | ✓ | ✓ |
| Werving ▾ | Kandidaten, Klanten, Contactpersonen | ✓ | ✓ | | | |
| Werving ▾ | Beschikbaarheid (kandidaten nabellen) | ✓ | ✓ | | | ✓ |
| Verkoop ▾ | Aanvragen, Plaatsingen | ✓ | ✓ | | | |
| Planning ▾ | Makcs Agenda: gedeelde maandagenda met sollicitaties, klantafspraken, intern en terugbelafspraken; filter per collega | ✓ | ✓ | | | |
| | Calendly: weekoverzicht van de Calendly-afspraken (koppelen: alleen beheerders) | ✓ | ✓ | | | |
| Kanalen ▾ | Social media, WhatsApp | ✓ | ✓ | | | |
| Rapportage & controle ▾ | Rapportage, Controle | ✓ | | | | |
| Connecties ▾ | Plaud (de Plaud-recorders van Casper en JayJay, elk met een CALLendar) | ✓ | | | | |
| Klantportaal | | ✓ | | ✓ | | |
| Gebruikers | uitnodigen en verwijderen | ✓ | | | | |

Wachtwoord wijzigen staat niet in het menu maar als tegel op Start (voor iedereen). Nog lege pagina's: Verkoop → Plaatsingen, Planning, en Kanalen → WhatsApp.

Open je een pagina die niet bij je rol hoort, dan word je teruggestuurd naar Start. Let op: de vaste tekst van een pagina staat gewoon in het HTML-bestand. Alles wat geheim moet blijven (klantgegevens e.d.) komt daarom altijd via de server (`lib/api/`), die met `requireRole` uit `lib/guard.js` de rol controleert.

### Pagina's in detail

1. **Inloggen** (`public/index.html`): inloggen met gebruikersnaam en wachtwoord, daarna naar Start. Zonder "Ingelogd blijven" duurt een sessie 12 uur of tot je de browser sluit, mét 30 dagen.
2. **Gebruikers** (`public/beheer.html`, alleen beheerders): een gebruiker uitnodigen met alleen een mailadres (naam optioneel, rol standaard *klant*). De app bedenkt een gebruikersnaam (uit het mailadres, bijv. `jan.de.vries`) en een tijdelijk wachtwoord. Daarna open je met één klik de kant-en-klare mail in Outlook op het web (nieuw tabblad) en klik je op Verzenden. Onder het formulier staat de lijst met alle gebruikers. Verwijderen gaat in twee stappen: eerst **Verwijderen**, dan **Ja, verwijderen** (of **Annuleren**). Beheerders kunnen niet worden verwijderd, ook niet door elkaar; dat controleert ook de server.
3. **Wachtwoord wijzigen** (`public/wachtwoord.html`): huidig wachtwoord plus twee keer het nieuwe. Regels: minstens 10 tekens, niet je gebruikersnaam, anders dan je huidige. Na het wijzigen word je op je andere apparaten uitgelogd. Wie is uitgenodigd, komt na de eerste keer inloggen meteen hier en kan pas verder als hij een eigen wachtwoord heeft gekozen.
4. **Kandidaten** (`public/werving-kandidaten.html`, `public/js/kandidaten.js`): kaartjes met zoeken en filters, toevoegen en bewerken op het hele scherm, profiel met voortgang (profiel, documenten, CA Flex) en een documentenkaart. Foto's en pdf's (max. 4 MB) sleep of kies je bij Documenten; daarna kies je zelf bij welk document het hoort en de datum. Pdf's bekijk je met pdf.js uit `public/vendor/pdfjs` (opnieuw kopiëren: `npm run vendor:pdf`).
5. **Klanten** (`public/werving-klanten.html`, `public/js/klanten.js`): lijst met zoeken, filters, A-Z en pagina's van 25, klantpagina, maximaal 8 contactpersonen per klant.
6. **Social media** (`public/kanalen-social-media.html`, `public/js/social.js`): kanalen en dashboard uit Zoho Social. Voorlopig een momentopname (`data/social-snapshot.json` via `api/social.js`); later live via de Claude API. Nieuwe berichten (tekst, kanalen, max. 4 afbeeldingen, nu of ingepland) worden klaargezet in `social_posts` met status `wacht` (`api/social-posts.js`), zodat ze later geplaatst kunnen worden. Netwerklogo's staan in `public/img/networks/`.
7. **Plaud** (`public/connecties-plaud.html`, alleen beheerders): de Plaud van Casper en van JayJay, elk klikbaar: een klik op de Plaud opent de **CALLendar** (`public/connecties-callendar.html`, `public/js/callendar.js`). Dat is een maandkalender per Plaud waarin je gesprekken vastlegt: tijd, duur, met wie, onderwerp en een samenvatting (bijv. uit de Plaud-app geplakt). Opgeslagen in de tabel `plaud_calls` via `lib/api/plaud-calls.js`.
   - **Automatisch uit Plaud:** koppel in de CALLendar per Plaud het Plaud-account (e-mailadres, dan de code die Plaud mailt). Daarna komen nieuwe opnames vanzelf binnen met datum, tijd, duur, titel, samenvatting en transcript: bij het openen van de CALLendar (hooguit eens per minuut), elke 2 minuten zolang hij open staat, en elke ochtend automatisch (Vercel Cron, `vercel.json` → `/api/plaud-cron`). De eerste keer worden de opnames van de laatste 90 dagen opgehaald. Een samenvatting die Plaud later maakt, wordt bij de volgende keer bijgewerkt. Een verwijderde opname komt niet terug.
   - **Gedeelde teamruimte:** één koppeling haalt de opnames van alle Plauds in de teamruimte op, met het serienummer van de Plaud waarop ze zijn gemaakt. In elke CALLendar kies je één keer welke Plaud van wie is (**Welke Plaud is van …?**); daarna toont hij alleen de opnames van die Plaud. De ander hoeft niet apart te koppelen. **Verwijderen** haalt de keuze (en bij je eigen koppeling ook die koppeling) weg.
   - Dit gebruikt de **onofficiële** web-API van Plaud (dezelfde als web.plaud.ai), want een gratis officiële koppeling is er niet. Verandert Plaud die, dan stopt het ophalen tot `lib/plaud.js` is aangepast. Het Plaud-token staat alleen in de database (`plaud_accounts`) en gaat nooit naar de browser.
   - Optioneel: zet in Vercel de variabele `CRON_SECRET` (een lange willekeurige tekst); dan accepteert `/api/plaud-cron` alleen nog verzoeken van Vercel zelf.
   - De CALLendar toont alleen opnames uit Plaud (handmatig toevoegen kan niet meer). Per gesprek: kop op één regel (tijd, korte titel, duur), samenvatting van max. 5 regels (opgeschoond met `public/js/plaudtext.js`), transcript in een venster, en **Koppelen aan klant of contactpersoon** (de gesprekken staan dan ook op de klantpagina onder *Gesprekken*).
8. **Klantportaal** (`public/klanten.html`, `public/js/portaal.js`, voor klanten en beheerders): één dashboard voor alle klanten, opgebouwd uit 50 widgets (`public/js/portal-catalog.js`). **Aanvraag doen** en de **Kandidatenbank** staan altijd aan; beheerders krijgen een eigen weergave (**Beheer**: aanvragen via het portaal, klantaccounts, widgets aan/uit en de gegevens van Makcs) en kunnen met **Voorbeeld klant** zien wat klanten zien. De widgets passen zich automatisch in elkaar, zonder gaten, welke er ook aan staan. Onder **Inzicht** zien beheerders hoe klanten het portaal gebruiken: bezoeken per week, wanneer elke klant het laatst keek, op welke vakmensen het vaakst op *Interesse* is geklikt (met link naar de kandidaat) en waar klanten op zoeken, inclusief zoekopdrachten zonder resultaat (kans voor werving). Dat wordt bijgehouden in de tabel `portal_events` (alleen van klanten, niet van beheerders; na 400 dagen opgeruimd). Kandidaten gaan geanonimiseerd naar de klant (code als MK-4F2A9C, functie, provincie, ervaring, talen, rijbewijs, vervoer, soort, beschikbaarheid; geen naam, contactgegevens, woonplaats of tarief). Een aanvraag uit het portaal komt bij Verkoop → Aanvragen met status *Nieuw* en bron *Klantportaal*. Server: `lib/api/portal.js`, instellingen in `app_settings` (sleutel `portal`).
9. **Rapportage** (`public/rapportage.html`, `public/js/rapportage.js`, alleen beheerders): overgenomen uit de Recruitment Hub. Dashboard van de telefoongesprekken uit het spreadsheet **Belregistratie Makcs** in Zoho Sheet: totaaloverzicht, per medewerker (deze week of totaal) en een pdf-belrapport (jsPDF uit `public/vendor/jspdf`).
   - **Koppelen (eenmalig, gratis):** op api-console.zoho.eu (of .com) een *Self Client* maken, een code met scope `ZohoSheet.dataAPI.READ` laten genereren en client-id, client-secret en code invullen op de Rapportage-pagina. De server (`lib/api/rapportage.js`) bewaart een refresh-token in `app_settings` en leest daarna zelf het spreadsheet (hooguit eens per minuut, of met **Verversen**). Secret en tokens gaan nooit naar de browser.
10. **App-versie (PWA)** (`public/manifest.webmanifest`, `public/sw.js`, `public/js/pwa.js`): Makcs is te installeren als app op Windows en Mac (Edge of Chrome), Android en iPhone. In de bovenbalk en op de inlogpagina verschijnt de knop **App installeren** zodra de browser dat aanbiedt. De app opent in een eigen venster met een icoon in het Startmenu en op de taakbalk, en werkt altijd vanzelf bij (het is dezelfde website). De service worker slaat geen gegevens of inlog op; hij toont alleen `offline.html` als er geen internet is. Iconen staan in `public/img/app/`.
11. **Zoom** — niet in het menu: videocalls plannen gaat bij de kandidaat onder **Intake**. De pagina `public/kanalen-zoom.html` is alleen voor beheerders om Zoom te koppelen, te bereiken via de link in Intake zolang Zoom niet gekoppeld is. Code: `public/js/zoom.js`, `public/js/zoomui.js`, server `lib/api/zoom.js`. Server: geplande meetings, cloud-opnames en transcripten van het Zoom-account. Een meeting koppel je aan een kandidaat (met een voorstel als de naam van de kandidaat in het onderwerp staat); die staat dan bij de kandidaat onder **Intake**, met transcript en opname.
   - **Koppelen (eenmalig, gratis, alleen beheerders):** op marketplace.zoom.us een *Server-to-Server OAuth App* maken met de scopes `user:read:list_users:admin`, `meeting:read:list_meetings:admin`, `cloud_recording:read:list_user_recordings:admin`, `cloud_recording:read:list_recording_files:admin` en `meeting:write:meeting:admin` (voor het plannen), activeren, en Account ID, Client ID en Client Secret invullen op de Zoom-pagina. Ze staan in `app_settings` (sleutel `zoom`) en gaan nooit naar de browser.
   - De server haalt hooguit eens per 5 minuten (of met **Verversen**) de meetings en de opnames van de laatste 90 dagen op, downloadt nieuwe transcripten (WebVTT) en bewaart alles in de tabel `zoom_meetings`; oudere opnames en koppelingen blijven staan. Opnames en transcripten bestaan alleen bij cloud-opnames (betaald Zoom-abonnement, met *Audio transcript* aan).
   - **Videocall plannen:** alleen e-mailadres en tijd invullen (duur standaard 30 min). De app maakt de meeting aan op het Zoom-account van de eigenaar, mailt de uitnodiging met de link via Outlook (zie *Outlook instellen*) en koppelt de call meteen aan de kandidaat met dat e-mailadres (Intake). Is mailen niet ingesteld, dan toont de app de link om zelf te versturen. Hetzelfde formulier staat bij elke kandidaat onder **Intake** (e-mail al ingevuld); de call komt dan altijd bij die kandidaat.
   - Lokaal testen met een nagebootste Zoom-server: `ZOOM_TEST_BASE=http://127.0.0.1:<poort>`.
12. **Onboarding kandidaten** (`public/onboarding.html`, `public/js/onboarding.js`, vragen in `public/js/onboarding-questions.js`, server `lib/api/onboarding.js`): een kandidaat komt na het inloggen (en na het kiezen van een eigen wachtwoord) eerst op een vragenlijst, één vraag per scherm en zonder voortgangsbalk of teller. Elk antwoord wordt meteen bewaard (tabel `onboarding`), dus stoppen en later verdergaan kan. Na de laatste vraag komen de antwoorden in het kandidaatprofiel (Werving → Kandidaten): een kandidaat met hetzelfde e-mailadres wordt bijgewerkt (documenten en notities blijven staan), anders komt er een nieuwe bij ("toegevoegd door … (onboarding)"). Daarna komt de vragenlijst niet meer terug. Vragen aanpassen: alleen `onboarding-questions.js`. Beheerders kunnen `/onboarding.html` openen als voorbeeld; dan wordt niets bewaard. Adres: eerst wordt het land gevraagd; bij Nederland vult de kandidaat alleen postcode en huisnummer (en eventueel toevoeging) in, en straat, woonplaats en provincie worden automatisch opgezocht via de gratis PDOK Locatieserver van de overheid (zonder sleutel, via de server; aan te passen met "Aanpassen"). Bij andere landen gewoon zelf invullen.
13. **Beschikbaarheid nabellen** (`public/werving-beschikbaarheid.html`, `public/js/beschikbaarheid.js`, server `lib/api/beschikbaarheid.js`, tabel `avail_claims`): bellijst voor de rol Zaterdag (en beheerders/medewerkers). De server stuurt van een kandidaat alleen naam, telefoonnummer, beschikbaarheid en belgeschiedenis mee; de rest van het profiel komt nooit in de browser van de Zaterdag-rol en is via deze pagina niet te veranderen.
    - **Bellen**: één kandidaat tegelijk uit de belrij (de kaart over de hele breedte), met het telefoonnummer (alleen om te zien; geen belknop of koppeling met de telefoon) en de laatste belpogingen. Je kiest eerst de uitkomst: *Nu beschikbaar*, *Beschikbaar vanaf…* (snelkeuze volgende week / over 2 weken / over een maand of een datum, plus opzegtermijn), *Heeft werk* (tot wanneer), *Geen interesse meer*, *Niet opgenomen* (na een uur weer in de belrij, achteraan), *Voicemail ingesproken*, *Terugbellen volgende week* (komt nu niet uit: volgende week dezelfde dag vanaf 09:00 weer aan de beurt, in de map *vandaag terugbellen* en vooraan in de belrij) of *Nummer klopt niet*. Daarna is een **notitie verplicht** (ook op de server gecontroleerd) en klik je op **Voltooien** (of Enter). Pas dan wordt er opgeslagen: de kaart vouwt zich op tot een papieren vliegtuigje en vliegt in de **map** bovenaan: de cijfertegel *gesproken* (groen) of *niet bereikt* (oranje), die er één bij telt. Landt hij in *gesproken*, dan klinkt er een vrolijke "ping" (twee heldere tonen, in de browser zelf opgewekt; geen geluidsbestand). De blauwe map *vandaag terugbellen* bevat wie vandaag (of eerder) teruggebeld moet worden, en gloeit zolang daar iemand in staat. Een map (of *nu beschikbaar*) aanklikken toont die kandidaten in het overzicht. 12 seconden lang kan de laatste uitkomst ongedaan worden gemaakt. Op een computer werken de cijfers 1–8 om een uitkomst te kiezen; overslaan kan niet, iedere kandidaat krijgt een uitkomst. Wie liever geen beweging ziet (instelling "minder beweging" op het apparaat) krijgt geen animatie. De belmodus past altijd op één scherm (computer, laptop en telefoon): de pagina scrolt niet en niets verspringt als je een uitkomst kiest. Op een computer staan de kandidaat en de uitkomsten naast elkaar; het notitievak vult de ruimte die over is. Op een laag scherm of telefoon maken de uitkomstknoppen plaats voor het invulvak, met een link *Andere uitkomst* om terug te gaan. Het overzicht scrolt wel gewoon.
    - **Belrij**: eerst terugbelafspraken die aan de beurt zijn, dan wie nog nooit is gebeld, dan wie het langst geleden is gebeld. Niet in de rij: wie de laatste 7 dagen is gesproken, wie minder dan een uur geleden niet opnam of een voicemail kreeg (daarna achteraan), geen interesse, geen of verkeerd nummer.
    - **Meerdere bellers tegelijk**: wie een kandidaat in beeld heeft, "claimt" hem 10 minuten; een andere beller slaat hem dan over.
    - **Overzicht**: alle kandidaten met zoeken en filters (in de belrij, terugbelafspraak, vandaag gebeld, nu/later beschikbaar, heeft werk, onbekend, geen interesse, geen of verkeerd nummer); met *Openen* zet je iemand direct in de belmodus.
    - Bovenaan de cijfers van vandaag: nog te bellen, gebeld, gesproken, niet bereikt, vandaag terugbellen, nu beschikbaar.
    - In Werving → Kandidaten zien beheerders en medewerkers bij de kandidaat wanneer en door wie hij is nagebeld, met de uitkomst en een eventuele terugbelafspraak.
14. **Makcs Agenda** (`public/planning-agenda.html`, `public/js/agenda.js`, server `lib/api/agenda.js`, tabel `agenda`): gedeelde maandagenda van beheerders en medewerkers.
    - **Maand**: ma t/m zo met per dag de afspraken (tijd + omschrijving, gekleurd per soort, max. 3 en dan "+N meer"); rechts (op een telefoon: eronder, met stipjes in de kalender) de gekozen dag met alle afspraken, de eigenaar, de notitie en links naar de kandidaat of klant. Klik een dag aan om hem te bekijken, klik nog eens (of op *+ Afspraak*) voor een nieuwe afspraak op die dag.
    - **Soorten**: *Sollicitatie* (gekoppeld aan een kandidaat, zoeken op naam), *Klantafspraak* (gekoppeld aan een klant), *Intern / overig*, en *Terugbellen*: die komen vanzelf uit Werving → Beschikbaarheid (*Terugbellen volgende week*) en zijn hier alleen te bekijken. Elke soort is met de knopjes bovenaan aan of uit te zetten.
    - **Per persoon**: elke afspraak hoort bij een collega (standaard jij); filter op *Iedereen*, *Mijn afspraken* of één collega.
    - **Afspraak**: omschrijving, datum, van/tot (leeg = hele dag), voor wie, kandidaat of klant, notitie en *Belangrijk* (komt bovenaan in de mini-agenda op Start). Wijzigen door erop te klikken; verwijderen met bevestiging.
    - **Tijden** kies je in kwartieren (06:00 t/m 22:45; de server weigert andere minuten). Kies je een begintijd, dan wordt de eindtijd vanzelf een uur later.
    - **Calendly**: geboekte Calendly-afspraken staan er vanzelf in (soort *Calendly*, of *Sollicitatie* als het e-mailadres van de genodigde bij een kandidaat hoort). Die zijn in de agenda alleen te lezen.
15. **Calendly** (`public/planning-calendly.html`, `public/js/calendly.js`, server `lib/api/calendly.js` + `lib/calendly.js`): weekoverzicht (ma t/m zo met tijdlijn; op een telefoon als lijst per dag) van alle via Calendly geboekte afspraken, met wie het heeft geboekt, de locatie of videolink, bij wie (collega op naam of e-mailadres) en een link naar de kandidaat.
    - **Koppelen** (alleen beheerders, op deze pagina): in Calendly → Integrations → API & Webhooks een *Personal access token* maken en hier plakken. De sleutel staat in `app_settings` (key `calendly`) en gaat nooit naar de browser. Is de sleutel van een beheerder van de Calendly-organisatie, dan komen de afspraken van het hele team binnen; anders alleen die van die persoon (dat staat dan op de pagina).
    - **Ophalen**: Calendly-webhooks zijn alleen voor betaalde abonnementen, dus de app haalt zelf op bij het openen van de agenda of deze pagina als het langer dan 5 minuten geleden is (of met *Vernieuwen*): 14 dagen terug tot 120 dagen vooruit. Nieuwe afspraken komen erbij, verzette worden bijgewerkt, geannuleerde verdwijnen. Ze staan in de tabel `agenda` met `source = 'calendly'` en het Calendly-id in `external_id` (geen dubbelingen).

## Gebruikers

Er zijn twee beheerders: `jayjay` (JayJay) en `casper` (Casper). Ze worden vanzelf in de database gezet bij de eerste aanvraag (zie `lib/db.js`). In de code staat alleen een hash van hun wachtwoord, niet het wachtwoord zelf.

## Beveiliging

- Wachtwoorden worden opgeslagen als PBKDF2-hash (SHA-256, 100.000 rondes, eigen salt).
- Na het inloggen krijg je een sessiecookie die JavaScript niet kan lezen (`HttpOnly`) en die alleen naar deze site gaat (`SameSite=Strict`, op https ook `Secure`). In de database staat alleen een hash van die sessie.
- Na 10 mislukte pogingen vanaf hetzelfde IP-adres moet je 15 minuten wachten.

## Zo zet je hem online (eenmalig)

1. Maak een gratis account op [vercel.com](https://vercel.com) en log in met GitHub.
2. Kies **Add New… → Project**, selecteer de repository `Makcs` en klik op **Deploy**. Je hoeft geen instellingen te wijzigen.
3. Ga in het project naar **Storage → Create Database → Neon** (gratis plan) en koppel hem aan het project. Vercel zet dan zelf de `DATABASE_URL`.
4. Ga naar **Deployments** en kies bij de bovenste **Redeploy**, zodat de app de database ziet.
5. Open de site en log in. Bij het eerste bezoek maakt de app de tabellen en de twee beheerders zelf aan.

### Optioneel: mail automatisch laten versturen (Outlook / Microsoft 365)

Niet nodig: zonder deze instellingen opent de app de mail in Outlook op het web. Wil je dat de server de mail zelf verstuurt (zonder dat je op Verzenden hoeft te klikken), stel dan het volgende in.

De app verstuurt mail vanuit een Outlook-mailbox van je Microsoft 365-account, via de Microsoft Graph API. Dat kost niets extra. (Gewoon inloggen met wachtwoord via SMTP heeft Microsoft uitgezet, daarom gaat het via een app-registratie.)

1. Ga naar [entra.microsoft.com](https://entra.microsoft.com) en log in als beheerder van je Microsoft 365.
2. **App registrations → New registration**. Naam bijv. `Makcs web app`, laat de rest staan en klik **Register**.
3. Noteer op de overzichtspagina de **Application (client) ID** en de **Directory (tenant) ID**.
4. **Certificates & secrets → New client secret**, kies een looptijd (max. 24 maanden) en kopieer de **Value** (die zie je maar één keer).
5. **API permissions → Add a permission → Microsoft Graph → Application permissions → Mail.Send → Add permissions**. Klik daarna op **Grant admin consent** en bevestig.
6. Zet in Vercel onder **Settings → Environment Variables**:
   - `MS_TENANT_ID`: de Directory (tenant) ID
   - `MS_CLIENT_ID`: de Application (client) ID
   - `MS_CLIENT_SECRET`: de Value van het client secret (vink **Sensitive** aan)
   - `MAIL_FROM`: de mailbox waarvandaan gemaild wordt, bijv. `noreply@jouwdomein.nl` (moet een bestaande mailbox of gedeelde mailbox in je Microsoft 365 zijn)
7. Kies **Redeploy**. Lukt het versturen dan niet, dan wordt de gebruiker ook niet aangemaakt.

Let op: het client secret verloopt na de gekozen looptijd. Maak dan een nieuw secret en vervang `MS_CLIENT_SECRET` in Vercel.

Daarna zet Vercel elke push naar GitHub vanzelf online.

## Lokaal testen

Je hebt Node.js 20 of nieuwer en een Postgres-database nodig. Zet het adres van de database in een bestand `.env` (zie `.env.example`), en dan:

```bash
npm install
```

```bash
npm run dev
```

Open daarna http://localhost:3000. Wil je uitnodigen testen zonder Outlook, zet dan `MAIL_LOG=1` in `.env`: de mail verschijnt dan in de terminal in plaats van in een mailbox.

## Wat zit erin

- `public/`: de pagina's, opmaak en JavaScript voor de browser
- `public/js/roles.js`: **wie ziet wat**: de rollen en per pagina welke rollen erbij mogen
- `public/js/layout.js`: controleert op elke pagina of je er mag zijn en tekent het menu voor jouw rol
- `api/[route].js`: de enige serverfunctie (Vercel staat op het gratis plan maximaal 12 functies toe). Hij stuurt `/api/<naam>` door naar `lib/api/<naam>.js`: `login`, `logout`, `me`, `password`, `users`, `plaud`, `plaud-calls`, `plaud-cron`, `import`, `notes`, `agenda`, `calendly`, `candidates`, `clients`, `requests`, `files`, `social` en `social-posts`. Nieuwe route? Zet het bestand in `lib/api/` en voeg het toe aan de lijst in `api/[route].js`.
- `lib/records.js`: gedeelde opslag voor kandidaten en klanten (één JSON-object per record)
- `public/js/werving.js`: gedeelde hulp voor de wervingspagina's
- `lib/db.js`: verbinding met de database, tabellen en de twee beheerders
- `lib/auth.js`: wachtwoorden controleren en sessies
- `lib/guard.js`: `requireRole`: controle op de server of je rol iets mag
- `lib/mail.js`: mail versturen via Outlook (Microsoft Graph)
- `scripts/dev.js`: lokale testserver die werkt zoals Vercel
