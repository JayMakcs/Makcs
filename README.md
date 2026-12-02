# Web app

Een simpele web app die we pagina voor pagina opbouwen. Draait gratis op **Vercel** met een gratis **Neon**-database (Postgres).

## Pagina's

1. **Inloggen** (`public/index.html`): inloggen met gebruikersnaam en wachtwoord. Na het inloggen zie je een welkomstscherm met een uitlogknop. Zonder "Ingelogd blijven" duurt een sessie 12 uur of tot je de browser sluit, mét 30 dagen.

## Gebruikers

Er zijn twee beheerders: `beheerder1` en `beheerder2`. Ze worden vanzelf in de database gezet bij de eerste aanvraag (zie `lib/db.js`). In de code staat alleen een hash van hun wachtwoord, niet het wachtwoord zelf.

Later kunnen beheerders nieuwe gebruikers uitnodigen met alleen een mailadres; de app maakt dan een gebruikersnaam en wachtwoord aan en mailt die naar de nieuwe gebruiker.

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

Daarna zet Vercel elke push naar GitHub vanzelf online.

## Lokaal testen

Je hebt Node.js 20 of nieuwer en een Postgres-database nodig. Zet het adres van de database in een bestand `.env` (zie `.env.example`), en dan:

```bash
npm install
```

```bash
npm run dev
```

Open daarna http://localhost:3000.

## Wat zit erin

- `public/`: de pagina's, opmaak en JavaScript voor de browser
- `api/`: de server (Vercel Functions): `login`, `logout` en `me` (wie is er ingelogd?)
- `lib/db.js`: verbinding met de database, tabellen en de twee beheerders
- `lib/auth.js`: wachtwoorden controleren en sessies
- `scripts/dev.js`: lokale testserver die werkt zoals Vercel
