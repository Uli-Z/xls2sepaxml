"""xls2sepaxml – Excel-Datei zu SEPA-XML-Bulk-Transfer-Konverter.

Die App ist für den Betrieb hinter einem Reverse Proxy (Caddy) ausgelegt und
verarbeitet Uploads ausschließlich im Speicher – es werden keine hochgeladenen
Dateien auf der Platte gespeichert.
"""

import datetime
import io
import json
import math
import os
import re
import secrets
import sys
import threading
import time
import zipfile
from collections import OrderedDict
from decimal import Decimal, ROUND_HALF_UP
from urllib.parse import urlparse

import pandas as pd
from flask import (
    Flask,
    abort,
    redirect,
    render_template,
    request,
    send_file,
    url_for,
)
from schwifty import BIC, IBAN
from sepaxml import SepaTransfer
from werkzeug.middleware.proxy_fix import ProxyFix

# ---------------------------------------------------------------------------
# Konfiguration (harte Limits als Schutz vor überdimensionierten Dateien)
# ---------------------------------------------------------------------------
MAX_CONTENT_LENGTH = 32 * 1024 * 1024        # HTTP-Body-Limit (inkl. df_json-Roundtrip)
MAX_UPLOAD_BYTES = 5 * 1024 * 1024           # Upload-Limit für Excel-Dateien
MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024   # Schutz gegen Zip-Bomben
MAX_ENTRY_BYTES = 10 * 1024 * 1024           # max. entpackte Größe pro Eintrag
MAX_ROWS = 10_000
MAX_COLUMNS = 100
ALLOWED_EXTENSIONS = {".xlsx"}
# Länder mit IBAN-Format (heuristische Erkennung der IBAN-Spalte)
IBAN_COUNTRY_CODES = tuple(
    "AD AE AL AT AZ BA BE BG BH BR BY CH CR CY CZ DE DK DO EE EG ES FI FO FR "
    "GB GE GI GL GR GT HR HU IE IL IS IT IQ JO KW KZ LB LC LI LT LU LV MC MD "
    "ME MK MR MT MU NL NO PK PL PS PT RO RS RU SA SC SE SI SK SM ST TN TR UA "
    "VA VG XK".split()
)
SEPA_NAME_MAX = 70
SEPA_DESCRIPTION_MAX = 140
MAX_FUTURE_DAYS = 366

# Post/Redirect/Get: kurzlebiger Zwischenspeicher im Prozess-RAM (kein Disk),
# damit alle Seiten per GET erreichbar sind und Vor/Zurück funktioniert.
STATE_TTL_SECONDS = 30 * 60
STATE_MAX_ENTRIES = 32
STATE_MAX_ITEM_BYTES = 32 * 1024 * 1024
STATE_MAX_TOTAL_BYTES = 64 * 1024 * 1024
EXPIRED_TOKEN_MESSAGE = (
    "Die Sitzung ist abgelaufen oder ungültig. "
    "Bitte laden Sie die Datei erneut hoch."
)
STATE_TOO_LARGE_MESSAGE = (
    "Die Daten sind zu groß für die Zwischenspeicherung. "
    "Bitte verkleinern Sie die Datei."
)

# Zeichen, die XML 1.0 nicht erlaubt (Steuerzeichen aus Excel-Zellen etc.).
# Erlaubt bleiben Tab (0x09), Zeilenumbruch (0x0A) und Wagenrücklauf (0x0D).
_XML_ILLEGAL_RE = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]")


def xml_safe(text):
    """Entfernt Zeichen, die XML 1.0 nicht erlaubt.

    Excel-Zellen enthalten gelegentlich Steuerzeichen (z. B. 0x07), die
    den SEPA-Export unlesbar machen. Solche Zeichen werden entfernt,
    statt den Export mit einem 500er-Fehler abbrechen zu lassen.
    """
    return _XML_ILLEGAL_RE.sub("", text)


