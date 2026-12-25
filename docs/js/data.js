/*
 * Lädt die statischen Referenzdaten (IBAN-Spezifikationen, BIC-Register,
 * Ländercodes) und baut daraus die IBAN-/BIC-Werkzeuge.
 */

import { createIbanTools } from "./iban.js";

async function fetchJson(name) {
    const url = new URL(`../data/${name}`, import.meta.url);
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Referenzdaten konnten nicht geladen werden (${name}).`);
    }
    return response.json();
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
