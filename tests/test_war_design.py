"""Characterization tests for ship design calculations (anw.war.shipdesign).

Costs, mass, thrust and so on are sums over the hull and components from the CSV rules data
(Data/shiphulldata.csv, componentdata.csv, weapondata.csv). Recorded from the Python 2.7 code.
"""
from __future__ import print_function, division
import pytest

from anw.func import globals as game_globals


@pytest.fixture
def design(empire):
    """A Scout (hull '1') with one engine ('1'), one rotation thruster ('4') and one power plant ('7')."""
    new_id, _ = empire.genShipDesign('T', '1', {'fore': ['1', '4', '7']}, {})
    return empire.shipDesigns[new_id]


@pytest.fixture
def components(galaxy):
    return galaxy.componentdata


@pytest.fixture
def hull(galaxy):
    return galaxy.shiphulldata['1']


class TestSums(object):
    def test_cost_is_hull_plus_components(self, design, hull, components):
        for res in ('CR', 'AL', 'EC', 'IA'):
            expected = getattr(hull, 'cost' + res) + sum(getattr(components[c], 'cost' + res) for c in ('1', '4', '7'))
            assert getattr(design, 'cost' + res) == pytest.approx(expected)

    def test_mass_is_hull_plus_components(self, design, hull, components):
        expected = hull.mass + sum(components[c].mass for c in ('1', '4', '7'))
        assert design.mass == pytest.approx(expected)

    def test_thrust_power_and_battery_come_from_components(self, design, components):
        assert design.thrust == pytest.approx(components['1'].engine)
        assert design.maxPower == pytest.approx(components['7'].power)
        assert design.maxBattery == pytest.approx(sum(components[c].battery for c in ('1', '4', '7')))

    def test_abbreviation_names_the_hull(self, design):
        assert design.abr.startswith('SCT')

    def test_unarmed_design_has_no_weapon_power(self, design):
        assert design.totalWeapPower == 0 and design.totalAMSPower == 0
        assert design.weapFireRate == 0


class TestMotion(object):
    def test_acceleration_is_thrust_over_mass_scaled_by_1000(self, design):
        assert design.accel == pytest.approx(round(min(design.thrust * 1000.0 / design.mass,
                                                       game_globals.maxAccel), 2))

    def test_rotation_is_scaled_by_32000_over_mass(self, design, components):
        raw = components['4'].rotate * 32000.0 / design.mass
        assert design.rotation == pytest.approx(round(min(raw, game_globals.maxRotation), 2))

    def test_acceleration_is_capped(self, design):
        assert design.getAccel(1000.0, 1.0) == game_globals.maxAccel == 5.0

    def test_rotation_is_capped(self, design):
        assert design.getRotation(1000.0, 1.0) == game_globals.maxRotation == 60.0

    def test_acceleration_is_rounded_to_two_places(self, design):
        assert design.getAccel(0.0101, 3.0) == 3.37      # 10.1 / 3 = 3.3666...

    def test_heavier_ship_accelerates_slower(self, design):
        assert design.getAccel(2.0, 1000.0) > design.getAccel(2.0, 2000.0)


class TestCapacityAndValue(object):
    def test_shipyard_capacity_is_8_per_hull_component_slot(self, design, hull):
        assert design.getSYCRequired() == int(hull.componentNum) * 8 == 32

    def test_battle_value_weights_resources_by_city_output(self, design):
        factor_al = game_globals.cityCRGen / game_globals.cityALGen
        factor_ec = game_globals.cityCRGen / game_globals.cityECGen
        factor_ia = game_globals.cityCRGen / game_globals.cityIAGen
        expected = (design.costCR + design.costAL * factor_al + design.costEC * factor_ec
                    + design.costIA * factor_ia) / 1000.0
        assert design.getMyBattleValue() == pytest.approx(expected)
        assert design.getMyBattleValue() > 0

    def test_a_bigger_hull_costs_more(self, empire):
        small = empire.shipDesigns[empire.genShipDesign('S', '1', {'fore': ['1', '4', '7']}, {}, bypass=1)[0]]
        big = empire.shipDesigns[empire.genShipDesign('B', '4', {'fore': ['1', '4', '7']}, {}, bypass=1)[0]]
        assert big.costCR > small.costCR
        assert big.getSYCRequired() > small.getSYCRequired()


class TestRoundTrip(object):
    def test_design_can_be_read_back_and_rebuilt(self, empire, design):
        name, hull_id, comps, weapons = design.getMyDesign()
        assert hull_id == '1'
        assert comps['fore'] == ['1', '4', '7']
        rebuilt_id, _ = empire.genShipDesign('Copy', hull_id, comps, weapons, bypass=1)
        rebuilt = empire.shipDesigns[rebuilt_id]
        assert rebuilt.costCR == design.costCR and rebuilt.mass == design.mass

    def test_existing_designs_are_internally_consistent(self, empire):
        for d in empire.shipDesigns.values():
            assert d.mass > 0 and d.costCR > 0
            assert 0 <= d.accel <= game_globals.maxAccel
            assert d.getSYCRequired() == int(d.myShipHull.componentNum) * 8


class TestUpgradeCost(object):
    def test_same_design_costs_nothing_to_upgrade(self, design):
        assert design.getUpgradeCost(design) == [0, 0, 0, 0, 0]

    def test_different_hulls_cannot_be_upgraded_between(self, empire, design):
        other_id, _ = empire.genShipDesign('O', '4', {'fore': ['1', '4', '7']}, {}, bypass=1)
        assert design.getUpgradeCost(empire.shipDesigns[other_id]) == 'Ship Hulls are different'
