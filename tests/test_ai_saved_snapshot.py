"""Trace a trusted server-written save without modifying the live game.

Opt in with COSMICA_AI_SNAPSHOT=/app/server-data/games/.../galaxy.pickle and
COSMICA_AI_EMPIRE=<empire id>; execute using scripts/py3 test ... -s.
Set COSMICA_AI_NO_BUYERS=1 to remove buy orders and disable market buyers.
"""
import os
import pickle
import random
from pathlib import Path

import pytest

from test_ai_campaign import snapshot


@pytest.fixture
def isolated_random():
    state = random.getstate()
    yield
    random.setstate(state)


@pytest.mark.skipif(not os.environ.get('COSMICA_AI_SNAPSHOT'), reason='requires a trusted saved galaxy')
def test_trace_saved_ai_without_modifying_source(game_cwd, tmp_path, monkeypatch, isolated_random):
    from anw.func import globals as game_globals
    from anw.war.shipbattle import ShipBattle

    path = Path(os.environ['COSMICA_AI_SNAPSHOT'])
    before = path.read_bytes()
    galaxy = pickle.loads(before)
    empire_id = os.environ['COSMICA_AI_EMPIRE']
    empire = galaxy.empires[empire_id]
    assert empire.ai and empire.myAIPlayer is not None
    (game_cwd / 'Database' / galaxy.name).mkdir(exist_ok=True)
    monkeypatch.setattr(game_globals, 'battleEngineCommand', ['node', '/app/engine-cli/dist/cli.bundle.mjs'])
    monkeypatch.setattr(game_globals, 'battleRulesDir', str(tmp_path / 'rules'))
    monkeypatch.setattr(ShipBattle, 'setSeed', lambda battle: setattr(battle, 'seed', random.random()))
    monkeypatch.setattr(galaxy, 'printResults', lambda lines: None)
    if os.environ.get('COSMICA_AI_NO_BUYERS') == '1':
        for order_id, order in list(galaxy.marketOrders.items()):
            if order.min == 0 and order.max > 0:
                assert galaxy.cancelMarketOrder(order_id) == 1
        monkeypatch.setattr(galaxy.galacticMarket, 'placeBuyOrders', lambda *args: None)
        print('MARKET: all player and Galactic Market buy orders disabled', flush=True)
    messages = []
    monkeypatch.setattr(empire.myAIPlayer, 'setLog', messages.append)
    random.seed(2718)
    for _ in range(10):
        state = snapshot(galaxy, empire_id)
        systems = [system for system in galaxy.systems.values() if system.myEmpireID == empire_id]
        sells = [order for order in galaxy.marketOrders.values() if order.type == 'sell' and order.system in galaxy.systems
                 and galaxy.systems[order.system].myEmpireID == empire_id]
        print('ROUND %s planets=%s ships=%s moving_ships=%s troops=%s moving_troops=%s credits=%.0f cities=%s used=%s sell_orders=%s reserved=%.0f' % (
            state.round, len(state.systems), state.ships, state.moving_ships, state.regiments, state.moving_regiments,
            empire.CR, sum(system.cities for system in systems), sum(system.citiesUsed for system in systems),
            len(sells), sum(order.amount for order in sells)), flush=True)
        messages.clear()
        assert galaxy.endRound(doAITurn=1) == 1
        if os.environ.get('COSMICA_AI_NO_BUYERS') == '1':
            assert not any(order.min == 0 and order.max > 0 for order in galaxy.marketOrders.values())
        for message in messages:
            if message.startswith(('FLEET PLAN', 'INVASION PLAN', 'WAIT ', 'TROOP PLAN', 'SHIP PLAN', 'TROOP PRODUCTION', 'MOVED ', 'RECOVERY:', '========ERROR')):
                print('  ' + message, flush=True)
        assert not any('ERROR with doMyTurn' in message or 'general error moving ships' in message for message in messages)
