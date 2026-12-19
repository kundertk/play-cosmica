import gzip
import json

from server_helpers import API


def test_demo_round_records_authorized_battle_and_reset_clears_history(server):
    from cosmica_server import galaxies
    from battle_helpers import armed_designs, put_ships_in_system

    visitor = server.browser()
    assert visitor.get(API + '/demo/map').status_code == 200
    galaxy = server.games._demo_galaxy()
    system = galaxy.getMyCaptialSystem('1')
    for empire in ('1', '2'):
        galaxy.empires[empire].diplomacy['2' if empire == '1' else '1'].diplomacyID = 1
        design = armed_designs(galaxy.empires[empire])[0].id
        put_ships_in_system(galaxy, system, empire, [design])
    galaxies.save_galaxy(galaxy, server.settings.data_dir / 'demo-galaxy' / 'galaxy.pickle')
    response = visitor.post(API + '/demo/end-round')
    assert response.status_code == 200, response.text
    battles = visitor.get(API + '/demo/battles')
    assert battles.status_code == 200, battles.text
    assert len(battles.json()) >= 1
    battle = battles.json()[0]
    base = API + '/demo/battles/' + battle['id']
    assert visitor.get(base).json() == battle
    recording = visitor.get(base + '/recording')
    assert recording.status_code == 200
    assert json.loads(gzip.decompress(recording.content))['battleId'] == battle['id']
    assert visitor.get(base + '/rules').json()['version'] == battle['rules_version']
    assert visitor.get(API + '/demo/battles/999999').status_code == 404
    assert visitor.post(API + '/demo/reset').status_code == 200
    assert visitor.get(API + '/demo/battles').json() == []
    assert visitor.get(base + '/recording').status_code == 404


def test_live_battle_history_survives_reload_and_requires_participation(server):
    from cosmica_server import galaxies
    from battle_helpers import armed_designs, put_ships_in_system

    admin = server.admin()
    game = server.create_game(admin)
    first = server.player(game['code'], 1)
    second = server.player(game['code'], 2)
    server.start(admin, game['id'])
    galaxy = server.games._galaxies[game['id']]
    system = galaxy.getMyCaptialSystem('1')
    for empire in ('1', '2'):
        galaxy.empires[empire].diplomacy['2' if empire == '1' else '1'].diplomacyID = 1
        put_ships_in_system(galaxy, system, empire, [armed_designs(galaxy.empires[empire])[0].id])
    galaxies.save_galaxy(galaxy, server.games._galaxy_path(game['id']))
    assert server.games.end_round(game['id'])
    base = API + '/games/' + game['id'] + '/battles'
    battles = first.get(base)
    assert battles.status_code == 200, battles.text
    battle = battles.json()[0]
    battle_url = base + '/' + battle['id']
    observer = API + '/admin/games/' + game['id'] + '/observer/empires/'
    assert admin.get(observer + '2/battles/' + battle['id']).status_code == 200
    assert admin.get(observer + '2/battles/' + battle['id'] + '/recording').status_code == 200
    assert first.get(observer + '2/battles/' + battle['id']).status_code == 403
    assert second.get(battle_url + '/recording').status_code == 200
    assert admin.get(battle_url + '/recording').status_code == 404
    assert server.games.end_round(game['id'])
    assert first.get(battle_url + '/recording').status_code == 200
    server.games._galaxies.clear()
    assert battle in first.get(base).json()
    assert first.get(battle_url + '/rules').status_code == 200
    metadata_path = server.games._game_dir(game['id']) / 'battles' / str(battle['round']) / battle['id'] / 'metadata.json'
    metadata = json.loads(metadata_path.read_text())
    metadata['participants'] = ['1']
    metadata_path.write_text(json.dumps(metadata))
    assert all(row['id'] != battle['id'] for row in second.get(base).json())
    assert second.get(battle_url + '/recording').status_code == 404
    assert admin.get(observer + '2/battles/' + battle['id'] + '/recording').status_code == 404
