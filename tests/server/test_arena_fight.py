"""The Arena fight without the web: where fleets start, the battle request, places, points and standings."""
import math
import random
from collections import Counter

import pytest

from cosmica_server import arena_fight as fight


@pytest.fixture
def arena(server):
    return server.games.arena


def snapshot(arena, ref):
    return arena._snapshot('nobody', ref, None)


def fleet_of(arena, empire_id, entries, flagship=None, nickname=None):
    designs = {}
    for ref, _ in entries:
        designs[ref] = snapshot(arena, ref)
        for q in designs[ref]['quads'].values():
            for w in q['weapons']:
                if w['drone']:
                    designs[w['drone']] = snapshot(arena, w['drone'])
    return {'empire_id': str(empire_id), 'account_id': 'a%s' % empire_id, 'nickname': nickname or 'P%s' % empire_id,
            'entries': [{'ref': r, 'count': c} for r, c in entries], 'flagship': flagship, 'designs': designs}


def request_for(arena, fleets, seed=5, **kw):
    slots = {wid: w.numComps for wid, w in arena.lab.galaxy.weapondata.items()}
    return fight.build_request(round_number=1, seed=seed, fleets=fleets, rules_version=arena.rules['version'], weapon_slots=slots,
                               captain_names=['smith', 'jones'], **kw)


def test_ship_outcomes_group_by_submitted_design_and_report_final_ownership(arena):
    fleet = fleet_of(arena, 1, [('stock:SCT', 2), ('stock:DST', 1)])
    other = fleet_of(arena, 2, [('stock:HCO', 1)])
    prepared = request_for(arena, [fleet, other])
    original = prepared.request['battle']['ships']
    result = {'ships': {
        '1': {'alive': True, 'takenOverBy': '2', 'currentISP': fleet['designs']['stock:SCT']['max_hp'] / 2},
        '2': {'alive': False, 'takenOverBy': '', 'currentISP': 0},
        '3': {'alive': True, 'takenOverBy': '1', 'currentISP': fleet['designs']['stock:DST']['max_hp']},
    }}
    ships = fight.ship_outcomes(fleet, '1', {'1': 'Pilot', '2': 'Captor'}, prepared.request, result)
    assert ships == [
        {'ref': 'stock:SCT', 'count': 2, 'ships': [
            {'name': original['1']['name'], 'status': 'captured', 'captured_by': 'Captor', 'hull_percent': 50},
            {'name': original['2']['name'], 'status': 'destroyed', 'captured_by': None, 'hull_percent': None},
        ]},
        {'ref': 'stock:DST', 'count': 1, 'ships': [
            {'name': original['3']['name'], 'status': 'survived', 'captured_by': None, 'hull_percent': 100},
        ]},
    ]


