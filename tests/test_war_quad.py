"""Characterization tests for anw.war.quad.Quad.takeHit and shield regeneration.

Damage order: shields, then armor, then internal components, then the ship's internal structure
points. Energy and impact hits differ in how shields and armor soak them. Recorded from the
Python 2.7 code. Quads are tested on their own with a stub parent ship.
"""
from __future__ import print_function, division
import pytest

from anw.func import globals as game_globals
from anw.war import quad


class StubShip(object):
    """Just enough of a Ship/ShipDesign for Quad.takeHit."""
    def __init__(self, isp=1000):
        self.currentISP = isp
        self.destroyed = False
        self.experience = []
        self.quads = {}
        self.componentdata = {}
        self.weapondata = {}

    def setExperience(self, amount, enemy):
        self.experience.append(amount)

    def updateAllGUIValues(self):
        pass

    def updateMyGUIValue(self, name, value):
        pass

    def setMyStatus(self):
        pass

    def destroyMe(self):
        self.destroyed = True


class StubComponent(object):
    def __init__(self, hp):
        self.currentHP = hp


def make_quad(shields=0, armor=0, armor_type='', comps=(), isp=1000):
    ship = StubShip(isp)
    q = quad.Quad({'position': 'fore'})
    q.setMyParent(ship)
    q.currentSP = q.maxSP = shields
    q.currentAP = q.maxAP = armor
    q.typeAP = armor_type
    for i, hp in enumerate(comps):
        q.components[str(i + 1)] = StubComponent(hp)
    q.setMyStatus = lambda: None     # components here are stubs
    return q, ship


class TestEnergyHits(object):
    def test_shields_absorb_a_small_hit_completely(self):
        q, ship = make_quad(shields=100, armor=50)
        q.takeHit(30, 'energy', None)
        assert (q.currentSP, q.currentAP) == (70, 50)
        assert ship.experience == [0]

    def test_a_hit_larger_than_shields_carries_over_to_armor(self):
        q, ship = make_quad(shields=20, armor=50)
        q.takeHit(30, 'energy', None)
        assert (q.currentSP, q.currentAP) == (0, 40)

    def test_armor_is_used_up_before_anything_gets_through(self):
        q, ship = make_quad(shields=0, armor=10)
        q.takeHit(30, 'energy', None)
        assert q.currentAP == 0
        assert ship.experience == [20]          # 20 points got past shields and armor
        assert ship.currentISP == 980           # no components, so it hits the ship structure

    def test_reflective_armor_halves_energy_damage(self):
        assert game_globals.reflectiveArmorModifier == 0.5
        q, ship = make_quad(armor=100, armor_type='energy')
        q.takeHit(40, 'energy', None)
        assert q.currentAP == 80                # 40 * 0.5 taken from armor

    def test_reflective_armor_runs_out_after_absorbing_twice_its_points(self):
        q, ship = make_quad(armor=10, armor_type='energy')
        q.takeHit(30, 'energy', None)
        # armor absorbs 10 / 0.5 = 20 points of the hit, 10 get through
        assert q.currentAP == 0
        assert ship.experience == [10]

    def test_impact_armor_does_not_help_against_energy(self):
        q, ship = make_quad(armor=100, armor_type='impact')
        q.takeHit(40, 'energy', None)
        assert q.currentAP == 60


