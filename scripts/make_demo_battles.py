"""Build the demo battles for the web viewer from the game's real ship designs.

Run inside the py3 container:   scripts/py3 run python scripts/make_demo_battles.py
(or the whole chain, including the engine runs that make the recordings: scripts/make_demos.sh)

Writes into web/public/demos/:
  index.json                 the list of demos (title, description, files)
  <name>.request.json        the engine request (what the server would send)
  rules/<version>.json       the rules file the requests name
The ships are real designs of the generated galaxy (empire 1 against empire 2). Only the starting positions are chosen here,
from one of two layouts: 'lines' (two lines facing each other, close, so the fighting starts at once) or 'fleets' (more like
the game, where each fleet arrives as a loose group from its own direction: two scattered groups well apart, the axis between
them picked at random). Empire 1 owns the system (it is at home).
"""
from __future__ import print_function
import json
import math
import os
import random
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests'))
sys.path.insert(0, os.path.join(ROOT, 'Packages'))

import conftest                                   # noqa: E402  sets serverMode
from conftest import generate_galaxy              # noqa: E402
from battle_helpers import put_ships_in_system, make_battle   # noqa: E402
from anw.war import engineio                      # noqa: E402
from anw.func import globals as game_globals      # noqa: E402

OUT = os.path.join(ROOT, 'web', 'public', 'demos')
MAX_TICKS = 7500  # 2.5 minutes: a demo that does not end on its own stops there
# distance between the two front lines: just outside weapon range, so the fighting starts within seconds
START_GAP = 70


def weapon_abrs(design):
    return set(w.myWeaponData.abr for q in design.quads.values() for w in q.weapons.values())


def pick(empire, hull, weapon=None, assault=False):
    """Id of the newest current design of `empire` with this hull abbreviation (and weapon abbreviation, or marines)."""
    found = [d for d in empire.shipDesigns.values()
             if d.obsolete == 0 and d.myShipHull.abr == hull and (weapon is None or weapon in weapon_abrs(d))
             and ((d.maxAssault > 0) == assault)]
    assert found, 'no design %s %s in empire %s' % (hull, weapon, empire.id)
    return sorted(found, key=lambda d: int(d.id))[-1].id


ARMADA_SIDE = [('HCO', 'HRG', 10, False), ('HCO', 'HGG', 4, False), ('DST', 'MPC', 4, False), ('SDN', 'HRG', 3, False),
               ('BCU', 'HPM', 3, False), ('DRN', 'MPM', 2, False), ('HCA', 'LNL', 2, False), ('LAS', 'APG', 2, True)]
# 250 ships a side for the stress test: the armada's mix, scaled up
STRESS_SIDE = [('HCO', 'HRG', 80, False), ('HCO', 'HGG', 35, False), ('DST', 'MPC', 35, False), ('SDN', 'HRG', 25, False),
               ('BCU', 'HPM', 25, False), ('DRN', 'MPM', 20, False), ('HCA', 'LNL', 15, False), ('LAS', 'APG', 15, True)]

# name, title, description, seed, {empire: [(hull, weapon, count, assault)]}, layout
SCENARIOS = [
    ('duel', 'Duel', 'One star destroyer against another: direct fire, anti-missile guns and shields.', 11,
     {'1': [('SDN', 'HRG', 1, False)], '2': [('SDN', 'HRG', 1, False)]}, 'lines'),
    ('line-battle', 'Line battle', 'Eight ships a side trade fire: heavy cruisers with railguns and star destroyers.', 12,
     {'1': [('HCO', 'HRG', 4, False), ('HCO', 'HGG', 2, False), ('DST', 'MPC', 2, False)],
      '2': [('HCO', 'HRG', 4, False), ('HCO', 'HGG', 2, False), ('DST', 'MPC', 2, False)]}, 'lines'),
    ('missile-storm', 'Missile storm', 'Missile boats against ships with anti-missile guns.', 13,
     {'1': [('BCU', 'HPM', 3, False), ('DRN', 'MPM', 2, False), ('HCO', 'MNT', 2, False)],
      '2': [('HCO', 'MNM', 3, False), ('HCO', 'HNM', 2, False), ('DST', 'MPC', 2, False)]}, 'lines'),
    ('drone-swarm', 'Drone swarm', 'Drone carriers launch their drones at a line of star destroyers.', 14,
     {'1': [('HCA', 'LNL', 3, False), ('HCO', 'HRG', 2, False)],
      '2': [('DST', 'MPC', 4, False), ('HCO', 'HGG', 1, False)]}, 'lines'),
    ('boarding', 'Boarding', 'Assault ships board and take enemy cruisers while their escorts keep the defenders busy.', 15,
     {'1': [('LAS', 'APG', 5, True), ('HCO', 'HRG', 3, False)],
      '2': [('HCO', 'HGG', 3, False)]}, 'lines'),
    ('armada', 'Armada', 'Thirty ships a side: every kind of ship in one big fight.', 16,
     {'1': ARMADA_SIDE, '2': ARMADA_SIDE}, 'lines'),
    ('skirmish', 'Skirmish', 'The line battle ships as they would meet in the game: two loose fleets closing from far apart.', 17,
     {'1': [('HCO', 'HRG', 4, False), ('HCO', 'HGG', 2, False), ('DST', 'MPC', 2, False)],
      '2': [('HCO', 'HRG', 4, False), ('HCO', 'HGG', 2, False), ('DST', 'MPC', 2, False)]}, 'fleets'),
    ('fleet-action', 'Fleet action', 'The armada as two fleets that arrive far apart and scattered, then close in.', 18,
     {'1': ARMADA_SIDE, '2': ARMADA_SIDE}, 'fleets'),
    ('stress', 'Stress test', 'Two hundred and fifty ships a side (for checking speed on big battles).', 19,
     {'1': STRESS_SIDE, '2': STRESS_SIDE}, 'fleets'),
]


