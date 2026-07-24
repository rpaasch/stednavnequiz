# Stednavnequiz

En lille **PWA** (installerbar web-app) hvor du gætter om et dansk stednavn er
**ægte** eller **opdigtet**.

Ægte navne kommer fra **Danske Stednavne** (DAWA / Klimadatastyrelsen). De opdigtede
navne dannes af en n-gram/Markov-model kombineret med sammensmeltning af de ægte navnes
bygningsled (-rup, -lev, -toft, -bjerg, -mose, -gård …), så de lyder skræmmende autentiske
— fx *Bogholm*, *Kaluntebro*, *Mariegård*. Et kollisionsfilter sikrer at et opdigtet
navn aldrig ved et tilfælde rammer et ægte. Navnets `status` (`suAutoriseret` /
`officielt` / `uofficielt`) giver gratis sværhedsgrader.

## Spil den nu

- **Hurtigst:** åbn `standalone.html` i en browser (alt er inlinet i én fil — virker uden server).
- **Som rigtig app:** hostet et sted med HTTPS (se nedenfor) og "Føj til hjemmeskærm".

## Installér som app på iPhone

1. Host mappen på HTTPS. Nemmest er **GitHub Pages**: push repoet, og slå
   *Settings ▸ Pages ▸ Deploy from branch ▸ main ▸ / (root)* til.
2. Åbn siden i **Safari** på iPhone.
3. Tryk **Del ▸ Føj til hjemmeskærm**. Nu ligger den som et app-ikon, kører i fuldskærm
   og virker offline (service worker cacher app-skallen + data).

Fungerer tilsvarende på Android (Chrome: "Installér app").

## Projektstruktur

```
index.html              App-skal (hjem, spil, resultat, om)
styles.css              Styling (lys/mørk via prefers-color-scheme)
src/quiz.js             Ren logik: PlaceStore, FakeNameGenerator, QuizEngine, ScoreState
src/app.js              UI-lag: binder DOM til quiz.js, localStorage, service worker
manifest.webmanifest    PWA-manifest
service-worker.js       Offline-cache af app-skallen
icons/                  App-ikoner (PNG)
data/places_seed.json   Startdatasæt: 112 kuraterede ægte navne (bundtes)
test/quiz.test.mjs      Node-tests af logikken
tools/
  fetch_data.py         Henter den fulde DAWA-bunke → data/places_full.json (åbent net)
  validate_seed.py      Validerer startdatasættet (offline)
  make_icons.py         Genererer app-ikonerne
  build_standalone.py   Inliner alt til standalone.html
```

## Udvikling

```bash
node --test                       # kør logik-testene (10 stk.)
python3 tools/validate_seed.py    # validér datasættet
python3 tools/build_standalone.py # genbyg standalone.html efter ændringer
python3 tools/make_icons.py       # genskab ikoner
```

Kør lokalt som rigtig PWA (service worker kræver http, ikke file://):

```bash
python3 -m http.server 8000       # åbn http://localhost:8000
```

## Hent det fulde datasæt (valgfrit, men anbefalet)

Startdatasættet er nok til at spille. Vil du have hele bunken på ~140.000 navne, så kør
hentescriptet **på en maskine med netadgang** (appen selv rører aldrig netværket):

```bash
python3 tools/fetch_data.py --out data/places_full.json
```

Appen foretrækker automatisk `data/places_full.json` når den findes. Kør derefter
`build_standalone.py --full`, hvis du også vil have den store bunke i standalone-filen.

> **Bemærk:** DAWA lukker **17. august 2026**, og Danske Stednavne er ikke opdateret
> siden september 2025 (statiske data). Hent bunken i god tid og bag den ind i appen.

## Kreditering (licenskrav)

Data: **Frie geografiske data — Klimadatastyrelsen (DAWA / Danske Stednavne).**
Kreditering er påkrævet, ellers fri brug. Krediteringen vises i appens "Om"-skærm.
