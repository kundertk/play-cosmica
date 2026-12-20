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
