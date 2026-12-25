/*
 * Mehrsprachige Oberfläche (Deutsch/Englisch).
 *
 * Standardsprache ist Englisch; ist die Browsersprache (navigator.languages
 * bzw. navigator.language) Deutsch, wird die deutsche Oberfläche verwendet.
 * Es gibt keine Persistenz der Sprachwahl – maßgeblich ist die Browsersprache.
 */

export const SUPPORTED_LOCALES = ["en", "de"];
export const DEFAULT_LOCALE = "en";

export const MESSAGES = {
    en: {
        "common.appName": "SEPA XML Generator",
        "common.loading": "Loading …",
        "language.label": "Language",
        "common.footer":
            "xls2sepaxml – Files are processed exclusively in your browser, not uploaded and not stored. Transactions remain in memory only (up to 30 minutes of inactivity).",
        "common.errorHeading": "A problem occurred",
        "common.backHome": "Back to start page",
        "common.errorTitle": "Error – SEPA XML Generator",
        "common.pageNotFound": "Page not found.",
        "common.stateExpired":
            "The session has expired or is invalid. Please select the file again.",
        "common.errorExpired": "The error message has expired. Please try again.",
        "common.stateTooLarge":
            "The data is too large for intermediate storage. Please reduce the file size.",
        "common.unknownError": "unknown error",

        "title.step1": "Step 1: Select file – SEPA XML Generator",
        "title.step2": "Step 2: Map columns – SEPA XML Generator",
        "title.step3": "Step 3: Preview & corrections – SEPA XML Generator",

        "upload.heading": "Excel/ODS to SEPA XML",
        "upload.step": "Step 1 of 3",
        "upload.intro":
            "Select an Excel (.xlsx) or OpenDocument Spreadsheet (.ods) file with your transfers. The file is converted into a SEPA XML file for online banking.",
        "upload.fileLabel": "Select spreadsheet (.xlsx or .ods, max. 5 MB, max. 10,000 rows)",
        "upload.submit": "Analyze and map columns",
        "upload.reading": "Analyzing file …",
        "upload.errorNoFile": "Please select a spreadsheet file.",
        "upload.errorExtension": "Only .xlsx and .ods files are supported.",
        "upload.errorTooLarge":
            "The file is too large. Spreadsheet files may be at most 5 MB.",
        "upload.errorUnreadable": "The spreadsheet could not be read.",
        "upload.errorEmpty": "The table is empty.",

        "mapping.heading": "1. Map columns",
        "mapping.step": "Step 2 of 3",
        "mapping.senderHeading": "2. Sender details",
        "mapping.selectPlaceholder": "-- please select --",
        "mapping.fieldName": "Recipient name",
        "mapping.fieldIban": "IBAN",
        "mapping.fieldBic": "BIC (optional)",
        "mapping.fieldAmount": "Amount",
        "mapping.fieldDescription": "Payment reference",
        "mapping.senderName": "Sender name *",
        "mapping.senderIban": "Sender IBAN *",
        "mapping.senderBic": "Sender BIC *",
        "mapping.senderNamePlaceholder": "e.g. Max Mustermann",
        "mapping.ibanPlaceholder": "DE…",
        "mapping.bicPlaceholder": "ABCDDEHH…",
        "mapping.executionDate": "Execution date",
        "mapping.executionDateHint":
            "Default: today. The date must not be in the past.",
        "mapping.submit": "Create preview",
        "mapping.cancel": "Cancel / New file",
        "mapping.errorColumnsMissing": "Please map these columns: {columns}.",
        "mapping.errorUnknownColumns": "Unknown column selection: {columns}",
        "mapping.errorSenderName": "Please enter the sender name.",
        "mapping.errorSenderNameLength":
            "The sender name may be at most {max} characters long.",
        "mapping.errorSenderIban": "The sender IBAN is invalid.",
        "mapping.errorSenderBic": "The sender BIC is invalid.",

        "preview.heading": "3. Preview & corrections",
        "preview.step": "Step 3 of 3",
        "preview.summaryRead": {
            one: "{count} row read: ",
            other: "{count} rows read: ",
        },
        "preview.valid": "{count} valid",
        "preview.invalid": "{count} invalid",
        "preview.warnings": {
            one: "{count} warning",
            other: "{count} warnings",
        },
        "preview.summaryTotal": ". Total of valid rows: ",
        "preview.searchPlaceholder": "Search (e.g. name, IBAN) …",
        "preview.searchAria": "Search rows",
        "preview.onlyProblems": " Only rows with errors/warnings",
        "preview.hint":
            "Cells can be edited by clicking. After changes, click “Check changes” – validation runs in your browser; corrections only take effect after checking. Note: A wrong or missing BIC is not an error – it is derived from the IBAN.",
        "preview.check": "Check changes",
        "preview.generate": "Generate and download SEPA XML",
        "preview.newFile": "New file",
        "preview.skipInvalid": " Skip invalid rows and generate XML anyway",
        "preview.bannerInvalid":
            "{count} row(s) are invalid and would be skipped. Please correct the file or tick “Skip invalid rows” to generate anyway.",
        "preview.errorNoValid":
            "No valid rows – no XML file was generated. Please correct the selected data.",
        "preview.errorGenerate":
            "The SEPA file could not be generated: {detail} Please correct the affected row in the editor.",
        "preview.errorDownload": "The XML file could not be downloaded.",

        "editor.colRow": "Row",
        "editor.colStatus": "Status",
        "editor.loadMore": "Load more rows",
        "editor.editHint": "Click to edit",
        "editor.count": {
            one: "{visible} of {total} row visible",
            other: "{visible} of {total} rows visible",
        },

        "core.invalidAmount": "invalid amount",
        "core.amountTooManyDecimals":
            "The amount may have at most 2 decimal places (e.g. 1234, 1234.56 or 1,234.56)",
        "core.amountMustBePositive": "The amount must be greater than 0",
        "core.amountTooLarge": "The amount is too large",
        "core.amountNegative": "The amount must not be negative",
        "core.nameMissing": "Recipient name is missing",
        "core.nameTruncated": "Name was truncated to {max} characters",
        "core.ibanMissing": "IBAN is missing",
        "core.ibanInvalid": "Invalid IBAN: {iban}",
        "core.bicInvalidDerived":
            "Invalid BIC – using the BIC derived from the IBAN instead (provided: {bic})",
        "core.amountPrefix": "Amount: {message}",
        "core.descriptionTruncated":
            "Payment reference was truncated to {max} characters",
        "core.descriptionEmpty":
            "Payment reference was empty – “{fallback}” was inserted",
        "core.fallbackDescription": "Payment",
        "core.dateInvalid": "Invalid execution date.",
        "core.datePast": "The execution date must not be in the past.",
        "core.dateFuture":
            "The execution date may be at most {days} days in the future.",

        "iban.invalid": "Invalid IBAN",
        "iban.length": "Invalid IBAN length",
        "iban.format": "Invalid IBAN format",
        "iban.checksum": "Invalid IBAN check digits",
        "iban.unknownCountry": "Unknown IBAN country: {country}",
        "bic.invalid": "Invalid BIC",
        "bic.unknownCountry": "Unknown BIC country",

        "xlsx.invalidZip":
            "The file could not be read. Please select a valid .xlsx or .ods file.",
        "xlsx.tooLarge":
            "The file is too large or has been manipulated (uncompressed data too large).",
        "xlsx.entryTooLarge": "The file contains entries that are too large.",
        "xlsx.unreadable": "The spreadsheet could not be read.",
        "xlsx.tooManyRows": "At most {max} rows are supported.",
        "xlsx.tooManyColumns": "At most {max} columns are supported.",
        "xlsx.unnamedColumn": "Unnamed: {index}",

        "sepa.noPayments": "No valid payments available.",
        "sepa.senderNameEmpty":
            "The sender name contains no exportable characters.",
        "sepa.recipientNameEmpty":
            "A recipient name contains no exportable characters.",
        "sepa.descriptionEmpty":
            "A payment reference contains no exportable characters.",
        "sepa.xmlMalformed":
            "The generated SEPA XML is malformed and was not downloaded.",

        "data.loadFailed": "Reference data could not be loaded.",
        "data.loadFailedNamed": "Reference data could not be loaded ({name}).",
    },

    de: {
        "common.appName": "SEPA XML Generator",
        "common.loading": "Wird geladen …",
        "language.label": "Sprache",
        "common.footer":
            "xls2sepaxml – Dateien werden ausschließlich in Ihrem Browser verarbeitet, nicht hochgeladen und nicht gespeichert. Vorgänge bleiben nur im Arbeitsspeicher (bis 30 Minuten Inaktivität).",
        "common.errorHeading": "Es ist ein Problem aufgetreten",
        "common.backHome": "Zurück zur Startseite",
        "common.errorTitle": "Fehler – SEPA XML Generator",
        "common.pageNotFound": "Seite nicht gefunden.",
        "common.stateExpired":
            "Die Sitzung ist abgelaufen oder ungültig. Bitte wählen Sie die Datei erneut aus.",
        "common.errorExpired":
            "Die Fehlermeldung ist abgelaufen. Bitte erneut versuchen.",
        "common.stateTooLarge":
            "Die Daten sind zu groß für die Zwischenspeicherung. Bitte verkleinern Sie die Datei.",
        "common.unknownError": "unbekannter Fehler",

        "title.step1": "Schritt 1: Datei auswählen – SEPA XML Generator",
        "title.step2": "Schritt 2: Spalten zuordnen – SEPA XML Generator",
        "title.step3":
            "Schritt 3: Vorschau & Korrekturen – SEPA XML Generator",

        "upload.heading": "Excel/ODS zu SEPA XML",
        "upload.step": "Schritt 1 von 3",
        "upload.intro":
            "Wählen Sie eine Excel- (.xlsx) oder OpenDocument-Tabelle (.ods) mit Ihren Überweisungen aus. Die Datei wird in eine SEPA-XML-Datei für das Online-Banking umgewandelt.",
        "upload.fileLabel":
            "Tabelle auswählen (.xlsx oder .ods, max. 5 MB, max. 10.000 Zeilen)",
        "upload.submit": "Analysieren und Spalten zuordnen",
        "upload.reading": "Datei wird analysiert …",
        "upload.errorNoFile": "Bitte eine Tabellendatei auswählen.",
        "upload.errorExtension": "Nur .xlsx- und .ods-Dateien werden unterstützt.",
        "upload.errorTooLarge":
            "Die Datei ist zu groß. Tabellendateien dürfen maximal 5 MB haben.",
        "upload.errorUnreadable":
            "Die Tabelle konnte nicht gelesen werden.",
        "upload.errorEmpty": "Die Tabelle ist leer.",

        "mapping.heading": "1. Spalten zuordnen",
        "mapping.step": "Schritt 2 von 3",
        "mapping.senderHeading": "2. Absenderdaten",
        "mapping.selectPlaceholder": "-- bitte wählen --",
        "mapping.fieldName": "Empfängername",
        "mapping.fieldIban": "IBAN",
        "mapping.fieldBic": "BIC (optional)",
        "mapping.fieldAmount": "Betrag",
        "mapping.fieldDescription": "Verwendungszweck",
        "mapping.senderName": "Name des Überweisers *",
        "mapping.senderIban": "IBAN des Überweisers *",
        "mapping.senderBic": "BIC des Überweisers *",
        "mapping.senderNamePlaceholder": "z. B. Max Mustermann",
        "mapping.ibanPlaceholder": "DE…",
        "mapping.bicPlaceholder": "ABCDDEHH…",
        "mapping.executionDate": "Ausführungsdatum",
        "mapping.executionDateHint":
            "Standard: heute. Keine Datumsangabe in der Vergangenheit.",
        "mapping.submit": "Vorschau erstellen",
        "mapping.cancel": "Abbrechen / Neue Datei",
        "mapping.errorColumnsMissing":
            "Bitte diese Spalten zuordnen: {columns}.",
        "mapping.errorUnknownColumns":
            "Unbekannte Spaltenauswahl: {columns}",
        "mapping.errorSenderName":
            "Bitte den Namen des Überweisers angeben.",
        "mapping.errorSenderNameLength":
            "Der Name des Überweisers darf maximal {max} Zeichen lang sein.",
        "mapping.errorSenderIban": "Die Absender-IBAN ist ungültig.",
        "mapping.errorSenderBic": "Die Absender-BIC ist ungültig.",

        "preview.heading": "3. Vorschau & Korrekturen",
        "preview.step": "Schritt 3 von 3",
        "preview.summaryRead": {
            one: "{count} Zeile gelesen: ",
            other: "{count} Zeilen gelesen: ",
        },
        "preview.valid": "{count} gültig",
        "preview.invalid": "{count} fehlerhaft",
        "preview.warnings": {
            one: "{count} Hinweis",
            other: "{count} Hinweise",
        },
        "preview.summaryTotal":
            ". Gesamtsumme der gültigen Zeilen: ",
        "preview.searchPlaceholder": "Suchen (z. B. Name, IBAN) …",
        "preview.searchAria": "Zeilen durchsuchen",
        "preview.onlyProblems": " Nur Zeilen mit Fehler/Hinweis",
        "preview.hint":
            "Zellen per Klick bearbeitbar. Nach Änderungen „Änderungen prüfen“ klicken – die Prüfung läuft im Browser; Korrekturen werden erst nach der Prüfung wirksam. Hinweis: Eine falsche oder fehlende BIC ist kein Fehler – sie wird aus der IBAN abgeleitet.",
        "preview.check": "Änderungen prüfen",
        "preview.generate": "SEPA XML erzeugen und herunterladen",
        "preview.newFile": "Neue Datei",
        "preview.skipInvalid":
            " Ungültige Zeilen überspringen und trotzdem XML erzeugen",
        "preview.bannerInvalid":
            "{count} Zeile(n) sind ungültig und würden übersprungen werden. Bitte korrigieren Sie die Datei oder aktivieren Sie das Häkchen „Ungültige Zeilen überspringen“, um trotzdem zu erzeugen.",
        "preview.errorNoValid":
            "Keine gültigen Zeilen – es wurde keine XML-Datei erzeugt. Bitte korrigieren Sie die ausgewählten Daten.",
        "preview.errorGenerate":
            "Die SEPA-Datei konnte nicht erzeugt werden: {detail} Bitte die betroffene Zeile im Editor korrigieren.",
        "preview.errorDownload": "Die XML-Datei konnte nicht heruntergeladen werden.",

        "editor.colRow": "Zeile",
        "editor.colStatus": "Status",
        "editor.loadMore": "Mehr Zeilen laden",
        "editor.editHint": "Klicken zum Bearbeiten",
        "editor.count": {
            one: "{visible} von {total} Zeile sichtbar",
            other: "{visible} von {total} Zeilen sichtbar",
        },

        "core.invalidAmount": "ungültiger Betrag",
        "core.amountTooManyDecimals":
            "Der Betrag darf höchstens 2 Nachkommastellen haben (z. B. 1234, 1234,56 oder 1.234,56)",
        "core.amountMustBePositive": "Der Betrag muss größer als 0 sein",
        "core.amountTooLarge": "Der Betrag ist zu groß",
        "core.amountNegative": "Der Betrag darf nicht negativ sein",
        "core.nameMissing": "Empfängername fehlt",
        "core.nameTruncated": "Name wurde auf {max} Zeichen gekürzt",
        "core.ibanMissing": "IBAN fehlt",
        "core.ibanInvalid": "Ungültige IBAN: {iban}",
        "core.bicInvalidDerived":
            "Ungültige BIC – stattdessen wird die aus der IBAN abgeleitete BIC verwendet (angegeben war: {bic})",
        "core.amountPrefix": "Betrag: {message}",
        "core.descriptionTruncated":
            "Verwendungszweck wurde auf {max} Zeichen gekürzt",
        "core.descriptionEmpty":
            "Verwendungszweck war leer – es wurde „{fallback}“ eingesetzt",
        "core.fallbackDescription": "Zahlung",
        "core.dateInvalid": "Ungültiges Ausführungsdatum.",
        "core.datePast":
            "Das Ausführungsdatum darf nicht in der Vergangenheit liegen.",
        "core.dateFuture":
            "Das Ausführungsdatum darf höchstens {days} Tage in der Zukunft liegen.",

        "iban.invalid": "Ungültige IBAN",
        "iban.length": "Ungültige IBAN-Länge",
        "iban.format": "Ungültiges IBAN-Format",
        "iban.checksum": "Ungültige IBAN-Prüfziffer",
        "iban.unknownCountry": "Unbekanntes IBAN-Land: {country}",
        "bic.invalid": "Ungültige BIC",
        "bic.unknownCountry": "Unbekanntes BIC-Land",

        "xlsx.invalidZip":
            "Die Datei konnte nicht gelesen werden. Bitte eine gültige .xlsx- oder .ods-Datei auswählen.",
        "xlsx.tooLarge":
            "Die Datei ist zu groß oder manipuliert (entpackte Daten zu groß).",
        "xlsx.entryTooLarge": "Die Datei enthält zu große Einträge.",
        "xlsx.unreadable": "Die Tabelle konnte nicht gelesen werden.",
        "xlsx.tooManyRows": "Maximal {max} Zeilen werden unterstützt.",
        "xlsx.tooManyColumns": "Maximal {max} Spalten werden unterstützt.",
        "xlsx.unnamedColumn": "Unbenannt: {index}",

        "sepa.noPayments": "Keine gültigen Zahlungen vorhanden.",
        "sepa.senderNameEmpty":
            "Der Name des Überweisenden enthält keine exportierbaren Zeichen.",
        "sepa.recipientNameEmpty":
            "Ein Empfängername enthält keine exportierbaren Zeichen.",
        "sepa.descriptionEmpty":
            "Ein Verwendungszweck enthält keine exportierbaren Zeichen.",
        "sepa.xmlMalformed":
            "Das erzeugte SEPA-XML ist fehlerhaft und wurde nicht heruntergeladen.",

        "data.loadFailed": "Referenzdaten konnten nicht geladen werden.",
        "data.loadFailedNamed":
            "Referenzdaten konnten nicht geladen werden ({name}).",
    },
};

