"""The Arena fight, without any web or database code: build the battle request for a free-for-all, and work out the
places and points from what the engine reports.

A fleet is plain data:
    {'empire_id': '1', 'account_id': ..., 'nickname': 'Ann', 'entries': [{'ref': <design ref>, 'count': 3}], 'flagship': <ref>|None,
     'designs': {<ref>: {'name', 'kind', 'hull', 'quads', 'bv', 'comps', 'max_hp'}}}
`designs` is the fleet's own copy of every design it uses (ships and the drones their launchers name).
"""
import math
import random

from anw.func import globals as game_globals

MAX_TICKS = 15000                  # 5 minutes of battle time
PROTOCOL = 1
SYSTEM_ID = '1'
ARENA_NAME = 'The Arena'
WEAPON_COMPONENT = game_globals.weaponComponent
MIN_SHIP_GAP = 3.5
# experience at which a captain reaches each rank (captain.py setRank)
RANK_EXPERIENCE = {'Rookie': 0, 'Cadet': 100, 'Ensign': 500, 'Lieutenant': 1000, 'Captain': 2000, 'Commander': 4000, 'Admiral': 10000}
RANKS = list(RANK_EXPERIENCE)
QUADS = ('fore', 'aft', 'port', 'star')


# ---- designs in the engine's form --------------------------------------------------------------------------------------
def engine_design(design, design_id, drone_ids, weapon_slots):
    """A design snapshot as the engine's request wants it. Listed components come first (they are hit first, in this
    order), then the components of the weapons. `drone_ids` maps a drone ref to its id in this empire's drone designs."""
    quads = {}
    for quad in QUADS:
        q = design['quads'].get(quad)
        if q is None or (not q['components'] and not q['weapons']):
            continue
        components = []
        for cid in q['components']:
            components.append({'id': str(len(components) + 1), 'type': cid})
        weapons = []
        for number, w in enumerate(q['weapons'], start=1):
            row = {'id': str(number), 'type': w['type'], 'facing': float(w['facing']) % 360}
            if w.get('drone'):
                row['droneDesignId'] = drone_ids[w['drone']]
            weapons.append(row)
            for _ in range(weapon_slots[w['type']]):
                components.append({'id': str(len(components) + 1), 'type': WEAPON_COMPONENT, 'weaponId': str(number)})
        quads[quad] = {'components': components, 'weapons': weapons}
    return {'id': design_id, 'name': design['name'], 'hullId': design['hull'], 'quads': quads}


# ---- where the fleets start -------------------------------------------------------------------------------------------
def circle_radius(players):
    return min(110.0, 70.0 + 5.0 * players)


def fleet_radius(ships, players):
    """The disc a fleet is scattered over: it grows with the fleet, and never reaches into its neighbours'."""
    radius = circle_radius(players)
    chord = 2 * radius * math.sin(math.pi / players) if players > 1 else 2 * radius
    return min(10.0 + 2.6 * math.sqrt(ships), 0.45 * chord)


def layout_fleets(empire_ids, ships_by_empire, seed):
    """Positions for every ship. The fleets sit at equal distances on a circle, in an order shuffled from the seed (so who
    starts next to whom changes every round), each loose group facing the middle.
    Returns ({ship id: (x, y, facing)}, {empire id: {'slot', 'angle', 'center', 'radius'}})."""
    rng = random.Random(seed)
    order = sorted(empire_ids)
    rng.shuffle(order)
    offset = rng.uniform(0, 360)
    players = len(order)
    radius = circle_radius(players)
    positions = {}
    layout = {}
    for slot, empire_id in enumerate(order):
        angle = (offset + 360.0 * slot / players) % 360
        cx = radius * math.sin(math.radians(angle))
        cy = radius * math.cos(math.radians(angle))
        toward = math.degrees(math.atan2(-cx, -cy)) % 360            # compass degrees: 0 up the screen, 90 to the right
        ships = ships_by_empire[empire_id]
        disc = fleet_radius(len(ships), players)
        placed = []
        for ship_id in ships:
            x = y = 0.0
            for _ in range(200):
                r = disc * math.sqrt(rng.random())
                a = rng.uniform(0, 2 * math.pi)
                x, y = cx + math.cos(a) * r, cy + math.sin(a) * r
                if all((x - px) ** 2 + (y - py) ** 2 > MIN_SHIP_GAP ** 2 for px, py in placed):
                    break
            placed.append((x, y))
            positions[ship_id] = (round(x, 3), round(y, 3), round((toward + rng.uniform(-20, 20)) % 360, 3))
        layout[empire_id] = {'slot': slot, 'angle': angle, 'center': (cx, cy), 'radius': disc}
    return positions, layout


