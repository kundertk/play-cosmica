"""Fixtures for the web server tests. A real app on a temporary data folder, driven by FastAPI's TestClient.

Generating a galaxy takes seconds, so most tests use a stand-in generator that unpickles one prebuilt galaxy; the
tests of the real generator and of the rounds say so."""
import os
import pickle
import random
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'Packages'))

from fastapi.testclient import TestClient  # noqa: E402

from cosmica_server.app import create_app  # noqa: E402
from cosmica_server.config import Settings  # noqa: E402

HEADERS = {'X-Cosmica-Client': 'web'}
PASSWORD = 'correct horse battery'


@pytest.fixture(scope='session')
def prebuilt_galaxy(game_cwd):
    """A generated 2player-quickstart galaxy, pickled once."""
    from anw.admin import generate
    random.seed(7)
    g = generate.GenerateGalaxy()
    g.genGalaxy(dataPath=os.path.join(ROOT, 'Data') + os.sep, starMapFile='2player-quickstart.map', playerList=['singleplayer'],
                doAI=1, galaxyName='PREBUILT', serverPort=0, playerGenData={})
    return pickle.dumps(g.getGalaxy())


class Server:
    """An app plus a way to make browsers (clients with their own cookies)."""

    def __init__(self, app, client, settings):
        self.app = app
        self.client = client            # the first client; its lifespan runs the app's start up
        self.settings = settings
        self.games = app.state.games

    def browser(self, headers=True):
        c = TestClient(self.app, base_url='https://testserver', headers=HEADERS if headers else {})
        return c

    @property
    def setup_code(self):
        return (self.settings.data_dir / 'setup-code.txt').read_text().strip()

    def admin(self):
        """A browser signed in as the first admin (registered with the setup code)."""
        c = self.browser()
        r = c.post('/api/v1/auth/register', json={'email': 'admin@example.com', 'nickname': 'Admiral', 'password': PASSWORD,
                                                  'code': self.setup_code})
        assert r.status_code == 200, r.text
        return c

    def create_game(self, admin, **kw):
        body = {'name': 'Test game', 'kind': 'galaxy', 'map': '2player-quickstart.map', 'round_length_minutes': 60}
        body.update(kw)
        r = admin.post('/api/v1/admin/games', json=body)
        assert r.status_code == 201, r.text
        return r.json()

    def player(self, code, n):
        c = self.browser()
        r = c.post('/api/v1/auth/register', json={'email': 'p%d@example.com' % n, 'nickname': 'Player%d' % n,
                                                  'password': PASSWORD, 'code': code})
        assert r.status_code == 200, r.text
        return c

    def start(self, admin, game_id):
        r = admin.post('/api/v1/admin/games/%s/start' % game_id)
        assert r.status_code == 202, r.text
        return self.wait_for(admin, game_id, 'running')

    def wait_for(self, browser, game_id, state, timeout=120):
        import time
        end = time.time() + timeout
        while time.time() < end:
            g = browser.get('/api/v1/games/%s' % game_id).json()
            if g['state'] == state:
                return g
            time.sleep(0.1)
        raise AssertionError('game did not reach %s: %s' % (state, g))


def make_server(tmp_path, prebuilt, **settings_kw):
    old_cwd = os.getcwd()

    def stand_in(map_file, name, humans):
        os.makedirs(os.path.join('..', 'Database', name), exist_ok=True)
        return pickle.loads(prebuilt)

    settings = Settings(data_dir=tmp_path / 'data', **settings_kw)
    app = create_app(settings, factory=stand_in)
    client = TestClient(app, base_url='https://testserver', headers=HEADERS)
    client.__enter__()
    return Server(app, client, settings), client, old_cwd


@pytest.fixture
def server(tmp_path, prebuilt_galaxy):
    srv, client, old_cwd = make_server(tmp_path, prebuilt_galaxy)
    yield srv
    client.__exit__(None, None, None)
    os.chdir(old_cwd)


@pytest.fixture
def server_factory(tmp_path, prebuilt_galaxy):
    """Servers with other settings (registration mode and so on)."""
    made = []

    def factory(**kw):
        srv, client, old_cwd = make_server(tmp_path, prebuilt_galaxy, **kw)
        made.append((client, old_cwd))
        return srv

    yield factory
    for client, old_cwd in reversed(made):
        client.__exit__(None, None, None)
        os.chdir(old_cwd)
