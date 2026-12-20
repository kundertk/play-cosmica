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


@pytest.mark.parametrize('risk_roll', [0.5, 0.05])
def test_ai_clears_orbit_before_sending_transports(galaxy, monkeypatch, risk_roll):
    from anw.aw import ai
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.aggressiveness = 1.0
    target = next(system for system in galaxy.systems.values()
                  if system.myEmpireID == '0' and any(galaxy.systems[neighbor].myEmpireID == '2' for neighbor in system.connectedSystems))
    monkeypatch.setattr(rival, 'calcFleetStrength', lambda system, calcMyStrength=True: 100 if calcMyStrength else 10)
    monkeypatch.setattr(rival, 'knownIntel', lambda system, field: {'round': 1, 'source': 'radar', 'data': {'0': 'known'}})
    monkeypatch.setattr(rival, 'calcMarineStrength', lambda system, calcMyStrength=True: 10 if calcMyStrength else 1)
    monkeypatch.setattr(ai.random, 'random', lambda: risk_roll)
    orders = []
    monkeypatch.setattr(rival, 'warpEverythingToSystem', lambda system, sendRegiments=True: orders.append((system.id, sendRegiments)))
    rival.invasionAnalysis(target)
    assert orders == [(target.id, False)]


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


def test_ai_stages_troops_at_front_through_gate_with_limited_capacity(galaxy, monkeypatch):
    from anw.func import globals
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    home, front = [system for system in galaxy.systems.values() if system.myEmpireID == '2'][:2]
    target = next(system for system in galaxy.systems.values() if system.myEmpireID == '0')
    for system in galaxy.systems.values():
        system.connectedSystems = []
        system.availWGC = system.usedWGC = 0
    home.availWGC = front.availWGC = 1
    front.connectedSystems = [target.id]
    target.connectedSystems = [front.id]
    design = armed_designs(rival.myEmpire)[0].id
    put_ships_in_system(galaxy, home, '2', [design])
    put_ships_in_system(galaxy, front, '2', [design])
    troops = [galaxy.setNewRegiment('2', home.id, '2') for _ in range(globals.marinesPerTransport + 3)]
    rival.moveRegimentsToFleet()
    assert sum(reg.toSystem == front.id for reg in troops) == globals.marinesPerTransport
    assert sum(reg.toSystem == home.id for reg in troops) == 3
    assert home.usedWGC == front.usedWGC == 1
    rival.moveRegimentsToFleet()
    assert sum(reg.toSystem == home.id for reg in troops) == 3
    for regiment in troops:
        if regiment.toSystem == front.id:
            regiment.fromSystem = front.id
    home.usedWGC = front.usedWGC = 0
    rival.moveRegimentsToFleet()
    assert all(reg.toSystem == front.id for reg in troops)


