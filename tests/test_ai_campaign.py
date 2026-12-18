"""Multi-round characterization of a real AI empire in a generated galaxy.

These scenarios deliberately use normal turn resolution and do not give the AI
units, orders, resources or ownership. They describe the legacy rival until the
new rival is connected. Random state is isolated so failures can be reproduced.
"""
import random
from pathlib import Path
from dataclasses import dataclass

import pytest


@dataclass(frozen=True)
class RoundSnapshot:
    round: int
    systems: frozenset
    ships: int
    regiments: int
    completed_tech: int
    moving_ships: int
    moving_regiments: int


def snapshot(galaxy, empire_id):
    empire = galaxy.empires[empire_id]
    ships = [ship for ship in galaxy.ships.values() if ship.empireID == empire_id]
    regiments = [regiment for regiment in galaxy.regiments.values() if regiment.empireID == empire_id]
    return RoundSnapshot(
        round=galaxy.currentRound,
        systems=frozenset(system.id for system in galaxy.systems.values() if system.myEmpireID == empire_id),
        ships=len(ships),
        regiments=len(regiments),
        completed_tech=sum(bool(tech.complete) for tech in empire.techTree.values()),
        moving_ships=sum(ship.fromSystem != ship.toSystem for ship in ships),
        moving_regiments=sum(regiment.fromSystem != regiment.toSystem for regiment in regiments),
    )


def play_campaign(galaxy, empire_id, rounds, seed):
    """Return round-by-round history while seeding the legacy turn RNG."""
    random_state = random.getstate()
    messages = []
    rival = galaxy.empires[empire_id].myAIPlayer
    original_log = rival.setLog
    original_print = galaxy.printResults
    round_results = []
    galaxy.printResults = lambda lines: round_results.extend(str(line) for line in lines)
    rival.setLog = messages.append
    history = [snapshot(galaxy, empire_id)]
    try:
        random.seed(seed)
        for _ in range(rounds):
            before = galaxy.currentRound
            result = galaxy.endRound(doAITurn=1)
            assert result == 1, f'Round {before} failed: {result}'
            assert galaxy.currentRound == before + 1
            history.append(snapshot(galaxy, empire_id))
    finally:
        rival.setLog = original_log
        galaxy.printResults = original_print
        random.setstate(random_state)
    return history, messages, round_results


@pytest.fixture(scope='module')
def campaign(_pickled_galaxy, game_cwd, tmp_path_factory):
    from anw.func import storedata
    galaxy = storedata.loadFromString(_pickled_galaxy)
    from anw.func import globals as game_globals
    assert galaxy.empires['2'].ai == 1
    (game_cwd / 'Database' / galaxy.name).mkdir(exist_ok=True)
    previous_command, previous_rules = game_globals.battleEngineCommand, game_globals.battleRulesDir
    root = Path(__file__).resolve().parents[1]
    game_globals.battleEngineCommand = ['node', str(root / 'engine-cli/dist/cli.bundle.mjs')]
    game_globals.battleRulesDir = str(tmp_path_factory.mktemp('ai-rules'))
    try:
        # Battle snapshots otherwise seed from system entropy, independently of the turn RNG.
        from anw.war.shipbattle import ShipBattle
        with pytest.MonkeyPatch.context() as patch:
            patch.setattr(ShipBattle, 'setSeed', lambda battle: setattr(battle, 'seed', random.random()))
            return play_campaign(galaxy, empire_id='2', rounds=25, seed=2718)
    finally:
        game_globals.battleEngineCommand, game_globals.battleRulesDir = previous_command, previous_rules


def test_ai_campaign_advances_rounds_with_valid_ownership(campaign):
    history, _, results = campaign
    assert len(history) == 26
    assert history[0].systems
    failures = [result for result in results if any(error in result for error in (
        'processShipBattles error', 'processGroundBattles error',
        'runShipBattle engine error', 'runShipBattle result error',
    ))]
    assert not failures, f'Round resolution reported failures: {failures}'


