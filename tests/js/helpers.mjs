import fs from "node:fs";
import { createRequire } from "node:module";

import { createIbanTools } from "../../docs/js/iban.js";

const require = createRequire(import.meta.url);
export const XLSX = require("../../docs/vendor/xlsx.core.min.js");

function readJson(name) {
    return JSON.parse(
        fs.readFileSync(new URL(`../../docs/data/${name}`, import.meta.url), "utf8")
    );
}

export function loadTools() {
    const specs = readJson("iban-spec.json");
    const bicMap = readJson("bic-map.json");
    const countries = readJson("bic-countries.json");
    return createIbanTools(specs, bicMap, countries);
}

export function workbookToArrayBuffer(wb, bookType = "xlsx") {
    const data = XLSX.write(wb, { type: "array", bookType });
    return data instanceof ArrayBuffer
        ? data
        : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}

/**
 * Baut eine minimale ZIP-Struktur nur mit Central Directory und EOCD.
 * Reicht für checkZipLimits()-Tests, ohne echte lokale Einträge.
 */
export function craftCentralDirectoryZip(entries, options = {}) {
    const parts = [];
    const nameBytes = new TextEncoder().encode("entry");
    for (const size of entries) {
        const entry = new Uint8Array(46 + nameBytes.length);
        const view = new DataView(entry.buffer);
        view.setUint32(0, 0x02014b50, true); // zentrale Verzeichnis-Signatur
        view.setUint16(28, nameBytes.length, true);
        view.setUint32(24, size >>> 0, true); // uncompressed size
        entry.set(nameBytes, 46);
        parts.push(entry);
    }
    const cd = concatBytes(parts);
    const eocd = new Uint8Array(22);
    const eocdView = new DataView(eocd.buffer);
    eocdView.setUint32(0, 0x06054b50, true);
    eocdView.setUint16(8, options.entriesCount ?? entries.length, true);
    eocdView.setUint16(10, options.entriesCount ?? entries.length, true);
    eocdView.setUint32(12, options.cdSize ?? cd.byteLength, true);
    eocdView.setUint32(16, options.cdOffset ?? 0, true);
    return concatBytes([cd, eocd]).buffer;
}

function concatBytes(parts) {
    const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.byteLength;
    }
    return out;
}
