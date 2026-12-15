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

ENV PYTHONPATH=/app/Packages \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
CMD ["python", "--version"]
