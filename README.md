# xls2sepaxml

Web-Tool zum Umwandeln von Excel-Dateien (`.xlsx`) in **SEPA-XML-Bulk-Transfer-Dateien**
(PAIN.001.001.03) für das Online-Banking.

Es gibt zwei Varianten:

- **Browser-SPA (GitHub Pages):** <https://uli-z.github.io/xls2sepaxml/> –
  läuft vollständig im Browser, die Datei wird nicht hochgeladen. Der Quellcode
  liegt in [`docs/`](docs/).
- **Server-Variante (Docker + Caddy):** für den Betrieb auf einem privaten Server
  (VPS) mit HTTPS und Login. Die App läuft als Docker-Container hinter **Caddy**.

## Browser-SPA (GitHub Pages)

Die statische Version unter [`docs/`](docs/) wird von GitHub Pages unter
<https://uli-z.github.io/xls2sepaxml/> ausgeliefert. Sie bietet denselben
Ablauf (Hochladen → Spalten zuordnen → Vorschau/Korrekturen → SEPA-XML) und
benötigt keinen Server:

- **Alles im Browser:** Die `.xlsx`-Datei wird mit SheetJS (lokal eingebunden)
  gelesen, validiert und in SEPA-XML umgewandelt. Es gibt keine Uploads und keine
  Server-Aufrufe; die Datei verlässt das Gerät nicht.
- **Keine Persistenz:** Vorgänge liegen nur im Arbeitsspeicher (kein
  `localStorage`/`sessionStorage`/IndexedDB), bis zu 30 Minuten Inaktivität,
  max. 32 Einträge, 32 MiB pro Eintrag bzw. 64 MiB gesamt mit LRU-Verdrängung. Ein Neuladen der Seite
  verwirft den Vorgang und zeigt eine entsprechende Meldung. Browser-Vor/Zurück
  funktioniert über Hash-Routen (`#/mapping/…`, `#/preview/…`) und hält alte
  Zwischenstände bis zur Verdrängung gültig.
- **Grenzen und Prüfungen:** max. 5 MB Upload, 10.000 Zeilen, 100 Spalten,
  Zip-Bomben-Prüfung (max. 100 MB entpackt, 10 MB pro Eintrag), IBAN-/BIC-Prüfung
  und BIC-Ableitung mit denselben Referenzdaten wie die Python-Version.
- **SEPA-Erzeugung:** Struktur und Regeln entsprechen `sepaxml`
  (pain.001.001.03); die Ausgabe wird in den Python-Tests gegen das XSD
  validiert. Die Browser-Version validiert das erzeugte XML nicht selbst gegen
  das XSD. Bei Namen/Verwendungszwecken werden Umlaute und übliche europäische
  Sonderzeichen nach ASCII transliteriert (z. B. `ß` → `ss`); exotischere
  Schriftsysteme werden dabei nicht so vollständig abgebildet wie mit
  `text-unidecode` in der Python-Version.
- **CSP per Meta-Tag**, da GitHub Pages keine eigenen HTTP-Header erlaubt;
  Styles/JS sind lokal und ohne Inline-Skripte/-Styles. Ein `frame-ancestors`-
  Schutz ist per Meta-Tag nicht wirksam (Clickjacking-Schutz gibt es auf
  GitHub Pages daher nicht).
- **Hinweis:** GitHub Pages ist öffentlich und hat keinen Login. Bitte keine
  sensiblen Daten in öffentlichen Issues oder Commits ablegen; hochgeladene
  Dateien werden ohnehin nie an GitHub gesendet.

Referenzdaten und Herkunft: [`docs/data/README.md`](docs/data/README.md),
vendored SheetJS: [`docs/vendor/README.md`](docs/vendor/README.md).

### Referenzen und Lizenzen der SPA

- **SheetJS CE 0.20.3** (Apache-2.0): eingebunden unter `docs/vendor/`,
  Lizenz in `docs/vendor/LICENSE.sheetjs`.
- **schwifty 2026.11.4** (MIT) und **pycountry 26.2.16** (LGPL-2.1): daraus
  erzeugte IBAN-/BIC-/Länderdaten unter `docs/data/` inkl. Lizenzdateien.
