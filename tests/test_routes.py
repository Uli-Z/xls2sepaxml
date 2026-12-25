"""End-to-End-Tests der Flask-Routen mit dem Test-Client."""
import datetime
import io
from urllib.parse import parse_qs, urlparse

import pandas as pd
import pytest

from xls2sepaxml.web import create_app

VALID_IBAN_DE = "DE14621656389698315367"
VALID_IBAN_NL = "NL46HWQO9773240303"

SENDER = {
    "sender_name": "Max Mustermann",
    "sender_iban": VALID_IBAN_DE,
    "sender_bic": "PBNKDEFF",
    "execution_date": "",
}


@pytest.fixture()
def app():
    app = create_app()
    app.config.update(TESTING=True)
    return app


@pytest.fixture()
def client(app):
    return app.test_client()


def xlsx_of(df):
    buf = io.BytesIO()
    df.to_excel(buf, index=False, engine="openpyxl")
    return buf.getvalue()


def default_df():
    return pd.DataFrame([
        {"Recipient": "Max Mustermann", "IBAN": VALID_IBAN_DE, "BIC": "", "Amount": "1.234,56", "Purpose": "Miete"},
        {"Recipient": "Eva Beispiel", "IBAN": VALID_IBAN_NL, "BIC": "", "Amount": "20,00", "Purpose": "Essen"},
    ])


def upload(client, data, filename="test.xlsx", follow_redirects=True):
    return client.post(
        "/upload",
        data={"file": (io.BytesIO(data), filename)},
        content_type="multipart/form-data",
        follow_redirects=follow_redirects,
    )


def df_json_of(df):
    return df.to_json(orient="split", date_format="iso")


def token_of(response):
    """Extrahiert den Token (?t=...) aus einer 303-Redirect-Antwort."""
    location = response.headers.get("Location", "")
    return parse_qs(urlparse(location).query).get("t", [""])[0]


def preview_form(df_json, **overrides):
    form = {
        "mapping_name": "Recipient",
        "mapping_iban": "IBAN",
        "mapping_bic": "BIC",
        "mapping_amount": "Amount",
        "mapping_description": "Purpose",
        "df_json": df_json,
    }
    form.update(SENDER)
    form.update(overrides)
    return form


def post_preview(client, form):
    """POST /preview (Mapping-Formular) mit PRG: prüft 303 und folgt per GET.

    Returns:
        (GET-Antwort der Vorschau, Preview-Token)
    """
    r = client.post("/preview", data=form)
    assert r.status_code == 303, r.status_code
    token = token_of(r)
    assert token
    return client.get(r.headers["Location"]), token


def test_index(client):
    r = client.get("/")
    assert r.status_code == 200
    assert "Excel" in r.get_data(as_text=True)


def test_healthz(client):
    assert client.get("/healthz").status_code == 200


def test_security_headers(client):
    r = client.get("/")
    assert r.headers.get("X-Frame-Options") == "DENY"
    assert "default-src 'self'" in r.headers.get("Content-Security-Policy", "")
    assert r.headers.get("X-Content-Type-Options") == "nosniff"
    # HTML-Seiten: no-cache (Back-Forward-Cache/Vor-Zurück soll funktionieren)
    assert r.headers.get("Cache-Control") == "no-cache"


def test_download_is_no_store(client):
    df = default_df()
    assert upload(client, xlsx_of(df)).status_code == 200
    df_json = df_json_of(df)
    page, token = post_preview(client, preview_form(df_json))
    assert page.status_code == 200
    r = client.post("/generate", data={"df_json": df_json, "token": token},
                    follow_redirects=True)
    assert r.status_code == 200
    assert r.headers.get("Cache-Control") == "no-store"


def test_error_pages_render_not_crash(client):
    # Regression: errorhandler gab vorher ein verschachteltes Tuple zurück
    # -> TypeError statt Fehlerseite.
    r = client.get("/gibt-es-nicht")
    assert r.status_code == 404
    assert b"Seite nicht gefunden" in r.data


