/*
 * .xlsx einlesen (Browser): Zip-Bomben-Prüfung über das zentrale
 * Verzeichnis und Parsen mit SheetJS. Das Ergebnis entspricht der
 * DataFrame-Struktur der Python-Version: Spaltennamen (inkl. Umbenennung
 * doppelter/leerer Header) und Datenzeilen als Arrays.
 */

import {
    MAX_ENTRY_BYTES,
    MAX_ROWS,
    MAX_COLUMNS,
    MAX_UNCOMPRESSED_BYTES,
} from "./core.js";

const INVALID_ZIP_MESSAGE =
    "Die Datei konnte nicht gelesen werden. Bitte eine gültige .xlsx-Datei hochladen.";
const TOO_LARGE_MESSAGE =
    "Die Datei ist zu groß oder manipuliert (entpackte Daten zu groß).";
const TOO_LARGE_ENTRY_MESSAGE = "Die Datei enthält zu große Einträge.";
const UNREADABLE_XLSX_MESSAGE = "Die Excel-Datei konnte nicht gelesen werden.";

function readU16(view, offset) {
    return view.getUint16(offset, true);
}

function readU32(view, offset) {
    return view.getUint32(offset, true);
}

/**
 * Prüft die entpackten Größen über das ZIP-End-of-Central-Directory.
 * Wirft deutsche Fehler, bevor SheetJS die Datei entpackt.
 */
export function checkZipLimits(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const length = view.byteLength;
    if (length < 22) {
        throw new Error(INVALID_ZIP_MESSAGE);
    }

    // EOCD-Signatur 0x06054b50 rückwärts suchen (max. 64 KiB Kommentar)
    const minEocd = Math.max(0, length - 22 - 0xffff);
    let eocd = -1;
    for (let pos = length - 22; pos >= minEocd; pos--) {
        if (readU32(view, pos) === 0x06054b50) {
            const commentLength = readU16(view, pos + 20);
            if (pos + 22 + commentLength === length) {
                eocd = pos;
                break;
            }
        }
    }
    if (eocd < 0) {
        throw new Error(INVALID_ZIP_MESSAGE);
    }

    const entries = readU16(view, eocd + 10);
    const cdSize = readU32(view, eocd + 12);
    const cdOffset = readU32(view, eocd + 16);

    // ZIP64 wird für realistisch kleine Uploads nicht benötigt; ablehnen ist
    // sicherer als eine ungeprüfte Entpackung.
    if (
        entries === 0xffff ||
        cdOffset === 0xffffffff ||
        cdSize === 0xffffffff
    ) {
        throw new Error(TOO_LARGE_MESSAGE);
    }
    if (cdOffset + cdSize > length) {
        throw new Error(INVALID_ZIP_MESSAGE);
    }

    let totalUncompressed = 0;
    let maxEntry = 0;
    let pos = cdOffset;
    for (let i = 0; i < entries; i++) {
        if (pos + 46 > length || readU32(view, pos) !== 0x02014b50) {
            throw new Error(INVALID_ZIP_MESSAGE);
        }
        const uncompressed = readU32(view, pos + 24);
        if (uncompressed === 0xffffffff) {
            throw new Error(TOO_LARGE_MESSAGE);
        }
        totalUncompressed += uncompressed;
        if (uncompressed > maxEntry) {
            maxEntry = uncompressed;
        }
        const nameLength = readU16(view, pos + 28);
        const extraLength = readU16(view, pos + 30);
        const commentLength = readU16(view, pos + 32);
        pos += 46 + nameLength + extraLength + commentLength;
        if (pos > length) {
            throw new Error(INVALID_ZIP_MESSAGE);
        }
    }

    // Das zentrale Verzeichnis muss vollständig aus den angekündigten
    // Einträgen bestehen (verhindert Zusatzeinträge an der Prüfung vorbei).
    if (pos !== cdOffset + cdSize) {
        throw new Error(INVALID_ZIP_MESSAGE);
    }

    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
        throw new Error(TOO_LARGE_MESSAGE);
    }
    if (maxEntry > MAX_ENTRY_BYTES) {
        throw new Error(TOO_LARGE_ENTRY_MESSAGE);
    }
}