# ---- the request ---------------------------------------------------------------------------------------------------------
class Prepared:
    """A battle request plus what the analysis needs afterwards."""

    def __init__(self, request, layout, ship_info, fleets):
        self.request = request
        self.layout = layout
        self.ship_info = ship_info          # ship id -> {'empire', 'design', 'bv', 'comps', 'max_hp'}
        self.fleets = fleets                # the fleets that have ships, in empire order


def fleet_ship_count(fleet):
    return sum(e['count'] for e in fleet['entries'])


def fleet_value(fleet):
    return round(sum(e['count'] * fleet['designs'][e['ref']]['bv'] for e in fleet['entries']), 1)


def build_request(*, round_number, seed, fleets, rules_version, weapon_slots, captain_names, captain_rank='Lieutenant',
                  flagship_rank='Commander', max_ticks=MAX_TICKS):
    """The engine request for one free-for-all. `fleets` must all have at least one ship. Every ship's targets are every ship
    of every other fleet."""
    if captain_rank not in RANK_EXPERIENCE or flagship_rank not in RANK_EXPERIENCE:
        raise ValueError('unknown captain rank')
    rng = random.Random(seed ^ 0x5EED)
    fleets = sorted(fleets, key=lambda f: int(f['empire_id']))
    empires = {}
    ships = {}
    captains = {}
    ship_info = {}
    ships_by_empire = {}
    next_id = 1
    for fleet in fleets:
        empire_id = fleet['empire_id']
        colors = game_globals.empires[int(empire_id)]
        design_ids = {}
        drone_ids = {}
        ship_designs = {}
        drone_designs = {}
        for entry in fleet['entries']:
            design = fleet['designs'][entry['ref']]
            for q in design['quads'].values():
                for w in q['weapons']:
                    if w.get('drone') and w['drone'] not in drone_ids:
                        drone_ids[w['drone']] = str(len(drone_ids) + 1)
        for ref, drone_id in drone_ids.items():
            drone_designs[drone_id] = engine_design(fleet['designs'][ref], drone_id, {}, weapon_slots)
        for entry in fleet['entries']:
            if entry['ref'] not in design_ids:
                design_id = str(len(design_ids) + 1)
                design_ids[entry['ref']] = design_id
                ship_designs[design_id] = engine_design(fleet['designs'][entry['ref']], design_id, drone_ids, weapon_slots)
        empires[empire_id] = {'id': empire_id, 'name': fleet['nickname'], 'color1': colors['color1'], 'color2': colors['color2'],
                              'shipDesigns': ship_designs, 'droneDesigns': drone_designs}
        flagship_done = fleet.get('flagship') is None
        ships_by_empire[empire_id] = []
        for entry in fleet['entries']:
            design = fleet['designs'][entry['ref']]
            for number in range(1, entry['count'] + 1):
                ship_id = str(next_id)
                next_id += 1
                is_flagship = not flagship_done and entry['ref'] == fleet['flagship']
                if is_flagship:
                    flagship_done = True
                rank = flagship_rank if is_flagship else captain_rank
                name = rng.choice(captain_names).capitalize()
                ships[ship_id] = {'id': ship_id, 'name': '%s %d' % (design['name'], number), 'designId': design_ids[entry['ref']],
                                  'captainId': ship_id, 'empireId': empire_id, 'fromSystem': SYSTEM_ID, 'isTransport': False,
                                  'currentISP': float(design['max_hp']), 'x': 0.0, 'y': 0.0, 'facing': 0.0, 'targets': []}
                captains[ship_id] = {'id': ship_id, 'name': ('Flagship Capt. ' if is_flagship else 'Capt. ') + name,
                                     'empireId': empire_id, 'experience': float(RANK_EXPERIENCE[rank])}
                ship_info[ship_id] = {'empire': empire_id, 'design': entry['ref'], 'bv': design['bv'], 'comps': design['comps'],
                                      'max_hp': design['max_hp'], 'flagship': is_flagship}
                ships_by_empire[empire_id].append(ship_id)
    positions, layout = layout_fleets(list(ships_by_empire), ships_by_empire, seed)
    for ship_id, ship in ships.items():
        ship['x'], ship['y'], ship['facing'] = positions[ship_id]
        ship['targets'] = [other for other, info in ship_info.items() if info['empire'] != ship['empireId']]
    request = {
        'protocol': PROTOCOL, 'rulesVersion': rules_version,
        'options': {'maxTicks': max_ticks, 'keyframeInterval': 0, 'hashInterval': 0, 'record': True},
        'battle': {'id': 'arena-r%d' % round_number, 'round': round_number, 'systemId': SYSTEM_ID, 'systemName': ARENA_NAME,
                   'systemOwner': '0', 'seed': seed, 'empires': empires, 'ships': ships, 'captains': captains},
    }
    return Prepared(request, layout, ship_info, fleets)


