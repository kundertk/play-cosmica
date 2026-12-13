"""Reference flights of the Python Missile class, for engine/src/missile.ts.

Run inside the py3 container:   scripts/py3 run python scripts/make_missile_vectors.py
Writes engine/test/vectors/missile.json. A real Missile flies at a target that moves in a straight
line; its position, heading and state are recorded every tick.
"""
import json
import os
import random
import sys
from types import SimpleNamespace as NS

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'Packages'))
from anw.func import globals as g  # noqa: E402
g.serverMode = 1
from anw.war.missile import Missile  # noqa: E402

r = random.Random(20240605)


def flight(case):
    target = NS(posX=case['target']['x'], posY=case['target']['y'], alive=1)
    wd = NS(speed=case['weaponSpeed'], tracking=case['tracking'], ammoHP=case['hp'], missile='energy', damage=10)
    ship = NS(collidemask=1, myCaptain=NS(rank=case['rank']))
    w = NS(currentTarget=target, myWeaponData=wd, myQuad=NS(myParent=ship), myShip=ship)
    m = Missile(w, case['x'], case['y'])
    removed = []
    m.world = NS(removeMissile=lambda mm: removed.append(1))
    track = []
    for t in range(case['ticks']):
        if case['targetDiesAt'] == t:
            target.alive = 0
        target.posX += case['velocity'][0]
        target.posY += case['velocity'][1]
        if m.alive:
            m.update(g.intervalValue, m.world)
        track.append([round(m.posX, 9), round(m.posY, 9), m.facing % 360, bool(m.alive)])
    return {'speed': m.accel, 'expireGoal': m.expireGoal, 'startFacing': track[0][2] if track else 0, 'track': track}


cases = []
for _ in range(120):
    tracking = r.choice([0, 0, 1, 2, 3])
    c = {'x': round(r.uniform(-20, 20), 3), 'y': round(r.uniform(-20, 20), 3), 'target': {'x': round(r.uniform(-60, 60), 3), 'y': round(r.uniform(-60, 60), 3)},
         'velocity': [round(r.uniform(-0.05, 0.05), 4), round(r.uniform(-0.05, 0.05), 4)], 'weaponSpeed': r.choice([3.0, 5.0, 8.0]),
         'tracking': tracking, 'hp': r.choice([1, 5, 10]), 'rank': r.choice([g.shipRank0, g.shipRank2, g.shipRank5]),
         'ticks': r.choice([300, 700, 1300]), 'targetDiesAt': r.choice([-1, -1, 100, 400])}
    cases.append({'in': c, 'out': flight(c)})
out = {'interval': g.intervalValue, 'cases': cases, 'droneMultiplier': g.missileHitDroneMultiplier,
       'rankSpeed': {k: g.rankMods[k]['missileSpeed'] for k in g.rankMods if 'missileSpeed' in g.rankMods[k]}}
path = os.path.join(ROOT, 'engine', 'test', 'vectors', 'missile.json')
with open(path, 'w') as f:
    json.dump(out, f, indent=1, sort_keys=True)
    f.write('\n')
print('wrote', path, len(cases))
