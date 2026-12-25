/*
 * Lädt die statischen Referenzdaten (IBAN-Spezifikationen, BIC-Register,
 * Ländercodes) und baut daraus die IBAN-/BIC-Werkzeuge.
 */

import { createIbanTools } from "./iban.js";
import { t } from "./i18n.js";

async function fetchJson(name) {
    try {
        const url = new URL(`../data/${name}`, import.meta.url);
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        return await response.json();
    } catch (_e) {
        throw new Error(t("data.loadFailedNamed", { name }));
    }
}

export async function loadReferenceData() {
    const [specs, bicMap, countries] = await Promise.all([
        fetchJson("iban-spec.json"),
        fetchJson("bic-map.json"),
        fetchJson("bic-countries.json"),
    ]);
    return {
        specs,
        bicMap,
        tools: createIbanTools(specs, bicMap, countries),
    };
}
