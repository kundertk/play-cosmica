from types import SimpleNamespace

import math
import pytest

from anw.func import globals
from cosmica_server.trade_paths import shortest_trade_path, split_for_gate, trade_warp_capacity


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


def test_warp_capacity_matches_existing_resource_formula():
    cargo = (globals.cityALGen * 60 * 2, globals.cityECGen * 60, 0)
    assert trade_warp_capacity(cargo) == 3
    assert trade_warp_capacity((0.1, 0, 0)) == 1
    assert trade_warp_capacity((0, 0, 0)) == 0


def test_split_preserves_cargo_and_never_exceeds_remaining_capacity():
    cargo = (5000.123, 1400.456, 800.789)
    sent, waiting = split_for_gate(cargo, 2)
    assert 0 < trade_warp_capacity(sent) <= 2
    assert all(part > 0 for part in sent)
    assert all(math.isclose(a + b, original, abs_tol=1e-9) for a, b, original in zip(sent, waiting, cargo))
    assert any(part > 0 for part in waiting)
    assert split_for_gate(cargo, 0) == ((0, 0, 0), cargo)
    assert split_for_gate(cargo, trade_warp_capacity(cargo)) == (cargo, (0, 0, 0))


@pytest.mark.parametrize('cargo', [(-1, 0, 0), (float('nan'), 0, 0), (float('inf'), 0, 0)])
def test_invalid_cargo_is_rejected(cargo):
    with pytest.raises(ValueError):
        split_for_gate(cargo, 2)


def test_preview_excludes_foreign_intermediate_systems_and_gate_details():
    from cosmica_server.games import GameService
    own = lambda connections=(), gates=(): SimpleNamespace(myEmpireID='1', connectedSystems=connections, warpGateSystems=gates)
    other = lambda connections=(), gates=(): SimpleNamespace(myEmpireID='2', connectedSystems=connections, warpGateSystems=gates)
    galaxy = SimpleNamespace(systems={'a': own(('b', 'x')), 'b': own(('d',)), 'd': own(), 'x': other(('d',), ('d',))})
    preview = GameService._trade_path_preview(galaxy, '1', 'a', 'd')
    assert preview == {'status': 'available', 'systems': ['a', 'b', 'd'], 'hops': ['connection', 'connection']}
    assert GameService._trade_path_preview(galaxy, '1', 'a', 'x') == {'status': 'unknown', 'systems': [], 'hops': []}
    galaxy.systems['a'].connectedSystems = ['x']
    assert GameService._trade_path_preview(galaxy, '1', 'a', 'd')['status'] == 'unreachable'