def test_ai_keeps_fleet_target_when_equally_close_targets_remain(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    home = galaxy.getMyCaptialSystem('2')
    targets = [system for system in galaxy.systems.values() if system.myEmpireID == '0'][:2]
    home.connectedSystems = [target.id for target in targets]
    ships = put_ships_in_system(galaxy, home, '2', [armed_designs(rival.myEmpire)[0].id] * 4)
    choices, attacks = [], []
    monkeypatch.setattr(rival, 'findTargetSystems', lambda system: targets)
    monkeypatch.setattr(rival, 'knownIntel', lambda *args: {'data': {}})
    monkeypatch.setattr(rival, 'invasionAnalysis', lambda system: attacks.append(system.id))
    monkeypatch.setattr(rival, 'moveRegimentsToFleet', lambda: None)
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    monkeypatch.setattr('anw.aw.ai.random.choice', lambda values: choices.append(1) or values[0 if len(choices) == 1 else 1])
    rival.moveFleets()
    rival.moveFleets()
    assert attacks == [targets[0].id, targets[0].id]
    assert len(choices) == 1
    assert all(rival.fleetTargets[ship.id] == targets[0].id for ship in ships)


def test_ai_keeps_troop_assignment_when_another_front_is_closer(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    owned = [system for system in galaxy.systems.values() if system.myEmpireID == '2'][:3]
    source, nearer, assigned = owned
    targets = [system for system in galaxy.systems.values() if system.myEmpireID == '0'][:2]
    for system in galaxy.systems.values():
        system.connectedSystems = []
        system.availWGC = system.usedWGC = 0
    source.connectedSystems = [nearer.id, assigned.id]
    nearer.connectedSystems = [source.id, targets[0].id]
    assigned.connectedSystems = [source.id, targets[1].id]
    targets[0].connectedSystems = [nearer.id]
    targets[1].connectedSystems = [assigned.id]
    design = armed_designs(rival.myEmpire)[0].id
    put_ships_in_system(galaxy, nearer, '2', [design])
    put_ships_in_system(galaxy, assigned, '2', [design])
    regiment = galaxy.setNewRegiment('2', source.id, '2')
    rival.troopStaging = {regiment.id: assigned.id}
    rival.moveRegimentsToFleet()
    assert regiment.toSystem == assigned.id
    assert rival.troopStaging[regiment.id] == assigned.id


def test_ai_allocates_troops_by_ground_defense_and_counts_reinforcements_in_transit(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    source, strong_front, other_front = [system for system in galaxy.systems.values() if system.myEmpireID == '2'][:3]
    strong_target, other_target = [system for system in galaxy.systems.values() if system.myEmpireID == '0'][:2]
    for system in galaxy.systems.values():
        system.connectedSystems = []
        system.availWGC = system.usedWGC = 0
    source.connectedSystems = [strong_front.id, other_front.id]
    strong_front.connectedSystems = [source.id, strong_target.id]
    other_front.connectedSystems = [source.id, other_target.id]
    strong_target.connectedSystems = [strong_front.id]
    other_target.connectedSystems = [other_front.id]
    design = armed_designs(rival.myEmpire)[0].id
    put_ships_in_system(galaxy, strong_front, '2', [design])
    put_ships_in_system(galaxy, other_front, '2', [design])
    rival.lastKnownIntel[strong_target.id] = {'groundBattleReport': {'round': galaxy.currentRound, 'estimated_defenders': 10}}
    incoming = [galaxy.setNewRegiment('2', source.id, '2') for _ in range(3)]
    rival.troopStaging = {reg.id: strong_front.id for reg in incoming}
    for reg in incoming:
        reg.toSystem = strong_front.id
    troops = [galaxy.setNewRegiment('2', source.id, '2') for _ in range(20)]
    rival.moveRegimentsToFleet()
    # 10 defenders require 15 troops; three already en route leave a shortfall of 12.
    assert sum(reg.toSystem == strong_front.id for reg in troops) == 12
    assert sum(reg.toSystem == other_front.id for reg in troops) == 8
    assert all(rival.troopStaging[reg.id] == strong_front.id for reg in incoming)


def test_ai_reassigns_only_surplus_troops_to_a_short_front(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    first, second = [system for system in galaxy.systems.values() if system.myEmpireID == '2'][:2]
    target1, target2 = [system for system in galaxy.systems.values() if system.myEmpireID == '0'][:2]
    for system in galaxy.systems.values():
        system.connectedSystems = []
        system.availWGC = system.usedWGC = 0
    first.connectedSystems = [second.id, target1.id]
    second.connectedSystems = [first.id, target2.id]
    target1.connectedSystems = [first.id]
    target2.connectedSystems = [second.id]
    design = armed_designs(rival.myEmpire)[0].id
    put_ships_in_system(galaxy, first, '2', [design])
    put_ships_in_system(galaxy, second, '2', [design])
    for reg in list(galaxy.regiments.values()):
        if reg.empireID == '2':
            galaxy.removeRegiment(reg.id)
    troops = [galaxy.setNewRegiment('2', first.id, '2') for _ in range(10)]
    rival.moveRegimentsToFleet()
    assert sum(reg.toSystem == first.id for reg in troops) == 8
    assert sum(reg.toSystem == second.id for reg in troops) == 2
    rival.moveRegimentsToFleet()
    assert sum(reg.toSystem == first.id for reg in troops) == 8


@pytest.mark.parametrize('temporary_gate_block', [False, True])
def test_ai_distinguishes_lost_route_from_full_gate(galaxy, monkeypatch, temporary_gate_block):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    source, blocked_front, reachable_front = [system for system in galaxy.systems.values() if system.myEmpireID == '2'][:3]
    target1, target2 = [system for system in galaxy.systems.values() if system.myEmpireID == '0'][:2]
    for system in galaxy.systems.values():
        system.connectedSystems = []
        system.availWGC = system.usedWGC = 0
    source.connectedSystems = [reachable_front.id]
    reachable_front.connectedSystems = [source.id, target2.id]
    blocked_front.connectedSystems = [target1.id]
    target1.connectedSystems = [blocked_front.id]
    target2.connectedSystems = [reachable_front.id]
    if temporary_gate_block:
        source.availWGC = blocked_front.availWGC = 1
        source.usedWGC = blocked_front.usedWGC = 1
    design = armed_designs(rival.myEmpire)[0].id
    put_ships_in_system(galaxy, blocked_front, '2', [design])
    put_ships_in_system(galaxy, reachable_front, '2', [design])
    regiment = galaxy.setNewRegiment('2', source.id, '2')
    rival.troopStaging = {regiment.id: blocked_front.id}
    rival.round = 10
    rival.moveRegimentsToFleet()
    if temporary_gate_block:
        assert regiment.toSystem == source.id
        assert rival.troopStaging[regiment.id] == blocked_front.id
        rival.round = 20
        rival.moveRegimentsToFleet()
        assert rival.troopStaging[regiment.id] == blocked_front.id
    else:
        assert regiment.toSystem == reachable_front.id
        assert rival.troopStaging[regiment.id] == reachable_front.id


@pytest.mark.parametrize('defend_locally', [True, False])
def test_ai_prioritizes_known_threat_over_a_congested_gate(galaxy, monkeypatch, defend_locally):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    source, attack_front, remote_defense = [system for system in galaxy.systems.values() if system.myEmpireID == '2'][:3]
    defended = source if defend_locally else remote_defense
    enemy = galaxy.getMyCaptialSystem('1')
    neutral = next(system for system in galaxy.systems.values() if system.myEmpireID == '0')
    for system in galaxy.systems.values():
        system.connectedSystems = []
        system.availWGC = system.usedWGC = 0
    source.connectedSystems = [] if defend_locally else [remote_defense.id]
    remote_defense.connectedSystems = [] if defend_locally else [source.id]
    defended.connectedSystems.append(enemy.id)
    enemy.connectedSystems = [defended.id]
    attack_front.connectedSystems = [neutral.id]
    neutral.connectedSystems = [attack_front.id]
    source.availWGC = attack_front.availWGC = 1
    source.usedWGC = attack_front.usedWGC = 1
    design = armed_designs(rival.myEmpire)[0].id
    put_ships_in_system(galaxy, attack_front, '2', [design])
    for reg in list(galaxy.regiments.values()):
        if reg.empireID == '2':
            galaxy.removeRegiment(reg.id)
    for ship in list(galaxy.ships.values()):
        if ship.empireID == '2' and ship.fromSystem == defended.id:
            galaxy.removeShip(ship.id)
    hull = next(iter(galaxy.shiphulldata.values()))
    regiment = galaxy.setNewRegiment('2', source.id, '2')
    rival.troopStaging = {regiment.id: attack_front.id}
    enemy.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    rival.lastKnownIntel.pop(enemy.id, None)
    rival.moveRegimentsToFleet()
    assert regiment.toSystem == source.id
    assert rival.troopStaging[regiment.id] == attack_front.id
    enemy.intelReport['2'] = {'round': max(1, galaxy.currentRound), 'shipReport': {'0': '100 - ' + hull.name},
                              'marineReport': {'0': '6 - Infantry'}, 'industryReport': {}}
    rival.moveRegimentsToFleet()
    assert regiment.toSystem == defended.id
    assert rival.troopStaging[regiment.id] == defended.id


def test_ai_invasion_does_not_divert_troops_assigned_to_another_front(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    staging, passing_through, other_front = [system for system in galaxy.systems.values() if system.myEmpireID == '2'][:3]
    target = next(system for system in galaxy.systems.values() if system.myEmpireID == '0')
    target.connectedSystems = [staging.id, passing_through.id]
    staging.connectedSystems = [target.id]
    passing_through.connectedSystems = [target.id, other_front.id]
    for reg in list(galaxy.regiments.values()):
        if reg.empireID == '2':
            galaxy.removeRegiment(reg.id)
    invader = galaxy.setNewRegiment('2', staging.id, '2')
    reinforcement = galaxy.setNewRegiment('2', passing_through.id, '2')
    rival.troopStaging = {invader.id: staging.id, reinforcement.id: other_front.id}
    rival.warpEverythingToSystem(target)
    assert invader.toSystem == target.id
    assert reinforcement.toSystem == passing_through.id


def test_ai_builds_for_multiple_fronts_without_known_defenders(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.round = galaxy.currentRound = 7
    home = galaxy.getMyCaptialSystem('2')
    targets = [system for system in galaxy.systems.values() if system.myEmpireID == '0'][:3]
    assert len(targets) == 3
    for system in galaxy.systems.values():
        system.connectedSystems = []
    home.connectedSystems = [system.id for system in targets]
    for reg in list(galaxy.regiments.values()):
        if reg.empireID == '2':
            galaxy.removeRegiment(reg.id)
    for data_id in ('2', '5', '8'):
        rival.myEmpire.techTree[galaxy.regimentdata[data_id].techReq].complete = 1
    rival.myEmpire.CR = 1000000
    home.AL = home.EC = home.IA = 1000000
    home.availMIC, home.usedMIC = 3000, 0
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    rival.buildMarines()
    assert sum(int(order.value.split('-')[0]) for order in rival.myEmpire.industryOrders.values()
               if order.type == 'Add Regiment' and order.round == rival.round) == 24


def test_ai_logs_production_targets_and_credit_reserves(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.round = galaxy.currentRound = 7
    rival.myEmpire.CR = 1000
    messages = []
    monkeypatch.setattr(rival, 'setLog', messages.append)
    monkeypatch.setattr(rival, 'getValidDesignsToBuild', lambda: ['2'])
    rival.buildShips()
    rival.buildMarines()
    assert any('SHIP PLAN: 1 designs eligible; 0 queued; credits 1000 (reserve 50000)' in line for line in messages)
    assert any('TROOP PRODUCTION: target ' in line and 'newly queued 0' in line and 'credits 1000 (reserve 30000)' in line for line in messages)


def test_ai_does_not_recruit_from_a_cash_stockpile_when_income_cannot_support_upkeep(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.round = galaxy.currentRound = 7
    messages = []
    monkeypatch.setattr(rival, 'setLog', messages.append)
    home = galaxy.getMyCaptialSystem('2')
    for system in galaxy.systems.values():
        if system.myEmpireID == '2':
            system.prodAL = system.prodEC = system.prodIA = 0
    for data_id in ('2', '5', '8'):
        rival.myEmpire.techTree[galaxy.regimentdata[data_id].techReq].complete = 1
    home.AL = home.EC = home.IA = 1000000
    home.availMIC, home.usedMIC = 1000, 0
    rival.myEmpire.CR = 1000000
    for reg in list(galaxy.regiments.values()):
        if reg.empireID == '2':
            galaxy.removeRegiment(reg.id)
    rival.buildMarines()
    assert not any(order.type == 'Add Regiment' for order in rival.myEmpire.industryOrders.values())
    assert any('economic limit 0' in line and 'recurring income 0' in line for line in messages)


def test_ai_troop_target_scales_with_cities_even_with_abundant_income(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.round = galaxy.currentRound = 7
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    home = galaxy.getMyCaptialSystem('2')
    for system in galaxy.systems.values():
        if system.myEmpireID == '2':
            system.cities = 5 if system.id == home.id else 0
            system.citiesUsed = 0
            system.prodAL = 100000 if system.id == home.id else 0
            system.prodEC = system.prodIA = 0
            system.availMIC = system.usedMIC = 0
    rival.myEmpire.cities = 5
    for reg in list(galaxy.regiments.values()):
        if reg.empireID == '2':
            galaxy.removeRegiment(reg.id)
    for data_id in ('2', '5', '8'):
        rival.myEmpire.techTree[galaxy.regimentdata[data_id].techReq].complete = 1
    home.AL = home.EC = home.IA = 1000000
    home.availMIC, home.usedMIC = 3000, 0
    rival.myEmpire.CR = 1000000
    assert rival.myEmpire.genIndustryOrder({'type': 'Add Regiment', 'value': '4-2', 'system': home.id, 'round': rival.round}) == 1
    rival.buildMarines()
    assert sum(int(order.value.split('-')[0]) for order in rival.myEmpire.industryOrders.values()
               if order.type == 'Add Regiment' and order.round == rival.round) == 5


def test_ai_accounts_for_queued_ship_upkeep_before_recruiting(galaxy, monkeypatch):
    from anw.aw.order import IndustryOrder
    from battle_helpers import armed_designs
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.round = galaxy.currentRound = 7
    messages = []
    monkeypatch.setattr(rival, 'setLog', messages.append)
    home = galaxy.getMyCaptialSystem('2')
    for system in galaxy.systems.values():
        if system.myEmpireID == '2':
            system.citiesUsed = system.cities
            system.prodAL = 5000 if system.id == home.id else 0
            system.prodEC = system.prodIA = 0
    for data_id in ('2', '5', '8'):
        rival.myEmpire.techTree[galaxy.regimentdata[data_id].techReq].complete = 1
    home.AL = home.EC = home.IA = 1000000
    home.availMIC, home.usedMIC = 1000, 0
    rival.myEmpire.CR = 1000000
    design = armed_designs(rival.myEmpire)[0]
    rival.myEmpire.industryOrders['queued-ships'] = IndustryOrder({'id': 'queued-ships', 'type': 'Add Ship', 'system': home.id,
                                                                  'value': '1000-%s' % design.id, 'round': rival.round})
    rival.buildMarines()
    assert not any(order.type == 'Add Regiment' for order in rival.myEmpire.industryOrders.values())
    assert any('economic limit 0' in line and 'ship upkeep including queued' in line for line in messages)


def test_ai_logs_when_no_scout_can_be_sent(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    target = next(system for system in galaxy.systems.values() if system.myEmpireID == '0')
    target.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    rival.lastKnownIntel.pop(target.id, None)
    for ship in list(galaxy.ships.values()):
        if ship.empireID == '2':
            galaxy.removeShip(ship.id)
    messages = []
    monkeypatch.setattr(rival, 'setLog', messages.append)
    rival.invasionAnalysis(target)
    assert any('no ship intelligence' in line for line in messages)
    assert any('no eligible stationary mobile ship' in line for line in messages)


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


def test_ai_map_coordinates_match_generated_maze(galaxy):
    """Every generated planet must map to its own walkable maze cell."""
    rival = galaxy.empires['2'].myAIPlayer
    assert len(galaxy.galaxyMaze) > 1
    for system in galaxy.systems.values():
        x = rival.getSystemGridX(system)
        y = rival.getSystemGridY(system)
        assert (x, y) == (int(system.x / galaxy.systemSize) - 1,
                          int(system.y / galaxy.systemSize) - 1)
        assert galaxy.galaxyMaze[y][x] == 1


def test_ai_can_build_ships_when_it_already_has_eight(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system

    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.round = max(galaxy.currentRound, 7)
    galaxy.currentRound = rival.round
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    home = galaxy.getMyCaptialSystem('2')
    design = armed_designs(rival.myEmpire)[0]
    put_ships_in_system(galaxy, home, '2', [design.id] * 8)
    monkeypatch.setattr(rival, 'getValidDesignsToBuild', lambda: [design.id])
    rival.myEmpire.CR = 1000000
    home.AL = home.EC = home.IA = 1000000
    home.availSYC = design.getSYCRequired() * 2
    home.usedSYC = 0
    rival.buildShips()
    orders = [order for order in rival.myEmpire.industryOrders.values()
              if order.type == 'Add Ship' and order.system == home.id]
    assert len(orders) == 2
    assert home.usedSYC == home.availSYC


def test_ai_reserves_resources_and_queues_warp_gate(galaxy, game_cwd, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    home = galaxy.getMyCaptialSystem('2')
    gate = galaxy.industrydata['37']
    rival.myEmpire.techTree[gate.techReq].complete = 1
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    for industry_id in home.myIndustry:
        home.myIndustry[industry_id] = 0
    home.resetCitiesUsed()
    home.AL, home.EC, home.IA = gate.costAL, gate.costEC, gate.costIA
    rival.myEmpire.CR = 100000
    before = (rival.myEmpire.CR, home.AL, home.EC, home.IA)
    rival.ensureWarpGates()
    orders = [order for order in rival.myEmpire.industryOrders.values()
              if order.system == home.id and order.type == 'Add Industry' and order.value == '1-37']
    assert len(orders) == 1
    assert (rival.myEmpire.CR, home.AL, home.EC, home.IA) == tuple(
        value - cost for value, cost in zip(before, orders[0].reserved_cost))
    rival.ensureWarpGates()
    assert len([order for order in rival.myEmpire.industryOrders.values()
                if order.system == home.id and order.type == 'Add Industry' and order.value == '1-37']) == 1
    monkeypatch.setattr(galaxy, 'printResults', lambda lines: None)
    assert galaxy.endRound(doAITurn=0) == 1
    assert home.myIndustry['37'] == 1


def test_ai_keeps_gate_reserve_and_funds_neighbor(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    home, remote = next((system, galaxy.systems[neighbor])
                        for system in galaxy.systems.values() if system.myEmpireID == '2'
                        for neighbor in system.connectedSystems if galaxy.systems[neighbor].myEmpireID == '2')
    rival.myHomeworldID = home.id
    rival.myEmpire.techTree[galaxy.industrydata['37'].techReq].complete = 1
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    for system in (home, remote):
        for industry_id in system.myIndustry:
            if galaxy.industrydata[industry_id].abr[1:] == 'WG':
                system.myIndustry[industry_id] = 0
    rival.mySystemOrders = {home.id: {'closestID': home.id}, remote.id: {'closestID': home.id}}
    home.AL, home.EC, home.IA = 500, 250, 125
    remote.AL = remote.EC = remote.IA = 0
    galaxy.tradeRoutes = {}
    rival.depotOrders()
    route = galaxy.tradeRoutes[f'{home.id}-{remote.id}-REG']
    assert (route.AL, route.EC, route.IA) == (100, 50, 25)
    assert (home.AL, home.EC, home.IA) == (400, 200, 100)


def test_ai_funds_industry_on_a_planet_that_already_has_a_gate(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    home, remote = next((system, galaxy.systems[neighbor])
                        for system in galaxy.systems.values() if system.myEmpireID == '2'
                        for neighbor in system.connectedSystems if galaxy.systems[neighbor].myEmpireID == '2')
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    rival.myHomeworldID = home.id
    for system in (home, remote):
        system.myIndustry['37'] = 1
        system.AL = system.EC = system.IA = 0
    home.AL = 1000
    galaxy.tradeRoutes = {}
    rival.mySystemOrders = {home.id: {'closestID': home.id}, remote.id: {'closestID': home.id, 'ALwanted': 350}}
    rival.depotOrders()
    assert galaxy.tradeRoutes[f'{home.id}-{remote.id}-REG'].AL == 350


def test_ai_sends_partial_industry_shipment_when_gate_capacity_is_limited(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    home, remote = [system for system in galaxy.systems.values() if system.myEmpireID == '2'][:2]
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    home.connectedSystems = []
    remote.connectedSystems = []
    home.warpGateSystems = [remote.id]
    remote.warpGateSystems = [home.id]
    home.availWGC = remote.availWGC = 1
    home.usedWGC = remote.usedWGC = 0
    home.AL, home.EC, home.IA = 10000, 0, 0
    galaxy.tradeRoutes = {}
    assert rival.addREGTradeRoute(home.id, remote.id, 10000, 0, 0)
    route = galaxy.tradeRoutes[f'{home.id}-{remote.id}-REG']
    assert 0 < route.AL < 10000
    assert route.warpReq <= 1
    assert home.AL == pytest.approx(10000 - route.AL)


def test_ai_preserves_existing_industry_when_it_cannot_rebuild(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    rival.reset()
    home = galaxy.getMyCaptialSystem('2')
    for industry_id in home.myIndustry:
        home.myIndustry[industry_id] = 0
    home.myIndustry['1'] = home.myIndustry['37'] = 1
    home.myOldIndustry = dict(home.myIndustry)
    home.resetCitiesUsed()
    home.AL = home.EC = home.IA = 10000
    rival.myEmpire.CR = 0
    rival.mySystemOrders[home.id]['tobuild'] = 'alloy'
    monkeypatch.setattr(rival, 'setupGenTradeRoute', lambda system: None)
    rival.doMySystemBuilds()
    assert home.myIndustry['1'] == 1
    assert home.myIndustry['37'] == 1


def test_ai_sells_only_surplus_materials_for_development_when_broke(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    home = galaxy.getMyCaptialSystem('2')
    for system in galaxy.systems.values():
        if system.myEmpireID == '2':
            system.AL = system.EC = system.IA = 0
            for industry_id in system.myIndustry:
                system.myIndustry[industry_id] = 0
            system.resetCitiesUsed()
    home.AL = 50000
    home.myIndustry['37'] = 1
    home.resetCitiesUsed()
    rival.myEmpire.CR = 0
    rival.mySystemOrders = {home.id: {'ALwanted': 5000}}
    galaxy.marketOrders = {}
    rival.raiseDevelopmentFunds()
    orders = [order for order in galaxy.marketOrders.values() if order.system == home.id and order.type == 'sell']
    assert orders and orders[0].value == 'AL'
    assert 0 < orders[0].amount <= 45000
    assert home.AL >= 5000
    assert rival.myEmpire.CR == 0  # Sales must clear through the real market.
    rival.raiseDevelopmentFunds()
    assert len([order for order in galaxy.marketOrders.values() if order.system == home.id and order.value == 'AL']) == 1


def test_ai_recovery_does_not_create_credits_without_market_buyers(galaxy, monkeypatch):
    """An unfilled sell order reserves materials, but cannot fund recovery."""
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    home = galaxy.getMyCaptialSystem('2')
    for system in galaxy.systems.values():
        if system.myEmpireID == '2':
            system.AL = system.EC = system.IA = 0
            for industry_id in system.myIndustry:
                system.myIndustry[industry_id] = 0
            system.resetCitiesUsed()
    home.AL = 50000
    home.myIndustry['37'] = 1
    home.resetCitiesUsed()
    rival.myEmpire.CR = 0
    rival.mySystemOrders = {home.id: {'ALwanted': 5000}}
    galaxy.marketOrders = {}
    rival.raiseDevelopmentFunds()
    sells = [order for order in galaxy.marketOrders.values() if order.system == home.id and order.type == 'sell']
    assert len(sells) == 1
    reserved = sells[0].amount
    stock_after_order = home.AL
    for _ in range(3):
        # Do not generate the Galactic Market's normal buy orders, and do not
        # insert any player buy orders.
        assert galaxy.processMarketOrders(doGalacticMarket=0) != 'galaxy->processMarketOrders error'
        rival.raiseDevelopmentFunds()
        assert rival.myEmpire.CR == 0
        assert home.AL == stock_after_order
        remaining = [order for order in galaxy.marketOrders.values() if order.system == home.id and order.type == 'sell']
        assert len(remaining) == 1
        assert remaining[0].amount == reserved
        assert remaining[0].amountUsed == 0
    assert home.AL + reserved == pytest.approx(50000)


def test_ai_routes_reinforcements_through_warp_gates(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    home, remote = [s for s in galaxy.systems.values() if s.myEmpireID == '2'][:2]
    target = next(s for s in galaxy.systems.values() if s.myEmpireID == '0')
    for system in galaxy.systems.values():
        system.connectedSystems = []
        system.availWGC = system.usedWGC = 0
    home.availWGC = remote.availWGC = 3
    remote.connectedSystems = [target.id]
    target.connectedSystems = [remote.id]
    monkeypatch.setattr(rival, 'findTargetSystems', lambda system: [target])
    monkeypatch.setattr(rival, 'moveRegimentsToFleet', lambda: None)
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    ships = put_ships_in_system(galaxy, home, '2', [armed_designs(rival.myEmpire)[0].id] * 6)
    rival.moveFleets()
    assert sum(ship.toSystem == remote.id for ship in ships) == 3
    assert home.usedWGC == remote.usedWGC == 3


def test_ai_uses_available_gate_as_trade_shortcut(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    home, middle, remote = [s for s in galaxy.systems.values() if s.myEmpireID == '2'][:3]
    for system in galaxy.systems.values():
        system.connectedSystems = []
        system.warpGateSystems = []
        system.availWGC = system.usedWGC = 0
    home.connectedSystems = [middle.id]
    middle.connectedSystems = [home.id, remote.id]
    remote.connectedSystems = [middle.id]
    home.warpGateSystems = [remote.id]
    remote.warpGateSystems = [home.id]
    home.availWGC = remote.availWGC = 5
    for system in (home, middle, remote):
        system.myIndustry['37'] = 1
        system.AL = system.EC = system.IA = 0
    remote.AL = 100
    galaxy.tradeRoutes = {}
    rival.myHomeworldID = home.id
    rival.mySystemOrders = {home.id: {'closestID': home.id}, middle.id: {'closestID': home.id},
                            remote.id: {'closestID': middle.id}}
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    rival.depotOrders()
    route = galaxy.tradeRoutes[f'{remote.id}-{home.id}-REG']
    assert route.AL == 100
    assert home.usedWGC == remote.usedWGC == 1


def test_ai_remembers_radar_after_coverage_is_lost(galaxy):
    from anw.func import storedata
    rival = galaxy.empires['2'].myAIPlayer
    target = galaxy.getMyCaptialSystem('1')
    hull = next(iter(galaxy.shiphulldata.values()))
    target.intelReport['2'] = {'round': 7, 'shipReport': {'0': f'2 - {hull.name}'},
                               'marineReport': {'0': '3 - Marines'}, 'industryReport': {}}
    assert rival.calcFleetStrength(target, False) == 2 * hull.mass
    assert rival.calcMarineStrength(target, False) == 3
    target.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    assert rival.calcFleetStrength(target, False) == 2 * hull.mass
    assert rival.calcMarineStrength(target, False) == 3
    restored = storedata.loadFromString(storedata.saveToString(galaxy)).empires['2'].myAIPlayer
    assert restored.lastKnownIntel[target.id]['shipReport']['round'] == 7
    assert restored.lastKnownIntel[target.id]['shipReport']['source'] == 'radar'
    target.intelReport['2'] = {'round': 8, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    assert rival.calcFleetStrength(target, False) == 0
    assert rival.calcMarineStrength(target, False) == 0
    assert rival.lastKnownIntel[target.id]['shipReport']['round'] == 8


def test_ai_scouts_unknown_orbit_with_its_lowest_value_ship(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    source, target = next((system, galaxy.systems[neighbor])
                          for system in galaxy.systems.values() if system.myEmpireID == '2'
                          for neighbor in system.connectedSystems if galaxy.systems[neighbor].myEmpireID == '0')
    for ship in list(galaxy.ships.values()):
        if ship.empireID == '2':
            galaxy.removeShip(ship.id)
    designs = armed_designs(rival.myEmpire)
    ships = put_ships_in_system(galaxy, source, '2', [designs[-1].id, designs[0].id, designs[1].id])
    troops = [galaxy.setNewRegiment('2', source.id, '2') for _ in range(2)]
    target.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    rival.invasionAnalysis(target)
    assert [ship.id for ship in ships if ship.toSystem == target.id] == [ships[1].id]
    assert all(reg.toSystem == source.id for reg in troops)
    rival.invasionAnalysis(target)
    assert sum(ship.toSystem == target.id for ship in ships) == 1


def test_ai_can_scout_before_building_four_ships(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    source, target = next((system, galaxy.systems[neighbor])
                          for system in galaxy.systems.values() if system.myEmpireID == '2'
                          for neighbor in system.connectedSystems if galaxy.systems[neighbor].myEmpireID == '0')
    for ship in list(galaxy.ships.values()):
        if ship.empireID == '2':
            galaxy.removeShip(ship.id)
    scout = put_ships_in_system(galaxy, source, '2', [armed_designs(rival.myEmpire)[0].id])[0]
    target.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    monkeypatch.setattr(rival, 'findTargetSystems', lambda system: [target])
    monkeypatch.setattr(rival, 'moveRegimentsToFleet', lambda: None)
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    rival.moveFleets()
    assert scout.toSystem == target.id


def test_ai_does_not_scout_again_after_battle_intelligence(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.aggressiveness = 1.0
    source, target = next((system, galaxy.systems[neighbor])
                          for system in galaxy.systems.values() if system.myEmpireID == '2'
                          for neighbor in system.connectedSystems if galaxy.systems[neighbor].myEmpireID == '0')
    for ship in list(galaxy.ships.values()):
        if ship.empireID == '2':
            galaxy.removeShip(ship.id)
    ships = put_ships_in_system(galaxy, source, '2', [armed_designs(rival.myEmpire)[0].id] * 2)
    target.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    rival.lastKnownIntel[target.id] = {'shipReport': {'round': 2, 'source': 'battle', 'data': {}}}
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    monkeypatch.setattr('anw.aw.ai.random.random', lambda: 0.5)
    rival.invasionAnalysis(target)
    assert all(ship.toSystem == target.id for ship in ships)


def test_ai_remembers_scouted_empty_orbit_without_reading_incoming_orders(galaxy):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    target = next(system for system in galaxy.systems.values() if system.myEmpireID == '0')
    for ship in list(galaxy.ships.values()):
        if ship.fromSystem == target.id:
            galaxy.removeShip(ship.id)
    scout = put_ships_in_system(galaxy, target, '2', [armed_designs(rival.myEmpire)[0].id])[0]
    other = galaxy.getMyCaptialSystem('1')
    incoming = put_ships_in_system(galaxy, other, '1', [armed_designs(galaxy.empires['1'])[0].id])[0]
    incoming.toSystem = target.id
    target.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    rival.rememberOccupiedOrbit(target)
    observation = rival.knownIntel(target, 'shipReport')
    assert observation['source'] == 'orbit'
    assert observation['data'] == {}
    assert observation['round'] == galaxy.currentRound
    assert scout.fromSystem == target.id


def test_ai_ground_battle_remembers_defenders_and_regenerating_militia(galaxy, monkeypatch):
    from anw.war.regiment import Regiment
    rival = galaxy.empires['2'].myAIPlayer
    target = galaxy.getMyCaptialSystem('1')
    for reg in list(galaxy.regiments.values()):
        if reg.fromSystem == target.id or reg.toSystem == target.id:
            galaxy.removeRegiment(reg.id)
    for industry_id in target.myIndustry:
        if galaxy.industrydata[industry_id].abr[1:] == 'MF':
            target.myIndustry[industry_id] = 0
    target.myIndustry['22'] = 1
    defenders = [galaxy.setNewRegiment('1', target.id, '2') for _ in range(2)]
    attacker = galaxy.setNewRegiment('2', target.id, '2')
    # Both sides receive the real ground-combat report; the defender wins.
    monkeypatch.setattr(Regiment, 'engageRegiment', lambda self, enemy: (1, 'defender won'))
    target.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    result = target.processGroundInvasion()
    assert 'defended' in result
    assert attacker.id not in galaxy.regiments
    report = rival.lastKnownIntel[target.id]['groundBattleReport']
    assert report['source'] == 'ground battle'
    assert report['defending_marines'] == len(defenders)
    assert report['militia'] == 2
    assert report['defender_losses'] == 0
    assert rival.calcMarineStrength(target, False) == 4
    # Later radar is newer and must supersede the battle report.
    target.intelReport['2'] = {'round': galaxy.currentRound + 1, 'shipReport': {},
                               'marineReport': {'0': '1 - Infantry'}, 'industryReport': {}}
    assert rival.calcMarineStrength(target, False) == 1


def test_ai_preserves_conservative_militia_estimate_after_losses(galaxy):
    rival = galaxy.empires['2'].myAIPlayer
    target = galaxy.getMyCaptialSystem('1')
    target.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    rival.rememberGroundBattle(target, 9, defending_marines=4, militia=2, defender_losses=2)
    assert rival.calcMarineStrength(target, False) == 6
    rival.rememberGroundBattle(target, 10, defending_marines=4, militia=2, defender_losses=3)
    assert rival.calcMarineStrength(target, False) == 5


def test_ai_waits_until_reported_ground_defenses_can_be_overwhelmed(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.aggressiveness = 1.0
    source, target = next((system, galaxy.systems[neighbor])
                          for system in galaxy.systems.values() if system.myEmpireID == '2'
                          for neighbor in system.connectedSystems if galaxy.systems[neighbor].myEmpireID == '0')
    for ship in list(galaxy.ships.values()):
        if ship.empireID == '2':
            galaxy.removeShip(ship.id)
    put_ships_in_system(galaxy, target, '2', [armed_designs(rival.myEmpire)[0].id])
    target.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    rival.rememberGroundBattle(target, 9, defending_marines=3, militia=2, defender_losses=0)
    for _ in range(5):
        galaxy.setNewRegiment('2', source.id, '2')
    calls = []
    monkeypatch.setattr(rival, 'warpEverythingToSystem', lambda system, sendRegiments=True: calls.append(sendRegiments))
    monkeypatch.setattr('anw.aw.ai.random.random', lambda: 0.5)
    rival.invasionAnalysis(target)
    assert calls == []
    galaxy.setNewRegiment('2', source.id, '2')
    rival.invasionAnalysis(target)
    assert calls == [True]


def test_ai_builds_more_than_eight_regiments_when_intelligence_requires_it(galaxy, monkeypatch):
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.round = max(galaxy.currentRound, 7)
    galaxy.currentRound = rival.round
    home = galaxy.getMyCaptialSystem('2')
    target = galaxy.getMyCaptialSystem('1')
    for reg in list(galaxy.regiments.values()):
        if reg.empireID == '2':
            galaxy.removeRegiment(reg.id)
    for _ in range(8):
        galaxy.setNewRegiment('2', home.id, '2')
    for data_id in ('2', '5', '8'):
        rival.myEmpire.techTree[galaxy.regimentdata[data_id].techReq].complete = 1
    rival.myEmpire.CR = 1000000
    home.AL = home.EC = home.IA = 1000000
    home.availMIC, home.usedMIC = 1000, 0
    target.intelReport['2'] = {'round': 0, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    rival.rememberGroundBattle(target, galaxy.currentRound, defending_marines=12, militia=0, defender_losses=0)
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    rival.buildMarines()
    orders = [order for order in rival.myEmpire.industryOrders.values()
              if order.type == 'Add Regiment' and order.system == home.id]
    assert len(orders) >= 5


def test_ai_does_not_treat_ship_in_transit_as_cleared_orbit(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    rival.aggressiveness = 1.0
    source, target = next((system, galaxy.systems[neighbor])
                          for system in galaxy.systems.values() if system.myEmpireID == '2'
                          for neighbor in system.connectedSystems if galaxy.systems[neighbor].myEmpireID == '0')
    for ship in list(galaxy.ships.values()):
        if ship.empireID == '2':
            galaxy.removeShip(ship.id)
    incoming = put_ships_in_system(galaxy, source, '2', [armed_designs(rival.myEmpire)[0].id])[0]
    incoming.toSystem = target.id
    target.intelReport['2'] = {'round': 1, 'shipReport': {}, 'marineReport': {}, 'industryReport': {}}
    galaxy.setNewRegiment('2', source.id, '2')
    calls = []
    monkeypatch.setattr(rival, 'warpEverythingToSystem', lambda system, sendRegiments=True: calls.append(sendRegiments))
    monkeypatch.setattr('anw.aw.ai.random.random', lambda: 0.5)
    rival.invasionAnalysis(target)
    assert True not in calls


def test_ai_ship_redeployment_does_not_pull_troops_from_front(galaxy, monkeypatch):
    from battle_helpers import armed_designs, put_ships_in_system
    rival = galaxy.empires['2'].myAIPlayer
    rival.myEmpireID = '2'
    source, waypoint = next((system, galaxy.systems[neighbor])
                            for system in galaxy.systems.values() if system.myEmpireID == '2'
                            for neighbor in system.connectedSystems if galaxy.systems[neighbor].myEmpireID == '2')
    target = next(system for system in galaxy.systems.values()
                  if system.myEmpireID == '0' and system.id not in source.connectedSystems)
    for ship in list(galaxy.ships.values()):
        if ship.empireID == '2':
            galaxy.removeShip(ship.id)
    put_ships_in_system(galaxy, source, '2', [armed_designs(rival.myEmpire)[0].id] * 4)
    calls = []
    monkeypatch.setattr(rival, 'findTargetSystems', lambda system: [target])
    monkeypatch.setattr(rival, 'moveCloserToTargetSystem', lambda system, destination: waypoint)
    monkeypatch.setattr(rival, 'warpEverythingToSystem', lambda system, sendRegiments=True: calls.append((system.id, sendRegiments)))
    monkeypatch.setattr(rival, 'moveRegimentsToFleet', lambda: None)
    monkeypatch.setattr(rival, 'setLog', lambda message: None)
    rival.moveFleets()
    assert calls == [(waypoint.id, False)]
