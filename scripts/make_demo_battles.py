"""Build the demo battles for the web viewer from the game's real ship designs.

Run inside the py3 container:   scripts/py3 run python scripts/make_demo_battles.py
(or the whole chain, including the engine runs that make the recordings: scripts/make_demos.sh)

Writes into web/public/demos/:
  index.json                 the list of demos (title, description, files)
  <name>.request.json        the engine request (what the server would send)
  rules/<version>.json       the rules file the requests name
The ships are real designs of the generated galaxy (empire 1 against empire 2). Only the starting positions are chosen here:
two lines facing each other, because the game's own starting positions come from the quadrant each fleet arrives from.
"""
from __future__ import print_function
import json
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests'))
sys.path.insert(0, os.path.join(ROOT, 'Packages'))

import conftest                                   # noqa: E402  sets serverMode
from conftest import generate_galaxy              # noqa: E402
from battle_helpers import put_ships_in_system, make_battle   # noqa: E402
from anw.war import engineio                      # noqa: E402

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


# name, title, description, seed, {empire: [(hull, weapon, count, assault)]}
SCENARIOS = [
    ('duel', 'Duel', 'One star destroyer against another: direct fire, anti-missile guns and shields.', 11,
     {'1': [('SDN', 'HRG', 1, False)], '2': [('SDN', 'HRG', 1, False)]}),
    ('line-battle', 'Line battle', 'Eight ships a side trade fire: heavy cruisers with railguns and star destroyers.', 12,
     {'1': [('HCO', 'HRG', 4, False), ('HCO', 'HGG', 2, False), ('DST', 'MPC', 2, False)],
      '2': [('HCO', 'HRG', 4, False), ('HCO', 'HGG', 2, False), ('DST', 'MPC', 2, False)]}),
    ('missile-storm', 'Missile storm', 'Missile boats against ships with anti-missile guns.', 13,
     {'1': [('BCU', 'HPM', 3, False), ('DRN', 'MPM', 2, False), ('HCO', 'MNT', 2, False)],
      '2': [('HCO', 'MNM', 3, False), ('HCO', 'HNM', 2, False), ('DST', 'MPC', 2, False)]}),
    ('drone-swarm', 'Drone swarm', 'Drone carriers launch their drones at a line of star destroyers.', 14,
     {'1': [('HCA', 'LNL', 3, False), ('HCO', 'HRG', 2, False)],
      '2': [('DST', 'MPC', 4, False), ('HCO', 'HGG', 1, False)]}),
    ('boarding', 'Boarding', 'Assault ships try to board and take enemy cruisers, under cover of escorts.', 15,
     {'1': [('LAS', 'APG', 3, True), ('HCO', 'HRG', 3, False)],
      '2': [('HCO', 'HRG', 3, False), ('DST', 'MPC', 2, False)]}),
    ('armada', 'Armada', 'Thirty ships a side: every kind of ship in one big fight.', 16,
     {'1': [('HCO', 'HRG', 10, False), ('HCO', 'HGG', 4, False), ('DST', 'MPC', 4, False), ('SDN', 'HRG', 3, False),
            ('BCU', 'HPM', 3, False), ('DRN', 'MPM', 2, False), ('HCA', 'LNL', 2, False), ('LAS', 'APG', 2, True)],
      '2': [('HCO', 'HRG', 10, False), ('HCO', 'HGG', 4, False), ('DST', 'MPC', 4, False), ('SDN', 'HRG', 3, False),
            ('BCU', 'HPM', 3, False), ('DRN', 'MPM', 2, False), ('HCA', 'LNL', 2, False), ('LAS', 'APG', 2, True)]}),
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


def build(name, seed, plan):
    galaxy = generate_galaxy()
    arena = galaxy.getMyCaptialSystem('1')
    for empire_id, groups in plan.items():
        empire = galaxy.empires[empire_id]
        ids = []
        for hull, weapon, count, assault in groups:
            ids += [pick(empire, hull, weapon, assault)] * count
        put_ships_in_system(galaxy, arena, empire_id, ids)
    battle = make_battle(galaxy, arena, seed=0.3)
    rules = engineio.build_rules(galaxy)
    request = engineio.build_request(battle, rules['version'],
                                     {'maxTicks': MAX_TICKS, 'keyframeInterval': 0, 'hashInterval': 0, 'record': True})
    request['battle']['seed'] = seed
    request['battle']['id'] = name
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
    for name, title, description, seed, plan in SCENARIOS:
        request, rules = build(name, seed, plan)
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
