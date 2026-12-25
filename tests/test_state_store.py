"""Unit-Tests für den kurzlebigen In-Memory-State-Store (PRG/Navigation)."""
from xls2sepaxml.web import _StateStore


class FakeClock:
    def __init__(self, now=1000.0):
        self.now = now

    def __call__(self):
        return self.now


def test_put_get_and_stage_mismatch():
    store = _StateStore(clock=FakeClock())
    token = store.put("mapping", "{}")
    assert token
    entry = store.get(token, "mapping")
    assert entry["df_json"] == "{}"
    # Falsche Stage (z. B. Mapping-Token als Preview) wird abgelehnt
    assert store.get(token, "preview") is None
    assert store.get("", "mapping") is None
    assert store.get("gibt-es-nicht", "mapping") is None


def test_ttl_expiry_and_refresh_on_use():
    clock = FakeClock()
    store = _StateStore(ttl_seconds=10, clock=clock)
    token = store.put("preview", "x")
    clock.now += 9
    assert store.get(token, "preview") is not None  # verlängert TTL
    clock.now += 9
    assert store.get(token, "preview") is not None
    clock.now += 11
    assert store.get(token, "preview") is None
    assert len(store) == 0


def test_lru_eviction_by_entries():
    store = _StateStore(ttl_seconds=100, max_entries=2, clock=FakeClock())
    a = store.put("mapping", "a")
    b = store.put("mapping", "b")
    assert store.get(a, "mapping") is not None  # a ist jetzt zuletzt genutzt
    c = store.put("mapping", "c")
    assert store.get(a, "mapping") is not None
    assert store.get(b, "mapping") is None  # b war am längsten ungenutzt
    assert store.get(c, "mapping") is not None
    assert len(store) == 2


def test_item_too_large_rejected():
    store = _StateStore(
        max_item_bytes=100, max_total_bytes=1000, clock=FakeClock()
    )
    assert store.put("preview", "x" * 500) is None
    assert len(store) == 0


def test_total_bytes_evicts_oldest_entries():
    store = _StateStore(
        max_item_bytes=1000, max_total_bytes=1000, clock=FakeClock()
    )
    tok1 = store.put("preview", "x" * 300)
    tok2 = store.put("preview", "y" * 300)
    assert tok1 and tok2
    assert len(store) == 2
    tok3 = store.put("preview", "z" * 300)
    assert tok3
    assert len(store) == 2
    assert store.get(tok1, "preview") is None
    assert store.get(tok2, "preview") is not None
    assert store.get(tok3, "preview") is not None


def test_message_entry_and_clear():
    store = _StateStore(clock=FakeClock())
    token = store.put("error", message="kaputt", status=413)
    entry = store.get(token, "error")
    assert entry["message"] == "kaputt"
    assert entry["status"] == 413
    store.clear()
    assert len(store) == 0


def test_put_returns_unique_tokens():
    store = _StateStore(clock=FakeClock())
    tokens = {store.put("preview", "x") for _ in range(5)}
    assert len(tokens) == 5
    assert "" not in tokens
