import test from "node:test";
import assert from "node:assert/strict";

import {
    STATE_MAX_ENTRIES,
    STATE_MAX_ITEM_BYTES,
    STATE_MAX_TOTAL_BYTES,
    STATE_TTL_MS,
    StateStore,
} from "../../docs/js/state-store.js";

function makeClock(start = 1000) {
    const clock = () => clock.now;
    clock.now = start;
    return clock;
}

test("Standardgrenzen entsprechen der Python-Version", () => {
    assert.equal(STATE_TTL_MS, 30 * 60 * 1000);
    assert.equal(STATE_MAX_ENTRIES, 32);
    assert.equal(STATE_MAX_ITEM_BYTES, 32 * 1024 * 1024);
    assert.equal(STATE_MAX_TOTAL_BYTES, 64 * 1024 * 1024);
});

test("put/get und Stage-Prüfung", () => {
    const store = new StateStore({ clock: makeClock() });
    const token = store.put("mapping", { columns: ["A"], data: [["x"]] });
    assert.ok(token);
    const entry = store.get(token, "mapping");
    assert.deepEqual(entry.df, { columns: ["A"], data: [["x"]] });
    assert.equal(store.get(token, "preview"), null);
    assert.equal(store.get("", "mapping"), null);
    assert.equal(store.get("gibt-es-nicht", "mapping"), null);
});

test("TTL läuft ab und wird bei Nutzung verlängert", () => {
    const clock = makeClock();
    const store = new StateStore({ ttlMs: 10000, clock });
    const token = store.put("preview", { a: 1 });
    clock.now += 9000;
    assert.ok(store.get(token, "preview"));
    clock.now += 9000;
    assert.ok(store.get(token, "preview"));
    clock.now += 10001;
    assert.equal(store.get(token, "preview"), null);
    assert.equal(store.size, 0);
});

test("LRU-Verdrängung nach Anzahl", () => {
    const store = new StateStore({
        ttlMs: 100000,
        maxEntries: 2,
        clock: makeClock(),
    });
    const a = store.put("mapping", { id: "a" });
    const b = store.put("mapping", { id: "b" });
    assert.ok(store.get(a, "mapping")); // a ist jetzt zuletzt genutzt
    const c = store.put("mapping", { id: "c" });
    assert.ok(store.get(a, "mapping"));
    assert.equal(store.get(b, "mapping"), null);
    assert.ok(store.get(c, "mapping"));
    assert.equal(store.size, 2);
});

test("zu großer Eintrag wird abgelehnt", () => {
    const store = new StateStore({
        maxItemBytes: 100,
        maxTotalBytes: 1000,
        clock: makeClock(),
    });
    assert.equal(store.put("preview", { payload: "x".repeat(500) }), null);
    assert.equal(store.size, 0);
});

test("Gesamtspeicher verdrängt älteste Einträge", () => {
    const store = new StateStore({
        maxItemBytes: 1000,
        maxTotalBytes: 900,
        clock: makeClock(),
    });
    const tok1 = store.put("preview", { payload: "x".repeat(300) });
    const tok2 = store.put("preview", { payload: "y".repeat(300) });
    assert.ok(tok1 && tok2);
    assert.equal(store.size, 2);
    const tok3 = store.put("preview", { payload: "z".repeat(300) });
    assert.ok(tok3);
    assert.equal(store.size, 2);
    assert.equal(store.get(tok1, "preview"), null);
    assert.ok(store.get(tok2, "preview"));
    assert.ok(store.get(tok3, "preview"));
});

test("Fehler-Einträge, clear und eindeutige Tokens", () => {
    const store = new StateStore({ clock: makeClock() });
    const token = store.put("error", null, {
        message: "kaputt",
        status: 413,
    });
    const entry = store.get(token, "error");
    assert.equal(entry.message, "kaputt");
    assert.equal(entry.status, 413);

    const tokens = new Set();
    for (let i = 0; i < 20; i++) {
        tokens.add(store.put("preview", { i }));
    }
    assert.equal(tokens.size, 20);
    assert.ok(!tokens.has(""));

    store.clear();
    assert.equal(store.size, 0);
});

test("abgelaufene Einträge werden beim Put bereinigt", () => {
    const clock = makeClock();
    const store = new StateStore({ ttlMs: 100, clock });
    const old = store.put("mapping", { id: 1 });
    clock.now += 200;
    const fresh = store.put("mapping", { id: 2 });
    assert.equal(store.get(old, "mapping"), null);
    assert.ok(store.get(fresh, "mapping"));
    assert.equal(store.size, 1);
});
