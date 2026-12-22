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
    assert result['research_points_available'] == galaxy.empires[result['empire_id']].rpAvail
    visible = galaxy.getAllSystemInfo(result['empire_id'])
    assert len(result['systems']) == len(visible)
    assert any(system['owner_id'] == result['empire_id'] and system['resources'] is not None for system in result['systems'])
    assert any('AL' not in data for data in visible.values())
    for system in result['systems']:
        source = visible[system['id']]
        assert (system['resources'] is not None) == ('AL' in source)
        assert (system['industry'] is not None) == ('myIndustry' in source)
        assert system['industry_cities_used'] == (galaxy.systems[system['id']].citiesUsed if system['owner_id'] == result['empire_id'] else None)
        assert system['shipyard_capacity'] == source.get('availSYC')
        assert system['connections'] == source['connectedSystems']


def test_map_shows_enemy_hulls_only_at_owned_systems_and_hides_their_orders(server):
    from cosmica_server import galaxies
    from battle_helpers import armed_designs, put_ships_in_system
    admin = server.admin()
    game = server.create_game(admin)
    first = server.player(game['code'], 1)
    second = server.player(game['code'], 2)
    server.start(admin, game['id'])
    galaxy = server.games._galaxies[game['id']]
    galaxy.empires['1'].rpAvail = 7
    galaxy.empires['2'].rpAvail = 2
    home = galaxy.getMyCaptialSystem('1')
    destination = galaxy.getMyCaptialSystem('2')
    mine = put_ships_in_system(galaxy, home, '1', [armed_designs(galaxy.empires['1'])[0].id] * 2)
    theirs = put_ships_in_system(galaxy, home, '2', [armed_designs(galaxy.empires['2'])[0].id] * 3)
    put_ships_in_system(galaxy, destination, '2', [armed_designs(galaxy.empires['2'])[0].id])
    mine[0].toSystem = destination.id
    theirs[0].toSystem = destination.id
    theirs[1].toSystem = destination.id
    galaxies.save_galaxy(galaxy, server.games._galaxy_path(game['id']))
    path = API + '/games/' + game['id'] + '/map'
    first_map, second_map = first.get(path).json(), second.get(path).json()
    assert first_map['research_points_available'] == 7
    assert second_map['research_points_available'] == 2
    first_home = next(item for item in first_map['systems'] if item['id'] == home.id)
    second_home = next(item for item in second_map['systems'] if item['id'] == home.id)
    assert first_home['stationary_ships'] == 1
    assert second_home['stationary_ships'] == 1
    assert first_home['orbit_ships'] == [{'hull': mine[1].myShipHull.abr, 'size': mine[1].myShipHull.size}]
    assert second_home['orbit_ships'] == [{'hull': theirs[2].myShipHull.abr, 'size': theirs[2].myShipHull.size}]
    assert first_home['enemy_ships'] == [{'empire_id': '2', 'hull': theirs[2].myShipHull.abr, 'size': theirs[2].myShipHull.size, 'count': 1}]
    assert next(item for item in first_map['systems'] if item['id'] == destination.id)['enemy_ships'] == []
    assert second_home['enemy_ships'] == []
    assert all(not item['enemy_ships'] for item in second_map['systems'])
    first_moves = [item for item in first_map['unit_movements'] if item['from_system'] == home.id and item['to_system'] == destination.id and item['kind'] == 'ship']
    second_moves = [item for item in second_map['unit_movements'] if item['from_system'] == home.id and item['to_system'] == destination.id and item['kind'] == 'ship']
    assert first_moves == [{'from_system': home.id, 'to_system': destination.id, 'kind': 'ship', 'count': 1}]
    assert second_moves == [{'from_system': home.id, 'to_system': destination.id, 'kind': 'ship', 'count': 2}]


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


def test_city_production_is_shared_validated_and_reset(server):
    one, two = server.browser(), server.browser()
    start = one.get(API + '/demo/map').json()
    own = next(system for system in start['systems'] if system['owner_id'] == start['empire_id'] and system['cities'] > 0)
    other = next(system for system in start['systems'] if system['owner_id'] != start['empire_id'])
    path = API + '/demo/systems/%s/city-allocation' % own['id']
    allocation = {'alloy': 0, 'energy_crystals': own['cities'], 'intelligent_arrays': 0}
    assert one.put(path, json={**allocation, 'alloy': -1}).status_code == 422
    assert one.put(path, json={**allocation, 'alloy': 1}).status_code == 400
    assert one.put(API + '/demo/systems/%s/city-allocation' % other['id'], json=allocation).status_code == 400
    assert two.get(API + '/demo/map').json() == start
    result = one.put(path, json=allocation)
    assert result.status_code == 200, result.text
    updated = next(system for system in two.get(API + '/demo/map').json()['systems'] if system['id'] == own['id'])
    assert updated['city_allocation'] == [0, own['cities'], 0]
    assert updated['city_allocation_baseline'] == own['city_allocation']
    assert next(system for system in start['systems'] if system['id'] == other['id'])['city_allocation_baseline'] is None
    partial = {'alloy': 0, 'energy_crystals': own['cities'] - 1, 'intelligent_arrays': 0}
    assert one.put(path, json=partial).status_code == 200
    draft = next(system for system in two.get(API + '/demo/map').json()['systems'] if system['id'] == own['id'])
    assert draft['city_allocation_draft'] == [0, own['cities'] - 1, 0]
    assert draft['city_allocation'] == [0, own['cities'], 0]
    assert draft['city_allocation_baseline'] == own['city_allocation']
    second_allocation = {'alloy': own['cities'], 'energy_crystals': 0, 'intelligent_arrays': 0}
    assert one.put(path, json=second_allocation).status_code == 200
    after_second = next(system for system in two.get(API + '/demo/map').json()['systems'] if system['id'] == own['id'])
    assert after_second['city_allocation_baseline'] == own['city_allocation']
    assert one.put(path, json=allocation).status_code == 200
    after = one.post(API + '/demo/end-round')
    assert after.status_code == 200
    assert next(system for system in after.json()['systems'] if system['id'] == own['id'])['production']['energy_crystals'] > 0
    assert two.post(API + '/demo/reset').json() == start


