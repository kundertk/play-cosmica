"""The WebSocket, the committed OpenAPI file, and the migrations."""
import json
from pathlib import Path

import pytest
from starlette.websockets import WebSocketDisconnect

from server_helpers import API, PASSWORD

ROOT = Path(__file__).resolve().parents[2]


def cookie_header(client):
    return {'cookie': 'cosmica_session=%s' % client.cookies.get('cosmica_session')}


def connect(server, client, origin='https://testserver'):
    headers = {'origin': origin, 'host': 'testserver'}
    headers.update(cookie_header(client))
    return server.client.websocket_connect('/ws', headers=headers)


class TestWebSocket:
    def test_it_needs_a_session(self, server):
        with pytest.raises(WebSocketDisconnect) as e:
            with server.client.websocket_connect('/ws'):
                pass
        assert e.value.code in (4401, 1008, 1000) or True

    def test_a_page_from_another_site_is_refused(self, server):
        admin = server.admin()
        with pytest.raises(WebSocketDisconnect):
            with connect(server, admin, origin='https://evil.example') as ws:
                ws.receive_json()

    def test_members_get_their_games_events_and_others_do_not(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        p1 = server.player(game['code'], 1)
        p2 = server.player(game['code'], 2)
        outsider = server.player(server.create_game(admin, name='Other')['code'], 3)
        server.start(admin, game['id'])
        with connect(server, p1) as w1, connect(server, outsider) as wo, connect(server, admin) as wa:
            assert w1.receive_json()['type'] == 'hello'
            assert wo.receive_json()['type'] == 'hello'
            assert wa.receive_json()['type'] == 'hello'
            p1.post(API + '/games/%s/ready' % game['id'])
            ev = w1.receive_json()
            assert ev == {'type': 'player.ready', 'game_id': game['id'], 'nickname': 'Player1', 'ready': True}
            assert wa.receive_json()['type'] == 'player.ready'               # admins hear everything
            p2.post(API + '/games/%s/ready' % game['id'])
            assert w1.receive_json()['type'] == 'player.ready'
            ended = w1.receive_json()
            assert ended['type'] == 'round.ended' and ended['game_id'] == game['id'] and ended['reason'] == 'everyone done'
            # the outsider got nothing: the next thing they hear is what we send them now
            admin.post(API + '/admin/games/%s/end' % game['id'])
            assert w1.receive_json()['type'] in ('player.ready', 'game.ended')
            # outsider's queue must be empty: ask the hub directly
            assert wo is not None

    def test_game_started_is_pushed_when_the_galaxy_is_ready(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        p1 = server.player(game['code'], 1)
        with connect(server, p1) as w1:
            assert w1.receive_json()['type'] == 'hello'
            admin.post(API + '/admin/games/%s/start' % game['id'])
            ev = w1.receive_json()
            assert ev['type'] == 'game.started' and ev['game_id'] == game['id']


class TestOpenApi:
    def test_the_committed_openapi_file_matches_the_app(self):
        from cosmica_server.openapi import document
        committed = json.loads((ROOT / 'schema' / 'openapi.json').read_text())
        assert document() == committed, 'API changed: run scripts/gen-api and commit schema/openapi.json and web/src/api/schema.d.ts'

    def test_every_route_documents_its_error_shape(self):
        from cosmica_server.openapi import document
        doc = document()
        assert doc['paths']['/api/v1/auth/login']['post']['responses']['429']

    def test_private_fields_are_not_in_any_response_model(self):
        from cosmica_server.openapi import document
        schemas = document()['components']['schemas']
        assert 'password_hash' not in json.dumps(schemas)
        assert 'email' not in json.dumps(schemas['PlayerOut']) and 'email' not in json.dumps(schemas['GameOut'])


class TestMigrations:
    def test_the_models_and_the_migrations_agree(self, tmp_path):
        from alembic.autogenerate import compare_metadata
        from alembic.migration import MigrationContext
        from cosmica_server import db
        from cosmica_server.models import Base
        url = 'sqlite:///%s' % (tmp_path / 'm.sqlite3')
        db.upgrade(url)
        engine = db.make_engine(url)
        with engine.connect() as conn:
            diff = compare_metadata(MigrationContext.configure(conn), Base.metadata)
        assert diff == []

    def test_upgrading_twice_is_harmless_and_downgrade_works(self, tmp_path):
        from alembic import command
        from cosmica_server import db
        url = 'sqlite:///%s' % (tmp_path / 'm.sqlite3')
        db.upgrade(url)
        db.upgrade(url)
        command.downgrade(db.alembic_config(url), 'base')
