# syntax=docker/dockerfile:1

FROM python:3.12-slim

# =========================================================
# ENVIRONMENT
# =========================================================

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_DEFAULT_TIMEOUT=1000 \
    PIP_RETRIES=10 \
    PIP_EXTRA_INDEX_URL=https://download.pytorch.org/whl/cpu \
    HF_HOME=/data/hf \
    DATA_DIR=/data

# =========================================================
# SYSTEM USER & DIRECTORIES
# =========================================================

RUN useradd \
    --uid 10001 \
    --create-home \
    --shell /usr/sbin/nologin \
    ai-entreprise \
 && mkdir -p /data /srv/app \
 && chown -R ai-entreprise:ai-entreprise /data /srv/app

WORKDIR /srv/app

# =========================================================
# SYSTEM DEPENDENCIES (for argon2-cffi, etc.)
# =========================================================

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    cargo \
    curl \
    libssl-dev \
    pkg-config \
  && rm -rf /var/lib/apt/lists/*

# =========================================================
# PYTHON DEPENDENCIES
# =========================================================

COPY requirements.lock ./
COPY packages* ./packages/

RUN --mount=type=cache,target=/root/.cache/pip \
    pip install \
    --prefer-binary \
    --find-links ./packages \
    -r requirements.lock \
  && rm -rf ./packages

# =========================================================
# APPLICATION
# =========================================================

COPY --chown=ai-entreprise:ai-entreprise app ./app
COPY --chown=ai-entreprise:ai-entreprise db ./db
COPY --chown=ai-entreprise:ai-entreprise design ./design
COPY --chown=ai-entreprise:ai-entreprise docker/entrypoint.sh /usr/local/bin/entrypoint.sh

RUN chmod 0755 /usr/local/bin/entrypoint.sh \
 && mkdir -p /data/uploads/kb \
 && chown -R ai-entreprise:ai-entreprise /data/uploads

# =========================================================
# RUNTIME
# =========================================================

USER 10001

EXPOSE 8000

HEALTHCHECK \
    --interval=15s \
    --timeout=5s \
    --start-period=40s \
    --retries=5 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health')" || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
