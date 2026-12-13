from __future__ import print_function
# Generate a single-player test galaxy into ../Database/<name>. Run from Server/ (or Client/).
import os, sys
from anw.func import globals, storedata
globals.serverMode = 1
from anw.admin import generate

name = sys.argv[1] if len(sys.argv) > 1 else 'COSMICA1'
mapfile = sys.argv[2] if len(sys.argv) > 2 else '2player-quickstart.map'
os.makedirs(os.path.join('..', 'Database', name))
g = generate.GenerateGalaxy()
g.genGalaxy(dataPath=os.path.abspath('../Data') + '/', starMapFile=mapfile, playerList=['singleplayer'],
            doAI=1, galaxyName=name, serverPort=8000, playerGenData={})
storedata.saveToFile(g.getGalaxy(), os.path.join('..', 'Database', name, name + '.anw'))
if os.path.exists('client.data'):
    os.remove('client.data')
print('GENERATED %s' % name)
