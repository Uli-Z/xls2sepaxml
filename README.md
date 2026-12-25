# xls2sepaxml

Web-Tool zum Umwandeln von Excel-Dateien (`.xlsx`) in **SEPA-XML-Bulk-Transfer-Dateien**
(PAIN.001.001.03) für das Online-Banking. Die Anwendung ist eine rein statische
Browser-SPA und läuft unter **https://uli-z.github.io/xls2sepaxml/** auf GitHub Pages.
Es gibt keinen Server, keine Uploads und keine Datenbank.

## Funktionen

- **Datei analysieren:** `.xlsx`-Datei auswählen (max. 5 MB, 10.000 Zeilen, 100 Spalten,
  erstes Tabellenblatt). Die Datei wird mit dem lokal eingebundenen SheetJS im
  Browser gelesen.
- **Spalten zuordnen:** Empfängername, IBAN, BIC (optional), Betrag und
  Verwendungszweck automatisch vorschlagen lassen und die Absenderdaten sowie das
  Ausführungsdatum eingeben.
- **Vorschau & Korrekturen:** Gültige Zeilen, Gesamtsumme und Hinweise prüfen;
  Tabelle durchsuchen/filtern und Zellen per Klick bearbeiten. „Änderungen
  prüfen“ validiert die Korrekturen erneut im Browser. Fehlerhafte Zeilen
  blockieren den Download, bis sie korrigiert oder ausdrücklich übersprungen
  werden. Eine fehlende oder falsche BIC ist nur ein Hinweis – sie wird aus der
  IBAN abgeleitet.
- **Download:** `sepa_transfer.xml` im Format `pain.001.001.03` erzeugen und
  herunterladen; die XML-Struktur orientiert sich an der Ausgabe von `sepaxml`
  2.7.0.
- **Sprachen:** Standardmäßig Englisch; bei deutscher Browsereinstellung
  (`navigator.languages`/`navigator.language`) wird automatisch Deutsch
  angezeigt. Über den Umschalter oben rechts lässt sich die Sprache manuell
  zwischen Englisch und Deutsch wechseln; die Auswahl gilt für die aktuelle
  Seite im Arbeitsspeicher und fällt beim Neuladen auf die Browsereinstellung
  zurück (keine Speicherung). Unterstützt werden Englisch und Deutsch
  (`docs/js/i18n.js`).
- **Keine Persistenz:** Vorgänge liegen ausschließlich im Arbeitsspeicher (kein
  `localStorage`, `sessionStorage` oder IndexedDB). Ein Neuladen der Seite
  verwirft den Vorgang und zeigt eine entsprechende Meldung. Browser-Vor/Zurück
  funktioniert über Hash-Routen und hält alte Zwischenstände bis zur
  Verdrängung gültig (30 Minuten Inaktivität, max. 32 Einträge, 32 MiB pro
  Eintrag, 64 MiB gesamt, LRU).
- **Grenzen und Schutz:** max. 5 MB Dateigröße, 10.000 Zeilen, 100 Spalten,
  Zip-Bomben-Prüfung über das zentrale Zip-Verzeichnis (max. 100 MB entpackt,
  10 MB pro Eintrag).

Akzeptierte Betragsformate: `1234`, `1234,56`, `1.234,56`, `1,234.56`, `5 €`.
Ein einzelner Punkt bzw. ein einzelnes Komma mit genau 3 Nachfolgestellen gilt
als Tausendertrennung (`1.234` = 1234). Beträge müssen positiv sein und dürfen
höchstens 2 Nachkommastellen haben.

## Datenschutz und Sicherheitskonzept

- **Alles im Browser:** Die Excel-Datei wird nie hochgeladen und verlässt das
  Gerät nicht. Es gibt keine Server-Aufrufe außer dem Laden der statischen
  Dateien von GitHub Pages.
- **Keine Speicherung:** Hochgeladene Inhalte werden nicht persistiert; der
  kurzlebige Zustand für die Navigation liegt nur im RAM.
- **Kein Login:** GitHub Pages ist öffentlich. Sensible Daten dürfen nicht in
  öffentlichen Issues oder Commits landen; die verarbeiteten Dateien werden
  ohnehin nie an GitHub gesendet.
- **CSP per Meta-Tag:** Da GitHub Pages keine eigenen HTTP-Header setzen kann,
  stehen die CSP-Direktiven im `<meta>`-Tag. Ein `frame-ancestors`-Schutz ist
  per Meta-Tag nicht wirksam; Clickjacking-Schutz gibt es auf GitHub Pages
  daher nicht. Styles und Skripte sind lokal eingebunden, ohne Inline-Skripte
  oder Inline-Styles.
- **Kein XSS über Dateiinhalte:** Zell-, Spalten- und Fehlertexte werden
  ausschließlich über `textContent`/DOM-Properties gesetzt, nie per
  `innerHTML` mit Dateiinhalten.

## SEPA-XML und Validierung

Die SEPA-XML-Ausgabe wird in `docs/js/sepa.js` ohne XML-Bibliothek per
String-Aufbau erzeugt. Es ist **keine** XML-, SEPA- oder IBAN-JavaScript-
Bibliothek von Drittanbietern eingebunden; geprüfte npm-Pakete (z. B.
`sepa-js-xml`, `sepa-xml`, `sepa.js`) wurden nicht verwendet oder kopiert.

