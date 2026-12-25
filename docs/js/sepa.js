/*
 * SEPA-XML-Erzeugung (pain.001.001.03) im Browser.
 *
 * Die Struktur entspricht der Ausgabe von sepaxml 2.7.0 (SepaTransfer,
 * clean=True, batch=True), die die frühere Python-Version verwendete.
 */

import { xmlSafe } from "./core.js";
import { t } from "./i18n.js";

const SPECIAL_MAP = {
    "ß": "ss",
    "ẞ": "Ss",
    "\u00a0": " ",
    "\u00ad": "",
    "§": "SS",
    "«": "<<",
    "»": ">>",
    "±": "+-",
    "¼": "1/4",
    "½": "1/2",
    "¾": "3/4",
    "æ": "ae",
    "Æ": "AE",
    "œ": "oe",
    "Œ": "OE",
    "ø": "o",
    "Ø": "O",
    "ł": "l",
    "Ł": "L",
    "đ": "d",
    "Đ": "D",
    "ð": "d",
    "Ð": "D",
    "þ": "th",
    "Þ": "Th",
    "€": "EUR",
    "£": "PS",
    "¥": "Y=",
    "©": "(c)",
    "®": "(r)",
    "™": "tm",
    "°": "deg",
    "–": "-",
    "—": "--",
    "„": ",,",
    "“": "\"",
    "”": "\"",
    "‚": ",",
    "‘": "'",
    "’": "'",
    "…": "...",
    "×": "x",
    "÷": "/",
    "µ": "u",
    "·": "*",
    "•": "*",
    // Griechische und kyrillische Grundbuchstaben (wie text-unidecode)
    "А": "A",
    "Б": "B",
    "В": "V",
    "Г": "G",
    "Д": "D",
    "Е": "E",
    "Ж": "Zh",
    "З": "Z",
    "И": "I",
    "Й": "I",
    "К": "K",
    "Л": "L",
    "М": "M",
    "Н": "N",
    "О": "O",
    "П": "P",
    "Р": "R",
    "С": "S",
    "Т": "T",
    "У": "U",
    "Ф": "F",
    "Х": "Kh",
    "Ц": "Ts",
    "Ч": "Ch",
    "Ш": "Sh",
    "Щ": "Shch",
    "Ъ": "",
    "Ы": "Y",
    "Ь": "\'",
    "Э": "E",
    "Ю": "Iu",
    "Я": "Ia",
    "а": "a",
    "б": "b",
    "в": "v",
    "г": "g",
    "д": "d",
    "е": "e",
    "ж": "zh",
    "з": "z",
    "и": "i",
    "й": "i",
    "к": "k",
    "л": "l",
    "м": "m",
    "н": "n",
    "о": "o",
    "п": "p",
    "р": "r",
    "с": "s",
    "т": "t",
    "у": "u",
    "ф": "f",
    "х": "kh",
    "ц": "ts",
    "ч": "ch",
    "ш": "sh",
    "щ": "shch",
    "ъ": "",
    "ы": "y",
    "ь": "\'",
    "э": "e",
    "ю": "iu",
    "я": "ia",
    "Α": "A",
    "Β": "B",
    "Γ": "G",
    "Δ": "D",
    "Ε": "E",
    "Ζ": "Z",
    "Η": "E",
    "Θ": "Th",
    "Ι": "I",
    "Κ": "K",
    "Λ": "L",
    "Μ": "M",
    "Ν": "N",
    "Ξ": "Ks",
    "Ο": "O",
    "Π": "P",
    "Ρ": "R",
    "Σ": "S",
    "Τ": "T",
    "Υ": "U",
    "Φ": "Ph",
    "Χ": "Kh",
    "Ψ": "Ps",
    "Ω": "O",
    "α": "a",
    "β": "b",
    "γ": "g",
    "δ": "d",
    "ε": "e",
    "ζ": "z",
    "η": "e",
    "θ": "th",
    "ι": "i",
    "κ": "k",
    "λ": "l",
    "μ": "m",
    "ν": "n",
    "ξ": "x",
    "ο": "o",
    "π": "p",
    "ρ": "r",
    "σ": "s",
    "τ": "t",
    "υ": "u",
    "φ": "ph",
    "χ": "kh",
    "ψ": "ps",
    "ω": "o",
    "ς": "s",
};

