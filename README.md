# Lemma – CAS-Rechner als Web-App

Offline-fähige PWA für iPad (und andere Browser). Kein Framework, kein CDN.

## Auf das iPad bringen

Die App liegt im Ordner `docs/` und läuft über GitHub Pages:

1. Auf GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
   Branch `main`, Ordner `/docs`, dann **Save**.
2. Nach ein bis zwei Minuten die angezeigte Adresse in Safari öffnen.
3. Teilen → **Zum Home-Bildschirm**. Danach einmal vom Home-Bildschirm mit Internet öffnen.
4. Zum Prüfen: Flugmodus an, App erneut öffnen.

Unter ☰ → Design wählst du zwischen „Taschenrechner“ und „Schlicht“. `ctrl` schaltet die Zweitbelegung.

Verlauf und Definitionen liegen nur auf dem Gerät (localStorage).

## Entwickeln

    npm install
    npm run vendor   # Bibliotheken nach docs/vendor kopieren (inkl. nerdamer-Patch)
    npm run build    # Service Worker neu erzeugen (nach JEDER Änderung in docs/)
    npm start        # http://localhost:8080
    npm test         # Rechenkern
    npm run e2e      # Browser-Test (braucht Playwright mit Chromium)

## Aufbau

| Datei | Inhalt |
|---|---|
| `docs/js/parser.js` | deutsche Eingabe → Baum → LaTeX / nerdamer |
| `docs/js/engine.js` | CAS-Befehle und Gegenproben |
| `docs/js/numeric.js`, `limit.js` | unabhängige Numerik (Nullstellen, Integrale, Grenzwerte) |
| `docs/js/pretty.js` | lesbare Darstellung |
| `docs/js/worker.js`, `client.js` | Web Worker mit Abbruch nach 10 s |
| `docs/js/app.js`, `tools.js`, `graph.js` | Oberfläche |

## Gefundene Fehler in nerdamer 2.1.0

- `e^(x^2)*e^x` wird als `e^x+x^2` ausgegeben (Klammern fehlen) → in `vendor.js` gepatcht.
- `limit(abs(x)/x, x, 0)` liefert `0` → numerische Gegenprobe.
- Sehr kleine Zahlen erscheinen als `2.4e-25`; Sonderfunktionen (`Ci`, `Ei`) sehen aus wie Variablen → abgefangen.

## Grenzen

- „✓ geprüft“ heißt: numerische Gegenprobe an Stichproben bestanden, kein Beweis.
- Keine Ungleichungen, Matrizenrechnung, Differentialgleichungen, Programmierung oder Listen-Statistik.
- Numerische Nullstellensuche im Bereich −10 000 bis 10 000.
