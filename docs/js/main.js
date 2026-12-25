/*
 * xls2sepaxml SPA – Router, Ansichten und Ablaufsteuerung.
 *
 * Die gesamte Verarbeitung findet im Browser statt: Die Tabellendatei
 * (.xlsx/.ods) wird gelesen, im Arbeitsspeicher gehalten und als SEPA-XML
 * heruntergeladen.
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
import { detectLocale, setLocale, t } from "./i18n.js";
import { generateSepaXml } from "./sepa.js";
import { StateStore } from "./state-store.js";
import { parseSpreadsheet } from "./spreadsheet-parse.js";

const ALLOWED_UPLOAD_EXTENSIONS = new Set([".xlsx", ".ods"]);

const store = new StateStore();
let renderSeq = 0;
let activeEditor = null;
let referenceDataPromise = null;
let languageSelect = null;
let languageLabel = null;
let languageSwitchDraft = null;
let activePreviewContext = null;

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

function updateChrome(locale) {
    document.documentElement.lang = locale;
    const footerNote = document.getElementById("footer-note");
    if (footerNote) {
        footerNote.textContent = t("common.footer");
    }
    if (languageLabel) {
        languageLabel.textContent = t("language.label");
    }
    if (languageSelect) {
        languageSelect.setAttribute("aria-label", t("language.label"));
        languageSelect.value = locale;
    }
}

function applyMappingDraft(form) {
    if (!languageSwitchDraft) {
        return;
    }
    for (const [id, value] of Object.entries(languageSwitchDraft)) {
        const field = form.querySelector(`#${id}`);
        if (!field || value === undefined || value === null) {
            continue;
        }
        if (field.tagName === "SELECT") {
            const hasOption = Array.from(field.options).some(
                (option) => option.value === value
            );
            if (hasOption) {
                field.value = value;
            }
        } else {
            field.value = value;
        }
    }
    languageSwitchDraft = null;
}

function switchLanguage(requestedLocale) {
    const route = parseHash(location.hash);
    let preservedPreview = null;
    if (route.name === "preview" && activeEditor && activePreviewContext) {
        preservedPreview = {
            entry: activePreviewContext.entry,
            columns: activePreviewContext.columns,
            data: cloneData(activeEditor.getData()),
        };
    } else if (route.name === "mapping") {
        const draft = {};
        for (const id of [
            "mapping_name",
            "mapping_iban",
            "mapping_bic",
            "mapping_amount",
            "mapping_description",
            "sender_name",
            "sender_iban",
            "sender_bic",
            "execution_date",
        ]) {
            const field = document.getElementById(id);
            if (field) {
                draft[id] = field.value;
            }
        }
        languageSwitchDraft = draft;
    } else {
        languageSwitchDraft = null;
    }

    const locale = setLocale(requestedLocale);
    updateChrome(locale);

    if (preservedPreview) {
        const newToken = store.put(
            "preview",
            { columns: preservedPreview.columns, data: preservedPreview.data },
            {
                mapping: preservedPreview.entry.mapping,
                sender: preservedPreview.entry.sender,
                banner: preservedPreview.entry.banner,
            }
        );
        if (newToken) {
            history.replaceState(null, "", `#/preview/${newToken}`);
        }
    }
    renderRoute();
}

function showErrorView(message, title = t("common.errorTitle")) {
    setTitle(title);
    const app = document.getElementById("app");
    app.textContent = "";
    const errorCard = el("div", { class: "card" }, [
        el("div", { class: "card-header" }, [
            el("h1", { text: t("common.errorHeading") }),
        ]),
        el("div", { class: "card-body" }, [
            el("div", { class: "alert alert-error", text: message }),
            el("a", { href: "#/", class: "btn btn-primary", text: t("common.backHome") }),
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
    setTitle(t("title.step1"));
    const app = document.getElementById("app");
    app.textContent = "";

    const fileInput = el("input", {
        type: "file",
        id: "file",
        name: "file",
        accept: ".xlsx,.ods",
        required: true,
    });
    const submitButton = el("button", {
        type: "submit",
        class: "btn btn-primary",
        text: t("upload.submit"),
    });
    const form = el("form", { novalidate: true }, [
        el("div", { class: "field" }, [
            el("label", { for: "file", text: t("upload.fileLabel") }),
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
            postError(t("upload.errorNoFile"));
            return;
        }
        const dotIndex = file.name.lastIndexOf(".");
        const extension = dotIndex > 0 ? file.name.slice(dotIndex).toLowerCase() : "";
        if (!ALLOWED_UPLOAD_EXTENSIONS.has(extension)) {
            postError(t("upload.errorExtension"));
            return;
        }
        if (file.size > MAX_UPLOAD_BYTES) {
            postError(t("upload.errorTooLarge"), 413);
            return;
        }

        submitButton.disabled = true;
        submitButton.textContent = t("upload.reading");
        let buffer;
        try {
            buffer = await file.arrayBuffer();
        } catch (_e) {
            if (seq !== renderSeq) {
                return;
            }
            postError(t("upload.errorUnreadable"));
            return;
        }
        if (seq !== renderSeq) {
            return;
        }
        if (buffer.byteLength > MAX_UPLOAD_BYTES) {
            postError(t("upload.errorTooLarge"), 413);
            return;
        }
        let parsed;
        try {
            parsed = parseSpreadsheet(buffer, globalThis.XLSX);
        } catch (err) {
            if (seq !== renderSeq) {
                return;
            }
            postError((err && err.message) || t("upload.errorUnreadable"));
            return;
        }
        if (seq !== renderSeq) {
            return;
        }
        if (!parsed || parsed.data.length === 0) {
            postError(t("upload.errorEmpty"));
            return;
        }
        const token = store.put("mapping", {
            columns: parsed.columns,
            data: parsed.data,
        });
        if (!token) {
            postError(t("common.stateTooLarge"), 413);
            return;
        }
        navigate(`#/mapping/${token}`);
    });

    const body = [
        el("p", {}, [t("upload.intro")]),
        form,
    ];
    app.appendChild(card("", t("upload.heading"), t("upload.step"), body));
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
        el("option", { value: "", text: t("mapping.selectPlaceholder") }),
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
        showErrorView(t("common.stateExpired"));
        return;
    }

    let ref;
    try {
        ref = await getReferenceData();
    } catch (err) {
        if (seq !== renderSeq) {
            return;
        }
        showErrorView((err && err.message) || t("data.loadFailed"));
        return;
    }
    if (seq !== renderSeq) {
        return;
    }

    setTitle(t("title.step2"));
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
        ["mapping_name", t("mapping.fieldName"), true, "name"],
        ["mapping_iban", t("mapping.fieldIban"), true, "iban"],
        ["mapping_bic", t("mapping.fieldBic"), false, "bic"],
        ["mapping_amount", t("mapping.fieldAmount"), true, "amount"],
        ["mapping_description", t("mapping.fieldDescription"), true, "description"],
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
        placeholder: t("mapping.senderNamePlaceholder"),
    });
    const senderIban = el("input", {
        type: "text",
        id: "sender_iban",
        name: "sender_iban",
        class: "input",
        required: true,
        placeholder: t("mapping.ibanPlaceholder"),
    });
    const senderBic = el("input", {
        type: "text",
        id: "sender_bic",
        name: "sender_bic",
        class: "input",
        required: true,
        placeholder: t("mapping.bicPlaceholder"),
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
        text: t("mapping.submit"),
    });

    const senderCard = card("", t("mapping.senderHeading"), null, [
        el("div", { class: "field" }, [
            fieldLabel("sender_name", t("mapping.senderName")),
            senderName,
        ]),
        el("div", { class: "field" }, [
            fieldLabel("sender_iban", t("mapping.senderIban")),
            senderIban,
        ]),
        el("div", { class: "field" }, [
            fieldLabel("sender_bic", t("mapping.senderBic")),
            senderBic,
        ]),
        el("div", { class: "field" }, [
            fieldLabel("execution_date", t("mapping.executionDate")),
            executionDate,
            el("small", { text: t("mapping.executionDateHint") }),
        ]),
        el("div", { class: "actions" }, [
            submitButton,
            el("a", { href: "#/", class: "btn btn-secondary", text: t("mapping.cancel") }),
        ]),
    ], "h2");

    const mappingCard = card(
        "",
        t("mapping.heading"),
        t("mapping.step"),
        mappingFields,
        "h2"
    );
    const form = el("form", { novalidate: true }, [
        el("div", { class: "columns" }, [mappingCard, senderCard]),
    ]);
    applyMappingDraft(form);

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
            ["name", t("mapping.fieldName")],
            ["iban", t("mapping.fieldIban")],
            ["amount", t("mapping.fieldAmount")],
            ["description", t("mapping.fieldDescription")],
        ]) {
            if (!mapping[key]) {
                requiredMissing.push(label);
            }
        }
        if (requiredMissing.length > 0) {
            postError(t("mapping.errorColumnsMissing", {
                columns: requiredMissing.join(", "),
            }));
            return;
        }
        const unknown = Object.values(mapping).filter(
            (col) => col && !entry.df.columns.includes(col)
        );
        if (unknown.length > 0) {
            postError(t("mapping.errorUnknownColumns", {
                columns: unknown.join(", "),
            }));
            return;
        }

        const senderInfo = {
            name: xmlSafe(senderName.value.trim()),
            iban: "",
            bic: "",
            execution_date: executionDate.value,
        };
        if (!senderInfo.name) {
            postError(t("mapping.errorSenderName"));
            return;
        }
        if (codePointLength(senderInfo.name) > 70) {
            postError(t("mapping.errorSenderNameLength", { max: 70 }));
            return;
        }
        try {
            senderInfo.iban = ref.tools.validateIban(senderIban.value.trim()).compact;
        } catch (_e) {
            postError(t("mapping.errorSenderIban"));
            return;
        }
        try {
            senderInfo.bic = ref.tools.validateBic(senderBic.value.trim());
        } catch (_e) {
            postError(t("mapping.errorSenderBic"));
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
            postError(t("common.stateTooLarge"), 413);
            return;
        }
        navigate(`#/preview/${newToken}`);
    });

    app.appendChild(form);
}

function renderPreview(token, seq) {
    const entry = store.get(token, "preview");
    if (!entry) {
        showErrorView(t("common.stateExpired"));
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
        showErrorView((err && err.message) || t("data.loadFailed"));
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
    activePreviewContext = { entry, columns };
    const result = buildPayments(workingData, entry.mapping, executionDate, {
        ...ref.tools,
        columnIndex: new Map(columns.map((col, idx) => [col, idx])),
    });
    const issues = buildRowIssues(result.errors, result.warnings);
    const hasErrors = result.errors.length > 0;

    setTitle(t("title.step3"));
    const app = document.getElementById("app");
    app.textContent = "";

    const summary = el("p", {}, [
        t("preview.summaryRead", { count: entry.df.data.length }),
        el("strong", {
            text: t("preview.valid", { count: result.payments.length }),
        }),
        result.errors.length > 0
            ? [", ", el("strong", {
                class: "error",
                text: t("preview.invalid", { count: result.errors.length }),
            })]
            : null,
        result.warnings.length > 0
            ? [", ", el("strong", {
                class: "warn",
                text: t("preview.warnings", { count: result.warnings.length }),
            })]
            : null,
        t("preview.summaryTotal"),
        el("strong", { text: `${formatCents(result.totalCents)} €` }),
    ]);

    const searchInput = el("input", {
        type: "search",
        id: "editor-search",
        class: "input editor-search",
        placeholder: t("preview.searchPlaceholder"),
        "aria-label": t("preview.searchAria"),
    });
    const onlyProblems = el("input", {
        type: "checkbox",
        id: "editor-only-problems",
    });
    const countElement = el("span", { id: "editor-count", class: "editor-count" });
    const toolbar = el("div", { class: "editor-toolbar" }, [
        searchInput,
        el("label", { class: "checkbox" }, [onlyProblems, t("preview.onlyProblems")]),
        countElement,
    ]);

    const hint = el("p", {
        class: "hint",
        text: t("preview.hint"),
    });

    const editorRoot = el("div", { class: "table-wrap editor-wrap", id: "editor-root" });

    const recheckButton = el("button", {
        type: "button",
        class: "btn btn-primary",
        text: t("preview.check"),
    });
    const generateButton = el("button", {
        type: "button",
        class: "btn btn-success",
        text: t("preview.generate"),
    });

    const actions = el("div", { class: "actions" }, [
        recheckButton,
        generateButton,
        el("a", { href: "#/", class: "btn btn-secondary", text: t("preview.newFile") }),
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
                t("preview.skipInvalid"),
            ])
            : null,
        actions,
    ];

    const previewCard = card(
        "card-header-success",
        t("preview.heading"),
        t("preview.step"),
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
            postError(t("common.stateTooLarge"), 413);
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
            const banner = t("preview.bannerInvalid", {
                count: current.errors.length,
            });
            const newToken = store.put(
                "preview",
                { columns, data: cloneData(data) },
                { mapping: entry.mapping, sender: entry.sender, banner }
            );
            if (!newToken) {
                postError(t("common.stateTooLarge"), 413);
                return;
            }
            navigate(`#/preview/${newToken}`);
            return;
        }
        if (current.payments.length === 0) {
            postError(t("preview.errorNoValid"));
            return;
        }
        let xml;
        try {
            xml = generateSepaXml(entry.sender, current.payments);
        } catch (err) {
            const detail = (err && err.message) || t("common.unknownError");
            postError(t("preview.errorGenerate", { detail }));
            return;
        }
        try {
            downloadXml(xml);
        } catch (_e) {
            postError(t("preview.errorDownload"));
        }
    });
}

function renderErrorRoute(token) {
    const entry = store.get(token, "error");
    if (!entry) {
        showErrorView(t("common.errorExpired"));
        return;
    }
    showErrorView(entry.message);
}

async function renderRoute() {
    const seq = ++renderSeq;
    destroyEditor();
    activePreviewContext = null;
    const route = parseHash(location.hash);
    if (route.name !== "mapping") {
        languageSwitchDraft = null;
    }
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
            showErrorView(t("common.pageNotFound"));
            break;
    }
}

function init() {
    const locale = setLocale(detectLocale());
    languageSelect = document.getElementById("language-select");
    languageLabel = document.getElementById("language-label");
    if (languageSelect) {
        languageSelect.value = locale;
        languageSelect.addEventListener("change", () => {
            switchLanguage(languageSelect.value);
        });
    }
    updateChrome(locale);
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
