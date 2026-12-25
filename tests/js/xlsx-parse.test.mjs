import test from "node:test";
import assert from "node:assert/strict";

import {
    checkZipLimits,
    parseXlsx,
    xlsxErrorMessages,
} from "../../docs/js/xlsx-parse.js";
import {
    XLSX,
    craftCentralDirectoryZip,
    workbookToArrayBuffer,
} from "./helpers.mjs";

function workbookFromRows(rows, options = {}) {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows, options);
    XLSX.utils.book_append_sheet(wb, ws, "Tabelle1");
    return wb;
}

function pad(n) {
    return String(n).padStart(2, "0");
}

function localDateTime(date) {
    return (
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
        `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
        `.${String(date.getMilliseconds()).padStart(3, "0")}`
    );
}

test("parseXlsx liest Spalten und Daten wie pandas", () => {
    const wb = workbookFromRows([
        ["Empfänger", "IBAN", "BIC", "Betrag", "Verwendungszweck"],
        ["Max Mustermann", "DE14621656389698315367", "PBNKDEFF", "10,00", "Miete Dezember"],
        ["Eva Beispiel", "NL46HWQO9773240303", null, "20,00", null],
    ]);
    const parsed = parseXlsx(workbookToArrayBuffer(wb), XLSX);
    assert.deepEqual(parsed.columns, [
        "Empfänger", "IBAN", "BIC", "Betrag", "Verwendungszweck",
    ]);
    assert.deepEqual(parsed.data, [
        ["Max Mustermann", "DE14621656389698315367", "PBNKDEFF", "10,00", "Miete Dezember"],
        ["Eva Beispiel", "NL46HWQO9773240303", null, "20,00", null],
    ]);
});

test("parseXlsx erzeugt Unnamed-Spalten und benennt Duplikate um", () => {
    const wb = workbookFromRows([
        ["A", "A", "", "A.1"],
        [1, 2, "x", 4],
    ]);
    const parsed = parseXlsx(workbookToArrayBuffer(wb), XLSX);
    assert.deepEqual(parsed.columns, ["A", "A.2", "Unnamed: 2", "A.1"]);
    assert.deepEqual(parsed.data, [[1, 2, "x", 4]]);
});

test("parseXlsx erhält leere Innenzeilen und entfernt leere Endzeilen", () => {
    const ws = {};
    ws.A1 = { t: "s", v: "Name" };
    ws.B1 = { t: "s", v: "Betrag" };
    ws.A2 = { t: "s", v: "Eins" };
    ws.B2 = { t: "n", v: 10 };
    ws.A4 = { t: "s", v: "Zwei" };
    ws.B4 = { t: "n", v: 20 };
    ws["!ref"] = "A1:B6";
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Tabelle1");
    const parsed = parseXlsx(workbookToArrayBuffer(wb), XLSX);
    assert.deepEqual(parsed.columns, ["Name", "Betrag"]);
    assert.deepEqual(parsed.data, [
        ["Eins", 10],
        [null, null],
        ["Zwei", 20],
    ]);
});

test("parseXlsx wandelt Datumszellen in lokale ISO-Zeitstempel", () => {
    const date = new Date(2026, 0, 2, 3, 4, 5);
    const wb = workbookFromRows([["Datum"], [date]], { cellDates: true });
    const buffer = workbookToArrayBuffer(wb);
    const parsed = parseXlsx(buffer, XLSX);
    assert.deepEqual(parsed.columns, ["Datum"]);
    assert.equal(parsed.data[0][0], localDateTime(date));
});

test("parseXlsx weist zu viele Zeilen und Spalten ab", () => {
    const manyRows = [["A"]];
    for (let i = 0; i < 10001; i++) {
        manyRows.push([i]);
    }
    const wbRows = workbookFromRows(manyRows);
    assert.throws(
        () => parseXlsx(workbookToArrayBuffer(wbRows), XLSX),
        /Maximal 10000 Zeilen/
    );

    const header = Array.from({ length: 101 }, (_, i) => `C${i}`);
    const wbCols = workbookFromRows([header, header.map(() => 1)]);
    assert.throws(
        () => parseXlsx(workbookToArrayBuffer(wbCols), XLSX),
        /Maximal 100 Spalten/
    );
});

test("parseXlsx weist ungültige ZIP-Dateien ab", () => {
    assert.throws(
        () => parseXlsx(new ArrayBuffer(10), XLSX),
        new RegExp(xlsxErrorMessages.INVALID_ZIP_MESSAGE)
    );
    const wb = workbookFromRows([["A"], [1]]);
    const buffer = workbookToArrayBuffer(wb);
    const broken = buffer.slice(0, buffer.byteLength - 30);
    assert.throws(
        () => parseXlsx(broken, XLSX),
        new RegExp(xlsxErrorMessages.INVALID_ZIP_MESSAGE)
    );
});

test("checkZipLimits prüft entpackte Gesamt- und Einzelgrößen", () => {
    const empty = craftCentralDirectoryZip([]);
    assert.doesNotThrow(() => checkZipLimits(empty));

    const entryTooBig = craftCentralDirectoryZip([11 * 1024 * 1024]);
    assert.throws(
        () => checkZipLimits(entryTooBig),
        new RegExp(xlsxErrorMessages.TOO_LARGE_ENTRY_MESSAGE)
    );

    const totalTooBig = craftCentralDirectoryZip(
        Array.from({ length: 11 }, () => 10 * 1024 * 1024)
    );
    assert.throws(
        () => checkZipLimits(totalTooBig),
        /zu groß oder manipuliert/
    );

    // ZIP64-Marker werden abgelehnt
    const zip64 = craftCentralDirectoryZip([], {
        entriesCount: 0xffff,
        cdSize: 0,
    });
    assert.throws(
        () => checkZipLimits(zip64),
        /zu groß oder manipuliert/
    );
});

test("checkZipLimits weist unvollständige zentrale Verzeichnisse ab", () => {
    const data = craftCentralDirectoryZip([10], { entriesCount: 0 });
    assert.throws(
        () => checkZipLimits(data),
        new RegExp(xlsxErrorMessages.INVALID_ZIP_MESSAGE)
    );
});
