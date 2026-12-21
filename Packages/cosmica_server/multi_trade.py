"""Persistent multi-hop trade orders, using plain data for save compatibility."""
from collections import Counter
from types import SimpleNamespace

from anw.func import funcs
from cosmica_server.errors import bad_request, not_found
from cosmica_server.trade_paths import advance_shipments, shortest_trade_path, trade_warp_capacity


def routes(galaxy):
    return getattr(galaxy, 'web_multi_trade_routes', {})


def owned_systems(galaxy, empire_id):
    return {id: system for id, system in galaxy.systems.items() if system.myEmpireID == empire_id}


def trade_graph(systems):
    """Rebuild own gate links after construction without exposing foreign gates."""
    graph = {}
    for id, system in systems.items():
        gates = [other_id for other_id, other in systems.items() if other_id != id and
                 other_id not in system.connectedSystems and system.availWGC > 0 and other.availWGC > 0]
        graph[id] = SimpleNamespace(connectedSystems=system.connectedSystems, warpGateSystems=gates)
    return graph


def create(galaxy, empire_id, route_id, order, path):
    source = galaxy.systems[order['from_system']]
    cargo = tuple(order[key] for key in ('alloy', 'energy_crystals', 'intelligent_arrays'))
    if route_id in routes(galaxy):
        existing = routes(galaxy)[route_id]
        if existing['kind'] == order['kind'] and existing['cargo'] == cargo and existing['one_time'] == order['one_time']:
            return
        raise bad_request('invalid_trade', 'A trade route already exists with this ID.')
    if order['kind'] == 'REG' and not any(cargo):
        raise bad_request('invalid_trade', 'Choose a positive amount of at least one resource.')
    if order['kind'] == 'GEN':
        if any(route.type == 'GEN' and route.fromSystem == source.id for route in galaxy.tradeRoutes.values()) or any(
                item['kind'] == 'GEN' and item['from_system'] == source.id for item in routes(galaxy).values()):
            raise bad_request('invalid_trade', 'This planet already has an all-production route.')
    elif any(amount > getattr(source, attr) for amount, attr in zip(cargo, ('AL', 'EC', 'IA'))):
        shortages = ['%s: %s required, %s available' % (name, amount, getattr(source, attr))
                     for name, amount, attr in zip(('Alloy', 'Energy Crystals', 'Intelligent Arrays'), cargo, ('AL', 'EC', 'IA'))
                     if amount > getattr(source, attr)]
        raise bad_request('invalid_trade', 'Not enough resources: ' + '; '.join(shortages) + '.')
    if not hasattr(galaxy, 'web_multi_trade_routes'):
        galaxy.web_multi_trade_routes = {}
    shipments = []
    if order['kind'] == 'REG':
        for amount, attr in zip(cargo, ('AL', 'EC', 'IA')):
            setattr(source, attr, getattr(source, attr) - amount)
        shipments.append({'at': source.id, 'cargo': cargo, 'path': list(path)})
    galaxy.web_multi_trade_routes[route_id] = {
        'id': route_id, 'owner': empire_id, 'from_system': source.id, 'to_system': order['to_system'],
        'kind': order['kind'], 'one_time': order['one_time'], 'cargo': cargo, 'path': list(path),
        'shipments': shipments, 'last_enqueued_round': galaxy.currentRound if shipments else None,
    }


def cancel(galaxy, empire_id, route_id):
    route = routes(galaxy).get(route_id)
    if route is None or route['owner'] != empire_id:
        raise not_found('Trade route is unavailable.')
    for batch in route['shipments']:
        system = galaxy.systems[batch['at']]
        for amount, attr in zip(batch['cargo'], ('AL', 'EC', 'IA')):
            setattr(system, attr, getattr(system, attr) + amount)
    del galaxy.web_multi_trade_routes[route_id]