- **sepaxml 2.7.0** (MIT): diente als Verhaltens-/Ausgabereferenz für die eigene
  SEPA-XML-Implementierung in `docs/js/sepa.js`; kein Python-Code oder
  XSD-Schema wird in der SPA ausgeliefert. `xmlschema` wird nur in den
  Python-Tests zur XSD-Validierung verwendet.
- **text-unidecode 1.3** (Artistic License/GPL): Referenz für die
  Transliteration; eingebaut ist nur eine kleine eigene Zeichentabelle, nicht
  die vollständige Bibliotheksdatenbank.
- Es ist keine XML-/SEPA-JS-Bibliothek von Drittanbietern eingebunden; die
  SEPA-XML-Ausgabe wird in `docs/js/sepa.js` selbst per String-Aufbau erzeugt.
  Geprüfte, aber nicht verwendete npm-Pakete (z. B. `sepa-js-xml`, `sepa-xml`,
  `sepa.js`) wurden nicht kopiert.

Details und Lizenztexte: [`docs/references/README.md`](docs/references/README.md).

### SPA lokal testen und deployen

```bash
# Referenzdaten bei Änderungen an den Python-Abhängigkeiten neu erzeugen
.venv/bin/python scripts/export_spa_data.py

# Lokal ausliefern (z. B. http://127.0.0.1:8000)
python3 -m http.server 8000 --directory docs

# JS-Unit-Tests (Node 20 im Docker, offline)
docker run --rm -v "$PWD":/work -w /work node:20-alpine \
  node --test tests/js/*.test.mjs
```

Deployment über GitHub Pages: Im Repository unter **Settings → Pages** als
Quelle „Deploy from a branch“ wählen, Branch `master`, Ordner `/docs`. Die Datei
`docs/.nojekyll` verhindert eine Jekyll-Verarbeitung. Änderungen werden mit einem
Push auf `master` automatisch veröffentlicht.

## Sicherheitskonzept (Server-Variante)

- **Keine Persistenz:** Hochgeladene Dateien werden ausschließlich im Arbeitsspeicher
  verarbeitet. Für die Vor-/Zurück-Navigation hält der Prozess den aktuellen Vorgang
  kurzlebig im RAM (max. 30 Minuten Inaktivität, danach oder beim Neustart verworfen).
  Der Container hat ein schreibgeschütztes Dateisystem; `/tmp` ist ein flüchtiger
  RAM-Speicher (tmpfs) ohne Möglichkeit, Daten dauerhaft abzulegen. Es gibt keine
  Volumes für die App.
- **Kein öffentlicher App-Port:** Nur Caddy veröffentlicht Ports 80/443. Die App ist
  ausschließlich im internen Docker-Netz erreichbar.
- **Login:** Caddy `basic_auth` (bcrypt-Hash) für die gesamte App.
- **Härtung:** Non-Root-Benutzer, `read_only`, alle Linux-Capabilities entfernt,
  `no-new-privileges`, Speicherlimit 512 MB, Upload-Limit 5 MB,
  Schutz gegen Zip-Bomben, Sicherheits-Header (CSP etc.).
- **Keine stillen Fehler:** Ungültige Zeilen werden listingt und blockieren den
  Download, bis sie korrigiert oder ausdrücklich übersprungen werden.

## Voraussetzungen

