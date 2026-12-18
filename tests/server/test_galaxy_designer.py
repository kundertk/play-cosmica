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