def ship_outcomes(fleet, empire_id, empire_names, request, result):
    """Annotate the originally submitted designs with the outcome of each of their ships."""
    entries = [dict(entry, ships=[]) for entry in fleet['entries']]
    if request is None or result is None:
        for entry in entries:
            name = fleet['designs'][entry['ref']]['name']
            entry['ships'] = [{'name': '%s %d' % (name, number), 'status': 'did_not_fight',
                               'hull_percent': None, 'captured_by': None}
                              for number in range(1, entry['count'] + 1)]
        return entries

    # build_request assigns each fleet's design ids in entry order, even when designs share a name or hull.
    by_design = {str(i): entry for i, entry in enumerate(entries, 1)}
    for ship_id, ship in request['battle']['ships'].items():
        if ship['empireId'] != empire_id:
            continue
        entry = by_design[ship['designId']]
        final = result['ships'][ship_id]
        captured_by = final['takenOverBy'] if final['takenOverBy'] != empire_id else ''
        status = 'destroyed' if not final['alive'] else 'captured' if captured_by else 'survived'
        max_hp = fleet['designs'][entry['ref']]['max_hp']
        hull_percent = round(100 * min(1, max(0, final['currentISP'] / max_hp))) if final['alive'] else None
        entry['ships'].append({'name': ship['name'], 'status': status, 'hull_percent': hull_percent,
                               'captured_by': empire_names.get(captured_by) if status == 'captured' else None})
    return entries


# ---- placing and scoring -----------------------------------------------------------------------------------------------
def remaining_values(prepared, result):
    """Per empire: the Battle Value left (design value times strength, as `Ship.getMyValue`; a captured ship counts for its
    captor) and the number of ships left."""
    value = {f['empire_id']: 0.0 for f in prepared.fleets}
    ships = {f['empire_id']: 0 for f in prepared.fleets}
    for ship_id, info in prepared.ship_info.items():
        row = result['ships'][ship_id]
        if not row['alive']:
            continue
        owner = row['takenOverBy'] or info['empire']
        lost = sum(len(ids) for ids in row.get('missingComponents', {}).values())
        present = max(0, info['comps'] - lost)
        strength = (row['currentISP'] / info['max_hp']) * (present / info['comps']) if info['comps'] else 0.0
        value[owner] += info['bv'] * max(0.0, min(1.0, strength))
        ships[owner] += 1
    return {e: round(v, 1) for e, v in value.items()}, ships


