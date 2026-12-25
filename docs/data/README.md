# Reference data for the browser version

These JSON files are static reference data for the SPA (`docs/js/`) and were
generated from the Python packages `schwifty` and `pycountry`:

| File | Content | Source |
| --- | --- | --- |
| `iban-spec.json` | IBAN length, BBAN pattern, and bank-code positions per country | `schwifty` 2026.11.4 (MIT) |
| `bic-map.json` | Bank code → BIC per country | Bank registry of `schwifty` 2026.11.4 (MIT) |
| `bic-countries.json` | Valid ISO 3166-1 alpha-2 country codes (incl. `XK`) | `pycountry` 26.2.16 (LGPL-2.1) / ISO 3166 |

The licenses of `schwifty` and `pycountry` are in `LICENSE.schwifty` and
`LICENSE.pycountry` (only the factual country codes are used from `pycountry`).
The data is passed on unchanged or as a compact lookup table. The generator
script is no longer part of this repository; if the reference data needs to be
updated, the JSON files would have to be regenerated.
