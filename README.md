# Web app

Een simpele web app die we pagina voor pagina opbouwen. Draait gratis op **Vercel** met een gratis **Neon**-database (Postgres).

## Pagina's

1. **Inloggen** (`public/index.html`): inloggen met gebruikersnaam en wachtwoord. Beheerders gaan daarna naar de beheerpagina, gewone gebruikers zien (voorlopig) een welkomstscherm. Zonder "Ingelogd blijven" duurt een sessie 12 uur of tot je de browser sluit, mét 30 dagen.
2. **Beheer** (`public/beheer.html`, alleen voor beheerders): een gebruiker uitnodigen met alleen een mailadres (naam en rol zijn optioneel). De app bedenkt een gebruikersnaam (uit het mailadres, bijv. `jan.de.vries`) en een wachtwoord, en mailt die naar de nieuwe gebruiker. Lukt de mail niet, dan wordt de gebruiker ook niet aangemaakt. Onder het formulier staat de lijst met alle gebruikers.

## Gebruikers

Er zijn twee beheerders: `beheerder1` en `beheerder2`. Ze worden vanzelf in de database gezet bij de eerste aanvraag (zie `lib/db.js`). In de code staat alleen een hash van hun wachtwoord, niet het wachtwoord zelf.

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

### Mail instellen (Brevo, gratis)

1. Maak een gratis account op [brevo.com](https://www.brevo.com).
2. Bevestig onder **Senders, Domains & Dedicated IPs** het afzenderadres waarmee je wilt mailen (bijv. `noreply@jouwdomein.nl`). Voeg voor de beste aflevering ook je domein toe en zet de DNS-records die Brevo geeft bij je domeinbeheer.
3. Maak onder **SMTP & API → API Keys** een API-sleutel.
4. Zet in Vercel onder **Settings → Environment Variables**:
   - `BREVO_API_KEY`: de API-sleutel
   - `MAIL_FROM`: het bevestigde afzenderadres
   - `MAIL_FROM_NAME` (optioneel): de naam van de afzender, standaard `Makcs`
5. Kies **Redeploy**. Zolang dit niet is ingesteld, zie je op de beheerpagina een melding en kun je niemand uitnodigen.

Daarna zet Vercel elke push naar GitHub vanzelf online.

## Lokaal testen

Je hebt Node.js 20 of nieuwer en een Postgres-database nodig. Zet het adres van de database in een bestand `.env` (zie `.env.example`), en dan:

```bash
npm install
```

```bash
npm run dev
```

Open daarna http://localhost:3000. Wil je uitnodigen testen zonder Brevo, zet dan `MAIL_LOG=1` in `.env`: de mail verschijnt dan in de terminal in plaats van in een mailbox.

## Wat zit erin

- `public/`: de pagina's, opmaak en JavaScript voor de browser
- `api/`: de server (Vercel Functions): `login`, `logout`, `me` (wie is er ingelogd?) en `users` (gebruikers bekijken en uitnodigen, alleen beheerders)
- `lib/db.js`: verbinding met de database, tabellen en de twee beheerders
- `lib/auth.js`: wachtwoorden controleren en sessies
- `lib/mail.js`: mail versturen via Brevo
- `scripts/dev.js`: lokale testserver die werkt zoals Vercel
