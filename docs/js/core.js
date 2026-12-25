/*
 * xls2sepaxml – Kernlogik der Browser-Version.
 *
 * Portiert aus der früheren Flask-Version (Betragsbereinigung,
 * Spaltenerkennung, Zeilenvalidierung). Alle Funktionen sind reines JavaScript ohne DOM-Zugriff
 * und werden auch von den Node-Tests importiert.
 */

import { t } from "./i18n.js";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
export const MAX_ENTRY_BYTES = 10 * 1024 * 1024;
export const MAX_ROWS = 10000;
export const MAX_COLUMNS = 100;
export const SEPA_NAME_MAX = 70;
export const SEPA_DESCRIPTION_MAX = 140;
export const MAX_FUTURE_DAYS = 366;

// Wie in der früheren Flask-Version: Länder mit IBAN-Format für die heuristische Spaltenerkennung.
export const IBAN_COUNTRY_CODES = (
    "AD AE AL AT AZ BA BE BG BH BR BY CH CR CY CZ DE DK DO EE EG ES FI FO FR " +
    "GB GE GI GL GR GT HR HU IE IL IS IT IQ JO KW KZ LB LC LI LT LU LV MC MD " +
    "ME MK MR MT MU NL NO PK PL PS PT RO RS RU SA SC SE SI SK SM ST TN TR UA " +
    "VA VG XK"
).split(" ");
const IBAN_COUNTRY_SET = new Set(IBAN_COUNTRY_CODES);

// Mit u-Flag werden gültige Surrogatpaare (z. B. Emoji) nicht zerschnitten;
// nur einzelne Surrogat-Codepoints sind in XML 1.0 unzulässig.
const XML_ILLEGAL_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\uD800-\uDFFF\uFFFE\uFFFF]/gu;

export function xmlSafe(text) {
    return String(text === null || text === undefined ? "" : text).replace(XML_ILLEGAL_RE, "");
}

export function codePointLength(text) {
    return Array.from(String(text)).length;
}

export function truncateCodePoints(text, maxLength) {
    return Array.from(String(text)).slice(0, maxLength).join("");
}

function invalidAmount() {
    return new Error(t("core.invalidAmount"));
}

/**
 * Wandelt einen Tabellenzellwert in Beträge in Cent um.
 * Entspricht clean_amount() der früheren Flask-Version (lokalisierte Fehlermeldungen).
 */
