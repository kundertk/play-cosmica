"""Glue to the game rules in Packages/anw: the working directory the old code expects, generating a galaxy, pickling it."""
import os
import pickle
import re
import shutil
from pathlib import Path

# The game code must see serverMode = 1 before anything else imports it (no GUI imports).
from anw.func import globals as game_globals

game_globals.serverMode = 1


def prepare_runtime(data_dir, game_data_dir):
    """The game code uses paths relative to the working directory ('../Data', '../Database/<galaxy>').
    Make <data>/runtime/{Server,Database,Data} and work from Server. Returns the Server path."""
    root = Path(data_dir).resolve() / 'runtime'
    (root / 'Server').mkdir(parents=True, exist_ok=True)
    (root / 'Database').mkdir(exist_ok=True)
    link = root / 'Data'
    if link.is_symlink() and Path(os.readlink(link)) != Path(game_data_dir).resolve():
        link.unlink()
    if not link.exists():
        link.symlink_to(Path(game_data_dir).resolve())
    os.chdir(root / 'Server')
    return root / 'Server'


def list_maps(game_data_dir):
    """The playable maps: file name and the number of players (empires except the neutral one)."""
    maps = []
    for path in sorted(Path(game_data_dir).glob('*.map')):
        m = re.search(r'^numEmpires\s*=\s*(\d+)', path.read_text(errors='replace'), re.M)
        if m:
            maps.append({'file': path.name, 'name': path.stem, 'max_players': int(m.group(1)) - 1})
    return maps


def generate_galaxy(map_file, galaxy_name, humans, game_data_dir):
    """Generate a galaxy: empires 1..humans are human, the rest are AI (the map decides how many empires there are)."""
    from anw.admin import generate
    (Path(os.getcwd()).parent / 'Database' / galaxy_name).mkdir(parents=True, exist_ok=True)
    gen = generate.GenerateGalaxy()
    # The generator's 'singleplayer' branch gives empire ids in map order; names other than 'ai' stay human.
    players = ['singleplayer'] + ['human'] * (humans - 1)
    gen.genGalaxy(dataPath=str(game_data_dir) + os.sep, starMapFile=map_file, playerList=players, doAI=1,
                  galaxyName=galaxy_name, serverPort=0, playerGenData={})
    return gen.getGalaxy()


def configure_empires(galaxy, assignments):
    """`assignments` maps empire id to account id. Those empires are human, every other empire (but the neutral 0) is AI."""
    for empire_id, empire in galaxy.empires.items():
        if empire_id == '0':
            continue
        if empire_id in assignments:
            empire.ai = 0
            empire.player = assignments[empire_id]       # an account id, never an email address
            empire.password = ''
            empire.roundComplete = 0
        else:
            empire.setAIinControl()


def save_galaxy(galaxy, path):
    """Pickle atomically: write a temporary file, then rename it."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.tmp')
    with open(tmp, 'wb') as f:
        pickle.dump(galaxy, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def load_galaxy(path):
    """Only ever called on files this server wrote itself."""
    with open(path, 'rb') as f:
        return pickle.load(f)


def copy_file(src, dst):
    Path(dst).parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)
