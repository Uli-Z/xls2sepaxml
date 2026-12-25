# xls2sepaxml

Web tool for converting Excel (`.xlsx`) and OpenDocument Spreadsheet (`.ods`,
OpenOffice/LibreOffice Calc) files into **SEPA XML bulk transfer files**
(PAIN.001.001.03) for online banking. The application is a purely static browser
SPA hosted on GitHub Pages at **https://uli-z.github.io/xls2sepaxml/**. There is
no server, no file upload, and no database.

## Features

- **Analyze file:** Select a local `.xlsx` or `.ods` file (max. 5 MB, 10,000
  rows, 100 columns, first worksheet). The spreadsheet is read in the browser
  with the locally bundled SheetJS library. OpenDocument Spreadsheet files from
  OpenOffice/LibreOffice Calc are supported in addition to Excel workbooks.
- **Map columns:** Automatically suggested mappings for recipient name, IBAN,
  BIC (optional), amount, and payment reference; enter sender details and the
  execution date.
- **Preview & corrections:** Review valid rows, total amount, and warnings;
  search/filter the table and edit cells by clicking. “Check changes” validates
  edits again in the browser. Invalid rows block the download until they are
  corrected or explicitly skipped. A missing or invalid BIC is only a warning –
  it is derived from the IBAN.
- **Download:** Generate and download `sepa_transfer.xml` in
  `pain.001.001.03` format; the XML structure follows the output of `sepaxml`
  2.7.0.
- **Languages:** English by default. If the browser prefers German
  (`navigator.languages`/`navigator.language`), the UI switches to German
  automatically. A selector in the top-right corner allows manual switching
  between English and German; the manual choice applies to the current page in
  memory only and resets to the browser preference on reload (no storage).
- **No persistence:** Transactions are kept in memory only (no `localStorage`,
  `sessionStorage`, or IndexedDB). Reloading the page discards the current
  transaction and shows an expiry message. Browser back/forward works via hash
  routes and keeps previous snapshots valid until evicted (30 minutes of
  inactivity, max. 32 entries, 32 MiB per entry, 64 MiB total, LRU).
- **Limits and protection:** max. 5 MB file size, 10,000 rows, 100 columns,
  ZIP bomb check via the central ZIP directory (max. 100 MB uncompressed, 10 MB
  per entry).

Accepted amount formats: `1234`, `1234,56`, `1.234,56`, `1,234.56`, `5 €`.
A single dot or comma followed by exactly three digits is treated as a thousands
separator (`1.234` = 1234). Amounts must be positive and may have at most two
decimal places.

## Privacy and security

- **Everything in the browser:** The spreadsheet file is never uploaded and never
  leaves the device. There are no server requests other than loading the static
  files from GitHub Pages.
- **No storage:** Selected file contents are not persisted; the short-lived
  navigation state lives in RAM only.
- **No login:** GitHub Pages is public. Do not put sensitive data in public
  issues or commits; files being processed are never sent to GitHub anyway.
- **CSP via meta tag:** Since GitHub Pages cannot send custom HTTP headers, CSP
  directives are placed in a `<meta>` tag. `frame-ancestors` is not effective
  via a meta tag, so clickjacking protection is unavailable on GitHub Pages.
  Styles and scripts are local, with no inline scripts or inline styles.
- **No XSS via file contents:** Cell, column, and error text is written only via
  `textContent`/DOM properties, never by putting file contents into `innerHTML`.

## SEPA XML and validation

SEPA XML output is generated in `docs/js/sepa.js` by building the XML string
without an XML library. **No third-party XML, SEPA, or IBAN JavaScript library**
is bundled; npm packages evaluated during development (e.g. `sepa-js-xml`,
`sepa-xml`, `sepa.js`) were not used or copied.

- Structure (IDs, timestamps, element order, amount formatting, escaping,
  umlaut/special-character handling) was verified during the port against
  `sepaxml` 2.7.0 and the `pain.001.001.03` XSD.
- Before download, the SPA checks with the built-in `DOMParser` that the XML is
  well-formed and has the expected root element in namespace
  `urn:iso:std:iso:20022:tech:xsd:pain.001.001.03`.
- Full XSD validation is intentionally not built into the browser: it would
  require a WebAssembly engine (e.g. libxml2-wasm/xmllint-wasm, about 0.8–1 MB)
  plus the XSD schema and CSP exceptions for WebAssembly. For the
  deterministically generated, fixed XML structure here, the benefit is not
  proportional to size and attack surface. XSD conformance was checked during
  the port; the JS tests check the exact output structure.
- Names and payment references are transliterated to ASCII (e.g. `ß` → `ss`,
  `€` → `EUR`, plus special Latin characters and basic Greek and Cyrillic
  letters). Other writing systems are not fully covered; such characters are
  removed, and an empty result produces a clear error message.

## References and licenses

- **SheetJS CE 0.20.3** (Apache-2.0): bundled under `docs/vendor/`, license in
  `docs/vendor/LICENSE.sheetjs`.
- **schwifty 2026.11.4** (MIT) and **pycountry 26.2.16** (LGPL-2.1): IBAN, BIC,
  and country data generated from them under `docs/data/`, including license
  files.
- **sepaxml 2.7.0** (MIT): behavioral/output reference for the own SEPA XML
  implementation; no Python code or XSD schema is shipped in the SPA.
- **text-unidecode 1.3** (Artistic License/GPL): reference for transliteration;
  only a small own character table is built in, not the complete library
  database.
- Details and license texts: [`docs/references/README.md`](docs/references/README.md),
  [`docs/data/README.md`](docs/data/README.md),
  [`docs/vendor/README.md`](docs/vendor/README.md).

The former Flask/Docker/Caddy variant has been removed; this repository contains
only the static browser SPA.

## Project structure

```text
docs/                 GitHub Pages site (static, no build step)
  index.html
  app.css
  favicon.svg
  .nojekyll
  js/                 ES modules: main, i18n, core, iban, sepa,
                      spreadsheet-parse, editor, state-store, data
  data/               generated IBAN/BIC reference data + licenses
  vendor/             SheetJS + license
  references/         provenance and licenses of references
tests/js/             Node tests (node --test, no installation step)
```

## Development and tests

There is no build step. Files under `docs/` can be served directly by any static
HTTP server, e.g.:

```bash
npx --yes serve docs
# or
npx --yes http-server docs -p 8000
```

JS unit tests (Node 20+, offline):

```bash
node --test tests/js/*.test.mjs
# If Node is not installed locally:
docker run --rm -v "$PWD":/work -w /work node:20-alpine \
  node --test tests/js/*.test.mjs
```

The language is determined from the browser preferences on load
(`navigator.languages`/`navigator.language`): English is the default, German
is selected when the browser prefers German. A manual selector in the top-right
corner switches languages immediately; the manual choice is not stored and
resets on reload. Change the browser preferences to test the automatic
selection.

## Deployment

GitHub Pages is configured for branch `master`, folder `/docs`
(`https://uli-z.github.io/xls2sepaxml/`). Pushing to `master` publishes changes
automatically. `docs/.nojekyll` disables Jekyll processing; all asset paths are
relative so they work under the `/xls2sepaxml/` subpath. GitHub Pages uses a
CDN cache (`Cache-Control: max-age=600`), so after a deployment a hard reload
or a short wait may be needed before browsers see an update.

## License

MIT
