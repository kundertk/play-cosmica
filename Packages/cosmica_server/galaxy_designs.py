"""Translate galaxy-owned designs to the shared editor and enforce empire technology."""
import pickle
from .arena_lab import QUADS, normalize_quads
from .errors import bad_request, conflict, not_found


def spec_of(design, kind):
    quads = {}
    for position in QUADS:
        quad = design.quads.get(position)
        quads[position] = {'components': [component.type for component in quad.components.values() if not component.weaponID],
                           'weapons': [{'type': weapon.type, 'facing': weapon.facing,
                                        'drone': 'drone:' + weapon.droneID if weapon.droneID else None}
                                       for weapon in quad.weapons.values()]} if quad else {'components': [], 'weapons': []}
    return {'kind': kind, 'name': design.name, 'hull': design.shipHullID, 'quads': quads}


def catalog_for(lab, galaxy, empire):
    catalog = lab.catalog()
    for key, data in [('ship_hulls', galaxy.shiphulldata), ('drone_hulls', galaxy.dronehulldata),
                      ('components', galaxy.componentdata), ('weapons', galaxy.weapondata)]:
        for item in catalog[key]:
            tech = empire.techTree[data[item['id']].techReq]
            item.update(researched=bool(tech.complete), required_technology=tech.name)
    return catalog


def layout(galaxy, spec):
    comp, weapons = {}, {}
    for position, quad in spec['quads'].items():
        comp[position] = list(quad['components'])
        for i, weapon in enumerate(quad['weapons'], 1):
            comp[position] += ['W%d' % i] * galaxy.weapondata[weapon['type']].numComps
            entry = {'id': str(i), 'type': weapon['type'], 'facing': weapon['facing']}
            if weapon.get('drone'):
                entry['dronedesign'] = weapon['drone'].removeprefix('drone:')
            weapons['%s-%d' % (position, i)] = entry
    return comp, weapons


def checked(lab, galaxy, empire, spec):
    result = dict(lab.check(spec))
    errors = list(result['errors'])
    tables = {'ship': galaxy.shiphulldata, 'drone': galaxy.dronehulldata}
    parts = [(tables[spec['kind']].get(spec['hull']), 'Hull')]
    research_errors = []
    for quad in spec['quads'].values():
        parts.extend((galaxy.componentdata.get(cid), 'Component') for cid in quad['components'])
        for weapon in quad['weapons']:
            parts.append((galaxy.weapondata.get(weapon['type']), 'Weapon'))
            ref = weapon.get('drone')
            if ref:
                drone = empire.droneDesigns.get(ref.removeprefix('drone:')) if ref.startswith('drone:') else None
                if drone is None or drone.obsolete:
                    errors.append('The drone design is unavailable.')
                else:
                    drone.setMyStatus()
                    if drone.getMyLauncherID() != weapon['type']:
                        errors.append('The drone design %s does not match this launcher.' % drone.name)
                    if not drone.hasAllTech:
                        research_errors.append('The drone design %s requires unresearched technology.' % drone.name)
    for item, label in parts:
        if item is not None and not empire.techTree[item.techReq].complete:
            research_errors.append('%s %s requires %s.' % (label, item.name, empire.techTree[item.techReq].name))
    errors.extend(research_errors)
    result['researched'] = not research_errors
    result['errors'] = list(dict.fromkeys(errors))
    result['ok'] = result['ok'] and not errors
    if result['ok'] and any(weapon.get('drone') for quad in spec['quads'].values() for weapon in quad['weapons']):
        # Arena's lab intentionally prices drones as free; galaxy designs include them.
        clone = pickle.loads(pickle.dumps(galaxy))
        owner = clone.empires[empire.id]
        comp, weapons = layout(clone, spec)
        generator = owner.genShipDesign if spec['kind'] == 'ship' else owner.genDroneDesign
        outcome = generator(spec['name'], spec['hull'], comp, weapons, bypass=1)
        if isinstance(outcome, tuple):
            table = owner.shipDesigns if spec['kind'] == 'ship' else owner.droneDesigns
            result['stats'] = lab.stats_of(table[outcome[0]])
    return result


def library(lab, galaxy, empire):
    designs = []
    for kind, table in [('ship', empire.shipDesigns), ('drone', empire.droneDesigns)]:
        for design in table.values():
            if design.obsolete:
                continue
            spec = spec_of(design, kind)
            result = checked(lab, galaxy, empire, spec)
            hull = design.myShipHull
            stats = lab.stats_of(design)
            designs.append({'id': kind + ':' + design.id, **spec, 'hull_name': hull.name, 'hull_abr': hull.abr,
                            'stock': False, 'role': None, 'description': None, 'battle_value': stats['battle_value'],
                            'ok': result['ok'], 'researched': result['researched'], 'errors': result['errors'], 'warnings': result['warnings'], 'stats': stats})
    return designs


def save(lab, galaxy, empire, spec, ref=None):
    spec = {**spec, 'name': spec['name'].strip(), 'quads': normalize_quads(spec['quads'])}
    if not spec['name']:
        raise bad_request('invalid_design', 'A design needs a name.')
    check = checked(lab, galaxy, empire, spec)
    if not check['ok']:
        raise bad_request('invalid_design', ' '.join(check['errors']))
    comp, weapons = layout(galaxy, spec)
    kind = spec['kind']
    table = empire.shipDesigns if kind == 'ship' else empire.droneDesigns
    if ref:
        prefix, sep, design_id = ref.partition(':')
        design = table.get(design_id) if sep and prefix == kind else None
        if design is None or design.obsolete:
            raise not_found('Design is unavailable.')
        if kind == 'ship' and (any(ship.myDesign is design or (ship.empireID == empire.id and ship.designID == design_id) for ship in galaxy.ships.values()) or
                               any(order.type in ('Add Ship', 'Upgrade Starship') and design_id == order.value.split('-')[-1] for order in empire.industryOrders.values())):
            raise conflict('design_in_use', 'This design is in use. Make a copy to edit it.')
        if kind == 'drone' and any(weapon.droneID == design_id for ship in empire.shipDesigns.values() for quad in ship.quads.values() for weapon in quad.weapons.values()):
            raise conflict('design_in_use', 'This drone is used by a ship design. Make a copy to edit it.')
        design.name = spec['name']
        design.quads = {}
        outcome = design.setMyDesign(spec['hull'], comp, weapons)
        if outcome != 1:
            raise bad_request('invalid_design', str(outcome))
        return ref
    generator = empire.genShipDesign if kind == 'ship' else empire.genDroneDesign
    outcome = generator(spec['name'], spec['hull'], comp, weapons)
    if not isinstance(outcome, tuple):
        raise bad_request('invalid_design', str(outcome))
    # The legacy generator prefixes the hull and internal ID. Preserve the name
    # the player chose so the library, designer and shipyard agree.
    table[outcome[0]].name = spec['name']
    return kind + ':' + outcome[0]