- Docker mit Compose-Plugin (`docker compose version`)
- Ein VPS mit öffentlicher IP; Firewall gibt nur Ports **80 und 443** frei
- Optional: eine Domain, deren DNS-A-Record auf die VPS-IP zeigt
  (für automatische Let's-Encrypt-Zertifikate)

## Installation auf dem VPS

```bash
# 1. Code besorgen
git clone https://github.com/Uli-Z/xls2sepaxml.git
cd xls2sepaxml

# 2. Konfiguration anlegen
cp .env.example .env

# Login-Passwort-Hash erzeugen und in .env als BASIC_AUTH_HASH eintragen
# (PASSWORT vorher durch ein langes, zufälliges ersetzen):
docker run --rm caddy:2-alpine caddy hash-password --plaintext 'PASSWORT'
# WICHTIG: Beim Eintragen jeden "$" im Hash verdoppeln ("$2a$14$..." → "$$2a$$14$..."),
# sonst interpretiert Docker Compose die $-Zeichen als Variablen und der Hash
# wird unbrauchbar.

# 3. Starten
docker compose up -d --build

# 4. Status prüfen (beide Dienste sollten "healthy"/"running" sein)
docker compose ps
```

Dann im Browser öffnen: `https://SERVER-DOMAIN-ODER-IP` – Login mit
`BASIC_AUTH_USER` und dem-obigen Passwort.

### Domain vs. nur IP

- **Mit Domain:** `SITE_ADDRESS=sepa.example.com` in `.env` setzen. Caddy holt
  automatisch ein Let's-Encrypt-Zertifikat (DNS muss bereits zeigen).
- **Nur IP / ohne Domain:** `SITE_ADDRESS=DEINE-IP` in `.env` setzen (z. B.
  `SITE_ADDRESS=203.0.113.10`) und im `Caddyfile` die Zeile `tls internal`
  einkommentieren, um ein selbstsigniertes Zertifikat zu verwenden. Der Browser
  wird eine Warnung anzeigen – im Zweifel die Zertifikats-Warnung bestätigen.
  `SITE_ADDRESS` leer lassen führt zum Standard `localhost` – dann funktioniert
  der Zugriff nur auf der Server-Konsole selbst, nicht über die IP.
  **Ohne TLS würden Login und alle IBANs im Klartext übertragen – daher immer
  HTTPS verwenden.**

## Verwendung

1. **Hochladen:** `.xlsx`-Datei mit Überweisungen auswählen (max. 5 MB, 10.000 Zeilen,
   erstes Tabellenblatt).
2. **Spalten zuordnen:** Empfängername, IBAN, (optional) BIC, Betrag, Verwendungszweck;
   Absenderdaten und Ausführungsdatum (Standard: heute) eingeben.
3. **Vorschau & Korrekturen:** Gültige Zeilen, Gesamtsumme und Hinweise prüfen.
   Die Tabelle lässt sich durchsuchen/filtern und per Klick auf eine Zelle direkt
   bearbeiten; „Änderungen prüfen“ validiert die Korrekturen erneut (bei der
   Server-Variante serverseitig, bei der SPA im Browser).
   Fehlerhafte Zeilen blockieren den Download, bis sie korrigiert oder per Häkchen
   ausdrücklich übersprungen werden. Eine fehlende oder falsche BIC ist nur ein
   Hinweis – sie wird aus der IBAN abgeleitet.
4. **Download:** `sepa_transfer.xml` ins Online-Banking hochladen.

Akzeptierte Betragsformate: `1234`, `1234,56`, `1.234,56`, `1,234.56`, `5 €`.
Ein einzelner Punkt/Komma mit genau 3 Nachfolgestellen gilt als Tausendertrennung
(`1.234` = 1234). Beträge müssen positiv sein und dürfen höchstens 2 Nachkommastellen haben.

## Betrieb

```bash
# Logs ansehen
docker compose logs -f app
docker compose logs -f caddy

# Neustart / Update auf aktuelle deps
docker compose up -d --build

# Stoppen
docker compose down
```

- **Keine Backups nötig:** Die App speichert dauerhaft nichts. Nur das
  Caddy-Zertifikats-Volume (`caddy_data`) enthält etwas (Zertifikate).
- **Neustart:** Laufende Vorgänge gehen dabei verloren (by design).
- **Vor/Zurück:** Die Vorschau-Seiten sind per GET erreichbar; dafür vergibt der
  Server zufällige, kurzlebige Tokens in der URL. Die App läuft deshalb mit genau
  einem Gunicorn-Worker (mehrere Worker würden Tokens verlieren). Gunicorn- und
  Caddy-Access-Logs lassen den Query-String (und Caddy den Authorization-Header)
  weg, damit Tokens/Zugangsdaten nicht in Logs stehen.
- **Firewall (Beispiel ufw):** `sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw enable`

## Entwicklung

```bash
# Abhängigkeiten pinnen + Entwicklungsumgebung einrichten
bash scripts/pin_requirements.sh

# Tests (offline, ohne Netzwerk)
.venv/bin/python -m pytest -q

# Lokaler Dev-Server (ohne Caddy/Login – nur 127.0.0.1)
.venv/bin/xls2sepa-web
# oder: .venv/bin/python -m flask --app xls2sepaxml.web run
```

Vor einem Release/Docker-Build muss `requirements.txt` exakt gepinnte Versionen
enthalten (erzeugt durch `scripts/pin_requirements.sh`).

## Lizenz

MIT