# ---------------------------------------------------------------------------
# Cosmica - All rights reserved by NeuroJump Trademark 2018
# engineio.py
# ---------------------------------------------------------------------------
# The interface between the Python game server and the battle engine
# (see docs/battle-interface.md and the JSON Schema files in schema/).
#
#   build_rules(...)          -> rules file (components, hulls, weapons, constants)
#   build_request(...)        -> what the server sends the engine for one battle
#   result_from_simulator(..) -> a result in the new format, from the LEGACY Python simulator
#                                (the reference implementation until the Node engine exists)
#   apply_result(...)         -> applies an engine result to the galaxy (the work the old
#                                ShipSimulator.updateMyGalaxy did)
#
# Everything here is plain data (dict, list, str, int, float, bool, None) so it can be
# written as JSON.
# ---------------------------------------------------------------------------
import concurrent.futures
import hashlib
import json
import os
import subprocess

from anw.func import globals, funcs
from anw.war import shiphulldata

PROTOCOL = 1

# Default options sent to the engine.
DEFAULT_OPTIONS = {
    'maxTicks': 40000,        # same limit as ShipSimulator.maxCount
    'keyframeInterval': 300,  # ticks between saved states (0 = none)
    'hashInterval': 100,      # ticks between state hashes (0 = none)
    'record': False,          # write keyframes and events (the engine decides where)
}

# Names in anw.func.globals that the battle rules use. They are copied into the rules file.
RULE_CONSTANT_NAMES = [
    'intervalValue', 'rankMods', 'shipRank0', 'shipRank1', 'shipRank2', 'shipRank3', 'shipRank4',
    'shipRank5', 'shipRank6', 'shipRank7', 'reflectiveArmorModifier', 'impactArmorModifier',
    'targetPreference', 'quadAngles', 'midQuadDistance', 'maxRotation', 'maxAccel',
    'battlemapQuadSize', 'battlemapQuadrants', 'weaponLimitations', 'componentLimitations',
    'weaponComponent', 'missileHitDroneMultiplier', 'hardPoints', 'droneRotation', 'droneAccel',
    'alternateTargetRadius', 'battleWorldWidth', 'battleWorldHeight', 'diplomacy', 'armyRank0', 'armyRank1', 'armyRank2', 'armyRank3',
    'armyRank4',
]

# Fields of the data tables that cost, description or tech tree handling use but the engine does not.
_NOT_FOR_ENGINE = ('description', 'techReq', 'costCR', 'costAL', 'costEC', 'costIA')


def jsonable(value):
    """Convert to plain JSON types: dict keys become strings, tuples become lists."""
    if isinstance(value, dict):
        return dict((str(k), jsonable(v)) for k, v in value.items())
    if isinstance(value, (list, tuple)):
        return [jsonable(v) for v in value]
    if isinstance(value, bool) or value is None or isinstance(value, (int, float, str)):
        return value
    raise TypeError('cannot convert %r to JSON' % (value,))


def canonical_json(value):
    """The one text form used for hashing: sorted keys, no spaces."""
    return json.dumps(value, sort_keys=True, separators=(',', ':'))


def _table(objects):
    rows = {}
    for key, obj in objects.items():
        row = obj.getMyInfoAsDict()
        for name in _NOT_FOR_ENGINE:
            row.pop(name, None)
        rows[str(key)] = jsonable(row)
    return rows


def build_rules(galaxy):
    """The rules file: everything the engine needs that is the same for every battle."""
    constants = dict((name, getattr(globals, name)) for name in RULE_CONSTANT_NAMES)
    constants['droneHardPoints'] = shiphulldata.DroneHullData({'abr': 'DRN'}).hardPoints   # fixed in the class, not in globals
    rules = {
        'protocol': PROTOCOL,
        'constants': jsonable(constants),
        'components': _table(galaxy.componentdata),
        'shipHulls': _table(galaxy.shiphulldata),
        'droneHulls': _table(galaxy.dronehulldata),
        'weapons': _table(galaxy.weapondata),
    }
    rules['version'] = rules_version(rules)
    return rules


