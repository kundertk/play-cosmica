"""Admin observation is read-only and uses the selected empire's visibility."""
from server_helpers import API


def test_observer_authorization_visibility_and_no_writes(server):
    admin = server.admin()
    game = server.create_game(admin)
    first = server.player(game['code'], 1)
    second = server.player(game['code'], 2)
    server.start(admin, game['id'])
    base = API + '/admin/games/%s/observer/empires' % game['id']
    assert server.browser().get(base).status_code == 401
    assert first.get(base).status_code == 403
    assert first.get(base + '/2').status_code == 403
    empires = admin.get(base)
    assert empires.status_code == 200, empires.text
    assert {'1', '2'} <= {empire['id'] for empire in empires.json()}
    observed = admin.get(base + '/2')
    assert observed.status_code == 200, observed.text
    snapshot = observed.json()
    assert snapshot['empire']['id'] == '2'
    normal_map = second.get(API + '/games/%s/map' % game['id']).json()
    assert snapshot['map'] == normal_map
    assert snapshot['research'] == second.get(API + '/games/%s/research' % game['id']).json()
    assert snapshot['units'] == second.get(API + '/games/%s/units' % game['id']).json()
    assert all(unit['from_system'] in {system['id'] for system in normal_map['systems']} for unit in snapshot['units'])
    assert admin.get(base + '/0').status_code == 404
    assert admin.get(base + '/missing').status_code == 404
    before = second.get(API + '/games/%s/map' % game['id']).json()
    assert admin.put(base + '/2', json={'points': 10}).status_code == 405
    assert admin.post(base + '/2', json={'points': 10}).status_code == 405
    assert second.get(API + '/games/%s/map' % game['id']).json() == before
    # Being an admin does not grant membership-based order access.
    assert admin.put(API + '/games/%s/research/2' % game['id'], json={'points': 1}).status_code == 404


def test_observer_activity_and_intelligence_are_empire_scoped(server, monkeypatch, tmp_path):
    from cosmica_server import galaxies
    admin = server.admin()
    game = server.create_game(admin)
    server.player(game['code'], 1)
    server.start(admin, game['id'])
    galaxy = server.games._galaxies[game['id']]
    ai_empire = galaxy.empires['2']
    ai = ai_empire.myAIPlayer
    assert ai_empire.ai and ai is not None
    monkeypatch.chdir(tmp_path)
    ai.setLog('========assessSituation')
    ai.setLog('Scout sent to Frontier')
    ai.setLog('========ERROR with doMyTurn==========!!! test')
    system = next(system for system in galaxy.systems.values() if system.myEmpireID != '2')
    ai.lastKnownIntel[system.id] = {'shipReport': {'round': 1, 'source': 'battle', 'data': {'0': '1 - Scout'}}}
    snapshot = admin.get(API + '/admin/games/%s/observer/empires/2' % game['id']).json()
    assert [row['kind'] for row in snapshot['activity'][-3:]] == ['stage', 'decision', 'error']
    assert any(row['system_id'] == system.id and row['source'] == 'battle' for row in snapshot['intelligence'])
    other = admin.get(API + '/admin/games/%s/observer/empires/1' % game['id']).json()
    assert other['activity'] == []
    assert not any(row['source'] == 'battle' and row['system_id'] == system.id for row in other['intelligence'])
    for index in range(501):
        ai.setLog('Decision %d' % index)
    assert len(ai.observerActivity) == 500
    galaxies.save_galaxy(galaxy, server.games._galaxy_path(game['id']))
    server.games._galaxies.clear()
    restored = admin.get(API + '/admin/games/%s/observer/empires/2' % game['id']).json()
    assert len(restored['activity']) == 500
    assert restored['activity'][-1]['message'] == 'Decision 500'
