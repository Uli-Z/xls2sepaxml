/*
 * xls2sepaxml – Kernlogik der Browser-Version.
 *
 * Portiert aus xls2sepaxml/web.py (Betragsbereinigung, Spaltenerkennung,
 * Zeilenvalidierung). Alle Funktionen sind reines JavaScript ohne DOM-Zugriff
 * und werden auch von den Node-Tests importiert.
 */

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
export const MAX_ENTRY_BYTES = 10 * 1024 * 1024;
export const MAX_ROWS = 10000;
export const MAX_COLUMNS = 100;
export const SEPA_NAME_MAX = 70;
export const SEPA_DESCRIPTION_MAX = 140;
export const MAX_FUTURE_DAYS = 366;

// Wie in web.py: Länder mit IBAN-Format für die heuristische Spaltenerkennung.
export const IBAN_COUNTRY_CODES = (
    "AD AE AL AT AZ BA BE BG BH BR BY CH CR CY CZ DE DK DO EE EG ES FI FO FR " +
    "GB GE GI GL GR GT HR HU IE IL IS IT IQ JO KW KZ LB LC LI LT LU LV MC MD " +
    "ME MK MR MT MU NL NO PK PL PS PT RO RS RU SA SC SE SI SK SM ST TN TR UA " +
    "VA VG XK"
).split(" ");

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
    return new Error("ungültiger Betrag");
}

/**
 * Wandelt einen Tabellenzellwert in Beträge in Cent um.
 * Entspricht clean_amount() aus web.py (inkl. deutscher Fehlermeldungen).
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
        throw new Error(
            "Der Betrag darf höchstens 2 Nachkommastellen haben " +
            "(z. B. 1234, 1234,56 oder 1.234,56)"
        );
    }

    let cents;
    try {
        cents = sign * (BigInt(intPart) * 100n + BigInt(fracPart.padEnd(2, "0") || "0"));
    } catch (_e) {
        throw invalidAmount();
    }

    if (cents <= 0n) {
        throw new Error("Der Betrag muss größer als 0 sein");
    }
    if (cents > 99999999999n) {
        throw new Error("Der Betrag ist zu groß");
    }
    if (negative) {
        throw new Error("Der Betrag darf nicht negativ sein");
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

function nonNullSample(values, count) {
    const out = [];
    for (const value of values) {
        if (value === null || value === undefined) {
            continue;
        }
        if (typeof value === "number" && Number.isNaN(value)) {
            continue;
        }
        out.push(pyStr(value));
        if (out.length >= count) {
            break;
        }
    }
    return out;
}

/**
 * Schlägt Spaltenzuordnungen anhand von Headern und Inhalten vor.
 * Portierung von auto_detect_columns() aus web.py.
 */
