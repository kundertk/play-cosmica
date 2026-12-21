"""Route planning primitives for multi-hop resource shipments.

The caller supplies the systems it is authorized to use; this module never
looks up or returns systems outside that set. Gate capacity is deliberately not
used for pathfinding: an occupied gate may become available in a later round.
"""
from heapq import heappop, heappush
from math import floor, isfinite

from anw.func import globals


def trade_warp_capacity(cargo):
    """Use the existing trade-route capacity formula for AL, EC and IA."""
    if len(cargo) != 3 or any(not isfinite(amount) or amount < 0 for amount in cargo):
        raise ValueError('Cargo must contain three finite, non-negative amounts.')
    rates = (globals.cityALGen * 60, globals.cityECGen * 60, globals.cityIAGen * 60)
    cost = sum(int(amount / rate) for amount, rate in zip(cargo, rates))
    return max(1, cost) if any(cargo) else 0


def split_for_gate(cargo, capacity):
    """Split cargo proportionally to fit capacity; return (sent, waiting).

    The capacity argument is what remains after higher-priority movements.
    Split amounts are rounded down to thousandths; the remainder stays waiting.
    """
    cargo = tuple(cargo)
    needed = trade_warp_capacity(cargo)
    if not isfinite(capacity) or capacity < 0:
        raise ValueError('Capacity must be finite and non-negative.')
    if needed <= capacity:
        return cargo, (0.0, 0.0, 0.0)
    if capacity < 1:
        return (0.0, 0.0, 0.0), cargo
    low, high = 0.0, 1.0
    for _ in range(54):
        middle = (low + high) / 2
        part = tuple(floor(amount * middle * 1000) / 1000 for amount in cargo)
        if trade_warp_capacity(part) <= capacity:
            low = middle
        else:
            high = middle
    sent = tuple(floor(amount * low * 1000) / 1000 for amount in cargo)
    return sent, tuple(amount - part for amount, part in zip(cargo, sent))


def shortest_trade_path(systems, source, destination):
    """Return a shortest path as (system IDs, hop kinds), or None if disconnected.

    Each hop takes a turn. Equal-length paths prefer physical connections to
    warp links, then system IDs, for stable results across round reloads.
    """
    if source not in systems or destination not in systems or source == destination:
        return None
    best = {source: (0, 0, (source,))}
    queue = [(0, 0, (source,), ())]
    while queue:
        turns, warp_hops, path, hops = heappop(queue)
        current = path[-1]
        if best.get(current) != (turns, warp_hops, path):
            continue
        if current == destination:
            return list(path), list(hops)
        system = systems[current]
        connected = sorted(set(system.connectedSystems) & systems.keys())
        gates = sorted((set(system.warpGateSystems) & systems.keys()) - set(connected))
        for kind, neighbors in (('connection', connected), ('warp', gates)):
            for neighbor in neighbors:
                score = (turns + 1, warp_hops + (kind == 'warp'), path + (neighbor,))
                if neighbor not in best or score < best[neighbor]:
                    best[neighbor] = score
                    heappush(queue, (*score, hops + (kind,)))
    return None


def advance_shipments(systems, shipments, destination, capacity):
    """Advance each existing cargo batch by at most one hop.

    `capacity` is the remaining gate capacity at each system *after* ship,
    troop and previously committed traffic. Returns waiting batches,
    delivered batches, remaining capacity and movement records; inputs are
    never mutated. A strictly shorter path replaces a batch's remaining path.
    """
    remaining = dict(capacity)
    waiting, delivered, moves = [], [], []
    for batch in shipments:
        at = batch['at']
        cargo = tuple(batch['cargo'])
        trade_warp_capacity(cargo)  # validate even on a non-warp hop
        path = list(batch['path'])
        if not path or path[0] != at or path[-1] != destination:
            raise ValueError('Shipment path does not match its current location and destination.')
        if at == destination:
            delivered.append({'at': at, 'cargo': cargo, 'path': path})
            continue
        shortest = shortest_trade_path(systems, at, destination)
        rerouted = bool(shortest and len(shortest[0]) < len(path))
        if rerouted:
            path = shortest[0]
        current = systems.get(at)
        next_id = path[1]
        if current is None or next_id not in systems:
            waiting.append({'at': at, 'cargo': cargo, 'path': path})
            continue
        if next_id in current.connectedSystems:
            sent, left = cargo, (0.0, 0.0, 0.0)
            kind = 'connection'
        elif next_id in current.warpGateSystems:
            available = max(0, min(remaining.get(at, 0), remaining.get(next_id, 0)))
            sent, left = split_for_gate(cargo, available)
            used = trade_warp_capacity(sent)
            remaining[at] = remaining.get(at, 0) - used
            remaining[next_id] = remaining.get(next_id, 0) - used
            kind = 'warp'
        else:
            waiting.append({'at': at, 'cargo': cargo, 'path': path})
            continue
        if any(left):
            waiting.append({'at': at, 'cargo': left, 'path': path})
        if any(sent):
            moved = {'at': next_id, 'cargo': sent, 'path': path[1:]}
            (delivered if next_id == destination else waiting).append(moved)
            moves.append({'from_system': at, 'to_system': next_id, 'kind': kind, 'cargo': sent, 'rerouted': rerouted})
    return waiting, delivered, remaining, moves