def rules_version(rules):
    """A short fingerprint of the rules content (the 'version' field itself is left out)."""
    content = dict((k, v) for k, v in rules.items() if k != 'version')
    return hashlib.sha256(canonical_json(content).encode('utf-8')).hexdigest()[:16]


def seed_to_int(seed):
    """ShipBattle.seed is a float in [0, 1); the engine takes an unsigned 32 bit integer."""
    if isinstance(seed, int):
        return seed & 0xFFFFFFFF
    return int(seed * 4294967296.0) & 0xFFFFFFFF


def _sorted_ids(ids):
    return funcs.sortStringList(list(ids))


def _design(design_info):
    """A ship or drone design in primary data only (no derived totals)."""
    quads = {}
    for position, quad in design_info['quads'].items():
        components = []
        for component_id in _sorted_ids(quad['components'].keys()):
            component = quad['components'][component_id]
            row = {'id': component['id'], 'type': component['type']}
            if component['weaponID'] != '':
                row['weaponId'] = component['weaponID']
            components.append(row)
        weapons = []
        for weapon_id in _sorted_ids(quad['weapons'].keys()):
            weapon = quad['weapons'][weapon_id]
            row = {'id': weapon['id'], 'type': weapon['type'], 'facing': float(weapon['facing'])}
            if weapon['droneID'] != '':
                row['droneDesignId'] = weapon['droneID']
            weapons.append(row)
        quads[position] = {'components': components, 'weapons': weapons}
    return {'id': design_info['id'], 'name': design_info['name'],
            'hullId': design_info['shipHullID'], 'quads': quads}


def _missing_components(ship_info, design_info):
    """Component ids a ship has lost compared with its design (destroyed in earlier battles)."""
    missing = {}
    for position, design_quad in design_info['quads'].items():
        have = set(ship_info['quads'][position]['components'].keys())
        lost = [cid for cid in _sorted_ids(design_quad['components'].keys()) if cid not in have]
        if lost:
            missing[position] = lost
    return missing


def build_request(battle, rules_version_name, options=None):
    """The request for one battle: snapshot + rules version + options.
    `battle` is a war.shipbattle.ShipBattle."""
    merged = dict(DEFAULT_OPTIONS)
    merged.update(options or {})
    empires = {}
    for empire_id, empire in battle.empiresDict.items():
        empires[empire_id] = {
            'id': empire_id, 'name': empire['name'], 'color1': empire['color1'], 'color2': empire['color2'],
            'shipDesigns': dict((did, _design(d)) for did, d in empire['shipDesigns'].items()),
            'droneDesigns': dict((did, _design(d)) for did, d in empire['droneDesigns'].items()),
        }
    ships = {}
    for ship_id, ship in battle.shipsDict.items():
        design_info = battle.empiresDict[ship['empireID']]['shipDesigns'][ship['designID']]
        row = {'id': ship['id'], 'name': ship['name'], 'designId': ship['designID'],
               'captainId': ship['captainID'], 'empireId': ship['empireID'],
               'fromSystem': ship['fromSystem'], 'isTransport': bool(ship['isTransport']),
               'currentISP': float(ship['currentISP']),
               'x': float(ship['posX']), 'y': float(ship['posY']), 'facing': float(ship['facing']),
               'targets': list(ship['targets'])}
        missing = _missing_components(ship, design_info)
        if missing:
            row['missingComponents'] = missing
        ships[ship_id] = row
    captains = {}
    for captain_id, captain in battle.captainsDict.items():
        captains[captain_id] = {'id': captain['id'], 'name': captain['name'],
                                'empireId': captain['empireID'], 'experience': float(captain['experience'])}
    return {
        'protocol': PROTOCOL,
        'rulesVersion': rules_version_name,
        'options': merged,
        'battle': {
            'id': battle.id, 'round': battle.round, 'systemId': battle.systemID,
            'systemName': battle.systemName, 'systemOwner': str(battle.empireID), 'seed': seed_to_int(battle.seed),
            'empires': empires, 'ships': ships, 'captains': captains,
        },
    }


