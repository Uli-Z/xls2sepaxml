import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
    MAX_FUTURE_DAYS,
    autoDetectColumns,
    buildPayments,
    buildRowIssues,
    cleanAmount,
    cloneData,
    codePointLength,
    formatCents,
    localDateIso,
    parseExecutionDate,
    truncateCodePoints,
    xmlSafe,
} from "../../docs/js/core.js";
import { loadTools } from "./helpers.mjs";
import { setLocale, t } from "../../docs/js/i18n.js";

beforeEach(() => setLocale("en"));

const tools = loadTools();

test("cleanAmount akzeptiert gültige Formate", () => {
    assert.equal(cleanAmount("123,45"), 12345);
    assert.equal(cleanAmount("1.234,56"), 123456);
    assert.equal(cleanAmount("1,234.56"), 123456);
    assert.equal(cleanAmount("12.34"), 1234);
    assert.equal(cleanAmount(" 5 € "), 500);
    assert.equal(cleanAmount("100"), 10000);
    assert.equal(cleanAmount(1234.56), 123456);
    assert.equal(cleanAmount(100), 10000);
    assert.equal(cleanAmount("1.234"), 123400);
    assert.equal(cleanAmount("1.234.567,89"), 123456789);
    assert.equal(cleanAmount("1,000"), 100000);
    assert.equal(cleanAmount(".5"), 50);
    assert.equal(cleanAmount(",5"), 50);
    assert.equal(cleanAmount(0.1), 10);
    assert.equal(cleanAmount("999999999.99"), 99999999999);
    assert.equal(cleanAmount(1.23), 123);
    assert.equal(cleanAmount(0.01), 1);
});

test("cleanAmount lehnt ungültige Werte ab", () => {
    const invalid = [
        "", "abc", "0", "0,00", "1.2345", "12,3456", "1,23,45", null, undefined, true,
        Number.NaN, "1234,567", "1234.567", "12345,678", Infinity, "9".repeat(40),
    ];
    for (const value of invalid) {
        assert.throws(() => cleanAmount(value), /amount/i, `Wert: ${String(value)}`);
    }
    assert.throws(() => cleanAmount("5."), { message: t("core.invalidAmount") });
    assert.throws(() => cleanAmount("5,"), { message: t("core.invalidAmount") });
    assert.throws(() => cleanAmount("1.2300"), { message: t("core.invalidAmount") });
});

test("cleanAmount liefert englische Standardmeldungen", () => {
    assert.throws(() => cleanAmount(1.234), { message: t("core.amountTooManyDecimals") });
    assert.throws(() => cleanAmount(0.1 + 0.2), { message: t("core.amountTooManyDecimals") });
    assert.throws(() => cleanAmount("0"), { message: t("core.amountMustBePositive") });
    assert.throws(() => cleanAmount(-5), { message: t("core.amountMustBePositive") });
    assert.throws(() => cleanAmount("-5,00"), { message: t("core.amountNegative") });
    assert.throws(() => cleanAmount("1000000000"), { message: t("core.amountTooLarge") });
    assert.throws(() => cleanAmount(-0.01), { message: t("core.amountMustBePositive") });
    assert.throws(() => cleanAmount(1e21), { message: t("core.amountTooLarge") });
    assert.match(t("core.amountTooManyDecimals"), /at most 2 decimal places/);
    assert.match(t("core.amountMustBePositive"), /greater than 0/);
    assert.match(t("core.amountTooLarge"), /too large/);
    assert.match(t("core.amountNegative"), /must not be negative/);
});

test("cleanAmount liefert deutsche Meldungen bei locale de", () => {
    setLocale("de");
    assert.throws(() => cleanAmount(1.234), /höchstens 2 Nachkommastellen/);
    assert.throws(() => cleanAmount("0"), /muss größer als 0 sein/);
    assert.throws(() => cleanAmount("-5,00"), /darf nicht negativ sein/);
    assert.throws(() => cleanAmount("1000000000"), /zu groß/);
    setLocale("en");
});

