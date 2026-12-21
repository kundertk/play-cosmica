from cosmica_server import galaxies
from server_helpers import API


def setup_route(server):
    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    for empire in galaxy.empires.values():
        empire.ai = 0
    galaxy.ships.clear()
    galaxy.regiments.clear()
    source, relay, destination = list(galaxy.systems.values())[:3]
    for system in (source, relay, destination):
        system.setMyEmpire(galaxy.empires['1'])
        system.cities = 50
        system.cityIndustry = [0, 0, 0]
        for id in system.myIndustry:
            system.myIndustry[id] = 0
        system.AL = system.EC = system.IA = 0.0
    source.AL = 10000.0
    source.myIndustry['37'] = relay.myIndustry['37'] = 1
    source.availWGC = relay.availWGC = 5
    destination.availWGC = 0
    source.connectedSystems = []
    relay.connectedSystems = [destination.id]
    destination.connectedSystems = [relay.id]
    for system in galaxy.systems.values():
        system.setWarpConnections()
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    return visitor, galaxy, source, relay, destination


def test_multi_hop_order_advances_after_rounds_and_survives_reload(server):
    visitor, galaxy, source, relay, destination = setup_route(server)
    body = {'from_system': source.id, 'to_system': destination.id, 'kind': 'REG', 'one_time': True,
            'alloy': 100, 'energy_crystals': 0, 'intelligent_arrays': 0, 'request_id': 'multi1'}
    preview = visitor.post(API + '/demo/trade/preview', json={'from_system': source.id, 'to_system': destination.id})
    assert preview.json()['systems'] == [source.id, relay.id, destination.id]
    response = visitor.put(API + '/demo/trade', json=body)
    assert response.status_code == 200, response.text
    route = next(route for route in response.json()['trade_routes'] if route['multi_hop'])
    assert route['shipments'][0]['current_system'] == source.id
    assert visitor.put(API + '/demo/trade', json=body).status_code == 200
    assert visitor.get(API + '/demo/map').json() == response.json()
    first = visitor.post(API + '/demo/end-round')
    assert first.status_code == 200, first.text
    route = next(route for route in first.json()['trade_routes'] if route['multi_hop'])
    assert route['shipments'][0]['current_system'] == relay.id
    assert next(system for system in first.json()['systems'] if system['id'] == destination.id)['resources']['alloy'] == 0
    second = visitor.post(API + '/demo/end-round')
    assert second.status_code == 200, second.text
    assert not [route for route in second.json()['trade_routes'] if route['multi_hop']]
    assert next(system for system in second.json()['systems'] if system['id'] == destination.id)['resources']['alloy'] == 100


def test_multi_hop_cancel_returns_cargo_to_current_planet(server):
    visitor, _, source, relay, destination = setup_route(server)
    body = {'from_system': source.id, 'to_system': destination.id, 'kind': 'REG', 'one_time': True,
            'alloy': 100, 'energy_crystals': 0, 'intelligent_arrays': 0, 'request_id': 'multi2'}
    route = next(route for route in visitor.put(API + '/demo/trade', json=body).json()['trade_routes'] if route['multi_hop'])
    assert visitor.post(API + '/demo/end-round').status_code == 200
    result = visitor.delete(API + '/demo/trade/' + route['id'])
    assert result.status_code == 200, result.text
    assert next(system for system in result.json()['systems'] if system['id'] == relay.id)['resources']['alloy'] == 100


def test_ship_movement_gets_gate_capacity_before_multi_hop_trade(server):
    from battle_helpers import armed_designs, put_ships_in_system
    visitor, _, source, relay, destination = setup_route(server)
    body = {'from_system': source.id, 'to_system': destination.id, 'kind': 'REG', 'one_time': True,
            'alloy': 100, 'energy_crystals': 0, 'intelligent_arrays': 0, 'request_id': 'multi3'}
    assert visitor.put(API + '/demo/trade', json=body).status_code == 200
    galaxy = server.games._demo_galaxy()
    home = galaxy.systems[source.id]
    design = armed_designs(galaxy.empires['1'])[0].id
    ships = put_ships_in_system(galaxy, home, '1', [design] * 5)
    assert galaxy.moveShips([ship.id for ship in ships], '1', relay.id) == 1
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    first = visitor.post(API + '/demo/end-round')
    assert first.status_code == 200, first.text
    route = next(route for route in first.json()['trade_routes'] if route['multi_hop'])
    assert route['shipments'][0]['current_system'] == source.id
    second = visitor.post(API + '/demo/end-round')
    assert second.status_code == 200, second.text
    route = next(route for route in second.json()['trade_routes'] if route['multi_hop'])
    assert route['shipments'][0]['current_system'] == relay.id


