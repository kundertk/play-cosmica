"""Games: create, list, join, leave, start, privacy, admin rights, the real galaxy generator."""
import json
import os

import pytest

from server_helpers import API, PASSWORD


class TestAdminRights:
    @pytest.mark.parametrize('method,path', [
        ('get', '/admin/status'), ('get', '/admin/maps'), ('get', '/admin/games'), ('get', '/admin/accounts'),
        ('post', '/admin/games'), ('post', '/admin/games/x/start'), ('post', '/admin/games/x/end'),
        ('post', '/admin/games/x/force-round'), ('post', '/admin/games/x/new-code'), ('delete', '/admin/games/x'),
        ('post', '/admin/accounts'), ('patch', '/admin/accounts/x'),
    ])
    def test_every_admin_route_is_for_admins_only(self, server, method, path):
        admin = server.admin()
        game = server.create_game(admin)
        player = server.player(game['code'], 1)
        anonymous = server.browser()
        body = {'json': {}} if method in ('post', 'patch') else {}
        assert getattr(anonymous, method)(API + path, **body).status_code == 401
        assert getattr(player, method)(API + path, **body).status_code == 403


class TestCreateAndList:
    def test_maps_come_from_the_map_files(self, server):
        maps = {m['file']: m['max_players'] for m in server.admin().get(API + '/admin/maps').json()}
        assert len(maps) == 20
        assert maps['2player-quickstart.map'] == 2 and maps['8player-4v4.map'] == 8 and maps['1player-tutorial.map'] == 2

    def test_a_galaxy_game_takes_its_size_from_the_map(self, server):
        game = server.create_game(server.admin(), map='4player-small.map', max_players=2)
        assert game['max_players'] == 4 and game['state'] == 'open' and game['kind'] == 'galaxy'
        assert game['code'] and len(game['code']) == 9

    @pytest.mark.parametrize('body,code', [
        ({'map': 'nope.map'}, 'invalid_map'), ({'map': '../Server/main.py'}, 'invalid_map'),
        ({'name': ''}, 'invalid_name'), ({'round_length_minutes': 0}, 'invalid_round_length'),
        ({'kind': 'arena', 'max_players': 1}, 'invalid_players'),
    ])
    def test_bad_games_are_refused(self, server, body, code):
        admin = server.admin()
        base = {'name': 'G', 'kind': 'galaxy', 'map': '2player-quickstart.map'}
        base.update(body)
        r = admin.post(API + '/admin/games', json=base)
        assert r.status_code == 400 and r.json()['error']['code'] == code

    def test_arena_games_start_with_two_players(self, server):
        admin = server.admin()
        g = admin.post(API + '/admin/games', json={'name': 'Arena', 'kind': 'arena', 'max_players': 4, 'round_length_minutes': 5,
                                                  'settings': {'budget': 1000, 'rounds': 3}}).json()
        assert g['kind'] == 'arena' and g['settings']['budget'] == 1000 and g['max_players'] == 4
        register_player = server.player(g['code'], 1)
        assert g['settings'] == {'budget': 1000, 'rounds': 3, 'captain_rank': 'Lieutenant', 'flagship_rank': 'Commander'}
        r = admin.post(API + '/admin/games/%s/start' % g['id'])
        assert r.status_code == 409 and r.json()['error']['code'] == 'no_players' and register_player is not None
        server.player(g['code'], 2)
        assert admin.post(API + '/admin/games/%s/start' % g['id']).status_code == 202
        assert admin.get(API + '/games/%s' % g['id']).json()['state'] == 'running'

    def test_players_see_open_games_and_their_own_but_not_others_running_ones(self, server):
        admin = server.admin()
        a = server.create_game(admin, name='A')
        b = server.create_game(admin, name='B')
        p1 = server.player(a['code'], 1)
        server.start(admin, a['id'])
        outsider = server.browser()
        outsider.post(API + '/auth/register', json={'email': 'o@example.com', 'nickname': 'Outsider', 'password': PASSWORD,
                                                    'code': b['code']})
        names = [g['name'] for g in outsider.get(API + '/games').json()]
        assert names == ['B']                                  # A is running and not theirs
        assert outsider.get(API + '/games/' + a['id']).status_code == 404
        assert [g['name'] for g in p1.get(API + '/games').json()] == ['B', 'A']             # newest first

    def test_join_and_leave_before_the_start(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        p = server.player(game['code'], 1)
        q = server.browser()
        q.post(API + '/auth/register', json={'email': 'q@example.com', 'nickname': 'Quinn', 'password': PASSWORD,
                                             'code': server.create_game(admin, name='Other')['code']})
        assert q.post(API + '/games/%s/join' % game['id']).json()['player_count'] == 2
        assert q.post(API + '/games/%s/join' % game['id']).status_code == 409           # already in
        assert q.post(API + '/games/%s/leave' % game['id']).json()['player_count'] == 1
        assert p.post(API + '/games/%s/leave' % game['id']).json()['joined'] is False

    def test_a_full_game_refuses_players_and_has_no_code_left(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        server.player(game['code'], 1)
        server.player(game['code'], 2)
        x = server.player(server.create_game(admin, name='Other')['code'], 3)
        r = x.post(API + '/games/%s/join' % game['id'])
        assert r.status_code == 409 and r.json()['error']['code'] == 'game_full'
        assert admin.get(API + '/games/%s' % game['id']).json()['code'] is None

    def test_cannot_leave_or_join_after_the_start(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        p = server.player(game['code'], 1)
        server.start(admin, game['id'])
        assert p.post(API + '/games/%s/leave' % game['id']).status_code == 409
        x = server.player(server.create_game(admin, name='Other')['code'], 2)
        assert x.post(API + '/games/%s/join' % game['id']).status_code == 404       # running games are not visible

    def test_end_and_delete(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        server.player(game['code'], 1)
        server.start(admin, game['id'])
        assert admin.post(API + '/admin/games/%s/end' % game['id']).json()['state'] == 'finished'
        folder = server.settings.data_dir / 'games' / game['id']
        assert (folder / 'galaxy.pickle').exists()
        assert admin.delete(API + '/admin/games/%s' % game['id']).status_code == 204
        assert not folder.exists() and len(list((server.settings.data_dir / 'trash').iterdir())) == 1
        assert admin.get(API + '/admin/games').json() == []

    def test_a_game_needs_a_player_to_start(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        r = admin.post(API + '/admin/games/%s/start' % game['id'])
        assert r.status_code == 409 and r.json()['error']['code'] == 'no_players'


class TestPrivacy:
    def test_other_players_never_see_an_email_address(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        p1 = server.player(game['code'], 1)
        p2 = server.player(game['code'], 2)
        server.start(admin, game['id'])
        for client in (p1, p2):
            seen = [client.get(API + p).text for p in ('/games', '/games/%s' % game['id'], '/auth/me')]
            seen.append(client.post(API + '/games/%s/ready' % game['id'], json={'ready': False}).text)
        text = ' '.join(p2.get(API + p).text for p in ('/games', '/games/%s' % game['id']))
        assert '@example.com' not in text and 'Player1' in text
        assert 'p1@example.com' not in p2.get(API + '/auth/me').text

    def test_only_admins_get_the_code_the_last_error_and_account_ids(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        p = server.player(game['code'], 1)
        g = p.get(API + '/games/%s' % game['id']).json()
        assert g['code'] is None and g['last_error'] is None and g['players'][0]['account_id'] is None
        a = admin.get(API + '/games/%s' % game['id']).json()
        assert a['code'] == game['code'] and a['players'][0]['account_id']

    def test_the_empire_comes_from_the_session(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        p1 = server.player(game['code'], 1)
        p2 = server.player(game['code'], 2)
        server.start(admin, game['id'])
        assert p1.get(API + '/games/%s' % game['id']).json()['my_empire_id'] == '1'
        assert p2.get(API + '/games/%s' % game['id']).json()['my_empire_id'] == '2'
        # an empire id in the request is simply not accepted
        r = p1.post(API + '/games/%s/ready' % game['id'], json={'ready': True, 'empire_id': '2'})
        assert r.status_code == 422

    def test_the_empires_hold_account_ids_not_emails(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        server.player(game['code'], 1)
        server.start(admin, game['id'])
        galaxy = server.games._galaxies[game['id']]
        assert '@' not in galaxy.empires['1'].player and galaxy.empires['1'].ai == 0 and galaxy.empires['2'].ai == 1


class TestStart:
    def test_start_assigns_empires_in_join_order_and_fills_with_ai(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        server.player(game['code'], 1)
        server.player(game['code'], 2)
        g = server.start(admin, game['id'])
        assert g['state'] == 'running' and g['round'] > 0 and g['round_ends_at'] is not None
        assert [(p['nickname'], p['ready']) for p in g['players']] == [('Player1', False), ('Player2', False)]
        galaxy = server.games._galaxies[game['id']]
        assert galaxy.empires['1'].ai == 0 and galaxy.empires['2'].ai == 0
        assert os.path.exists(str(server.settings.data_dir / 'games' / game['id'] / 'galaxy.pickle'))

    def test_one_player_on_a_two_player_map_leaves_the_other_empire_to_the_ai(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        server.player(game['code'], 1)
        server.start(admin, game['id'])
        galaxy = server.games._galaxies[game['id']]
        assert (galaxy.empires['1'].ai, galaxy.empires['2'].ai) == (0, 1)

    def test_a_failed_start_puts_the_game_back_open_with_the_reason(self, server):
        def broken(*a):
            raise RuntimeError('boom')
        server.games.factory = broken
        admin = server.admin()
        game = server.create_game(admin)
        server.player(game['code'], 1)
        assert admin.post(API + '/admin/games/%s/start' % game['id']).status_code == 202
        g = server.wait_for(admin, game['id'], 'open')
        assert 'boom' in g['last_error'] and g['code']

    def test_a_game_left_starting_by_a_crash_is_opened_again_at_start_up(self, server, server_factory):
        admin = server.admin()
        game = server.create_game(admin)
        server.player(game['code'], 1)
        from cosmica_server.models import Game
        with server.games.db() as s:
            s.get(Game, game['id']).state = 'starting'
            s.commit()
        server.games.startup()
        assert admin.get(API + '/games/%s' % game['id']).json()['state'] == 'open'

    def test_the_real_generator_makes_a_playable_galaxy(self, tmp_path, prebuilt_galaxy):
        from server_fixtures import make_server
        srv, client, old = make_server(tmp_path, prebuilt_galaxy)
        try:
            srv.games.factory = lambda m, n, h: __import__('cosmica_server.galaxies', fromlist=['x']).generate_galaxy(
                m, n, h, srv.games.game_data_dir)
            admin = srv.admin()
            game = srv.create_game(admin, map='2player-quickstart.map')
            srv.player(game['code'], 1)
            srv.player(game['code'], 2)
            g = srv.start(admin, game['id'])
            galaxy = srv.games._galaxies[game['id']]
            assert g['state'] == 'running' and galaxy.name.startswith('COSMICA-')
            assert sorted(galaxy.empires) == ['0', '1', '2'] and galaxy.empires['1'].ai == 0 and galaxy.empires['2'].ai == 0
            assert len(galaxy.systems) == 31
        finally:
            client.__exit__(None, None, None)
            os.chdir(old)
