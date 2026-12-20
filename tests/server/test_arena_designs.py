"""The design lab, the stock designs and the player's design library (Arena)."""
import json
import os

import pytest

from arena_helpers import blank_quads
from server_helpers import API

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


@pytest.fixture(scope='module')
def lab():
    from cosmica_server.arena_lab import get_lab
    return get_lab(os.path.join(ROOT, 'Data'))


def ship(hull, **quads):
    return {'kind': 'ship', 'name': 'Test', 'hull': hull, 'quads': blank_quads(**quads)}


def comps(*ids):
    return {'components': list(ids), 'weapons': []}


# component and weapon ids (Data/componentdata.csv, Data/weapondata.csv)
USE, URT, UPP, USG, URA, UIA, UMP = '3', '6', '9', '27', '30', '33', '24'
HPC, APG, LPG, HPL = '11', '4', '1', '51'


def basic(extra_fore=None, hull='4'):
    """A small valid warship: an engine, a thruster and a power plant, and a light weapon."""
    fore = extra_fore or {'components': [USE, URT, UPP, USG], 'weapons': [{'type': LPG, 'facing': 0}]}
    return ship(hull, fore=fore)


class TestStockDesigns:
    def test_there_is_one_stock_design_per_hull(self, lab):
        data = json.load(open(os.path.join(ROOT, 'Data', 'arena_designs.json')))['designs']
        ships = sorted(d['hull'] for d in data if d['kind'] == 'ship')
        drones = sorted(d['hull'] for d in data if d['kind'] == 'drone')
        assert ships == sorted(lab.galaxy.shiphulldata)
        assert drones == sorted(lab.galaxy.dronehulldata)
        assert (len(ships), len(drones)) == (21, 9)
        assert len({d['id'] for d in data}) == 30

    def test_every_stock_design_is_valid_and_priced(self, lab):
        from cosmica_server.arena_stock import StockDesigns
        stock = StockDesigns(os.path.join(ROOT, 'Data'), lab)             # raises for an invalid design
        for d in stock.all():
            assert d['stats']['battle_value'] > 0, d['id']
        # a carrier's launchers name stock drones that exist
        for d in stock.all():
            for q in d['spec']['quads'].values():
                for w in q['weapons']:
                    if w['drone']:
                        assert stock.get(w['drone'])['kind'] == 'drone'

    def test_the_stock_designs_cost_what_the_game_says(self, lab):
        """The Battle Value is `ShipDesign.getMyBattleValue` of the design built the way the galaxy game builds it."""
        from cosmica_server.arena_stock import StockDesigns
        stock = StockDesigns(os.path.join(ROOT, 'Data'), lab)
        sdn = stock.get('stock:SDN')
        weapons = {}
        comp_dict = {}
        for quad, q in sdn['spec']['quads'].items():
            names = list(q['components'])
            for n, w in enumerate(q['weapons'], start=1):
                names += ['W%d' % n] * lab.weapon_slots(w['type'])
                weapons['%s-%d' % (quad, n)] = {'id': str(n), 'type': w['type'], 'facing': w['facing']}
            comp_dict[quad] = names
        made = lab.empire.genShipDesign('x', sdn['spec']['hull'], comp_dict, weapons, 1)
        assert isinstance(made, tuple)
        design = lab.empire.shipDesigns.pop(made[0])
        assert round(design.getMyBattleValue(), 1) == sdn['stats']['battle_value']