def test_generate_with_control_characters_succeeds(client):
    # Regression: Steuerzeichen im Verwendungszweck => XMLResourceParseError
    # => bisher 500. Jetzt werden sie bereinigt und der Export gelingt.
    # (openpyxl verbietet Steuerzeichen in xlsx-Zellen; der Editor-Pfad
    # transportiert sie aber genau so via df_json.)
    df = pd.DataFrame([
        {"Recipient": "Eva Beispiel", "IBAN": VALID_IBAN_DE, "BIC": "",
         "Amount": "10", "Purpose": "x"},
    ])
    assert upload(client, xlsx_of(df)).status_code == 200
    # pandas "split"-JSON: die Datenzeile endet auf den Purpose-Wert
    df_json = df_json_of(df).replace(',"x"]', ',"Zeile1\\u000bZeile2\\u0007"]')
    assert "\\u000b" in df_json
    page, token = post_preview(client, preview_form(df_json))
    assert page.status_code == 200
    r = client.post("/generate", data={"df_json": df_json, "token": token},
                    follow_redirects=True)
    assert r.status_code == 200
    assert b"pain.001.001.03" in r.data


def test_generate_with_empty_purpose_succeeds(client):
    # Regression: leerer Zweck => XSD-Verletzung (minLength 1) => bisher 500.
    df = pd.DataFrame([
        {"Recipient": "Eva", "IBAN": VALID_IBAN_DE, "BIC": "", "Amount": "10", "Purpose": ""},
    ])
    assert upload(client, xlsx_of(df)).status_code == 200
    df_json = df_json_of(df)
    page, token = post_preview(client, preview_form(df_json))
    assert page.status_code == 200
    r = client.post("/generate", data={"df_json": df_json, "token": token},
                    follow_redirects=True)
    assert r.status_code == 200
    assert b"pain.001.001.03" in r.data


def test_generate_without_token_redirects(client):
    r = client.post("/generate", data={"df_json": "{}"})
    assert r.status_code == 303
    assert urlparse(r.headers.get("Location", "")).path == "/"


def test_generate_invalid_token_shows_expiry_message(client):
    r = client.post("/generate", data={"df_json": "{}", "token": "ungueltig"},
                    follow_redirects=True)
    assert r.status_code == 400
    assert "abgelaufen" in r.get_data(as_text=True)


def test_all_rows_invalid_blocked_even_with_skip(client):
    df = pd.DataFrame([
        {"Recipient": "Falsch", "IBAN": "DE00", "BIC": "", "Amount": "10", "Purpose": "x"},
        {"Recipient": "Falsch2", "IBAN": "XX123", "BIC": "", "Amount": "10", "Purpose": "y"},
    ])
    assert upload(client, xlsx_of(df)).status_code == 200
    df_json = df_json_of(df)
    page, token = post_preview(client, preview_form(df_json))
    assert page.status_code == 200
    # Selbst mit ausdrücklichem Häkchen: keine gültigen Zeilen => keine XML
    r = client.post(
        "/generate",
        data={"df_json": df_json, "token": token, "skip_invalid": "on"},
        follow_redirects=True,
    )
    assert r.status_code == 400
    assert "Keine gültigen Zeilen" in r.get_data(as_text=True)


def test_future_execution_date_beyond_limit_rejected(client):
    df = default_df()
    assert upload(client, xlsx_of(df)).status_code == 200
    too_far = (datetime.date.today() + datetime.timedelta(days=400)).isoformat()
    r = client.post(
        "/preview",
        data=preview_form(df_json_of(df), execution_date=too_far),
        follow_redirects=True,
    )
    assert r.status_code == 400
    assert "Zukunft" in r.get_data(as_text=True)


