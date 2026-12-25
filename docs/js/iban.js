/*
 * IBAN-/BIC-Prüfung und BIC-Ableitung für die Browser-Version.
 *
 * Die Referenzdaten (docs/data/*.json) werden aus schwifty erzeugt, damit
 * dieselben Regeln wie in der früheren Python-Version galten (ohne nationale
 * BBAN-Prüfsummen, wie bei schwifty mit validate_bban=False).
 */

import { t } from "./i18n.js";

export class IbanError extends Error {}

const IBAN_STRUCTURE_RE = /^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/;
// Entspricht dem BIC-Muster der SEPA-XSD (pain.001.001.03).
const BIC_RE = /^[A-Z]{6}[A-Z2-9][A-NP-Z0-9](?:[A-Z0-9]{3})?$/;

function numerify(value) {
    let out = "";
    for (const ch of value) {
        if (ch >= "A" && ch <= "Z") {
            out += String(ch.charCodeAt(0) - 55);
        } else {
            out += ch;
        }
    }
    return out;
}

function computeCheckDigits(bban, country) {
    const numeric = numerify(bban + country);
    const remainder = Number((BigInt(numeric) * 100n) % 97n);
    return String(98 - remainder).padStart(2, "0");
}

export function createIbanTools(specs, bicMap, bicCountriesString) {
    const compiled = new Map();
    const bicCountries = new Set();
    for (let i = 0; i + 1 < bicCountriesString.length; i += 2) {
        bicCountries.add(bicCountriesString.slice(i, i + 2));
    }

    function specFor(country) {
        if (!Object.prototype.hasOwnProperty.call(specs, country)) {
            throw new IbanError(t("iban.unknownCountry", { country }));
        }
        let entry = compiled.get(country);
        if (!entry) {
            const raw = specs[country];
            entry = {
                length: raw.length,
                regex: new RegExp(raw.bban),
                lookup: raw.lookup,
            };
            compiled.set(country, entry);
        }
        return entry;
    }

    function validateIban(raw) {
        const compact = String(raw === null || raw === undefined ? "" : raw)
            .replace(/\s+/g, "")
            .toUpperCase();
        if (!IBAN_STRUCTURE_RE.test(compact)) {
            throw new IbanError(t("iban.invalid"));
        }
        const country = compact.slice(0, 2);
        const spec = specFor(country);
        if (compact.length !== spec.length) {
            throw new IbanError(t("iban.length"));
        }
        const bban = compact.slice(4);
        if (!spec.regex.test(bban)) {
            throw new IbanError(t("iban.format"));
        }
        if (computeCheckDigits(bban, country) !== compact.slice(2, 4)) {
            throw new IbanError(t("iban.checksum"));
        }
        const bankKey = spec.lookup
            .map(([start, end]) => bban.slice(start, end))
            .join("");
        return { compact, country, bban, bankKey };
    }

    function validateBic(raw) {
        // Wie schwifty: Leerzeichen entfernen und Großschreibung normalisieren.
        const value = String(raw === null || raw === undefined ? "" : raw)
            .replace(/\s+/g, "")
            .toUpperCase();
        if (!BIC_RE.test(value)) {
            throw new IbanError(t("bic.invalid"));
        }
        const country = value.slice(4, 6);
        if (!bicCountries.has(country)) {
            throw new IbanError(t("bic.unknownCountry"));
        }
        return value;
    }

    function deriveBic(ibanCompact, providedBic) {
        if (providedBic !== undefined && providedBic !== null && String(providedBic).trim()) {
            return validateBic(String(providedBic).trim());
        }
        const parsed = validateIban(ibanCompact);
        const countryMap = bicMap[parsed.country];
        if (!countryMap) {
            return "";
        }
        const bic = countryMap[parsed.bankKey];
        return bic || "";
    }

    return { validateIban, validateBic, deriveBic };
}