class TestLabRules:
    def test_a_valid_design_is_accepted_with_numbers(self, lab):
        r = lab.check(basic())
        assert r['ok'], r['errors']
        assert r['stats']['battle_value'] > 0 and r['stats']['power'] == 200

    def test_a_design_needs_an_engine_a_power_plant_and_a_thruster(self, lab):
        for missing in (USE, URT, UPP):
            parts = [c for c in (USE, URT, UPP) if c != missing]
            r = lab.check(ship('4', fore=comps(*parts)))
            assert not r['ok'] and r['errors'], missing

    def test_a_quadrant_cannot_hold_more_than_the_hull_has_slots(self, lab):
        r = lab.check(ship('1', fore=comps(*([URA] * 5))))                # a scout has 4 slots per quadrant
        assert not r['ok'] and 'slots' in r['errors'][0]

    def test_starboard_quadrant_is_named_in_validation(self, lab):
        result = lab.check(ship('1', star=comps(*([URA] * 5))))
        assert any('starboard quadrant' in error for error in result['errors'])

    def test_weapons_use_their_slots(self, lab):
        # a heavy plasma cannon takes 8 slots; a heavy corvette quadrant has 10
        assert lab.check(basic({'components': [USE, URT], 'weapons': [{'type': HPC, 'facing': 0}]}))['ok'] is False   # no power plant
        ok = ship('4', fore={'components': [USE, URT], 'weapons': [{'type': HPC, 'facing': 0}]}, aft=comps(UPP))
        assert lab.check(ok)['ok']
        too_many = ship('4', fore={'components': [USE, URT, UPP], 'weapons': [{'type': HPC, 'facing': 0}]})
        assert not lab.check(too_many)['ok']

    def test_energy_and_impact_armor_cannot_share_a_quadrant(self, lab):
        r = lab.check(ship('4', fore=comps(USE, URT, UPP, URA, UIA)))
        assert not r['ok'] and 'armor' in ' '.join(r['errors'])

    def test_a_quadrant_has_as_many_weapons_as_the_hull_has_hard_points(self, lab):
        # an interceptor has one hard point per quadrant
        two = {'components': [USE, URT], 'weapons': [{'type': LPG, 'facing': 0}, {'type': LPG, 'facing': 0}]}
        r = lab.check(ship('2', fore=two, aft=comps(UPP)))
        assert not r['ok'] and 'hard point' in ' '.join(r['errors'])

    def test_hull_functions_limit_components_and_weapons(self, lab):
        # a platform cannot carry capital engines; a warship cannot launch drones; an assault ship cannot fire big guns
        assert not lab.check(ship('19', fore=comps('68', URT, UPP)))['ok']
        launcher = ship('4', fore={'components': [USE, URT, UPP], 'weapons': [{'type': HPL, 'facing': 0, 'drone': 'stock:LND'}]})
        assert not lab.check(launcher)['ok']
        assert not lab.check(ship('16', fore={'components': [USE, URT, UPP], 'weapons': [{'type': HPC, 'facing': 0}]}))['ok']

    def test_a_launcher_needs_a_drone_and_other_weapons_may_not_have_one(self, lab):
        carrier = ship('14', fore={'components': [USE, URT, UPP], 'weapons': [{'type': HPL, 'facing': 0}]})
        assert not lab.check(carrier)['ok']
        gun = ship('4', fore={'components': [USE, URT, UPP], 'weapons': [{'type': LPG, 'facing': 0, 'drone': 'x'}]})
        assert not lab.check(gun)['ok']

    def test_unknown_things_are_refused_not_crashed(self, lab):
        assert not lab.check(ship('999'))['ok']
        assert not lab.check(ship('4', fore=comps('9999')))['ok']
        assert not lab.check(ship('4', fore={'components': [], 'weapons': [{'type': '999', 'facing': 0}]}))['ok']
        assert not lab.check(ship('4', fore=comps('64')))['ok']              # the weapon filler is not a component
        assert not lab.check({'kind': 'drone', 'name': 'd', 'hull': '4', 'quads': blank_quads()})['ok']   # a ship hull as a drone

    def test_a_drone_has_a_fore_quadrant_only(self, lab):
        quads = blank_quads(fore={'components': [UPP], 'weapons': [{'type': LPG, 'facing': 0}]}, aft=comps(URA))
        assert not lab.check({'kind': 'drone', 'name': 'd', 'hull': '101', 'quads': quads})['ok']
        quads['aft'] = comps()
        assert lab.check({'kind': 'drone', 'name': 'd', 'hull': '101', 'quads': quads})['ok']

    def test_missing_ammunition_is_a_warning(self, lab):
        mrg = '31'
        r = lab.check(ship('4', fore={'components': [USE, URT, UPP], 'weapons': [{'type': mrg, 'facing': 0}]}))
        assert r['ok'] and any('ammunition' in w for w in r['warnings'])
        r = lab.check(ship('4', fore={'components': [USE, URT], 'weapons': [{'type': mrg, 'facing': 0}]}, aft=comps(UPP, '52')))
        assert r['ok'] and not r['warnings']

    def test_the_battle_value_adds_up_as_the_game_prices_it(self, lab):
        small = lab.check(ship('1', fore=comps(USE, URT, UPP, USG)))['stats']['battle_value']
        bigger = lab.check(ship('1', fore=comps(USE, URT, UPP, USG), aft=comps(URA, URA, URA, URA)))['stats']['battle_value']
        assert bigger > small
        # the hull alone: costs in credits, alloys (x10 at city rates), energy (x20), arrays (x40), in thousands
        hull = lab.galaxy.shiphulldata['1']
        hull_value = (hull.costCR + hull.costAL * 10 + hull.costEC * 20 + hull.costIA * 40) / 1000.0
        assert small > hull_value

    def test_checking_does_not_leave_designs_in_the_lab(self, lab):
        before = (len(lab.empire.shipDesigns), len(lab.empire.droneDesigns))
        lab.check(basic())
        lab.check(ship('4'))
        assert (len(lab.empire.shipDesigns), len(lab.empire.droneDesigns)) == before


