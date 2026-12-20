import pytest


def test_warp_error_reports_required_and_owned_gate_capacity(server):
    from cosmica_server.errors import ApiError

    galaxy = server.games._demo_galaxy()
    owned = [system for system in galaxy.systems.values() if system.myEmpireID == '1']
    origin, target = next((a, b) for a in owned for b in owned if a.id != b.id and b.id not in a.connectedSystems)
    design_id = next(iter(galaxy.empires['1'].shipDesigns))
    ship = origin.addShip(1, '1', design_id, addCadet=0)
    assert not isinstance(ship, str)
    origin.availWGC = origin.usedWGC = 0
    target.availWGC = target.usedWGC = 0
    with pytest.raises(ApiError) as error:
        server.games._move_units(galaxy, '1', 'ship', [ship.id], target.id)
    assert '1 required' in error.value.message
    assert f'{origin.name} has 0 available' in error.value.message
    assert f'{target.name} has 0 available' in error.value.message
    assert ship.toSystem == ship.fromSystem


def test_warp_error_does_not_expose_other_empires_gate_capacity(server):
    from cosmica_server.errors import ApiError

    galaxy = server.games._demo_galaxy()
    origin, target = next((a, b) for a in galaxy.systems.values() for b in galaxy.systems.values()
                          if a.myEmpireID == '1' and b.myEmpireID != '1' and b.id not in a.connectedSystems)
    galaxy.empires['1'].diplomacy[target.myEmpireID].diplomacyID = 2
    ship = origin.addShip(1, '1', next(iter(galaxy.empires['1'].shipDesigns)), addCadet=0)
    assert not isinstance(ship, str)
    origin.availWGC = origin.usedWGC = 0
    target.availWGC, target.usedWGC = 37, 5
    with pytest.raises(ApiError) as error:
        server.games._move_units(galaxy, '1', 'ship', [ship.id], target.id)
    assert '1 required' in error.value.message
    assert f'{target.name} has' not in error.value.message
    assert '32 available' not in error.value.message


def test_movement_preview_is_read_only_and_hides_foreign_gate_information(server):
    from cosmica_server import galaxies

    visitor = server.browser()
    galaxy = server.games._demo_galaxy()
    owned = [system for system in galaxy.systems.values() if system.myEmpireID == '1']
    origin = next(a for a in owned if any(b.id != a.id and b.id not in a.connectedSystems for b in owned)
                  and any(b.id in a.connectedSystems for b in owned)
                  and any(b.myEmpireID != '1' and b.id not in a.connectedSystems for b in galaxy.systems.values()))
    adjacent = next(b for b in owned if b.id in origin.connectedSystems)
    distant = next(b for b in owned if b.id != origin.id and b.id not in origin.connectedSystems)
    foreign = next(b for b in galaxy.systems.values() if b.myEmpireID != '1' and b.id not in origin.connectedSystems)
    ship = origin.addShip(1, '1', next(iter(galaxy.empires['1'].shipDesigns)), addCadet=0)
    assert not isinstance(ship, str)
    origin.availWGC = origin.usedWGC = 0
    distant.availWGC = distant.usedWGC = 0
    foreign.availWGC, foreign.usedWGC = 37, 5
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    before = visitor.get('/api/v1/demo/units').json()
    result = visitor.post('/api/v1/demo/units/movement-preview', json={'kind': 'ship', 'unit_ids': [ship.id]})
    assert result.status_code == 200, result.text
    options = {row['id']: row for row in result.json()}
    assert options[origin.id]['status'] == 'invalid'
    assert options[adjacent.id]['status'] == 'valid' and options[adjacent.id]['warp_cost'] == 0
    assert options[distant.id]['status'] == 'invalid' and '1 required' in options[distant.id]['reason']
    assert options[foreign.id]['status'] == 'unknown' and options[foreign.id]['warp_cost'] == 1
    assert visitor.get('/api/v1/demo/units').json() == before
    assert server.games._demo_galaxy().systems[origin.id].usedWGC == 0


def test_regiment_preview_uses_transport_count_for_warp_cost(server):
    import pickle

    galaxy = server.games._demo_galaxy()
    owned = [system for system in galaxy.systems.values() if system.myEmpireID == '1']
    origin, target = next((a, b) for a in owned for b in owned if a.id != b.id and b.id not in a.connectedSystems)
    origin.availWGC = target.availWGC = 5
    origin.usedWGC = target.usedWGC = 0
    units = [galaxy.setNewRegiment('1', origin.id, '1').id for _ in range(11)]
    options = server.games._movement_options(pickle.dumps(galaxy), '1', 'regiment', units)
    result = next(row for row in options if row['id'] == target.id)
    assert result['status'] == 'valid' and result['warp_cost'] == 2
    foreign = next(system for system in galaxy.systems.values() if system.myEmpireID != '1' and system.id not in origin.connectedSystems)
    unknown = next(row for row in options if row['id'] == foreign.id)
    assert unknown['status'] == 'unknown' and unknown['warp_cost'] == 2
    assert origin.usedWGC == 0 and target.usedWGC == 0
    galaxy.empires['1'].roundComplete = 1
    ready_options = server.games._movement_options(pickle.dumps(galaxy), '1', 'regiment', units)
    blocked = next(row for row in ready_options if row['id'] == target.id)
    assert blocked['status'] == 'invalid' and 'Take back your turn' in blocked['reason']


def test_live_preview_requires_membership_and_owned_units(server):
    from server_helpers import API

    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    galaxy = server.games._galaxies[game['id']]
    origin = next(system for system in galaxy.systems.values() if system.myEmpireID == '1')
    own = origin.addShip(1, '1', next(iter(galaxy.empires['1'].shipDesigns)), addCadet=0)
    assert not isinstance(own, str)
    enemy = next(unit for unit in galaxy.ships.values() if unit.empireID != '1')
    path = API + '/games/' + game['id'] + '/units/movement-preview'
    body = {'kind': 'ship', 'unit_ids': [own.id]}
    assert admin.post(path, json=body).status_code == 404
    assert player.post(path, json={'kind': 'ship', 'unit_ids': [enemy.id]}).status_code == 404
    assert player.post(path, json=body).status_code == 200