class TestStartingPositions:
    @pytest.mark.parametrize('players', range(2, 9))
    def test_fleets_sit_evenly_on_a_circle_facing_the_middle(self, players):
        ships = {str(e): ['%d-%d' % (e, i) for i in range(1 + e)] for e in range(1, players + 1)}
        positions, layout = fight.layout_fleets(list(ships), ships, seed=11)
        radius = fight.circle_radius(players)
        angles = sorted(l['angle'] for l in layout.values())
        gaps = [(b - a) % 360 for a, b in zip(angles, angles[1:] + angles[:1])]
        assert all(abs(g - 360.0 / players) < 1e-6 for g in gaps)
        for empire, info in layout.items():
            cx, cy = info['center']
            assert abs(math.hypot(cx, cy) - radius) < 1e-9
            toward = math.degrees(math.atan2(-cx, -cy)) % 360
            for ship in ships[empire]:
                x, y, facing = positions[ship]
                assert math.hypot(x - cx, y - cy) <= info['radius'] + 0.01
                assert min((facing - toward) % 360, (toward - facing) % 360) <= 20.01

    @pytest.mark.parametrize('players,size', [(2, 40), (4, 60), (8, 30), (8, 100)])
    def test_fleets_do_not_overlap_each_other(self, players, size):
        ships = {str(e): ['%d-%d' % (e, i) for i in range(size)] for e in range(1, players + 1)}
        positions, layout = fight.layout_fleets(list(ships), ships, seed=3)
        centres = [(i['center'], i['radius']) for i in layout.values()]
        for i, ((ax, ay), ar) in enumerate(centres):
            for (bx, by), br in centres[i + 1:]:
                assert math.hypot(ax - bx, ay - by) > ar + br
        for ship, (x, y, _) in positions.items():
            assert abs(x) < 200 and abs(y) < 200

    def test_the_same_seed_gives_the_same_layout_and_other_seeds_other_ones(self):
        ships = {str(e): ['%d-%d' % (e, i) for i in range(5)] for e in range(1, 5)}
        assert fight.layout_fleets(list(ships), ships, 9) == fight.layout_fleets(list(ships), ships, 9)
        assert fight.layout_fleets(list(ships), ships, 9) != fight.layout_fleets(list(ships), ships, 10)

    def test_every_empire_gets_every_slot_about_equally_often(self):
        """Who starts where is shuffled from the round's seed: none of the places is better for a particular empire."""
        players = 4
        ships = {str(e): ['%d-0' % e] for e in range(1, players + 1)}
        counts = {e: Counter() for e in ships}
        n = 2000
        rng = random.Random(1)
        for _ in range(n):
            _, layout = fight.layout_fleets(list(ships), ships, rng.getrandbits(32))
            for e, info in layout.items():
                counts[e][info['slot']] += 1
        for e in ships:
            for slot in range(players):
                assert abs(counts[e][slot] - n / players) < 0.12 * n / players * 2.5, (e, slot, counts[e])


class TestRequest:
    def test_every_ship_targets_every_enemy_and_nobody_else(self, arena):
        fleets = [fleet_of(arena, 1, [('stock:HCO', 2)]), fleet_of(arena, 2, [('stock:DST', 1)]), fleet_of(arena, 3, [('stock:HCA', 2)])]
        battle = request_for(arena, fleets).request['battle']
        assert len(battle['ships']) == 5 and set(battle['captains']) == set(battle['ships'])
        for ship in battle['ships'].values():
            enemies = {i for i, s in battle['ships'].items() if s['empireId'] != ship['empireId']}
            assert set(ship['targets']) == enemies and ship['targets']
        assert battle['systemOwner'] == '0'

    def test_the_flagship_gets_the_flagship_rank_and_the_rest_the_crew_rank(self, arena):
        fleets = [fleet_of(arena, 1, [('stock:HCO', 3), ('stock:DST', 2)], flagship='stock:DST'), fleet_of(arena, 2, [('stock:HCO', 2)])]
        battle = request_for(arena, fleets).request['battle']
        xp = {}
        for ship_id, ship in battle['ships'].items():
            xp.setdefault(ship['empireId'], []).append(battle['captains'][ship_id]['experience'])
        assert sorted(xp['1']) == [1000.0] * 4 + [4000.0] and xp['2'] == [1000.0, 1000.0]
        flagship = next(s for s in battle['ships'].values() if battle['captains'][s['id']]['experience'] == 4000)
        assert flagship['designId'] and battle['empires']['1']['shipDesigns'][flagship['designId']]['name'] == 'Corsair'
        other = request_for(arena, fleets, captain_rank='Rookie', flagship_rank='Admiral').request['battle']
        assert sorted(c['experience'] for c in other['captains'].values()) == [0.0] * 6 + [10000.0]

    def test_a_fleet_without_a_flagship_has_none(self, arena):
        battle = request_for(arena, [fleet_of(arena, 1, [('stock:HCO', 2)]), fleet_of(arena, 2, [('stock:HCO', 1)])]).request['battle']
        assert {c['experience'] for c in battle['captains'].values()} == {1000.0}

    def test_drone_designs_are_sent_with_the_carriers_that_launch_them(self, arena):
        battle = request_for(arena, [fleet_of(arena, 1, [('stock:HCA', 1)]), fleet_of(arena, 2, [('stock:HCO', 1)])]).request['battle']
        empire = battle['empires']['1']
        assert list(empire['droneDesigns']) == ['1'] and empire['droneDesigns']['1']['hullId'] == '105'   # the medium fusion drone
        carrier = next(iter(empire['shipDesigns'].values()))
        launchers = [w for q in carrier['quads'].values() for w in q['weapons'] if 'droneDesignId' in w]
        assert launchers and all(w['droneDesignId'] in empire['droneDesigns'] for w in launchers)
        assert battle['empires']['2']['droneDesigns'] == {}

    def test_weapon_components_match_the_weapons(self, arena):
        battle = request_for(arena, [fleet_of(arena, 1, [('stock:SDN', 1)]), fleet_of(arena, 2, [('stock:HCO', 1)])]).request['battle']
        design = next(iter(battle['empires']['1']['shipDesigns'].values()))
        for q in design['quads'].values():
            ids = [c['id'] for c in q['components']]
            assert len(ids) == len(set(ids))
            for w in q['weapons']:
                filler = [c for c in q['components'] if c.get('weaponId') == w['id']]
                assert len(filler) == arena.lab.weapon_slots(w['type'])

    def test_the_engine_accepts_the_request_and_fights_it(self, arena):
        from anw.war import engineio
        fleets = [fleet_of(arena, 1, [('stock:SDN', 1)]), fleet_of(arena, 2, [('stock:HCO', 2)]), fleet_of(arena, 3, [('stock:HCA', 1)])]
        prepared = request_for(arena, fleets, max_ticks=600)
        command = list(arena.settings.engine_command) + ['--rules-dir', str(arena.rules_dir)]
        arena.startup()
        result, _ = engineio.run_engine(prepared.request, command)
        assert result['ticks'] > 0 and set(result['ships']) == set(prepared.request['battle']['ships'])

    def test_unknown_ranks_are_refused(self, arena):
        with pytest.raises(ValueError):
            request_for(arena, [fleet_of(arena, 1, [('stock:HCO', 1)])], captain_rank='Emperor')


