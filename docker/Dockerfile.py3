# Python 3 environment for the Cosmica port (server side).
FROM python:3.9-slim-bullseye

RUN pip install --no-cache-dir \
        Twisted \
        zope.interface \
        service_identity \
        panda3d \
        pytest

ENV PYTHONPATH=/app/Packages \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
CMD ["python", "--version"]
