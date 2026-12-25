# Referenzen der Browser-Version

Die SPA verwendet nur die unter [`../vendor/`](../vendor/) eingebundene
Bibliothek SheetJS sowie die aus Python-Abhängigkeiten erzeugten Daten unter
[`../data/`](../data/). Alles Weitere in `docs/js/` ist eine eigene
JavaScript-Umsetzung dieses Projekts (ursprünglich aus der früheren
Flask-/Python-Variante portiert).

| Referenz | Verwendung in der SPA | Lizenz/Hinweis |
| --- | --- | --- |
| SheetJS CE 0.20.3 | .xlsx lesen, als `docs/vendor/xlsx.core.min.js` eingebunden | Apache-2.0, `docs/vendor/LICENSE.sheetjs` |
| `schwifty` 2026.11.4 | IBAN-Spezifikationen und BIC-Bankregister als erzeugte JSON-Daten | MIT, `docs/data/LICENSE.schwifty` |
| `pycountry` 26.2.16 | ISO-3166-Ländercodes als erzeugte JSON-Liste | LGPL-2.1, `docs/data/LICENSE.pycountry` |
| `sepaxml` 2.7.0 | Verhaltens-/Ausgabereferenz für die eigene SEPA-XML-Erzeugung in `docs/js/sepa.js` (Struktur, IDs, Zeitstempel, Betrags-/Textbehandlung) | MIT, `LICENSE.sepaxml`; kein Python-Code und kein XSD-Schema werden ausgeliefert |
| `text-unidecode` 1.3 | Referenz für die Transliteration in `docs/js/sepa.js` (nur kleine manuell gepflegte Zeichentabelle, keine Übernahme der vollständigen Tabelle) | Artistic License/GPL, `LICENSE.text-unidecode` |
| `xmlschema` 4.3.2 | wurde bei der Portierung zur XSD-Validierung der SEPA-Ausgabe verwendet; nicht Teil der SPA | MIT |

Es ist **keine** JavaScript-XML-, SEPA- oder IBAN-Bibliothek von Drittanbietern
eingebunden. Die SEPA-XML-Ausgabe wird in `docs/js/sepa.js` ohne XML-Bibliothek
per String-Aufbau erzeugt. Andere geprüfte npm-Pakete (z. B. `sepa-js-xml`,
`sepa-xml`, `sepa.js`) wurden nicht übernommen und nicht kopiert.
