from server_helpers import API, PASSWORD


def test_demo_designer_enforces_technology_and_saves_design(server):
    from cosmica_server import galaxies

    visitor = server.browser()
    response = visitor.get(API + '/demo/designer')
    assert response.status_code == 200, response.text
    data = response.json()
    assert any(not item['researched'] for item in data['catalog']['components'])
    galaxy = server.games._demo_galaxy()
    empire = galaxy.empires['1']
    for tech in empire.techTree.values():
        tech.complete = 1
    empire.designsLeft = 10
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    designs = visitor.get(API + '/demo/designer').json()['designs']
    original = next(design for design in designs if design['kind'] == 'ship' and design['ok'])
    spec = {key: original[key] for key in ('kind', 'name', 'hull', 'quads')}
    spec['name'] = 'Test copy'
    copied = visitor.post(API + '/demo/designer/designs', json=spec)
    assert copied.status_code == 200, copied.text
    new_id = copied.json()
    assert any(design['id'] == new_id for design in visitor.get(API + '/demo/designer').json()['designs'])
    spec['name'] = 'Edited copy'
    updated = visitor.put(API + '/demo/designer/designs/' + new_id, json=spec)
    assert updated.status_code == 200, updated.text
    assert any(design['id'] == new_id and design['name'] == 'Edited copy' for design in visitor.get(API + '/demo/designer').json()['designs'])
    galaxy = server.games._demo_galaxy()
    system = next(system for system in galaxy.systems.values() if system.myEmpireID == '1')
    galaxy.empires['1'].CR = 100000000
    system.AL = system.EC = system.IA = 100000000
    system.availSYC = 100000000
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    order = visitor.post(API + '/demo/production/orders', json={'request_id': 'build-edited-design', 'system_id': system.id, 'operation': 'Add Ship', 'value': '1-' + new_id.split(':')[1]})
    assert order.status_code == 200, order.text
    assert visitor.put(API + '/demo/designer/designs/' + new_id, json=spec).status_code == 409
    locked = galaxy.shiphulldata[spec['hull']].techReq
    galaxy = server.games._demo_galaxy()
    galaxy.empires['1'].techTree[locked].complete = 0
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    assert visitor.post(API + '/demo/designer/check', json=spec).json()['ok'] is False
    assert visitor.post(API + '/demo/designer/designs', json=spec).status_code == 400


