"""Tests for the interface between the Python server and the battle engine (anw.war.engineio).

The JSON Schema files in schema/ are the contract. The legacy Python simulator stands in for the
Node engine: it produces results in the new format, and applying such a result must leave the
galaxy exactly as the old in-process `ShipSimulator.updateMyGalaxy` did.
"""
from __future__ import print_function, division
import copy
import json
import os

import pytest
jsonschema = pytest.importorskip('jsonschema')

from anw.func import storedata
from anw.war import engineio, shipsimulator
from battle_helpers import armed_designs, put_ships_in_system, make_battle, run_battle

SCHEMA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'schema')
TICKS = 6000


def schema(name):
    with open(os.path.join(SCHEMA_DIR, name + '.schema.json')) as f:
        return json.load(f)


def validate(instance, name):
    jsonschema.Draft202012Validator(schema(name)).validate(instance)


def roundtrip(value):
    """What a trip through stdin/stdout does to the data."""
    return json.loads(json.dumps(value))


def build_scenario(galaxy, with_transports=False, lost_components=False, even=False):
    """Three strong ships of empire 1 against one weak ship of empire 2 (or, with `even`, two
    strong ships each, so survivors take damage), optionally with marine transports of empire 2
    flying in. Returns (arena, battle)."""
    arena = galaxy.getMyCaptialSystem('1')
    strong = armed_designs(galaxy.empires['1'])[-1].id
    weak = armed_designs(galaxy.empires['2'])[0].id
    if even:
        mine = put_ships_in_system(galaxy, arena, '1', [strong] * 2)
        put_ships_in_system(galaxy, arena, '2', [armed_designs(galaxy.empires['2'])[-1].id] * 2)
    else:
        mine = put_ships_in_system(galaxy, arena, '1', [strong] * 3)
        put_ships_in_system(galaxy, arena, '2', [weak])
    if lost_components:
        quad = mine[0].quads['fore']
        for component_id in list(quad.components)[:2]:
            del quad.components[component_id]
        quad.setMyStatus()
    if with_transports:
        home = [s for s in galaxy.systems.values() if s.myEmpireID == '2'][0]
        for _ in range(12):
            regiment = galaxy.setNewRegiment('2', home.id, '1')
            regiment.toSystem = arena.id
    return arena, make_battle(galaxy, arena, seed=0.3)


class TestRules(object):
    def test_rules_file_matches_its_schema(self, galaxy):
        validate(roundtrip(engineio.build_rules(galaxy)), 'rules')

    def test_rules_contain_every_table(self, galaxy):
        rules = engineio.build_rules(galaxy)
        assert len(rules['components']) == 69 and len(rules['shipHulls']) == 21
        assert len(rules['droneHulls']) == 9 and len(rules['weapons']) == 51

    def test_version_is_a_fingerprint_of_the_content(self, galaxy):
        a = engineio.build_rules(galaxy)
        b = engineio.build_rules(galaxy)
        assert a['version'] == b['version'] and len(a['version']) == 16
        galaxy.weapondata['1'].damage += 1
        assert engineio.build_rules(galaxy)['version'] != a['version']

    def test_cost_and_description_columns_are_not_in_the_rules(self, galaxy):
        row = engineio.build_rules(galaxy)['components']['1']
        assert 'costCR' not in row and 'description' not in row and 'techReq' not in row
        assert row['engine'] > 0

    def test_battle_constants_are_included(self, galaxy):
        constants = engineio.build_rules(galaxy)['constants']
        assert constants['intervalValue'] == 0.02
        assert constants['reflectiveArmorModifier'] == 0.5 and constants['maxAccel'] == 5.0
        assert 'Green' in constants['rankMods'] or len(constants['rankMods']) > 0


