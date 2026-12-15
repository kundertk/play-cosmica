"""Write Data/arena_designs.json: the 30 stock designs of the Arena (one per hull, 21 ships and 9 drones), all built from
full-tech components.

Run in the py3 container:   scripts/py3 run python scripts/make_arena_designs.py
The file is data the owner can review and edit by hand; tests/server/test_arena_designs.py checks that every design in it
is valid and that there is exactly one per hull. This script is only the way the first version was made: it fills each
quadrant with the weapons asked for, then the engines, thrusters, power plants (and ammunition), then one shield
generator and armor (one kind per quadrant) in the slots that are left.
"""
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'Packages'))
from anw.func import globals as game_globals          # noqa: E402

game_globals.serverMode = 1
from cosmica_server.arena_lab import DesignLab, QUADS  # noqa: E402

FACING = {'fore': 0, 'aft': 180, 'port': 270, 'star': 90}
OUT = os.path.join(ROOT, 'Data', 'arena_designs.json')

# (hull abr, name, role, description, {quad: [weapon abr, ...]}, armor abr, extra component abrs, drone abr for launchers)
SHIPS = [
    ('SCT', 'Needle', 'warship', 'A cheap scout with one plasma cannon: it harasses and screens.',
     {'fore': ['LPC']}, 'URA', [], None),
    ('INT', 'Dart', 'warship', 'A fast interceptor: a plasma cannon ahead and a phasor gun on each side.',
     {'fore': ['LPC'], 'port': ['LPG'], 'star': ['LPG']}, 'URA', [], None),
    ('COR', 'Lancer', 'warship', 'A corvette with railguns that need ammunition but ignore reflective armor.',
     {'fore': ['LRG', 'LRG'], 'aft': ['APG']}, 'UIA', ['LRGA', 'LRGA'], None),
    ('HCO', 'Hammer', 'warship', 'A heavy corvette with a heavy plasma cannon ahead and anti-missile guns aft.',
     {'fore': ['HPC'], 'aft': ['APG', 'APG']}, 'URA', [], None),
    ('FRG', 'Sentinel', 'warship', 'A frigate with plasma cannons on both flanks and an anti-missile gun.',
     {'fore': ['MPC'], 'port': ['MPC'], 'star': ['MPC'], 'aft': ['APG']}, 'URA', [], None),
    ('BFR', 'Gauntlet', 'warship', 'A battle frigate firing heavy rail guns forward and medium rail guns to the sides.',
     {'fore': ['HRG'], 'port': ['MRG'], 'star': ['MRG'], 'aft': ['APG']}, 'UIA', ['HRGA', 'MRGA', 'MRGA'], None),
    ('DST', 'Corsair', 'warship', 'A destroyer: heavy plasma cannons forward, medium cannons to the sides.',
     {'fore': ['HPC', 'HPC'], 'port': ['MPC'], 'star': ['MPC'], 'aft': ['APG', 'APG']}, 'URA', [], None),
    ('CRU', 'Bastion', 'warship', 'A cruiser with heavy missile racks forward and plasma guns on the flanks.',
     {'fore': ['HPM', 'HPM'], 'port': ['MPC'], 'star': ['MPC'], 'aft': ['APG', 'APG']}, 'UIA', ['HPMA', 'HPMA', 'HPMA'], None),
    ('HCU', 'Vanguard', 'warship', 'A heavy cruiser with heavy rail guns on every side but aft.',
     {'fore': ['HRG', 'HRG'], 'port': ['HRG'], 'star': ['HRG'], 'aft': ['AAC', 'AAC']}, 'UIA',
     ['HRGA', 'HRGA', 'HRGA', 'HRGA', 'AACA'], None),
    ('BCU', 'Warlord', 'warship', 'A battle cruiser with heavy plasma cannons in every direction.',
     {'fore': ['HPC', 'HPC'], 'port': ['HPC'], 'star': ['HPC'], 'aft': ['HPC', 'APC']}, 'URA', [], None),
    ('DRN', 'Colossus', 'warship', 'A dreadnought: heavy plasma torpedoes ahead, plasma cannons to the sides.',
     {'fore': ['HPT', 'HPT'], 'port': ['HPC', 'HPC'], 'star': ['HPC', 'HPC'], 'aft': ['APC', 'APC']}, 'URA',
     ['HPTA', 'HPTA', 'HPTA', 'HPTA'], None),
    ('SDN', 'Leviathan', 'warship', 'A super dreadnought with heavy cannons ahead and astern, rail guns on the flanks.',
     {'fore': ['HPC', 'HPC'], 'aft': ['HPC', 'APC'], 'port': ['HRG', 'HRG'], 'star': ['HRG', 'HRG']}, 'URA',
     ['HRGA', 'HRGA', 'HRGA', 'HRGA'], None),
    ('ECA', 'Hornet', 'carrier', 'An escort carrier: two launchers of light plasma drones.',
     {'fore': ['LPL'], 'aft': ['APG']}, 'URA', [], 'LPD'),
    ('HCA', 'Wasp', 'carrier', 'A heavy carrier with medium fusion drones and anti-missile guns.',
     {'fore': ['MFL'], 'port': ['MFL'], 'star': ['MFL'], 'aft': ['AFC']}, 'URA', [], 'MFD'),
    ('BCA', 'Hive', 'carrier', 'A battle carrier with plasma drone launchers on every side.',
     {'fore': ['MPL', 'MPL'], 'port': ['HPL'], 'star': ['HPL'], 'aft': ['APC', 'APC']}, 'UIA', [], 'MPD'),
    ('LAS', 'Boarder', 'assault', 'A light assault ship: marine pods, a phasor screen and speed.',
     {'fore': ['APG'], 'aft': ['APG']}, 'URA', ['UMP'] * 6, None),
    ('HAS', 'Raider', 'assault', 'A heavy assault ship that carries a large force of marines.',
     {'fore': ['AFC'], 'aft': ['AFC']}, 'URA', ['UMP'] * 10, None),
    ('BAS', 'Kraken', 'assault', 'A battle assault ship: many marines, shields and armor to get them there.',
     {'fore': ['APC', 'APC'], 'aft': ['APC']}, 'URA', ['UMP'] * 14, None),
    ('LWP', 'Watchtower', 'platform', 'A light weapons platform: slow, with cheap guns and armor.',
     {'fore': ['MPC', 'MPC'], 'port': ['MPC'], 'star': ['MPC'], 'aft': ['APG']}, 'URA', [], None),
    ('HWP', 'Stardock', 'platform', 'A heavy weapons platform with heavy cannons in every direction.',
     {'fore': ['HPC', 'HPC', 'HPC'], 'port': ['HPC', 'HPC'], 'star': ['HPC', 'HPC'], 'aft': ['HPC', 'APC']}, 'URA',
     ['UEB', 'UEB'], None),
    ('BWP', 'Citadel', 'platform', 'A battle weapons platform: rail guns and plasma cannons with a deep battery.',
     {'fore': ['HRG', 'HRG', 'HPC'], 'port': ['HRG', 'HPC'], 'star': ['HRG', 'HPC'], 'aft': ['HPC', 'APC', 'APC']}, 'UIA',
     ['HRGA'] * 6 + ['UEB'] * 3, None),
]