test("IBAN-Validierung normalisiert und prüft", () => {
    const de = tools.validateIban(" de14 6216 5638 9698 3153 67 ");
    assert.equal(de.compact, "DE14621656389698315367");
    assert.equal(de.country, "DE");
    assert.equal(de.bankKey, "62165638");
    assert.equal(tools.validateIban("NL46HWQO9773240303").country, "NL");
    assert.equal(tools.validateIban("GB33BUKB20201555555555").country, "GB");
    assert.equal(tools.validateIban("AT611904300234573201").country, "AT");

    for (const bad of [
        "", "DE00", "DE00123456789012345678", "XX00123456789012345678",
        "DE1462165638969831536", "DE14621656389698315367X", "1212345678901234",
    ]) {
        assert.throws(() => tools.validateIban(bad), `IBAN: ${bad}`);
    }
});

test("BIC-Validierung und Ableitung", () => {
    assert.equal(tools.validateBic("PBNKDEFF"), "PBNKDEFF");
    assert.equal(tools.validateBic("PBNKDEFFXXX"), "PBNKDEFFXXX");
    assert.equal(tools.validateBic("BARCGB22"), "BARCGB22");
    assert.equal(tools.validateBic(" pb nk de ff "), "PBNKDEFF");
    assert.equal(tools.validateBic("barcgb22xxx"), "BARCGB22XXX");
    for (const bad of ["FALSCH", "FALSCHBIC1", "PBNKDEFFXX", "12345678", "PBNKZZFF"]) {
        assert.throws(() => tools.validateBic(bad), `BIC: ${bad}`);
    }

    assert.equal(tools.deriveBic("GB33BUKB20201555555555"), "BUKBGB22");
    assert.equal(tools.deriveBic("DE14621656389698315367"), "");
    assert.equal(tools.deriveBic("NL46HWQO9773240303"), "");
    assert.equal(
        tools.deriveBic("DE14621656389698315367", "PBNKDEFF"),
        "PBNKDEFF"
    );
    assert.equal(
        tools.deriveBic("DE14621656389698315367", " pbnkdeff "),
        "PBNKDEFF"
    );
    assert.throws(() => tools.deriveBic("DE14621656389698315367", "NICHT-EINE-BIC"));
});

test("autoDetectColumns erkennt das Standardschema", () => {
    const columns = ["Empfänger", "IBAN", "BIC", "Betrag", "Verwendungszweck"];
    const data = [
        ["Max Mustermann", "DE14621656389698315367", "PBNKDEFF", "10,00", "Miete Dezember"],
        ["Eva Beispiel", "NL46HWQO9773240303", null, "20,00", null],
        ["Falsche IBAN", "DE00", null, "5,00", "Test"],
    ];
    assert.deepEqual(autoDetectColumns(columns, data), {
        iban: "IBAN",
        bic: "BIC",
        amount: "Betrag",
        name: "Empfänger",
        description: "Verwendungszweck",
    });
});

test("autoDetectColumns ordnet IBAN anhand des Titels auch bei ungültigen Werten zu", () => {
    const columns = ["Empfänger", "IBAN", "BIC", "Betrag", "Verwendungszweck"];
    const data = [
        ["Max Mustermann", "DE00", "", "10,00", "Miete"],
        ["Eva Beispiel", "NL00", "", "20,00", "Essen"],
        ["Test Person", "nicht-gueltig", "", "5,00", "Test"],
    ];
    assert.deepEqual(autoDetectColumns(columns, data), {
        iban: "IBAN",
        bic: "BIC",
        amount: "Betrag",
        name: "Empfänger",
        description: "Verwendungszweck",
    });
});

test("autoDetectColumns erkennt englische Header und zusammengesetzte Titel", () => {
    const columns = ["Recipient Name", "IBAN", "BIC/SWIFT", "Amount (EUR)", "Payment reference"];
    const data = [
        ["Max Mustermann", "DE14621656389698315367", "PBNKDEFF", "10,00", "Rent"],
        ["Eva Beispiel", "NL46HWQO9773240303", null, "20,00", "Food"],
    ];
    assert.deepEqual(autoDetectColumns(columns, data), {
        name: "Recipient Name",
        iban: "IBAN",
        bic: "BIC/SWIFT",
        amount: "Amount (EUR)",
        description: "Payment reference",
    });

    const composite = ["Empfängername", "Empfänger-IBAN", "SWIFT-BIC", "Überweisungsbetrag", "Verwendungszweck"];
    assert.deepEqual(autoDetectColumns(composite, [
        ["Max Mustermann", "DE14621656389698315367", "PBNKDEFF", "10,00", "Miete"],
    ]), {
        name: "Empfängername",
        iban: "Empfänger-IBAN",
        bic: "SWIFT-BIC",
        amount: "Überweisungsbetrag",
        description: "Verwendungszweck",
    });
});

