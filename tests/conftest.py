"""Shared pytest setup. Works on Python 2.7 and Python 3."""
from __future__ import print_function, division
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACKAGES = os.path.join(ROOT, 'Packages')
if PACKAGES not in sys.path:
    sys.path.insert(0, PACKAGES)

# Run the game code the way the server does: no GUI imports. Must happen before game imports.
from anw.func import globals as game_globals  # noqa: E402
game_globals.serverMode = 1

DATA_DIR = os.path.join(ROOT, 'Data')

# The web server tests (tests/server) bring their own fixtures, when the web server's dependencies are installed.
try:
    import fastapi  # noqa: F401
    sys.path.insert(0, os.path.join(ROOT, 'tests', 'server'))
    pytest_plugins = ['server_fixtures']
except ImportError:
    pass


# ---------------------------------------------------------------------------
# Shared game fixtures
# ---------------------------------------------------------------------------
import random  # noqa: E402
import pytest  # noqa: E402
from anw.func import storedata  # noqa: E402


@pytest.fixture(scope='session', autouse=True)
def game_cwd(tmp_path_factory):
    """Run the whole session from <tmp>/Server, with <tmp>/Data (symlink) and <tmp>/Database.

    The game code uses paths relative to the working directory: aw/galaxy.py reads
    '<cwd>/../Data/captain_names.txt', and the server reads and writes '../Database/'.
    genGalaxy also writes client.data and *.log files into the working directory.
    """
    root = tmp_path_factory.mktemp('cosmica')
    os.symlink(DATA_DIR, str(root / 'Data'))
    (root / 'Database').mkdir()
    (root / 'Server').mkdir()
    old = os.getcwd()
    os.chdir(str(root / 'Server'))
    yield root
    os.chdir(old)


def generate_galaxy(mapfile='2player-quickstart.map', name='COSMICA1', seed=1):
    """Generate a single player galaxy (empire '1' human, the rest AI) and return it."""
    from anw.admin import generate
    random.seed(seed)
    g = generate.GenerateGalaxy()
    g.genGalaxy(dataPath=DATA_DIR + os.sep, starMapFile=mapfile, playerList=['singleplayer'],
                doAI=1, galaxyName=name, serverPort=8000, playerGenData={})
    return g.getGalaxy()


@pytest.fixture(scope='session')
def _pickled_galaxy(game_cwd):
    return storedata.saveToString(generate_galaxy())


@pytest.fixture
def galaxy(_pickled_galaxy):
    """A fresh copy of a generated 2player-quickstart galaxy for each test (safe to mutate)."""
    return storedata.loadFromString(_pickled_galaxy)


@pytest.fixture
def empire(galaxy):
    """The human player's empire ('1')."""
    return galaxy.empires['1']


@pytest.fixture
def capital(galaxy):
    """The human player's capital system."""
    return galaxy.getMyCaptialSystem('1')


@pytest.fixture
def database(game_cwd):
    """An empty ../Database/COSMICA1 folder (saving a galaxy needs it to exist)."""
    import os
    import shutil
    path = os.path.join('..', 'Database', 'COSMICA1')
    if os.path.exists(path):
        shutil.rmtree(path)
    os.makedirs(path)
    return path
