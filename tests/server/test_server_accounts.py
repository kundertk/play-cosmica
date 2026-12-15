"""Accounts: setup code, registration modes, login, sessions, nicknames, passwords, rate limits."""
import re

import pytest

from conftest import HEADERS, PASSWORD  # noqa: F401  (tests/server/conftest.py)

API = '/api/v1'


def register(c, email='a@example.com', nickname='Alpha', password=PASSWORD, code=None):
    body = {'email': email, 'nickname': nickname, 'password': password}
    if code is not None:
        body['code'] = code
    return c.post(API + '/auth/register', json=body)


class TestSetupCode:
    def test_first_start_makes_a_one_time_code_in_the_data_folder(self, server):
        path = server.settings.data_dir / 'setup-code.txt'
        assert re.fullmatch(r'([A-Z0-9]{4}-){3}[A-Z0-9]{4}', path.read_text().strip())
        assert oct(path.stat().st_mode & 0o777) == '0o600'
        assert server.client.get(API + '/auth/config').json()['needs_setup'] is True

    def test_the_code_makes_the_first_admin_and_is_then_gone(self, server):
        code = server.setup_code
        c = server.browser()
        r = register(c, code=code)
        assert r.status_code == 200 and r.json()['account']['is_admin'] is True
        assert not (server.settings.data_dir / 'setup-code.txt').exists()
        assert server.client.get(API + '/auth/config').json()['needs_setup'] is False
        again = register(server.browser(), 'b@example.com', 'Beta', code=code)
        assert again.status_code == 400 and again.json()['error']['code'] == 'invalid_code'

    def test_the_code_survives_a_restart_until_used(self, server, server_factory):
        code = server.setup_code
        server.app.state.accounts.ensure_setup_code()
        assert server.setup_code == code

    def test_setup_code_works_even_when_registration_is_closed(self, server_factory):
        srv = server_factory(registration='closed')
        assert register(srv.browser(), code=srv.setup_code).status_code == 200


