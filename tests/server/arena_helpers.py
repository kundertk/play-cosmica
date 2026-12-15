"""Helpers for the Arena tests."""
from server_helpers import API


def arena_game(server, admin, players=2, **settings):
    body = {'name': 'Arena test', 'kind': 'arena', 'max_players': players, 'round_length_minutes': 60, 'settings': settings}
    r = admin.post(API + '/admin/games', json=body)
    assert r.status_code == 201, r.text
    return r.json()


def started_arena(server, players=2, **settings):
    """An admin, the player browsers and the id of a running Arena game."""
    admin = server.admin()
    game = arena_game(server, admin, players, **settings)
    browsers = [server.player(game['code'], n) for n in range(1, players + 1)]
    r = admin.post(API + '/admin/games/%s/start' % game['id'])
    assert r.status_code == 202, r.text
    return admin, browsers, game['id']


def fleet(client, gid, entries, flagship=None):
    body = {'entries': [{'design_id': d, 'count': c} for d, c in entries], 'flagship': flagship}
    return client.put(API + '/games/%s/arena/fleet' % gid, json=body)


def ready(client, gid, value=True):
    return client.post(API + '/games/%s/ready' % gid, json={'ready': value})


def blank_quads(**quads):
    out = {q: {'components': [], 'weapons': []} for q in ('fore', 'aft', 'port', 'star')}
    out.update(quads)
    return out
