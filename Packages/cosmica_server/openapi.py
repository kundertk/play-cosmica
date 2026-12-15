"""Print the OpenAPI document: python -m cosmica_server.openapi > schema/openapi.json"""
import json
import tempfile
from pathlib import Path

from .app import create_app
from .config import Settings


def document():
    with tempfile.TemporaryDirectory() as tmp:
        app = create_app(Settings(data_dir=Path(tmp)))
        doc = app.openapi()
        app.state.engine.dispose()
        return doc


if __name__ == '__main__':
    print(json.dumps(document(), indent=2, sort_keys=True))