export function cleanAmount(rawAmount) {
    if (rawAmount === null || rawAmount === undefined || typeof rawAmount === "boolean") {
        throw invalidAmount();
    }

    let negative = false;
    let s;
    let numeric = false;

    if (typeof rawAmount === "number") {
        if (!Number.isFinite(rawAmount)) {
            throw invalidAmount();
        }
        numeric = true;
        s = String(rawAmount);
    } else {
        s = String(rawAmount).trim().replace(/\u00a0/g, "").replace(/ /g, "");
        s = s.replace(/[^\d,.\-]/g, "");
        negative = s.startsWith("-");
        s = s.replace(/^[+-]+/, "");
        if (!s) {
            throw invalidAmount();
        }

        if (s.includes(",") && s.includes(".")) {
            if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
                s = s.replace(/\./g, "").replace(/,/g, ".");
            } else {
                s = s.replace(/,/g, "");
            }
        } else if (s.includes(",")) {
            const parts = s.split(",");
            const tail = parts[parts.length - 1];
            if (tail.length === 1 || tail.length === 2) {
                s = s.replace(/,/g, ".");
            } else if (
                tail.length === 3 &&
                parts[0].length <= 3 &&
                parts.slice(1).every((p) => p.length === 3)
            ) {
                s = s.replace(/,/g, "");
            } else {
                throw invalidAmount();
            }
        } else if (s.includes(".")) {
            const parts = s.split(".");
            const tail = parts[parts.length - 1];
            if (tail.length === 1 || tail.length === 2) {
                // dezimaler Punkt
            } else if (
                tail.length === 3 &&
                parts[0].length <= 3 &&
                parts.slice(1).every((p) => p.length === 3)
            ) {
                s = s.replace(/\./g, ""); // Tausendertrennung, z. B. 1.234
            } else {
                throw invalidAmount();
            }
        }
    }

    let sign = 1n;
    let intPart;
    let fracPart;

    if (numeric) {
        // Wie Decimal(str(zahl)) in Python: Zahlen werden nicht als
        // Tausendertrennung interpretiert, sondern als Dezimalzahl gelesen.
        const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(s);
        if (!match) {
            throw invalidAmount();
        }
        sign = match[1] === "-" ? -1n : 1n;
        const digits = match[2] + (match[3] || "");
        const exponent = match[4] ? Number(match[4]) : 0;
        const pointPos = match[2].length + exponent;
        if (pointPos <= 0) {
            intPart = "0";
            fracPart = "0".repeat(-pointPos) + digits;
        } else if (pointPos >= digits.length) {
            intPart = digits + "0".repeat(pointPos - digits.length);
            fracPart = "";
        } else {
            intPart = digits.slice(0, pointPos);
            fracPart = digits.slice(pointPos);
        }
    } else {
        if (!/^\d*(?:\.\d*)?$/.test(s) || s === "" || s === ".") {
            throw invalidAmount();
        }
        const dot = s.indexOf(".");
        intPart = dot === -1 ? s : s.slice(0, dot);
        fracPart = dot === -1 ? "" : s.slice(dot + 1);
        if (intPart === "") {
            intPart = "0";
        }
    }

    // Überzählige abschließende Nullen sind bei Dezimalzahlen erlaubt.
    fracPart = fracPart.replace(/0+$/, "");
    if (fracPart.length > 2) {
        throw new Error(t("core.amountTooManyDecimals"));
    }

    let cents;
    try {
        cents = sign * (BigInt(intPart) * 100n + BigInt(fracPart.padEnd(2, "0") || "0"));
    } catch (_e) {
        throw invalidAmount();
    }

    if (cents <= 0n) {
        throw new Error(t("core.amountMustBePositive"));
    }
    if (cents > 99999999999n) {
        throw new Error(t("core.amountTooLarge"));
    }
    if (negative) {
        throw new Error(t("core.amountNegative"));
    }
    return Number(cents);
}

/** Python-ähnliche String-Darstellung für die Spaltenerkennung. */
export function pyStr(value) {
    if (value === null || value === undefined) {
        return "";
    }
    if (typeof value === "boolean") {
        return value ? "True" : "False";
    }
    return String(value);
}

function normalizedHeader(value) {
    return String(value === null || value === undefined ? "" : value)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/ß/g, "ss")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

// Header-Begriffe (normalisiert, ohne Umlaute/Akzente). Lange Begriffe dürfen
// auch als Wortbestandteil vorkommen (z. B. "Empfängername" oder "Zahlbetrag").
const HEADER_PATTERNS = {
    name: [
        "name", "empfanger", "empfaenger", "recipient", "payee",
        "begunstigter", "beguenstigter", "beneficiary", "creditor",
        "zahlungsempfanger", "zahlungsempfaenger", "zahlungspartner",
        "nachname", "vorname", "fullname",
    ],
    iban: ["iban"],
    bic: ["bic", "swift"],
    amount: [
        "amount", "betrag", "summe", "wert", "value", "total",
        "zahlbetrag", "uberweisungsbetrag", "transfer amount",
        "payment amount",
    ],
    description: [
        "description", "purpose", "verwendungszweck", "zweck",
        "reference", "remittance", "memo", "narrative", "betreff",
        "reason", "referenz", "buchungstext",
    ],
};

const HEADER_FIELD_PRIORITY = ["iban", "bic", "amount", "name", "description"];
const SPECIAL_FIELDS = new Set(["iban", "bic", "amount"]);

