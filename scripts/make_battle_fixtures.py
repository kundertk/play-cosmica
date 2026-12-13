"""Generate the example files in schema/fixtures/ from real battles run by the legacy simulator.

Run inside the py3 container:   scripts/py3 run python scripts/make_battle_fixtures.py
Files:
  rules.json                          the rules file for the generated galaxy
  <name>.request.json                 what the server would send the engine
  <name>.legacy-result.json           what the LEGACY Python simulator produced for it
                                      (the Node engine need not reproduce it; both must match the schema)
"""
from __future__ import print_function
import json
import os
import shutil
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests'))
sys.path.insert(0, os.path.join(ROOT, 'Packages'))

import conftest                                   # noqa: E402  sets serverMode
from conftest import generate_galaxy              # noqa: E402
from battle_helpers import armed_designs, put_ships_in_system, make_battle, run_battle  # noqa: E402
from anw.war import engineio, shipsimulator       # noqa: E402

OUT = os.path.join(ROOT, 'schema', 'fixtures')
TICKS = 6000


def write(name, data):
    with open(os.path.join(OUT, name), 'w') as f:
        json.dump(data, f, indent=1, sort_keys=True)
        f.write('\n')
    print('wrote', name, os.path.getsize(os.path.join(OUT, name)), 'bytes')


def scenario(name, build):
    galaxy = generate_galaxy()
    arena = galaxy.getMyCaptialSystem('1')
    build(galaxy, arena)
    battle = make_battle(galaxy, arena, seed=0.3)
    rules = engineio.build_rules(galaxy)
    request = engineio.build_request(battle, rules['version'], {'maxTicks': TICKS})
    shipsimulator.ShipSimulator.updateMyGalaxy = lambda self: None     # keep the galaxy as it was
    mode = run_battle(galaxy, battle, TICKS)
    result = engineio.result_from_simulator(mode, battle, mode.loopTicks, TICKS)
    write('%s.request.json' % name, request)
    write('%s.legacy-result.json' % name, result)
    return rules


def even(galaxy, arena):
    put_ships_in_system(galaxy, arena, '1', [armed_designs(galaxy.empires['1'])[-1].id] * 2)
    put_ships_in_system(galaxy, arena, '2', [armed_designs(galaxy.empires['2'])[-1].id] * 2)


def lopsided_with_transports(galaxy, arena):
    put_ships_in_system(galaxy, arena, '1', [armed_designs(galaxy.empires['1'])[-1].id] * 3)
    put_ships_in_system(galaxy, arena, '2', [armed_designs(galaxy.empires['2'])[0].id])
    home = [s for s in galaxy.systems.values() if s.myEmpireID == '2'][0]
    for _ in range(12):
        galaxy.setNewRegiment('2', home.id, '1').toSystem = arena.id


if __name__ == '__main__':
    work = tempfile.mkdtemp()
    os.symlink(conftest.DATA_DIR, os.path.join(work, 'Data'))
    os.makedirs(os.path.join(work, 'Database', 'COSMICA1'))
    os.makedirs(os.path.join(work, 'Server'))
    os.chdir(os.path.join(work, 'Server'))
    os.makedirs(OUT, exist_ok=True)
    rules = scenario('even-2v2', even)
    other = scenario('lopsided-with-transports', lopsided_with_transports)
    assert rules['version'] == other['version'], 'the two galaxies must share one rules version'
    write('rules.json', rules)
    shutil.rmtree(work, ignore_errors=True)
