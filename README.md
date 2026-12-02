# Web app

Een simpele web app die we pagina voor pagina opbouwen.

## Pagina's

1. **Inloggen** (`index.html`): inloggen met gebruikersnaam en wachtwoord. Na het inloggen zie je een welkomstscherm met een uitlogknop. Met "Ingelogd blijven" blijf je ook na het sluiten van de browser ingelogd.

## Gebruikers

Er zijn vijf gebruikers: `admin`, `lisa`, `mark`, `sophie` en `bram`. De wachtwoorden staan niet in de code, alleen een hash ervan (`js/auth.js`).

Let op: het inloggen gebeurt helemaal in de browser. Dat is een drempel, geen echte beveiliging. Voor echte beveiliging is later een server nodig.

## Starten

```bash
python3 -m http.server 8000
```

Open daarna http://localhost:8000.
