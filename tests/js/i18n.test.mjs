import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
    DEFAULT_LOCALE,
    MESSAGES,
    SUPPORTED_LOCALES,
    createTranslator,
    detectLocale,
    getLocale,
    setLocale,
    t,
} from "../../docs/js/i18n.js";

beforeEach(() => setLocale("en"));

test("Standardsprache ist Englisch, unterstützt werden Englisch und Deutsch", () => {
    assert.equal(DEFAULT_LOCALE, "en");
    assert.deepEqual(SUPPORTED_LOCALES, ["en", "de"]);
    assert.equal(getLocale(), "en");
    assert.equal(t("core.nameMissing"), "Recipient name is missing");
});

test("detectLocale folgt der Browsersprache", () => {
    assert.equal(detectLocale(null), "en");
    assert.equal(detectLocale({ languages: ["de-DE", "en-US"], language: "de-DE" }), "de");
    assert.equal(detectLocale({ languages: ["de-AT"], language: "de-AT" }), "de");
    assert.equal(detectLocale({ languages: ["en-US"], language: "en-US" }), "en");
    assert.equal(detectLocale({ languages: ["fr-FR", "de-DE"], language: "fr-FR" }), "de");
    assert.equal(detectLocale({ languages: ["fr-FR", "es-ES"], language: "fr-FR" }), "en");
    assert.equal(detectLocale({ language: "de-CH" }), "de");
    assert.equal(detectLocale({ language: "pt-BR" }), "en");
    assert.equal(detectLocale({ languages: [null, "de-DE"] }), "de");
});

test("Übersetzungen enthalten alle Schlüssel und Platzhalter in beiden Sprachen", () => {
    const enKeys = Object.keys(MESSAGES.en).sort();
    const deKeys = Object.keys(MESSAGES.de).sort();
    assert.deepEqual(enKeys, deKeys);

    const placeholders = (value) =>
        Array.isArray(value)
            ? []
            : typeof value === "string"
              ? Array.from(value.matchAll(/\{(\w+)\}/g), (m) => m[1]).sort()
              : value && typeof value === "object"
                ? Object.fromEntries(
                      Object.entries(value).map(([form, text]) => [
                          form,
                          placeholders(text),
                      ])
                  )
                : [];

    for (const key of enKeys) {
        const en = MESSAGES.en[key];
        const de = MESSAGES.de[key];
        assert.equal(typeof en, typeof de, `Typ von ${key}`);
        if (typeof en === "string") {
            assert.ok(en.length > 0, `englischer Text für ${key}`);
            assert.ok(de.length > 0, `deutscher Text für ${key}`);
            assert.deepEqual(placeholders(en), placeholders(de), `Platzhalter von ${key}`);
        } else {
            assert.ok(en && de && en.one && en.other && de.one && de.other, `Plural von ${key}`);
            assert.deepEqual(placeholders(en.one), placeholders(de.one), `Platzhalter one von ${key}`);
            assert.deepEqual(placeholders(en.other), placeholders(de.other), `Platzhalter other von ${key}`);
        }
    }
});

test("alle in den Modulen verwendeten t()-Schlüssel sind definiert", () => {
    const dir = new URL("../../docs/js/", import.meta.url);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js") && f !== "i18n.js");
    const keys = new Set();
    for (const file of files) {
        const source = fs.readFileSync(new URL(file, dir), "utf8");
        for (const match of source.matchAll(/\bt\(\s*["']([^"']+)["']/g)) {
            keys.add(match[1]);
        }
    }
    assert.ok(keys.size > 30, "Schlüssel gefunden");
    for (const key of keys) {
        assert.ok(key in MESSAGES.en, `englischer Schlüssel fehlt: ${key}`);
        assert.ok(key in MESSAGES.de, `deutscher Schlüssel fehlt: ${key}`);
    }
});

test("Pluralformen und Platzhalter werden korrekt eingesetzt", () => {
    const en = createTranslator("en");
    const de = createTranslator("de");

    assert.equal(en("preview.summaryRead", { count: 1 }), "1 row read: ");
    assert.equal(en("preview.summaryRead", { count: 2 }), "2 rows read: ");
    assert.equal(de("preview.summaryRead", { count: 1 }), "1 Zeile gelesen: ");
    assert.equal(de("preview.summaryRead", { count: 2 }), "2 Zeilen gelesen: ");

    assert.equal(en("preview.warnings", { count: 1 }), "1 warning");
    assert.equal(en("preview.warnings", { count: 3 }), "3 warnings");
    assert.equal(de("preview.warnings", { count: 1 }), "1 Hinweis");
    assert.equal(de("preview.warnings", { count: 3 }), "3 Hinweise");

    assert.equal(
        en("core.nameTruncated", { max: 70 }),
        "Name was truncated to 70 characters"
    );
    assert.equal(
        de("core.nameTruncated", { max: 70 }),
        "Name wurde auf 70 Zeichen gekürzt"
    );
    assert.equal(
        en("editor.count", { visible: 50, total: 50, count: 50 }),
        "50 of 50 rows visible"
    );
    assert.equal(
        de("editor.count", { visible: 1, total: 1, count: 1 }),
        "1 von 1 Zeile sichtbar"
    );
    assert.equal(de("mapping.errorColumnsMissing", { columns: "IBAN, Betrag" }), "Bitte diese Spalten zuordnen: IBAN, Betrag.");
});

test("Unbekannte Locales fallen auf Englisch zurück, unbekannte Schlüssel bleiben sichtbar", () => {
    const fr = createTranslator("fr");
    assert.equal(fr("core.nameMissing"), "Recipient name is missing");
    assert.equal(fr("gibt.es.nicht"), "gibt.es.nicht");
    assert.equal(createTranslator("de")("core.nameMissing"), "Empfängername fehlt");
});

test("setLocale schaltet die globale Übersetzung um", () => {
    assert.equal(setLocale("de"), "de");
    assert.equal(getLocale(), "de");
    assert.equal(t("common.errorHeading"), "Es ist ein Problem aufgetreten");
    assert.equal(setLocale("fr"), "en");
    assert.equal(getLocale(), "en");
    assert.equal(t("common.errorHeading"), "A problem occurred");
});