def test_preview_rejects_too_many_rows(client):
    # 10.001 Zeilen überschreiten MAX_ROWS – muss abgewiesen werden,
    # auch wenn das df_json als Formularfeld transmission wird
    df = pd.DataFrame({
        "Recipient": [f"N{name}" for name in range(10_001)],
        "IBAN": [VALID_IBAN_DE] * 10_001,
        "Amount": ["10"] * 10_001,
    })
    r = client.post(
        "/preview",
        data=preview_form(df_json_of(df)),
        follow_redirects=True,
    )
    assert r.status_code == 400
    assert "Zeilen" in r.get_data(as_text=True)


def test_full_flow(client):
    df = default_df()
    r = upload(client, xlsx_of(df))
    assert r.status_code == 200

    df_json = df_json_of(df)
    page, token = post_preview(client, preview_form(df_json))
    assert page.status_code == 200
    text = page.get_data(as_text=True)
    assert "2 gültig" in text
    assert "1254.56" in text  # Gesamtsumme

    r = client.post("/generate", data={"df_json": df_json, "token": token},
                    follow_redirects=True)
    assert r.status_code == 200
    assert r.headers["Content-Type"].startswith("application/xml")
    assert b"pain.001.001.03" in r.data
    assert b"1234.56" in r.data  # Betrag in EUR (Dezimalpunkt im XML)


def test_invalid_rows_block_generation_without_consent(client):
    df = pd.DataFrame([
        {"Recipient": "Gültig", "IBAN": VALID_IBAN_DE, "BIC": "", "Amount": "10", "Purpose": "x"},
        {"Recipient": "Falsch", "IBAN": "DE00", "BIC": "", "Amount": "10", "Purpose": "y"},
    ])
    data = xlsx_of(df)
    assert upload(client, data).status_code == 200

    df_json = df_json_of(df)
    page, token = post_preview(client, preview_form(df_json))
    assert "fehlerhaft" in page.get_data(as_text=True)

    # Ohne Häkchen: 303 auf neue Vorschau (GET) mit Banner
    r = client.post("/generate", data={"df_json": df_json, "token": token})
    assert r.status_code == 303
    banner_token = token_of(r)
    assert banner_token and banner_token != token
    page2 = client.get(r.headers["Location"])
    assert page2.status_code == 200
    assert "überspringen" in page2.get_data(as_text=True).lower()

    # Mit ausdrücklichem Häkchen: XML nur mit der gültigen Zeile
    r = client.post(
        "/generate",
        data={"df_json": df_json, "token": banner_token, "skip_invalid": "on"},
        follow_redirects=True,
    )
    assert r.status_code == 200
    assert b"pain.001.001.03" in r.data


def test_upload_rejects_non_xlsx(client):
    r = upload(client, b"irgendwelche daten", filename="test.xls")
    assert r.status_code == 400
    assert ".xlsx" in r.get_data(as_text=True)


def test_upload_rejects_corrupt_file(client):
    r = upload(client, b"keine gueltige zip datei", filename="test.xlsx")
    assert r.status_code == 400
    assert "lesen" in r.get_data(as_text=True).lower()


def test_upload_too_large(client):
    r = upload(client, b"\x00" * (6 * 1024 * 1024), filename="gross.xlsx")
    assert r.status_code == 413
    assert "zu groß" in r.get_data(as_text=True)


def test_duplicate_columns_get_unique_names(client):
    # pandas benennt doppelte Header beim Einlesen eindeutig um ("Spalte.1")
    df = pd.DataFrame([[1, 2]], columns=["Spalte", "Spalte"])
    r = upload(client, xlsx_of(df))
    assert r.status_code == 200
    text = r.get_data(as_text=True)
    assert "Spalte.1" in text


def test_xss_payload_is_escaped(client):
    df = pd.DataFrame([
        {"Recipient": "<script>alert(1)</script>", "IBAN": VALID_IBAN_DE, "BIC": "", "Amount": "10", "Purpose": "x"},
    ])
    data = xlsx_of(df)
    assert upload(client, data).status_code == 200

    df_json = df_json_of(df)
    page, _token = post_preview(client, preview_form(df_json))
    assert page.status_code == 200
    body = page.get_data()
    assert b"<script>alert" not in body
    assert b"&lt;script&gt;" in body


