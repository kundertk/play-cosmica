from __future__ import print_function
# Smoke test for the legacy Python 2.7 environment. Run via `scripts/legacy smoke`.
import os
from anw.func import globals
globals.serverMode = 1
from anw.aw import galaxy
from anw.server import anwserver
from anw.war import shipsimulator
from anw.client.app import Application
from anw.admin import generate

print('imports ok, version ' + globals.currentVersion + globals.currentVersionTag)
g = generate.GenerateGalaxy()
g.genGalaxy(dataPath=os.path.abspath('../Data') + '/', starMapFile='2player-quickstart.map',
            playerList=['singleplayer'], doAI=1, galaxyName='SMOKE', serverPort=8000, playerGenData={})
gal = g.getGalaxy()
assert len(gal.empires) == 3 and len(gal.systems) == 31, (len(gal.empires), len(gal.systems))
print('SMOKE OK: galaxy %s, %d empires, %d systems' % (gal.name, len(gal.empires), len(gal.systems)))

# genGalaxy writes client.data into the working directory; remove it
if os.path.exists('client.data'):
    os.remove('client.data')
