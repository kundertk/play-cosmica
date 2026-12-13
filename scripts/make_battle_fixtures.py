"""Generate the example files in schema/fixtures/ from real battles run by the legacy simulator.

Run inside the py3 container:   scripts/py3 run python scripts/make_battle_fixtures.py
Files:
  rules.json                          the rules file for the generated galaxy
  <name>.request.json                 what the server would send the engine
  <name>.legacy-result.json           what the LEGACY Python simulator produced for it
                                      (the Node engine need not reproduce it; both must match the schema)
  <name>.initial-stats.json           the values the LEGACY simulator derived for every ship before the first tick
                                      (mass, thrust, shields, weapons ...). The engine must derive the same ones.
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


def _round(value):
    return round(float(value), 9)


def initial_stats(battle, galaxy):
    """What the legacy simulator derives for each ship before tick 1 (the oracle for engine/src/derive.ts)."""
    from anw.client.app import Application
    app = Application('', '', '', '', battle, glow=0)
    app.loadGame()
    app.setIntervalValue(engineio.globals.intervalValue)
    battle.setData(galaxy.componentdata, galaxy.shiphulldata, galaxy.dronehulldata, galaxy.weapondata)
    mode = shipsimulator.ShipSimulator(app.game, battle, False, galaxy)
    ships = {}
    for ship_id, ship in mode.ships.items():
        if ship_id not in battle.shipsDict:
            continue
        quads = {}
        weapons = {}
        for position, quad in ship.quads.items():
            quads[position] = dict((name, _round(getattr(quad, name))) if name != 'typeAP' else (name, quad.typeAP)
                                   for name in ('maxSP', 'genSP', 'maxAP', 'typeAP', 'target', 'maxPower', 'maxBattery',
                                                'thrust', 'rotation', 'radar', 'jamming', 'repair', 'maxAssault', 'mass'))
            quads[position]['components'] = len(quad.components)
            for weapon_id, weapon in quad.weapons.items():
                weapons['%s-%s' % (position, weapon_id)] = {
                    'operational': int(weapon.operational), 'currentHP': _round(weapon.currentHP), 'maxHP': _round(weapon.maxHP),
                    'maxLock': _round(weapon.maxLock), 'direction': _round(weapon.direction), 'distance': _round(weapon.distance),
                    'range': _round(weapon.myWeaponData.range), 'ams': int(weapon.myWeaponData.AMS)}
        ships[ship_id] = {
            'rank': ship.myCaptain.rank, 'rankID': ship.myCaptain.rankID,
            'mass': _round(ship.mass), 'thrust': _round(ship.thrust), 'rotation': _round(ship.rotation), 'accel': _round(ship.accel),
            'maxBattery': _round(ship.maxBattery), 'currentPower': _round(ship.currentPower), 'radar': _round(ship.radar),
            'jamming': _round(ship.jamming), 'repair': _round(ship.repair), 'maxAssault': _round(ship.maxAssault),
            'assaultStrength': _round(ship.assaultStrength), 'strength': _round(ship.strength), 'isAssault': int(ship.isAssault),
            'radius': _round(ship.radius), 'externalRadius': _round(ship.externalRadius), 'range': _round(ship.range),
            'activeWeapons': ['%s-%s' % (w.myQuad.position, w.id) for w in ship.activeWeapons],
            'amsWeapons': ['%s-%s' % (w.myQuad.position, w.id) for w in ship.amsWeapons],
            'quads': quads, 'weapons': weapons}
    return ships


def scenario(name, build):
    galaxy = generate_galaxy()
    arena = galaxy.getMyCaptialSystem('1')
    build(galaxy, arena)
    battle = make_battle(galaxy, arena, seed=0.3)
    rules = engineio.build_rules(galaxy)
    request = engineio.build_request(battle, rules['version'], {'maxTicks': TICKS})
    write('%s.initial-stats.json' % name, initial_stats(battle, galaxy))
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