def result_from_simulator(mode, battle, ticks, max_ticks):
    """Build a result in the new format from a FINISHED legacy `ShipSimulator`.
    Used as the reference until the Node engine exists. `ticks` is how many times the caller
    called `mode.update` (the simulator's own `count` is set to its maximum when a side runs out
    of targets, so it cannot tell how long the battle really was). `mode.updateMyGalaxy` should
    not have changed the galaxy (run the simulator with it disabled) if the result is applied
    afterwards."""
    ships = {}
    captains = {}
    for ship_id in battle.shipsDict:
        sim_ship = mode.ships[ship_id]
        design_info = battle.empiresDict[battle.shipsDict[ship_id]['empireID']]['shipDesigns'][
            battle.shipsDict[ship_id]['designID']]
        missing = {}
        for position, design_quad in design_info['quads'].items():
            have = set(sim_ship.quads[position].components.keys())
            lost = [cid for cid in _sorted_ids(design_quad['components'].keys()) if cid not in have]
            if lost:
                missing[position] = lost
        row = {'alive': bool(sim_ship.alive), 'takenOverBy': sim_ship.takenOverByEmpire,
               'currentISP': float(sim_ship.currentISP)}
        if missing:
            row['missingComponents'] = missing
        ships[ship_id] = row
        captains[sim_ship.captainID] = {'experience': float(sim_ship.myCaptain.experience)}
    return {
        'protocol': PROTOCOL,
        'battleId': battle.id,
        'ticks': int(ticks),
        'endedBy': 'maxTicks' if ticks >= max_ticks else 'allEmpiresDone',
        'log': list(mode.resultList),
        'ships': ships,
        'captains': captains,
        'finalHash': '',
    }


# Whether surviving ships keep the structure damage (currentISP) they took. The old code never
# copied it back to the galaxy ship (only the quadrants), so damage to the hull's internal
# structure was forgotten after a battle. Kept as it was; flip to True to make it persist.
APPLY_STRUCTURE_DAMAGE = False


def apply_result(galaxy, battle, result):
    """Apply an engine result to the galaxy: remove destroyed ships, keep lost components,
    set captain experience, hand over captured ships, destroy regiments on destroyed transports
    and mail the battle log to every empire involved. Mirrors the old ShipSimulator.updateMyGalaxy."""
    if result.get('protocol') != PROTOCOL:
        raise ValueError('unsupported protocol %r' % (result.get('protocol'),))
    if result.get('battleId') != battle.id:
        raise ValueError('result is for battle %r, not %r' % (result.get('battleId'), battle.id))

    ships = result['ships']
    # first pass: mark destroyed ships (as updateShipsInGalaxy did)
    for ship_id, row in ships.items():
        if ship_id in galaxy.ships and not row['alive']:
            galaxy.ships[ship_id].alive = 0

    for ship_id in _sorted_ids(ships.keys()):
        row = ships[ship_id]
        if ship_id not in galaxy.ships:
            continue
        galaxy_ship = galaxy.ships[ship_id]
        if not row['alive']:
            if battle.shipsDict[ship_id]['isTransport'] == 1:
                _destroy_regiments_on_transport(galaxy, battle, galaxy_ship)
            else:
                galaxy.removeShip(ship_id)
            continue
        captain_id = galaxy_ship.captainID
        if captain_id in result['captains']:
            galaxy.captains[captain_id].setExperience(result['captains'][captain_id]['experience'])
        for position, lost_ids in row.get('missingComponents', {}).items():
            quad = galaxy_ship.quads[position]
            for component_id in lost_ids:
                quad.components.pop(component_id, None)
            quad.setMyStatus()
        if APPLY_STRUCTURE_DAMAGE:
            galaxy_ship.currentISP = row['currentISP']
        galaxy_ship.setMyStatus()
        galaxy_ship.setRepairCost()
        if row['takenOverBy'] != '':
            galaxy.switchShiptoNewEmpire(ship_id, row['takenOverBy'])

    # Participants can use the actual battle outcome as last-known intelligence.
    for empire_id in battle.empiresDict:
        empire = galaxy.empires[empire_id]
        if empire.ai == 1 and empire.myAIPlayer is not None:
            empire.myAIPlayer.rememberBattleResult(battle, result)

    subject = 'SHIP BATTLE RESULTS ON:%s, Round:%d' % (battle.systemName, battle.round)
    for empire_id in battle.empiresDict:
        galaxy.empires[empire_id].genMail({
            'fromEmpire': empire_id, 'round': galaxy.currentRound + 1, 'messageType': 'fleet',
            'subject': subject, 'body': str(result['log'])})