function formatTemplate(template, vars) {
    return String(template).replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
    );
}

function lookup(dict, key, vars) {
    const entry = dict[key];
    if (entry === undefined) {
        return undefined;
    }
    if (typeof entry === "string") {
        return formatTemplate(entry, vars);
    }
    if (entry && typeof entry === "object") {
        const form = vars.count === 1 ? entry.one : entry.other;
        return formatTemplate(form ?? entry.other, vars);
    }
    return undefined;
}

/**
 * Ermittelt die Sprache aus den Browsereinstellungen. Reihenfolge der
 * bevorzugten Sprachen wird beachtet; nicht unterstützte Sprachen werden
 * übersprungen, Fallback ist Englisch.
 */
export function detectLocale(navigatorLike = globalThis.navigator) {
    if (!navigatorLike) {
        return DEFAULT_LOCALE;
    }
    const candidates = Array.isArray(navigatorLike.languages) && navigatorLike.languages.length > 0
        ? navigatorLike.languages
        : [navigatorLike.language];
    for (const candidate of candidates) {
        if (typeof candidate !== "string") {
            continue;
        }
        const code = candidate.trim().toLowerCase().split("-")[0];
        if (SUPPORTED_LOCALES.includes(code)) {
            return code;
        }
    }
    return DEFAULT_LOCALE;
}

export function createTranslator(locale) {
    const normalized = SUPPORTED_LOCALES.includes(locale) ? locale : DEFAULT_LOCALE;
    const dict = MESSAGES[normalized];
    const fallback = MESSAGES[DEFAULT_LOCALE];
    return function translate(key, vars = {}) {
        let result = lookup(dict, key, vars);
        if (result === undefined) {
            result = lookup(fallback, key, vars);
        }
        return result === undefined ? key : result;
    };
}

let currentLocale = DEFAULT_LOCALE;
let translate = createTranslator(currentLocale);

export function setLocale(locale) {
    currentLocale = SUPPORTED_LOCALES.includes(locale) ? locale : DEFAULT_LOCALE;
    translate = createTranslator(currentLocale);
    return currentLocale;
}

export function getLocale() {
    return currentLocale;
}

export function t(key, vars = {}) {
    return translate(key, vars);
}