def lay_out(request):
    """Two lines facing each other: empire 1 on the left looking east, empire 2 on the right looking west."""
    ships = request['battle']['ships']
    by_empire = {}
    for ship_id in sorted(ships, key=int):
        by_empire.setdefault(ships[ship_id]['empireId'], []).append(ship_id)
    for side, empire_id in enumerate(sorted(by_empire)):
        ids = by_empire[empire_id]
        per_column = min(10, len(ids))
        rows = per_column
        spacing = min(14.0, 150.0 / max(rows, 1))
        for k, ship_id in enumerate(ids):
            column, row = divmod(k, per_column)
            sign = -1 if side == 0 else 1
            ships[ship_id]['x'] = round(sign * (START_GAP / 2 + column * 9), 3)
            ships[ship_id]['y'] = round((row - (per_column - 1) / 2.0) * spacing, 3)
            ships[ship_id]['facing'] = 90 if side == 0 else 270


def lay_out_fleets(request, seed):
    """Two loose fleets well apart: each scattered at random over a disc that grows with its size, the line between their
    centres at a random angle, each ship facing the enemy fleet give or take 20 degrees."""
    ships = request['battle']['ships']
    rng = random.Random(seed)
    by_empire = {}
    for ship_id in sorted(ships, key=int):
        by_empire.setdefault(ships[ship_id]['empireId'], []).append(ship_id)
    empires = sorted(by_empire)
    axis = rng.uniform(0, 2 * math.pi)
    radii = [10 + 2.6 * math.sqrt(len(by_empire[e])) for e in empires]
    gap = 120 + sum(radii) * 0.5
    centres = []
    for side in range(len(empires)):
        d = gap / 2 * (-1 if side == 0 else 1)
        centres.append((math.cos(axis) * d + rng.uniform(-10, 10), math.sin(axis) * d + rng.uniform(-10, 10)))
    for side, empire_id in enumerate(empires):
        cx, cy = centres[side]
        ex, ey = centres[1 - side] if len(centres) > 1 else (0.0, 0.0)
        toward = math.degrees(math.atan2(ex - cx, ey - cy)) % 360  # compass: 0 north, 90 east
        placed = []
        for ship_id in by_empire[empire_id]:
            for _ in range(200):
                r = radii[side] * math.sqrt(rng.random())
                a = rng.uniform(0, 2 * math.pi)
                x, y = cx + math.cos(a) * r, cy + math.sin(a) * r
                if all((x - px) ** 2 + (y - py) ** 2 > 3.5 ** 2 for px, py in placed):
                    break
            placed.append((x, y))
            ships[ship_id]['x'] = round(x, 3)
            ships[ship_id]['y'] = round(y, 3)
            ships[ship_id]['facing'] = round((toward + rng.uniform(-20, 20)) % 360, 3)


def build(name, seed, plan, layout):
    galaxy = generate_galaxy()
    arena = galaxy.getMyCaptialSystem('1')
    for empire_id, groups in plan.items():
        empire = galaxy.empires[empire_id]
        ids = []
        for hull, weapon, count, assault in groups:
            ids += [pick(empire, hull, weapon, assault)] * count
        put_ships_in_system(galaxy, arena, empire_id, ids)
    # the game splits a fight of more than maxShipsPerBattle ships into several battles; the stress test wants them all in one
    total = sum(count for groups in plan.values() for _, _, count, _ in groups)
    cap = game_globals.maxShipsPerBattle
    game_globals.maxShipsPerBattle = max(cap, total)
    try:
        battle = make_battle(galaxy, arena, seed=0.3)
    finally:
        game_globals.maxShipsPerBattle = cap
    rules = engineio.build_rules(galaxy)
    request = engineio.build_request(battle, rules['version'],
                                     {'maxTicks': MAX_TICKS, 'keyframeInterval': 0, 'hashInterval': 0, 'record': True})
    request['battle']['seed'] = seed
    request['battle']['id'] = name
    request['battle']['systemOwner'] = '1'
    if layout == 'fleets':
        lay_out_fleets(request, seed)
    else:
        lay_out(request)
    return request, rules


if __name__ == '__main__':
    work = tempfile.mkdtemp()
    os.symlink(conftest.DATA_DIR, os.path.join(work, 'Data'))
    os.makedirs(os.path.join(work, 'Database', 'COSMICA1'))
    os.makedirs(os.path.join(work, 'Server'))
    os.chdir(os.path.join(work, 'Server'))
    os.makedirs(os.path.join(OUT, 'rules'), exist_ok=True)
    index = []
    version = None
    for name, title, description, seed, plan, layout in SCENARIOS:
        request, rules = build(name, seed, plan, layout)
        assert version in (None, rules['version']), 'the galaxies must share one rules version'
        version = rules['version']
        with open(os.path.join(OUT, '%s.request.json' % name), 'w') as f:
            json.dump(request, f, indent=1, sort_keys=True)
            f.write('\n')
        index.append({'id': name, 'title': title, 'description': description,
                      'ships': len(request['battle']['ships']), 'request': '%s.request.json' % name,
                      'recording': '%s.recording.json.gz' % name, 'rulesVersion': version})
        print('wrote', name, len(request['battle']['ships']), 'ships')
    engineio.write_rules(rules, os.path.join(OUT, 'rules'))
    with open(os.path.join(OUT, 'index.json'), 'w') as f:
        json.dump({'demos': index}, f, indent=1)
        f.write('\n')
