#!/usr/bin/env bash
# Erzeugt exakt gepinnte requirements.txt aus einer sauberen Umgebung
# und richtet eine Entwicklungsumgebung (.venv) mit Tests ein.
set -euo pipefail
cd "$(dirname "$0")/.."

VENV=".venv"
# Always recreate the venv so that dev packages (pytest, faker) don't leak
# into requirements.txt
rm -rf "$VENV"
python3 -m venv "$VENV"

"$VENV/bin/pip" install --upgrade pip
echo ">> Pinne Laufzeit-Abhängigkeiten…"
"$VENV/bin/pip" install flask gunicorn pandas openpyxl sepaxml schwifty werkzeug
"$VENV/bin/pip" freeze > requirements.txt

echo ">> Installiere Entwicklungswerkzeuge + Projekt…"
"$VENV/bin/pip" install pytest faker
"$VENV/bin/pip" install -e .

echo
echo "Fertig."
echo "Tests ausführen mit:  $VENV/bin/python -m pytest -q"