"""Rounds: everyone done, the deadline, force end, a real battle in the Node engine, failures, backups, restart."""
import os
import shutil
from datetime import datetime, timedelta

import pytest

from server_helpers import API


def two_player_game(server, **kw):
    admin = server.admin()
    game = server.create_game(admin, **kw)
    p1 = server.player(game['code'], 1)
    p2 = server.player(game['code'], 2)
    server.start(admin, game['id'])
    return admin, p1, p2, game['id']


def status(client, gid):
    g = client.get(API + '/games/%s' % gid).json()
    if g.get('round_ends_at'):
        g['round_ends_at'] = datetime.fromisoformat(g['round_ends_at'])
    return g


def set_deadline(server, gid, when):
    from cosmica_server.models import Game
    with server.games.db() as s:
        s.get(Game, gid).round_ends_at = when
        s.commit()


class TestEveryoneDone:
    def test_the_round_ends_when_the_last_human_is_ready(self, server):
        admin, p1, p2, gid = two_player_game(server)
        before = status(p1, gid)
        r = p1.post(API + '/games/%s/ready' % gid)
        assert r.status_code == 200 and r.json()['round'] == before['round']
        assert [p['ready'] for p in r.json()['players']] == [True, False]
        assert p2.post(API + '/games/%s/ready' % gid).status_code == 200
        after = status(p2, gid)
        assert after['round'] == before['round'] + 1
        assert [p['ready'] for p in after['players']] == [False, False]           # a new round: nobody is done
        assert after['round_ends_at'] > before['round_ends_at']

    def test_a_ready_flag_can_be_taken_back(self, server):
        admin, p1, p2, gid = two_player_game(server)
        p1.post(API + '/games/%s/ready' % gid)
        r = p1.post(API + '/games/%s/ready' % gid, json={'ready': False})
        assert r.json()['players'][0]['ready'] is False
        p2.post(API + '/games/%s/ready' % gid)
        assert status(p2, gid)['round'] == status(admin, gid)['round']
        assert status(p2, gid)['players'][1]['ready'] is True

    def test_ai_empires_do_not_hold_up_the_round(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        p1 = server.player(game['code'], 1)
        server.start(admin, game['id'])
        before = status(p1, game['id'])['round']
        assert p1.post(API + '/games/%s/ready' % game['id']).json()['round'] == before + 1

    def test_only_members_of_a_running_game_can_be_ready(self, server):
        admin, p1, p2, gid = two_player_game(server)
        other = server.player(server.create_game(admin, name='Other')['code'], 3)
        assert other.post(API + '/games/%s/ready' % gid).status_code == 404
        open_game = server.create_game(admin, name='Open')
        member = server.player(open_game['code'], 4)
        assert member.post(API + '/games/%s/ready' % open_game['id']).status_code == 409


class TestDeadline:
    def test_a_round_ends_at_its_deadline(self, server):
        admin, p1, p2, gid = two_player_game(server)
        before = status(p1, gid)
        server.games.check_rounds()
        assert status(p1, gid)['round'] == before['round']                      # not due yet
        from cosmica_server.models import utcnow
        set_deadline(server, gid, utcnow() - timedelta(seconds=1))
        server.games.check_rounds()
        after = status(p1, gid)
        assert after['round'] == before['round'] + 1 and after['round_ends_at'] > utcnow() + timedelta(minutes=59)

    def test_the_round_length_sets_the_next_deadline(self, server):
        admin, p1, p2, gid = two_player_game(server, round_length_minutes=5)
        from cosmica_server.models import utcnow
        ends = status(p1, gid)['round_ends_at']
        assert timedelta(minutes=4) < ends - utcnow() <= timedelta(minutes=5)

    def test_a_deadline_that_passed_while_the_server_was_down_is_handled_on_the_next_check(self, server):
        admin, p1, p2, gid = two_player_game(server)
        from cosmica_server.models import utcnow
        before = status(p1, gid)['round']
        set_deadline(server, gid, utcnow() - timedelta(days=2))
        server.games.check_rounds()
        assert status(p1, gid)['round'] == before + 1

    def test_force_end_round(self, server):
        admin, p1, p2, gid = two_player_game(server)
        before = status(p1, gid)['round']
        assert admin.post(API + '/admin/games/%s/force-round' % gid).json()['round'] == before + 1
        assert p1.post(API + '/admin/games/%s/force-round' % gid).status_code == 403

    def test_admin_can_advance_multiple_rounds_using_normal_round_processing(self, server):
        admin, p1, _, gid = two_player_game(server)
        before = status(p1, gid)['round']
        for offset in range(1, 4):
            result = admin.post(API + '/admin/games/%s/force-round' % gid)
            assert result.status_code == 200, result.text
            assert result.json()['round'] == before + offset
        assert status(p1, gid)['round'] == before + 3

    def test_force_end_needs_a_running_game(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        assert admin.post(API + '/admin/games/%s/force-round' % game['id']).status_code == 409

    def test_the_deadline_warning_is_sent_once_per_round(self, server):
        admin, p1, p2, gid = two_player_game(server)
        from cosmica_server.models import utcnow
        events = []
        server.app.state.hub.publish = lambda event, audience: events.append(event)
        set_deadline(server, gid, utcnow() + timedelta(minutes=30))
        server.games.check_rounds()
        server.games.check_rounds()
        assert [e['type'] for e in events] == ['round.deadline']

    def test_no_warning_while_the_deadline_is_far_away(self, server):
        admin, p1, p2, gid = two_player_game(server, round_length_minutes=1440)
        events = []
        server.games.hub.publish = lambda event, audience: events.append(event)
        server.games.check_rounds()
        assert events == []


class TestBattles:
    def test_a_battle_at_round_end_is_fought_in_the_node_engine(self, server):
        from battle_helpers import armed_designs, put_ships_in_system
        admin = server.admin()
        game = server.create_game(admin)
        p1 = server.player(game['code'], 1)
        server.start(admin, game['id'])
        galaxy = server.games._galaxies[game['id']]
        arena = galaxy.getMyCaptialSystem('1')
        strong = armed_designs(galaxy.empires['1'])[-1].id
        weak = armed_designs(galaxy.empires['2'])[0].id
        put_ships_in_system(galaxy, arena, '1', [strong] * 3)
        enemy = put_ships_in_system(galaxy, arena, '2', [weak])
        enemy_ids = [s.id for s in enemy]
        calls = []
        from anw.war import engineio
        real = engineio.run_battles

        def spy(galaxy_, battles, command, rules_dir, **kw):
            calls.append((len(battles), list(command), rules_dir))
            return real(galaxy_, battles, command, rules_dir, **kw)
        engineio.run_battles = spy
        try:
            p1.post(API + '/games/%s/ready' % game['id'])
        finally:
            engineio.run_battles = real
        assert calls and calls[0][0] == 1 and calls[0][1][0] == 'node' and calls[0][1][1].endswith('cli.bundle.mjs')
        assert all(sid not in galaxy.ships for sid in enemy_ids)              # three strong ships beat one weak one
        assert [f for f in os.listdir(server.settings.data_dir / 'rules') if f.endswith('.json')]

    def test_a_missing_engine_stops_the_server_at_start_up(self, tmp_path, prebuilt_galaxy):
        from server_fixtures import make_server
        import cosmica_server.app as appmod
        from cosmica_server.config import Settings
        settings = Settings(data_dir=tmp_path / 'd2', engine_command=('no-such-program-xyz', 'x'))
        app = appmod.create_app(settings)
        from fastapi.testclient import TestClient
        old = os.getcwd()
        try:
            with pytest.raises(RuntimeError, match='not found'):
                with TestClient(app):
                    pass
        finally:
            os.chdir(old)


class TestFailuresAndStorage:
    def test_a_round_that_fails_leaves_the_saved_game_and_reports_why(self, server):
        admin, p1, p2, gid = two_player_game(server)
        before = status(p1, gid)
        from anw.aw.galaxy import Galaxy
        real = Galaxy.endRound
        Galaxy.endRound = lambda self, *a, **k: 'galaxy->endRound error'
        try:
            r = admin.post(API + '/admin/games/%s/force-round' % gid)
        finally:
            Galaxy.endRound = real
        assert r.status_code == 500
        after = admin.get(API + '/games/%s' % gid).json()
        assert after['round'] == before['round'] and 'endRound error' in after['last_error']
        assert after['round_ends_at'] is not None
        assert after['state'] == 'running'
        # the galaxy is reloaded from the saved file, so the next try works
        assert admin.post(API + '/admin/games/%s/force-round' % gid).json()['round'] == before['round'] + 1
        assert admin.get(API + '/games/%s' % gid).json()['last_error'] is None

    def test_each_round_end_backs_up_the_galaxy_and_the_accounts_database(self, server):
        admin, p1, p2, gid = two_player_game(server)
        before = status(p1, gid)['round']
        admin.post(API + '/admin/games/%s/force-round' % gid)
        folder = server.settings.data_dir / 'games' / gid
        assert (folder / 'backups' / ('round-%d.pickle' % before)).exists()
        backups = list((server.settings.data_dir / 'backups').glob('accounts-*.sqlite3'))
        assert len(backups) == 1
        import sqlite3
        assert sqlite3.connect(str(backups[0])).execute('select count(*) from accounts').fetchone()[0] == 3

    def test_a_restart_picks_up_where_the_game_was(self, tmp_path, prebuilt_galaxy):
        from server_fixtures import make_server
        srv, client, old = make_server(tmp_path, prebuilt_galaxy)
        try:
            admin, p1, p2, gid = two_player_game(srv)
            admin.post(API + '/admin/games/%s/force-round' % gid)
            rnd = status(p1, gid)['round']
            p1.post(API + '/games/%s/ready' % gid)
        finally:
            client.__exit__(None, None, None)
            os.chdir(old)
        srv2, client2, old2 = make_server(tmp_path, prebuilt_galaxy)
        try:
            p = srv2.browser()
            assert p.post(API + '/auth/login', json={'email': 'p1@example.com', 'password': 'correct horse battery'}).status_code == 200
            g = status(p, gid)
            assert g['state'] == 'running' and g['round'] == rnd
            assert g['players'][0]['ready'] is True                     # saved when the player pressed ready
        finally:
            client2.__exit__(None, None, None)
            os.chdir(old2)
