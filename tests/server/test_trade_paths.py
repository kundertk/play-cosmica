from types import SimpleNamespace

from cosmica_server.trade_paths import shortest_trade_path


def system(connections=(), gates=()):
    return SimpleNamespace(connectedSystems=list(connections), warpGateSystems=list(gates))


def test_shortest_path_uses_one_turn_gate_links():
    systems = {'a': system(('b',), ('c',)), 'b': system(('a', 'c')), 'c': system(('b',))}
    assert shortest_trade_path(systems, 'a', 'c') == (['a', 'c'], ['warp'])


def test_equal_length_path_prefers_fewer_gate_hops():
    systems = {'a': system(('b', 'c')), 'b': system(gates=('d',)), 'c': system(('d',)), 'd': system()}
    assert shortest_trade_path(systems, 'a', 'd') == (['a', 'c', 'd'], ['connection', 'connection'])


def test_paths_are_deterministic_and_do_not_cross_unavailable_systems():
    systems = {'a': system(('c', 'b', 'private')), 'b': system(('d',)), 'c': system(('d',)), 'd': system()}
    assert shortest_trade_path(systems, 'a', 'd') == (['a', 'b', 'd'], ['connection', 'connection'])
    assert shortest_trade_path(systems, 'a', 'private') is None
    assert shortest_trade_path(systems, 'd', 'a') is None
    assert shortest_trade_path(systems, 'a', 'a') is None