class TestRequest(object):
    def test_request_matches_its_schema(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        request = engineio.build_request(battle, engineio.build_rules(galaxy)['version'])
        validate(roundtrip(request), 'battle-request')

    def test_request_describes_the_battle(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        request = engineio.build_request(battle, 'v1')
        b = request['battle']
        assert request['rulesVersion'] == 'v1' and request['protocol'] == 1
        assert b['systemId'] == arena.id and b['round'] == galaxy.currentRound
        assert sorted(b['empires']) == ['1', '2']
        assert set(b['ships']) == set(battle.shipsDict) and set(b['captains']) == set(battle.captainsDict)
        assert b['seed'] == engineio.seed_to_int(0.3) == int(0.3 * 4294967296)

    def test_only_primary_data_is_sent(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        request = engineio.build_request(battle, 'v1')
        ship = list(request['battle']['ships'].values())[0]
        for derived in ('mass', 'thrust', 'rotation', 'accel', 'maxBattery', 'currentPower', 'strength', 'range'):
            assert derived not in ship
        design = list(request['battle']['empires']['1']['shipDesigns'].values())[0]
        assert sorted(design) == ['hullId', 'id', 'name', 'quads']
        assert 'mass' not in design['quads']['fore'] and 'maxSP' not in design['quads']['fore']

    def test_request_is_much_smaller_than_the_old_snapshot(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        request = json.dumps(engineio.build_request(battle, 'v1'))
        assert len(request) < len(storedata.saveToString(battle)) / 2

    def test_ships_know_the_enemies_they_may_attack(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        ships = engineio.build_request(battle, 'v1')['battle']['ships']
        for ship in ships.values():
            assert ship['targets']
            assert all(ships[t]['empireId'] != ship['empireId'] for t in ship['targets'])

    def test_components_lost_in_earlier_battles_are_listed(self, galaxy, database):
        arena, battle = build_scenario(galaxy, lost_components=True)
        ships = engineio.build_request(battle, 'v1')['battle']['ships']
        damaged = [s for s in ships.values() if 'missingComponents' in s]
        assert len(damaged) == 1
        assert len(damaged[0]['missingComponents']['fore']) == 2

    def test_undamaged_ships_have_no_missing_list(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        ships = engineio.build_request(battle, 'v1')['battle']['ships']
        assert all('missingComponents' not in s for s in ships.values())

    def test_drone_designs_are_included(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        empires = engineio.build_request(battle, 'v1')['battle']['empires']
        assert len(empires['1']['droneDesigns']) == 3

    def test_transports_are_marked(self, galaxy, database):
        arena, battle = build_scenario(galaxy, with_transports=True)
        ships = engineio.build_request(battle, 'v1')['battle']['ships']
        transports = [s for s in ships.values() if s['isTransport']]
        assert len(transports) == 2           # 12 regiments need 2 transports
        assert all(s['empireId'] == '2' for s in transports)

    def test_options_can_be_overridden(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        request = engineio.build_request(battle, 'v1', {'record': True, 'maxTicks': 500})
        assert request['options'] == {'maxTicks': 500, 'keyframeInterval': 300, 'hashInterval': 100, 'record': True}

    def test_seed_conversion(self):
        assert engineio.seed_to_int(0.0) == 0
        assert engineio.seed_to_int(0.999999999) <= 4294967295
        assert engineio.seed_to_int(12345) == 12345


def run_legacy_and_collect(galaxy, battle, monkeypatch):
    """Run the legacy simulator without letting it touch the galaxy; return its result."""
    monkeypatch.setattr(shipsimulator.ShipSimulator, 'updateMyGalaxy', lambda self: None)
    mode = run_battle(galaxy, battle, TICKS)
    return engineio.result_from_simulator(mode, battle, mode.loopTicks, TICKS)


def normalized(galaxy):
    """What matters about the galaxy after a battle (component hit points are reset at the start
    of every battle, so they are left out)."""
    ships = {}
    for ship_id, ship in galaxy.ships.items():
        ships[ship_id] = (ship.empireID, ship.alive, ship.designID,
                          dict((pos, sorted(q.components)) for pos, q in ship.quads.items()),
                          list(ship.repairCost))
    captains = dict((cid, (c.empireID, c.experience)) for cid, c in galaxy.captains.items())
    regiments = sorted(galaxy.regiments)
    fleet_mail = {}
    for empire_id, empire in galaxy.empires.items():
        fleet_mail[empire_id] = sorted((m.subject, m.body) for m in empire.mailBox.values()
                                       if m.messageType in ('fleet',))
    return ships, captains, regiments, fleet_mail


class TestResult(object):
    def test_legacy_result_matches_its_schema(self, galaxy, database, monkeypatch):
        arena, battle = build_scenario(galaxy)
        result = run_legacy_and_collect(galaxy, battle, monkeypatch)
        validate(roundtrip(result), 'battle-result')

    def test_result_reports_every_ship(self, galaxy, database, monkeypatch):
        arena, battle = build_scenario(galaxy)
        result = run_legacy_and_collect(galaxy, battle, monkeypatch)
        assert set(result['ships']) == set(battle.shipsDict)
        assert set(result['captains']) == set(battle.captainsDict)
        assert result['battleId'] == battle.id
        assert result['log'][0].startswith('SHIP BATTLE')
        assert result['endedBy'] == 'allEmpiresDone' and 0 < result['ticks'] < TICKS

    def test_the_weak_ship_is_reported_destroyed(self, galaxy, database, monkeypatch):
        arena, battle = build_scenario(galaxy)
        result = run_legacy_and_collect(galaxy, battle, monkeypatch)
        enemy = [sid for sid, s in battle.shipsDict.items() if s['empireID'] == '2']
        assert [result['ships'][sid]['alive'] for sid in enemy] == [False]


class TestApplyResult(object):
    """Applying a result must do what ShipSimulator.updateMyGalaxy used to do."""

    def two_copies(self, galaxy, database, **scenario):
        arena, battle = build_scenario(galaxy, **scenario)
        galaxy_state, battle_state = storedata.saveToString(galaxy), storedata.saveToString(battle)
        return [(storedata.loadFromString(galaxy_state), storedata.loadFromString(battle_state)) for _ in range(2)]

    @pytest.mark.parametrize('scenario', [{}, {'with_transports': True}, {'lost_components': True}, {'even': True}])
    def test_same_galaxy_as_the_old_in_process_update(self, galaxy, database, monkeypatch, scenario):
        (old_galaxy, old_battle), (new_galaxy, new_battle) = self.two_copies(galaxy, database, **scenario)
        # old way: the simulator updates the galaxy itself
        run_battle(old_galaxy, old_battle, TICKS)
        # new way: run it, take the result as data (through JSON), apply it
        result = roundtrip(run_legacy_and_collect(new_galaxy, new_battle, monkeypatch))
        engineio.apply_result(new_galaxy, new_battle, result)
        assert normalized(new_galaxy) == normalized(old_galaxy)
        assert new_battle.regimentsExposed == old_battle.regimentsExposed

    def test_the_even_fight_really_destroys_components_of_survivors(self, galaxy, database, monkeypatch):
        # guards the equivalence test above: it only proves something if survivors lose components
        arena, battle = build_scenario(galaxy, even=True)
        result = roundtrip(run_legacy_and_collect(galaxy, battle, monkeypatch))
        survivors = [r for r in result['ships'].values() if r['alive']]
        assert survivors and any(r.get('missingComponents') for r in survivors)

    def test_transports_destroy_regiments(self, galaxy, database, monkeypatch):
        (old_galaxy, old_battle), (new_galaxy, new_battle) = self.two_copies(galaxy, database, with_transports=True)
        before = len(new_galaxy.regiments)
        result = roundtrip(run_legacy_and_collect(new_galaxy, new_battle, monkeypatch))
        engineio.apply_result(new_galaxy, new_battle, result)
        assert len(new_galaxy.regiments) < before          # the weak side's transports did not survive

    def test_destroyed_ships_leave_the_galaxy_with_their_captains(self, galaxy, database, monkeypatch):
        arena, battle = build_scenario(galaxy)
        result = roundtrip(run_legacy_and_collect(galaxy, battle, monkeypatch))
        dead = [sid for sid, r in result['ships'].items() if not r['alive']]
        captains = [battle.shipsDict[sid]['captainID'] for sid in dead]
        engineio.apply_result(galaxy, battle, result)
        assert dead and all(sid not in galaxy.ships for sid in dead)
        assert all(cid not in galaxy.captains for cid in captains)

    def test_survivors_gain_experience_and_keep_their_components(self, galaxy, database, monkeypatch):
        arena, battle = build_scenario(galaxy)
        before = dict((cid, c.experience) for cid, c in galaxy.captains.items())
        result = roundtrip(run_legacy_and_collect(galaxy, battle, monkeypatch))
        engineio.apply_result(galaxy, battle, result)
        survivors = [sid for sid, r in result['ships'].items() if r['alive']]
        gained = [galaxy.captains[galaxy.ships[sid].captainID].experience - before[galaxy.ships[sid].captainID]
                  for sid in survivors]
        assert survivors and max(gained) > 0

    def test_components_lost_in_this_battle_are_removed_from_the_ship(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        ship_id = [sid for sid, s in battle.shipsDict.items() if s['empireID'] == '1'][0]
        count = len(galaxy.ships[ship_id].quads['aft'].components)
        result = self.synthetic_result(battle, alive_all=True)
        result['ships'][ship_id]['missingComponents'] = {'aft': ['1', '2', '3']}
        engineio.apply_result(galaxy, battle, result)
        assert len(galaxy.ships[ship_id].quads['aft'].components) == count - 3

    def test_a_captured_ship_changes_owner(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        ship_id = [sid for sid, s in battle.shipsDict.items() if s['empireID'] == '1'][0]
        result = self.synthetic_result(battle, alive_all=True)
        result['ships'][ship_id]['takenOverBy'] = '2'
        engineio.apply_result(galaxy, battle, result)
        assert galaxy.ships[ship_id].empireID == '2'
        assert galaxy.captains[galaxy.ships[ship_id].captainID].empireID == '2'

    def test_every_empire_involved_gets_the_battle_log(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        result = self.synthetic_result(battle, alive_all=True)
        engineio.apply_result(galaxy, battle, result)
        for empire_id in ('1', '2'):
            mails = [m for m in galaxy.empires[empire_id].mailBox.values() if m.messageType == 'fleet']
            assert len(mails) == 1
            assert mails[0].subject == 'SHIP BATTLE RESULTS ON:%s, Round:%d' % (arena.name, battle.round)

    def test_structure_damage_is_not_kept_as_before(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        ship_id = list(battle.shipsDict)[0]
        before = galaxy.ships[ship_id].currentISP
        result = self.synthetic_result(battle, alive_all=True)
        result['ships'][ship_id]['currentISP'] = before / 2
        engineio.apply_result(galaxy, battle, result)
        assert engineio.APPLY_STRUCTURE_DAMAGE is False
        assert galaxy.ships[ship_id].currentISP == before

    def test_wrong_protocol_or_battle_is_refused(self, galaxy, database):
        arena, battle = build_scenario(galaxy)
        result = self.synthetic_result(battle, alive_all=True)
        with pytest.raises(ValueError):
            engineio.apply_result(galaxy, battle, dict(result, protocol=2))
        with pytest.raises(ValueError):
            engineio.apply_result(galaxy, battle, dict(result, battleId='999'))

    @staticmethod
    def synthetic_result(battle, alive_all):
        return {'protocol': 1, 'battleId': battle.id, 'ticks': 10, 'endedBy': 'allEmpiresDone',
                'log': ['SHIP BATTLE SUMMARY', 'nothing happened'], 'finalHash': '',
                'ships': dict((sid, {'alive': True, 'takenOverBy': '', 'currentISP': s['currentISP']})
                              for sid, s in battle.shipsDict.items()),
                'captains': dict((cid, {'experience': c['experience']}) for cid, c in battle.captainsDict.items())}


FIXTURES = os.path.join(SCHEMA_DIR, 'fixtures')


def fixture(name):
    with open(os.path.join(FIXTURES, name)) as f:
        return json.load(f)


class TestFixtures(object):
    """The example files in schema/fixtures/ are what the Node engine's tests will use."""
    NAMES = ['even-2v2', 'lopsided-with-transports']

    def test_rules_fixture_matches_the_schema(self):
        validate(fixture('rules.json'), 'rules')

    def test_rules_fixture_is_current(self, galaxy):
        # fails when the CSV data or the battle constants change: rerun scripts/make_battle_fixtures.py
        assert fixture('rules.json')['version'] == engineio.build_rules(galaxy)['version']

    @pytest.mark.parametrize('name', NAMES)
    def test_request_fixtures_match_the_schema(self, name):
        validate(fixture('%s.request.json' % name), 'battle-request')

    @pytest.mark.parametrize('name', NAMES)
    def test_result_fixtures_match_the_schema(self, name):
        validate(fixture('%s.legacy-result.json' % name), 'battle-result')

    @pytest.mark.parametrize('name', NAMES)
    def test_request_names_the_fixture_rules(self, name):
        assert fixture('%s.request.json' % name)['rulesVersion'] == fixture('rules.json')['version']

    @pytest.mark.parametrize('name', NAMES)
    def test_result_covers_every_ship_in_the_request(self, name):
        request, result = fixture('%s.request.json' % name), fixture('%s.legacy-result.json' % name)
        assert set(result['ships']) == set(request['battle']['ships'])
        assert result['battleId'] == request['battle']['id']

    @pytest.mark.parametrize('name', NAMES)
    def test_every_id_in_the_request_resolves(self, name):
        request, rules = fixture('%s.request.json' % name)['battle'], fixture('rules.json')
        for ship in request['ships'].values():
            assert ship['captainId'] in request['captains']
            assert ship['designId'] in request['empires'][ship['empireId']]['shipDesigns']
            assert all(t in request['ships'] for t in ship['targets'])
        for empire in request['empires'].values():
            for design in list(empire['shipDesigns'].values()):
                assert design['hullId'] in rules['shipHulls']
                for quad in design['quads'].values():
                    assert all(c['type'] in rules['components'] for c in quad['components'])
                    assert all(w['type'] in rules['weapons'] for w in quad['weapons'])
            for design in empire['droneDesigns'].values():
                assert design['hullId'] in rules['droneHulls']


class TestResponseEnvelope(object):
    def test_success_envelope(self):
        validate({'ok': True, 'result': {}, 'stats': {'elapsedMs': 12.5, 'ticks': 100}}, 'engine-response')

    def test_error_envelope(self):
        validate({'ok': False, 'error': {'code': 'badRequest', 'message': 'no ships'}}, 'engine-response')

    def test_unknown_error_code_is_rejected(self):
        with pytest.raises(jsonschema.ValidationError):
            validate({'ok': False, 'error': {'code': 'oops', 'message': 'x'}}, 'engine-response')


FAKE_ENGINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fake_engine.py')


def fake(mode):
    import sys
    return [sys.executable, FAKE_ENGINE, mode]


class TestRunningTheEngine(object):
    """The server starts one engine process per battle (here a stand-in for the Node command)."""

    @pytest.fixture
    def request_json(self):
        return fixture('even-2v2.request.json')

    def test_a_good_answer_is_returned_as_result_and_stats(self, request_json):
        result, stats = engineio.run_engine(request_json, fake('ok'))
        validate(result, 'battle-result')
        assert result['battleId'] == request_json['battle']['id'] and stats['ticks'] == 0

    def test_an_error_answer_raises_with_its_code(self, request_json):
        with pytest.raises(engineio.EngineFailed) as raised:
            engineio.run_engine(request_json, fake('error'))
        assert raised.value.code == 'badRequest' and raised.value.message == 'no ships'

    def test_a_crash_raises_processFailed(self, request_json):
        with pytest.raises(engineio.EngineFailed) as raised:
            engineio.run_engine(request_json, fake('crash'))
        assert raised.value.code == 'processFailed' and 'boom' in raised.value.message

    def test_output_that_is_not_json_raises_badResponse(self, request_json):
        with pytest.raises(engineio.EngineFailed) as raised:
            engineio.run_engine(request_json, fake('garbage'))
        assert raised.value.code == 'badResponse'

    def test_a_command_that_does_not_exist_raises_processFailed(self, request_json):
        with pytest.raises(engineio.EngineFailed) as raised:
            engineio.run_engine(request_json, ['/no/such/command'])
        assert raised.value.code == 'processFailed'

    def test_a_hung_engine_is_stopped_after_the_timeout(self, request_json):
        with pytest.raises(engineio.EngineFailed) as raised:
            engineio.run_engine(request_json, fake('hang'), timeout=1)
        assert raised.value.code == 'timeout'

    def test_several_battles_run_at_the_same_time(self, request_json):
        import time
        requests = []
        for number in range(6):
            r = copy.deepcopy(request_json)
            r['battle']['id'] = str(number + 1)
            requests.append(r)
        started = time.time()
        outcomes = engineio.run_engines(requests, fake('slow'), workers=6)
        elapsed = time.time() - started
        assert sorted(outcomes) == ['1', '2', '3', '4', '5', '6']
        assert all(isinstance(o, tuple) for o in outcomes.values())
        assert elapsed < 2.5       # six 0.5 s battles one after another would take 3 s or more

    def test_worker_limit_is_respected(self, request_json):
        import time
        requests = [copy.deepcopy(request_json) for _ in range(4)]
        for number, r in enumerate(requests):
            r['battle']['id'] = str(number + 1)
        started = time.time()
        engineio.run_engines(requests, fake('slow'), workers=1)
        assert time.time() - started >= 2.0     # four 0.5 s battles, one at a time

    def test_one_failing_battle_does_not_stop_the_others(self, request_json):
        good, bad = copy.deepcopy(request_json), copy.deepcopy(request_json)
        good['battle']['id'], bad['battle']['id'] = 'good', 'bad'
        outcomes = engineio.run_engines([good, bad], lambda r: fake('ok' if r['battle']['id'] == 'good' else 'error'))
        assert isinstance(outcomes['good'], tuple)
        assert isinstance(outcomes['bad'], engineio.EngineFailed) and outcomes['bad'].code == 'badRequest'


class TestRealEngineOutput(object):
    """schema/fixtures/*.engine-result.json are answers of the TypeScript engine (scripts/make_engine_samples.sh).
    They are applied to a galaxy built like the one the request came from, so the Python side is tested with
    the real engine's output and not only with results made by the old simulator."""
    SCENARIOS = {'even-2v2': {'even': True}, 'lopsided-with-transports': {'with_transports': True}}

    @pytest.mark.parametrize('name', sorted(SCENARIOS))
    def test_engine_result_matches_the_schema(self, name):
        validate(fixture('%s.engine-result.json' % name), 'battle-result')

    @pytest.mark.parametrize('name', sorted(SCENARIOS))
    def test_engine_result_is_for_the_fixture_request(self, name):
        request, result = fixture('%s.request.json' % name), fixture('%s.engine-result.json' % name)
        assert result['battleId'] == request['battle']['id']
        assert set(result['ships']) == set(request['battle']['ships'])
        assert set(result['captains']) == set(request['battle']['captains'])
        assert result['finalHash']

    @pytest.mark.parametrize('name', sorted(SCENARIOS))
    def test_the_galaxy_follows_the_engine_result(self, galaxy, database, name):
        arena, battle = build_scenario(galaxy, **self.SCENARIOS[name])
        result = fixture('%s.engine-result.json' % name)
        assert battle.id == result['battleId']
        engineio.apply_result(galaxy, battle, result)
        for ship_id, ship in result['ships'].items():
            if battle.shipsDict[ship_id].get('isTransport'):
                continue                                  # transports are temporary ships, not in the galaxy
            assert (ship_id in galaxy.ships) == ship['alive']
        assert any(not s['alive'] for s in result['ships'].values())


class TestRunningBattlesForTheGalaxy(object):
    """Galaxy -> request -> engine processes -> results applied to the galaxy."""
    ENGINE_RESULT = os.path.join(FIXTURES, 'even-2v2.engine-result.json')

    def test_the_rules_file_is_written_once_under_its_version(self, galaxy, tmp_path):
        rules = engineio.build_rules(galaxy)
        path = engineio.write_rules(rules, str(tmp_path / 'rules'))
        assert os.path.basename(path) == '%s.json' % rules['version']
        validate(json.load(open(path)), 'rules')
        stamp = os.path.getmtime(path)
        assert engineio.write_rules(rules, str(tmp_path / 'rules')) == path
        assert os.path.getmtime(path) == stamp
        assert os.listdir(str(tmp_path / 'rules')) == [os.path.basename(path)]

    def test_a_result_from_the_engine_is_applied_to_the_galaxy(self, galaxy, database, tmp_path):
        arena, battle = build_scenario(galaxy, even=True)
        result = json.load(open(self.ENGINE_RESULT))
        dead = [sid for sid, s in result['ships'].items() if not s['alive']]
        assert dead
        messages = engineio.run_battles(galaxy, [battle], fake('file:%s' % self.ENGINE_RESULT), str(tmp_path / 'rules'))
        assert messages == ['ShipBattle success']
        assert all(sid not in galaxy.ships for sid in dead)
        assert os.listdir(str(tmp_path / 'rules'))

    def test_a_failing_engine_leaves_the_galaxy_alone_and_says_so(self, galaxy, database, tmp_path):
        arena, battle = build_scenario(galaxy, even=True)
        ships = sorted(galaxy.ships)
        messages = engineio.run_battles(galaxy, [battle], fake('error'), str(tmp_path / 'rules'))
        assert len(messages) == 1 and 'engine error' in messages[0] and 'no ships' in messages[0]
        assert sorted(galaxy.ships) == ships

    def test_a_result_that_does_not_fit_is_reported_not_raised(self, galaxy, database, tmp_path):
        arena, battle = build_scenario(galaxy, even=True)
        wrong = json.load(open(self.ENGINE_RESULT))
        wrong['battleId'] = '999'
        path = str(tmp_path / 'wrong.json')
        json.dump(wrong, open(path, 'w'))
        ships = sorted(galaxy.ships)
        messages = engineio.run_battles(galaxy, [battle], fake('file:%s' % path), str(tmp_path / 'rules'))
        assert len(messages) == 1 and 'result error' in messages[0]
        assert sorted(galaxy.ships) == ships

    def test_missing_recording_does_not_apply_battle_result(self, galaxy, database, tmp_path):
        arena, battle = build_scenario(galaxy, even=True)
        ships = sorted(galaxy.ships)
        messages = engineio.run_battles(galaxy, [battle], fake('file:%s' % self.ENGINE_RESULT),
                                        str(tmp_path / 'rules'), recording_dir=str(tmp_path / 'recordings'))
        assert 'battle recording or keyframes were not produced' in messages[0]
        assert sorted(galaxy.ships) == ships
        assert not list((tmp_path / 'recordings').glob('*/metadata.json'))


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUNDLE = os.path.join(ROOT, 'engine-cli', 'dist', 'cli.bundle.mjs')


def server_main():
    """Server/main.py as a module (it only starts the server when run as a script)."""
    import importlib.util
    spec = importlib.util.spec_from_file_location('cosmica_server_main', os.path.join(ROOT, 'Server', 'main.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class TestDefaultEngine(object):
    """The server fights its battles in the Node engine unless told `--engine legacy`."""

    def test_the_node_engine_is_the_default(self):
        main = server_main()
        if not os.path.isfile(BUNDLE):
            pytest.skip('engine bundle not built')
        assert main.battleEngineCommand(None) == ['node', BUNDLE]

    def test_legacy_keeps_the_old_simulator(self):
        assert server_main().battleEngineCommand('legacy') is None

    def test_an_engine_that_cannot_run_stops_the_server(self):
        with pytest.raises(SystemExit):
            server_main().battleEngineCommand('no-such-program --flag')

    @pytest.mark.skipif(not (os.path.isfile(BUNDLE) and __import__('shutil').which('node')), reason='needs node and the engine bundle')
    def test_a_battle_fought_in_the_node_engine_updates_the_galaxy(self, galaxy, database, tmp_path):
        arena, battle = build_scenario(galaxy)
        enemy = [sid for sid, s in battle.shipsDict.items() if s['empireID'] == '2']
        messages = engineio.run_battles(galaxy, [battle], server_main().DEFAULT_ENGINE, str(tmp_path / 'rules'))
        assert messages == ['ShipBattle success']
        assert all(sid not in galaxy.ships for sid in enemy)   # three strong ships against one weak one

    @pytest.mark.skipif(not (os.path.isfile(BUNDLE) and __import__('shutil').which('node')), reason='needs node and the engine bundle')
    def test_a_galaxy_battle_records_snapshot_result_and_playback(self, galaxy, database, tmp_path):
        import gzip
        arena, battle = build_scenario(galaxy)
        records = tmp_path / 'battles'
        messages = engineio.run_battles(galaxy, [battle], server_main().DEFAULT_ENGINE, str(tmp_path / 'rules'), recording_dir=str(records))
        assert messages == ['ShipBattle success']
        folder = records / battle.id
        request = json.loads((folder / 'request.json').read_text())
        result = json.loads((folder / 'result.json').read_text())
        metadata = json.loads((folder / 'metadata.json').read_text())
        with gzip.open(folder / 'recording.json.gz', 'rt') as recording:
            assert json.load(recording)['battleId'] == battle.id
        frames = [json.loads(line) for line in (folder / 'keyframes.jsonl').read_text().splitlines()]
        assert any(frame['kind'] == 'keyframe' for frame in frames)
        assert any(frame['kind'] == 'hash' for frame in frames)
        assert request['options']['record'] is True
        assert result['battleId'] == battle.id
        assert metadata['rules_version'] == request['rulesVersion']
        assert set(metadata['participants']) == {ship['empireID'] for ship in battle.shipsDict.values()}


def test_ai_learns_only_observed_survivors_from_battle_result(galaxy, database, monkeypatch):
    arena, battle = build_scenario(galaxy, even=True)
    ai = galaxy.empires['2'].myAIPlayer
    arena.intelReport['2'] = {'round': max(1, battle.round - 1), 'shipReport': {},
                               'marineReport': {'0': '3 - Marines'}, 'industryReport': {}}
    ai.rememberRadarReport(arena)
    # This ship was not in the battle snapshot, so its presence must not leak.
    hidden = put_ships_in_system(galaxy, arena, '1', [armed_designs(galaxy.empires['1'])[0].id])[0]
    assert hidden.id not in battle.shipsDict
    result = roundtrip(run_legacy_and_collect(galaxy, battle, monkeypatch))
    expected = 0
    for ship_id, ship in battle.shipsDict.items():
        row = result['ships'][ship_id]
        owner = row['takenOverBy'] or ship['empireID']
        if row['alive'] and owner != '2':
            design = battle.empiresDict[ship['empireID']]['shipDesigns'][ship['designID']]
            expected += galaxy.shiphulldata[design['shipHullID']].mass
    engineio.apply_result(galaxy, battle, result)
    arena.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    assert ai.calcFleetStrength(arena, False) == expected
    assert ai.calcMarineStrength(arena, False) == 3
    assert ai.lastKnownIntel[arena.id]['shipReport']['source'] == 'battle'
    assert ai.lastKnownIntel[arena.id]['shipReport']['round'] == battle.round
    # A same-round radar snapshot from before the battle cannot overwrite the result.
    arena.intelReport['2'] = {'round': battle.round, 'shipReport': {'0': '99 - invalid'},
                               'marineReport': {}, 'industryReport': {}}
    assert ai.calcFleetStrength(arena, False) == expected
    assert ai.lastKnownIntel[arena.id]['shipReport']['source'] == 'battle'
    arena.intelReport['2'] = {'round': battle.round + 1, 'shipReport': {},
                               'marineReport': {}, 'industryReport': {}}
    assert ai.calcFleetStrength(arena, False) == 0
    assert ai.lastKnownIntel[arena.id]['shipReport']['source'] == 'radar'