def synthetic(arena, owner_of, events, alive):
    """A prepared battle of fleets 1..3 (two ships each) with a hand-made recording and result."""
    fleets = [fleet_of(arena, e, [('stock:HCO', 2)]) for e in (1, 2, 3)]
    prepared = request_for(arena, fleets)
    ships = sorted(prepared.request['battle']['ships'], key=int)
    recording = {'empires': [{'id': e} for e in ('1', '2', '3')],
                 'ships': [{'drone': False, 'empire': int(prepared.request['battle']['ships'][s]['empireId']) - 1} for s in ships],
                 'events': events}
    result = {'ships': {}}
    for index, ship_id in enumerate(ships):
        a = alive.get(index, False)
        row = {'alive': a, 'takenOverBy': owner_of.get(index, ''), 'currentISP': float(prepared.ship_info[ship_id]['max_hp']) if a else 0.0}
        result['ships'][ship_id] = row
    return prepared, result, recording


class TestPlaces:
    ALL = [('1', 0), ('2', 0), ('3', 0)]

    def test_the_order_in_which_fleets_ran_out_of_ships_decides_the_places(self, arena):
        events = [{'t': 100, 'k': 'destroyed', 'ship': 2}, {'t': 200, 'k': 'destroyed', 'ship': 3}, {'t': 300, 'k': 'destroyed', 'ship': 4},
                  {'t': 400, 'k': 'destroyed', 'ship': 5}, {'t': 500, 'k': 'destroyed', 'ship': 0}]
        prepared, result, recording = synthetic(arena, {}, events, alive={1: True})
        rows = fight.points_for(fight.place(prepared, result, recording, self.ALL))
        assert [(r['empire'], r['place'], r['points']) for r in rows] == [('1', 1, 2), ('3', 2, 1), ('2', 3, 0)]
        assert rows[0]['ships_left'] == 1 and rows[0]['value_left'] > 0 and rows[1]['out_at'] == 400

    def test_survivors_at_the_time_limit_rank_above_the_wiped_out_by_value_left(self, arena):
        events = [{'t': 100, 'k': 'destroyed', 'ship': 4}, {'t': 150, 'k': 'destroyed', 'ship': 5}]
        prepared, result, recording = synthetic(arena, {}, events, alive={0: True, 1: True, 2: True, 3: True})
        # empire 2 lost half of its structure, so empire 1 is worth more although both have two ships
        second = prepared.request['battle']['ships']
        for ship_id, ship in second.items():
            if ship['empireId'] == '2':
                result['ships'][ship_id]['currentISP'] /= 2
        rows = fight.place(prepared, result, recording, self.ALL)
        assert [r['empire'] for r in rows] == ['1', '2', '3']
        assert rows[0]['value_left'] > rows[1]['value_left'] > 0 and rows[2]['ships_left'] == 0

    def test_lost_components_count_against_the_value_left(self, arena):
        prepared, result, recording = synthetic(arena, {}, [{'t': 9, 'k': 'destroyed', 'ship': 4}, {'t': 9, 'k': 'destroyed', 'ship': 5}],
                                                alive={0: True, 1: True, 2: True, 3: True})
        first = next(i for i, s in prepared.request['battle']['ships'].items() if s['empireId'] == '1')
        result['ships'][first]['missingComponents'] = {'fore': [str(n) for n in range(1, 11)]}
        values, ships = fight.remaining_values(prepared, result)
        assert values['1'] < values['2'] and ships == {'1': 2, '2': 2, '3': 0}

    def test_a_captured_ship_counts_for_its_captor_and_a_fleet_that_loses_its_last_ship_to_capture_is_out(self, arena):
        # fleet 3 loses ship 4 to destruction and ship 5 to empire 1; fleet 2 loses both ships to destruction
        events = [{'t': 50, 'k': 'destroyed', 'ship': 4}, {'t': 60, 'k': 'takeover', 'ship': 5, 'by': 0},
                  {'t': 70, 'k': 'destroyed', 'ship': 2}, {'t': 80, 'k': 'destroyed', 'ship': 3}]
        prepared, result, recording = synthetic(arena, {5: '1'}, events, alive={0: True, 1: True, 5: True})
        rows = fight.place(prepared, result, recording, self.ALL)
        assert [r['empire'] for r in rows] == ['1', '2', '3']
        assert rows[0]['ships_left'] == 3 and rows[2]['out_at'] == 60 and rows[1]['out_at'] == 80

    def test_a_captured_ship_that_is_destroyed_later_is_lost_by_the_captor(self, arena):
        events = [{'t': 10, 'k': 'takeover', 'ship': 2, 'by': 0}, {'t': 20, 'k': 'takeover', 'ship': 3, 'by': 0},
                  {'t': 30, 'k': 'destroyed', 'ship': 2}, {'t': 40, 'k': 'destroyed', 'ship': 3}, {'t': 90, 'k': 'destroyed', 'ship': 0},
                  {'t': 95, 'k': 'destroyed', 'ship': 1}]
        prepared, result, recording = synthetic(arena, {}, events, alive={4: True, 5: True})
        order = fight.elimination_order(prepared, recording)
        assert order == [('2', 20), ('1', 95)]                       # empire 2 was out when its second ship was taken

    def test_drones_do_not_keep_a_fleet_alive(self, arena):
        events = [{'t': 10, 'k': 'destroyed', 'ship': 2}, {'t': 20, 'k': 'destroyed', 'ship': 3}]
        prepared, result, recording = synthetic(arena, {}, events, alive={0: True, 1: True, 4: True, 5: True})
        recording['ships'].append({'drone': True, 'empire': 1})
        recording['events'].append({'t': 25, 'k': 'destroyed', 'ship': 6})
        assert fight.elimination_order(prepared, recording) == [('2', 20)]

    def test_players_without_ships_share_the_last_place(self, arena):
        fleets = [fleet_of(arena, e, [('stock:HCO', 1)]) for e in (1, 2)]
        prepared = request_for(arena, fleets)
        recording = {'empires': [{'id': '1'}, {'id': '2'}], 'ships': [{'drone': False, 'empire': 0}, {'drone': False, 'empire': 1}],
                     'events': [{'t': 5, 'k': 'destroyed', 'ship': 1}]}
        ids = sorted(prepared.request['battle']['ships'], key=int)
        result = {'ships': {ids[0]: {'alive': True, 'takenOverBy': '', 'currentISP': 100.0}, ids[1]: {'alive': False, 'takenOverBy': '', 'currentISP': 0.0}}}
        rows = fight.points_for(fight.place(prepared, result, recording, [('1', 0), ('2', 0), ('3', 0), ('4', 0)]))
        assert [(r['empire'], r['place'], r['points']) for r in rows] == [('1', 1, 3), ('2', 2, 2), ('3', 3, 0), ('4', 3, 0)]

    def test_no_battle_with_one_fleet_it_wins_and_with_none_everybody_ties(self, arena):
        alone = [fleet_of(arena, 2, [('stock:HCO', 3)])]
        rows = fight.points_for(fight.place_without_battle(alone, [('1', 0), ('2', 0), ('3', 0)]))
        assert [(r['empire'], r['place'], r['points']) for r in rows] == [('2', 1, 2), ('1', 2, 0), ('3', 2, 0)]
        rows = fight.points_for(fight.place_without_battle([], [('1', 0), ('2', 0)]))
        assert [(r['place'], r['points']) for r in rows] == [(1, 0), (1, 0)]


