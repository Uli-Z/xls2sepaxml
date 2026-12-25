/*
 * xls2sepaxml – Tabellen-Editor für Schritt 3 (Vorschau & Korrekturen).
 *
 * Reines Vanilla-JS ohne Abhängigkeiten. Editiert die Zellwerte im Modell
 * (pandas "split"-Orient) und schreibt sie vor dem Absenden in die
 * versteckten df_json-Felder, damit die Server-Validierung die
 * Korrekturen sieht. Es wird NIEMALS innerHTML mit Dateiinhalten gesetzt
 * (XSS-Schutz) – nur textContent/Property-Zuweisungen.
 */
(function () {
    "use strict";

    var root = document.getElementById("editor-root");
    if (!root) { return; }

    var model;
    try {
        model = JSON.parse(root.getAttribute("data-editor"));
    } catch (e) {
        root.textContent = "Die Tabellendaten konnten nicht gelesen werden.";
        return;
    }

    var columns = model.columns || [];
    var data = model.data || [];
    var issues = model.issues || {}; // Excel-Zeile (als String) -> {errors, warnings}

    var editedRows = {};  // Datenindex -> true (in dieser Sitzung geändert)
    var CHUNK = 500;      // Zeilen pro Render-Schritt (hält das DOM bei 10k Zeilen schlank)
    var renderedIndex = 0;

    // ---------- Hilfsfunktionen ----------

    function excelRow(i) { return i + 2; } // Header = Zeile 1

    function issueFor(i) {
        return issues[String(excelRow(i))] || null;
    }

    function rowClass(i) {
        var iss = issueFor(i);
        var cls = [];
        if (editedRows[i]) { cls.push("row-edited"); }
        if (iss && iss.errors.length) { cls.push("row-error"); }
        else if (iss && iss.warnings.length) { cls.push("row-warning"); }
        return cls.join(" ");
    }

    function statusText(i) {
        var iss = issueFor(i);
        if (iss && iss.errors.length) { return "✖ " + iss.errors.join(" · "); }
        if (iss && iss.warnings.length) { return "⚠ " + iss.warnings.join(" · "); }
        return "✓";
    }

    function cellText(v) {
        if (v === null || v === undefined) { return ""; }
        if (typeof v === "number") {
            // Float-Artefakte wie 0.30000000000000004 vermeiden
            return String(Math.round(v * 1e10) / 1e10);
        }
        return String(v);
    }

    // ---------- Tabelle bauen ----------

    var table = document.createElement("table");
    table.className = "table editor-table";

    var thead = document.createElement("thead");
    var headRow = document.createElement("tr");
    ["Zeile", "Status"].concat(columns).forEach(function (label) {
        var th = document.createElement("th");
        th.textContent = label;
        headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = document.createElement("tbody");
    table.appendChild(tbody);
    root.appendChild(table);

    function buildRow(i) {
        var tr = document.createElement("tr");
        tr.className = rowClass(i);
        tr.dataset.idx = i;

        var tdRow = document.createElement("td");
        tdRow.className = "cell-rownum";
        tdRow.textContent = editedRows[i] ? excelRow(i) + " *" : String(excelRow(i));
        tr.appendChild(tdRow);

        var tdStatus = document.createElement("td");
        tdStatus.className = "cell-status";
        tdStatus.textContent = statusText(i);
        tdStatus.title = statusText(i);
        tr.appendChild(tdStatus);

        data[i].forEach(function (value, j) {
            var td = document.createElement("td");
            td.className = "cell-editable";
            td.textContent = cellText(value);
            td.dataset.col = j;
            td.title = "Klicken zum Bearbeiten";
            tr.appendChild(td);
        });
        return tr;
    }

    function refreshRow(tr) {
        var i = parseInt(tr.dataset.idx, 10);
        tr.className = rowClass(i);
        tr.children[0].textContent = editedRows[i] ? excelRow(i) + " *" : String(excelRow(i));
        tr.children[1].textContent = statusText(i);
        tr.children[1].title = statusText(i);
    }

    // ---------- Suche / Filter ----------

    var searchInput = document.getElementById("editor-search");
    var onlyProblems = document.getElementById("editor-only-problems");

    function matchesFilter(i) {
        if (onlyProblems && onlyProblems.checked) {
            var iss = issueFor(i);
            if (!iss || (!iss.errors.length && !iss.warnings.length)) { return false; }
        }
        var q = ((searchInput && searchInput.value) || "").trim().toLowerCase();
        if (!q) { return true; }
        var row = data[i];
        for (var j = 0; j < row.length; j++) {
            if (cellText(row[j]).toLowerCase().indexOf(q) !== -1) { return true; }
        }
        return false;
    }

    function renderChunk() {
        var frag = document.createDocumentFragment();
        var end = Math.min(renderedIndex + CHUNK, data.length);
        for (; renderedIndex < end; renderedIndex++) {
            if (matchesFilter(renderedIndex)) { frag.appendChild(buildRow(renderedIndex)); }
        }
        tbody.appendChild(frag);
        updateCount();
        moreBtn.hidden = renderedIndex >= data.length;
    }

    function refilter() {
        tbody.textContent = "";
        renderedIndex = 0;
        renderChunk();
    }

    function updateCount() {
        var el = document.getElementById("editor-count");
        if (!el) { return; }
        el.textContent = tbody.rows.length + " von " + data.length + " Zeile(n) sichtbar";
    }

    var moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.id = "editor-more";
    moreBtn.className = "btn btn-secondary editor-more";
    moreBtn.textContent = "Mehr Zeilen laden";
    moreBtn.hidden = true;
    moreBtn.addEventListener("click", renderChunk);
    root.parentNode.insertBefore(moreBtn, root.nextSibling);

    if (searchInput) { searchInput.addEventListener("input", refilter); }
    if (onlyProblems) { onlyProblems.addEventListener("change", refilter); }

    // ---------- Zell-Bearbeitung (Klick → Input; Enter/Blur = übernehmen, Esc = verwerfen) ----------

    tbody.addEventListener("click", function (ev) {
        var td = ev.target.closest ? ev.target.closest("td.cell-editable") : null;
        if (td && !td.dataset.editing) { startEdit(td); }
    });

    function startEdit(td) {
        var tr = td.parentElement;
        var i = parseInt(tr.dataset.idx, 10);
        var j = parseInt(td.dataset.col, 10);
        td.dataset.editing = "1";

        var input = document.createElement("input");
        input.type = "text";
        input.className = "input cell-input";
        input.value = cellText(data[i][j]);
        td.textContent = "";
        td.appendChild(input);
        input.focus();
        input.select();

        function finish() {
            delete td.dataset.editing;
            td.textContent = cellText(data[i][j]);
            refreshRow(tr);
            syncHiddenFields();
            updateCount();
        }

        function commit() {
            var oldValue = data[i][j];
            var raw = input.value.trim();
            var newValue = raw;
            // Ursprünglich numerische Zellen numerisch halten, wenn parsebar
            if (typeof oldValue === "number" && raw !== "") {
                var n = Number(raw.replace(",", "."));
                if (!isNaN(n)) { newValue = n; }
            }
            data[i][j] = newValue;
            if (String(newValue) !== String(oldValue)) { editedRows[i] = true; }
            finish();
        }

        input.addEventListener("keydown", function (ev) {
            if (ev.key === "Enter") { ev.preventDefault(); commit(); }
            if (ev.key === "Escape") { ev.preventDefault(); finish(); }
        });
        input.addEventListener("blur", commit);
    }

    // ---------- Sync in die versteckten Formularfelder ----------

    function syncHiddenFields() {
        var payload = JSON.stringify({
            columns: columns,
            index: model.index || data.map(function (_, i) { return i; }),
            data: data,
        });
        var recheck = document.getElementById("recheck-df-json");
        var generate = document.getElementById("generate-df-json");
        if (recheck) { recheck.value = payload; }
        if (generate) { generate.value = payload; }
    }

    // ---------- Init ----------

    syncHiddenFields();
    renderChunk();

    // Bei großen Tabellen automatisch nachladen, wenn ans Seitenende gescrollt wird
    window.addEventListener("scroll", function () {
        if (renderedIndex >= data.length) { return; }
        if (window.innerHeight + window.scrollY > document.body.offsetHeight - 800) {
            renderChunk();
        }
    });
})();