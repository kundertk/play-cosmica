"""Galaxy map reads use the viewing empire's rules and require game membership."""
from server_helpers import API, PASSWORD


def test_galaxy_map_visibility_and_membership(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    other_game = server.create_game(admin, name='Other game')
    outsider = server.browser()
    outsider.post(API + '/auth/register', json={'email': 'other@example.com', 'nickname': 'Other',
                                                'password': PASSWORD, 'code': other_game['code']})
    path = API + '/games/' + game['id'] + '/map'
    assert player.get(path).status_code == 409
    server.start(admin, game['id'])
    assert server.browser().get(path).status_code == 401
    assert outsider.get(path).status_code == 404
    assert admin.get(path).status_code == 404
    response = player.get(path)
    assert response.status_code == 200, response.text
    result = response.json()
    galaxy = server.games._galaxies[game['id']]
    visible = galaxy.getAllSystemInfo(result['empire_id'])
    assert len(result['systems']) == len(visible)
    assert any(system['owner_id'] == result['empire_id'] and system['resources'] is not None for system in result['systems'])
    assert any('AL' not in data for data in visible.values())
    for system in result['systems']:
        source = visible[system['id']]
        assert (system['resources'] is not None) == ('AL' in source)
        assert (system['industry'] is not None) == ('myIndustry' in source)
        assert system['connections'] == source['connectedSystems']


def test_shared_demo_advance_and_reset(server):
    first = server.browser()
    second = server.browser()
    start = first.get(API + '/demo/map')
    assert start.status_code == 200, start.text
    initial = start.json()
    assert second.get(API + '/demo/map').json() == initial
    advanced = first.post(API + '/demo/end-round')
    assert advanced.status_code == 200, advanced.text
    assert advanced.json()['round'] == initial['round'] + 1
    assert second.get(API + '/demo/map').json() == advanced.json()
    reset = second.post(API + '/demo/reset')
    assert reset.status_code == 200, reset.text
    assert reset.json() == initial
    assert first.get(API + '/demo/map').json() == initial
