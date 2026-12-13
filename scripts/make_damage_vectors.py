"""Reference results of the Python hit and firing code, for engine/src/damage.ts and fire.ts.

Run inside the py3 container:   scripts/py3 run python scripts/make_damage_vectors.py
Writes engine/test/vectors/damage.json. The real Quad.takeHit and Weapon.fire / fireDirect / fireAMS
run on stand-in objects (the same stand-ins tests/test_war_quad.py uses).
"""
import json
import os
import random
import sys
import types
from types import SimpleNamespace as NS

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'Packages'))
sys.path.insert(0, os.path.join(ROOT, 'tests'))
from anw.func import globals as g  # noqa: E402
g.serverMode = 1
from anw.war.weapon import Weapon  # noqa: E402
from test_war_quad import make_quad  # noqa: E402

r = random.Random(20240604)


def hit_cases():
    out = []
    for _ in range(3000):
        shields = float(r.choice([0, 0, 10, 30, 100]))
        armor = float(r.choice([0, 0, 10, 40, 100]))
        atype = r.choice(['', 'energy', 'impact']) if armor else ''
        ncomp = r.randint(0, 5)
        comps = [float(r.choice([5, 10, 20, 50, 100])) for _ in range(ncomp)]
        isp = float(r.choice([5, 20, 100, 500]))
        sp = shields * r.choice([0, 0.5, 1])
        ap = armor * r.choice([0.3, 1])
        amount = float(r.choice([1, 5, 9, 15, 30, 31, 60, 100, 250, 600]))
        if r.random() < 0.2:
            amount += 0.5
        kind = r.choice(['energy', 'impact'])
        q, ship = make_quad(shields=shields, armor=armor, armor_type=atype, comps=comps, isp=isp)
        q.currentSP, q.currentAP = sp, ap
        before = list(q.components.keys())
        q.takeHit(amount, kind, None)
        removed = [k for k in before if k not in q.components]
        out.append({'in': {'sp': sp, 'ap': ap, 'typeAP': atype, 'components': comps, 'isp': isp, 'amount': amount, 'type': kind},
                    'out': {'sp': q.currentSP, 'ap': q.currentAP, 'components': [[k, q.components[k].currentHP] for k in sorted(q.components, key=int)],
                            'removed': removed, 'isp': ship.currentISP, 'destroyed': ship.destroyed,
                            'experience': ship.experience[0] if ship.experience else 0.0}})
    return out


class Target(NS):
    def takeHit(self, *args):
        self.hits.append(args)


def shot_cases():
    out = []
    rank = g.shipRank3
    to_hit, dodge = g.rankMods[rank]['toHit'], g.rankMods[rank]['droneDodge']
    for _ in range(1200):
        ams = r.random() < 0.3
        target_drone = r.random() < 0.4
        shooter_drone = r.random() < 0.15
        rolls = [r.randint(1, 100) for _ in range(2)]
        # make the interesting values common: exactly on the thresholds
        if r.random() < 0.3:
            rolls[0] = r.choice([to_hit, to_hit + 1])
        if r.random() < 0.3:
            rolls[1] = r.choice([dodge, dodge + 1])
        used = []

        def d100():
            used.append(rolls[len(used)])
            return rolls[len(used) - 1]
        tx, ty, tf = float(r.randint(-10, 10)), float(r.randint(-10, 10)), float(r.randint(0, 359))
        sx, sy = float(r.randint(-10, 10)), float(r.randint(-10, 10))
        target = Target(positions=['fore'] if target_drone else ['fore', 'aft', 'port', 'star'], posX=tx, posY=ty, facing=tf, hits=[], radius=1)
        stats = NS(incShotsDirect=lambda a: None, incShotsMissile=lambda: None)
        galaxy = NS(getNextD100=d100, empires={'1': NS(stats=stats)})
        ship = NS(myGalaxy=galaxy, myCaptain=NS(rank=rank), empireID='1', posX=sx, posY=sy,
                  positions=['fore'] if shooter_drone else ['fore', 'aft', 'port', 'star'], allWeaponsPowered=1)
        data = NS(AMS=1 if ams else 0, damage=17, direct='laser', missile='', ammo=0)
        w = NS(myShip=ship, myWeaponData=data, currentTarget=target, droneID='', currentAmmo=1, currentPower=10.0, currentLock=2.0,
               myQuad=NS(myParent=ship), createLaserLine=lambda *a: None)
        for name in ['fire', 'fireAMS', 'fireDirect']:
            setattr(w, name, types.MethodType(getattr(Weapon, name), w))
        w.fire()
        res = 'hit' if target.hits else ('dodged' if len(used) == 2 else 'miss')
        out.append({'in': {'ams': ams, 'targetIsDrone': target_drone, 'shooterIsDrone': shooter_drone, 'rolls': rolls, 'toHit': to_hit, 'droneDodge': dodge,
                           'shooter': {'x': sx, 'y': sy}, 'target': {'x': tx, 'y': ty, 'facing': tf}},
                    'out': {'result': res, 'rolls': len(used), 'hit': [a for a in target.hits[0] if not isinstance(a, NS)] if target.hits else None,
                            'ammoLoaded': bool(w.currentAmmo), 'power': w.currentPower, 'lock': w.currentLock, 'allPowered': bool(ship.allWeaponsPowered)}})
    return out


out = {'hits': hit_cases(), 'shots': shot_cases(), 'armorModifiers': {'reflectiveArmorModifier': g.reflectiveArmorModifier, 'impactArmorModifier': g.impactArmorModifier}}
path = os.path.join(ROOT, 'engine', 'test', 'vectors', 'damage.json')
with open(path, 'w') as f:
    json.dump(out, f, indent=1, sort_keys=True)
    f.write('\n')
from collections import Counter
print('wrote', path, len(out['hits']), len(out['shots']), Counter(c['out']['result'] for c in out['shots']),
      'destroyed', sum(c['out']['destroyed'] for c in out['hits']), 'removed', sum(bool(c['out']['removed']) for c in out['hits']))
