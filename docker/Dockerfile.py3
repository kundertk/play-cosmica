# Python 3 environment for the Cosmica port (server side).
# 3.14: the newest Python that panda3d (still needed by the old in-process battle simulator) has wheels for.
ARG NODE_VERSION=26
FROM node:${NODE_VERSION}-slim AS node
FROM python:3.14-slim

# Node: the server runs ship battles in the TypeScript engine (engine-cli/dist/cli.bundle.mjs) by default
COPY --from=node /usr/local/bin/node /usr/local/bin/node
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir \
        Twisted \
        zope.interface \
        service_identity \
        panda3d \
        pytest \
        jsonschema

# The web server (Phase 2). Exact versions; update them on purpose.
RUN pip install --no-cache-dir \
        fastapi==0.168.1 \
        starlette==1.10.0 \
        pydantic==2.14.4 \
        uvicorn==0.57.0 \
        websockets==17.4 \
        SQLAlchemy==2.0.59 \
        alembic==1.20.1 \
        argon2-cffi==25.1.0 \
        httpx==0.29.0

ENV PYTHONPATH=/app/Packages \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
CMD ["python", "--version"]
