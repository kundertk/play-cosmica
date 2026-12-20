"""The design lab: checks ship and drone designs against the game's own rules and prices them (Battle Value).

An Arena empire has the full tech tree, so no design is refused for lack of technology. A design is checked by the same
`Empire.validateShipDesign` the galaxy game uses, plus the rules that function leaves out: slots per quadrant, one kind of
armor per quadrant, and the number of hard points per quadrant (the engine needs one for every weapon).

A design is plain data (a "spec"):

    {'kind': 'ship' | 'drone', 'name': 'Lancer', 'hull': '12',
     'quads': {'fore': {'components': ['9', '25'], 'weapons': [{'type': '11', 'facing': 0, 'drone': '<design ref>'}]}, ...}}

`components` are component ids from componentdata.csv (not the weapon component). A weapon takes `numComps` slots of its
quadrant, so slots used = len(components) + sum of the numComps of its weapons. `drone` is only for drone launchers; it
names a drone design in the library (it is not priced: drones are free, as the plan says).
"""
import threading
from pathlib import Path

from anw.admin import generate
from anw.aw import empire as empire_mod
from anw.aw import galaxy as galaxy_mod
from anw.func import globals as game_globals
from anw.war import shipdesign, dronedesign

QUADS = ('fore', 'aft', 'port', 'star')
WEAPON_COMPONENT = game_globals.weaponComponent          # '64': the slot filler a weapon uses
SPEC_KINDS = ('ship', 'drone')
ENGINE_ABR = ('SSE', 'PSE', 'USE', 'CSE')
ROT_ABR = ('SRT', 'PRT', 'URT', 'CRT')
POWER_ABR = ('SPP', 'PPP', 'UPP')


def normalize_quads(quads):
    """All four quadrants present; every weapon has a facing in 0..360 and a `drone` key (None for most)."""
    out = {}
    for quad in QUADS:
        q = quads.get(quad) or {'components': [], 'weapons': []}
        out[quad] = {'components': list(q['components']),
                     'weapons': [{'type': w['type'], 'facing': float(w['facing']) % 360, 'drone': w.get('drone') or None}
                                 for w in q['weapons']]}
    return out


