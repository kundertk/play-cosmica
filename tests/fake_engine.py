"""A stand-in for the Node engine command, for testing the Python side that starts it.

Usage: python fake_engine.py <mode>
  ok        answer with an all-alive result       slow     wait 0.5 s, then answer like ok
  error     answer {"ok": false, ...}             crash    exit with status 1
  garbage   print text that is not JSON           hang     never finish
  file:<path>  answer with the result stored in that JSON file
"""
import json
import sys
import time

mode = sys.argv[1]
request = json.load(sys.stdin)
battle = request['battle']

if mode.startswith('file:'):
    with open(mode[5:]) as f:
        stored = json.load(f)
    print(json.dumps({'ok': True, 'result': stored, 'stats': {'elapsedMs': 1, 'ticks': stored['ticks']}}))
    sys.exit(0)
if mode == 'crash':
    sys.stderr.write('boom\n')
    sys.exit(1)
if mode == 'garbage':
    print('not json at all')
    sys.exit(0)
if mode == 'hang':
    time.sleep(60)
if mode == 'error':
    print(json.dumps({'ok': False, 'error': {'code': 'badRequest', 'message': 'no ships'}}))
    sys.exit(0)
if mode == 'slow':
    time.sleep(0.5)
result = {
    'protocol': 1, 'battleId': battle['id'], 'ticks': 0, 'endedBy': 'allEmpiresDone', 'log': ['fake'],
    'finalHash': '',
    'ships': dict((sid, {'alive': True, 'takenOverBy': '', 'currentISP': s['currentISP']})
                  for sid, s in battle['ships'].items()),
    'captains': dict((cid, {'experience': c['experience']}) for cid, c in battle['captains'].items()),
}
print(json.dumps({'ok': True, 'result': result, 'stats': {'elapsedMs': 1, 'ticks': 0}}))
