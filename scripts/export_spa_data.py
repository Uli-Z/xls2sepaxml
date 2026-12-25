#!/usr/bin/env python3
"""Erzeugt die statischen Referenzdaten für die JS-SPA (docs/data/).

Die Daten stammen aus denselben Bibliotheken, die auch die Python-Version
verwendet (schwifty für IBAN-/BIC-Regeln und Bankleitzahlen, pycountry für
ISO-Ländercodes). Dadurch validiert die Browser-Version IBANs/BICs und leitet
BICs aus IBANs genauso ab wie der Flask-Server.

Aufruf:
    .venv/bin/python scripts/export_spa_data.py
"""

import json
from pathlib import Path

import pycountry
from schwifty import registry
from schwifty.domain import canonical_bic, lookup_rank
from schwifty.registry import convert_bban_spec_to_regex

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "data"


def build_iban_specs():
    countries = {}
    for country in registry.get_countries():
        spec = registry.get_iban_spec(country)
        lookup = spec.bic_lookup_components or []
        if not lookup:
            lookup = [component for component in spec.positions if component.value == "bank_code"]
        # Wie schwifty: BIC-Lookup-Schlüssel ist die Verkettung der Bereiche
        # der Lookup-Komponenten innerhalb des BBAN.
        ranges = []
        for component in lookup:
            rng = spec.positions.get(component)
            if rng and not rng.is_empty:
                ranges.append([rng.start, rng.end])
        countries[country] = {
            "length": spec.iban_length,
            "bban": convert_bban_spec_to_regex(spec.bban_spec),
            "lookup": ranges,
        }
    return countries


def build_bic_map():
    result = {}
    total = 0
    for country in registry.get_countries():
        banks = sorted(registry.get_banks_by_country(country), key=lookup_rank)
        mapping = {}
        for bank in banks:
            if not bank.bank_code or not bank.bic:
                continue
            mapping[bank.bank_code] = canonical_bic(bank.bic)
        if mapping:
            result[country] = mapping
            total += len(mapping)
    return result, total


def main():
    OUT.mkdir(parents=True, exist_ok=True)

    iban_specs = build_iban_specs()
    (OUT / "iban-spec.json").write_text(
        json.dumps(iban_specs, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    bic_map, mapping_count = build_bic_map()
    (OUT / "bic-map.json").write_text(
        json.dumps(bic_map, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    country_codes = sorted({country.alpha_2 for country in pycountry.countries} | {"XK"})
    (OUT / "bic-countries.json").write_text(
        json.dumps("".join(country_codes), separators=(",", ":")),
        encoding="utf-8",
    )

    print(
        f"iban-spec.json: {len(iban_specs)} Länder; "
        f"bic-map.json: {len(bic_map)} Länder / {mapping_count} Bankleitzahlen; "
        f"bic-countries.json: {len(country_codes)} Ländercodes"
    )


if __name__ == "__main__":
    main()
