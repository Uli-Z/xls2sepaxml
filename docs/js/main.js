/*
 * xls2sepaxml SPA – Router, Ansichten und Ablaufsteuerung.
 *
 * Die gesamte Verarbeitung findet im Browser statt: Die Excel-Datei wird
 * gelesen, im Arbeitsspeicher gehalten und als SEPA-XML heruntergeladen.
 * Es gibt keine Server-Anfragen und keine Persistenz (kein localStorage,
 * sessionStorage oder IndexedDB).
 */

import {
    MAX_UPLOAD_BYTES,
    autoDetectColumns,
    buildPayments,
    buildRowIssues,
    cloneData,
    codePointLength,
    formatCents,
    localDateIso,
    parseExecutionDate,
    xmlSafe,
} from "./core.js";
import { loadReferenceData } from "./data.js";
import { createEditor } from "./editor.js";
import { generateSepaXml } from "./sepa.js";
import { StateStore } from "./state-store.js";
import { parseXlsx } from "./xlsx-parse.js";

const EXPIRED_TOKEN_MESSAGE =
    "Die Sitzung ist abgelaufen oder ungültig. Bitte laden Sie die Datei erneut hoch.";
const ERROR_EXPIRED_MESSAGE =
    "Die Fehlermeldung ist abgelaufen. Bitte erneut versuchen.";
const STATE_TOO_LARGE_MESSAGE =
    "Die Daten sind zu groß für die Zwischenspeicherung. Bitte verkleinern Sie die Datei.";

const store = new StateStore();
let renderSeq = 0;
let activeEditor = null;
let referenceDataPromise = null;

function getReferenceData() {
    if (!referenceDataPromise) {
        referenceDataPromise = loadReferenceData().catch((err) => {
            referenceDataPromise = null;
            throw err;
        });
    }
    return referenceDataPromise;
}

function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (value === null || value === undefined || value === false) {
            continue;
        }
        if (key === "class") {
            node.className = value;
        } else if (key === "text") {
            node.textContent = value;
        } else if (key === "value") {
            node.value = value;
        } else if (key === "checked") {
            node.checked = Boolean(value);
        } else if (key === "disabled") {
            node.disabled = Boolean(value);
        } else if (value === true) {
            node.setAttribute(key, "");
        } else {
            node.setAttribute(key, String(value));
        }
    }
    const items = (Array.isArray(children) ? children : [children]).flat(Infinity);
    for (const child of items) {
        if (child === null || child === undefined || child === false) {
            continue;
        }
        node.appendChild(
            typeof child === "string" ? document.createTextNode(child) : child
        );
    }
    return node;
}

function card(headerClass, heading, step, bodyChildren, headingTag = "h1") {
    const header = el("div", { class: `card-header${headerClass ? " " + headerClass : ""}` }, [
        el(headingTag, { text: heading }),
        step ? el("p", { class: "step", text: step }) : null,
    ]);
    return el("div", { class: "card" }, [
        header,
        el("div", { class: "card-body" }, bodyChildren),
    ]);
}

function setTitle(title) {
    document.title = title;
}

function destroyEditor() {
    if (activeEditor) {
        activeEditor.destroy();
        activeEditor = null;
    }
}

function showErrorView(message, title = "Fehler – SEPA XML Generator") {
    setTitle(title);
    const app = document.getElementById("app");
    app.textContent = "";
    const errorCard = el("div", { class: "card" }, [
        el("div", { class: "card-header" }, [
            el("h1", { text: "Es ist ein Problem aufgetreten" }),
        ]),
        el("div", { class: "card-body" }, [
            el("div", { class: "alert alert-error", text: message }),
            el("a", { href: "#/", class: "btn btn-primary", text: "Zurück zur Startseite" }),
        ]),
    ]);
    app.appendChild(errorCard);
}

function postError(message, status = 400) {
    const token = store.put("error", null, { message, status });
    if (!token) {
        showErrorView(message);
        return;
    }
    navigate(`#/error/${token}`);
}

function navigate(hash, { replace = false } = {}) {
    if (replace) {
        history.replaceState(null, "", hash);
    } else {
        history.pushState(null, "", hash);
    }
    renderRoute();
}