def test_troop_movement_gets_gate_capacity_before_multi_hop_trade(server):
    visitor, _, source, relay, destination = setup_route(server)
    body = {'from_system': source.id, 'to_system': destination.id, 'kind': 'REG', 'one_time': True,
            'alloy': 100, 'energy_crystals': 0, 'intelligent_arrays': 0, 'request_id': 'multitroops'}
    assert visitor.put(API + '/demo/trade', json=body).status_code == 200
    galaxy = server.games._demo_galaxy()
    units = [galaxy.setNewRegiment('1', source.id, '1').id for _ in range(41)]
    assert galaxy.moveReg(units, '1', relay.id) == 1
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    first = visitor.post(API + '/demo/end-round')
    assert first.status_code == 200, first.text
    route = next(route for route in first.json()['trade_routes'] if route['multi_hop'])
    assert route['shipments'][0]['current_system'] == source.id


def test_failed_round_does_not_consume_multi_hop_cargo(server, monkeypatch):
    from cosmica_server import multi_trade
    visitor, _, source, _, destination = setup_route(server)
    body = {'from_system': source.id, 'to_system': destination.id, 'kind': 'REG', 'one_time': True,
            'alloy': 100, 'energy_crystals': 0, 'intelligent_arrays': 0, 'request_id': 'multi4'}
    queued = visitor.put(API + '/demo/trade', json=body)
    assert queued.status_code == 200
    def fail(_galaxy):
        raise ValueError('simulated shipment failure')
    monkeypatch.setattr(multi_trade, 'process', fail)
    assert visitor.post(API + '/demo/end-round').status_code == 409
    assert visitor.get(API + '/demo/map').json() == queued.json()


def test_multi_hop_gate_splits_large_cargo_across_rounds(server):
    visitor, _, source, relay, destination = setup_route(server)
    body = {'from_system': source.id, 'to_system': destination.id, 'kind': 'REG', 'one_time': True,
            'alloy': 9000, 'energy_crystals': 0, 'intelligent_arrays': 0, 'request_id': 'multi5'}
    assert visitor.put(API + '/demo/trade', json=body).status_code == 200
    first = visitor.post(API + '/demo/end-round')
    assert first.status_code == 200, first.text
    route = next(route for route in first.json()['trade_routes'] if route['multi_hop'])
    assert {shipment['current_system'] for shipment in route['shipments']} == {source.id, relay.id}
    assert sum(shipment['alloy'] for shipment in route['shipments']) == 9000
    second = visitor.post(API + '/demo/end-round')
    assert second.status_code == 200, second.text
    route = next(route for route in second.json()['trade_routes'] if route['multi_hop'])
    delivered = next(system for system in second.json()['systems'] if system['id'] == destination.id)['resources']['alloy']
    assert delivered > 0
    assert delivered + sum(shipment['alloy'] for shipment in route['shipments']) == 9000
    third = visitor.post(API + '/demo/end-round')
    assert third.status_code == 200, third.text
    assert not [route for route in third.json()['trade_routes'] if route['multi_hop']]
    assert next(system for system in third.json()['systems'] if system['id'] == destination.id)['resources']['alloy'] == 9000


def test_all_production_multi_hop_sends_new_output_each_round(server):
    visitor, _, source, relay, destination = setup_route(server)
    galaxy = server.games._demo_galaxy()
    producer = galaxy.systems[source.id]
    producer.myIndustry['1'] = 1
    producer.cityIndustry = [50, 0, 0]
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    body = {'from_system': source.id, 'to_system': destination.id, 'kind': 'GEN', 'one_time': False,
            'alloy': 0, 'energy_crystals': 0, 'intelligent_arrays': 0}
    queued = visitor.put(API + '/demo/trade', json=body)
    assert queued.status_code == 200, queued.text
    first = visitor.post(API + '/demo/end-round')
    assert first.status_code == 200, first.text
    route = next(route for route in first.json()['trade_routes'] if route['multi_hop'])
    assert route['shipments'][0]['current_system'] == relay.id
    amount = route['shipments'][0]['alloy']
    assert amount > 0
    second = visitor.post(API + '/demo/end-round')
    assert second.status_code == 200, second.text
    target = next(system for system in second.json()['systems'] if system['id'] == destination.id)
    assert target['resources']['alloy'] == amount
    assert any(route['multi_hop'] for route in second.json()['trade_routes'])
