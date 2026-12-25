"""Tests der Zeilen-Validierung und des Excel-Roundtrips.

Die Testdaten werden direkt im Test erzeugt – es hängt an keiner
externen (gitignorierten) Datei.
"""
import datetime
import io

import pandas as pd
import pytest

from xls2sepaxml.web import build_payments

VALID_IBAN_DE = "DE14621656389698315367"
VALID_IBAN_NL = "NL46HWQO9773240303"
VALID_IBAN_GB = "GB33BUKB20201555555555"

MAPPING = {
    "name": "Recipient",
    "iban": "IBAN",
    "bic": "BIC",
    "amount": "Amount",
    "description": "Purpose",
}


def make_df(rows=None):
    if rows is None:
        rows = [
            {"Recipient": "Max Mustermann", "IBAN": VALID_IBAN_DE, "BIC": "", "Amount": "1.234,56", "Purpose": "Miete Dezember"},
            {"Recipient": "Sanne de Vries", "IBAN": VALID_IBAN_NL, "BIC": "", "Amount": "20,00", "Purpose": "Essen"},
            {"Recipient": "John Smith", "IBAN": VALID_IBAN_GB, "BIC": "BARCGB22", "Amount": "1.000", "Purpose": "Rechnung 2026-01"},
        ]
    return pd.DataFrame(rows)


def test_valid_rows_processed():
    df = make_df()
    payments, errors, warnings, total = build_payments(df, MAPPING, datetime.date.today())
    assert errors == []
    assert len(payments) == 3
    assert total == 123456 + 2000 + 100000
    assert all(p["amount"] > 0 for p in payments)


def test_excel_roundtrip():
    df = make_df()
    buf = io.BytesIO()
    df.to_excel(buf, index=False, engine="openpyxl")
    buf.seek(0)
    df2 = pd.read_excel(buf, engine="openpyxl")
    payments, errors, _, total = build_payments(df2, MAPPING, datetime.date.today())
    assert errors == []
    assert len(payments) == 3
    assert total == 123456 + 2000 + 100000


def test_invalid_rows_are_reported_not_dropped_silently():
    rows = [
        {"Recipient": "", "IBAN": VALID_IBAN_DE, "BIC": "", "Amount": "10", "Purpose": "x"},          # Name fehlt
        {"Recipient": "A", "IBAN": "DE00", "BIC": "", "Amount": "10", "Purpose": "x"},               # IBAN ungültig
        {"Recipient": "A", "IBAN": VALID_IBAN_DE, "BIC": "", "Amount": "-5", "Purpose": "x"},        # Betrag negativ
        {"Recipient": "A", "IBAN": VALID_IBAN_DE, "BIC": "FALSCH", "Amount": "10", "Purpose": "x"},  # BIC ungültig -> nur Warnung
        {"Recipient": "A", "IBAN": VALID_IBAN_DE, "BIC": "", "Amount": "10,9999", "Purpose": "x"},    # >2 Nachkommastellen
    ]
    df = pd.DataFrame(rows)
    payments, errors, warnings, total = build_payments(df, MAPPING, datetime.date.today())
    # Die Zeile mit falscher BIC ist gültig (BIC wird aus der IBAN abgeleitet)
    assert len(payments) == 1
    assert payments[0]["IBAN"] == VALID_IBAN_DE
    assert len(errors) == len(rows) - 1
    # Ungültige BIC erzeugt eine Warnung, keinen Fehler
    assert any("BIC" in w["message"] for w in warnings)
    assert total == 1000
    # Jede Fehlermeldung nennt die Excel-Zeile (Header = Zeile 1)
    assert [e["row"] for e in errors] == [2, 3, 4, 6]


def test_invalid_bic_is_only_a_warning():
    rows = [
        {"Recipient": "A", "IBAN": VALID_IBAN_NL, "BIC": "NICHT-EINE-BIC", "Amount": "10", "Purpose": "x"},
    ]
    df = pd.DataFrame(rows)
    payments, errors, warnings, total = build_payments(df, MAPPING, datetime.date.today())
    assert errors == []
    assert len(payments) == 1
    assert any("BIC" in w["message"] for w in warnings)
    # Wenn aus der IBAN keine BIC ableitbar ist, bleibt sie leer (für SEPA
    # optional) – entscheidend ist nur, dass die Zeile NICHT fehlerhaft ist.
    assert payments[0]["IBAN"] == VALID_IBAN_NL


def test_truncation_produces_warnings():
    rows = [
        {
            "Recipient": "R" * 80,
            "IBAN": VALID_IBAN_DE,
            "BIC": "",
            "Amount": "10",
            "Purpose": "Z" * 200,
        },
    ]
    df = pd.DataFrame(rows)
    payments, errors, warnings, total = build_payments(df, MAPPING, datetime.date.today())
    assert errors == []
    assert len(payments) == 1
    assert len(payments[0]["name"]) == 70
    assert len(payments[0]["description"]) == 140
    assert len(warnings) == 2


def test_mixed_valid_invalid_rows():
    rows = [
        {"Recipient": "Gültig", "IBAN": VALID_IBAN_DE, "BIC": "", "Amount": "10", "Purpose": "x"},
        {"Recipient": "Falsch", "IBAN": "DE00", "BIC": "", "Amount": "10", "Purpose": "y"},
    ]
    df = pd.DataFrame(rows)
    payments, errors, _, total = build_payments(df, MAPPING, datetime.date.today())
    assert len(payments) == 1
    assert len(errors) == 1
    assert total == 1000


def test_control_characters_are_stripped():
    # Regression: Steuerzeichen (z. B. 0x07 aus Excel) führen zu
    # XMLResourceParseError beim Export -> bisher 500.
    rows = [
        {"Recipient": "Eva\x07 Beispiel", "IBAN": VALID_IBAN_DE, "BIC": "",
         "Amount": "10", "Purpose": "Zeile1\x0bZeile2"},
    ]
    df = pd.DataFrame(rows)
    payments, errors, _, total = build_payments(df, MAPPING, datetime.date.today())
    assert errors == []
    assert payments[0]["name"] == "Eva Beispiel"
    assert "\x07" not in payments[0]["description"]
    assert "\x0b" not in payments[0]["description"]


def test_empty_description_gets_fallback():
    # Regression: leerer <Ustrd> verletzt das SEPA-XSD (minLength 1)
    # -> ValidationError beim Export -> bisher 500.
    rows = [
        {"Recipient": "Eva", "IBAN": VALID_IBAN_DE, "BIC": "", "Amount": "10", "Purpose": ""},
    ]
    df = pd.DataFrame(rows)
    payments, errors, warnings, total = build_payments(df, MAPPING, datetime.date.today())
    assert errors == []
    assert payments[0]["description"] == "Zahlung"
    assert any("Verwendungszweck" in w["message"] for w in warnings)