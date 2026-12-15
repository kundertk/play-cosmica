"""An Arena game from creation to the final standings, with real battles in the Node engine."""
import dataclasses
import gzip
import json
from datetime import timedelta

from arena_helpers import arena_game, blank_quads, fleet, ready, started_arena
from server_helpers import API


def arena_state(client, gid):
    r = client.get(API + '/games/%s/arena' % gid)
    assert r.status_code == 200, r.text
    return r.json()


def round_dir(server, gid, n=1):
    return server.games._game_dir(gid) / 'arena' / ('round-%d' % n)


def past_deadline(server, gid):
    from cosmica_server.models import Game
    from cosmica_server.models import utcnow
    with server.games.db() as s:
        s.get(Game, gid).round_ends_at = utcnow() - timedelta(minutes=1)
        s.commit()


class TestCreateAndStart:
    def test_the_settings_have_defaults_and_are_checked(self, server):
        admin = server.admin()
        g = arena_game(server, admin)
        assert g['settings'] == {'budget': 1000, 'rounds': 3, 'captain_rank': 'Lieutenant', 'flagship_rank': 'Commander'}
        for bad in ({'budget': 5}, {'budget': 'lots'}, {'rounds': 0}, {'rounds': 2.5}, {'captain_rank': 'Emperor'}, {'nonsense': 1}):
            r = admin.post(API + '/admin/games', json={'name': 'x', 'kind': 'arena', 'max_players': 2, 'settings': bad})
            assert r.status_code == 400 and r.json()['error']['code'] == 'invalid_settings', bad

    def test_a_game_needs_two_players_and_players_cannot_start_it(self, server):
        admin = server.admin()
        g = arena_game(server, admin)
        p1 = server.player(g['code'], 1)
        assert admin.post(API + '/admin/games/%s/start' % g['id']).status_code == 409
        server.player(g['code'], 2)
        assert p1.post(API + '/admin/games/%s/start' % g['id']).status_code == 403
        assert admin.post(API + '/admin/games/%s/start' % g['id']).status_code == 202
        state = arena_state(p1, g['id'])
        assert state['state'] == 'running' and state['round'] == 1 and state['rounds_total'] == 3 and state['budget'] == 1000
        assert admin.post(API + '/admin/games/%s/start' % g['id']).status_code == 409

    def test_the_arena_calls_refuse_a_galaxy_game(self, server):
        admin = server.admin()
        galaxy = server.create_game(admin)
        assert admin.get(API + '/games/%s/arena' % galaxy['id']).status_code == 400
        assert fleet(admin, galaxy['id'], [('stock:HCO', 1)]).status_code in (400, 404)

    def test_only_members_and_admins_see_a_running_arena(self, server):
        admin, (p1, p2), gid = started_arena(server)
        outsider = server.browser()
        outsider.post(API + '/auth/register', json={'email': 'x@example.com', 'nickname': 'Xavier', 'password': 'correct horse battery',
                                                    'code': arena_game(server, admin)['code']})
        assert outsider.get(API + '/games/%s/arena' % gid).status_code == 404
        assert fleet(outsider, gid, [('stock:HCO', 1)]).status_code == 404
        assert arena_state(admin, gid)['my_fleet'] is None                     # an admin sees the state, not the fleets


