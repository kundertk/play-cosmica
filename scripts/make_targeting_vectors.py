"""Reference results of the Python targeting code (anw.war.ship.Ship), for engine/src/targeting.ts.

Run inside the py3 container:   scripts/py3 run python scripts/make_targeting_vectors.py
Writes engine/test/vectors/targeting.json. The real Ship methods run on small stand-in objects, so the
results are what the game code gives. Cases where the Python code has a known bug (the mode after
'no target') are not in the file; the TypeScript tests cover those by hand.
"""
import json
import os
import random
import sys
import types
from types import SimpleNamespace as NS

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'Packages'))
from anw.func import globals as g  # noqa: E402
g.serverMode = 1
from anw.war.ship import Ship  # noqa: E402

r = random.Random(20240602)
ABRS = ['INT', 'COR', 'FRG', 'BFR', 'HCU', 'BCU', 'ECA', 'HCA', 'BCA', 'LAS', 'HAS', 'BAS', 'DRN', 'ESH']


def pt():
    # coarse grid so that equal distances happen
    return float(r.randint(-20, 20))


def candidate():
    return dict(alive=r.random() < 0.8, x=pt(), y=pt(), hullAbr=r.choice(ABRS), isAssault=r.random() < 0.2,
                isTransport=r.random() < 0.15, underAssault=r.random() < 0.15, isDrone=r.random() < 0.15)


def galaxy_for(cands):
    ships = {}
    for i, c in enumerate(cands):
        ships[str(i)] = NS(alive=1 if c['alive'] else 0, posX=c['x'], posY=c['y'], myShipHull=NS(abr=c['hullAbr']),
                           underAssault=1 if c['underAssault'] else 0, isTransport=1 if c['isTransport'] else 0,
                           isAssault=1 if c['isAssault'] else 0, positions=['fore'] if c['isDrone'] else ['fore', 'aft', 'port', 'star'])
    return NS(ships=ships, shipsUnderAssault=lambda: 0, endSimulation=lambda e: None)


def stub(cands, abr, x, y):
    s = NS(myShipHull=NS(abr=abr), posX=x, posY=y, targets=[str(i) for i in range(len(cands))], myGalaxy=galaxy_for(cands),
           underAssault=0, currentTarget=None, empireID='1')
    s.getNearestPreference = types.MethodType(Ship.getNearestPreference, s)
    return s


def index_of(s, target):
    return -1 if target is None else int(next(k for k, v in s.myGalaxy.ships.items() if v is target))


def main():
    out = {'preference': g.targetPreference}
    nearest = []
    for _ in range(600):
        cands = [candidate() for _ in range(r.randint(0, 8))]
        abr, x, y = r.choice(ABRS), pt(), pt()
        s = stub(cands, abr, x, y)
        nearest.append({'in': {'x': x, 'y': y, 'hullAbr': abr, 'candidates': cands}, 'out': index_of(s, Ship.getNearestTarget(s))})
    out['nearest'] = nearest

    assault = []
    for _ in range(400):
        cands = [candidate() for _ in range(r.randint(0, 8))]
        x, y = pt(), pt()
        s = stub(cands, 'ASH', x, y)
        res = Ship.setAssaultTarget(s)
        assault.append({'in': {'x': x, 'y': y, 'candidates': cands}, 'out': index_of(s, res)})
    out['assault'] = assault

    modes = []
    for _ in range(600):
        isAssault = r.random() < 0.25
        maxISP = r.choice([100.0, 250.0, 400.0])
        inp = dict(hasTarget=True, finishedAssault=False, isAssault=isAssault, canEscape=True, activeWeapons=r.choice([0, 1, 2, 3]),
                   currentISP=float(r.choice([0.3, 0.6, 0.69, 0.7, 0.71, 0.9, 1.0])) * maxISP, maxISP=maxISP,
                   targetRange=float(r.randint(0, 60)), range=float(r.choice([10, 20, 30, 99999])))
        s = NS(name='s', log=NS(debug=lambda m: None), currentTarget=NS(name='t', posX=inp['targetRange'], posY=0.0), finishedAssault=0,
               isAssault=1 if isAssault else 0, activeWeapons=[0] * inp['activeWeapons'], currentISP=inp['currentISP'],
               myShipHull=NS(maxISP=maxISP), posX=0.0, posY=0.0, range=inp['range'], mode='close',
               myGalaxy=NS(count=0), __module__='anw.war.ship')
        Ship.setMode(s)
        modes.append({'in': inp, 'out': s.mode})
        # drones (a subclass in Python) never run away
        d = dict(inp, canEscape=False)
        s2 = NS(**dict(s.__dict__, mode='close', __module__='anw.war.drone'))
        Ship.setMode(s2)
        modes.append({'in': d, 'out': s2.mode})
    out['modes'] = modes

    rot = []
    for _ in range(800):
        mode = r.choice(['close', 'escape', 'engage', 'assault'])
        x, y, facing = round(r.uniform(-250, 250), 3), round(r.uniform(-250, 250), 3), round(r.uniform(0, 360), 3)
        has_target = r.random() < 0.9
        tx, ty = pt(), pt()
        wf = round(r.uniform(0, 360), 3)
        kind = r.choice(['none', 'ready', 'active'])
        weapon = NS(getMyFacing=lambda: wf)
        s = NS(posX=x, posY=y, facing=facing, mode=mode, currentTarget=NS(posX=tx, posY=ty) if has_target else None,
               readyWeapons=[weapon] if kind == 'ready' else [], activeWeapons=[weapon] if kind == 'active' else [],
               myGalaxy=NS(worldWidth=200, worldHeight=200), dRotation=0)
        s.isOutsideBorder = types.MethodType(Ship.isOutsideBorder, s)
        Ship.rotateToTarget(s)
        rot.append({'in': dict(x=x, y=y, facing=facing, outsideBorder=bool(s.isOutsideBorder()), mode=mode,
                               target={'x': tx, 'y': ty} if has_target else None, weaponFacing=wf if kind != 'none' else None),
                    'out': s.dRotation})
    out['rotate'] = rot

    ticks = []
    for goal in range(0, 8):
        calls = []
        s = NS(retargetGoal=goal, retargetCount=goal, setCurrentTarget=lambda: calls.append(1), setMode=lambda: None)
        fired = []
        for t in range(60):
            n = len(calls)
            Ship.retarget(s)
            fired.append(len(calls) > n)
        ticks.append({'goal': goal, 'fired': fired})
    out['retarget'] = ticks

    assault_rule = []
    for bits in range(32):
        isA, eA, uA, eU, cur = [bool(bits >> k & 1) for k in range(5)]
        enemy = NS(isAssault=int(eA), underAssault=int(eU))
        called = []
        s = NS(isAssault=int(isA), underAssault=int(uA), currentTarget=enemy if cur else None,
               myGalaxy=NS(setupAssaultBattle=lambda a, b: called.append(1)))
        Ship.shallIAssault(s, enemy)
        assault_rule.append({'in': dict(isAssault=isA, enemyIsAssault=eA, underAssault=uA, enemyUnderAssault=eU, targetsEnemy=cur), 'out': bool(called)})
    out['mayAssault'] = assault_rule

    path = os.path.join(ROOT, 'engine', 'test', 'vectors', 'targeting.json')
    with open(path, 'w') as f:
        json.dump(out, f, indent=1, sort_keys=True)
        f.write('\n')
    print('wrote', path, {k: len(v) for k, v in out.items() if isinstance(v, list)})


main()