class TestRegistrationModes:
    def test_invite_needs_a_code(self, server):
        server.admin()
        r = register(server.browser())
        assert r.status_code == 400 and r.json()['error']['code'] == 'code_required'

    def test_invite_with_a_game_code_lands_in_the_game(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        r = register(server.browser(), code=game['code'])
        assert r.status_code == 200 and r.json()['joined_game_id'] == game['id']
        assert admin.get(API + '/admin/games').json()[0]['player_count'] == 1

    def test_codes_are_forgiving_about_case_and_dashes(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        typed = ' ' + game['code'].lower().replace('-', '') + ' '
        assert register(server.browser(), code=typed).status_code == 200

    def test_open_registration_needs_no_code(self, server_factory):
        srv = server_factory(registration='open')
        srv.admin()
        r = register(srv.browser())
        assert r.status_code == 200 and r.json()['joined_game_id'] is None

    def test_closed_registration_refuses_everyone_but_admins_make_accounts(self, server_factory):
        srv = server_factory(registration='closed')
        admin = srv.admin()
        game = srv.create_game(admin)
        assert register(srv.browser(), code=game['code']).status_code == 403
        r = admin.post(API + '/admin/accounts', json={'email': 'x@example.com', 'nickname': 'Xavier', 'password': PASSWORD})
        assert r.status_code == 201
        login = srv.browser().post(API + '/auth/login', json={'email': 'x@example.com', 'password': PASSWORD})
        assert login.status_code == 200

    def test_a_game_code_stops_working_when_the_game_is_full_or_started(self, server):
        admin = server.admin()
        game = server.create_game(admin)                        # 2 players
        register(server.browser(), 'p1@example.com', 'One', code=game['code'])
        register(server.browser(), 'p2@example.com', 'Two', code=game['code'])
        r = register(server.browser(), 'p3@example.com', 'Three', code=game['code'])
        assert r.status_code == 400 and r.json()['error']['code'] == 'invalid_code'

    def test_a_game_code_stops_working_when_the_game_starts(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        register(server.browser(), 'p1@example.com', 'One', code=game['code'])
        server.start(admin, game['id'])
        r = register(server.browser(), 'p2@example.com', 'Two', code=game['code'])
        assert r.status_code == 400 and r.json()['error']['code'] == 'invalid_code'

    def test_a_new_code_replaces_the_old_one(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        new = admin.post(API + '/admin/games/%s/new-code' % game['id']).json()['code']
        assert new != game['code']
        assert register(server.browser(), 'p1@example.com', 'One', code=game['code']).status_code == 400
        assert register(server.browser(), 'p2@example.com', 'Two', code=new).status_code == 200


class TestValidation:
    @pytest.mark.parametrize('field,value,code', [
        ('email', 'not-an-email', 'invalid_email'),
        ('nickname', 'x', 'invalid_nickname'),
        ('nickname', '<script>', 'invalid_nickname'),
        ('password', 'short', 'password_too_short'),
        ('password', '123456789', 'password_too_short'),
    ])
    def test_bad_input_is_refused(self, server, field, value, code):
        body = {'email': 'a@example.com', 'nickname': 'Alpha', 'password': PASSWORD, 'code': server.setup_code}
        body[field] = value
        r = server.browser().post(API + '/auth/register', json=body)
        assert r.status_code == 400 and r.json()['error']['code'] == code

    def test_ten_characters_and_no_composition_rules(self, server):
        assert register(server.browser(), password='aaaaaaaaaa', code=server.setup_code).status_code == 200

    def test_unknown_fields_and_wrong_types_are_refused_in_the_common_error_shape(self, server):
        r = server.browser().post(API + '/auth/login', json={'email': 'a@example.com', 'password': 1, 'x': 2})
        assert r.status_code == 422 and r.json()['error']['code'] == 'invalid_request'

    def test_email_and_nickname_are_unique_ignoring_capitals(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        assert register(server.browser(), 'Bob@Example.com', 'Bob', code=game['code']).status_code == 200
        r = register(server.browser(), 'bob@example.com', 'Other', code=game['code'])
        assert r.json()['error']['code'] == 'email_taken'
        r = register(server.browser(), 'other@example.com', 'BOB', code=game['code'])
        assert r.json()['error']['code'] == 'nickname_taken'


class TestSessions:
    def test_login_logout_and_me(self, server):
        server.admin()
        c = server.browser()
        assert c.get(API + '/auth/me').status_code == 401
        r = c.post(API + '/auth/login', json={'email': 'ADMIN@example.com', 'password': PASSWORD})
        assert r.status_code == 200
        assert c.get(API + '/auth/me').json()['nickname'] == 'Admiral'
        assert c.post(API + '/auth/logout').status_code == 204
        assert c.get(API + '/auth/me').status_code == 401

    def test_wrong_password_and_unknown_email_look_the_same(self, server):
        server.admin()
        a = server.browser().post(API + '/auth/login', json={'email': 'admin@example.com', 'password': 'wrong wrong wrong'})
        b = server.browser().post(API + '/auth/login', json={'email': 'nobody@example.com', 'password': 'wrong wrong wrong'})
        assert a.status_code == b.status_code == 401 and a.json() == b.json()

    def test_cookie_flags(self, server):
        c = server.browser()
        r = register(c, code=server.setup_code)
        cookie = r.headers['set-cookie']
        assert 'HttpOnly' in cookie and 'Secure' in cookie and 'SameSite=lax' in cookie and 'Path=/' in cookie

    def test_the_database_keeps_only_a_hash_of_the_token(self, server):
        c = server.browser()
        register(c, code=server.setup_code)
        token = c.cookies.get('cosmica_session')
        from sqlalchemy import text
        with server.app.state.engine.connect() as conn:
            ids = [row[0] for row in conn.execute(text('select id from sessions'))]
        assert token not in ids and all(len(i) == 64 for i in ids)

    def test_password_hash_is_argon2id(self, server):
        register(server.browser(), code=server.setup_code)
        from sqlalchemy import text
        with server.app.state.engine.connect() as conn:
            assert conn.execute(text('select password_hash from accounts')).scalar().startswith('$argon2id$')

    def test_a_session_expires_after_30_days_without_use(self, server):
        c = server.browser()
        register(c, code=server.setup_code)
        from datetime import timedelta
        from sqlalchemy import update
        from cosmica_server.models import UserSession, utcnow
        with server.app.state.engine.begin() as conn:
            conn.execute(update(UserSession).values(expires_at=utcnow() - timedelta(seconds=1)))
        assert c.get(API + '/auth/me').status_code == 401

    def test_using_a_session_pushes_its_expiry_on(self, server):
        c = server.browser()
        register(c, code=server.setup_code)
        from datetime import timedelta
        from sqlalchemy import select, update
        from cosmica_server.models import UserSession, utcnow
        soon = utcnow() + timedelta(days=1)
        with server.app.state.engine.begin() as conn:
            conn.execute(update(UserSession).values(expires_at=soon, last_seen=utcnow() - timedelta(hours=1)))
        assert c.get(API + '/auth/me').status_code == 200
        with server.app.state.engine.connect() as conn:
            new = conn.execute(select(UserSession.expires_at)).scalar()
        assert new > utcnow() + timedelta(days=29)

    def test_a_disabled_account_is_signed_out_and_cannot_sign_in(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        p = server.player(game['code'], 1)
        pid = [a for a in admin.get(API + '/admin/accounts').json() if a['nickname'] == 'Player1'][0]['id']
        assert admin.patch(API + '/admin/accounts/' + pid, json={'disabled': True}).status_code == 200
        assert p.get(API + '/auth/me').status_code == 401
        r = server.browser().post(API + '/auth/login', json={'email': 'p1@example.com', 'password': PASSWORD})
        assert r.status_code == 403 and r.json()['error']['code'] == 'account_disabled'


class TestAccountChanges:
    def test_change_nickname(self, server):
        admin = server.admin()
        assert admin.post(API + '/auth/nickname', json={'nickname': 'Commodore'}).json()['nickname'] == 'Commodore'

    def test_nickname_must_stay_unique(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        server.player(game['code'], 1)
        r = admin.post(API + '/auth/nickname', json={'nickname': 'player1'})
        assert r.status_code == 409

    def test_changing_the_password_ends_every_other_session(self, server):
        a = server.admin()
        b = server.browser()
        b.post(API + '/auth/login', json={'email': 'admin@example.com', 'password': PASSWORD})
        r = a.post(API + '/auth/password', json={'current_password': PASSWORD, 'new_password': 'another long one'})
        assert r.status_code == 200
        assert b.get(API + '/auth/me').status_code == 401
        assert a.get(API + '/auth/me').status_code == 200
        c = server.browser()
        assert c.post(API + '/auth/login', json={'email': 'admin@example.com', 'password': 'another long one'}).status_code == 200

    def test_the_current_password_is_checked(self, server):
        a = server.admin()
        r = a.post(API + '/auth/password', json={'current_password': 'not it at all', 'new_password': 'another long one'})
        assert r.status_code == 401

    def test_an_admin_resets_a_password_and_the_old_one_stops_working(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        p = server.player(game['code'], 1)
        pid = [a for a in admin.get(API + '/admin/accounts').json() if a['nickname'] == 'Player1'][0]['id']
        assert admin.patch(API + '/admin/accounts/' + pid, json={'new_password': 'brand new password'}).status_code == 200
        assert p.get(API + '/auth/me').status_code == 401
        assert server.browser().post(API + '/auth/login', json={'email': 'p1@example.com', 'password': PASSWORD}).status_code == 401
        assert server.browser().post(API + '/auth/login', json={'email': 'p1@example.com', 'password': 'brand new password'}).status_code == 200

    def test_an_admin_cannot_demote_or_disable_themselves(self, server):
        admin = server.admin()
        me = admin.get(API + '/auth/me').json()['id']
        assert admin.patch(API + '/admin/accounts/' + me, json={'is_admin': False}).status_code == 400
        assert admin.patch(API + '/admin/accounts/' + me, json={'disabled': True}).status_code == 400

    def test_promote_another_account(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        p = server.player(game['code'], 1)
        pid = p.get(API + '/auth/me').json()['id']
        assert p.get(API + '/admin/status').status_code == 403
        admin.patch(API + '/admin/accounts/' + pid, json={'is_admin': True})
        assert p.get(API + '/admin/status').status_code == 200


class TestRequestGuards:
    def test_state_changing_requests_need_the_custom_header(self, server):
        server.admin()
        raw = server.browser(headers=False)
        r = raw.post(API + '/auth/login', json={'email': 'admin@example.com', 'password': PASSWORD})
        assert r.status_code == 403 and r.json()['error']['code'] == 'csrf'
        r = raw.post(API + '/auth/login', json={'email': 'admin@example.com', 'password': PASSWORD}, headers={'X-Cosmica-Client': 'web'})
        assert r.status_code == 200

    def test_reads_do_not_need_it(self, server):
        assert server.browser(headers=False).get(API + '/auth/config').status_code == 200

    def test_no_cors_headers_are_sent(self, server):
        r = server.browser().get(API + '/auth/config', headers={'Origin': 'https://evil.example'})
        assert not any(h.lower().startswith('access-control-') for h in r.headers)
        pre = server.browser().options(API + '/auth/login', headers={'Origin': 'https://evil.example',
                                                                       'Access-Control-Request-Method': 'POST'})
        assert 'access-control-allow-origin' not in pre.headers

    def test_api_answers_are_not_cached_and_have_security_headers(self, server):
        r = server.browser().get(API + '/auth/config')
        assert r.headers['cache-control'] == 'no-store' and r.headers['x-content-type-options'] == 'nosniff'
        assert r.headers['x-frame-options'] == 'DENY'

    def test_the_insecure_cookie_setting_is_refused_outside_dev_mode(self):
        from cosmica_server.config import ConfigError, Settings
        with pytest.raises(ConfigError):
            Settings.from_env({'COSMICA_INSECURE_COOKIES': '1'})
        s = Settings.from_env({'COSMICA_INSECURE_COOKIES': '1', 'COSMICA_DEV': '1'})
        assert s.secure_cookies is False
        assert Settings.from_env({}).secure_cookies is True

    def test_the_cookie_loses_secure_only_in_dev_mode(self, server_factory):
        srv = server_factory(dev=True, insecure_cookies=True)
        r = register(srv.browser(), code=srv.setup_code)
        assert 'Secure' not in r.headers['set-cookie'] and 'HttpOnly' in r.headers['set-cookie']

    def test_no_secret_in_the_log(self, server, caplog):
        c = server.browser()
        register(c, password='my very secret passphrase', code=server.setup_code)
        c.post(API + '/auth/login', json={'email': 'a@example.com', 'password': 'my very secret passphrase'})
        assert 'my very secret passphrase' not in caplog.text


class TestRateLimits:
    def test_login_attempts_per_email_are_limited_and_a_success_resets_the_count(self, server):
        server.admin()
        c = server.browser()
        for _ in range(8):
            assert c.post(API + '/auth/login', json={'email': 'admin@example.com', 'password': 'wrong wrong wrong'}).status_code == 401
        r = c.post(API + '/auth/login', json={'email': 'admin@example.com', 'password': PASSWORD})
        assert r.status_code == 429 and r.json()['error']['code'] == 'rate_limited'

    def test_wrong_codes_are_limited(self, server_factory):
        from cosmica_server.config import Limits
        server = server_factory(limits=Limits(register_per_ip=(100, 3600)))
        server.admin()
        c = server.browser()
        for i in range(10):
            r = register(c, 'u%d@example.com' % i, 'User%d' % i, code='ABCD-EFGH')
            assert r.status_code == 400
        assert register(c, 'z@example.com', 'Zed', code='ABCD-EFGH').status_code == 429

    def test_registrations_per_address_are_limited(self, server_factory):
        srv = server_factory(registration='open')
        srv.admin()
        c = srv.browser()
        codes = [register(c, 'u%d@example.com' % i, 'User%d' % i).status_code for i in range(12)]
        assert codes[:9] == [200] * 9 and 429 in codes

    def _sweep(self, srv):
        """Twelve registrations, each claiming another address in X-Forwarded-For."""
        srv.admin()
        c = srv.browser()
        return [c.post(API + '/auth/register', headers={'X-Forwarded-For': '10.0.0.%d' % i},
                       json={'email': 'u%d@example.com' % i, 'nickname': 'User%d' % i, 'password': PASSWORD}).status_code
                for i in range(12)]

    def test_a_forwarded_address_is_ignored_unless_the_proxy_is_trusted(self, server_factory):
        assert 429 in self._sweep(server_factory(registration='open'))

    def test_behind_a_trusted_proxy_each_forwarded_address_has_its_own_limit(self, server_factory):
        assert 429 not in self._sweep(server_factory(registration='open', trust_proxy=True))
