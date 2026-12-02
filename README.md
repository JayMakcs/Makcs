# Web app

Een simpele web app die we pagina voor pagina opbouwen.

## Pagina's

1. **Inloggen** (`index.html`): inloggen met gebruikersnaam en wachtwoord. Na het inloggen zie je een welkomstscherm met een uitlogknop. Met "Ingelogd blijven" blijf je ook na het sluiten van de browser ingelogd.

## Gebruikers

Er zijn twee beheerders: `beheerder1` en `beheerder2`. De wachtwoorden staan niet in de code, alleen een hash ervan (`js/auth.js`).

Later kunnen beheerders in de backend nieuwe gebruikers uitnodigen met alleen een mailadres; de app maakt dan een gebruikersnaam en wachtwoord aan en mailt die naar de nieuwe gebruiker.

Let op: het inloggen gebeurt helemaal in de browser. Dat is een drempel, geen echte beveiliging. Voor echte beveiliging is later een server nodig.

## Starten

```bash
python3 -m http.server 8000
```

Open daarna http://localhost:8000.
