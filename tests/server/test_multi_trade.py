from types import SimpleNamespace

import pytest

from cosmica_server import multi_trade
from cosmica_server.errors import ApiError


def system(id, connections=(), gates=(), capacity=0, owner='1', alloy=0):
    return SimpleNamespace(id=id, name=id, myEmpireID=owner, connectedSystems=list(connections), warpGateSystems=list(gates),
                           availWGC=capacity, AL=alloy, EC=0.0, IA=0.0, prodAL=0.0, prodEC=0.0, prodIA=0.0)


def galaxy():
    return SimpleNamespace(currentRound=1, systems={'a': system('a', ('b',), alloy=10000),
        'b': system('b', ('a',), ('c',), 1), 'c': system('c', gates=('b',), capacity=1)},
        ships={}, regiments={}, tradeRoutes={}, empires={})


def order(one_time=True):
    return {'from_system': 'a', 'to_system': 'c', 'kind': 'REG', 'one_time': one_time,
            'alloy': 100, 'energy_crystals': 0, 'intelligent_arrays': 0}


def test_one_time_shipment_reserves_and_arrives_one_hop_per_round():
    game = galaxy()
    multi_trade.create(game, '1', 'route', order(), ['a', 'b', 'c'])
    assert game.systems['a'].AL == 9900
    multi_trade.process(game)
    assert game.systems['c'].AL == 0
    assert game.web_multi_trade_routes['route']['shipments'][0]['at'] == 'b'
    game.currentRound += 1
    multi_trade.process(game)
    assert game.systems['c'].AL == 100
    assert not game.web_multi_trade_routes


def test_gate_waits_for_ships_and_resumes_next_round():
    game = galaxy()
    multi_trade.create(game, '1', 'route', order(), ['a', 'b', 'c'])
    multi_trade.process(game)
    game.currentRound += 1
    game.ships['s'] = SimpleNamespace(fromSystem='b', toSystem='c')
    multi_trade.process(game)
    assert game.systems['c'].AL == 0
    assert game.web_multi_trade_routes['route']['shipments'][0]['at'] == 'b'
    del game.ships['s']
    game.currentRound += 1
    multi_trade.process(game)
    assert game.systems['c'].AL == 100


def test_gate_waits_for_troop_transports():
    game = galaxy()
    multi_trade.create(game, '1', 'route', order(), ['a', 'b', 'c'])
    multi_trade.process(game)
    game.currentRound += 1
    for index in range(10):
        game.regiments[str(index)] = SimpleNamespace(empireID='1', fromSystem='b', toSystem='c')
    multi_trade.process(game)
    assert game.systems['c'].AL == 0
    assert game.web_multi_trade_routes['route']['shipments'][0]['at'] == 'b'


def test_cancel_returns_waiting_cargo_to_current_planet():
    game = galaxy()
    multi_trade.create(game, '1', 'route', order(), ['a', 'b', 'c'])
    multi_trade.process(game)
    multi_trade.cancel(game, '1', 'route')
    assert game.systems['a'].AL == 9900
    assert game.systems['b'].AL == 100
    assert not game.web_multi_trade_routes


def test_recurring_route_creates_one_shipment_per_round():
    game = galaxy()
    multi_trade.create(game, '1', 'route', order(one_time=False), ['a', 'b', 'c'])
    multi_trade.process(game)
    assert game.systems['a'].AL == 9900
    game.currentRound += 1
    multi_trade.process(game)
    assert game.systems['a'].AL == 9800
    assert game.systems['c'].AL == 100
    assert game.web_multi_trade_routes['route']['shipments'][0]['at'] == 'b'


def test_all_production_creates_a_new_batch_each_round():
    game = galaxy()
    source = game.systems['a']
    source.prodAL = 80
    production = {**order(one_time=False), 'kind': 'GEN', 'alloy': 0}
    multi_trade.create(game, '1', 'route', production, ['a', 'b', 'c'])
    multi_trade.process(game)
    assert source.AL == 9920
    assert game.web_multi_trade_routes['route']['shipments'][0]['cargo'] == (80, 0, 0)
    game.currentRound += 1
    multi_trade.process(game)
    assert source.AL == 9840
    assert game.systems['c'].AL == 80


def test_insufficient_gate_capacity_splits_and_preserves_resources():
    game = galaxy()
    big_order = {**order(), 'alloy': 5000}
    multi_trade.create(game, '1', 'route', big_order, ['a', 'b', 'c'])
    multi_trade.process(game)
    game.currentRound += 1
    multi_trade.process(game)
    waiting = game.web_multi_trade_routes['route']['shipments']
    assert 0 < game.systems['c'].AL < 5000
    assert waiting and waiting[0]['at'] == 'b'
    assert game.systems['c'].AL + sum(batch['cargo'][0] for batch in waiting) == pytest.approx(5000)


def test_cancel_returns_all_split_batches_to_their_current_planets():
    game = galaxy()
    game.systems['a'].connectedSystems = []
    game.systems['a'].availWGC = 1
    game.systems['b'].connectedSystems = ['c']
    game.systems['b'].availWGC = 1
    game.systems['c'].connectedSystems = ['b']
    game.systems['c'].availWGC = 0
    multi_trade.create(game, '1', 'route', {**order(), 'alloy': 5000}, ['a', 'b', 'c'])
    multi_trade.process(game)
    assert {batch['at'] for batch in game.web_multi_trade_routes['route']['shipments']} == {'a', 'b'}
    multi_trade.cancel(game, '1', 'route')
    assert game.systems['a'].AL + game.systems['b'].AL == pytest.approx(10000)


def test_invalid_source_stock_does_not_create_route():
    game = galaxy()
    game.systems['a'].AL = 0
    with pytest.raises(ApiError):
        multi_trade.create(game, '1', 'route', order(), ['a', 'b', 'c'])
    assert not multi_trade.routes(game)


def test_new_gate_shortens_remaining_route_without_extra_hops():
    game = galaxy()
    game.systems['a'].connectedSystems = ['b']
    game.systems['b'].connectedSystems = ['a', 'c']
    game.systems['c'].connectedSystems = ['b', 'd']
    game.systems['d'] = system('d', ('c',))
    body = {**order(), 'to_system': 'd'}
    multi_trade.create(game, '1', 'route', body, ['a', 'b', 'c', 'd'])
    multi_trade.process(game)
    assert game.web_multi_trade_routes['route']['shipments'][0]['at'] == 'b'
    game.currentRound += 1
    game.systems['d'].availWGC = 1
    multi_trade.process(game)
    assert game.systems['d'].AL == 100
    assert not game.web_multi_trade_routes
