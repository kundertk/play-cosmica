"""A bounded, reproducible AI campaign against generated neutral defenses."""
import random
from pathlib import Path

import pytest

from test_ai_campaign import play_campaign


@pytest.fixture(scope='module')
def solo_campaign(game_cwd, tmp_path_factory):
    from anw.admin import generate
    from anw.func import globals as game_globals
    from anw.war.shipbattle import ShipBattle

    root = Path(__file__).resolve().parents[1]
    data = tmp_path_factory.mktemp('solo-map')
    for source in (root / 'Data').iterdir():
        (data / source.name).symlink_to(source)
    (data / 'solo-campaign.map').write_text("""
numEmpires = 2
speedstart = 0
genSystemsLegend = {'H': ('1', 50), 'h': ('1', 20), 'n': ('0', 5)}
genSystemsData = ['Hhhnnnn']
""")
    (game_cwd / 'Database' / 'SOLO_AI').mkdir(exist_ok=True)
    previous_random = random.getstate()
    previous_empires = generate.randomEmpires.copy()
    previous_globals = [value.copy() for value in game_globals.empires]
    try:
        with pytest.MonkeyPatch.context() as patch:
            patch.setattr(game_globals, 'battleEngineCommand', ['node', str(root / 'engine-cli/dist/cli.bundle.mjs')])
            patch.setattr(game_globals, 'battleRulesDir', str(tmp_path_factory.mktemp('solo-rules')))
            patch.setattr(ShipBattle, 'setSeed', lambda battle: setattr(battle, 'seed', random.random()))
            random.seed(2718)
            generator = generate.GenerateGalaxy()
            generator.genGalaxy(str(data) + '/', 'solo-campaign.map', ['singleplayer'], doAI=0, galaxyName='SOLO_AI')
            galaxy = generator.getGalaxy()
            galaxy.empires['1'].setAIinControl()
            neutral_systems = {system.id for system in galaxy.systems.values() if system.myEmpireID == '0'}
            neutral_defenders = {system_id: sum(ship.empireID == '0' and ship.toSystem == system_id
                                               for ship in galaxy.ships.values())
                                 for system_id in neutral_systems}
            connections = {system.id: set(system.connectedSystems) for system in galaxy.systems.values()}
            history, messages, results = play_campaign(galaxy, '1', rounds=60, seed=2718)
            return neutral_systems, neutral_defenders, history, messages, results, connections
    finally:
        random.setstate(previous_random)
        generate.randomEmpires.clear()
        generate.randomEmpires.update(previous_empires)
        for key, value in enumerate(previous_globals):
            game_globals.empires[key].clear()
            game_globals.empires[key].update(value)


def test_solo_campaign_has_defended_neutral_planets(solo_campaign):
    systems, defenders, history, messages, results, connections = solo_campaign
    assert len(systems) == 4
    assert len(history[0].systems) == 3
    border = [(owned, neighbor) for owned in history[0].systems
              for neighbor in connections[owned] if neighbor in systems]
    assert len(border) == 1
    choke = border[0][1]
    assert len(connections[choke]) == 2
    assert set(defenders.values()) == {3}
    assert len(history) == 61
    assert any(item.ships >= 4 for item in history)
    assert any(item.moving_ships for item in history)
    assert any(item.moving_regiments for item in history)
    errors = [line for line in results if ' error' in line.lower()]
    errors += [line for line in messages if 'error' in line.lower()]
    assert not errors, errors


def test_solo_ai_conquers_every_planet(solo_campaign):
    systems, _, history, messages, _, _ = solo_campaign
    assert systems <= history[-1].systems, (
        f'AI did not conquer every planet within 60 rounds. Final state: {history[-1]}; '
        f'Ownership: {[sorted(item.systems) for item in history]}; '
        f'AI errors: {[line for line in messages if "error" in line.lower()]}'
    )