class TestFleets:
    def test_a_fleet_is_saved_priced_and_read_back(self, server):
        admin, (p1, p2), gid = started_arena(server)
        r = fleet(p1, gid, [('stock:HCO', 2), ('stock:DST', 1)], flagship='stock:DST')
        assert r.status_code == 200, r.text
        out = r.json()
        assert out['ships'] == 3 and out['flagship'] == 'stock:DST' and out['ready'] is False
        assert out['total_value'] == round(sum(e['count'] * e['battle_value'] for e in out['entries']), 1)
        assert arena_state(p1, gid)['my_fleet']['entries'] == out['entries']
        assert [e['name'] for e in out['entries']] == ['Hammer', 'Corsair']

    def test_the_budget_is_enforced_by_the_server(self, server):
        admin, (p1, p2), gid = started_arena(server, budget=100)
        r = fleet(p1, gid, [('stock:SDN', 1)])                                  # about 265
        assert r.status_code == 400 and r.json()['error']['code'] == 'over_budget'
        assert arena_state(p1, gid)['my_fleet'] is None
        value = server.games.arena.stock.get('stock:HCO')['stats']['battle_value']
        most = int(100 // value)
        assert fleet(p1, gid, [('stock:HCO', most)]).status_code == 200
        assert fleet(p1, gid, [('stock:HCO', most + 1)]).status_code == 400
        # the same design listed twice counts once, added up
        assert fleet(p1, gid, [('stock:HCO', most), ('stock:HCO', 1)]).status_code == 400

    def test_a_fleet_exactly_at_the_limit_is_allowed(self, server):
        value = server.games.arena.stock.get('stock:HCO')['stats']['battle_value']
        admin, (p1, p2), gid = started_arena(server, budget=value * 3)
        assert fleet(p1, gid, [('stock:HCO', 3)]).status_code == 200

    def test_the_number_of_ships_is_limited(self, server):
        admin, (p1, p2), gid = started_arena(server, budget=100000)
        assert fleet(p1, gid, [('stock:LND', 1)]).status_code == 422             # a drone is not a ship
        assert fleet(p1, gid, [('stock:SCT', 150)]).status_code == 200
        r = fleet(p1, gid, [('stock:SCT', 150), ('stock:INT', 1)])
        assert r.status_code == 400 and r.json()['error']['code'] == 'too_many_ships'

    def test_designs_must_exist_and_be_yours(self, server):
        admin, (p1, p2), gid = started_arena(server)
        mine = p1.post(API + '/designs/stock:HCO/duplicate').json()
        assert fleet(p2, gid, [(mine['id'], 1)]).status_code == 404               # another player's design
        assert fleet(p2, gid, [('stock:NOPE', 1)]).status_code == 404
        assert fleet(p1, gid, [(mine['id'], 2)]).status_code == 200
        assert fleet(p1, gid, [('stock:HCO', 0)]).status_code == 422
        assert fleet(p1, gid, [('stock:HCO', 1)], flagship='stock:DST').status_code == 400

    def test_a_fleet_is_hidden_from_the_other_players_until_the_fight(self, server):
        admin, (p1, p2), gid = started_arena(server)
        fleet(p1, gid, [('stock:SDN', 1)], flagship='stock:SDN')
        ready(p1, gid)
        seen_by_p2 = json.dumps([arena_state(p2, gid), arena_state(admin, gid), p2.get(API + '/games/%s' % gid).json(),
                                 admin.get(API + '/games/%s' % gid).json()])
        assert 'SDN' not in seen_by_p2 and 'Leviathan' not in seen_by_p2
        assert arena_state(p2, gid)['players'] == [{'nickname': 'Player1', 'ready': True, 'is_you': False},
                                                   {'nickname': 'Player2', 'ready': False, 'is_you': True}]
        assert p2.get(API + '/games/%s/arena/rounds/1' % gid).status_code == 404

    def test_ready_needs_a_fleet_and_locks_it(self, server):
        admin, (p1, p2), gid = started_arena(server)
        r = ready(p1, gid)
        assert r.status_code == 409 and r.json()['error']['code'] == 'no_fleet'
        fleet(p1, gid, [('stock:HCO', 1)])
        assert ready(p1, gid).status_code == 200
        r = fleet(p1, gid, [('stock:HCO', 2)])
        assert r.status_code == 409 and r.json()['error']['code'] == 'fleet_locked'
        assert ready(p1, gid, False).status_code == 200
        assert fleet(p1, gid, [('stock:HCO', 2)]).status_code == 200
        assert arena_state(p1, gid)['my_fleet']['ready'] is False

    def test_ready_is_refused_if_the_budget_was_lowered_under_the_fleet(self, server):
        admin, (p1, p2), gid = started_arena(server)
        fleet(p1, gid, [('stock:SDN', 3)])                                        # 3 x 265 is under 1000
        from cosmica_server.models import Game
        with server.games.db() as s:
            s.get(Game, gid).settings_json = json.dumps({'budget': 500, 'rounds': 3, 'captain_rank': 'Lieutenant', 'flagship_rank': 'Commander'})
            s.commit()
        r = ready(p1, gid)
        assert r.status_code == 400 and r.json()['error']['code'] == 'over_budget'

    def test_edits_to_a_design_after_saving_the_fleet_change_nothing(self, server):
        admin, (p1, p2), gid = started_arena(server)
        design = p1.post(API + '/designs/stock:HCO/duplicate').json()
        fleet(p1, gid, [(design['id'], 1)])
        fleet(p2, gid, [('stock:DST', 1)])
        # strip the copy down to the bare minimum and rename it
        stripped = {'kind': 'ship', 'name': 'Stripped', 'hull': design['hull'],
                    'quads': blank_quads(fore={'components': ['3', '6', '9'], 'weapons': []})}
        assert p1.put(API + '/designs/%s' % design['id'], json=stripped).status_code == 200
        entry = arena_state(p1, gid)['my_fleet']['entries'][0]
        assert entry['stale'] is True and entry['name'] == 'Copy of Hammer'
        ready(p1, gid)
        ready(p2, gid)
        sent = json.loads((round_dir(server, gid) / 'request.json').read_text())['battle']
        first = sent['empires']['1']['shipDesigns']['1']
        assert first['name'] == 'Copy of Hammer' and len(first['quads']['fore']['components']) > 3
        revealed = p2.get(API + '/games/%s/arena/rounds/1' % gid).json()['fleets']
        assert revealed[0]['designs'][design['id']]['name'] == 'Copy of Hammer'
        # deleting the design afterwards does not break the stored round either
        assert p1.delete(API + '/designs/%s' % design['id']).status_code == 204
        assert p2.get(API + '/games/%s/arena/rounds/1' % gid).status_code == 200


class TestRounds:
    def test_a_two_player_game_is_fought_and_scored(self, server):
        admin, (p1, p2), gid = started_arena(server, rounds=1)
        assert fleet(p1, gid, [('stock:SDN', 2)], flagship='stock:SDN').status_code == 200
        assert fleet(p2, gid, [('stock:HCO', 1)]).status_code == 200
        assert ready(p1, gid).status_code == 200
        r = ready(p2, gid)
        assert r.status_code == 200, r.text
        state = arena_state(p1, gid)
        assert state['state'] == 'finished' and state['round_ends_at'] is None
        rnd = state['rounds'][0]
        assert rnd['battle'] and 0 < rnd['ticks'] < 15000 and rnd['ended_by'] == 'allEmpiresDone'
        by_name = {p['nickname']: p for p in rnd['places']}
        assert by_name['Player1']['place'] == 1 and by_name['Player1']['points'] == 1 and by_name['Player1']['is_you']
        assert by_name['Player2']['place'] == 2 and by_name['Player2']['points'] == 0 and by_name['Player2']['ships_left'] == 0
        assert by_name['Player1']['ships_left'] >= 1 and 0 < by_name['Player1']['value_left'] <= by_name['Player1']['value_start']
        assert by_name['Player2']['out_at'] is not None
        assert [s['nickname'] for s in state['podium']] == ['Player1', 'Player2'] and state['podium'][0]['rank'] == 1
        # the stored files: request, result and a recording the viewer can read
        folder = round_dir(server, gid)
        assert (folder / 'request.json').exists() and (folder / 'result.json').exists()
        recording = json.loads(gzip.open(folder / 'recording.json.gz', 'rt').read())
        assert recording['format'] == 'cosmica-recording' and recording['rulesVersion'] == rnd['rules_version']
        served = p2.get(API + '/games/%s/arena/rounds/1/recording' % gid)
        assert served.status_code == 200 and served.content[:2] == b'\x1f\x8b'
        assert p2.get(API + '/rules/%s' % rnd['rules_version']).json()['version'] == rnd['rules_version']

    def test_the_fight_agrees_with_the_engines_result(self, server):
        admin, (p1, p2, p3), gid = started_arena(server, players=3, rounds=1)
        fleet(p1, gid, [('stock:SDN', 1)])
        fleet(p2, gid, [('stock:DST', 2)])
        fleet(p3, gid, [('stock:HCO', 1), ('stock:LAS', 1)])
        for p in (p1, p2, p3):
            ready(p, gid)
        rnd = arena_state(p1, gid)['rounds'][0]
        result = json.loads((round_dir(server, gid) / 'result.json').read_text())
        request = json.loads((round_dir(server, gid) / 'request.json').read_text())['battle']
        owner_alive = {}
        for ship_id, row in result['ships'].items():
            if row['alive']:
                owner = row['takenOverBy'] or request['ships'][ship_id]['empireId']
                owner_alive[owner] = owner_alive.get(owner, 0) + 1
        names = {'1': 'Player1', '2': 'Player2', '3': 'Player3'}
        for place in rnd['places']:
            empire = next(e for e, n in names.items() if n == place['nickname'])
            assert place['ships_left'] == owner_alive.get(empire, 0)
            assert (place['out_at'] is None) == (place['ships_left'] > 0)
        assert sorted(p['place'] for p in rnd['places']) == [1, 2, 3] and sorted(p['points'] for p in rnd['places']) == [0, 1, 2]

    def test_the_request_is_fair_and_uses_the_game_settings(self, server):
        admin, (p1, p2, p3), gid = started_arena(server, players=3, rounds=1, captain_rank='Cadet', flagship_rank='Admiral')
        fleet(p1, gid, [('stock:HCO', 2)], flagship='stock:HCO')
        fleet(p2, gid, [('stock:HCO', 2)])
        fleet(p3, gid, [('stock:HCO', 2)])
        for p in (p1, p2, p3):
            ready(p, gid)
        request = json.loads((round_dir(server, gid) / 'request.json').read_text())
        battle = request['battle']
        assert request['options']['maxTicks'] == 15000 and request['options']['record'] is True and battle['systemOwner'] == '0'
        assert sorted(c['experience'] for c in battle['captains'].values()) == [100.0] * 5 + [10000.0]
        import math
        from cosmica_server.arena_fight import layout_fleets

        ships_by_empire = {
            empire: [ship_id for ship_id, ship in battle['ships'].items() if ship['empireId'] == empire]
            for empire in ('1', '2', '3')
        }
        _, layout = layout_fleets(list(ships_by_empire), ships_by_empire, battle['seed'])
        for empire, ship_ids in ships_by_empire.items():
            start = layout[empire]
            for ship_id in ship_ids:
                ship = battle['ships'][ship_id]
                assert math.dist((ship['x'], ship['y']), start['center']) <= start['radius'] + 0.001

    def test_the_deadline_fights_the_saved_fleets_and_a_player_with_none_places_last(self, server):
        admin, (p1, p2, p3), gid = started_arena(server, players=3, rounds=2)
        fleet(p1, gid, [('stock:SDN', 1)])
        fleet(p2, gid, [('stock:HCO', 1)])                         # saved, not ready: still fights at the deadline
        past_deadline(server, gid)
        server.games.check_rounds()
        state = arena_state(p1, gid)
        assert state['round'] == 2 and state['state'] == 'running'
        places = {p['nickname']: p for p in state['rounds'][0]['places']}
        assert places['Player3']['place'] == 3 and places['Player3']['points'] == 0 and places['Player3']['ships_start'] == 0
        assert places['Player1']['place'] == 1 and places['Player2']['place'] == 2
        assert state['my_fleet'] is None and state['last_fleet'] == [{'design_id': 'stock:SDN', 'count': 1}]       # a fresh round
        assert arena_state(p3, gid)['last_fleet'] is None
        assert [p['ready'] for p in state['players']] == [False, False, False]

    def test_a_round_with_one_fleet_needs_no_fight(self, server):
        admin, (p1, p2), gid = started_arena(server, rounds=1)
        fleet(p1, gid, [('stock:HCO', 1)])
        past_deadline(server, gid)
        server.games.check_rounds()
        rnd = arena_state(p1, gid)['rounds'][0]
        assert rnd['battle'] is False and rnd['ended_by'] == 'noBattle'
        assert [(p['nickname'], p['place'], p['points']) for p in rnd['places']] == [('Player1', 1, 1), ('Player2', 2, 0)]
        detail = p1.get(API + '/games/%s/arena/rounds/1' % gid)
        assert detail.status_code == 200
        [ship] = detail.json()['fleets'][0]['entries'][0]['ships']
        assert ship['status'] == 'did_not_fight' and ship['hull_percent'] is None
        assert p1.get(API + '/games/%s/arena/rounds/1/recording' % gid).status_code == 404

    def test_a_round_nobody_played_ties_everyone(self, server):
        admin, (p1, p2), gid = started_arena(server, rounds=2)
        past_deadline(server, gid)
        server.games.check_rounds()
        state = arena_state(p1, gid)
        assert state['round'] == 2 and [p['points'] for p in state['rounds'][0]['places']] == [0, 0]
        assert [s['rank'] for s in state['standings']] == [1, 1]

    def test_several_rounds_add_up_to_standings_and_a_podium(self, server):
        admin, (p1, p2, p3, p4), gid = started_arena(server, players=4, rounds=2)
        plans = [{p1: ('stock:SDN', 2), p2: ('stock:DST', 1), p3: ('stock:HCO', 1)},
                 {p1: ('stock:HCO', 1), p2: ('stock:SDN', 2), p3: ('stock:DST', 1)}]
        for plan in plans:
            for p, (design, n) in plan.items():
                assert fleet(p, gid, [(design, n)]).status_code == 200
            for p in plan:
                ready(p, gid)
            assert arena_state(p4, gid)['rounds'] == [] or len(arena_state(p4, gid)['rounds']) == 1     # Player4 holds the round up
            past_deadline(server, gid)                                                                   # so the deadline ends it
            server.games.check_rounds()
        state = arena_state(p4, gid)
        assert state['state'] == 'finished' and len(state['rounds']) == 2
        total = {s['nickname']: s['points'] for s in state['standings']}
        assert sum(total.values()) == 2 * (3 + 2 + 1 + 0)
        assert total['Player4'] == 0 and state['standings'][-1]['nickname'] == 'Player4'
        assert [s['rank'] for s in state['podium']] == [s['rank'] for s in state['standings'][:3]]
        for s in state['standings']:
            expected = sum(next(p for p in r['places'] if p['nickname'] == s['nickname'])['points'] for r in state['rounds'])
            assert s['points'] == expected and s['rounds'] == 2
        # a finished game takes no more fleets
        assert fleet(p1, gid, [('stock:HCO', 1)]).status_code == 409
        assert ready(p1, gid).status_code == 409

    def test_a_failed_fight_leaves_the_round_open_with_an_error_for_the_admin(self, server):
        admin, (p1, p2), gid = started_arena(server)
        fleet(p1, gid, [('stock:SDN', 1)])
        fleet(p2, gid, [('stock:HCO', 1)])
        arena = server.games.arena
        good = arena.settings
        arena.settings = dataclasses.replace(good, engine_command=('false',))
        try:
            ready(p1, gid)
            assert ready(p2, gid).status_code == 200                              # the player's own request still worked
        finally:
            arena.settings = good
        state = arena_state(p1, gid)
        assert state['round'] == 1 and state['rounds'] == [] and state['state'] == 'running'
        assert 'Round 1 failed' in admin.get(API + '/games/%s' % gid).json()['last_error']
        assert 'failed' not in json.dumps(p1.get(API + '/games/%s' % gid).json()['last_error'])
        assert admin.post(API + '/admin/games/%s/force-round' % gid).status_code == 200        # the engine works again
        assert arena_state(p1, gid)['round'] == 2

    def test_force_end_round_and_end_game_work_for_arenas(self, server):
        admin, (p1, p2), gid = started_arena(server)
        fleet(p1, gid, [('stock:HCO', 1)])
        fleet(p2, gid, [('stock:HCO', 1)])
        assert admin.post(API + '/admin/games/%s/force-round' % gid).status_code == 200
        assert arena_state(p1, gid)['round'] == 2 and len(arena_state(p1, gid)['rounds']) == 1
        assert admin.post(API + '/admin/games/%s/end' % gid).status_code == 200
        assert arena_state(p1, gid)['state'] == 'finished'

    def test_round_events_are_sent_to_the_players(self, server):
        events = []
        server.games.hub.publish = lambda event, audience: events.append(event)
        admin, (p1, p2), gid = started_arena(server, rounds=1)
        fleet(p1, gid, [('stock:HCO', 1)])
        fleet(p2, gid, [('stock:HCO', 1)])
        ready(p1, gid)
        ready(p2, gid)
        kinds = [e['type'] for e in events]
        assert kinds.count('player.ready') == 2 and 'game.started' in kinds
        ended = next(e for e in events if e['type'] == 'round.ended')
        assert ended['fought_round'] == 1 and ended['finished'] is True and 'game.ended' in kinds
        assert 'HCO' not in json.dumps(events) and 'Hammer' not in json.dumps(events)           # no fleet contents in events
