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
    uvicorn.run(app, host=os.environ.get('COSMICA_HOST', '0.0.0.0'), port=int(os.environ.get('COSMICA_PORT', '8000')),
                log_level='info')


if __name__ == '__main__':
    main()