export function autoDetectColumns(columns, data) {
    const suggested = {};
    const heuristics = {
        name: ["name", "recipient", "payee", "empfänger", "begünstigter"],
        iban: ["iban"],
        bic: ["bic", "swift"],
        amount: ["amount", "value", "betrag", "summe"],
        description: ["description", "purpose", "verwendungszweck", "zweck"],
    };

    function sampleFor(colIndex, count) {
        return nonNullSample(data.map((row) => row[colIndex]), count);
    }

    // 1. IBAN und BIC zuerst anhand der Inhalte erkennen
    for (let colIndex = 0; colIndex < columns.length; colIndex++) {
        const col = columns[colIndex];
        const sample = sampleFor(colIndex, 3);
        if (sample.length === 0) {
            continue;
        }

        if (sample.every((s) => {
            const compact = s.replace(/\s+/g, "").toUpperCase();
            return compact.length > 14;
        })) {
            if (sample.some((s) => {
                const compact = s.replace(/\s+/g, "").toUpperCase();
                return IBAN_COUNTRY_CODES.some((code) => compact.startsWith(code));
            })) {
                suggested.iban = col;
                continue;
            }
        }

        if (sample.every((s) => {
            const compact = s.replace(/\s+/g, "").toUpperCase();
            return compact.length >= 8 && compact.length <= 11;
        })) {
            if (sample.every((s) => /^[\p{L}]{4}/u.test(s))) {
                suggested.bic = col;
                continue;
            }
        }
    }

    // 2. Betrag erkennen (numerischer Inhalt + Header-Hinweis)
    for (let colIndex = 0; colIndex < columns.length; colIndex++) {
        const col = columns[colIndex];
        if (Object.values(suggested).includes(col)) {
            continue;
        }
        const sample = sampleFor(colIndex, 3);
        if (sample.length === 0) {
            continue;
        }
        try {
            if (sample.every((s) => cleanAmount(s) > 0)) {
                const lower = col.toLowerCase();
                if (heuristics.amount.some((k) => lower.includes(k)) || suggested.amount === undefined) {
                    suggested.amount = col;
                }
            }
        } catch (_e) {
            // kein Betrag
        }
    }

    // 3. Name und Verwendungszweck unter den verbleibenden Textspalten
    const used = new Set(Object.values(suggested));
    const stringCols = [];
    for (let colIndex = 0; colIndex < columns.length; colIndex++) {
        const col = columns[colIndex];
        if (used.has(col)) {
            continue;
        }
        const sample = sampleFor(colIndex, 3);
        if (sample.length > 0) {
            stringCols.push(col);
        }
    }

    // Stabile Sortierung nach mittlerer Länge der ersten 5 Werte
    const meanLength = new Map();
    for (const col of stringCols) {
        const colIndex = columns.indexOf(col);
        const sample = sampleFor(colIndex, 5);
        const total = sample.reduce((sum, s) => sum + s.length, 0);
        meanLength.set(col, sample.length ? total / sample.length : 0);
    }
    stringCols.sort((a, b) => meanLength.get(a) - meanLength.get(b));

    if (stringCols.length > 0) {
        let nameCol = null;
        let descCol = null;
        for (const col of stringCols) {
            const lower = col.toLowerCase();
            if (heuristics.name.some((k) => lower.includes(k))) {
                nameCol = col;
            }
            if (heuristics.description.some((k) => lower.includes(k))) {
                descCol = col;
            }
        }

        if (!nameCol) {
            nameCol = stringCols[0];
        }
        if (!descCol && stringCols.length > 1) {
            descCol = stringCols[1] !== nameCol
                ? stringCols[1]
                : (stringCols.length > 1 ? stringCols[0] : null);
        }

        if (nameCol) {
            suggested.name = nameCol;
        }
        if (descCol) {
            suggested.description = descCol;
        }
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
        // Entspricht str(cell(key) or "") aus web.py: 0, False und "" gelten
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
        errors.push("Empfängername fehlt");
    }
    if (codePointLength(name) > SEPA_NAME_MAX) {
        warnings.push(`Name wurde auf ${SEPA_NAME_MAX} Zeichen gekürzt`);
        name = truncateCodePoints(name, SEPA_NAME_MAX);
    }

    let ibanObj = null;
    const rawIban = cellText("iban").trim();
    if (!rawIban) {
        errors.push("IBAN fehlt");
    } else {
        try {
            ibanObj = deps.validateIban(rawIban);
        } catch (_e) {
            errors.push(`Ungültige IBAN: ${rawIban}`);
        }
    }

    let bic = "";
    const rawBic = cellText("bic").trim();
    if (ibanObj !== null) {
        if (rawBic) {
            try {
                bic = deps.deriveBic(ibanObj.compact, rawBic);
            } catch (_e) {
                warnings.push(
                    "Ungültige BIC – stattdessen wird die aus der IBAN " +
                    `abgeleitete BIC verwendet (angegeben war: ${rawBic})`
                );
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
        errors.push(`Betrag: ${e.message}`);
    }

    let description = xmlSafe(cellText("description")).trim();
    if (codePointLength(description) > SEPA_DESCRIPTION_MAX) {
        warnings.push(`Verwendungszweck wurde auf ${SEPA_DESCRIPTION_MAX} Zeichen gekürzt`);
        description = truncateCodePoints(description, SEPA_DESCRIPTION_MAX);
    }
    if (!description) {
        description = "Zahlung";
        warnings.push("Verwendungszweck war leer – es wurde „Zahlung“ eingesetzt");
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
        throw new Error("Ungültiges Ausführungsdatum.");
    }
    const todayUtc = parseIsoDateAsUtc(todayIso);
    const dayMs = 24 * 60 * 60 * 1000;
    const diffDays = Math.round((date.getTime() - todayUtc.getTime()) / dayMs);
    if (diffDays < 0) {
        throw new Error("Das Ausführungsdatum darf nicht in der Vergangenheit liegen.");
    }
    if (diffDays > MAX_FUTURE_DAYS) {
        throw new Error(
            `Das Ausführungsdatum darf höchstens ${MAX_FUTURE_DAYS} Tage in der Zukunft liegen.`
        );
    }
    const y = String(date.getUTCFullYear()).padStart(4, "0");
    const m = String(date.getUTCMonth() + 1).padStart(2, "0");
    const d = String(date.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function cloneData(data) {
    return JSON.parse(JSON.stringify(data));
}