def test_past_execution_date_rejected(client):
    df = default_df()
    assert upload(client, xlsx_of(df)).status_code == 200
    yesterday = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
    r = client.post(
        "/preview",
        data=preview_form(df_json_of(df), execution_date=yesterday),
        follow_redirects=True,
    )
    assert r.status_code == 400
    assert "Vergangenheit" in r.get_data(as_text=True)


def test_missing_mapping_rejected(client):
    df = default_df()
    assert upload(client, xlsx_of(df)).status_code == 200
    r = client.post(
        "/preview",
        data=preview_form(df_json_of(df), mapping_name=""),
        follow_redirects=True,
    )
    assert r.status_code == 400


def test_preview_invalid_sender_iban_rejected(client):
    df = default_df()
    assert upload(client, xlsx_of(df)).status_code == 200
    r = client.post(
        "/preview",
        data=preview_form(df_json_of(df), sender_iban="DE00"),
        follow_redirects=True,
    )
    assert r.status_code == 400


def test_recheck_uses_token_mapping_and_sender(client):
    # „Änderungen prüfen" aus dem Editor sendet nur df_json + Token –
    # Mapping und Absenderdaten kommen aus dem serverseitigen Token-State
    df = default_df()
    assert upload(client, xlsx_of(df)).status_code == 200
    df_json = df_json_of(df)
    page, token = post_preview(client, preview_form(df_json))

    # Editor-Daten sind im Seiteninhalt enthalten (data-editor-Attribut)
    assert "data-editor=" in page.get_data(as_text=True)

    # Geänderte Beträge werden übernommen (Editor-Payload hat Vorrang)
    edited_df = df.copy()
    edited_df.loc[0, "Amount"] = "2.000,00"
    edited_json = df_json_of(edited_df)

    # Re-Check nur mit df_json + token (ohne Mapping-/Sender-Felder)
    r = client.post("/preview", data={"df_json": edited_json, "token": token})
    assert r.status_code == 303
    new_token = token_of(r)
    assert new_token and new_token != token
    page2 = client.get(r.headers["Location"])
    assert page2.status_code == 200
    text = page2.get_data(as_text=True)
    assert "2 gültig" in text
    assert "2020.00" in text  # 2000,00 + 20,00

    # Alte URL bleibt für die Zurück-Navigation im Browser abrufbar
    old_page = client.get(f"/preview?t={token}")
    assert old_page.status_code == 200
    assert "1254.56" in old_page.get_data(as_text=True)

    # Und danach funktioniert /generate mit dem neuen Token weiterhin
    r = client.post(
        "/generate",
        data={"df_json": edited_json, "token": new_token},
        follow_redirects=True,
    )
    assert r.status_code == 200
    assert b"pain.001.001.03" in r.data


def test_editor_shows_row_issues(client):
    df = pd.DataFrame([
        {"Recipient": "Gültig", "IBAN": VALID_IBAN_DE, "BIC": "", "Amount": "10", "Purpose": "x"},
        {"Recipient": "Falsch", "IBAN": "DE00", "BIC": "", "Amount": "10", "Purpose": "y"},
    ])
    assert upload(client, xlsx_of(df)).status_code == 200
    df_json = df_json_of(df)
    page, _token = post_preview(client, preview_form(df_json))
    text = page.get_data(as_text=True)
    # Die Fehlerzuordnung (Excel-Zeile 3) muss im Editor-JSON stecken
    # (tojson escaped Umlaute als \u00fc, daher IBAN-Wert statt Meldungstext prüfen)
    assert "DE00" in text
    assert '"3": {"errors"' in text or '"3":{"errors"' in text


def test_upload_redirects_to_mapping_with_token(client):
    df = default_df()
    r = upload(client, xlsx_of(df), follow_redirects=False)
    assert r.status_code == 303
    assert urlparse(r.headers["Location"]).path == "/mapping"
    token = token_of(r)
    assert token
    m = client.get(r.headers["Location"])
    assert m.status_code == 200
    assert "Spalten zuordnen" in m.get_data(as_text=True)