class TestLibraryApi:
    def spec(self, name='Mine', **kw):
        body = dict(basic(), name=name)
        body.update(kw)
        return body

    def test_stock_designs_are_listed_for_everyone(self, server):
        c = server.admin()
        designs = c.get(API + '/designs').json()
        stock = [d for d in designs if d['stock']]
        assert len(stock) == 30 and all(d['ok'] for d in stock)
        assert next(d for d in stock if d['id'] == 'stock:SDN')['battle_value'] > 200

    def test_create_read_update_delete(self, server):
        c = server.admin()
        r = c.post(API + '/designs', json=self.spec('Scout'))
        assert r.status_code == 201, r.text
        design = r.json()
        assert design['stock'] is False and design['ok'] and design['stats']['battle_value'] == design['battle_value']
        assert c.get(API + '/designs/%s' % design['id']).json()['name'] == 'Scout'
        r = c.put(API + '/designs/%s' % design['id'], json=self.spec('Renamed'))
        assert r.status_code == 200 and r.json()['name'] == 'Renamed'
        assert [d['name'] for d in c.get(API + '/designs').json() if not d['stock']] == ['Renamed']
        assert c.delete(API + '/designs/%s' % design['id']).status_code == 204
        assert c.get(API + '/designs/%s' % design['id']).status_code == 404

    def test_the_server_validates_every_save(self, server):
        c = server.admin()
        bad = self.spec(quads=blank_quads())                                   # no engine, power plant or thruster
        r = c.post(API + '/designs', json=bad)
        assert r.status_code == 422 and r.json()['error']['code'] == 'invalid_design'
        assert c.post(API + '/designs', json=dict(self.spec(), hull='999')).status_code == 422
        assert c.post(API + '/designs', json=dict(self.spec(), name='')).status_code == 422
        assert c.get(API + '/designs').json() == c.get(API + '/designs').json()
        assert [d for d in c.get(API + '/designs').json() if not d['stock']] == []

    def test_check_prices_without_saving(self, server):
        c = server.admin()
        r = c.post(API + '/designs/check', json=self.spec())
        assert r.status_code == 200 and r.json()['ok'] and r.json()['stats']['battle_value'] > 0
        r = c.post(API + '/designs/check', json=self.spec(quads=blank_quads()))
        assert r.json()['ok'] is False and r.json()['errors']
        assert [d for d in c.get(API + '/designs').json() if not d['stock']] == []

    def test_stock_designs_cannot_be_changed_or_deleted_but_can_be_copied(self, server):
        c = server.admin()
        assert c.put(API + '/designs/stock:SDN', json=self.spec()).status_code == 403
        assert c.delete(API + '/designs/stock:SDN').status_code == 403
        r = c.post(API + '/designs/stock:SDN/duplicate')
        assert r.status_code == 201 and r.json()['name'] == 'Copy of Leviathan' and not r.json()['stock']
        assert r.json()['battle_value'] == c.get(API + '/designs/stock:SDN').json()['battle_value']

    def test_other_players_cannot_see_edit_or_delete_your_designs(self, server):
        admin = server.admin()
        game = server.create_game(admin)
        other = server.player(game['code'], 1)
        mine = admin.post(API + '/designs', json=self.spec()).json()
        for call in (lambda: other.get(API + '/designs/%s' % mine['id']), lambda: other.put(API + '/designs/%s' % mine['id'], json=self.spec()),
                     lambda: other.delete(API + '/designs/%s' % mine['id']), lambda: other.post(API + '/designs/%s/duplicate' % mine['id'])):
            assert call().status_code == 404
        assert [d for d in other.get(API + '/designs').json() if not d['stock']] == []
        assert admin.get(API + '/designs/%s' % mine['id']).status_code == 200

    def test_you_must_be_signed_in(self, server):
        anon = server.browser()
        assert anon.get(API + '/designs').status_code == 401
        assert anon.get(API + '/arena/catalog').status_code == 401

    def test_a_ship_cannot_become_a_drone(self, server):
        c = server.admin()
        d = c.post(API + '/designs', json=self.spec()).json()
        r = c.put(API + '/designs/%s' % d['id'], json=dict(self.spec(), kind='drone', hull='101'))
        assert r.status_code == 400

    def test_a_launcher_uses_a_stock_or_own_drone_design(self, server):
        c = server.admin()
        launcher = lambda drone: {'kind': 'ship', 'name': 'Carrier', 'hull': '14',
                                  'quads': blank_quads(fore={'components': [USE, URT, UPP], 'weapons': [{'type': HPL, 'facing': 0, 'drone': drone}]})}
        assert c.post(API + '/designs', json=launcher('stock:LND')).status_code == 201
        assert c.post(API + '/designs', json=launcher('stock:SDN')).status_code == 422          # a ship, not a drone
        assert c.post(API + '/designs', json=launcher('nope')).status_code == 422
        drone = c.post(API + '/designs/stock:LND/duplicate').json()
        own = c.post(API + '/designs', json=launcher(drone['id']))
        assert own.status_code == 201
        # the drone design cannot be deleted while a launcher uses it
        r = c.delete(API + '/designs/%s' % drone['id'])
        assert r.status_code == 409 and r.json()['error']['code'] == 'design_in_use'
        # somebody else's drone design is not usable
        other = server.browser()
        other.post(API + '/auth/register', json={'email': 'o@example.com', 'nickname': 'Other', 'password': 'correct horse battery',
                                                 'code': c.post(API + '/admin/games', json={'name': 'g', 'kind': 'arena', 'max_players': 2}).json()['code']})
        assert other.post(API + '/designs', json=launcher(drone['id'])).status_code == 422

    def test_the_library_has_a_limit(self, server):
        from cosmica_server import arena
        c = server.admin()
        old = arena.MAX_LIBRARY
        arena.MAX_LIBRARY = 3
        try:
            for i in range(3):
                assert c.post(API + '/designs', json=self.spec('d%d' % i)).status_code == 201
            assert c.post(API + '/designs', json=self.spec('one too many')).status_code == 409
        finally:
            arena.MAX_LIBRARY = old

    def test_the_catalogue_lists_hulls_components_and_weapons(self, server):
        cat = server.admin().get(API + '/arena/catalog').json()
        assert len(cat['ship_hulls']) == 21 and len(cat['drone_hulls']) == 9 and len(cat['weapons']) == 51
        assert all(c['id'] != '64' for c in cat['components'])
        sdn = next(h for h in cat['ship_hulls'] if h['abr'] == 'SDN')
        assert sdn['slots'] == 28 and len(sdn['hard_points']['fore']) == 7


