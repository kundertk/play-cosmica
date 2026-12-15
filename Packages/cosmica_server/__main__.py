"""Run the server: python -m cosmica_server  (settings from COSMICA_* environment variables)."""
import logging
import os

import uvicorn

from .app import create_app
from .config import ConfigError, Settings


def main():
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(name)s: %(message)s')
    try:
        app = create_app(Settings.from_env())
    except ConfigError as e:
        raise SystemExit('configuration error: %s' % e)
    host, port = os.environ.get('COSMICA_HOST', '0.0.0.0'), int(os.environ.get('COSMICA_PORT', '8000'))
    if os.environ.get('COSMICA_RELOAD') == '1' and Settings.from_env().dev:
        # development: restart when the Python code changes (the app is then built again by uvicorn)
        del app
        uvicorn.run('cosmica_server.app:create_app', factory=True, host=host, port=port, reload=True,
                    reload_dirs=['/app/Packages/cosmica_server', '/app/Packages/anw'], log_level='info')
        return
    uvicorn.run(app, host=host, port=port, log_level='info')


if __name__ == '__main__':
    main()