test("autoDetectColumns verwechselt Wertstellung nicht mit dem Betrag", () => {
    const columns = ["Name", "Wertstellung", "Betrag", "Zweck"];
    const data = [
        ["Max Mustermann", "2026-12-25", "10,00", "Miete"],
        ["Eva Beispiel", "2026-12-26", "20,00", "Essen"],
    ];
    assert.deepEqual(autoDetectColumns(columns, data), {
        name: "Name",
        amount: "Betrag",
        description: "Zweck",
    });
});

test("autoDetectColumns erkennt Inhalt zuerst vor Header", () => {
    const columns = ["Name", "Konto", "Swift", "Wert", "Zweck"];
    const data = [
        ["A", "DE14621656389698315367", "PBNKDEFF", "1,00", "Miete"],
        ["B", "NL46HWQO9773240303", null, "2,00", "Essen"],
    ];
    assert.deepEqual(autoDetectColumns(columns, data), {
        iban: "Konto",
        bic: "Swift",
        amount: "Wert",
        name: "Name",
        description: "Zweck",
    });
});

test("autoDetectColumns Fallback nach mittlerer Länge", () => {
    const columns = ["A", "LongValues"];
    const data = [
        ["Kurz", "Langer Verwendungszweck"],
        ["Auch kurz", "Zweiter langer Text"],
    ];
    assert.deepEqual(autoDetectColumns(columns, data), {
        name: "A",
        description: "LongValues",
    });
});

function depsFor(columns) {
    return {
        ...tools,
        columnIndex: new Map(columns.map((col, idx) => [col, idx])),
    };
}

test("buildPayments validiert, kürzt und warnt", () => {
    const columns = ["Recipient", "IBAN", "BIC", "Amount", "Purpose"];
    const mapping = {
        name: "Recipient", iban: "IBAN", bic: "BIC",
        amount: "Amount", description: "Purpose",
    };
    const data = [
        ["Max Mustermann", "DE14621656389698315367", "PBNKDEFF", "1.234,56", "Miete Dezember"],
        ["Sanne de Vries", "NL46HWQO9773240303", "", "20,00", ""],
        ["John Smith", "GB33BUKB20201555555555", "FALSCHBIC1", "1.000", "Rechnung 2026-01"],
        ["", "DE00", "", "-5", "x"],
    ];
    const result = buildPayments(data, mapping, "2026-12-25", depsFor(columns));
    assert.equal(result.errors.length, 3);
    assert.deepEqual(result.errors.map((e) => e.row), [5, 5, 5]);
    assert.equal(result.payments.length, 3);
    assert.equal(result.totalCents, 123456 + 2000 + 100000);
    assert.equal(result.payments[0].BIC, "PBNKDEFF");
    assert.equal(result.payments[1].description, "Payment");
    assert.equal(result.payments[1].BIC, undefined);
    assert.equal(result.payments[2].BIC, "BUKBGB22");
    assert.equal(result.warnings.length, 2);
    assert.ok(result.warnings.some((w) => w.row === 4 && w.message.includes("BIC")));
    assert.ok(result.warnings.some((w) => w.row === 3 && w.message.includes("Payment")));
    for (const p of result.payments) {
        assert.equal(p.execution_date, "2026-12-25");
    }
});

test("buildPayments kürzt auf 70/140 Zeichen und entfernt Steuerzeichen", () => {
    const columns = ["Recipient", "IBAN", "Amount", "Purpose"];
    const mapping = { name: "Recipient", iban: "IBAN", amount: "Amount", description: "Purpose" };
    const result = buildPayments(
        [
            ["\u0007Eva Beispiel", "DE14621656389698315367", "10", "Zeile1\u000bZeile2"],
            ["R".repeat(80), "DE14621656389698315367", "10", "Z".repeat(200)],
        ],
        mapping,
        "2026-12-25",
        depsFor(columns)
    );
    assert.equal(result.errors.length, 0);
    assert.equal(result.payments[0].name, "Eva Beispiel");
    assert.equal(result.payments[0].description, "Zeile1Zeile2");
    assert.equal(result.payments[1].name.length, 70);
    assert.equal(result.payments[1].description.length, 140);
    assert.equal(result.warnings.length, 2);
});

