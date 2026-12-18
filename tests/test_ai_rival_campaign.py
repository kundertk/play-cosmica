"""Seeded, full-round campaign between two AI empires on a small map."""
import random
from pathlib import Path

import pytest

from test_ai_campaign import snapshot


@pytest.fixture(scope='module')
def rival_campaign(game_cwd, tmp_path_factory):
    from anw.admin import generate
    from anw.func import globals as game_globals, storedata
    from anw.war.shipbattle import ShipBattle

    root = Path(__file__).resolve().parents[1]
    data = tmp_path_factory.mktemp('rival-map')
    for source in (root / 'Data').iterdir():
        (data / source.name).symlink_to(source)
    (data / 'rival-campaign.map').write_text("""
numEmpires = 3
speedstart = 0
genSystemsLegend = {'H': ('1', 50), 'h': ('1', 20), 'n': ('0', 5), 'j': ('2', 20), 'J': ('2', 50)}
genSystemsData = ['HhhnnjjJ']
""")
    database = game_cwd / 'Database' / 'RIVAL_AI'
    database.mkdir(exist_ok=True)
    previous_random = random.getstate()
    previous_empires = generate.randomEmpires.copy()
    previous_globals = [value.copy() for value in game_globals.empires]
    try:
        with pytest.MonkeyPatch.context() as patch:
            patch.setattr(game_globals, 'battleEngineCommand', ['node', str(root / 'engine-cli/dist/cli.bundle.mjs')])
            patch.setattr(game_globals, 'battleRulesDir', str(tmp_path_factory.mktemp('rival-rules')))
            patch.setattr(ShipBattle, 'setSeed', lambda battle: setattr(battle, 'seed', random.random()))
            random.seed(31415)
            generator = generate.GenerateGalaxy()
            generator.genGalaxy(str(data) + '/', 'rival-campaign.map', ['singleplayer', 'ai'], doAI=0, galaxyName='RIVAL_AI')
            galaxy = generator.getGalaxy()
            galaxy.empires['1'].setAIinControl()
            assert galaxy.empires['2'].ai == 1
            messages, results = [], []
            galaxy.printResults = lambda lines: results.extend(str(line) for line in lines)
            for empire_id in ('1', '2'):
                galaxy.empires[empire_id].myAIPlayer.setLog = lambda message, eid=empire_id: messages.append((eid, message))
            history = []
            random.seed(31415)
            for _ in range(120):
                history.append({empire_id: snapshot(galaxy, empire_id) for empire_id in ('1', '2')})
                if any(len(entry.systems) == len(galaxy.systems) for entry in history[-1].values()):
                    break
                before = galaxy.currentRound
                assert galaxy.endRound(doAITurn=1) == 1
                assert galaxy.currentRound == before + 1
            history.append({empire_id: snapshot(galaxy, empire_id) for empire_id in ('1', '2')})
            battles = []
            for battle_id in galaxy.shipBattles:
                battle = storedata.loadFromFile(str(database / (battle_id + '.ship')))
                if battle:
                    battles.append(set(battle.empiresDict))
            print('BATTLE_COUNTS', len(battles), sum({'1', '2'} <= participants for participants in battles), sum(participants == {'1', '2'} for participants in battles), flush=True)
            return history, messages, results, battles, len(galaxy.systems)
    finally:
        random.setstate(previous_random)
        generate.randomEmpires.clear()
        generate.randomEmpires.update(previous_empires)
        for key, value in enumerate(previous_globals):
            game_globals.empires[key].clear()
            game_globals.empires[key].update(value)


def test_rival_campaign_resolves_without_errors(rival_campaign):
    history, messages, results, battles, total = rival_campaign
    assert total == 8
    assert all(len(history[0][empire].systems) == 3 for empire in ('1', '2'))
    assert all(any(turn[empire].ships >= 4 for turn in history) for empire in ('1', '2'))
    errors = [line for line in results if ' error' in line.lower()]
    errors += [line for _, line in messages if 'error' in line.lower()]
    assert not errors, errors
    assert any({'1', '2'} <= participants for participants in battles), f'No AI versus AI battle: {battles}'


def test_one_ai_conquers_entire_galaxy(rival_campaign):
    history, messages, _, battles, total = rival_campaign
    assert any(len(entry.systems) == total for entry in history[-1].values()), (
        f'No winner within 120 rounds: {history[-1]}; battles: {battles}; '
        f'errors: {[line for _, line in messages if "error" in line.lower()]}'
    )