def test_get_preview_without_token_redirects_to_index(client):
    r = client.get("/preview")
    assert r.status_code == 303
    assert urlparse(r.headers["Location"]).path == "/"


def test_get_mapping_without_token_redirects_to_index(client):
    r = client.get("/mapping")
    assert r.status_code == 303
    assert urlparse(r.headers["Location"]).path == "/"


def test_invalid_or_expired_token_shows_message(client):
    r = client.get("/preview?t=ungueltig")
    assert r.status_code == 400
    assert "abgelaufen" in r.get_data(as_text=True)

    r = client.get("/mapping?t=ungueltig")
    assert r.status_code == 400
    assert "abgelaufen" in r.get_data(as_text=True)

    # Recheck mit ungültigem Token -> Fehlerseite über Redirect (GET)
    r = client.post(
        "/preview",
        data={"df_json": "{}", "token": "ungueltig"},
        follow_redirects=True,
    )
    assert r.status_code == 400
    assert "abgelaufen" in r.get_data(as_text=True)


def test_post_errors_are_redirected_to_get(client):
    # Fehler aus POST werden per 303 auf eine GET-Fehlerseite umgeleitet,
    # damit auch die Fehlerseite per Vor/Zurück funktioniert.
    df = default_df()
    r = client.post(
        "/preview",
        data=preview_form(df_json_of(df), mapping_name=""),
    )
    assert r.status_code == 303
    location = r.headers["Location"]
    assert urlparse(location).path == "/fehler"
    # GET-URL ist wiederholt abrufbar (Back/Forward)
    assert client.get(location).status_code == 400
    assert client.get(location).status_code == 400


def test_mapping_and_preview_snapshots_stay_navigable(client):
    # Vor/Zurück: Mapping-Seite (Schritt 2) und Vorschau (Schritt 3)
    # bleiben beide per GET erreichbar, auch nach dem Wechsel.
    df = default_df()
    r = upload(client, xlsx_of(df), follow_redirects=False)
    mapping_token = token_of(r)
    assert mapping_token

    page, preview_token = post_preview(client, preview_form(df_json_of(df)))
    assert page.status_code == 200

    # Zurück zu Schritt 2
    back = client.get(f"/mapping?t={mapping_token}")
    assert back.status_code == 200
    assert "Spalten zuordnen" in back.get_data(as_text=True)

    # Wieder vor zu Schritt 3
    forward = client.get(f"/preview?t={preview_token}")
    assert forward.status_code == 200
    assert "Vorschau" in forward.get_data(as_text=True)


def test_cross_site_posts_rejected(client):
    # Basic-Auth-Credentials hängen Browser auch bei Cross-Site-POSTs an;
    # solche POSTs dürfen den prozessweiten State-Store nicht fluten.
    df = default_df()
    data = {"file": (io.BytesIO(xlsx_of(df)), "t.xlsx")}
    r = client.post(
        "/upload", data=data, content_type="multipart/form-data",
        headers={"Sec-Fetch-Site": "cross-site"},
    )
    assert r.status_code == 403
    data = {"file": (io.BytesIO(xlsx_of(df)), "t.xlsx")}
    r = client.post(
        "/upload", data=data, content_type="multipart/form-data",
        headers={"Origin": "https://evil.example"},
    )
    assert r.status_code == 403
    # Same-Origin bleibt erlaubt (auch Firefox' "Origin: null" bei same-origin)
    data = {"file": (io.BytesIO(xlsx_of(df)), "t.xlsx")}
    r = client.post(
        "/upload", data=data, content_type="multipart/form-data",
        headers={"Origin": "http://localhost", "Sec-Fetch-Site": "same-origin"},
    )
    assert r.status_code == 303
    data = {"file": (io.BytesIO(xlsx_of(df)), "t.xlsx")}
    r = client.post(
        "/upload", data=data, content_type="multipart/form-data",
        headers={"Origin": "null", "Sec-Fetch-Site": "same-origin"},
    )
    assert r.status_code == 303
    # "Origin: null" ohne same-origin bleibt abgelehnt
    data = {"file": (io.BytesIO(xlsx_of(df)), "t.xlsx")}
    r = client.post(
        "/upload", data=data, content_type="multipart/form-data",
        headers={"Origin": "null"},
    )
    assert r.status_code == 403