class TestExportImport:
    def make_carrier(self, c):
        drone = c.post(API + '/designs/stock:LND/duplicate').json()
        launcher = {'kind': 'ship', 'name': 'Carrier', 'hull': '14',
                    'quads': blank_quads(fore={'components': [USE, URT, UPP], 'weapons': [{'type': HPL, 'facing': 0, 'drone': drone['id']}]})}
        return drone, c.post(API + '/designs', json=launcher).json()

    def test_export_then_import_makes_equal_designs_for_somebody_else(self, server):
        admin = server.admin()
        drone, carrier = self.make_carrier(admin)
        plain = admin.post(API + '/designs', json=dict(basic(), name='Plain')).json()
        data = admin.get(API + '/designs/export').json()
        assert data['format'] == 'cosmica-designs' and data['version'] == 1
        assert {d['name'] for d in data['designs']} == {'Copy of Spark', 'Carrier', 'Plain'}
        assert 'email' not in json.dumps(data) and drone['id'] not in json.dumps(data)      # no ids of this server
        game = server.create_game(admin)
        other = server.player(game['code'], 1)
        r = other.post(API + '/designs/import', json=data)
        assert r.status_code == 201, r.text
        mine = [d for d in other.get(API + '/designs').json() if not d['stock']]
        assert len(mine) == 3 and all(d['ok'] for d in mine)
        new_carrier = next(d for d in mine if d['name'] == 'Carrier')
        new_drone = next(d for d in mine if d['name'] == 'Copy of Spark')
        assert new_carrier['quads']['fore']['weapons'][0]['drone'] == new_drone['id']
        assert new_carrier['battle_value'] == carrier['battle_value']

    def test_export_can_pick_designs_and_brings_their_drones(self, server):
        admin = server.admin()
        drone, carrier = self.make_carrier(admin)
        admin.post(API + '/designs', json=dict(basic(), name='Plain'))
        data = admin.get(API + '/designs/export', params={'ids': [carrier['id']]}).json()
        assert {d['name'] for d in data['designs']} == {'Carrier', 'Copy of Spark'}
        assert admin.get(API + '/designs/export', params={'ids': ['nope']}).status_code == 404

    def test_one_bad_design_rejects_the_whole_file_and_says_why(self, server):
        c = server.admin()
        good = dict(basic(), name='Good', key='a')
        bad = dict(basic(), name='Bad', key='b', hull='999')
        r = c.post(API + '/designs/import', json={'format': 'cosmica-designs', 'version': 1, 'designs': [good, bad]})
        assert r.status_code == 422 and 'Bad' in r.json()['error']['message']
        assert [d for d in c.get(API + '/designs').json() if not d['stock']] == []

    def test_imports_are_checked_for_shape_keys_and_missing_drones(self, server):
        c = server.admin()
        wrap = lambda designs: {'format': 'cosmica-designs', 'version': 1, 'designs': designs}
        assert c.post(API + '/designs/import', json={'format': 'other', 'version': 1, 'designs': []}).status_code == 422
        assert c.post(API + '/designs/import', json={'format': 'cosmica-designs', 'version': 2, 'designs': []}).status_code == 422
        assert c.post(API + '/designs/import', json=wrap([dict(basic(), name='x')])).status_code == 422             # no key
        assert c.post(API + '/designs/import', json=wrap([dict(basic(), name='x', key='a'), dict(basic(), name='y', key='a')])).status_code == 422
        assert c.post(API + '/designs/import', json=wrap([dict(basic(), name='x', key='a', nonsense=1)])).status_code == 422
        carrier = {'kind': 'ship', 'name': 'C', 'hull': '14', 'key': 'a',
                   'quads': blank_quads(fore={'components': [USE, URT, UPP], 'weapons': [{'type': HPL, 'facing': 0, 'drone': 'ghost'}]})}
        r = c.post(API + '/designs/import', json=wrap([carrier]))
        assert r.status_code == 422 and 'ghost' in r.json()['error']['message']
        assert [d for d in c.get(API + '/designs').json() if not d['stock']] == []
        assert c.post(API + '/designs/import', json=wrap([dict(carrier, quads=blank_quads(fore={'components': [USE, URT, UPP], 'weapons': [{'type': HPL, 'facing': 0, 'drone': 'stock:LND'}]}))])).status_code == 201

    def test_an_import_may_not_pass_the_library_limit(self, server):
        from cosmica_server import arena
        c = server.admin()
        old = arena.MAX_LIBRARY
        arena.MAX_LIBRARY = 2
        try:
            designs = [dict(basic(), name='d%d' % i, key='k%d' % i) for i in range(3)]
            assert c.post(API + '/designs/import', json={'format': 'cosmica-designs', 'version': 1, 'designs': designs}).status_code == 409
        finally:
            arena.MAX_LIBRARY = old