class DesignLab:
    def __init__(self, data_dir):
        data = str(Path(data_dir)) + '/'
        self.galaxy = galaxy_mod.Galaxy({'name': 'lab'})
        generate.GenerateDataTypes(self.galaxy, data)
        d = dict(game_globals.empires[1])
        d.update({'player': '', 'delay': 0, 'level': 1, 'experience': 100.0})
        self.empire = empire_mod.Empire(d)
        self.empire.setMyGalaxy(self.galaxy)
        self.galaxy.startingTech = []                       # normally set by the map file
        generate.GenerateTech(self.galaxy, data, self.empire.id)
        assert len(self.empire.techTree) >= 200, 'the tech tree did not load'
        for tech in self.empire.techTree.values():       # the full tech tree
            tech.complete = 1
            tech.currentPoints = tech.requiredPoints
        self.lock = threading.Lock()                       # the game objects are not thread safe
        self.drone_launchers = {wid for wid, w in self.galaxy.weapondata.items() if w.abr.endswith('L')}   # LNL ... HPL

    # ---- data ---------------------------------------------------------------------------------------------------
    def hulls(self, kind):
        return self.galaxy.shiphulldata if kind == 'ship' else self.galaxy.dronehulldata

    def hull(self, kind, hull_id):
        return self.hulls(kind).get(str(hull_id))

    @staticmethod
    def hard_point_count(hull, quad):
        return sum(1 for key in hull.hardPoints if key.startswith(quad + '-'))

    def weapon_slots(self, weapon_type):
        return self.galaxy.weapondata[weapon_type].numComps

    def slots_used(self, quad_spec):
        return len(quad_spec['components']) + sum(self.weapon_slots(w['type']) for w in quad_spec['weapons'])

    # ---- checking -----------------------------------------------------------------------------------------------
    def check(self, spec):
        """Check a design. Returns {'ok': bool, 'errors': [...], 'warnings': [...], 'stats': {...} or None}.
        The spec must already have the right shape (the API's Pydantic model sees to that)."""
        errors = []
        warnings = []
        kind = spec['kind']
        hull = self.hull(kind, spec['hull'])
        if hull is None:
            return {'ok': False, 'errors': ['Unknown hull.'], 'warnings': [], 'stats': None}
        comp_dict = {}
        weapon_dict = {}
        weapons_total = 0
        for quad in QUADS:
            quad_name = {'fore': 'fore', 'aft': 'aft', 'port': 'port', 'star': 'starboard'}[quad]
            q = spec['quads'].get(quad, {'components': [], 'weapons': []})
            if kind == 'drone' and quad != 'fore' and (q['components'] or q['weapons']):
                errors.append('A drone only has a fore quadrant.')
                continue
            names = []
            armor_types = set()
            for cid in q['components']:
                comp = self.galaxy.componentdata.get(cid)
                if comp is None or cid == WEAPON_COMPONENT:
                    errors.append('Unknown component %s in %s.' % (cid, quad_name))
                    continue
                if comp.typeAP:
                    armor_types.add(comp.typeAP)
                names.append(cid)
            if len(armor_types) > 1:
                errors.append('The %s quadrant mixes energy and impact armor.' % quad_name)
            for w in q['weapons']:
                data = self.galaxy.weapondata.get(w['type'])
                if data is None:
                    errors.append('Unknown weapon %s in %s.' % (w['type'], quad_name))
                    continue
                if w['type'] in self.drone_launchers:
                    if not w.get('drone'):
                        errors.append('The %s in %s needs a drone design.' % (data.name, quad_name))
                elif w.get('drone'):
                    errors.append('Only a drone launcher carries a drone design (%s in %s).' % (data.name, quad_name))
            if errors and any('Unknown' in e for e in errors):
                continue
            used = self.slots_used({'components': names, 'weapons': [w for w in q['weapons'] if w['type'] in self.galaxy.weapondata]})
            if used > hull.componentNum:
                errors.append('The %s quadrant uses %d slots; the hull has %d.' % (quad_name, used, hull.componentNum))
            points = self.hard_point_count(hull, quad) if kind == 'ship' else 1
            if len(q['weapons']) > points:
                errors.append('The %s quadrant has %d weapons; the hull has %d hard points there.' % (quad_name, len(q['weapons']), points))
            weapons_total += len(q['weapons'])
            if not errors:
                slots = list(names)
                for number, w in enumerate(q['weapons'], start=1):
                    slots += ['W%d' % number] * self.weapon_slots(w['type'])
                    weapon_dict['%s-%d' % (quad, number)] = {'id': str(number), 'type': w['type'], 'facing': float(w['facing']) % 360}
                comp_dict[quad] = slots
        if errors:
            return {'ok': False, 'errors': errors, 'warnings': warnings, 'stats': None}
        with self.lock:
            return self._evaluate(spec, hull, comp_dict, weapon_dict, weapons_total)

    def _evaluate(self, spec, hull, comp_dict, weapon_dict, weapons_total):
        kind = spec['kind']
        emp = self.empire
        validate = emp.validateShipDesign if kind == 'ship' else emp.validateDroneDesign
        verdict = validate(hull.id, comp_dict, weapon_dict, 1)
        if verdict != 1:
            return {'ok': False, 'errors': [str(verdict)], 'warnings': [], 'stats': None}
        design = self.build(kind, spec['name'], hull.id, comp_dict, weapon_dict)
        try:
            stats = self.stats_of(design)
            warnings = self.warnings_of(spec, design, weapons_total)
            return {'ok': True, 'errors': [], 'warnings': warnings, 'stats': stats}
        finally:
            self.discard(kind, design)

    def build(self, kind, name, hull_id, comp_dict, weapon_dict):
        """A game design object in the lab empire (drone references are left out: drones are not priced)."""
        table = emp_table = self.empire.shipDesigns if kind == 'ship' else self.empire.droneDesigns
        design_id = self.empire.getNextID(table)
        cls = shipdesign.ShipDesign if kind == 'ship' else dronedesign.DroneDesign
        design = cls({'id': design_id, 'name': name, 'shipHullID': hull_id})
        design.setMyEmpire(self.empire)
        result = design.setMyDesign(hull_id, comp_dict, weapon_dict)
        if result != 1:
            emp_table.pop(design_id, None)
            raise ValueError(str(result))
        return design

    def discard(self, kind, design):
        (self.empire.shipDesigns if kind == 'ship' else self.empire.droneDesigns).pop(design.id, None)

    def stats_of(self, design):
        quads = {}
        for position, q in design.quads.items():
            quads[position] = {'slots': q.currentComps, 'weapons': len(q.weapons)}
        return {
            'battle_value': round(design.getMyBattleValue(), 1),
            'cost': {'cr': design.costCR, 'al': design.costAL, 'ec': design.costEC, 'ia': design.costIA},
            'mass': design.mass, 'accel': design.accel, 'rotation': design.rotation,
            'power': design.maxPower, 'battery': design.maxBattery, 'weapon_power': round(design.totalWeapPower, 1),
            'radar': design.radar, 'jamming': design.jamming, 'repair': design.repair, 'marines': design.maxAssault,
            'max_hp': design.myShipHull.maxISP, 'comps': sum(q.currentComps for q in design.quads.values()), 'quads': quads,
            'shield': sum(q.maxSP for q in design.quads.values()), 'armor': sum(q.maxAP for q in design.quads.values()),
        }

    def warnings_of(self, spec, design, weapons_total):
        warnings = []
        if weapons_total == 0 and design.maxAssault == 0:
            warnings.append('This design has no weapons.')
        ammo = {}
        for q in spec['quads'].values():
            for cid in q['components']:
                comp = self.galaxy.componentdata.get(cid)
                if comp is not None and comp.maxAmmo > 0:
                    ammo[comp.abr] = ammo.get(comp.abr, 0) + 1
        for q in spec['quads'].values():
            for w in q['weapons']:
                data = self.galaxy.weapondata.get(w['type'])
                if data is not None and data.ammo == 1 and not self.ammo_for(data, ammo):
                    warnings.append('The %s has no ammunition aboard (add %s).' % (data.name, data.abr + 'A components'))
        return sorted(set(warnings))

    @staticmethod
    def ammo_for(weapon, ammo_counts):
        """Ammunition components have the weapon's abbreviation plus 'A' (a Heavy Rail Gun uses HRGA)."""
        return ammo_counts.get(weapon.abr + 'A', 0) > 0

    def battle_value(self, spec):
        r = self.check(spec)
        return r['stats']['battle_value'] if r['ok'] else None

    # ---- the catalogue the designer shows -----------------------------------------------------------------------
    def catalog(self):
        gal = self.galaxy
        comps = []
        for cid in sorted(gal.componentdata, key=int):
            c = gal.componentdata[cid]
            if cid == WEAPON_COMPONENT:
                continue
            comps.append({'id': c.id, 'name': c.name, 'abr': c.abr, 'cost': {'cr': c.costCR, 'al': c.costAL, 'ec': c.costEC, 'ia': c.costIA},
                          'mass': c.mass, 'engine': c.engine, 'rotate': c.rotate, 'power': c.power, 'battery': c.battery,
                          'repair': c.repair, 'target': c.target, 'radar': c.radar, 'jamming': c.jamming, 'marines': c.assault,
                          'shield': c.maxSP, 'shield_regen': c.genSP, 'armor': c.maxAP, 'armor_type': c.typeAP,
                          'hp': c.maxHP, 'ammo': c.maxAmmo})
        weapons = []
        for wid in sorted(gal.weapondata, key=int):
            w = gal.weapondata[wid]
            weapons.append({'id': w.id, 'name': w.name, 'abr': w.abr, 'slots': w.numComps, 'range': w.range, 'damage': w.damage,
                            'power': w.maxPower, 'ams': bool(w.AMS), 'launcher': wid in self.drone_launchers,
                            'damage_type': w.direct or w.missile or '', 'missile': bool(w.missile), 'ammo': bool(w.ammo),
                            'cost': {'cr': w.costCR, 'al': w.costAL, 'ec': w.costEC, 'ia': w.costIA}})
        return {
            'ship_hulls': [self._hull_out(h) for h in sorted(gal.shiphulldata.values(), key=lambda h: int(h.id))],
            'drone_hulls': [self._hull_out(h) for h in sorted(gal.dronehulldata.values(), key=lambda h: int(h.id))],
            'components': comps, 'weapons': weapons,
            'component_limits': {k: list(v) for k, v in game_globals.componentLimitations.items()},
            'weapon_limits': {k: list(v) for k, v in game_globals.weaponLimitations.items()},
        }

    def _hull_out(self, h):
        points = {}
        for quad in QUADS:
            points[quad] = [{'facing': h.hardPoints[k][0], 'distance': h.hardPoints[k][1]}
                            for k in sorted((k for k in h.hardPoints if k.startswith(quad + '-')), key=lambda k: int(k.split('-')[1]))]
        if h.function == 'drone':
            points = {'fore': [{'facing': 0, 'distance': 0}], 'aft': [], 'port': [], 'star': []}
        return {'id': h.id, 'name': h.name, 'abr': h.abr, 'function': h.function, 'size': h.size, 'slots': h.componentNum,
                'max_hp': h.maxISP, 'mass': h.mass, 'hard_points': points,
                'cost': {'cr': h.costCR, 'al': h.costAL, 'ec': h.costEC, 'ia': h.costIA}}


_labs = {}
_labs_lock = threading.Lock()


def get_lab(data_dir):
    """One lab per data folder for the whole process (loading the tables takes a moment; the lab is read-only apart from the
    scratch designs it builds under its own lock)."""
    key = str(Path(data_dir).resolve())
    with _labs_lock:
        if key not in _labs:
            _labs[key] = DesignLab(key)
        return _labs[key]
