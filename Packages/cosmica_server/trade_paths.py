"""Route planning primitives for multi-hop resource shipments.

The caller supplies the systems it is authorized to use; this module never
looks up or returns systems outside that set. Gate capacity is deliberately not
used for pathfinding: an occupied gate may become available in a later round.
"""
from heapq import heappop, heappush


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
