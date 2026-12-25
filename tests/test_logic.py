import pytest
from schwifty import IBAN

from xls2sepaxml.web import clean_amount, derive_bic


def test_amount_cleaning():
    assert clean_amount("123,45") == 12345
    assert clean_amount("1.234,56") == 123456
    assert clean_amount("1,234.56") == 123456
    assert clean_amount("12.34") == 1234
    assert clean_amount(" 5 € ") == 500
    assert clean_amount("100") == 10000
    assert clean_amount(1234.56) == 123456
    assert clean_amount(100) == 10000
    # Einzelner Punkt/Komma mit genau 3 Nachfolgestellen = Tausendertrennung
    assert clean_amount("1.234") == 123400
    assert clean_amount("1.234.567,89") == 123456789


@pytest.mark.parametrize(
    "value",
    [
        "", "abc", "0", "0,00", "-5", "-5,00", "1.2345", "12,3456", "1,23,45", None, True, float("nan"),
        # Führende Gruppe > 3 Ziffern + 3 Nachfolgestellen ist nie gültig
        # (würde sonst still 1000-fach interpretationsfähig)
        "1234,567", "1234.567", "12345,678",
        # Nicht-endliche / extrem große Werte
        float("inf"), "9" * 40,
    ],
)
def test_amount_invalid(value):
    with pytest.raises(ValueError):
        clean_amount(value)


def test_derive_bic_from_iban():
    assert isinstance(derive_bic("DE14621656389698315367"), str)
    assert isinstance(derive_bic("NL46HWQO9773240303"), str)


def test_derive_bic_provided():
    assert derive_bic("DE14621656389698315367", "PBNKDEFF") == "PBNKDEFF"


def test_derive_bic_invalid_provided_raises():
    with pytest.raises(ValueError):
        derive_bic("DE14621656389698315367", "NICHT-EINE-BIC")


def test_invalid_iban_error_handling():
    with pytest.raises(Exception):
        IBAN("FR7630006000011234567890101")  # falsche Prüfsumme