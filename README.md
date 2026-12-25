# xls2sepaxml

Web-Tool zum Umwandeln von Excel-Dateien (`.xlsx`) in **SEPA-XML-Bulk-Transfer-Dateien**
(PAIN.001.001.03) für das Online-Banking.

Die App ist für den Betrieb auf einem privaten Server (VPS) als Docker-Container
hinter **Caddy** ausgelegt. Caddy übernimmt HTTPS und den Login.

## Sicherheitskonzept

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
git clone https://github.com/uzorn/xls2sepaxml.git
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
   bearbeiten; „Änderungen prüfen“ validiert die Korrekturen erneut (serverseitig).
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