def _destroy_regiments_on_transport(galaxy, battle, transport):
    """A destroyed transport kills up to 10 of the regiments exposed aboard it."""
    key = '%s-%s' % (transport.empireID, transport.fromSystem)
    exposed = battle.regimentsExposed
    if key not in exposed:
        return
    if exposed[key] > 10:
        count = 10
        exposed[key] -= 10
    else:
        count = exposed[key]
        del exposed[key]
    body = ['%s -> %s was DESTROYED in Battle ON %s' % (
        transport.name, galaxy.systems[transport.fromSystem].name, galaxy.systems[battle.systemID].name),
        '%d Marine Regiments were on board %s:' % (count, transport.name)]
    destroyed = 0
    for regiment_id in list(galaxy.regiments.keys()):
        regiment = galaxy.regiments[regiment_id]
        if (regiment.empireID == transport.empireID and regiment.fromSystem == transport.fromSystem
                and regiment.toSystem == battle.systemID and regiment.fromSystem != regiment.toSystem):
            body.append('%s DESTROYED' % regiment.name)
            galaxy.removeRegiment(regiment_id)
            destroyed += 1
            if destroyed >= count:
                galaxy.mailRegimentsLostInTransport(transport.empireID, body)
                return


# ---------------------------------------------------------------------------
# Running the engine as a child process (one process per battle)
# ---------------------------------------------------------------------------
class EngineFailed(Exception):
    """The engine answered with an error, or did not answer. The galaxy has not been changed;
    the caller may retry. `code` is one of the schema's error codes, or 'processFailed' /
    'badResponse' / 'timeout' when the engine process itself misbehaved."""

    def __init__(self, code, message):
        Exception.__init__(self, '%s: %s' % (code, message))
        self.code = code
        self.message = message


