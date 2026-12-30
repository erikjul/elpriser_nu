# elpriser_nu

Aktuel elpris for bopæl i Brejning (TREFOR El-net) og sommerhus i Houvig (RAH Net): nu, seks timer tilbage og frem, døgnets billigste og dyreste timer, de næste tre døgn og året.

## Online

GitHub Actions (`.github/workflows/site.yml`) henter kvarterspriser og tariffer fra Energi Data Service flere gange dagligt og udgiver siden på GitHub Pages. Slå det til under **Settings > Pages > Source: GitHub Actions**, og kør derefter **Actions > Opdater elpriser > Run workflow**.

## På egen computer

`node build.mjs` og derefter `node server.mjs`. Åbn http://localhost:8080. Det kræver Node 22 og ingen pakker.

## Udvikling

Ret i `src/`, og kør `node test.mjs` og `node build.mjs`. Netselskaber og tarifkoder står øverst i `src/app.js`. `node snapshot.mjs` fornyer de indbyggede data.

## Kilder

Priser og tariffer: Energi Data Service (Energinet). Reserve: elprisenligenu.dk. Vejrdata: Open-Meteo. Skrifttype: Familjen Grotesk (SIL Open Font License).
