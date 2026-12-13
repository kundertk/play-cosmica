# Call the running legacy server over XML-RPC and print what comes back.
from __future__ import print_function
import sys, time
try:
    from xmlrpc.client import ServerProxy
except ImportError:       # Python 2
    from xmlrpclib import ServerProxy
import ast
from anw.func import funcs, globals

port = sys.argv[1] if len(sys.argv) > 1 else '8000'
galaxy = sys.argv[2] if len(sys.argv) > 2 else 'COSMICA1'
s = ServerProxy('http://localhost:%s' % port)

key = {'galaxyName': galaxy, 'empireID': '1', 'galaxyPass': '', 'empirePass': 'singleplayer',
       'ip': '127.0.0.1', 'round': 0, 'version': globals.currentVersion}
# wrong password and wrong version should be rejected (singleplayer skips the password check)
bad = dict(key, version='0.0')
try:
    print('login wrong version ->', s.login(bad))
except Exception as e:
    print('login wrong version raised', repr(e))

res = s.login(key)
print('login type', type(res).__name__, 'len', len(res))
data = ast.literal_eval(funcs.decompressString(res))
print('login keys:', sorted(data.keys()))
print('round', data['myGalaxy'].get('currentRound'), 'empires', len(data['allEmpires']),
      'systems', len(data['allSystems']), 'myShips', len(data['myShips']))
my = data['allEmpires']['1']
print('my empire keys sample:', sorted(my.keys())[:12])
key['key'] = my.get('key', '')
key['round'] = data['myGalaxy'].get('currentRound', 0)
print('session key present:', bool(key['key']), 'length', len(key['key']))

# argument order differs per method (see anwserver.py)
print('getEmpireUpdate ->', s.getEmpireUpdate(key, ['CR', 'AL']))
print('getGalaxyUpdate ->', s.getGalaxyUpdate(['currentRound', 'currentHoursLeft'], key))
print('getMailUpdate   ->', str(s.getMailUpdate(key, []))[:100])
print('getMarketOrders ->', str(s.getMarketOrders(key))[:100])

# does the session key actually matter?
print('getEmpireUpdate, bogus key ->', s.getEmpireUpdate(dict(key, key='bogus'), ['CR']))
print('getEmpireUpdate, no key    ->', s.getEmpireUpdate({k: v for k, v in key.items() if k != 'key'}, ['CR']))

# endRound calls the remote neurojump server before ending the round
t = time.time()
r = s.endRound(key)
print('endRound ->', repr(r)[:200], 'took %.1fs' % (time.time() - t))