/**
 * ASCII-Transliteration für SEPA-Namen/Verwendungszwecke (entspricht
 * näherungsweise text-unidecode aus der früheren Python-Version).
 */
const PRE_MAP = {
    "Ё": "Io",
    "ё": "io",
};

export function transliterate(text) {
    let preprocessed = "";
    for (const ch of String(text)) {
        preprocessed += Object.prototype.hasOwnProperty.call(PRE_MAP, ch) ? PRE_MAP[ch] : ch;
    }
    const decomposed = preprocessed.normalize("NFD").replace(
        /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g,
        ""
    );
    let out = "";
    for (const ch of decomposed) {
        out += Object.prototype.hasOwnProperty.call(SPECIAL_MAP, ch) ? SPECIAL_MAP[ch] : ch;
    }
    // Wie sepaxml (text-unidecode) soll der Export reines ASCII enthalten.
    // Zeilenumbrüche/Tabs bleiben erlaubt; nicht abgebildete Zeichen werden
    // entfernt (für deutsche/europäische Zeichen greift die Tabelle oben).
    return out.replace(/[^\x09\x0A\x0D\x20-\x7E]/g, "");
}

export function sepaClean(text, maxLength) {
    const cleaned = transliterate(xmlSafe(text));
    return Array.from(cleaned).slice(0, maxLength).join("");
}