test("buildRowIssues gruppiert nach Excel-Zeile", () => {
    const issues = buildRowIssues(
        [{ row: 2, message: "a" }],
        [{ row: 2, message: "b" }, { row: 3, message: "c" }]
    );
    assert.deepEqual(issues, {
        "2": { errors: ["a"], warnings: ["b"] },
        "3": { errors: [], warnings: ["c"] },
    });
});

test("xmlSafe entfernt Steuerzeichen, aber keine gültigen Emoji-Paare", () => {
    assert.equal(xmlSafe("Eva\u0007 Beispiel"), "Eva Beispiel");
    assert.equal(xmlSafe("a\u000bb"), "ab");
    assert.equal(xmlSafe("a\tb\nc"), "a\tb\nc");
    assert.equal(xmlSafe("A😀B"), "A😀B");
    assert.equal(xmlSafe("lone\uD800surrogate"), "lonesurrogate");
});

test("Code-Point-Länge und Kürzung", () => {
    assert.equal(codePointLength("A😀B"), 3);
    assert.equal(truncateCodePoints("A😀B", 2), "A😀");
    assert.equal(codePointLength("ÄÖÜ"), 3);
});

test("formatCents rechnet mit ganzen Cent", () => {
    assert.equal(formatCents(0), "0.00");
    assert.equal(formatCents(5), "0.05");
    assert.equal(formatCents(100), "1.00");
    assert.equal(formatCents(125456), "1254.56");
    assert.equal(formatCents(99999999999), "999999999.99");
});

test("parseExecutionDate prüft Grenzen und normalisiert", () => {
    const today = new Date(2026, 11, 25, 12, 0, 0);
    assert.equal(parseExecutionDate("", today), "2026-12-25");
    assert.equal(parseExecutionDate("2026-12-25", today), "2026-12-25");
    assert.equal(parseExecutionDate("2026-1-2", new Date(2026, 0, 1)), "2026-01-02");
    assert.equal(parseExecutionDate("2027-12-26", today).slice(0, 4), "2027");

    assert.throws(() => parseExecutionDate("2026-12-24", today), { message: t("core.datePast") });
    assert.throws(() => parseExecutionDate("2027-12-27", today), { message: t("core.dateFuture", { days: MAX_FUTURE_DAYS }) });
    assert.throws(() => parseExecutionDate("2026-02-30", today), { message: t("core.dateInvalid") });
    assert.throws(() => parseExecutionDate("2026/12/25", today), { message: t("core.dateInvalid") });
    assert.match(t("core.datePast"), /past/);
    assert.match(t("core.dateFuture", { days: 366 }), /366 days/);
    assert.match(t("core.dateInvalid"), /Invalid execution date/);
    assert.equal(MAX_FUTURE_DAYS, 366);
});

test("Validierungsmeldungen und Fallback-Zweck folgen der Sprache", () => {
    const columns = ["Recipient", "IBAN", "BIC", "Amount", "Purpose"];
    const mapping = { name: "Recipient", iban: "IBAN", bic: "BIC", amount: "Amount", description: "Purpose" };
    const data = [["Eva", "DE14621656389698315367", "", "10", ""]];

    const en = buildPayments(data, mapping, "2026-12-25", depsFor(columns));
    assert.equal(en.payments[0].description, "Payment");
    assert.match(en.warnings[0].message, /Payment reference was empty/);

    setLocale("de");
    const de = buildPayments(data, mapping, "2026-12-25", depsFor(columns));
    assert.equal(de.payments[0].description, "Zahlung");
    assert.match(de.warnings[0].message, /Verwendungszweck war leer/);
    assert.throws(() => cleanAmount("0"), /muss größer als 0 sein/);
    assert.throws(() => parseExecutionDate("2026-12-24", new Date(2026, 11, 25)), /Vergangenheit/);
    setLocale("en");
});

test("localDateIso liefert lokales Datum", () => {
    assert.equal(localDateIso(new Date(2026, 0, 2, 23, 59)), "2026-01-02");
});

test("cloneData kopiert tief", () => {
    const original = [{ a: 1, nested: [1, "x"] }];
    const copy = cloneData(original);
    assert.deepEqual(copy, original);
    assert.notEqual(copy, original);
    copy[0].nested.push(2);
    assert.equal(original[0].nested.length, 2);
});
