# References of the browser version

The SPA uses only SheetJS, bundled under [`../vendor/`](../vendor/), and the
reference data generated from Python dependencies under [`../data/`](../data/).
Everything else in `docs/js/` is an own JavaScript implementation of this
project (originally ported from the former Flask/Python variant).

| Reference | Use in the SPA | License/note |
| --- | --- | --- |
| SheetJS CE 0.20.3 | Read .xlsx, bundled as `docs/vendor/xlsx.core.min.js` | Apache-2.0, `docs/vendor/LICENSE.sheetjs` |
| `schwifty` 2026.11.4 | IBAN specifications and BIC bank registry as generated JSON data | MIT, `docs/data/LICENSE.schwifty` |
| `pycountry` 26.2.16 | ISO 3166 country codes as a generated JSON list | LGPL-2.1, `docs/data/LICENSE.pycountry` |
| `sepaxml` 2.7.0 | Behavioral/output reference for the own SEPA XML generation in `docs/js/sepa.js` (structure, IDs, timestamps, amount/text handling) | MIT, `LICENSE.sepaxml`; no Python code or XSD schema is shipped |
| `text-unidecode` 1.3 | Reference for transliteration in `docs/js/sepa.js` (only a small manually maintained character table, not the complete table) | Artistic License/GPL, `LICENSE.text-unidecode` |
| `xmlschema` 4.3.2 | Used during the port for XSD validation of the SEPA output; not part of the SPA | MIT |

**No** third-party JavaScript XML, SEPA, or IBAN library is bundled. The SEPA XML
output is built as a string in `docs/js/sepa.js` without an XML library. Other
npm packages evaluated during development (e.g. `sepa-js-xml`, `sepa-xml`,
`sepa.js`) were not adopted or copied.