# drones: one weapon, a power plant, a shield generator, armor
DRONES = [
    ('LND', 'Spark', 'LPG', 'URA', 1), ('MND', 'Flare', 'MPG', 'URA', 1), ('HND', 'Blaze', 'HPG', 'URA', 1),
    ('LFD', 'Sting', 'LFC', 'URA', 1), ('MFD', 'Barb', 'MFC', 'URA', 1), ('HFD', 'Fang', 'HFC', 'URA', 1),
    ('LPD', 'Shard', 'LPC', 'URA', 1), ('MPD', 'Talon', 'MPC', 'URA', 1), ('HPD', 'Reaper', 'HPC', 'URA', 2),
]


def run():
    lab = DesignLab(os.path.join(ROOT, 'Data'))
    gal = lab.galaxy
    comp_by_abr = {c.abr: cid for cid, c in gal.componentdata.items()}
    weap_by_abr = {w.abr: wid for wid, w in gal.weapondata.items()}
    ship_hull = {h.abr: h for h in gal.shiphulldata.values()}
    drone_hull = {h.abr: h for h in gal.dronehulldata.values()}

    def weapon_slots(abr):
        return gal.weapondata[weap_by_abr[abr]].numComps

    designs = []
    for abr, name, role, text, plan, armor, extras, drone in SHIPS:
        hull = ship_hull[abr]
        n = hull.componentNum
        quads = {q: {'components': [], 'weapons': []} for q in QUADS}
        free = {q: n for q in QUADS}
        for q, weapons in plan.items():
            for w in weapons:
                d = {'type': weap_by_abr[w], 'facing': FACING[q]}
                if drone and w.endswith('L'):
                    d['drone'] = 'stock:' + drone
                quads[q]['weapons'].append(d)
                free[q] -= weapon_slots(w)
        total_free = sum(free.values())
        capital = hull.id in ('8', '9', '10', '11', '12')
        engine, rot = ('CSE', 'CRT') if capital else ('USE', 'URT')
        n_engine = max(1, round(total_free * (0.10 if capital else 0.20)))
        n_rot = max(1, round(total_free * (0.03 if capital else 0.07)))
        n_power = max(1, round(total_free * 0.17))
        items = [engine] * n_engine + [rot] * n_rot + ['UPP'] * n_power + extras
        order = ['aft', 'port', 'star', 'fore']
        i = 0
        for item in items:
            for _ in range(len(order)):
                q = order[i % len(order)]
                i += 1
                if free[q] > 0 and (len(quads[q]['components']) < n):
                    quads[q]['components'].append(comp_by_abr[item])
                    free[q] -= 1
                    break
            else:
                raise SystemExit('%s: no room for %s' % (abr, item))
        for q in QUADS:
            if free[q] > 0:
                quads[q]['components'].append(comp_by_abr['USG'])
                free[q] -= 1
            quads[q]['components'] += [comp_by_abr[armor]] * free[q]
            free[q] = 0
        designs.append({'id': 'stock:' + abr, 'name': name, 'kind': 'ship', 'hull': hull.id, 'role': role,
                        'description': text, 'quads': quads})

    for abr, name, weapon, armor, plants in DRONES:
        hull = drone_hull[abr]
        slots = hull.componentNum - weapon_slots(weapon)
        comps = ['UPP'] * plants + ['USG']
        comps += [armor] * (slots - len(comps))
        designs.append({'id': 'stock:' + abr, 'name': name, 'kind': 'drone', 'hull': hull.id, 'role': 'drone',
                        'description': 'A %s with one %s.' % (hull.name.lower(), gal.weapondata[weap_by_abr[weapon]].name.lower()),
                        'quads': {'fore': {'components': [comp_by_abr[c] for c in comps],
                                           'weapons': [{'type': weap_by_abr[weapon], 'facing': 0}]},
                                  'aft': {'components': [], 'weapons': []}, 'port': {'components': [], 'weapons': []},
                                  'star': {'components': [], 'weapons': []}}})
    # ship designs name their drone by stock id; the checks below treat those ids as present
    for d in designs:
        spec = {'kind': d['kind'], 'name': d['name'], 'hull': d['hull'], 'quads': d['quads']}
        r = lab.check(spec)
        s = r['stats']
        print('%-4s %-10s %-9s %s' % (gal.shiphulldata.get(d['hull'], gal.dronehulldata.get(d['hull'])).abr, d['name'], d['role'],
                                    ('BV %6.1f accel %4.2f rot %5.1f power %5.0f wpower %6.1f sh %5.0f ar %5.0f' % (
                                        s['battle_value'], s['accel'], s['rotation'], s['power'], s['weapon_power'], s['shield'], s['armor']))
                                    if r['ok'] else 'INVALID ' + '; '.join(r['errors'])), '; '.join(r['warnings']) if r['ok'] else '')
        if not r['ok']:
            raise SystemExit(1)
        d['battle_value'] = s['battle_value']
    with open(OUT, 'w') as f:
        json.dump({'version': 1, 'designs': designs}, f, indent=1)
        f.write('\n')
    print('wrote', OUT, len(designs))


if __name__ == '__main__':
    run()