def elimination_order(prepared, recording):
    """[(empire id, tick)] in the order the fleets ran out of ships (drones do not count). An empire is out when it has no
    ship of its own left: ships destroyed, or captured by another empire."""
    rec_empires = [e['id'] for e in recording['empires']]
    owner = {}
    count = {f['empire_id']: 0 for f in prepared.fleets}
    for index, ship in enumerate(recording['ships']):
        if not ship['drone']:
            owner[index] = rec_empires[ship['empire']]
            count[owner[index]] += 1
    out = []
    for event in recording['events']:
        kind = event['k']
        if kind == 'destroyed' and event['ship'] in owner:
            empire = owner.pop(event['ship'])
            count[empire] -= 1
            if count[empire] == 0:
                out.append((empire, event['t']))
        elif kind == 'takeover' and event['ship'] in owner:
            old = owner[event['ship']]
            new = rec_empires[event['by']]
            if old != new:
                count[old] -= 1
                count[new] += 1
                owner[event['ship']] = new
                if count[old] == 0:
                    out.append((old, event['t']))
    return out


def place(prepared, result, recording, all_empires):
    """Places for every empire in the game, `all_empires` being (empire id, start value) of everybody including players with no
    ships. Returns a list of dicts {'empire', 'place', 'value_left', 'ships_left', 'out_at'} sorted by place.

    Order: survivors first (by Battle Value left, then ships left), then the empires that ran out of ships, the last one out
    first, then the players who brought nothing (they share the last place)."""
    values, ships_left = remaining_values(prepared, result)
    out = elimination_order(prepared, recording)
    out_at = dict(out)
    survivors = [f['empire_id'] for f in prepared.fleets if f['empire_id'] not in out_at]
    survivors.sort(key=lambda e: (-values[e], -ships_left[e], int(e)))
    eliminated = [e for e, _ in reversed(out)]                      # the last to go out ranks highest of them
    rows = []
    position = 1
    for empire in survivors + eliminated:
        rows.append({'empire': empire, 'place': position, 'value_left': values[empire] if empire in survivors else 0.0,
                     'ships_left': ships_left[empire] if empire in survivors else 0, 'out_at': out_at.get(empire)})
        position += 1
    empty = [e for e, _ in all_empires if e not in {r['empire'] for r in rows}]
    for empire in sorted(empty, key=int):
        rows.append({'empire': empire, 'place': position, 'value_left': 0.0, 'ships_left': 0, 'out_at': None})
    return rows


def place_without_battle(fleets, all_empires):
    """No fight: nobody brought ships (all share first place... nobody wins) or exactly one fleet did (it wins)."""
    with_ships = [f for f in fleets if fleet_ship_count(f) > 0]
    rows = []
    if len(with_ships) == 1:
        f = with_ships[0]
        rows.append({'empire': f['empire_id'], 'place': 1, 'value_left': fleet_value(f), 'ships_left': fleet_ship_count(f), 'out_at': None})
    taken = {r['empire'] for r in rows}
    last = len(rows) + 1
    for empire, _ in sorted(all_empires, key=lambda x: int(x[0])):
        if empire not in taken:
            rows.append({'empire': empire, 'place': last, 'value_left': 0.0, 'ships_left': 0, 'out_at': None})
    return rows


def points_for(rows):
    """One point for every player outlasted: the number of players with a worse place. Players that share a place score alike."""
    for row in rows:
        row['points'] = sum(1 for other in rows if other['place'] > row['place'])
    return rows


def standings(rounds, players):
    """The table after some rounds. `rounds` is a list of lists of place rows (with 'account_id'); `players` is a list of
    (account id, nickname). Sorted by points, then first places, then Battle Value left over all rounds. Equal rows share a rank."""
    table = {a: {'account_id': a, 'nickname': n, 'points': 0, 'firsts': 0, 'value_left': 0.0, 'rounds': 0} for a, n in players}
    for rows in rounds:
        for row in rows:
            t = table.get(row['account_id'])
            if t is None:
                continue
            t['points'] += row['points']
            t['firsts'] += 1 if row['place'] == 1 else 0
            t['value_left'] = round(t['value_left'] + row['value_left'], 1)
            t['rounds'] += 1
    ordered = sorted(table.values(), key=lambda t: (-t['points'], -t['firsts'], -t['value_left'], t['nickname'].lower()))
    previous = None
    rank = 0
    for position, t in enumerate(ordered, start=1):
        key = (t['points'], t['firsts'], t['value_left'])
        if key != previous:
            rank = position
        t['rank'] = rank
        previous = key
    return ordered