def test_post_errors_are_redirected_to_get_for_upload(client):
    # Upload-Fehler (400) werden per 303 auf die GET-Fehlerseite umgeleitet
    r = upload(client, b"daten", filename="test.xls", follow_redirects=False)
    assert r.status_code == 303
    assert urlparse(r.headers["Location"]).path == "/fehler"
    page = client.get(r.headers["Location"])
    assert page.status_code == 400
    assert page.headers.get("Cache-Control") == "no-cache"

    # 413 ebenfalls per 303 -> GET (Status bleibt 413)
    r = upload(client, b"\x00" * (6 * 1024 * 1024), filename="gross.xlsx",
               follow_redirects=False)
    assert r.status_code == 303
    assert urlparse(r.headers["Location"]).path == "/fehler"
    assert client.get(r.headers["Location"]).status_code == 413


def test_upload_error_too_large_state_returns_413(app, client):
    # df_json größer als der erlaubte State-Eintrag -> verständliche 413-Meldung
    app.extensions["xls2sepaxml_state"]._max_item_bytes = 1000
    df = pd.DataFrame([
        {"Recipient": f"Person {i}", "IBAN": VALID_IBAN_DE, "BIC": "",
         "Amount": "10", "Purpose": "Zweck " * 10}
        for i in range(30)
    ])
    r = upload(client, xlsx_of(df), follow_redirects=True)
    assert r.status_code == 413
    assert "Zwischenspeicherung" in r.get_data(as_text=True)


def test_sender_name_too_long_rejected(client):
    df = default_df()
    assert upload(client, xlsx_of(df)).status_code == 200
    r = client.post(
        "/preview",
        data=preview_form(df_json_of(df), sender_name="X" * 71),
        follow_redirects=True,
    )
    assert r.status_code == 400
    assert "Überweisers" in r.get_data(as_text=True)


def test_html_pages_have_no_cache(client):
    df = default_df()
    r = upload(client, xlsx_of(df), follow_redirects=False)
    mapping_page = client.get(r.headers["Location"])
    assert mapping_page.headers.get("Cache-Control") == "no-cache"
    page, _ = post_preview(client, preview_form(df_json_of(df)))
    assert page.headers.get("Cache-Control") == "no-cache"
    r = client.get("/fehler?t=ungueltig")
    assert r.headers.get("Cache-Control") == "no-cache"


def test_post_unknown_page_redirected_to_error_page(client):
    r = client.post("/gibt-es-nicht")
    assert r.status_code == 303
    assert urlparse(r.headers["Location"]).path == "/fehler"
    assert client.get(r.headers["Location"]).status_code == 404


def test_post_to_get_only_route_redirected_to_error_page(client):
    r = client.post("/healthz")
    assert r.status_code == 303
    assert urlparse(r.headers["Location"]).path == "/fehler"
    assert client.get(r.headers["Location"]).status_code == 405


def test_500_error_page_rendered_for_get_and_post(app, client):
    # TESTING=True würde Exceptions durchreichen; hier wie in Produktion testen
    app.config.update(TESTING=False, PROPAGATE_EXCEPTIONS=False)

    @app.route("/boom-get")
    def boom_get():
        raise RuntimeError("kaputt")

    @app.route("/boom-post", methods=["POST"])
    def boom_post():
        raise RuntimeError("kaputt")

    r = client.get("/boom-get")
    assert r.status_code == 500
    assert "Interner Fehler" in r.get_data(as_text=True)

    r = client.post("/boom-post", follow_redirects=True)
    assert r.status_code == 500
    assert "Interner Fehler" in r.get_data(as_text=True)
