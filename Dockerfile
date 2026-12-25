# xls2sepaxml – Produktions-Image
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Non-Root-Benutzer
RUN groupadd --system app \
    && useradd --system --gid app --home-dir /app --shell /usr/sbin/nologin app

WORKDIR /app

# Abhängigkeiten zuerst (besserer Cache)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
RUN pip install --no-cache-dir .

USER app

EXPOSE 8000

# slim-Image hat kein curl/wget – Healthcheck mit Python
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=3)"

# Genau EIN Worker: der kurzlebige PRG-State (Token für Vor/Zurück) liegt
# prozesslokal im RAM. Mehrere Worker würden Tokens nach Redirects verlieren.
# Access-Log ohne Query-String, damit die Tokens nicht in Logs landen.
CMD ["gunicorn", \
     "--workers", "1", \
     "--threads", "4", \
     "--worker-class", "gthread", \
     "--bind", "0.0.0.0:8000", \
     "--timeout", "60", \
     "--access-logfile", "-", \
     "--access-logformat", "%(h)s %(l)s %(u)s %(t)s \"%(m)s %(U)s\" %(s)s %(b)s \"%(f)s\" \"%(a)s\"", \
     "--error-logfile", "-", \
     "xls2sepaxml.web:create_app()"]