- Die Struktur (IDs, Zeitstempel, Elementreihenfolge, Betragsdarstellung,
  Escaping, Umlaut-/Sonderzeichenbehandlung) wurde bei der Portierung gegen
  `sepaxml` 2.7.0 und das pain.001.001.03-XSD geprüft.
- Vor dem Download prüft die SPA mit dem eingebauten `DOMParser`, ob das XML
  wohlgeformt ist und das erwartete Wurzelelement im Namespace
  `urn:iso:std:iso:20022:tech:xsd:pain.001.001.03` besitzt.
- Eine vollständige XSD-Validierung im Browser ist bewusst nicht eingebaut: Sie
  bräuchte eine WebAssembly-Engine (z. B. libxml2-wasm/xmllint-wasm, ca. 0,8–1 MB
  plus XSD-Schema) sowie CSP-Ausnahmen für WebAssembly; der Nutzen für die hier
  deterministisch erzeugte, feste XML-Struktur steht in keinem guten Verhältnis
  zu Größe und Angriffsfläche. Die XSD-Konformität wurde bei der Portierung
  extern geprüft; die JS-Tests prüfen die exakte Ausgabestruktur.
- Namen und Verwendungszwecke werden nach ASCII transliteriert (z. B. `ß` → `ss`,
  `€` → `EUR`, außerdem lateinische Sonderzeichen sowie griechische und
  kyrillische Grundbuchstaben). Andere Schriftsysteme sind nicht vollständig
  abgebildet; solche Zeichen werden entfernt, was bei leerem Ergebnis zu einer
  klaren Fehlermeldung führt.

## Referenzen und Lizenzen

- **SheetJS CE 0.20.3** (Apache-2.0): eingebunden unter `docs/vendor/`,
  Lizenz in `docs/vendor/LICENSE.sheetjs`.
- **schwifty 2026.11.4** (MIT) und **pycountry 26.2.16** (LGPL-2.1): daraus
  erzeugte IBAN-/BIC-/Länderdaten unter `docs/data/` inkl. Lizenzdateien.
- **sepaxml 2.7.0** (MIT): Verhaltens-/Ausgabereferenz für die eigene
  SEPA-XML-Implementierung; kein Python-Code oder XSD-Schema werden in der SPA
  ausgeliefert.
- **text-unidecode 1.3** (Artistic License/GPL): Referenz für die
  Transliteration; eingebaut ist nur eine kleine eigene Zeichentabelle, nicht
  die vollständige Bibliotheksdatenbank.
- Details und Lizenztexte: [`docs/references/README.md`](docs/references/README.md),
  [`docs/data/README.md`](docs/data/README.md),
  [`docs/vendor/README.md`](docs/vendor/README.md).

Die frühere Flask-/Docker-/Caddy-Variante wurde entfernt; dieses Repository
enthält ausschließlich die statische Browser-SPA.

## Projektstruktur

```text
docs/                 GitHub-Pages-Seite (statisch, ohne Build)
  index.html
  app.css
  favicon.svg
  .nojekyll
  js/                 ES-Module: main, i18n, core, iban, sepa, xlsx-parse,
                      editor, state-store, data
  data/               erzeugte IBAN-/BIC-Referenzdaten + Lizenzen
  vendor/             SheetJS + Lizenz
  references/         Herkunft/Lizenzen der Referenzen
tests/js/             Node-Tests (node --test, ohne Installationsschritt)
```

## Entwicklung und Tests

Es gibt keinen Build-Schritt. Die Dateien unter `docs/` können direkt über einen
beliebigen statischen HTTP-Server ausgeliefert werden, z. B.:

```bash
npx --yes serve docs
# oder
npx --yes http-server docs -p 8000
```

JS-Unit-Tests (Node 20+, offline):

```bash
node --test tests/js/*.test.mjs
# Falls lokal kein Node installiert ist:
docker run --rm -v "$PWD":/work -w /work node:20-alpine \
  node --test tests/js/*.test.mjs
```

Die Sprache wird beim Laden aus der Browsersprache ermittelt
(`navigator.languages`/`navigator.language`): Englisch ist Standard, Deutsch
wird bei deutscher Browsersprache gewählt. Zusätzlich kann oben rechts manuell
umgeschaltet werden; die manuelle Wahl wird nicht gespeichert und gilt bis zum
Neuladen. Die Browser-Zuordnung lässt sich in den Browser-Einstellungen ändern
und durch Neuladen prüfen.

## Deployment

GitHub Pages ist für das Repository auf Branch `master`, Ordner `/docs`
eingerichtet (`https://uli-z.github.io/xls2sepaxml/`). Ein Push auf `master`
veröffentlicht die Änderungen automatisch. Die Datei `docs/.nojekyll`
verhindert eine Jekyll-Verarbeitung; alle Asset-Pfade sind relativ und
funktionieren daher unter dem Unterpfad `/xls2sepaxml/`.

## Lizenz

MIT