function formatLocalDateTime(date) {
    const pad = (n) => String(n).padStart(2, "0");
    return (
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
        `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
        `.${String(date.getMilliseconds()).padStart(3, "0")}`
    );
}

function normalizeCell(value) {
    if (value === undefined || value === "") {
        return null;
    }
    if (value instanceof Date) {
        return formatLocalDateTime(value);
    }
    if (typeof value === "number" && Number.isNaN(value)) {
        return null;
    }
    return value;
}

function isBlank(value) {
    return value === null || value === undefined;
}

function displayHeader(value) {
    if (typeof value === "boolean") {
        return value ? "True" : "False";
    }
    if (typeof value === "number") {
        return String(value);
    }
    return String(value);
}

function uniqueHeaders(rawHeaders) {
    const seen = new Map();
    const taken = new Set(rawHeaders);
    const result = [];
    for (const raw of rawHeaders) {
        if (!seen.has(raw)) {
            seen.set(raw, 0);
            result.push(raw);
            continue;
        }
        let n = seen.get(raw);
        let candidate;
        do {
            n += 1;
            candidate = `${raw}.${n}`;
        } while (taken.has(candidate));
        seen.set(raw, n);
        taken.add(candidate);
        result.push(candidate);
    }
    return result;
}

/**
 * Parst die erste Tabelle einer .xlsx-Datei.
 *
 * @param {ArrayBuffer} arrayBuffer
 * @param {object} XLSX SheetJS-Objekt
 * @returns {{columns: string[], data: Array<Array<*>>}}
 */
export function parseXlsx(arrayBuffer, XLSX) {
    if (!XLSX) {
        throw new Error(UNREADABLE_XLSX_MESSAGE);
    }
    checkZipLimits(arrayBuffer);

    let workbook;
    try {
        workbook = XLSX.read(new Uint8Array(arrayBuffer), {
            type: "array",
            cellDates: true,
            sheetRows: MAX_ROWS + 2,
        });
    } catch (_e) {
        throw new Error(UNREADABLE_XLSX_MESSAGE);
    }

    if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) {
        throw new Error(UNREADABLE_XLSX_MESSAGE);
    }
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    let matrix;
    try {
        matrix = XLSX.utils.sheet_to_json(sheet, {
            header: 1,
            raw: true,
            defval: null,
            blankrows: true,
        });
    } catch (_e) {
        throw new Error(UNREADABLE_XLSX_MESSAGE);
    }

    // Zeilen normalisieren und leere Zeilen am Ende entfernen (wie pandas)
    const rows = matrix.map((row) => Array.from(row, normalizeCell));
    while (rows.length > 0) {
        const last = rows[rows.length - 1];
        if (last.every(isBlank)) {
            rows.pop();
        } else {
            break;
        }
    }

    let maxCols = 0;
    for (const row of rows) {
        for (let i = row.length - 1; i >= 0; i--) {
            if (!isBlank(row[i])) {
                if (i + 1 > maxCols) {
                    maxCols = i + 1;
                }
                break;
            }
        }
    }

    if (rows.length === 0 || maxCols === 0) {
        return { columns: [], data: [] };
    }

    const headerRow = rows[0];
    const rawHeaders = [];
    for (let i = 0; i < maxCols; i++) {
        const value = i < headerRow.length ? headerRow[i] : null;
        let name;
        if (isBlank(value) || value === "") {
            name = `Unnamed: ${i}`;
        } else if (value instanceof Date) {
            name = formatLocalDateTime(value);
        } else {
            name = displayHeader(value);
        }
        rawHeaders.push(name);
    }
    const columns = uniqueHeaders(rawHeaders);

    const data = [];
    for (let r = 1; r < rows.length; r++) {
        const row = [];
        for (let c = 0; c < maxCols; c++) {
            const value = c < rows[r].length ? rows[r][c] : null;
            row.push(value === undefined ? null : value);
        }
        data.push(row);
    }

    if (data.length > MAX_ROWS) {
        throw new Error(`Maximal ${MAX_ROWS} Zeilen werden unterstützt.`);
    }
    if (columns.length > MAX_COLUMNS) {
        throw new Error(`Maximal ${MAX_COLUMNS} Spalten werden unterstützt.`);
    }

    return { columns, data };
}

export const xlsxErrorMessages = {
    INVALID_ZIP_MESSAGE,
    TOO_LARGE_MESSAGE,
    TOO_LARGE_ENTRY_MESSAGE,
    UNREADABLE_XLSX_MESSAGE,
};