class TestScoring:
    def test_one_point_for_every_player_outlasted(self):
        rows = [{'place': p} for p in range(1, 9)]
        assert [r['points'] for r in fight.points_for(rows)] == [7, 6, 5, 4, 3, 2, 1, 0]

    def test_players_that_share_a_place_score_alike(self):
        rows = fight.points_for([{'place': 1}, {'place': 2}, {'place': 2}, {'place': 4}])
        assert [r['points'] for r in rows] == [3, 1, 1, 0]

    def row(self, account, place, points, left=0.0):
        return {'account_id': account, 'place': place, 'points': points, 'value_left': left}

    def test_standings_add_points_over_the_rounds(self):
        rounds = [[self.row('a', 1, 2), self.row('b', 2, 1), self.row('c', 3, 0)], [self.row('a', 3, 0), self.row('b', 1, 2), self.row('c', 2, 1)]]
        table = fight.standings(rounds, [('a', 'Ann'), ('b', 'Bob'), ('c', 'Cy')])
        assert [(t['nickname'], t['points'], t['rank']) for t in table] == [('Bob', 3, 1), ('Ann', 2, 2), ('Cy', 1, 3)]

    def test_ties_go_to_more_first_places_then_to_more_value_left(self):
        rounds = [[self.row('a', 1, 2, 10), self.row('b', 2, 1, 5), self.row('c', 3, 0, 0)],
                  [self.row('a', 3, 0, 0), self.row('b', 2, 1, 50), self.row('c', 1, 2, 7)]]
        # a: 2 points, 1 first; b: 2 points, 0 firsts; c: 2 points, 1 first and less value than a
        table = fight.standings(rounds, [('a', 'Ann'), ('b', 'Bob'), ('c', 'Cy')])
        assert [t['nickname'] for t in table] == ['Ann', 'Cy', 'Bob']
        assert [t['rank'] for t in table] == [1, 2, 3]

    def test_exactly_equal_players_share_a_rank(self):
        rounds = [[self.row('a', 1, 1, 5), self.row('b', 1, 1, 5), self.row('c', 3, 0, 0)]]
        table = fight.standings(rounds, [('a', 'Ann'), ('b', 'Bob'), ('c', 'Cy')])
        assert [t['rank'] for t in table] == [1, 1, 3]
