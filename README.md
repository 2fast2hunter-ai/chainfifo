# ChainFIFO v1.1 — 100 % Offline Krypto-Steuerrechner (FIFO/LIFO/HIFO & § 23 EStG)

Kostenloser, rein clientseitiger Krypto-Steuerrechner direkt im Browser. Kein Account, kein Cloud-Upload, kein Tracking.

## Features (v1.1)
- **Automatische Börsen-CSV-Erkennung:** Binance (Spot Trade History), Coinbase (inkl. Metadaten-Vorzeilen), Kraken (inkl. `XXBTZEUR`/`XETHZEUR`-Normalisierung), Bitpanda (filtert reine Fiat-Zeilen heraus), Revolut (inkl. `€`/`$`-Werte & US-Datumsformate) sowie generische DE/EN-CSV-Dateien.
- **Lot-Matching:** FIFO, LIFO und HIFO inkl. proportionaler Kauf-/Verkaufsgebühren.
- **Deutschland § 23 EStG:** 1-Jahres-Haltefrist (> 365 Tage steuerfrei) und 1.000-€-Freigrenze.
- **Jahresend-Tax-Loss-Harvesting-Check:** Zeigt offene Lots mit `HARVEST_LOSS`, `WAIT_FOR_1Y` und `TAX_FREE_DE`.
- **CSV-Export & Druck/PDF-Ansicht** für Steuerberater / Finanzamt.
- **100 % offline Support-QR-Codes:** Lokale SVGs (`assets/qr-usdc.svg`, `assets/qr-btc.svg`) ohne externe APIs.
- **SEO-Guides:** `guide-estg-23.html`, `guide-exchanges.html`, `robots.txt`, `sitemap.xml`.

## Tests ausführen
```bash
npm test
```
(12/12 Unit-Tests via Node Test Runner, 0 externe Runtime-Abhängigkeiten.)

## 0-€-Deployment
- **GitHub Pages:** Workflow liegt bereit unter `.github/workflows/pages.yml`.
- **Vercel:** Statische Konfiguration inkl. Security-Headers unter `vercel.json`.