class TestImpactHits(object):
    def test_impact_does_half_damage_to_shields_and_the_other_half_goes_on_to_armor(self):
        q, ship = make_quad(shields=100, armor=100)
        q.takeHit(40, 'impact', None)
        assert q.currentSP == 80                # shields lose half the hit
        assert q.currentAP == 80                # and the other half carries on to the armor

    def test_impact_larger_than_shields_uses_all_of_them_first(self):
        q, ship = make_quad(shields=10, armor=100)
        q.takeHit(40, 'impact', None)
        assert q.currentSP == 0
        assert q.currentAP == 70                # 40 - 10 carried to armor

    def test_impact_armor_halves_impact_damage(self):
        assert game_globals.impactArmorModifier == 0.5
        q, ship = make_quad(armor=100, armor_type='impact')
        q.takeHit(40, 'impact', None)
        assert q.currentAP == 80

    def test_reflective_armor_does_not_help_against_impact(self):
        q, ship = make_quad(armor=100, armor_type='energy')
        q.takeHit(40, 'impact', None)
        assert q.currentAP == 60

    def test_odd_integer_impact_damage_against_shields_is_exactly_half(self):
        # Python 2 did integer division here (`amount/2` with an int amount: 5/2 == 2, so a point of
        # damage vanished). After the Python 3 port an int hit is halved exactly, like a float one.
        # Real damage values are floats, so game results are unchanged.
        q, ship = make_quad(shields=100, armor=100)
        q.takeHit(5, 'impact', None)
        assert q.currentSP == 97.5
        assert q.currentAP == 97.5

    def test_float_impact_damage_against_shields_is_exactly_half(self):
        q, ship = make_quad(shields=100, armor=100)
        q.takeHit(5.0, 'impact', None)
        assert q.currentSP == 97.5
        assert q.currentAP == 97.5


class TestInternalDamage(object):
    def test_damage_past_armor_destroys_components_in_id_order(self):
        q, ship = make_quad(comps=(10, 30))
        q.takeHit(15, 'energy', None)
        assert '1' not in q.components          # 10 hp: destroyed
        assert q.components['2'].currentHP == 25
        assert ship.currentISP == 1000
        assert not ship.destroyed

    def test_component_ids_are_ordered_numerically_not_alphabetically(self):
        ship = StubShip()
        q = quad.Quad({'position': 'fore'})
        q.setMyParent(ship)
        q.setMyStatus = lambda: None
        for cid, hp in (('2', 100), ('10', 100), ('1', 100)):
            q.components[cid] = StubComponent(hp)
        q.takeHit(50, 'energy', None)
        assert q.components['1'].currentHP == 50
        assert q.components['2'].currentHP == 100 and q.components['10'].currentHP == 100

    def test_damage_beyond_all_components_hits_the_ships_structure(self):
        q, ship = make_quad(comps=(10,), isp=100)
        q.takeHit(40, 'energy', None)
        assert q.components == {}
        assert ship.currentISP == 70
        assert not ship.destroyed

    def test_structure_exhausted_destroys_the_ship(self):
        q, ship = make_quad(comps=(), isp=30)
        q.takeHit(40, 'energy', None)
        assert ship.destroyed

    def test_hit_exactly_equal_to_structure_destroys_the_ship(self):
        q, ship = make_quad(isp=40)
        q.takeHit(40, 'energy', None)
        assert ship.destroyed


class TestShieldRegeneration(object):
    def test_regen_adds_kw_times_factor(self):
        q, ship = make_quad(shields=100)
        q.currentSP = 10
        q.regenShields(20, 0.5)
        assert q.currentSP == 20

    def test_regen_never_exceeds_max(self):
        q, ship = make_quad(shields=100)
        q.currentSP = 95
        q.regenShields(50, 1.0)
        assert q.currentSP == 100

    def test_unused_power_is_returned(self):
        q, ship = make_quad(shields=100)
        q.currentSP = 90
        assert q.regenShields(50, 1.0) == 40      # 10 kW needed, 40 left over

    def test_full_shields_use_no_power(self):
        q, ship = make_quad(shields=100)
        assert q.regenShields(50, 1.0) == 50

    def test_all_power_is_used_when_shields_need_more(self):
        q, ship = make_quad(shields=100)
        q.currentSP = 0
        assert q.regenShields(10, 1.0) == 0
        assert q.currentSP == 10


class TestDefenceReset(object):
    def test_reset_defences_refills_shields_and_armor(self):
        q, ship = make_quad(shields=100, armor=50)
        q.takeHit(120, 'energy', None)
        q.resetDefences()
        assert (q.currentSP, q.currentAP) == (100, 50)