def clean_amount(raw_amount):
    """Wandelt einen Tabellenzellen-Wert in Beträge in Cent um.

    Akzeptiert Zahlen und Textbeträge im Format ``1234``, ``1234,56``,
    ``1.234,56``, ``1,234.56`` sowie Beträge mit Währungszeichen (``5 €``).
    Ein einzelner Punkt/Komma mit genau 3 Nachfolgestellen gilt als
    Tausendertrennung (``1.234`` = 1234). Raises ``ValueError`` mit
    deutscher Fehlermeldung für ungültige, nicht-positive oder zu große
    Beträge.
    """
    negative = False
    if raw_amount is None or isinstance(raw_amount, bool):
        raise ValueError("ungültiger Betrag")

    if isinstance(raw_amount, (int, float)):
        if isinstance(raw_amount, float) and math.isnan(raw_amount):
            raise ValueError("ungültiger Betrag")
        value = Decimal(str(raw_amount))
    else:
        s = str(raw_amount).strip()
        s = s.replace("\u00a0", "").replace(" ", "")
        s = re.sub(r"[^\d,.\-]", "", s)
        negative = s.startswith("-")
        s = s.lstrip("+-")
        if not s:
            raise ValueError("ungültiger Betrag")

        if "," in s and "." in s:
            # Das später auftretende Trennzeichen ist das Dezimalzeichen.
            if s.rfind(",") > s.rfind("."):
                s = s.replace(".", "").replace(",", ".")
            else:
                s = s.replace(",", "")
        elif "," in s:
            tail = s.rsplit(",", 1)[1]
            if len(tail) in (1, 2):
                s = s.replace(",", ".")
            elif (
                len(tail) == 3
                and len(s.split(",")[0]) <= 3
                and all(len(p) == 3 for p in s.split(",")[1:])
            ):
                s = s.replace(",", "")
            else:
                raise ValueError("ungültiger Betrag")
        elif "." in s:
            tail = s.rsplit(".", 1)[1]
            if len(tail) in (1, 2):
                pass  # dezimaler Punkt
            elif (
                len(tail) == 3
                and len(s.split(".")[0]) <= 3
                and all(len(p) == 3 for p in s.split(".")[1:])
            ):
                s = s.replace(".", "")  # Tausendertrennung, z. B. 1.234
            else:
                raise ValueError("ungültiger Betrag")

        try:
            value = Decimal(s)
        except Exception:
            raise ValueError("ungültiger Betrag")

    try:
        if not value.is_finite():
            raise ValueError("ungültiger Betrag")
        if value != value.quantize(Decimal("0.01")):
            raise ValueError(
                "Der Betrag darf höchstens 2 Nachkommastellen haben "
                "(z. B. 1234, 1234,56 oder 1.234,56)"
            )
        cents = int((value * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    except ArithmeticError:
        # z. B. InvalidOperation bei sehr großen Werten oder vielen Stellen
        raise ValueError("ungültiger Betrag")
    if cents <= 0:
        raise ValueError("Der Betrag muss größer als 0 sein")
    if cents > 99_999_999_999:
        raise ValueError("Der Betrag ist zu groß")
    if negative:
        raise ValueError("Der Betrag darf nicht negativ sein")
    return cents


def derive_bic(iban_str, provided_bic=None):
    """Liefert eine 11-stellige BIC zur IBAN (aus eigener oder angegebener).

    Raises ``ValueError`` bei ungültiger IBAN oder ungültig angegebener BIC.
    """
    iban_obj = IBAN(iban_str)
    bic_obj = None

    if provided_bic and str(provided_bic).strip():
        bic_obj = BIC(str(provided_bic).strip())  # wirft ValueError bei Fehler

    if not bic_obj:
        bic_obj = iban_obj.bic

    if bic_obj and bic_obj.branch_code is None and len(str(bic_obj)) == 8:
        try:
            bic_obj = BIC(str(bic_obj) + "XXX")
        except ValueError:
            pass

    return str(bic_obj) if bic_obj else ""


def auto_detect_columns(df):
    """Schlägt Spaltenzuordnungen auf Basis von Headern und Inhalten vor."""
    columns = df.columns.tolist()
    suggested = {}

    heuristics = {
        "name": ["name", "recipient", "payee", "empfänger", "begünstigter"],
        "iban": ["iban"],
        "bic": ["bic", "swift"],
        "amount": ["amount", "value", "betrag", "summe"],
        "description": ["description", "purpose", "verwendungszweck", "zweck"],
    }

    # 1. IBAN und BIC zuerst anhand der Inhalte erkennen (sehr zuverlässig)
    for col in columns:
        sample = df[col].dropna().head(3).astype(str).tolist()
        if not sample:
            continue

        if all(
            re.sub(r"\s+", "", s.upper()) and len(re.sub(r"\s+", "", s.upper())) > 14
            for s in sample
        ):
            if any(
                re.sub(r"\s+", "", s.upper()).startswith(IBAN_COUNTRY_CODES)
                for s in sample
            ):
                suggested["iban"] = col
                continue

        if all(re.sub(r"\s+", "", s.upper()) and 8 <= len(re.sub(r"\s+", "", s.upper())) <= 11 for s in sample):
            if all(s[0:4].isalpha() for s in sample):
                suggested["bic"] = col
                continue

    # 2. Betrag erkennen (numerischer Inhalt + Header-Hinweis)
    for col in columns:
        if col in suggested.values():
            continue
        sample = df[col].dropna().head(3).astype(str).tolist()
        if not sample:
            continue

        try:
            if all(clean_amount(s) > 0 for s in sample):
                if any(k in col.lower() for k in heuristics["amount"]) or "amount" not in suggested:
                    suggested["amount"] = col
        except Exception:
            continue

    # 3. Name und Verwendungszweck unter den verbleibenden Textspalten
    remaining = [c for c in columns if c not in suggested.values()]
    string_cols = []
    for col in remaining:
        sample = df[col].dropna().head(3).astype(str).tolist()
        if sample:
            string_cols.append(col)

    if string_cols:
        string_cols.sort(key=lambda c: df[c].dropna().head(5).astype(str).str.len().mean())

        name_col = None
        desc_col = None

        for col in string_cols:
            if any(k in col.lower() for k in heuristics["name"]):
                name_col = col
            if any(k in col.lower() for k in heuristics["description"]):
                desc_col = col

        if not name_col and string_cols:
            name_col = string_cols[0]
        if not desc_col and len(string_cols) > 1:
            desc_col = string_cols[1] if string_cols[1] != name_col else (string_cols[0] if len(string_cols) > 1 else None)

        if name_col:
            suggested["name"] = name_col
        if desc_col:
            suggested["description"] = desc_col

    return suggested


def validate_row(row, mapping):
    """Validiert eine einzige Zeile.

    Returns:
        Tuple aus (payment oder None, Fehlerliste, Warnliste).
    """
    errors = []
    warnings = []

    def cell(key):
        col = mapping.get(key)
        if not col or col not in row.index:
            return None
        value = row[col]
        return None if pd.isna(value) else value

    name = xml_safe(str(cell("name") or "")).strip()
    if not name:
        errors.append("Empfängername fehlt")
    if len(name) > SEPA_NAME_MAX:
        warnings.append(f"Name wurde auf {SEPA_NAME_MAX} Zeichen gekürzt")
        name = name[:SEPA_NAME_MAX]

    iban_obj = None
    raw_iban = str(cell("iban") or "").strip()
    if not raw_iban:
        errors.append("IBAN fehlt")
    else:
        try:
            iban_obj = IBAN(re.sub(r"\s+", "", raw_iban).upper())
        except Exception:
            errors.append(f"Ungültige IBAN: {raw_iban}")

    bic = ""
    raw_bic = str(cell("bic") or "").strip()
    if iban_obj is not None:
        if raw_bic:
            try:
                bic = derive_bic(iban_obj.compact, raw_bic)
            except ValueError:
                # Ungültige BIC ist nur ein Hinweis: Die BIC kann aus der
                # IBAN abgeleitet werden, der Payment damit trotzdem erzeugt.
                warnings.append(
                    "Ungültige BIC – stattdessen wird die aus der IBAN "
                    f"abgeleitete BIC verwendet (angegeben war: {raw_bic})"
                )
        if not bic:
            try:
                bic = derive_bic(iban_obj.compact)
            except ValueError:
                bic = ""

    amount_cents = 0
    try:
        amount_cents = clean_amount(cell("amount"))
    except ValueError as exc:
        errors.append(f"Betrag: {exc}")

    description = xml_safe(str(cell("description") or "")).strip()
    if len(description) > SEPA_DESCRIPTION_MAX:
        warnings.append(f"Verwendungszweck wurde auf {SEPA_DESCRIPTION_MAX} Zeichen gekürzt")
        description = description[:SEPA_DESCRIPTION_MAX]
    if not description:
        # SEPA-XSD verlangt mindestens 1 Zeichen in <Ustrd> – leer wäre
        # sonst ein Validierungsfehler beim Export.
        description = "Zahlung"
        warnings.append("Verwendungszweck war leer – es wurde „Zahlung“ eingesetzt")

    if errors:
        return None, errors, warnings

    payment = {
        "name": name,
        "IBAN": iban_obj.compact,
        "amount": amount_cents,
        "description": description,
    }
    # WICHTIG: "BIC" nur setzen, wenn vorhanden – sepaxml erzeugt sonst ein
    # leeres <BIC/>-Element, das die XSD-Validierung nicht besteht.
    if bic:
        payment["BIC"] = bic
    return payment, [], warnings


def build_payments(df, mapping, execution_date):
    """Validiert alle Zeilen und liefert (Zahlungen, Fehler, Warnungen, Summe)."""
    payments = []
    errors = []
    warnings = []
    total_cents = 0

    # Zeile 1 in Excel ist der Header -> Daten starten bei Zeile 2
    for idx, (_, row) in enumerate(df.iterrows(), start=2):
        payment, row_errors, row_warnings = validate_row(row, mapping)
        for w in row_warnings:
            warnings.append({"row": idx, "message": w})
        if payment is None:
            for e in row_errors:
                errors.append({"row": idx, "message": e})
            continue
        payment["execution_date"] = execution_date
        payments.append(payment)
        total_cents += payment["amount"]

    return payments, errors, warnings, total_cents


def _error(message, status=400):
    return render_template("error.html", message=message), status


class _StateStore:
    """Kurzlebiger In-Memory-Speicher für den Post/Redirect/Get-Ablauf.

    Daten liegen ausschließlich im Prozess-RAM (kein Dateisystem, kein tmpfs).
    Einträge haben eine Inaktivitäts-TTL sowie eine Gesamtzahl- und
    Byte-Obergrenze; bei Platzmangel werden die am längsten nicht genutzten
    Einträge entfernt. Gunicorn läuft deshalb mit genau einem Worker.
    """

    def __init__(
        self,
        ttl_seconds=STATE_TTL_SECONDS,
        max_entries=STATE_MAX_ENTRIES,
        max_item_bytes=STATE_MAX_ITEM_BYTES,
        max_total_bytes=STATE_MAX_TOTAL_BYTES,
        clock=time.monotonic,
    ):
        self._ttl = ttl_seconds
        self._max_entries = max_entries
        self._max_item_bytes = max_item_bytes
        self._max_total_bytes = max_total_bytes
        self._clock = clock
        self._lock = threading.Lock()
        self._entries = OrderedDict()
        self._total_bytes = 0

    def _purge_expired_locked(self, now):
        expired = [tok for tok, e in self._entries.items() if e["expires_at"] <= now]
        for tok in expired:
            self._total_bytes -= self._entries.pop(tok)["size"]

    def put(
        self,
        stage,
        df_json="",
        *,
        mapping=None,
        sender_info=None,
        banner=None,
        message=None,
        status=400,
    ):
        size = sys.getsizeof(df_json) + sys.getsizeof(message or "")
        if size > self._max_item_bytes or size > self._max_total_bytes:
            return None
        now = self._clock()
        token = secrets.token_urlsafe(24)
        entry = {
            "stage": stage,
            "df_json": df_json,
            "mapping": mapping,
            "sender_info": sender_info,
            "banner": banner,
            "message": message,
            "status": status,
            "expires_at": now + self._ttl,
            "size": size,
        }
        with self._lock:
            self._purge_expired_locked(now)
            while self._entries and (
                len(self._entries) >= self._max_entries
                or self._total_bytes + size > self._max_total_bytes
            ):
                _, old = self._entries.popitem(last=False)
                self._total_bytes -= old["size"]
            self._entries[token] = entry
            self._total_bytes += size
        return token

    def get(self, token, stage):
        if not token:
            return None
        now = self._clock()
        with self._lock:
            self._purge_expired_locked(now)
            entry = self._entries.get(token)
            if entry is None or entry["stage"] != stage:
                return None
            entry["expires_at"] = now + self._ttl
            self._entries.move_to_end(token)
            return entry

    def clear(self):
        with self._lock:
            self._entries.clear()
            self._total_bytes = 0

    def __len__(self):
        with self._lock:
            return len(self._entries)


def parse_execution_date(raw):
    """Parst und prüft das Ausführungsdatum (leer => heute).

    Raises ``ValueError`` mit deutscher Fehlermeldung.
    """
    today = datetime.date.today()
    if not raw:
        return today
    try:
        execution_date = datetime.datetime.strptime(raw, "%Y-%m-%d").date()
    except ValueError:
        raise ValueError("Ungültiges Ausführungsdatum.")
    if execution_date < today:
        raise ValueError("Das Ausführungsdatum darf nicht in der Vergangenheit liegen.")
    if execution_date > today + datetime.timedelta(days=MAX_FUTURE_DAYS):
        raise ValueError(
            f"Das Ausführungsdatum darf höchstens {MAX_FUTURE_DAYS} Tage in der Zukunft liegen."
        )
    return execution_date


def _parse_df_json(df_json):
    """Parst das df_json-Formularfeld und prüft Zeilen-/Spaltenlimits.

    Raises ``ValueError`` mit deutscher Fehlermeldung.
    """
    try:
        df = pd.read_json(io.StringIO(df_json), orient="split")
    except Exception:
        raise ValueError("Die hochgeladenen Daten sind ungültig. Bitte Datei erneut hochladen.")
    if len(df) > MAX_ROWS:
        raise ValueError(f"Maximal {MAX_ROWS} Zeilen werden unterstützt.")
    if len(df.columns) > MAX_COLUMNS:
        raise ValueError(f"Maximal {MAX_COLUMNS} Spalten werden unterstützt.")
    return df


def _row_issues(errors, warnings):
    """Baut eine Zuordnung Excel-Zeile -> {"errors": [...], "warnings": [...]}."""
    issues = {}
    for e in errors:
        issues.setdefault(e["row"], {"errors": [], "warnings": []})["errors"].append(e["message"])
    for w in warnings:
        issues.setdefault(w["row"], {"errors": [], "warnings": []})["warnings"].append(w["message"])
    return issues


def _render_preview(df_json, df, payments, errors, warnings, total_cents, token, banner=None):
    """Gemeinsame Preview-Antwort (Schritt 3) inkl. Editor-Daten für app.js."""
    issues = _row_issues(errors, warnings)
    editor = json.loads(df.to_json(orient="split", date_format="iso"))
    editor["issues"] = issues
    return render_template(
        "preview.html",
        count=len(df),
        valid_count=len(payments),
        total_sum=f"{total_cents / 100:.2f}",
        error_count=len(errors),
        warning_count=len(warnings),
        df_json=df_json,
        editor=editor,
        has_errors=bool(errors),
        banner=banner,
        token=token,
    )


def create_app():
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = MAX_CONTENT_LENGTH

    # Nur aktivieren, wenn die App hinter einem Reverse Proxy (Caddy) läuft
    if os.environ.get("TRUST_PROXY", "0") == "1":
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1)

    # Nur Prozess-RAM – erlaubt Back/Forward über GET-URLs statt POST-Ergebnisse
    store = _StateStore()
    app.extensions["xls2sepaxml_state"] = store

    def _error_redirect(message, status=400):
        """Fehler aus einem POST per 303 auf eine GET-Fehlerseite umleiten."""
        token = store.put("error", message=message, status=status)
        if token is None:
            # Speicher voll: lieber direkt rendern als die Meldung zu verlieren
            return _error(message, status)
        return redirect(url_for("error_page", t=token), code=303)

    @app.before_request
    def reject_cross_site_posts():
        # HTTP-Basic-Auth-Zugangsdaten hängen Browser automatisch an, auch bei
        # Cross-Site-POSTs. Da der PRG-Store prozessweit gilt, dürfen fremde
        # Seiten keine POSTs auslösen (Store-Flut/Eviction fremder Sitzungen).
        if request.method not in ("POST", "PUT", "PATCH", "DELETE"):
            return None
        sec_fetch_site = request.headers.get("Sec-Fetch-Site", "").lower()
        if sec_fetch_site == "cross-site":
            return _error("Ungültige Anfrage (cross-site).", 403)
        origin = request.headers.get("Origin")
        if origin == "null":
            # Firefox sendet bei Same-Origin-Formular-POSTs gelegentlich
            # "Origin: null"; Sec-Fetch-Site ist dann "same-origin".
            if sec_fetch_site != "same-origin":
                return _error("Ungültige Anfrage (Origin).", 403)
        elif origin:
            parsed = urlparse(origin)
            if parsed.scheme not in ("http", "https") or parsed.netloc != request.host:
                return _error("Ungültige Anfrage (Origin).", 403)
        return None

    @app.after_request
    def security_headers(response):
        response.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self'; "
            "img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; "
            "form-action 'self'",
        )
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        # HTML-Seiten: no-cache (nicht no-store!), damit der Browser die
        # Seiten für Vor-/Zurück (Back-Forward-Cache) behalten kann.
        # Downloads (XML) bleiben no-store.
        if response.mimetype == "text/html":
            response.headers["Cache-Control"] = "no-cache"
        else:
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.route("/healthz")
    def healthz():
        return "ok"

    @app.errorhandler(413)
    def too_large(_e):
        message = "Die Anfrage ist zu groß. Excel-Dateien dürfen maximal 5 MB haben."
        if request.method == "POST":
            return _error_redirect(message, 413)
        return _error(message, 413)

    @app.errorhandler(400)
    def bad_request(_e):
        message = "Ungültige Anfrage."
        if request.method == "POST":
            return _error_redirect(message, 400)
        return _error(message, 400)

    @app.errorhandler(403)
    def forbidden(_e):
        return _error("Ungültige Anfrage.", 403)

    @app.errorhandler(404)
    def not_found(_e):
        message = "Seite nicht gefunden."
        if request.method == "POST":
            return _error_redirect(message, 404)
        return _error(message, 404)

    @app.errorhandler(405)
    def method_not_allowed(_e):
        message = "Diese Aktion wird so nicht unterstützt."
        if request.method == "POST":
            return _error_redirect(message, 405)
        return _error(message, 405)

    @app.errorhandler(500)
    def internal_error(_e):
        app.logger.exception("Interner Fehler (500)")
        message = "Interner Fehler. Bitte später erneut versuchen."
        if request.method == "POST":
            return _error_redirect(message, 500)
        return _error(message, 500)

    @app.route("/")
    def index():
        return render_template("index.html")

    @app.route("/fehler")
    def error_page():
        token = request.args.get("t", "")
        entry = store.get(token, "error")
        if entry is None:
            return _error("Die Fehlermeldung ist abgelaufen. Bitte erneut versuchen.")
        return _error(entry["message"], entry["status"])

    @app.route("/upload", methods=["POST"])
    def upload_file():
        file = request.files.get("file")
        if file is None or file.filename == "":
            return _error_redirect("Bitte eine Excel-Datei auswählen.")

        ext = os.path.splitext(file.filename)[1].lower()
        if ext not in ALLOWED_EXTENSIONS:
            return _error_redirect("Nur .xlsx-Dateien werden unterstützt.")

        data = file.read()
        if len(data) > MAX_UPLOAD_BYTES:
            abort(413)

        # Zip-Bomben-Schutz: entpackte Größe prüfen, bevor geparst wird
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                infos = zf.infolist()
                if sum(i.file_size for i in infos) > MAX_UNCOMPRESSED_BYTES:
                    return _error_redirect("Die Datei ist zu groß oder manipuliert (entpackte Daten zu groß).")
                if any(i.file_size > MAX_ENTRY_BYTES for i in infos):
                    return _error_redirect("Die Datei enthält zu große Einträge.")
        except zipfile.BadZipFile:
            app.logger.warning("Upload: ungültige ZIP-Datei von %s Bytes", len(data))
            return _error_redirect("Die Datei konnte nicht gelesen werden. Bitte eine gültige .xlsx-Datei hochladen.")

        try:
            df = pd.read_excel(io.BytesIO(data), engine="openpyxl", nrows=MAX_ROWS + 1)
        except Exception:
            app.logger.warning("Upload: Excel-Datei konnte nicht gelesen werden")
            return _error_redirect("Die Excel-Datei konnte nicht gelesen werden.")

        if len(df) > MAX_ROWS:
            return _error_redirect(f"Maximal {MAX_ROWS} Zeilen werden unterstützt.")
        if len(df.columns) > MAX_COLUMNS:
            return _error_redirect(f"Maximal {MAX_COLUMNS} Spalten werden unterstützt.")
        if df.empty:
            return _error_redirect("Die Tabelle ist leer.")

        df_json = df.to_json(orient="split", date_format="iso")
        token = store.put("mapping", df_json)
        if token is None:
            return _error_redirect(STATE_TOO_LARGE_MESSAGE, 413)
        return redirect(url_for("mapping", t=token), code=303)

    @app.route("/mapping")
    def mapping():
        token = request.args.get("t", "")
        if not token:
            return redirect(url_for("index"), code=303)
        entry = store.get(token, "mapping")
        if entry is None:
            return _error(EXPIRED_TOKEN_MESSAGE)
        try:
            df = _parse_df_json(entry["df_json"])
        except ValueError as exc:
            return _error(str(exc))
        return render_template(
            "mapping.html",
            columns=df.columns.tolist(),
            suggested=auto_detect_columns(df),
            df_json=entry["df_json"],
            now=datetime.date.today().isoformat(),
        )

    @app.route("/preview", methods=["POST"])
    def preview():
        df_json = request.form.get("df_json", "")
        token = request.form.get("token", "")

        if "mapping_name" in request.form:
            # Schritt 2 -> 3: Mapping-/Absenderformular
            try:
                df = _parse_df_json(df_json)
            except ValueError as exc:
                return _error_redirect(str(exc))

            mapping = {
                "name": request.form.get("mapping_name") or "",
                "iban": request.form.get("mapping_iban") or "",
                "bic": request.form.get("mapping_bic") or "",
                "amount": request.form.get("mapping_amount") or "",
                "description": request.form.get("mapping_description") or "",
            }
            missing = [label for key, label in (
                ("name", "Empfängername"),
                ("iban", "IBAN"),
                ("amount", "Betrag"),
                ("description", "Verwendungszweck"),
            ) if not mapping[key]]
            if missing:
                return _error_redirect("Bitte diese Spalten zuordnen: " + ", ".join(missing) + ".")

            unknown = [c for c in mapping.values() if c and c not in df.columns]
            if unknown:
                return _error_redirect("Unbekannte Spaltenauswahl: " + ", ".join(unknown))

            sender_info = {
                "name": xml_safe(
                    (request.form.get("sender_name") or "").strip()
                ),
                "iban": (request.form.get("sender_iban") or "").strip(),
                "bic": (request.form.get("sender_bic") or "").strip(),
                "execution_date": request.form.get("execution_date") or "",
            }
            if not sender_info["name"]:
                return _error_redirect("Bitte den Namen des Überweisers angeben.")
            if len(sender_info["name"]) > SEPA_NAME_MAX:
                return _error_redirect(
                    f"Der Name des Überweisers darf maximal {SEPA_NAME_MAX} Zeichen lang sein."
                )
            try:
                IBAN(sender_info["iban"])
            except Exception:
                return _error_redirect("Die Absender-IBAN ist ungültig.")
            try:
                BIC(sender_info["bic"])
            except Exception:
                return _error_redirect("Die Absender-BIC ist ungültig.")

            try:
                parse_execution_date(sender_info["execution_date"])
            except ValueError as exc:
                return _error_redirect(str(exc))

            new_token = store.put(
                "preview", df_json, mapping=mapping, sender_info=sender_info
            )
            if new_token is None:
                return _error_redirect(STATE_TOO_LARGE_MESSAGE, 413)
            return redirect(url_for("preview_page", t=new_token), code=303)

        # „Änderungen prüfen" aus dem Editor: Zuordnung/Absender aus dem Token-State
        entry = store.get(token, "preview")
        if entry is None:
            return _error_redirect(EXPIRED_TOKEN_MESSAGE)
        try:
            _parse_df_json(df_json)
        except ValueError as exc:
            return _error_redirect(str(exc))
        # Ausführungsdatum erneut prüfen (Seite kann über Mitternacht offen sein)
        try:
            parse_execution_date(entry["sender_info"]["execution_date"])
        except ValueError as exc:
            return _error_redirect(str(exc))

        new_token = store.put(
            "preview",
            df_json,
            mapping=entry["mapping"],
            sender_info=entry["sender_info"],
        )
        if new_token is None:
            return _error_redirect(STATE_TOO_LARGE_MESSAGE, 413)
        return redirect(url_for("preview_page", t=new_token), code=303)

    @app.route("/preview", methods=["GET"])
    def preview_page():
        token = request.args.get("t", "")
        if not token:
            return redirect(url_for("index"), code=303)
        entry = store.get(token, "preview")
        if entry is None:
            return _error(EXPIRED_TOKEN_MESSAGE)
        try:
            df = _parse_df_json(entry["df_json"])
            execution_date = parse_execution_date(entry["sender_info"]["execution_date"])
        except ValueError as exc:
            return _error(str(exc))
        payments, errors, warnings, total_cents = build_payments(
            df, entry["mapping"], execution_date
        )
        return _render_preview(
            entry["df_json"], df, payments, errors, warnings, total_cents,
            token=token, banner=entry.get("banner"),
        )

    @app.route("/generate", methods=["POST"])
    def generate():
        token = request.form.get("token", "")
        if not token:
            return redirect(url_for("index"), code=303)
        entry = store.get(token, "preview")
        if entry is None:
            return _error_redirect(EXPIRED_TOKEN_MESSAGE)
        mapping = entry["mapping"]
        sender_info = entry["sender_info"]

        df_json = request.form.get("df_json", "")
        try:
            df = _parse_df_json(df_json)
        except ValueError as exc:
            return _error_redirect(str(exc))

        # Ausführungsdatum erneut prüfen (Seite kann über Mitternacht offen sein)
        try:
            execution_date = parse_execution_date(sender_info["execution_date"])
        except ValueError as exc:
            return _error_redirect(str(exc))

        payments, errors, warnings, total_cents = build_payments(df, mapping, execution_date)

        skip_invalid = request.form.get("skip_invalid") == "on"
        if errors and not skip_invalid:
            # Zurück zur Vorschau per GET (Vor/Zurück bleibt funktionsfähig)
            banner = (
                f"{len(errors)} Zeile(n) sind ungültig und würden übersprungen werden. "
                "Bitte korrigieren Sie die Datei oder aktivieren Sie das Häkchen "
                "„Ungültige Zeilen überspringen“, um trotzdem zu erzeugen."
            )
            new_token = store.put(
                "preview",
                df_json,
                mapping=mapping,
                sender_info=sender_info,
                banner=banner,
            )
            if new_token is None:
                return _error_redirect(STATE_TOO_LARGE_MESSAGE, 413)
            return redirect(url_for("preview_page", t=new_token), code=303)

        if not payments:
            # Alle Zeilen ungültig – kein XML mit leeren Zahlungen erzeugen
            app.logger.warning("Generate: keine gültigen Zeilen (%d Fehler)", len(errors))
            return _error_redirect(
                "Keine gültigen Zeilen – es wurde keine XML-Datei erzeugt. "
                "Bitte korrigieren Sie die hochgeladenen Daten."
            )

        try:
            config = {
                "name": xml_safe(sender_info["name"]),
                "IBAN": sender_info["iban"],
                "BIC": sender_info["bic"],
                "batch": True,
                "currency": "EUR",
            }
            sepa = SepaTransfer(config, clean=True)
            for payment in payments:
                sepa.add_payment(payment)
            xml_data = sepa.export(validate=True)
        except Exception:
            # sepaxml wirft ValidationError/XMLResourceParseError, wenn ein
            # Wert (z. B. Sonderzeichen) die XSD-/XML-Validierung nicht
            # besteht. Das ist ein Datenfehler, kein Serverfehler.
            app.logger.exception("Generate: SEPA-Export-Validierung fehlgeschlagen")
            return _error_redirect(
                "Die SEPA-Datei konnte nicht erzeugt werden, weil mindestens "
                "ein Wert die SEPA-Validierung nicht besteht (oft Sonderzeichen "
                "in Namen oder Verwendungszweck). Bitte die betroffene Zeile "
                "im Editor korrigieren."
            )
        return send_file(
            io.BytesIO(xml_data),
            as_attachment=True,
            download_name="sepa_transfer.xml",
            mimetype="application/xml",
        )

    return app


def main():
    """Startet den Entwicklungsserver (nur lokal; Produktion: Gunicorn + Caddy)."""
    app = create_app()
    app.run(debug=False, host="127.0.0.1", port=5000)


if __name__ == "__main__":
    main()