/*
 * Editierbare Vorschautabelle (Schritt 3).
 *
 * Übernommen aus der früheren statischen Version: gestückeltes Rendern (500 Zeilen), Suche,
 * Nur-Probleme-Filter, Klick-zum-Bearbeiten. Es wird niemals innerHTML mit
 * Dateiinhalten gesetzt – nur textContent/Property-Zuweisungen.
 */

import { t } from "./i18n.js";

export function createEditor({
    root,
    columns,
    data,
    issues,
    searchInput,
    onlyProblems,
    countElement,
}) {
    const editedRows = {};
    const CHUNK = 500;
    let renderedIndex = 0;

    function excelRow(i) {
        return i + 2; // Header = Zeile 1
    }

    function issueFor(i) {
        return issues[String(excelRow(i))] || null;
    }

    function rowClass(i) {
        const iss = issueFor(i);
        const cls = [];
        if (editedRows[i]) {
            cls.push("row-edited");
        }
        if (iss && iss.errors && iss.errors.length) {
            cls.push("row-error");
        } else if (iss && iss.warnings && iss.warnings.length) {
            cls.push("row-warning");
        }
        return cls.join(" ");
    }

    function statusText(i) {
        const iss = issueFor(i);
        if (iss && iss.errors && iss.errors.length) {
            return "✖ " + iss.errors.join(" · ");
        }
        if (iss && iss.warnings && iss.warnings.length) {
            return "⚠ " + iss.warnings.join(" · ");
        }
        return "✓";
    }

    function cellText(v) {
        if (v === null || v === undefined) {
            return "";
        }
        if (typeof v === "number") {
            return String(Math.round(v * 1e10) / 1e10);
        }
        return String(v);
    }

    const table = document.createElement("table");
    table.className = "table editor-table";

    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    [t("editor.colRow"), t("editor.colStatus")].concat(columns).forEach((label) => {
        const th = document.createElement("th");
        th.textContent = label;
        headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    table.appendChild(tbody);
    root.appendChild(table);

    const moreButton = document.createElement("button");
    moreButton.type = "button";
    moreButton.className = "btn btn-secondary editor-more";
    moreButton.textContent = t("editor.loadMore");
    moreButton.hidden = true;
    root.parentNode.insertBefore(moreButton, root.nextSibling);

    function buildRow(i) {
        const row = document.createElement("tr");
        row.className = rowClass(i);
        row.dataset.idx = String(i);

        const tdRow = document.createElement("td");
        tdRow.className = "cell-rownum";
        tdRow.textContent = editedRows[i] ? `${excelRow(i)} *` : String(excelRow(i));
        row.appendChild(tdRow);

        const tdStatus = document.createElement("td");
        tdStatus.className = "cell-status";
        tdStatus.textContent = statusText(i);
        tdStatus.title = statusText(i);
        row.appendChild(tdStatus);

        data[i].forEach((value, j) => {
            const td = document.createElement("td");
            td.className = "cell-editable";
            td.textContent = cellText(value);
            td.dataset.col = String(j);
            td.title = t("editor.editHint");
            row.appendChild(td);
        });
        return row;
    }

    function refreshRow(row) {
        const i = Number(row.dataset.idx);
        row.className = rowClass(i);
        row.children[0].textContent = editedRows[i] ? `${excelRow(i)} *` : String(excelRow(i));
        row.children[1].textContent = statusText(i);
        row.children[1].title = statusText(i);
    }

    function matchesFilter(i) {
        if (onlyProblems && onlyProblems.checked) {
            const iss = issueFor(i);
            if (!iss || ((!iss.errors || !iss.errors.length) && (!iss.warnings || !iss.warnings.length))) {
                return false;
            }
        }
        const q = ((searchInput && searchInput.value) || "").trim().toLowerCase();
        if (!q) {
            return true;
        }
        const row = data[i];
        for (let j = 0; j < row.length; j++) {
            if (cellText(row[j]).toLowerCase().includes(q)) {
                return true;
            }
        }
        return false;
    }

    function updateCount() {
        if (countElement) {
            countElement.textContent = t("editor.count", {
                visible: tbody.rows.length,
                total: data.length,
                count: data.length,
            });
        }
    }

    function renderChunk() {
        const frag = document.createDocumentFragment();
        const end = Math.min(renderedIndex + CHUNK, data.length);
        for (; renderedIndex < end; renderedIndex++) {
            if (matchesFilter(renderedIndex)) {
                frag.appendChild(buildRow(renderedIndex));
            }
        }
        tbody.appendChild(frag);
        updateCount();
        moreButton.hidden = renderedIndex >= data.length;
    }

    function refilter() {
        tbody.textContent = "";
        renderedIndex = 0;
        renderChunk();
    }

    moreButton.addEventListener("click", renderChunk);
    if (searchInput) {
        searchInput.addEventListener("input", refilter);
    }
    if (onlyProblems) {
        onlyProblems.addEventListener("change", refilter);
    }

    tbody.addEventListener("click", (ev) => {
        const target = ev.target;
        const td = target && target.closest ? target.closest("td.cell-editable") : null;
        if (td && td.dataset.editing !== "1") {
            startEdit(td);
        }
    });

    function startEdit(td) {
        const row = td.parentElement;
        const i = Number(row.dataset.idx);
        const j = Number(td.dataset.col);
        td.dataset.editing = "1";

        const input = document.createElement("input");
        input.type = "text";
        input.className = "input cell-input";
        input.value = cellText(data[i][j]);
        td.textContent = "";
        td.appendChild(input);
        input.focus();
        input.select();

        let done = false;

        function finish() {
            if (done) {
                return;
            }
            done = true;
            delete td.dataset.editing;
            td.textContent = cellText(data[i][j]);
            refreshRow(row);
            updateCount();
        }

        function commit() {
            if (done) {
                return;
            }
            const oldValue = data[i][j];
            const raw = input.value.trim();
            let newValue = raw;
            // Ursprünglich numerische Zellen numerisch halten, wenn parsebar
            if (typeof oldValue === "number" && raw !== "") {
                const n = Number(raw.replace(",", "."));
                if (!Number.isNaN(n)) {
                    newValue = n;
                }
            }
            data[i][j] = newValue;
            if (String(newValue) !== String(oldValue)) {
                editedRows[i] = true;
            }
            finish();
        }

        input.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter") {
                ev.preventDefault();
                commit();
            } else if (ev.key === "Escape") {
                ev.preventDefault();
                finish();
            }
        });
        input.addEventListener("blur", commit);
    }

    function onScroll() {
        if (renderedIndex >= data.length) {
            return;
        }
        if (window.innerHeight + window.scrollY > document.body.offsetHeight - 800) {
            renderChunk();
        }
    }
    window.addEventListener("scroll", onScroll);

    renderChunk();

    return {
        getData() {
            return data;
        },
        destroy() {
            window.removeEventListener("scroll", onScroll);
            if (moreButton.parentNode) {
                moreButton.parentNode.removeChild(moreButton);
            }
        },
    };
}