function downloadXml(xml) {
    const blob = new Blob([xml], { type: "application/xml" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "sepa_transfer.xml";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseHash(hash) {
    if (!hash || hash === "#" || hash === "#/") {
        return { name: "home" };
    }
    const match = /^#\/(mapping|preview|error)\/([A-Za-z0-9_-]+)$/.exec(hash);
    if (match) {
        return { name: match[1], token: match[2] };
    }
    if (hash === "#/mapping" || hash === "#/preview" || hash === "#/error") {
        return { name: "home" };
    }
    return { name: "notfound" };
}

function renderUpload(seq) {
    setTitle("Schritt 1: Datei hochladen – SEPA XML Generator");
    const app = document.getElementById("app");
    app.textContent = "";

    const fileInput = el("input", {
        type: "file",
        id: "file",
        name: "file",
        accept: ".xlsx",
        required: true,
    });
    const submitButton = el("button", {
        type: "submit",
        class: "btn btn-primary",
        text: "Hochladen und Spalten zuordnen",
    });
    const form = el("form", { novalidate: true }, [
        el("div", { class: "field" }, [
            el("label", { for: "file", text: "Excel-Datei auswählen (max. 5 MB, max. 10.000 Zeilen)" }),
            fileInput,
        ]),
        submitButton,
    ]);

    form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        if (seq !== renderSeq) {
            return;
        }
        const file = fileInput.files && fileInput.files[0];
        if (!file) {
            postError("Bitte eine Excel-Datei auswählen.");
            return;
        }
        const dotIndex = file.name.lastIndexOf(".");
        const extension = dotIndex > 0 ? file.name.slice(dotIndex).toLowerCase() : "";
        if (extension !== ".xlsx") {
            postError("Nur .xlsx-Dateien werden unterstützt.");
            return;
        }
        if (file.size > MAX_UPLOAD_BYTES) {
            postError(
                "Die Anfrage ist zu groß. Excel-Dateien dürfen maximal 5 MB haben.",
                413
            );
            return;
        }

        submitButton.disabled = true;
        submitButton.textContent = "Datei wird gelesen …";
        let parsed;
        try {
            const buffer = await file.arrayBuffer();
            if (seq !== renderSeq) {
                return;
            }
            if (buffer.byteLength > MAX_UPLOAD_BYTES) {
                postError(
                    "Die Anfrage ist zu groß. Excel-Dateien dürfen maximal 5 MB haben.",
                    413
                );
                return;
            }
            parsed = parseXlsx(buffer, globalThis.XLSX);
        } catch (err) {
            if (seq !== renderSeq) {
                return;
            }
            postError((err && err.message) || "Die Excel-Datei konnte nicht gelesen werden.");
            return;
        }
        if (seq !== renderSeq) {
            return;
        }
        if (!parsed || parsed.data.length === 0) {
            postError("Die Tabelle ist leer.");
            return;
        }
        const token = store.put("mapping", {
            columns: parsed.columns,
            data: parsed.data,
        });
        if (!token) {
            postError(STATE_TOO_LARGE_MESSAGE, 413);
            return;
        }
        navigate(`#/mapping/${token}`);
    });

    const body = [
        el("p", {}, [
            "Laden Sie eine Excel-Datei (",
            el("code", { text: ".xlsx" }),
            ") mit Ihren Überweisungen hoch. Die Datei wird in eine SEPA-XML-Datei für das Online-Banking umgewandelt.",
        ]),
        form,
    ];
    app.appendChild(card("", "Excel zu SEPA XML", "Schritt 1 von 3", body));
}

function fieldLabel(forId, text) {
    return el("label", { for: forId, text });
}

function selectField(id, label, required, options, selected) {
    const select = el("select", {
        id,
        name: id,
        class: "input",
        required: required || false,
    }, [
        el("option", { value: "", text: "-- bitte wählen --" }),
        ...options.map((col) => el("option", {
            value: col,
            text: col,
            selected: col === selected,
        })),
    ]);
    return el("div", { class: "field" }, [
        fieldLabel(id, label + (required ? " *" : "")),
        select,
    ]);
}

async function renderMapping(token, seq) {
    const entry = store.get(token, "mapping");
    if (!entry) {
        showErrorView(EXPIRED_TOKEN_MESSAGE);
        return;
    }

    let ref;
    try {
        ref = await getReferenceData();
    } catch (err) {
        if (seq !== renderSeq) {
            return;
        }
        showErrorView((err && err.message) || "Referenzdaten konnten nicht geladen werden.");
        return;
    }
    if (seq !== renderSeq) {
        return;
    }

    setTitle("Schritt 2: Spalten zuordnen – SEPA XML Generator");
    const app = document.getElementById("app");
    app.textContent = "";

    const columns = entry.df.columns;
    const suggested = autoDetectColumns(columns, entry.df.data);
    const today = localDateIso();
    const maxDateObj = new Date();
    maxDateObj.setDate(maxDateObj.getDate() + 366);
    const maxDate = localDateIso(maxDateObj);

    const mappingFields = [];
    const fields = [
        ["mapping_name", "Empfängername", true, "name"],
        ["mapping_iban", "IBAN", true, "iban"],
        ["mapping_bic", "BIC (optional)", false, "bic"],
        ["mapping_amount", "Betrag", true, "amount"],
        ["mapping_description", "Verwendungszweck", true, "description"],
    ];
    for (const [id, label, required, key] of fields) {
        mappingFields.push(
            selectField(id, label, required, columns, suggested[key])
        );
    }

    const senderName = el("input", {
        type: "text",
        id: "sender_name",
        name: "sender_name",
        class: "input",
        required: true,
        maxlength: "70",
        placeholder: "z. B. Max Mustermann",
    });
    const senderIban = el("input", {
        type: "text",
        id: "sender_iban",
        name: "sender_iban",
        class: "input",
        required: true,
        placeholder: "DE…",
    });
    const senderBic = el("input", {
        type: "text",
        id: "sender_bic",
        name: "sender_bic",
        class: "input",
        required: true,
        placeholder: "ABCDDEHH…",
    });
    const executionDate = el("input", {
        type: "date",
        id: "execution_date",
        name: "execution_date",
        class: "input",
        value: today,
        min: today,
        max: maxDate,
    });

    const submitButton = el("button", {
        type: "submit",
        class: "btn btn-success",
        text: "Vorschau erstellen",
    });

    const senderCard = card("", "2. Absenderdaten", null, [
        el("div", { class: "field" }, [
            fieldLabel("sender_name", "Name des Überweisers *"),
            senderName,
        ]),
        el("div", { class: "field" }, [
            fieldLabel("sender_iban", "IBAN des Überweisers *"),
            senderIban,
        ]),
        el("div", { class: "field" }, [
            fieldLabel("sender_bic", "BIC des Überweisers *"),
            senderBic,
        ]),
        el("div", { class: "field" }, [
            fieldLabel("execution_date", "Ausführungsdatum"),
            executionDate,
            el("small", { text: "Standard: heute. Keine Datumsangabe in der Vergangenheit." }),
        ]),
        el("div", { class: "actions" }, [
            submitButton,
            el("a", { href: "#/", class: "btn btn-secondary", text: "Abbrechen / Neue Datei" }),
        ]),
    ], "h2");

    const mappingCard = card(
        "",
        "1. Spalten zuordnen",
        "Schritt 2 von 3",
        mappingFields,
        "h2"
    );
    const form = el("form", { novalidate: true }, [
        el("div", { class: "columns" }, [mappingCard, senderCard]),
    ]);

    form.addEventListener("submit", (ev) => {
        ev.preventDefault();

        const mapping = {
            name: document.getElementById("mapping_name").value,
            iban: document.getElementById("mapping_iban").value,
            bic: document.getElementById("mapping_bic").value,
            amount: document.getElementById("mapping_amount").value,
            description: document.getElementById("mapping_description").value,
        };
        const requiredMissing = [];
        for (const [key, label] of [
            ["name", "Empfängername"],
            ["iban", "IBAN"],
            ["amount", "Betrag"],
            ["description", "Verwendungszweck"],
        ]) {
            if (!mapping[key]) {
                requiredMissing.push(label);
            }
        }
        if (requiredMissing.length > 0) {
            postError("Bitte diese Spalten zuordnen: " + requiredMissing.join(", ") + ".");
            return;
        }
        const unknown = Object.values(mapping).filter(
            (col) => col && !entry.df.columns.includes(col)
        );
        if (unknown.length > 0) {
            postError("Unbekannte Spaltenauswahl: " + unknown.join(", "));
            return;
        }

        const senderInfo = {
            name: xmlSafe(senderName.value.trim()),
            iban: "",
            bic: "",
            execution_date: executionDate.value,
        };
        if (!senderInfo.name) {
            postError("Bitte den Namen des Überweisers angeben.");
            return;
        }
        if (codePointLength(senderInfo.name) > 70) {
            postError("Der Name des Überweisers darf maximal 70 Zeichen lang sein.");
            return;
        }
        try {
            senderInfo.iban = ref.tools.validateIban(senderIban.value.trim()).compact;
        } catch (_e) {
            postError("Die Absender-IBAN ist ungültig.");
            return;
        }
        try {
            senderInfo.bic = ref.tools.validateBic(senderBic.value.trim());
        } catch (_e) {
            postError("Die Absender-BIC ist ungültig.");
            return;
        }
        try {
            parseExecutionDate(senderInfo.execution_date);
        } catch (err) {
            postError(err.message);
            return;
        }

        const newToken = store.put("preview", entry.df, {
            mapping,
            sender: senderInfo,
        });
        if (!newToken) {
            postError(STATE_TOO_LARGE_MESSAGE, 413);
            return;
        }
        navigate(`#/preview/${newToken}`);
    });

    app.appendChild(form);
}

function renderPreview(token, seq) {
    const entry = store.get(token, "preview");
    if (!entry) {
        showErrorView(EXPIRED_TOKEN_MESSAGE);
        return;
    }
    const refPromise = getReferenceData();
    refPromise.then((ref) => {
        if (seq !== renderSeq) {
            return;
        }
        drawPreview(entry, ref);
    }).catch((err) => {
        if (seq !== renderSeq) {
            return;
        }
        showErrorView((err && err.message) || "Referenzdaten konnten nicht geladen werden.");
    });
}

function drawPreview(entry, ref) {
    let executionDate;
    try {
        executionDate = parseExecutionDate(entry.sender.execution_date);
    } catch (err) {
        showErrorView(err.message);
        return;
    }

    const columns = entry.df.columns;
    const workingData = cloneData(entry.df.data);
    const result = buildPayments(workingData, entry.mapping, executionDate, {
        ...ref.tools,
        columnIndex: new Map(columns.map((col, idx) => [col, idx])),
    });
    const issues = buildRowIssues(result.errors, result.warnings);
    const hasErrors = result.errors.length > 0;

    setTitle("Schritt 3: Vorschau & Korrekturen – SEPA XML Generator");
    const app = document.getElementById("app");
    app.textContent = "";

    const summary = el("p", {}, [
        `${entry.df.data.length} Zeile(n) gelesen: `,
        el("strong", { text: `${result.payments.length} gültig` }),
        result.errors.length > 0
            ? [", ", el("strong", { class: "error", text: `${result.errors.length} fehlerhaft` })]
            : null,
        result.warnings.length > 0
            ? [", ", el("strong", { class: "warn", text: `${result.warnings.length} Hinweis(e)` })]
            : null,
        ". Gesamtsumme der gültigen Zeilen: ",
        el("strong", { text: `${formatCents(result.totalCents)} €` }),
    ]);

    const searchInput = el("input", {
        type: "search",
        id: "editor-search",
        class: "input editor-search",
        placeholder: "Suchen (z. B. Name, IBAN) …",
        "aria-label": "Zeilen durchsuchen",
    });
    const onlyProblems = el("input", {
        type: "checkbox",
        id: "editor-only-problems",
    });
    const countElement = el("span", { id: "editor-count", class: "editor-count" });
    const toolbar = el("div", { class: "editor-toolbar" }, [
        searchInput,
        el("label", { class: "checkbox" }, [onlyProblems, " Nur Zeilen mit Fehler/Hinweis"]),
        countElement,
    ]);

    const hint = el("p", {
        class: "hint",
        text: "Zellen per Klick bearbeitbar. Nach Änderungen „Änderungen prüfen“ klicken – " +
            "die Prüfung läuft im Browser; Korrekturen werden erst nach der Prüfung wirksam. " +
            "Hinweis: Eine falsche oder fehlende BIC ist kein Fehler – sie wird aus der IBAN abgeleitet.",
    });

    const editorRoot = el("div", { class: "table-wrap editor-wrap", id: "editor-root" });

    const recheckButton = el("button", {
        type: "button",
        class: "btn btn-primary",
        text: "Änderungen prüfen",
    });
    const generateButton = el("button", {
        type: "button",
        class: "btn btn-success",
        text: "SEPA XML erzeugen und herunterladen",
    });

    const actions = el("div", { class: "actions" }, [
        recheckButton,
        generateButton,
        el("a", { href: "#/", class: "btn btn-secondary", text: "Neue Datei" }),
    ]);

    let skipCheckbox = null;
    if (hasErrors) {
        skipCheckbox = el("input", { type: "checkbox", name: "skip_invalid" });
    }

    const bodyChildren = [
        entry.banner ? el("div", { class: "alert alert-warning", text: entry.banner }) : null,
        summary,
        toolbar,
        hint,
        editorRoot,
        skipCheckbox
            ? el("label", { class: "checkbox" }, [
                skipCheckbox,
                " Ungültige Zeilen überspringen und trotzdem XML erzeugen",
            ])
            : null,
        actions,
    ];

    const previewCard = card(
        "card-header-success",
        "3. Vorschau & Korrekturen",
        "Schritt 3 von 3",
        bodyChildren,
        "h2"
    );
    app.appendChild(previewCard);

    activeEditor = createEditor({
        root: editorRoot,
        columns,
        data: workingData,
        issues,
        searchInput,
        onlyProblems,
        countElement,
    });

    function currentExecutionDate() {
        return parseExecutionDate(entry.sender.execution_date);
    }

    recheckButton.addEventListener("click", () => {
        const data = activeEditor ? activeEditor.getData() : workingData;
        let date;
        try {
            date = currentExecutionDate();
        } catch (err) {
            postError(err.message);
            return;
        }
        const newToken = store.put(
            "preview",
            { columns, data: cloneData(data) },
            { mapping: entry.mapping, sender: entry.sender }
        );
        if (!newToken) {
            postError(STATE_TOO_LARGE_MESSAGE, 413);
            return;
        }
        navigate(`#/preview/${newToken}`);
    });

    generateButton.addEventListener("click", () => {
        const data = activeEditor ? activeEditor.getData() : workingData;
        let date;
        try {
            date = currentExecutionDate();
        } catch (err) {
            postError(err.message);
            return;
        }
        const current = buildPayments(data, entry.mapping, date, {
            ...ref.tools,
            columnIndex: new Map(columns.map((col, idx) => [col, idx])),
        });
        const skipInvalid = Boolean(skipCheckbox && skipCheckbox.checked);
        if (current.errors.length > 0 && !skipInvalid) {
            const banner =
                `${current.errors.length} Zeile(n) sind ungültig und würden übersprungen werden. ` +
                "Bitte korrigieren Sie die Datei oder aktivieren Sie das Häkchen " +
                "„Ungültige Zeilen überspringen“, um trotzdem zu erzeugen.";
            const newToken = store.put(
                "preview",
                { columns, data: cloneData(data) },
                { mapping: entry.mapping, sender: entry.sender, banner }
            );
            if (!newToken) {
                postError(STATE_TOO_LARGE_MESSAGE, 413);
                return;
            }
            navigate(`#/preview/${newToken}`);
            return;
        }
        if (current.payments.length === 0) {
            postError(
                "Keine gültigen Zeilen – es wurde keine XML-Datei erzeugt. " +
                "Bitte korrigieren Sie die hochgeladenen Daten."
            );
            return;
        }
        try {
            const xml = generateSepaXml(entry.sender, current.payments);
            downloadXml(xml);
        } catch (err) {
            const detail = (err && err.message) || "unbekannter Fehler";
            postError(
                "Die SEPA-Datei konnte nicht erzeugt werden: " + detail +
                " Bitte die betroffene Zeile im Editor korrigieren."
            );
        }
    });
}

function renderErrorRoute(token) {
    const entry = store.get(token, "error");
    if (!entry) {
        showErrorView(ERROR_EXPIRED_MESSAGE);
        return;
    }
    showErrorView(entry.message);
}

async function renderRoute() {
    const seq = ++renderSeq;
    destroyEditor();
    const route = parseHash(location.hash);
    if (!location.hash) {
        history.replaceState(null, "", "#/");
    }
    switch (route.name) {
        case "home":
            renderUpload(seq);
            break;
        case "mapping":
            await renderMapping(route.token, seq);
            break;
        case "preview":
            renderPreview(route.token, seq);
            break;
        case "error":
            renderErrorRoute(route.token);
            break;
        default:
            showErrorView("Seite nicht gefunden.");
            break;
    }
}

function init() {
    if (!location.hash || location.hash === "#") {
        history.replaceState(null, "", "#/");
    }
    window.addEventListener("hashchange", () => {
        renderRoute();
    });
    renderRoute();
    // Referenzdaten im Hintergrund vorladen, damit Schritt 3 schnell öffnet.
    getReferenceData().catch(() => {});
}

init();
