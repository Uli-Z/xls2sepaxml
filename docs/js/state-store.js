/*
 * Kurzlebiger In-Memory-Speicher für die SPA-Navigation.
 *
 * Entspricht _StateStore der früheren Flask-Version: Einträge liegen nur im Arbeitsspeicher
 * (kein localStorage/sessionStorage/IndexedDB), haben eine Inaktivitäts-TTL
 * und eine Größen-/Anzahlbegrenzung mit LRU-Verdrängung. Alte Einträge bleiben
 * gültig, damit der Browser-Vor/Zurück-Verlauf funktioniert.
 */

export const STATE_TTL_MS = 30 * 60 * 1000;
export const STATE_MAX_ENTRIES = 32;
export const STATE_MAX_ITEM_BYTES = 32 * 1024 * 1024;
export const STATE_MAX_TOTAL_BYTES = 64 * 1024 * 1024;

const encoder = new TextEncoder();

function randomToken() {
    const bytes = new Uint8Array(24);
    globalThis.crypto.getRandomValues(bytes);
    let out = "";
    for (const b of bytes) {
        out += b.toString(16).padStart(2, "0");
    }
    return out;
}

function byteSize(value) {
    if (value === null || value === undefined) {
        return 0;
    }
    return encoder.encode(JSON.stringify(value)).length;
}

export class StateStore {
    constructor(options = {}) {
        this.ttlMs = options.ttlMs ?? STATE_TTL_MS;
        this.maxEntries = options.maxEntries ?? STATE_MAX_ENTRIES;
        this.maxItemBytes = options.maxItemBytes ?? STATE_MAX_ITEM_BYTES;
        this.maxTotalBytes = options.maxTotalBytes ?? STATE_MAX_TOTAL_BYTES;
        this.clock = options.clock ?? (() => Date.now());
        this.tokenGenerator = options.tokenGenerator ?? randomToken;
        this.entries = new Map();
        this.totalBytes = 0;
    }

    purgeExpired(now) {
        for (const [token, entry] of this.entries) {
            if (entry.expiresAt <= now) {
                this.entries.delete(token);
                this.totalBytes -= entry.size;
            }
        }
    }

    put(stage, df = null, options = {}) {
        const message = options.message ?? null;
        const size = byteSize(df) + encoder.encode(message || "").length;
        if (size > this.maxItemBytes || size > this.maxTotalBytes) {
            return null;
        }
        const now = this.clock();
        let token = this.tokenGenerator();
        while (this.entries.has(token)) {
            token = this.tokenGenerator();
        }
        const entry = {
            stage,
            df,
            mapping: options.mapping ?? null,
            sender: options.sender ?? null,
            banner: options.banner ?? null,
            message,
            status: options.status ?? 400,
            expiresAt: now + this.ttlMs,
            size,
        };

        this.purgeExpired(now);
        while (
            this.entries.size > 0 &&
            (this.entries.size >= this.maxEntries ||
                this.totalBytes + size > this.maxTotalBytes)
        ) {
            const [oldestToken, oldest] = this.entries.entries().next().value;
            this.entries.delete(oldestToken);
            this.totalBytes -= oldest.size;
        }
        this.entries.set(token, entry);
        this.totalBytes += size;
        return token;
    }

    get(token, stage) {
        if (!token) {
            return null;
        }
        const now = this.clock();
        this.purgeExpired(now);
        const entry = this.entries.get(token);
        if (!entry || entry.stage !== stage) {
            return null;
        }
        entry.expiresAt = now + this.ttlMs;
        this.entries.delete(token);
        this.entries.set(token, entry);
        return entry;
    }

    clear() {
        this.entries.clear();
        this.totalBytes = 0;
    }

    get size() {
        return this.entries.size;
    }
}
