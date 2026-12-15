# Python 3 environment for the Cosmica port (server side).
# 3.14: the newest Python that panda3d (still needed by the old in-process battle simulator) has wheels for.
FROM python:3.14-slim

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