function headerMatchScore(columnName, patterns) {
    const normalized = normalizedHeader(columnName);
    if (!normalized) {
        return 0;
    }
    const tokens = normalized.split(" ");
    const compact = normalized.replace(/ /g, "");
    let best = 0;
    for (const pattern of patterns) {
        if (normalized === pattern) {
            return 3;
        }
        if (tokens.includes(pattern)) {
            best = Math.max(best, 2.5);
            continue;
        }
        if (pattern.length >= 5 && normalized.includes(pattern)) {
            best = Math.max(best, 2);
            continue;
        }
        if (
            (pattern === "iban" || pattern === "bic" || pattern === "swift") &&
            compact.includes(pattern)
        ) {
            best = Math.max(best, 2);
        }
    }
    return best;
}

function columnSample(data, colIndex, count) {
    const out = [];
    for (const row of data) {
        const value = row[colIndex];
        if (value === null || value === undefined) {
            continue;
        }
        if (typeof value === "number" && Number.isNaN(value)) {
            continue;
        }
        if (typeof value === "string" && value.trim() === "") {
            continue;
        }
        out.push(value);
        if (out.length >= count) {
            break;
        }
    }
    return out;
}

function contentRatio(sample, predicate) {
    if (sample.length === 0) {
        return 0;
    }
    let matches = 0;
    for (const value of sample) {
        if (predicate(value)) {
            matches += 1;
        }
    }
    return matches / sample.length;
}

function compactUpper(value) {
    return pyStr(value).replace(/\s+/g, "").toUpperCase();
}

function isIbanLike(value) {
    const compact = compactUpper(value);
    return (
        /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compact) &&
        IBAN_COUNTRY_SET.has(compact.slice(0, 2))
    );
}

function isBicLike(value) {
    const compact = compactUpper(value);
    return (
        /^[A-Z]{6}[A-Z2-9][A-NP-Z0-9](?:[A-Z0-9]{3})?$/.test(compact) &&
        IBAN_COUNTRY_SET.has(compact.slice(4, 6))
    );
}

function isAmountLike(value) {
    try {
        return cleanAmount(value) > 0;
    } catch (_e) {
        return false;
    }
}

/**
 * Schlägt Spaltenzuordnungen anhand von Headern und Inhalten vor.
 *
 * Header-Treffer haben Vorrang vor reinen Inhaltsheuristiken (z. B. bleibt
 * eine Spalte mit Titel "IBAN" die IBAN-Spalte, auch wenn einzelne Beispiel-
 * werte ungültig sind). Inhalte helfen bei generischen Titeln wie "Konto" oder
 * "Wert". Name und Verwendungszweck werden zur Not nach mittlerer Textlänge
 * unter den verbleibenden Spalten vergeben.
 */