def reserved_capacity(galaxy):
    """Count gate capacity already committed to military and legacy trade."""
    used = Counter()
    regiments = Counter()
    for ship in galaxy.ships.values():
        if ship.fromSystem != ship.toSystem and ship.toSystem not in galaxy.systems[ship.fromSystem].connectedSystems:
            used[ship.fromSystem] += 1
            used[ship.toSystem] += 1
    for reg in galaxy.regiments.values():
        if reg.fromSystem != reg.toSystem and reg.toSystem not in galaxy.systems[reg.fromSystem].connectedSystems:
            regiments[(reg.empireID, reg.fromSystem, reg.toSystem)] += 1
    for (_, origin, destination), count in regiments.items():
        cost = funcs.getTransportsRequired(count)
        used[origin] += cost
        used[destination] += cost
    for route in galaxy.tradeRoutes.values():
        source = galaxy.systems[route.fromSystem]
        if route.toSystem in source.connectedSystems:
            continue
        cargo = (source.prodAL, source.prodEC, source.prodIA) if route.type == 'GEN' else (route.AL, route.EC, route.IA)
        cost = trade_warp_capacity(cargo)
        used[route.fromSystem] += cost
        used[route.toSystem] += cost
    return used


def process(galaxy):
    """Advance each batch one hop; any undelivered cargo remains in the order."""
    all_routes = routes(galaxy)
    if not all_routes:
        return 'No multi-hop shipments.'
    reserved = reserved_capacity(galaxy)
    capacity = {id: max(0, system.availWGC - reserved[id]) for id, system in galaxy.systems.items()}
    messages = []
    for route_id in sorted(list(all_routes)):
        route = all_routes[route_id]
        systems = owned_systems(galaxy, route['owner'])
        graph = trade_graph(systems)
        source = systems.get(route['from_system'])
        destination = route['to_system']
        if destination not in systems:
            route['status'] = 'blocked'
            messages.append('%s: destination is no longer controlled by this empire.' % route_id)
            continue
        if source is not None and destination in systems:
            fresh = shortest_trade_path(graph, source.id, destination)
            if fresh and len(fresh[0]) < len(route['path']):
                route['path'] = fresh[0]
            if not route['one_time'] and route['last_enqueued_round'] != galaxy.currentRound:
                cargo = ((source.prodAL, source.prodEC, source.prodIA) if route['kind'] == 'GEN' else route['cargo'])
                if any(cargo) and all(amount <= getattr(source, attr) for amount, attr in zip(cargo, ('AL', 'EC', 'IA'))):
                    for amount, attr in zip(cargo, ('AL', 'EC', 'IA')):
                        setattr(source, attr, getattr(source, attr) - amount)
                    route['shipments'].append({'at': source.id, 'cargo': tuple(cargo), 'path': list(route['path'])})
                elif any(cargo):
                    messages.append('%s: insufficient source resources for a new shipment.' % route_id)
                route['last_enqueued_round'] = galaxy.currentRound
        waiting, delivered, capacity, moves = advance_shipments(graph, route['shipments'], destination, capacity)
        route['shipments'] = waiting
        route['status'] = 'in_transit' if moves else 'waiting' if waiting else 'active'
        for batch in delivered:
            target = galaxy.systems[batch['at']]
            for amount, attr in zip(batch['cargo'], ('AL', 'EC', 'IA')):
                setattr(target, attr, getattr(target, attr) + amount)
        if delivered:
            messages.append('%s: %d shipment(s) arrived.' % (route_id, len(delivered)))
        if moves:
            messages.append('%s: %d shipment(s) moved.' % (route_id, len(moves)))
        delayed = bool(waiting and (not moves or any(batch['at'] == move['from_system'] for batch in waiting for move in moves)))
        if delivered or any(move['rerouted'] for move in moves) or delayed:
            lines = []
            if delivered:
                lines.append('%d shipment(s) arrived at %s.' % (len(delivered), galaxy.systems[destination].name))
            if any(move['rerouted'] for move in moves):
                lines.append('A shipment took a shorter route.')
            if delayed:
                lines.append('Some cargo is waiting for a usable route or available warp capacity.')
            empire = galaxy.empires.get(route['owner'])
            if empire is not None:
                empire.genMail({'fromEmpire': route['owner'], 'round': galaxy.currentRound + 1,
                    'messageType': 'trade', 'subject': 'Multi-hop trade update, Round:%s' % galaxy.currentRound,
                    'body': lines})
        if route['one_time'] and not waiting:
            del all_routes[route_id]
    return '\n'.join(messages) or 'No multi-hop shipments moved.'
