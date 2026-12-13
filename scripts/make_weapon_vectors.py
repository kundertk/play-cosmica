"""Reference results of the Python power and weapon-readiness code, for engine/src/power.ts and weapons.ts.

Run inside the py3 container:   scripts/py3 run python scripts/make_weapon_vectors.py
Writes engine/test/vectors/weapons.json. The real Ship, Quad and Weapon methods run on stand-in objects.
Power sharing: Python has an accounting error (it subtracts the unused part of a share instead of the part
used), so each power case records whether Python's own numbers add up (`consistent`); the TypeScript
tests compare only those, and test the corrected rule by hand.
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
from anw.war.quad import Quad  # noqa: E402
from anw.war.weapon import Weapon  # noqa: E402

r = random.Random(20240603)
QUADS = ['fore', 'aft', 'port', 'star']


def power_cases():
    out = []
    for _ in range(800):
        n = r.randint(0, 6)
        ws = [dict(operational=r.random() < 0.85, ams=r.random() < 0.25, maxPower=float(r.choice([5, 10, 20, 40])), power=0.0) for _ in range(n)]
        for w in ws:
            w['power'] = float(r.choice([0, 0, 1, 3, w['maxPower'] * 0.5, w['maxPower']]))
        avail = float(r.choice([0, 0.5, 2, 7, 15, 30, 80, 500]))
        flag = r.random() < 0.15
        quads = {q: NS(weapons={}) for q in QUADS}
        objs = []
        for i, w in enumerate(ws):
            o = NS(operational=1 if w['operational'] else 0, currentPower=w['power'], myWeaponData=NS(maxPower=w['maxPower'], AMS=1 if w['ams'] else 0))
            quads[QUADS[i % 4]].weapons[str(i + 1)] = o
            objs.append((i % 4, i, o))
        # firing order: quadrants fore..star, weapon id order inside (ids are numeric strings)
        order = sorted(objs, key=lambda t: (t[0], t[1]))
        ws = [ws[i] for _, i, _ in order]
        s = NS(allWeaponsPowered=1 if flag else 0, quads=quads)
        ret = Ship.powerWeapons(s, 0.02, avail)
        gained = sum(o.currentPower - w['power'] for (_, _, o), w in zip(order, ws))
        out.append({'in': {'weapons': ws, 'avail': avail, 'allPowered': flag},
                    'out': {'left': ret, 'power': [o.currentPower for _, _, o in order], 'allPowered': bool(s.allWeaponsPowered)},
                    'consistent': abs(avail - ret - gained) < 1e-9})
    return out


def shield_cases():
    out = []
    ranks = list(g.rankMods.keys())
    for _ in range(500):
        rank = r.choice([k for k in ranks if 'kWtoSPfactor' in g.rankMods[k]])
        factor = g.rankMods[rank]['kWtoSPfactor']
        qs = []
        quads = {}
        for q in QUADS:
            mx = float(r.choice([0, 0, 100, 300, 500]))
            cur = float(r.choice([0, 0.25, 0.5, 0.9, 1.0])) * mx
            qs.append({'maxSP': mx, 'currentSP': cur})
            obj = NS(maxSP=mx, currentSP=cur, position=q, myParent=NS(updateMyGUIValue=lambda *a: None))
            obj.regenShields = types.MethodType(Quad.regenShields, obj)
            quads[q] = obj
        avail = float(r.choice([0, 0.5, 5, 40, 200, 3000]))
        s = NS(quads=quads, myCaptain=NS(rank=rank))
        ret = Ship.regenShields(s, 0.02, avail)
        out.append({'in': {'quads': qs, 'avail': avail, 'factor': factor},
                    'out': {'left': ret, 'currentSP': [quads[q].currentSP for q in QUADS]}})
    return out


def lock_cases():
    out = []
    for _ in range(300):
        interval = 0.02
        cur = round(r.choice([0, 0.5, 1.99, 2.0, 3.0]), 3)
        mx = r.choice([0, 1, 2, 2.5])
        op, alive = r.random() < 0.8, r.random() < 0.8
        has_target = r.random() < 0.9
        w = NS(operational=1 if op else 0, currentTarget=NS(alive=1 if alive else 0) if has_target else None, currentLock=cur, maxLock=mx)
        Weapon.lockTarget(w, interval)
        out.append({'in': {'lock': cur, 'maxLock': mx, 'operational': op, 'targetAlive': has_target and alive}, 'out': w.currentLock})
    return out


def pt():
    return float(r.randint(-25, 25))


def ready_cases():
    out = []
    for _ in range(1500):
        ntar = r.randint(1, 6)
        targets = [dict(alive=r.random() < 0.85, x=pt(), y=pt(), isAssault=r.random() < 0.2, underAssault=r.random() < 0.2) for _ in range(ntar)]
        tobjs = [NS(alive=1 if t['alive'] else 0, posX=t['x'], posY=t['y'], isAssault=1 if t['isAssault'] else 0, underAssault=1 if t['underAssault'] else 0) for t in targets]
        ship_target = r.choice([None] + list(range(ntar)))
        alt = r.sample(range(ntar), r.randint(0, ntar)) if r.random() < 0.6 else []
        ams = r.random() < 0.25
        ams_targets = r.sample(range(ntar), r.randint(0, ntar)) if ams else []
        wtarget = r.choice([None] + list(range(ntar)))
        mp = float(r.choice([5, 10]))
        needs_ammo = r.random() < 0.4
        loaded = r.random() < 0.4
        abr = 'MSL'
        n_pools = r.randint(0, 3)
        amounts = [r.choice([0, 0, 1, 2, 5]) for _ in range(n_pools)]
        ship_in = dict(x=pt(), y=pt(), facing=float(r.choice([0, 45, 90, 180, 270, 333])), target=ship_target, alternateTargets=alt)
        w_in = dict(operational=r.random() < 0.9, ams=ams, needsAmmo=needs_ammo, ammoLoaded=loaded, availAmmo=0,
                    power=float(r.choice([0, mp * 0.5, mp, mp])), maxPower=mp, lock=float(r.choice([0, 1.0, 2.0])), maxLock=float(r.choice([0, 1.0, 2.0])),
                    target=wtarget, direction=float(r.choice([0, 90, 180, 270, 45])), distance=round(r.choice([0, 0.1, 0.3]), 3),
                    facing=float(r.choice([0, 90, 180, 270])), range=float(r.choice([10, 20, 40, 60])), arc=float(r.choice([30, 90, 180, 360])))
        # build Python objects
        quads = {q: NS(components={}) for q in QUADS}
        for i, a in enumerate(amounts):
            quads[QUADS[i % 4]].components[str(i + 1)] = NS(myComponentData=NS(abr=abr + 'A'), currentAmount=a)
        pools_order = [(i % 4, i) for i in range(n_pools)]
        pools_order.sort()
        ship = NS(currentTarget=tobjs[ship_target] if ship_target is not None else None, alternateTargets=[tobjs[i] for i in alt],
                  amsTargets=[tobjs[i] for i in ams_targets], posX=ship_in['x'], posY=ship_in['y'], facing=ship_in['facing'],
                  positions=QUADS, quads=quads)
        wp = NS(operational=1 if w_in['operational'] else 0, myWeaponData=NS(maxPower=mp, ammo=1 if needs_ammo else 0, AMS=1 if ams else 0, range=w_in['range'], arc=w_in['arc'], abr=abr),
                currentPower=w_in['power'], currentAmmo=1 if loaded else 0, availAmmo=0,
                currentTarget=tobjs[wtarget] if wtarget is not None else None, currentLock=w_in['lock'], maxLock=w_in['maxLock'],
                direction=w_in['direction'], distance=w_in['distance'], facing=w_in['facing'],
                myShip=ship, myQuad=NS(myParent=ship))
        for name in ['preFireCheck', 'aquireTarget', 'aquireShipTarget', 'aquireMissileTarget', 'checkIfTargetBeingAssaulted', 'loadAmmo', 'targetInRangeArc', 'getMyXY', 'getMyFacing']:
            setattr(wp, name, types.MethodType(getattr(Weapon, name), wp))
        res = wp.preFireCheck()
        out.append({'in': {'ship': ship_in, 'weapon': w_in, 'targets': targets, 'amsTargets': ams_targets, 'pools': [amounts[i] for _, i in pools_order]},
                    'out': {'ready': bool(res), 'target': None if wp.currentTarget is None else tobjs.index(wp.currentTarget),
                            'ammoLoaded': bool(wp.currentAmmo), 'availAmmo': wp.availAmmo, 'operational': bool(wp.operational),
                            'pools': [quads[QUADS[i % 4]].components[str(i + 1)].currentAmount for _, i in pools_order]}})
    return out


out = {'power': power_cases(), 'shields': shield_cases(), 'lock': lock_cases(), 'ready': ready_cases()}
path = os.path.join(ROOT, 'engine', 'test', 'vectors', 'weapons.json')
with open(path, 'w') as f:
    json.dump(out, f, indent=1, sort_keys=True)
    f.write('\n')
print('wrote', path, {k: len(v) for k, v in out.items()}, 'power consistent:', sum(c['consistent'] for c in out['power']),
      'ready true:', sum(c['out']['ready'] for c in out['ready']))