export function autoDetectColumns(columns, data) {
    const suggested = {};
    const pairs = [];

    for (const field of HEADER_FIELD_PRIORITY) {
        for (let colIndex = 0; colIndex < columns.length; colIndex++) {
            const headerScore = headerMatchScore(
                columns[colIndex],
                HEADER_PATTERNS[field]
            );
            let contentScore = 0;
            if (SPECIAL_FIELDS.has(field)) {
                const sample = columnSample(data, colIndex, 8);
                let predicate = isIbanLike;
                if (field === "bic") {
                    predicate = isBicLike;
                } else if (field === "amount") {
                    predicate = isAmountLike;
                }
                // Bei Headern zählt auch ein niedriger Inhaltstreffer als
                // Tie-Breaker; ohne Header muss die Mehrheit passen.
                contentScore = contentRatio(sample, predicate);
            }

            let score = 0;
            if (headerScore > 0) {
                // Schwache Bestandteil-Treffer (z. B. "LongValues" enthält
                // "value") gelten beim Betrag nur mit passenden Zahlenwerten.
                const weakAmountMatch =
                    field === "amount" && headerScore < 2.5 && contentScore === 0;
                if (!weakAmountMatch) {
                    score = headerScore * 10 + contentScore * 4;
                }
            } else if (SPECIAL_FIELDS.has(field) && contentScore >= 0.5) {
                score = contentScore * 4;
            }
            if (score > 0) {
                pairs.push({ field, colIndex, score });
            }
        }
    }

    pairs.sort((a, b) => {
        if (b.score !== a.score) {
            return b.score - a.score;
        }
        const priorityDiff =
            HEADER_FIELD_PRIORITY.indexOf(a.field) -
            HEADER_FIELD_PRIORITY.indexOf(b.field);
        if (priorityDiff !== 0) {
            return priorityDiff;
        }
        return a.colIndex - b.colIndex;
    });

    const usedIndexes = new Set();
    for (const pair of pairs) {
        if (suggested[pair.field] !== undefined || usedIndexes.has(pair.colIndex)) {
            continue;
        }
        suggested[pair.field] = columns[pair.colIndex];
        usedIndexes.add(pair.colIndex);
    }

    // 3. Name und Verwendungszweck: zuerst übrig gebliebene Textspalten
    //    (stabile Sortierung nach mittlerer Länge der ersten 5 Werte).
    const remaining = [];
    for (let colIndex = 0; colIndex < columns.length; colIndex++) {
        if (usedIndexes.has(colIndex)) {
            continue;
        }
        const sample = columnSample(data, colIndex, 5).map(pyStr);
        if (sample.length === 0) {
            continue;
        }
        const total = sample.reduce((sum, value) => sum + value.length, 0);
        remaining.push({
            col: columns[colIndex],
            colIndex,
            meanLength: sample.length ? total / sample.length : 0,
        });
    }
    remaining.sort((a, b) => {
        if (a.meanLength !== b.meanLength) {
            return a.meanLength - b.meanLength;
        }
        return a.colIndex - b.colIndex;
    });

    for (const field of ["name", "description"]) {
        if (suggested[field] !== undefined || remaining.length === 0) {
            continue;
        }
        const picked = remaining.shift();
        suggested[field] = picked.col;
        usedIndexes.add(picked.colIndex);
    }

    return suggested;
}

/**
 * Validiert eine Zeile. `deps` sind die mit createIbanTools() erzeugten
 * IBAN/BIC-Funktionen. Liefert {payment, errors, warnings}.
 */
export function validateRow(row, mapping, deps) {
    const errors = [];
    const warnings = [];

    function cell(key) {
        const col = mapping[key];
        if (!col) {
            return null;
        }
        const colIndex = deps.columnIndex ? deps.columnIndex.get(col) : undefined;
        if (colIndex === undefined) {
            return null;
        }
        const value = row[colIndex];
        return value === null || value === undefined ? null : value;
    }

    function cellText(key) {
        const value = cell(key);
        // Entspricht str(cell(key) or "") der früheren Flask-Version: 0, False und "" gelten
        // als leer; True wird zu "True".
        if (value === null || value === undefined || value === false || value === 0 || value === "") {
            return "";
        }
        if (typeof value === "number" && Number.isNaN(value)) {
            return "";
        }
        if (value === true) {
            return "True";
        }
        return String(value);
    }

    let name = xmlSafe(cellText("name")).trim();
    if (!name) {
        errors.push(t("core.nameMissing"));
    }
    if (codePointLength(name) > SEPA_NAME_MAX) {
        warnings.push(t("core.nameTruncated", { max: SEPA_NAME_MAX }));
        name = truncateCodePoints(name, SEPA_NAME_MAX);
    }

    let ibanObj = null;
    const rawIban = cellText("iban").trim();
    if (!rawIban) {
        errors.push(t("core.ibanMissing"));
    } else {
        try {
            ibanObj = deps.validateIban(rawIban);
        } catch (_e) {
            errors.push(t("core.ibanInvalid", { iban: rawIban }));
        }
    }

    let bic = "";
    const rawBic = cellText("bic").trim();
    if (ibanObj !== null) {
        if (rawBic) {
            try {
                bic = deps.deriveBic(ibanObj.compact, rawBic);
            } catch (_e) {
                warnings.push(t("core.bicInvalidDerived", { bic: rawBic }));
            }
        }
        if (!bic) {
            try {
                bic = deps.deriveBic(ibanObj.compact);
            } catch (_e) {
                bic = "";
            }
        }
    }

    let amountCents = 0;
    try {
        amountCents = cleanAmount(cell("amount"));
    } catch (e) {
        errors.push(t("core.amountPrefix", { message: e.message }));
    }

    let description = xmlSafe(cellText("description")).trim();
    if (codePointLength(description) > SEPA_DESCRIPTION_MAX) {
        warnings.push(
            t("core.descriptionTruncated", { max: SEPA_DESCRIPTION_MAX })
        );
        description = truncateCodePoints(description, SEPA_DESCRIPTION_MAX);
    }
    if (!description) {
        description = t("core.fallbackDescription");
        warnings.push(t("core.descriptionEmpty", { fallback: description }));
    }

    if (errors.length > 0) {
        return { payment: null, errors, warnings };
    }

    const payment = {
        name,
        IBAN: ibanObj.compact,
        amount: amountCents,
        description,
    };
    if (bic) {
        payment.BIC = bic;
    }
    return { payment, errors: [], warnings };
}