def run_engine(request, command, timeout=600):
    """Run the engine for one battle. `command` is the argument list, for example
    ['node', 'engine-cli/dist/cli.js', '--rules-dir', 'rules']. Returns (result, stats).
    Raises EngineFailed."""
    try:
        done = subprocess.run(command, input=json.dumps(request), stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, universal_newlines=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise EngineFailed('timeout', 'engine did not finish within %s seconds' % timeout)
    except OSError as e:
        raise EngineFailed('processFailed', 'cannot start %r: %s' % (command[0], e))
    if done.returncode != 0:
        raise EngineFailed('processFailed', 'exit status %d: %s' % (done.returncode, done.stderr.strip()[:500]))
    try:
        response = json.loads(done.stdout)
        ok = response['ok']
    except (ValueError, KeyError, TypeError):
        raise EngineFailed('badResponse', 'engine output is not a response: %r' % done.stdout[:200])
    if not ok:
        error = response.get('error', {})
        raise EngineFailed(error.get('code', 'engineError'), error.get('message', ''))
    return response['result'], response.get('stats', {})


def run_engines(requests, command, workers=4, timeout=600):
    """Run several battles at the same time, at most `workers` processes at once.
    `requests` is a list of requests. `command` is the argument list, or a function that takes a
    request and returns one (the tests use that to give one battle a different engine).
    Returns a dict battle id -> (result, stats) or the
    EngineFailed that battle ended with. One failing battle does not stop the others."""
    outcomes = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        futures = dict((pool.submit(run_engine, request, command(request) if callable(command) else command,
                                    timeout), request['battle']['id'])
                       for request in requests)
        for future in concurrent.futures.as_completed(futures):
            try:
                outcomes[futures[future]] = future.result()
            except EngineFailed as e:
                outcomes[futures[future]] = e
    return outcomes


def write_rules(rules, directory):
    """Make sure `directory` holds the rules file for this version. The file is written under a temporary
    name and renamed, so an engine never reads half a file. Returns the path."""
    if not os.path.isdir(directory):
        os.makedirs(directory)
    path = os.path.join(directory, '%s.json' % rules['version'])
    if not os.path.exists(path):
        temporary = '%s.%d.tmp' % (path, os.getpid())
        with open(temporary, 'w') as f:
            f.write(canonical_json(rules))
        os.replace(temporary, path)
    return path


def run_battles(galaxy, battles, command, rules_dir, workers=4, options=None, recording_dir=None):
    """Fight ship battles with the engine, several at the same time, then apply each result to the galaxy
    (one after the other, in the order of `battles`). Returns one message per battle in the same order,
    the same texts `Galaxy.runShipBattle` returns. A battle the engine fails on leaves the galaxy as it was."""
    rules = build_rules(galaxy)
    write_rules(rules, rules_dir)
    opts = dict(options or {})
    if recording_dir:
        opts['record'] = True
        os.makedirs(recording_dir, exist_ok=True)
    requests = [build_request(battle, rules['version'], opts) for battle in battles]
    requests_by_id = {request['battle']['id']: request for request in requests}
    base_command = list(command) + ['--rules-dir', rules_dir]
    if recording_dir:
        def command_for(request):
            battle_id = request['battle']['id']
            if not str(battle_id).isdigit():
                raise ValueError('Invalid battle id')
            folder = os.path.join(recording_dir, str(battle_id))
            os.makedirs(folder, exist_ok=True)
            return base_command + ['--recording-file', os.path.join(folder, 'recording.json.gz'),
                                   '--record-file', os.path.join(folder, 'keyframes.jsonl')]
        outcomes = run_engines(requests, command_for, workers=workers)
    else:
        outcomes = run_engines(requests, base_command, workers=workers)
    messages = []
    for battle in battles:
        outcome = outcomes[battle.id]
        if isinstance(outcome, EngineFailed):
            messages.append('galaxy->runShipBattle engine error at %s: %s' % (battle.systemName, outcome))
            continue
        result, stats = outcome
        try:
            if recording_dir:
                folder = os.path.join(recording_dir, str(battle.id))
                if not os.path.isfile(os.path.join(folder, 'recording.json.gz')) or not os.path.isfile(os.path.join(folder, 'keyframes.jsonl')):
                    raise ValueError('battle recording or keyframes were not produced')
                participants = sorted({ship['empireID'] for ship in battle.shipsDict.values()})
                metadata = {'id': str(battle.id), 'round': battle.round, 'system_id': battle.systemID,
                            'system_name': battle.systemName, 'rules_version': rules['version'],
                            'participants': participants, 'ticks': result['ticks'], 'ended_by': result['endedBy'],
                            'ships': len(result['ships']), 'survivors': sum(1 for ship in result['ships'].values() if ship['alive'])}
                for filename, data in [('request.json', requests_by_id[battle.id]), ('result.json', result), ('metadata.json', metadata)]:
                    with open(os.path.join(folder, filename), 'w') as out:
                        json.dump(data, out)
            apply_result(galaxy, battle, result)
        except Exception as e:                      # a result that does not fit the galaxy must not stop the round
            if recording_dir:
                import shutil
                shutil.rmtree(folder, ignore_errors=True)
            messages.append('galaxy->runShipBattle result error at %s: %s' % (battle.systemName, e))
            continue
        messages.append('ShipBattle success')
    return messages
