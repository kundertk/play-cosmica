from __future__ import print_function
# Build a small ship battle in the legacy code, run it several times, and compare results.
# Run from Server/ inside the legacy container (see `scripts/legacy battle-test`).
import os, sys, random, hashlib, shutil
from anw.func import globals, storedata
globals.serverMode = 1
from anw.admin import generate

NAME = 'COSMICA1'
SHIPS_PER_SIDE = int(sys.argv[1]) if len(sys.argv) > 1 else 3
DB = os.path.join('..', 'Database', NAME)
if os.path.exists(DB):
    shutil.rmtree(DB)
os.makedirs(DB)

# --- build galaxy and put both empires' ships in one system
g = generate.GenerateGalaxy()
g.genGalaxy(dataPath=os.path.abspath('../Data') + '/', starMapFile='2player-quickstart.map',
            playerList=['singleplayer'], doAI=1, galaxyName=NAME, serverPort=8000, playerGenData={})
gal = g.getGalaxy()
sys.stdout.flush()
home = [s for s in gal.systems.values() if s.myEmpireID == '1'][0]
print('BATTLE SYSTEM %s (id %s), owner empire %s' % (home.name, home.id, home.myEmpireID))
for eid in ('1', '2'):
    emp = gal.empires[eid]
    # armed, mobile designs only (many default designs are transports or stardocks)
    designs = sorted([d for d, sd in emp.shipDesigns.items() if sd.totalWeapPower > 0 and sd.thrust > 0 and sd.maxAssault == 0],
                     key=lambda d: int(d))
    assert designs, 'no armed designs for empire %s' % eid
    print('empire %s armed designs: %s' % (eid, [(d, emp.shipDesigns[d].name) for d in designs][:6]))
    for i in range(SHIPS_PER_SIDE):
        ship = home.addShip(1, eid, designs[i % len(designs)], addCadet=0)
        assert not isinstance(ship, str), ship
        ship.fromSystem = ship.toSystem = home.id
print('ships in galaxy:', len(gal.ships))
gal.genShipBattle(home.id)
print('ship battles:', gal.shipBattles)
assert gal.shipBattles, 'no battle generated'
battleID = list(gal.shipBattles.keys())[0]
storedata.saveToFile(gal, os.path.join(DB, NAME + '.anw'))
# NOTE: the simulator reads weapon/hull/component data from ./client.data (written by genGalaxy),
# so it must stay until the end.

# --- run the same battle repeatedly
def fingerprint(gal):
    parts = []
    for sid in sorted(gal.ships.keys()):
        parts.append((sid, repr(sorted(gal.ships[sid].getMyShipInfo().items()))))
    for cid in sorted(gal.captains.keys()):
        parts.append((cid, gal.captains[cid].experience))
    return hashlib.md5(repr(parts).encode('utf-8')).hexdigest(), len(gal.ships)

def run(label, globalSeed):
    random.seed(globalSeed)
    gal = storedata.loadFromFile(os.path.join(DB, NAME + '.anw'))
    battle = storedata.loadFromFile(os.path.join(DB, battleID + '.ship'))
    from anw.client.app import Application
    from anw.war import shipsimulator
    app = Application('', '', '', '', battle, glow=0)
    app.loadGame()
    app.setIntervalValue(globals.intervalValue)
    battle.setData(gal.componentdata, gal.shiphulldata, gal.dronehulldata, gal.weapondata)
    mode = shipsimulator.ShipSimulator(app.game, battle, False, gal)
    n = 0
    while mode.update(globals.intervalValue) != 0:
        n += 1
    fp, nships = fingerprint(gal)
    log = hashlib.md5('\n'.join(mode.resultList).encode('utf-8')).hexdigest()
    print('%-22s ticks=%d count=%d ships_left=%d galaxy=%s log=%s (%d lines)' %
          (label, n, mode.count, nships, fp[:10], log[:10], len(mode.resultList)))
    if label.startswith('run A'):
        for line in mode.resultList:
            print('   LOG: ' + line[:230])
        mine = [sid for sid in battle.shipsDict.keys()]
        left = [(sid, gal.ships[sid].empireID, gal.ships[sid].name) for sid in sorted(mine, key=int) if sid in gal.ships]
        print('   battle ships: %d, survivors: %s' % (len(mine), left))
    return (mode.count, fp, log)

results = [run('run A (global seed 1)', 1), run('run B (global seed 1)', 1),
           run('run C (global seed 99)', 99), run('run D (global seed 12345)', 12345)]
print('seed in battle file:', storedata.loadFromFile(os.path.join(DB, battleID + '.ship')).seed)
print('ALL IDENTICAL' if len(set(results)) == 1 else 'RESULTS DIFFER: %d distinct' % len(set(results)))

shutil.rmtree(DB)
for f in os.listdir('.'):
    if f == 'client.data' or (f.startswith('shipBattles') and f.endswith('.log')):
        os.remove(f)
