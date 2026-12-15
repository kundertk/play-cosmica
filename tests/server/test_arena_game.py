"""An Arena game from creation to the final standings, with a real battle in the Node engine."""
from arena_helpers import fleet, ready, started_arena
from server_helpers import API


def test_a_two_player_game_is_fought_and_scored(server):
    admin, (p1, p2), gid = started_arena(server, rounds=1)
    assert fleet(p1, gid, [('stock:SDN', 1)]).status_code == 200
    assert fleet(p2, gid, [('stock:HCO', 1)]).status_code == 200
    assert ready(p1, gid).status_code == 200
    r = ready(p2, gid)
    assert r.status_code == 200, r.text
    state = p1.get(API + '/games/%s/arena' % gid).json()
    assert state['state'] == 'finished'
    rnd = state['rounds'][0]
    assert rnd['battle'] and rnd['ticks'] > 0
    assert sorted(p['place'] for p in rnd['places']) == [1, 2]
    assert sorted(p['points'] for p in rnd['places']) == [0, 1]
    assert state['podium'][0]['points'] == 1
    assert p1.get(API + '/games/%s/arena/rounds/1/recording' % gid).status_code == 200
