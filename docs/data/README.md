# Referenzdaten der Browser-Version

Diese JSON-Dateien werden von `scripts/export_spa_data.py` aus den installierten
Python-Paketen erzeugt und von der SPA (`docs/js/`) geladen:

| Datei | Inhalt | Quelle |
| --- | --- | --- |
| `iban-spec.json` | IBAN-Länge, BBAN-Muster und Bankleitzahl-Positionen je Land | `schwifty` 2026.11.4 (MIT) |
| `bic-map.json` | Bankleitzahl → BIC je Land | Bankregister von `schwifty` 2026.11.4 (MIT) |
| `bic-countries.json` | Gültige ISO-3166-1-Alpha-2-Ländercodes (inkl. `XK`) | `pycountry` 26.2.16 (LGPL-2.1) / ISO 3166 |

Die Lizenzen von `schwifty` und `pycountry` liegen in `LICENSE.schwifty` bzw.
`LICENSE.pycountry` (bei `pycountry` werden nur die faktischen Ländercodes
verwendet). Die Daten werden unverändert bzw. als kompakte Nachschlagetabelle
weitergegeben; Änderungen an den Python-Abhängigkeiten sollten mit einem
erneuten Lauf von `scripts/export_spa_data.py` übernommen werden.
