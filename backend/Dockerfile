# Laadli Enterprises API + scheduler image (same image, different command).
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    TZ=Asia/Kolkata

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app
COPY scripts ./scripts
COPY wsgi.py gunicorn.conf.py ./

# Run as an unprivileged user; uploads live on a mounted volume.
RUN useradd --system --uid 10001 --home-dir /app --shell /usr/sbin/nologin laadli \
 && mkdir -p /data/uploads && chown -R laadli:laadli /data /app
USER laadli
ENV UPLOAD_DIR=/data/uploads GUNICORN_BIND=0.0.0.0:8000
VOLUME ["/data/uploads"]
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).status==200 else 1)"

CMD ["gunicorn", "-c", "gunicorn.conf.py", "wsgi:app"]