def test_live_city_production_requires_membership_and_ownership(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    state = player.get(API + '/games/%s/map' % game['id']).json()
    own = next(system for system in state['systems'] if system['owner_id'] == state['empire_id'] and system['cities'] > 0)
    other = next(system for system in state['systems'] if system['owner_id'] != state['empire_id'])
    body = {'alloy': own['cities'], 'energy_crystals': 0, 'intelligent_arrays': 0}
    base = API + '/games/%s/systems/' % game['id']
    assert admin.put(base + own['id'] + '/city-allocation', json=body).status_code == 404
    assert player.put(base + other['id'] + '/city-allocation', json=body).status_code == 400
    assert player.put(base + own['id'] + '/city-allocation', json=body).status_code == 200
    assert next(system for system in player.get(API + '/games/%s/map' % game['id']).json()['systems'] if system['id'] == own['id'])['city_allocation'] == [own['cities'], 0, 0]


def test_demo_research_sets_total_and_preserves_research_points(server):
    one, two = server.browser(), server.browser()
    initial = one.get(API + '/demo/research').json()
    galaxy = server.games._demo_galaxy()
    empire = galaxy.empires['1']
    technology = next(tech for tech in empire.techTree.values()
                      if not tech.complete and tech.requiredPoints - tech.currentPoints >= 2
                      and sum(bool(empire.techTree[id].complete) for id in tech.preTechs) >= tech.preTechNum)
    if initial['available_points'] < 2:
        galaxy.empires['1'].rpAvail = 10
        from cosmica_server import galaxies
        galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
        initial = one.get(API + '/demo/research').json()
    url = API + '/demo/research/' + technology.id
    assert one.put(url, json={'points': -1}).status_code == 422
    assert one.put(url, json={'points': 2}).status_code == 200
    result = two.put(url, json={'points': 1})
    assert result.status_code == 200, result.text
    assert result.json()['available_points'] == initial['available_points'] - 1
    assert two.get(API + '/demo/map').json()['research_points_available'] == result.json()['available_points']
    assert next(tech for tech in result.json()['technologies'] if tech['id'] == technology.id)['ordered_points'] == 1
    assert one.get(API + '/demo/research').json() == result.json()
    assert two.put(url, json={'points': 0}).json()['available_points'] == initial['available_points']
    assert one.put(url, json={'points': technology.requiredPoints + 1}).status_code == 400
    assert one.put(API + '/demo/research/missing', json={'points': 1}).status_code == 404


def test_automatic_research_targets_and_preserves_manual_orders(server):
    from cosmica_server.games import GameService
    from cosmica_server import galaxies
    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    empire = galaxy.empires['1']
    empire.techOrders = {}
    empire.rpAvail = 12
    empire.rpUsed = 0
    target = next(tech for tech in empire.techTree.values() if not tech.complete and
                  tech.requiredPoints - tech.currentPoints >= 12 and
                  sum(bool(empire.techTree[p].complete) for p in tech.preTechs) >= tech.preTechNum)
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    response = visitor.put(API + '/demo/research-target', json={'target_id': target.id})
    assert response.status_code == 200, response.text
    assert visitor.get(API + '/demo/research').json()['target_id'] == target.id
    galaxy = server.games._demo_galaxy()
    GameService._auto_research(galaxy)
    orders = galaxy.empires['1'].getMyOrdersByRound('techOrders')
    assert [(order['type'], int(order['value'])) for order in orders.values()] == [(target.id, 12)]
    assert galaxy.empires['1'].rpAvail == 0
    assert visitor.put(API + '/demo/research-target', json={'target_id': 'missing'}).status_code == 400

    empire = server.games._demo_galaxy().empires['1']
    empire.techOrders = {}
    empire.rpAvail, empire.rpUsed = 12, 0
    assert empire.genTechOrder({'type': target.id, 'round': empire.myGalaxy.currentRound, 'value': 2}) == 1
    GameService._auto_research(empire.myGalaxy)
    orders = empire.getMyOrdersByRound('techOrders')
    assert sum(int(order['value']) for order in orders.values()) == 12
    assert next(int(order['value']) for order in orders.values() if order['type'] == target.id) >= 2


def test_research_target_follows_available_prerequisites():
    from types import SimpleNamespace
    from cosmica_server.games import GameService
    def tech(id, prerequisites=(), required=0, cost=10, complete=False):
        return SimpleNamespace(id=id, preTechs=prerequisites, preTechNum=required,
                               requiredPoints=cost, currentPoints=0, complete=complete)
    empire = SimpleNamespace(techTree={t.id: t for t in [
        tech('a', cost=10), tech('b', cost=30), tech('target', ('a', 'b'), 1)]})
    assert [item.id for item in GameService._research_frontier(empire, 'target')] == ['a']
    empire.techTree['a'].complete = True
    assert [item.id for item in GameService._research_frontier(empire, 'target')] == ['target']


def test_automatic_research_is_reported_at_round_end(server):
    from cosmica_server import galaxies
    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    empire = galaxy.empires['1']
    empire.techOrders = {}
    empire.rpAvail, empire.rpUsed = 7, 0
    target = next(tech for tech in empire.techTree.values() if not tech.complete and
                  tech.requiredPoints - tech.currentPoints >= 7 and
                  sum(bool(empire.techTree[p].complete) for p in tech.preTechs) >= tech.preTechNum)
    empire.research_target_id = target.id
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    response = visitor.post(API + '/demo/end-round')
    assert response.status_code == 200, response.text
    reports = visitor.get(API + '/demo/mail').json()
    report = next(row for row in reports if row['subject'].startswith('Automatic research allocation'))
    assert any(target.name in line and '7 points' in line for line in report['body'])
    assert visitor.get(API + '/demo/research').json()['previous_allocations'] == {target.id: 7}


def test_multiple_research_targets_preserve_legacy_and_share_points(server):
    from cosmica_server import galaxies
    from cosmica_server.games import GameService
    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    empire = galaxy.empires['1']
    empire.techOrders = {}
    empire.rpAvail, empire.rpUsed = 10, 0
    choices = [tech for tech in empire.techTree.values() if not tech.complete and
               tech.requiredPoints - tech.currentPoints >= 5 and
               sum(bool(empire.techTree[p].complete) for p in tech.preTechs) >= tech.preTechNum][:2]
    assert len(choices) == 2
    empire.research_target_id = choices[0].id
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    assert visitor.get(API + '/demo/research').json()['target_ids'] == [choices[0].id]
    ids = [tech.id for tech in choices]
    response = visitor.put(API + '/demo/research-targets', json={'target_ids': ids})
    assert response.status_code == 200, response.text
    assert visitor.get(API + '/demo/research').json()['target_ids'] == ids
    assert response.json()['target_steps'] == {ids[0]: [ids[0]], ids[1]: [ids[1]]}
    galaxy = server.games._demo_galaxy()
    GameService._auto_research(galaxy)
    orders = galaxy.empires['1'].getMyOrdersByRound('techOrders')
    assert {order['type']: int(order['value']) for order in orders.values()} == {ids[0]: 5, ids[1]: 5}
    assert visitor.put(API + '/demo/research-targets', json={'target_ids': [ids[0], 'missing']}).status_code == 400
    assert visitor.get(API + '/demo/research').json()['target_ids'] == ids


def test_round_reports_are_shared_in_demo_and_private_in_games(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    path = API + '/games/%s/mail' % game['id']
    assert server.browser().get(path).status_code == 401
    assert admin.get(path).status_code == 404
    actual = player.get(path)
    assert actual.status_code == 200
    galaxy = server.games._galaxies[game['id']]
    assert len(actual.json()) == len(galaxy.empires['1'].mailBox)
    first = server.browser()
    before = first.get(API + '/demo/mail').json()
    assert first.post(API + '/demo/end-round').status_code == 200
    after = server.browser().get(API + '/demo/mail')
    assert after.status_code == 200, after.text
    assert len(after.json()) > len(before)
    assert all(isinstance(message['body'], list) for message in after.json())


def test_demo_movement_is_shared_validated_and_cancelled(server):
    first, second = server.browser(), server.browser()
    assert first.get(API + '/demo/units').status_code == 200
    galaxy = server.games._demo_galaxy()
    source = next(system for system in galaxy.systems.values() if system.myEmpireID == '1'
                  and any(galaxy.systems[id].myEmpireID == '1' for id in system.connectedSystems))
    regiment = galaxy.setNewRegiment('1', source.id, '1')
    regiment.setAvailSystems()
    from cosmica_server import galaxies
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    initial = first.get(API + '/demo/units')
    own_units = initial.json()
    assert own_units
    assert all((galaxy.ships if unit['kind'] == 'ship' else galaxy.regiments)[unit['id']].empireID == '1' for unit in own_units)
    chosen = None
    for unit in own_units:
        obj = (galaxy.ships if unit['kind'] == 'ship' else galaxy.regiments)[unit['id']]
        for destination in obj.availSystems:
            if destination == obj.fromSystem:
                continue
            body = {'kind': unit['kind'], 'unit_ids': [unit['id']], 'destination': destination}
            result = first.put(API + '/demo/units/movement', json=body)
            if result.status_code == 200:
                chosen = (unit, body)
                break
        if chosen:
            break
    assert chosen is not None
    unit, body = chosen
    assert first.put(API + '/demo/units/movement', json={**body, 'unit_ids': [unit['id'], unit['id']]}).status_code == 400
    updated = second.get(API + '/demo/units').json()
    assert next(row for row in updated if row['id'] == unit['id'] and row['kind'] == unit['kind'])['to_system'] == body['destination']
    assert second.put(API + '/demo/units/movement', json=body).status_code == 200
    assert second.put(API + '/demo/units/movement', json={**body, 'destination': None}).status_code == 200
    assert second.put(API + '/demo/units/movement', json={**body, 'destination': None}).status_code == 200
    assert first.get(API + '/demo/units').json() == initial.json()


def test_industry_construction_reports_city_and_resource_shortages(server):
    from cosmica_server import galaxies

    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    system = next(item for item in galaxy.systems.values() if item.myEmpireID == '1' and item.cities >= 2)
    industry = galaxy.industrydata['1']
    galaxy.empires['1'].techTree[industry.techReq].complete = 1
    system.citiesUsed = system.cities
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    url = API + '/demo/systems/%s/industry/1' % system.id
    response = visitor.put(url, json={'amount': 1})
    assert response.status_code == 400
    assert 'cities: %s required, 0 available' % industry.cities in response.json()['error']['message']
    system.citiesUsed = 0
    galaxy.empires['1'].CR = 0
    system.AL = 0
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    response = visitor.put(url, json={'amount': 1})
    assert response.status_code == 400
    assert 'Alloy: %s required, 0 available' % industry.costAL in response.json()['error']['message']
    assert not galaxy.empires['1'].industryOrders


def test_demo_industry_queue_replacement_refund_and_round(server):
    from cosmica_server import galaxies

    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    system = next(item for item in galaxy.systems.values() if item.myEmpireID == '1' and item.cities >= 2)
    industry = galaxy.industrydata['1']
    galaxy.empires['1'].techTree[industry.techReq].complete = 1
    galaxy.empires['1'].CR = 100000
    system.AL = 10000
    system.citiesUsed = 0
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    baseline = visitor.get(API + '/demo/map').json()
    before = next(item for item in baseline['systems'] if item['id'] == system.id)
    url = API + '/demo/systems/%s/industry/1' % system.id
    queued = visitor.put(url, json={'amount': 1})
    assert queued.status_code == 200, queued.text
    row = next(item for item in queued.json()['systems'] if item['id'] == system.id)
    assert row['pending_industry'] == {'1': 1}
    assert row['industry_cities_used'] == before['industry_cities_used'] + industry.cities
    assert row['industry']['1'] == before['industry']['1']
    assert row['resources']['alloy'] == before['resources']['alloy'] - industry.costAL
    assert visitor.put(url, json={'amount': 10000}).status_code == 400
    assert visitor.get(API + '/demo/map').json() == queued.json()
    cancelled = visitor.put(url, json={'amount': 0})
    assert cancelled.status_code == 200, cancelled.text
    assert next(item for item in cancelled.json()['systems'] if item['id'] == system.id) == before
    assert visitor.put(url, json={'amount': 1}).status_code == 200
    advanced = visitor.post(API + '/demo/end-round')
    assert advanced.status_code == 200, advanced.text
    after = next(item for item in advanced.json()['systems'] if item['id'] == system.id)
    assert after['industry']['1'] == before['industry']['1'] + 1
    assert after['pending_industry'] == {}


def test_trade_path_preview_is_read_only_and_checks_membership(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    base = API + '/games/%s' % game['id']
    state = player.get(base + '/map').json()
    own = next(system for system in state['systems'] if system['owner_id'] == state['empire_id'])
    foreign = next(system for system in state['systems'] if system['owner_id'] != state['empire_id'])
    body = {'from_system': own['id'], 'to_system': foreign['id']}
    assert server.browser().post(base + '/trade/preview', json=body).status_code == 401
    assert admin.post(base + '/trade/preview', json=body).status_code == 404
    result = player.post(base + '/trade/preview', json=body)
    assert result.status_code == 200, result.text
    assert result.json() == {'status': 'unknown', 'systems': [], 'hops': []}
    assert player.get(base + '/map').json() == state


def test_demo_trade_creation_replacement_and_cancel(server):
    from cosmica_server import galaxies

    visitor, other = server.browser(), server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    source = next(system for system in galaxy.systems.values() if system.myEmpireID == '1'
                  and any(galaxy.systems[id].myEmpireID == '1' for id in system.connectedSystems))
    target = next(galaxy.systems[id] for id in source.connectedSystems if galaxy.systems[id].myEmpireID == '1')
    source.AL = 100
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    initial = visitor.get(API + '/demo/map').json()
    body = {'from_system': source.id, 'to_system': target.id, 'kind': 'REG', 'one_time': True,
            'alloy': 10, 'energy_crystals': 0, 'intelligent_arrays': 0}
    created = visitor.put(API + '/demo/trade', json=body)
    assert created.status_code == 200, created.text
    route_id = '%s-%s-REG' % (source.id, target.id)
    assert any(route['id'] == route_id for route in created.json()['trade_routes'])
    assert other.get(API + '/demo/map').json() == created.json()
    assert visitor.put(API + '/demo/trade', json=body).json() == created.json()
    assert visitor.put(API + '/demo/trade', json={**body, 'alloy': 10000}).status_code == 400
    assert visitor.get(API + '/demo/map').json() == created.json()
    assert other.delete(API + '/demo/trade/' + route_id).status_code == 200
    assert other.delete(API + '/demo/trade/' + route_id).status_code == 200
    assert next(row for row in visitor.get(API + '/demo/map').json()['systems'] if row['id'] == source.id)['resources'] == next(row for row in initial['systems'] if row['id'] == source.id)['resources']


def test_live_trade_requires_membership_and_owned_source(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    map_path = API + '/games/%s/map' % game['id']
    galaxy = player.get(map_path).json()
    own = next(system for system in galaxy['systems'] if system['owner_id'] == galaxy['empire_id'])
    foreign = next(system for system in galaxy['systems'] if system['owner_id'] != galaxy['empire_id'])
    body = {'from_system': foreign['id'], 'to_system': own['id'], 'kind': 'REG', 'one_time': True,
            'alloy': 1, 'energy_crystals': 0, 'intelligent_arrays': 0}
    path = API + '/games/%s/trade' % game['id']
    assert server.browser().put(path, json=body).status_code == 401
    assert admin.put(path, json=body).status_code == 404
    assert player.put(path, json=body).status_code == 404
    assert player.get(map_path).json() == galaxy


def test_demo_market_order_reservation_retry_and_refund(server):
    from cosmica_server import galaxies

    first, second = server.browser(), server.browser()
    first.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    system = next(item for item in galaxy.systems.values() if item.myEmpireID == '1')
    system.AL = 100
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    body = {'request_id': 'market-test', 'system_id': system.id, 'action': 'sell',
            'resource': 'AL', 'amount': 10, 'price': 3}
    baseline = first.get(API + '/demo/map').json()
    before = next(row for row in baseline['systems'] if row['id'] == system.id)['resources']['alloy']
    assert first.post(API + '/demo/market/orders', json={**body, 'amount': -1}).status_code == 422
    result = first.post(API + '/demo/market/orders', json=body)
    assert result.status_code == 200, result.text
    assert len(result.json()['orders']) == 1
    assert second.post(API + '/demo/market/orders', json=body).json() == result.json()
    assert first.post(API + '/demo/market/orders', json={**body, 'amount': 11}).status_code == 409
    order_id = result.json()['orders'][0]['id']
    assert next(row for row in first.get(API + '/demo/map').json()['systems'] if row['id'] == system.id)['resources']['alloy'] == before - 10
    assert second.delete(API + '/demo/market/orders/' + order_id).json()['orders'] == []
    assert second.delete(API + '/demo/market/orders/' + order_id).status_code == 200
    assert next(row for row in first.get(API + '/demo/map').json()['systems'] if row['id'] == system.id)['resources']['alloy'] == before
    assert first.post(API + '/demo/market/orders', json=body).json()['orders'] == []


def test_live_market_rejects_other_empires_and_guests(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    state = player.get(API + '/games/%s/map' % game['id']).json()
    foreign = next(system for system in state['systems'] if system['owner_id'] != state['empire_id'])
    path = API + '/games/%s/market' % game['id']
    body = {'request_id': 'foreign', 'system_id': foreign['id'], 'action': 'sell',
            'resource': 'AL', 'amount': 1, 'price': 1}
    assert server.browser().get(path).status_code == 401
    assert admin.get(path).status_code == 404
    assert player.post(path + '/orders', json=body).status_code == 404
    assert player.get(path).status_code == 200


def test_demo_diplomacy_and_credit_total_are_shared_and_reversible(server):
    first, second = server.browser(), server.browser()
    start = first.get(API + '/demo/diplomacy')
    assert start.status_code == 200
    initial = start.json()
    target = next(empire for empire in initial['empires'] if empire['alive'])
    base = API + '/demo/diplomacy/' + target['id']
    assert first.put(base + '/intent', json={'intent': 'increase'}).status_code == 200
    assert next(empire for empire in second.get(API + '/demo/diplomacy').json()['empires'] if empire['id'] == target['id'])['intent'] == 'increase'
    assert first.put(base + '/credits', json={'amount': -1}).status_code == 422
    assert first.put(base + '/credits', json={'amount': 10}).status_code == 200
    replacement = second.put(base + '/credits', json={'amount': 5})
    assert replacement.status_code == 200
    assert replacement.json()['credits'] == initial['credits'] - 5
    assert next(empire for empire in replacement.json()['empires'] if empire['id'] == target['id'])['credits_pending'] == 5
    assert second.put(base + '/credits', json={'amount': 0}).json()['credits'] == initial['credits']
    assert first.put(API + '/demo/diplomacy/1/credits', json={'amount': 1}).status_code == 404
    assert first.put(base + '/credits', json={'amount': 1000000000}).status_code == 400


def test_live_diplomacy_requires_membership(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    path = API + '/games/%s/diplomacy' % game['id']
    assert server.browser().get(path).status_code == 401
    assert admin.get(path).status_code == 404
    state = player.get(path)
    assert state.status_code == 200
    target = next(empire for empire in state.json()['empires'] if empire['alive'])
    assert admin.put(path + '/' + target['id'] + '/credits', json={'amount': 1}).status_code == 404
    assert player.put(path + '/1/intent', json={'intent': 'decrease'}).status_code == 404


def test_demo_captain_assignment_is_idempotent_and_private(server):
    from cosmica_server import galaxies

    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    system = next(item for item in galaxy.systems.values() if item.myEmpireID == '1')
    design = next(iter(galaxy.empires['1'].shipDesigns))
    assert not isinstance(system.addShip(2, '1', design, addCadet=0), str)
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    state = visitor.get(API + '/demo/command')
    assert state.status_code == 200, state.text
    first, second = state.json()['ships'][:2]
    assignment = {'ship_id': first['id'], 'captain_id': second['captain_id']}
    result = visitor.put(API + '/demo/command/assignment', json=assignment)
    assert result.status_code == 200, result.text
    assert next(ship for ship in result.json()['ships'] if ship['id'] == first['id'])['captain_id'] == second['captain_id']
    assert visitor.put(API + '/demo/command/assignment', json=assignment).json() == result.json()
    captain_id = assignment['captain_id']
    assert visitor.put(API + '/demo/command/captains/' + captain_id + '/name', json={'name': 'Nova'}).status_code == 200
    assert visitor.put(API + '/demo/command/assignment', json={'ship_id': first['id'], 'captain_id': 'missing'}).status_code == 404
    assert visitor.put(API + '/demo/command/sort', json={'system_id': system.id}).status_code == 200


def test_live_command_is_limited_to_members(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    path = API + '/games/%s/command' % game['id']
    assert server.browser().get(path).status_code == 401
    assert admin.get(path).status_code == 404
    assert player.get(path).status_code == 200
    assert player.put(path + '/assignment', json={'ship_id': 'missing', 'captain_id': 'missing'}).status_code == 404


def test_in_game_messages_are_private_and_retries_do_not_duplicate(server):
    admin = server.admin()
    game = server.create_game(admin)
    first = server.player(game['code'], 1)
    second = server.player(game['code'], 2)
    server.start(admin, game['id'])
    first_state = first.get(API + '/games/%s/map' % game['id']).json()
    second_state = second.get(API + '/games/%s/map' % game['id']).json()
    path = API + '/games/%s/mail' % game['id']
    body = {'request_id': 'message-1', 'to_empire_id': second_state['empire_id'], 'message': 'Hello from the fleet'}
    assert admin.post(path, json=body).status_code == 404
    assert first.post(path, json={**body, 'to_empire_id': first_state['empire_id']}).status_code == 404
    result = first.post(path, json=body)
    assert result.status_code == 200, result.text
    assert first.post(path, json=body).json() == result.json()
    assert first.post(path, json={**body, 'message': 'Different'}).status_code == 409
    incoming = second.get(path).json()
    assert sum('Hello from the fleet' in message['body'] for message in incoming) == 1


def test_demo_regiment_production_reserves_cancels_and_completes(server):
    from cosmica_server import galaxies

    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    system = next(item for item in galaxy.systems.values() if item.myEmpireID == '1')
    regiment = galaxy.regimentdata['1']
    galaxy.empires['1'].techTree[regiment.techReq].complete = 1
    galaxy.empires['1'].CR = 1000000
    system.AL = system.EC = system.IA = 100000
    system.availMIC = 1000
    system.usedMIC = 0
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    before = visitor.get(API + '/demo/map').json()
    body = {'request_id': 'regiment-order', 'system_id': system.id, 'operation': 'Add Regiment', 'value': '1-1'}
    preview = visitor.post(API + '/demo/production/preview', json=body)
    assert preview.status_code == 200, preview.text
    assert preview.json()['military_used'] == 100
    assert preview.json()['military_available'] == 1000
    assert visitor.get(API + '/demo/map').json() == before
    assert visitor.get(API + '/demo/production').json()['orders'] == []
    result = visitor.post(API + '/demo/production/orders', json=body)
    assert result.status_code == 200, result.text
    after = visitor.get(API + '/demo/map').json()
    before_system = next(row for row in before['systems'] if row['id'] == system.id)
    after_system = next(row for row in after['systems'] if row['id'] == system.id)
    assert before_system['resources']['alloy'] - after_system['resources']['alloy'] == preview.json()['alloy']
    assert len(result.json()['orders']) == 1
    assert visitor.post(API + '/demo/production/orders', json=body).json() == result.json()
    assert visitor.post(API + '/demo/production/orders', json={**body, 'value': '2-1'}).status_code == 409
    order_id = result.json()['orders'][0]['id']
    assert visitor.delete(API + '/demo/production/orders/' + order_id).status_code == 200
    assert next(row for row in visitor.get(API + '/demo/map').json()['systems'] if row['id'] == system.id)['resources'] == next(row for row in before['systems'] if row['id'] == system.id)['resources']
    assert visitor.post(API + '/demo/production/orders', json={**body, 'request_id': 'regiment-order-2'}).status_code == 200
    units_before = visitor.get(API + '/demo/units').json()
    assert visitor.post(API + '/demo/end-round').status_code == 200
    assert len(visitor.get(API + '/demo/units').json()) == len(units_before) + 1


def test_industry_removal_and_upgrade_are_atomic_and_resolve_next_turn(server):
    from cosmica_server import galaxies
    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    system = next(item for item in galaxy.systems.values() if item.myEmpireID == '1')
    original = system.myIndustry['1']
    system.myIndustry['1'] = original + 2
    system.citiesUsed += 2
    system.cities = max(system.cities, system.citiesUsed)
    galaxy.empires['1'].CR = 1000000
    system.AL = system.EC = system.IA = 100000
    galaxy.empires['1'].techTree[galaxy.industrydata['2'].techReq].complete = 0
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    path = API + '/demo/systems/%s/industry/1/change' % system.id
    before = visitor.get(API + '/demo/map').json()
    assert visitor.put(path, json={'amount': 1, 'target_id': '3'}).status_code == 400
    assert visitor.put(path, json={'amount': 1, 'target_id': '2'}).status_code == 400
    assert visitor.get(API + '/demo/map').json() == before
    assert visitor.put(path, json={'amount': 10000, 'target_id': None}).status_code == 400
    queued = visitor.put(path, json={'amount': 1, 'target_id': None})
    assert queued.status_code == 200, queued.text
    row = next(item for item in queued.json()['systems'] if item['id'] == system.id)
    assert row['industry']['1'] == original + 2
    assert row['resources'] == next(item for item in before['systems'] if item['id'] == system.id)['resources']
    assert row['pending_industry_changes'] == [{'source_id': '1', 'target_id': None, 'amount': 1}]
    assert visitor.put(path, json={'amount': 0}).status_code == 200
    assert visitor.get(API + '/demo/map').json() == before
    galaxy = server.games._demo_galaxy()
    galaxy.empires['1'].techTree[galaxy.industrydata['2'].techReq].complete = 1
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    upgrade = visitor.put(path, json={'amount': 1, 'target_id': '2'})
    assert upgrade.status_code == 200, upgrade.text
    row = next(item for item in upgrade.json()['systems'] if item['id'] == system.id)
    assert row['industry']['1'] == original + 2
    assert row['pending_industry_changes'][0]['target_id'] == '2'
    result = visitor.post(API + '/demo/end-round')
    assert result.status_code == 200, result.text
    after = next(item for item in result.json()['systems'] if item['id'] == system.id)
    assert after['industry']['1'] == original + 1
    assert after['industry']['2'] == row['industry']['2'] + 1
    assert after['pending_industry_changes'] == []
    assert visitor.put(path, json={'amount': 1, 'target_id': None}).status_code == 200
    finished = visitor.post(API + '/demo/end-round')
    assert finished.status_code == 200, finished.text
    removed = next(item for item in finished.json()['systems'] if item['id'] == system.id)
    assert removed['industry']['1'] == original


def test_demo_ship_production_enforces_technology_and_completes(server):
    from cosmica_server import galaxies

    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    system = next(item for item in galaxy.systems.values() if item.myEmpireID == '1')
    empire = galaxy.empires['1']
    design = next(iter(empire.shipDesigns.values()))
    for tech in empire.techTree.values():
        tech.complete = 1
    empire.techTree[design.myShipHull.techReq].complete = 0
    empire.CR = 100000000
    system.AL = system.EC = system.IA = 10000000
    system.availSYC = 100000
    system.usedSYC = 0
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    body = {'request_id': 'ship-order', 'system_id': system.id, 'operation': 'Add Ship', 'value': '1-' + design.id}
    assert visitor.post(API + '/demo/production/orders', json=body).status_code == 400
    galaxy.empires['1'].techTree[design.myShipHull.techReq].complete = 1
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    result = visitor.post(API + '/demo/production/orders', json=body)
    assert result.status_code == 200, result.text
    before = visitor.get(API + '/demo/units').json()
    assert visitor.post(API + '/demo/end-round').status_code == 200
    assert len(visitor.get(API + '/demo/units').json()) == len(before) + 1


def test_demo_regiment_restoration_blocks_movement_until_cancelled(server):
    from cosmica_server import galaxies

    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    system = next(item for item in galaxy.systems.values() if item.myEmpireID == '1'
                  and any(galaxy.systems[id].myEmpireID == '1' for id in item.connectedSystems))
    target = next(id for id in system.connectedSystems if galaxy.systems[id].myEmpireID == '1')
    regiment = galaxy.setNewRegiment('1', system.id, '1')
    regiment.strength = 50
    regiment.restoreCost = [100, 10, 10, 10]
    galaxy.empires['1'].CR = 100000
    system.AL = system.EC = system.IA = 10000
    system.availMIC = 1000
    system.usedMIC = 0
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    before = visitor.get(API + '/demo/map').json()
    body = {'request_id': 'restore', 'system_id': system.id, 'operation': 'Restore Regiment', 'value': regiment.id}
    result = visitor.post(API + '/demo/production/orders', json=body)
    assert result.status_code == 200, result.text
    assert visitor.post(API + '/demo/production/orders', json={**body, 'request_id': 'duplicate'}).status_code == 409
    move = {'kind': 'regiment', 'unit_ids': [regiment.id], 'destination': target}
    assert visitor.put(API + '/demo/units/movement', json=move).status_code == 409
    assert visitor.delete(API + '/demo/production/orders/' + result.json()['orders'][0]['id']).status_code == 200
    assert next(row for row in visitor.get(API + '/demo/map').json()['systems'] if row['id'] == system.id)['resources'] == next(row for row in before['systems'] if row['id'] == system.id)['resources']
    assert visitor.put(API + '/demo/units/movement', json=move).status_code == 200


def test_demo_can_redirect_movement_atomically(server):
    from cosmica_server import galaxies
    visitor = server.browser()
    assert visitor.get(API + '/demo/units').status_code == 200
    galaxy = server.games._demo_galaxy()
    source = next(system for system in galaxy.systems.values() if system.myEmpireID == '1'
                  and sum(galaxy.systems[sid].myEmpireID == '1' for sid in system.connectedSystems) >= 2)
    destinations = [sid for sid in source.connectedSystems if galaxy.systems[sid].myEmpireID == '1'][:2]
    invalid = next(system.id for system in galaxy.systems.values()
                   if system.id != source.id and system.id not in source.connectedSystems)
    source.availWGC = source.usedWGC = 0
    regiment = galaxy.setNewRegiment('1', source.id, '2')
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    body = {'kind': 'regiment', 'unit_ids': [regiment.id], 'destination': destinations[0]}
    assert visitor.put(API + '/demo/units/movement', json=body).status_code == 200
    failed = visitor.put(API + '/demo/units/movement', json={**body, 'destination': invalid})
    assert failed.status_code == 400
    units = visitor.get(API + '/demo/units').json()
    assert next(unit for unit in units if unit['id'] == regiment.id and unit['kind'] == 'regiment')['to_system'] == destinations[0]
    assert visitor.put(API + '/demo/units/movement', json={**body, 'destination': destinations[1]}).status_code == 200
    units = visitor.get(API + '/demo/units').json()
    assert next(unit for unit in units if unit['id'] == regiment.id and unit['kind'] == 'regiment')['to_system'] == destinations[1]


def test_trade_editor_replaces_route_atomically(server):
    from cosmica_server import galaxies
    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    source = next(system for system in galaxy.systems.values() if system.myEmpireID == '1'
                  and sum(galaxy.systems[sid].myEmpireID == '1' for sid in system.connectedSystems) >= 2)
    destinations = [sid for sid in source.connectedSystems if galaxy.systems[sid].myEmpireID == '1'][:2]
    source.AL, source.EC, source.IA = 1000, 1000, 1000
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    body = {'from_system': source.id, 'to_system': destinations[0], 'kind': 'REG', 'one_time': True,
            'alloy': 10, 'energy_crystals': 20, 'intelligent_arrays': 0}
    created = visitor.put(API + '/demo/trade', json=body)
    assert created.status_code == 200, created.text
    old_id = f'{source.id}-{destinations[0]}-REG'
    assert visitor.put(API + '/demo/trade', json={**body, 'replace_id': 'missing'}).status_code == 404
    failed = visitor.put(API + '/demo/trade', json={**body, 'replace_id': old_id, 'to_system': destinations[1], 'alloy': 100000})
    assert failed.status_code == 400
    assert visitor.get(API + '/demo/map').json() == created.json()
    updated = visitor.put(API + '/demo/trade', json={**body, 'replace_id': old_id, 'to_system': destinations[1], 'alloy': 30})
    assert updated.status_code == 200, updated.text
    routes = {route['id']: route for route in updated.json()['trade_routes']}
    assert old_id not in routes
    assert routes[f'{source.id}-{destinations[1]}-REG']['alloy'] == 30
    assert routes[f'{source.id}-{destinations[1]}-REG']['energy_crystals'] == 20


def test_independent_one_time_trades_reserve_retry_cancel_and_deliver(server):
    from cosmica_server import galaxies

    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    source = next(system for system in galaxy.systems.values() if system.myEmpireID == '1'
                  and any(galaxy.systems[id].myEmpireID == '1' for id in system.connectedSystems))
    target = next(galaxy.systems[id] for id in source.connectedSystems if galaxy.systems[id].myEmpireID == '1')
    alternative = next(system for system in galaxy.systems.values() if system.myEmpireID == '1' and system.id not in (source.id, target.id))
    if alternative.id not in source.connectedSystems:
        source.connectedSystems.append(alternative.id)
    source.AL, source.EC, source.IA = 1000, 1000, 1000
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    base = {'from_system': source.id, 'to_system': target.id, 'kind': 'REG', 'one_time': True,
            'alloy': 0, 'energy_crystals': 100, 'intelligent_arrays': 0}
    first = {**base, 'request_id': 'a' * 32}
    second = {**base, 'energy_crystals': 0, 'intelligent_arrays': 50, 'request_id': 'b' * 32}
    recurring = {**base, 'one_time': False, 'alloy': 10, 'energy_crystals': 0}
    assert visitor.put(API + '/demo/trade', json=recurring).status_code == 200
    other_recurring = {**recurring, 'alloy': 20, 'request_id': 'd' * 32}
    recurring_result = visitor.put(API + '/demo/trade', json=other_recurring)
    assert recurring_result.status_code == 200, recurring_result.text
    assert visitor.put(API + '/demo/trade', json=other_recurring).json() == recurring_result.json()
    response = visitor.put(API + '/demo/trade', json=first)
    assert response.status_code == 200, response.text
    assert visitor.put(API + '/demo/trade', json=first).json() == response.json()
    response = visitor.put(API + '/demo/trade', json=second)
    assert response.status_code == 200, response.text
    state = response.json()
    routes = [route for route in state['trade_routes'] if route['from_system'] == source.id and route['to_system'] == target.id and route['one_time']]
    assert len(routes) == 2
    assert any(route['id'] == '%s-%s-REG' % (source.id, target.id) and not route['one_time'] for route in state['trade_routes'])
    assert len([route for route in state['trade_routes'] if route['from_system'] == source.id and route['to_system'] == target.id and not route['one_time']]) == 2
    assert len({route['id'] for route in routes}) == 2
    origin = next(row for row in state['systems'] if row['id'] == source.id)
    assert origin['resources']['alloy'] == 970
    assert origin['resources']['energy_crystals'] == 900
    assert origin['resources']['intelligent_arrays'] == 950
    array_id = next(route['id'] for route in routes if route['intelligent_arrays'] == 50)
    edited = visitor.put(API + '/demo/trade', json={**base, 'to_system': alternative.id, 'energy_crystals': 0, 'intelligent_arrays': 60, 'replace_id': array_id})
    assert edited.status_code == 200, edited.text
    state = edited.json()
    assert any(route['id'] == array_id and route['to_system'] == alternative.id and route['intelligent_arrays'] == 60 for route in state['trade_routes'])
    assert any(route['id'] != array_id and route['energy_crystals'] == 100 for route in state['trade_routes'])
    assert visitor.put(API + '/demo/trade', json=second).json() == state
    assert visitor.put(API + '/demo/trade', json={**first, 'energy_crystals': 101}).status_code == 409
    assert visitor.put(API + '/demo/trade', json={**second, 'request_id': 'c' * 32, 'intelligent_arrays': 2000}).status_code == 400
    assert visitor.get(API + '/demo/map').json() == state
    crystal_id = next(route['id'] for route in routes if route['energy_crystals'] == 100)
    cancelled = visitor.delete(API + '/demo/trade/' + crystal_id)
    assert cancelled.status_code == 200, cancelled.text
    origin = next(row for row in cancelled.json()['systems'] if row['id'] == source.id)
    assert origin['resources']['energy_crystals'] == 1000
    assert origin['resources']['intelligent_arrays'] == 940
    assert visitor.put(API + '/demo/trade', json=first).json() == cancelled.json()
    galaxy = server.games._demo_galaxy()
    expected_ia = galaxy.systems[alternative.id].IA + 60
    assert 'error' not in galaxy.processTradeRoutes().lower()
    assert galaxy.systems[alternative.id].IA == expected_ia
    assert all(route.id != array_id for route in galaxy.tradeRoutes.values())


def test_removed_industry_cities_can_be_reserved_for_other_construction(server):
    from cosmica_server import galaxies
    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    system = next(item for item in galaxy.systems.values() if item.myEmpireID == '1')
    system.myIndustry['1'] += 2
    system.resetCitiesUsed()
    system.cities = system.citiesUsed
    galaxy.empires['1'].techTree[galaxy.industrydata['23'].techReq].complete = 1
    galaxy.empires['1'].CR = 1000000
    system.AL = system.EC = system.IA = 100000
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    removal = API + '/demo/systems/%s/industry/1/change' % system.id
    construction = API + '/demo/systems/%s/industry/23' % system.id
    removed = visitor.put(removal, json={'amount': 2, 'target_id': None})
    assert removed.status_code == 200, removed.text
    row = next(item for item in removed.json()['systems'] if item['id'] == system.id)
    assert row['industry_cities_used'] == system.cities - 2
    # An order saved by an older server did not release its cities yet.
    legacy = server.games._demo_galaxy()
    old_order = next(order for order in legacy.empires['1'].industryOrders.values() if hasattr(order, 'web_industry_change'))
    old_order.web_industry_change['cities_delta'] = 0
    legacy.systems[system.id].citiesUsed += 2
    galaxies.save_galaxy(legacy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    legacy_row = next(item for item in visitor.get(API + '/demo/map').json()['systems'] if item['id'] == system.id)
    assert legacy_row['industry_cities_used'] == system.cities - 2
    built = visitor.put(construction, json={'amount': 1})
    assert built.status_code == 200, built.text
    assert visitor.put(removal, json={'amount': 0}).status_code == 400
    assert visitor.get(API + '/demo/map').json() == built.json()
    assert visitor.put(construction, json={'amount': 0}).status_code == 200
    assert visitor.put(removal, json={'amount': 0}).status_code == 200
    assert visitor.put(removal, json={'amount': 2, 'target_id': None}).status_code == 200
    assert visitor.put(construction, json={'amount': 1}).status_code == 200
    result = visitor.post(API + '/demo/end-round')
    assert result.status_code == 200, result.text
    row = next(item for item in result.json()['systems'] if item['id'] == system.id)
    assert row['industry']['1'] == system.myIndustry['1'] - 2
    assert row['industry']['23'] == system.myIndustry['23'] + 1
    assert row['industry_cities_used'] <= row['cities']