/**
 * Validiert alle Zeilen. Excel-Zeile = Datenindex + 2 (Zeile 1 = Header).
 */
export function buildPayments(data, mapping, executionDate, deps) {
    const payments = [];
    const errors = [];
    const warnings = [];
    let totalCents = 0;

    for (let i = 0; i < data.length; i++) {
        const excelRow = i + 2;
        const result = validateRow(data[i], mapping, deps);
        for (const message of result.warnings) {
            warnings.push({ row: excelRow, message });
        }
        if (result.payment === null) {
            for (const message of result.errors) {
                errors.push({ row: excelRow, message });
            }
            continue;
        }
        result.payment.execution_date = executionDate;
        payments.push(result.payment);
        totalCents += result.payment.amount;
    }

    return { payments, errors, warnings, totalCents };
}

export function buildRowIssues(errors, warnings) {
    const issues = {};
    for (const e of errors) {
        const key = String(e.row);
        if (!issues[key]) {
            issues[key] = { errors: [], warnings: [] };
        }
        issues[key].errors.push(e.message);
    }
    for (const w of warnings) {
        const key = String(w.row);
        if (!issues[key]) {
            issues[key] = { errors: [], warnings: [] };
        }
        issues[key].warnings.push(w.message);
    }
    return issues;
}

export function formatCents(cents) {
    const negative = cents < 0 ? "-" : "";
    const s = String(Math.abs(Math.trunc(cents)));
    if (s.length <= 2) {
        return negative + "0." + s.padStart(2, "0");
    }
    return negative + s.slice(0, -2) + "." + s.slice(-2);
}

export function localDateIso(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function parseIsoDateAsUtc(value) {
    // Python strptime("%Y-%m-%d") akzeptiert auch einstellige Monate/Tage.
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
    if (!match) {
        return null;
    }
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const date = new Date(0);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCFullYear(y, m - 1, d);
    if (
        date.getUTCFullYear() !== y ||
        date.getUTCMonth() !== m - 1 ||
        date.getUTCDate() !== d
    ) {
        return null;
    }
    return date;
}

/**
 * Parst und prüft das Ausführungsdatum (leer => heute).
 * Wirft Error mit deutscher Meldung.
 */
export function parseExecutionDate(raw, today = new Date()) {
    const todayIso = localDateIso(today);
    if (!raw) {
        return todayIso;
    }
    const date = parseIsoDateAsUtc(String(raw));
    if (date === null) {
        throw new Error(t("core.dateInvalid"));
    }
    const todayUtc = parseIsoDateAsUtc(todayIso);
    const dayMs = 24 * 60 * 60 * 1000;
    const diffDays = Math.round((date.getTime() - todayUtc.getTime()) / dayMs);
    if (diffDays < 0) {
        throw new Error(t("core.datePast"));
    }
    if (diffDays > MAX_FUTURE_DAYS) {
        throw new Error(t("core.dateFuture", { days: MAX_FUTURE_DAYS }));
    }
    const y = String(date.getUTCFullYear()).padStart(4, "0");
    const m = String(date.getUTCMonth() + 1).padStart(2, "0");
    const d = String(date.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function cloneData(data) {
    return JSON.parse(JSON.stringify(data));
}