function escapeXml(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

export function intToDecimalStr(cents) {
    const s = String(cents);
    if (s.length <= 2) {
        return "0." + s.padStart(2, "0");
    }
    return s.slice(0, -2) + "." + s.slice(-2);
}

function pad2(n) {
    return String(n).padStart(2, "0");
}

// Entspricht sepaxml (datetime.strftime("%Y%m%d%I%M%S")): %I ist die
// 12-Stunden-Uhr (01–12), nicht %H (00–23).
function makeTimestamp(date) {
    return (
        String(date.getFullYear()) +
        pad2(date.getMonth() + 1) +
        pad2(date.getDate()) +
        pad2(date.getHours() % 12 || 12) +
        pad2(date.getMinutes()) +
        pad2(date.getSeconds())
    );
}

function makeDateTime(date) {
    return (
        `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` +
        `T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
    );
}

function defaultRandomHex() {
    const bytes = new Uint8Array(6);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function makeSepaId(name, randomHex) {
    const sanitized = String(name).replace(/[^a-zA-Z0-9]/g, "").slice(0, 22);
    return `${sanitized}-${randomHex}`;
}


/**
 * Prüft im Browser mit dem eingebauten DOMParser, ob das erzeugte XML
 * wohlgeformt ist und das erwartete Wurzelelement besitzt. Eine vollständige
 * XSD-Validierung findet im Browser nicht statt (siehe README).
 * In Node (ohne DOMParser) ist die Prüfung ein No-op.
 */
export function checkXmlWellFormed(xml, Parser = globalThis.DOMParser) {
    if (typeof Parser !== "function") {
        return true;
    }
    let doc;
    try {
        doc = new Parser().parseFromString(xml, "application/xml");
    } catch (_e) {
        throw new Error(t("sepa.xmlMalformed"));
    }
    const root = doc && doc.documentElement;
    const errors = doc && typeof doc.getElementsByTagNameNS === "function"
        ? doc.getElementsByTagNameNS("*", "parsererror")
        : null;
    if (
        !root ||
        root.localName === "parsererror" ||
        (errors && errors.length > 0) ||
        root.localName !== "Document" ||
        root.namespaceURI !== "urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"
    ) {
        throw new Error(t("sepa.xmlMalformed"));
    }
    return true;
}

/**
 * Erzeugt das SEPA-XML als String.
 *
 * @param {{name: string, iban: string, bic: string}} sender
 * @param {Array<object>} payments Zahlungen aus buildPayments()
 * @param {{now?: Date, randomHex?: () => string}} options (für Tests)
 */
export function generateSepaXml(sender, payments, options = {}) {
    if (!payments || payments.length === 0) {
        throw new Error(t("sepa.noPayments"));
    }
    const now = options.now ?? new Date();
    const randomHex = options.randomHex ?? defaultRandomHex;

    const senderName = sepaClean(sender.name, 70);
    if (!senderName) {
        throw new Error(t("sepa.senderNameEmpty"));
    }
    const senderIban = escapeXml(sender.iban);
    const senderBic = escapeXml(sender.bic);

    const batches = new Map();
    let totalCents = 0;
    const cleaned = new Map();
    for (const payment of payments) {
        const name = sepaClean(payment.name, 70);
        const description = sepaClean(payment.description, 140);
        if (!name) {
            throw new Error(t("sepa.recipientNameEmpty"));
        }
        if (!description) {
            throw new Error(t("sepa.descriptionEmpty"));
        }
        cleaned.set(payment, { name, description });
        const key = payment.execution_date;
        if (!batches.has(key)) {
            batches.set(key, { items: [], totalCents: 0 });
        }
        const batch = batches.get(key);
        batch.items.push(payment);
        batch.totalCents += payment.amount;
        totalCents += payment.amount;
    }

    const parts = [];
    parts.push('<?xml version="1.0" encoding="UTF-8"?>');
    parts.push(
        '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03" ' +
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><CstmrCdtTrfInitn>'
    );
    parts.push(
        "<GrpHdr>" +
        `<MsgId>${escapeXml(makeTimestamp(now))}-${randomHex()}</MsgId>` +
        `<CreDtTm>${makeDateTime(now)}</CreDtTm>` +
        `<NbOfTxs>${payments.length}</NbOfTxs>` +
        `<CtrlSum>${intToDecimalStr(totalCents)}</CtrlSum>` +
        `<InitgPty><Nm>${escapeXml(senderName)}</Nm></InitgPty>` +
        "</GrpHdr>"
    );

    for (const [executionDate, batch] of batches) {
        parts.push("<PmtInf>");
        parts.push(`<PmtInfId>${escapeXml(makeSepaId(senderName, randomHex()))}</PmtInfId>`);
        parts.push("<PmtMtd>TRF</PmtMtd>");
        parts.push("<BtchBookg>true</BtchBookg>");
        parts.push(`<NbOfTxs>${batch.items.length}</NbOfTxs>`);
        parts.push(`<CtrlSum>${intToDecimalStr(batch.totalCents)}</CtrlSum>`);
        parts.push("<PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf>");
        parts.push(`<ReqdExctnDt>${escapeXml(executionDate)}</ReqdExctnDt>`);
        parts.push(`<Dbtr><Nm>${escapeXml(senderName)}</Nm></Dbtr>`);
        parts.push(`<DbtrAcct><Id><IBAN>${senderIban}</IBAN></Id></DbtrAcct>`);
        parts.push(
            `<DbtrAgt><FinInstnId><BIC>${senderBic}</BIC></FinInstnId></DbtrAgt>`
        );
        parts.push("<ChrgBr>SLEV</ChrgBr>");

        for (const payment of batch.items) {
            const { name: cleanedName, description: cleanedDescription } = cleaned.get(payment);
            const name = escapeXml(cleanedName);
            const description = escapeXml(cleanedDescription);
            parts.push("<CdtTrfTxInf>");
            parts.push("<PmtId><EndToEndId>NOTPROVIDED</EndToEndId></PmtId>");
            parts.push(
                `<Amt><InstdAmt Ccy="EUR">${intToDecimalStr(payment.amount)}</InstdAmt></Amt>`
            );
            if (payment.BIC) {
                parts.push(
                    `<CdtrAgt><FinInstnId><BIC>${escapeXml(payment.BIC)}</BIC>` +
                    "</FinInstnId></CdtrAgt>"
                );
            }
            parts.push(`<Cdtr><Nm>${name}</Nm></Cdtr>`);
            parts.push(
                `<CdtrAcct><Id><IBAN>${escapeXml(payment.IBAN)}</IBAN></Id></CdtrAcct>`
            );
            parts.push(`<RmtInf><Ustrd>${description}</Ustrd></RmtInf>`);
            parts.push("</CdtTrfTxInf>");
        }
        parts.push("</PmtInf>");
    }

    parts.push("</CstmrCdtTrfInitn></Document>");
    const xml = parts.join("");
    checkXmlWellFormed(xml);
    return xml;
}