def test_ai_campaign_expands_into_a_new_system(campaign):
    history, messages, _ = campaign
    initial = history[0].systems
    captured = set().union(*(item.systems - initial for item in history[1:]))
    assert captured, f'No new system captured. History: {history}; AI errors: {[line for line in messages if "ERROR" in line]}'


def test_ai_researches_and_builds_a_fleet(campaign):
    history, messages, _ = campaign
    assert history[-1].completed_tech > history[0].completed_tech
    assert max(item.ships for item in history) > history[0].ships
    assert any(item.moving_ships for item in history)
    errors = [line for line in messages if 'ERROR with doMyTurn' in line or 'general error moving ships' in line]
    assert not errors, f'AI logged a turn failure: {errors}'


def test_ai_builds_an_invasion_force(campaign):
    history, _, _ = campaign
    assert max(item.regiments for item in history) > 0
    assert any(item.moving_regiments for item in history)


def test_ai_queues_and_pays_for_a_marine_installation(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    capital = galaxy.getMyCaptialSystem('2')
    for system in galaxy.systems.values():
        if system.myEmpireID == '2':
            for industry_id in system.myIndustry:
                if galaxy.industrydata[industry_id].abr[1:] == 'MI':
                    system.myIndustry[industry_id] = 0
    # Give this focused scenario sufficient room and resources to exercise the legal order path.
    capital.myIndustry = {industry_id: 0 for industry_id in capital.myIndustry}
    capital.resetCitiesUsed()
    capital.AL, capital.EC, capital.IA = 10000, 10000, 10000
    rival.myEmpire.CR = 100000
    before = (rival.myEmpire.CR, capital.AL, capital.EC, capital.IA)
    rival.ensureMarineInstallation()
    orders = [order for order in rival.myEmpire.industryOrders.values()
              if order.type == 'Add Industry' and order.system == capital.id and order.value == '1-34']
    assert len(orders) == 1
    assert capital.myIndustry['34'] == 0
    assert capital.citiesUsed == galaxy.industrydata['34'].cities
    assert (rival.myEmpire.CR, capital.AL, capital.EC, capital.IA) == tuple(value - cost for value, cost in zip(before, orders[0].reserved_cost))
    rival.ensureMarineInstallation()
    assert len([order for order in rival.myEmpire.industryOrders.values() if order.type == 'Add Industry' and order.value == '1-34']) == 1
    monkeypatch.setattr(galaxy, 'printResults', lambda lines: None)
    assert galaxy.endRound(doAITurn=0) == 1
    assert capital.myIndustry['34'] == 1


@pytest.mark.parametrize('risk_roll, expected_early_invasion', [(0.5, False), (0.05, True)])
def test_ai_usually_clears_orbit_before_sending_transports(galaxy, monkeypatch, risk_roll, expected_early_invasion):
    from anw.aw import ai
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.aggressiveness = 1.0
    target = next(system for system in galaxy.systems.values()
                  if system.myEmpireID == '0' and any(galaxy.systems[neighbor].myEmpireID == '2' for neighbor in system.connectedSystems))
    monkeypatch.setattr(rival, 'calcFleetStrength', lambda system, calcMyStrength=True: 100 if calcMyStrength else 10)
    monkeypatch.setattr(rival, 'calcMarineStrength', lambda system, calcMyStrength=True: 10 if calcMyStrength else 1)
    monkeypatch.setattr(ai.random, 'random', lambda: risk_roll)
    orders = []
    monkeypatch.setattr(rival, 'warpEverythingToSystem', lambda system, sendRegiments=True: orders.append((system.id, sendRegiments)))
    rival.invasionAnalysis(target)
    assert orders == [(target.id, expected_early_invasion)]


def test_ai_uses_radar_reports_instead_of_hidden_enemy_units(galaxy):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    target = galaxy.getMyCaptialSystem('1')
    ship = put_ships_in_system(galaxy, target, '1', [armed_designs(galaxy.empires['1'])[0].id])[0]
    target.intelReport['2'] = {'shipReport': {}, 'marineReport': {}, 'industryReport': {}, 'round': 0}
    assert rival.calcFleetStrength(target, False) == 0
    target.intelReport['2']['shipReport'] = {'0': f'1 - {ship.myShipHull.name}'}
    assert rival.calcFleetStrength(target, False) == ship.myShipHull.mass
    target.intelReport['2']['shipReport'] = {}
    assert rival.calcFleetStrength(target, False) == 0


def test_ai_cannot_see_enemy_movement_orders_at_its_own_system(galaxy):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    home = galaxy.getMyCaptialSystem('2')
    other = galaxy.getMyCaptialSystem('1')
    design = armed_designs(galaxy.empires['1'])[0].id
    initial = rival.calcFleetStrength(home, False)
    departing = put_ships_in_system(galaxy, home, '1', [design])[0]
    incoming = put_ships_in_system(galaxy, other, '1', [design])[0]
    departing.toSystem = other.id
    incoming.toSystem = home.id
    assert rival.calcFleetStrength(home, False) == initial + departing.myShipHull.mass


def test_ai_moves_troops_to_a_friendly_fleet(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    source, destination = next((system, galaxy.systems[neighbor])
                               for system in galaxy.systems.values() if system.myEmpireID == '2'
                               for neighbor in system.connectedSystems
                               if galaxy.systems[neighbor].myEmpireID == '2')
    put_ships_in_system(galaxy, destination, '2', [armed_designs(galaxy.empires['2'])[0].id])
    regiment = galaxy.setNewRegiment('2', source.id, '2')
    rival.moveRegimentsToFleet()
    assert regiment.fromSystem == source.id
    assert regiment.toSystem == destination.id


@pytest.fixture
def invasion_random():
    previous = random.getstate()
    random.seed(2718)
    yield
    random.setstate(previous)


def test_prepared_ai_invasion_captures_an_undefended_neutral_system(galaxy, game_cwd, tmp_path, monkeypatch, invasion_random):
    """With a prepared force, exercise the AI invasion decision and real round resolution."""
    from anw.func import globals as game_globals
    from battle_helpers import armed_designs, put_ships_in_system

    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.aggressiveness = 1.0
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    monkeypatch.setattr(galaxy, 'printResults', lambda lines: None)
    monkeypatch.setattr(game_globals, 'battleEngineCommand', ['node', str(Path(__file__).resolve().parents[1] / 'engine-cli/dist/cli.bundle.mjs')])
    monkeypatch.setattr(game_globals, 'battleRulesDir', str(tmp_path / 'rules'))
    (game_cwd / 'Database' / galaxy.name).mkdir(exist_ok=True)

    border = [(system, galaxy.systems[neighbor])
              for system in galaxy.systems.values() if system.myEmpireID == '2'
              for neighbor in system.connectedSystems
              if galaxy.systems[neighbor].myEmpireID == '0']
    assert border, 'Scenario needs an adjacent neutral system'
    source, target = border[0]
    # This is a controlled tactical scenario, not the unmodified campaign above.
    for ship in list(galaxy.ships.values()):
        if ship.toSystem == target.id and ship.empireID != '2':
            galaxy.removeShip(ship.id)
    for regiment in list(galaxy.regiments.values()):
        if regiment.toSystem == target.id and regiment.empireID != '2':
            galaxy.removeRegiment(regiment.id)
    for industry_id in target.myIndustry:
        if galaxy.industrydata[industry_id].abr[1:] == 'MF':
            target.myIndustry[industry_id] = 0
    ships = put_ships_in_system(galaxy, source, '2', [armed_designs(galaxy.empires['2'])[0].id])
    regiments = [galaxy.setNewRegiment('2', source.id, '2') for _ in range(3)]
    assert target.myEmpireID == '0'
    rival.invasionAnalysis(target)
    assert all(unit.toSystem == target.id for unit in ships)
    assert all(unit.toSystem == source.id for unit in regiments)
    assert galaxy.endRound(doAITurn=0) == 1
    assert target.myEmpireID == '0'
    rival.invasionAnalysis(target)
    assert all(unit.toSystem == target.id for unit in regiments)
    assert galaxy.endRound(doAITurn=0) == 1
    assert target.myEmpireID == '2', 'The invasion force did not capture the neutral system'