def test_live_designer_requires_membership(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    other = server.create_game(admin, name='Other')
    outsider = server.browser()
    outsider.post(API + '/auth/register', json={'email': 'other@example.com', 'nickname': 'Other', 'password': PASSWORD, 'code': other['code']})
    server.start(admin, game['id'])
    path = API + '/games/' + game['id'] + '/designer'
    assert outsider.get(path).status_code == 404
    result = player.get(path)
    assert result.status_code == 200, result.text


def test_library_import_requires_research_and_appears_in_shipyard(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    galaxy = server.games._galaxies[game['id']]
    empire = galaxy.empires['1']
    for tech in empire.techTree.values():
        tech.complete = 1
    empire.designsLeft = 10
    stock = next(d for d in player.get(API + '/designs').json() if d['id'] == 'stock:SCT')
    path = API + '/games/' + game['id']
    # A locked hull cannot be imported even by a direct API call.
    empire.techTree[galaxy.shiphulldata[stock['hull']].techReq].complete = 0
    before = len(empire.shipDesigns)
    assert player.post(path + '/designer/import/stock:SCT').status_code == 400
    assert len(server.games._galaxies[game['id']].empires['1'].shipDesigns) == before
    empire.techTree[galaxy.shiphulldata[stock['hull']].techReq].complete = 1
    result = player.post(path + '/designer/import/stock:SCT')
    assert result.status_code == 200, result.text
    ref = result.json()
    assert any(d['id'] == ref and d['name'] == stock['name'] for d in player.get(path + '/designer').json()['designs'])
    assert any(d['id'] == ref.split(':')[1] and d['name'] == stock['name'] for d in player.get(path + '/production').json()['ship_designs'])
    library = player.get(API + '/designs').json()
    carrier = next(d for d in library if d['kind'] == 'ship' and any(
        w.get('drone') for q in d['quads'].values() for w in q['weapons']))
    result = player.post(path + '/designer/import/' + carrier['id'])
    assert result.status_code == 200, result.text
    designs = player.get(path + '/designer').json()['designs']
    imported = next(d for d in designs if d['id'] == result.json())
    drone_refs = {w['drone'] for q in imported['quads'].values() for w in q['weapons'] if w.get('drone')}
    assert drone_refs and drone_refs <= {d['id'] for d in designs if d['kind'] == 'drone'}


def test_building_a_library_ship_is_atomic_and_reuses_the_design(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    galaxy = server.games._galaxies[game['id']]
    empire = galaxy.empires['1']
    for tech in empire.techTree.values():
        tech.complete = 1
    empire.designsLeft = 3
    empire.CR = 100000000
    system = next(s for s in galaxy.systems.values() if s.myEmpireID == '1')
    system.AL = system.EC = system.IA = 100000000
    system.availSYC = 1000000
    path = API + '/games/' + game['id'] + '/production'
    production = player.get(path).json()
    regiment = next(row for row in production['regiments'] if row['id'] == '1')
    assert regiment['power'] == galaxy.regimentdata['1'].power
    assert regiment['cost']['cr'] == galaxy.regimentdata['1'].costCR
    body = {'request_id': 'library-order', 'system_id': system.id, 'operation': 'Add Ship', 'value': '1-library:stock:SCT'}
    design_count = len(empire.shipDesigns)
    empire.CR = 0
    rejected = player.post(path + '/orders', json={**body, 'request_id': 'unaffordable'})
    assert rejected.status_code == 400
    assert len(server.games._galaxies[game['id']].empires['1'].shipDesigns) == design_count
    assert server.games._galaxies[game['id']].empires['1'].designsLeft == 3
    empire.CR = 100000000
    before = (len(empire.shipDesigns), empire.designsLeft, empire.CR)
    preview = player.post(path + '/preview', json=body)
    assert preview.status_code == 200, preview.text
    assert (len(empire.shipDesigns), empire.designsLeft, empire.CR) == before
    result = player.post(path + '/orders', json=body)
    assert result.status_code == 200, result.text
    saved = server.games._galaxies[game['id']].empires['1']
    assert len(saved.shipDesigns) == before[0] + 1 and saved.designsLeft == before[1] - 1
    assert len(result.json()['orders']) == 1
    order = result.json()['orders'][0]
    assert order['cost_paid']['cr'] == preview.json()['credits']
    assert order['shipyard_capacity_used'] == preview.json()['shipyard_used']
    assert player.post(path + '/orders', json=body).status_code == 200
    assert len(server.games._galaxies[game['id']].empires['1'].industryOrders) == 1
    server.games._galaxies[game['id']].empires['1'].designsLeft = 0
    second = player.post(path + '/orders', json={**body, 'request_id': 'another-order'})
    assert second.status_code == 200, second.text
    assert server.games._galaxies[game['id']].empires['1'].designsLeft == 0


def test_library_preview_rejects_unresearched_technology_without_changes(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    galaxy = server.games._galaxies[game['id']]
    empire = galaxy.empires['1']
    design = next(d for d in player.get(API + '/designs').json() if d['id'] == 'stock:SCT')
    empire.techTree[galaxy.shiphulldata[design['hull']].techReq].complete = 0
    system = next(s for s in galaxy.systems.values() if s.myEmpireID == '1')
    before = (len(empire.shipDesigns), empire.designsLeft)
    body = {'request_id': 'blocked', 'system_id': system.id, 'operation': 'Add Ship', 'value': '1-library:stock:SCT'}
    assert player.post(API + '/games/' + game['id'] + '/production/preview', json=body).status_code == 400
    assert (len(empire.shipDesigns), empire.designsLeft) == before


def test_carrier_library_preview_requires_slots_for_drone_dependencies(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    server.start(admin, game['id'])
    galaxy = server.games._galaxies[game['id']]
    empire = galaxy.empires['1']
    for tech in empire.techTree.values():
        tech.complete = 1
    empire.designsLeft = 1
    empire.CR = 100000000
    system = next(s for s in galaxy.systems.values() if s.myEmpireID == '1')
    system.AL = system.EC = system.IA = 100000000
    system.availSYC = 1000000
    carrier = next(d for d in player.get(API + '/designs').json() if d['kind'] == 'ship' and any(
        w.get('drone') for q in d['quads'].values() for w in q['weapons']))
    path = API + '/games/' + game['id'] + '/production'
    body = {'request_id': 'carrier-order', 'system_id': system.id, 'operation': 'Add Ship', 'value': '1-library:' + carrier['id']}
    before = (len(empire.shipDesigns), len(empire.droneDesigns), empire.designsLeft, empire.CR)
    assert player.post(path + '/preview', json=body).status_code == 400
    assert (len(empire.shipDesigns), len(empire.droneDesigns), empire.designsLeft, empire.CR) == before
    empire.designsLeft = 10
    preview = player.post(path + '/preview', json=body)
    assert preview.status_code == 200, preview.text
    assert (len(empire.shipDesigns), len(empire.droneDesigns), empire.designsLeft, empire.CR) == (*before[:2], 10, before[3])
    queued = player.post(path + '/orders', json=body)
    assert queued.status_code == 200, queued.text
    saved = server.games._galaxies[game['id']].empires['1']
    assert len(saved.shipDesigns) == before[0] + 1
    assert len(saved.droneDesigns) > before[1]
    assert saved.designsLeft == 10 - (len(saved.shipDesigns) - before[0]) - (len(saved.droneDesigns) - before[1])
    assert before[3] - saved.CR == preview.json()['credits']


def test_player_library_design_with_hyphenated_id_is_usable_only_by_owner(server):
    admin = server.admin()
    game = server.create_game(admin)
    player = server.player(game['code'], 1)
    other = server.player(game['code'], 2)
    server.start(admin, game['id'])
    galaxy = server.games._galaxies[game['id']]
    empire = galaxy.empires['1']
    for tech in empire.techTree.values():
        tech.complete = 1
    empire.designsLeft = 5
    empire.CR = 100000000
    system = next(s for s in galaxy.systems.values() if s.myEmpireID == '1')
    system.AL = system.EC = system.IA = 100000000
    system.availSYC = 1000000
    own = player.post(API + '/designs/stock:SCT/duplicate').json()
    other_design = other.post(API + '/designs/stock:SCT/duplicate').json()
    assert '-' in own['id']
    path = API + '/games/' + game['id'] + '/production'
    body = {'request_id': 'own-preview', 'system_id': system.id, 'operation': 'Add Ship', 'value': '1-library:' + own['id']}
    preview = player.post(path + '/preview', json=body)
    assert preview.status_code == 200, preview.text
    blocked = player.post(path + '/orders', json={**body, 'request_id': 'not-mine', 'value': '1-library:' + other_design['id']})
    assert blocked.status_code == 404
    assert not server.games._galaxies[game['id']].empires['1'].industryOrders


def test_demo_drone_design_is_saved_and_locked_technology_is_rejected(server):
    import json
    from cosmica_server import galaxies

    visitor = server.browser()
    visitor.get(API + '/demo/map')
    galaxy = server.games._demo_galaxy()
    empire = galaxy.empires['1']
    for tech in empire.techTree.values():
        tech.complete = 1
    empire.designsLeft = 10
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    stock = json.loads((server.games.game_data_dir / 'arena_designs.json').read_text())['designs']
    drone = next(design for design in stock if design['kind'] == 'drone')
    spec = {key: drone[key] for key in ('kind', 'name', 'hull', 'quads')}
    result = visitor.post(API + '/demo/designer/designs', json=spec)
    assert result.status_code == 200, result.text
    assert result.json().startswith('drone:')
    assert any(design['id'] == result.json() for design in visitor.get(API + '/demo/designer').json()['designs'])
    carrier = next((item for item in stock if item['kind'] == 'ship' and any(
        weapon.get('drone') == drone['id'] for quad in item['quads'].values() for weapon in quad['weapons'])), None)
    if carrier is not None:
        spec_ship = {key: carrier[key] for key in ('kind', 'name', 'hull', 'quads')}
        for quad in spec_ship['quads'].values():
            for weapon in quad['weapons']:
                if weapon.get('drone') == drone['id']:
                    weapon['drone'] = result.json()
        check = visitor.post(API + '/demo/designer/check', json=spec_ship)
        assert check.status_code == 200, check.text
        assert check.json()['ok'], check.text
        saved_ship = visitor.post(API + '/demo/designer/designs', json=spec_ship)
        assert saved_ship.status_code == 200, saved_ship.text
        assert visitor.put(API + '/demo/designer/designs/' + result.json(), json=spec).status_code == 409
    galaxy = server.games._demo_galaxy()
    galaxy.empires['1'].techTree[galaxy.dronehulldata[spec['hull']].techReq].complete = 0
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    assert visitor.post(API + '/demo/designer/designs', json=spec).status_code == 400


def test_design_lab_is_public_and_uses_design_validation(server):
    visitor = server.browser()
    response = visitor.get(API + '/demo/design-lab/catalog')
    assert response.status_code == 200, response.text
    catalog = response.json()
    assert all('tech_age' in item for item in catalog['ship_hulls'] + catalog['components'] + catalog['weapons'])
    check = visitor.post(API + '/demo/design-lab/check', json={'kind': 'ship', 'name': 'Empty', 'hull': catalog['ship_hulls'][0]['id'], 'quads': {}})
    assert check.status_code == 200
    assert not check.json()['ok']
