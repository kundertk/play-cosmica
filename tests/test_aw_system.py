"""Characterization tests for anw.aw.system.System: resources, industry, cities, shipyards.

Recorded from the Python 2.7 code. The `capital` fixture is empire '1''s capital in a
generated 2player-quickstart galaxy: 40 cities (all used), 18 Basic Alloy Factories (industry
'1', costs CR 1000 and AL 100), 384 shipyard capacity and 400 military capacity.
"""
from __future__ import print_function, division
import pytest

from anw.func import globals as game_globals

ALLOY_FACTORY = '1'


class TestResources(object):
    def test_check_resources_passes_when_affordable(self, capital):
        assert capital.checkResources(1, 1, 1, 1) == 1

    def test_check_resources_reports_what_is_required(self, capital):
        result = capital.checkResources(0, capital.AL + 1, 0, 0)
        assert result.startswith('You Require: (CR:0),(AL:')

    def test_negative_credits_count_as_zero(self, capital, empire):
        empire.CR = -5
        assert capital.checkResources(0, 0, 0, 0) == 1
        assert capital.checkResources(1, 0, 0, 0) != 1

    def test_pay_resources_takes_from_system_and_empire(self, capital, empire):
        cr, al, ec, ia = empire.CR, capital.AL, capital.EC, capital.IA
        e_al, e_ec, e_ia = empire.AL, empire.EC, empire.IA
        assert capital.payResources(100, 10, 20, 30) == 1
        assert empire.CR == cr - 100
        assert (capital.AL, capital.EC, capital.IA) == (al - 10, ec - 20, ia - 30)
        assert (empire.AL, empire.EC, empire.IA) == (e_al - 10, e_ec - 20, e_ia - 30)

    def test_negative_credit_cost_is_a_refund(self, capital, empire):
        cr = empire.CR
        assert capital.payResources(-100, 0, 0, 0) == 1
        assert empire.CR == cr + 100

    def test_paying_more_credits_than_owned_fails_and_takes_nothing(self, capital, empire):
        # Fixed: payResources used to report success (1) without paying anything.
        empire.CR = 50
        al = capital.AL
        assert capital.payResources(100, 10, 0, 0) == 'not enough credits'
        assert empire.CR == 50
        assert capital.AL == al

    def test_modify_resource_changes_system_and_empire(self, capital, empire):
        al, e_al = capital.AL, empire.AL
        capital.modifyResource('AL', 25)
        assert capital.AL == al + 25
        assert empire.AL == e_al + 25


class TestIndustryValidation(object):
    def test_capital_has_no_free_cities(self, capital):
        assert capital.cities - capital.citiesUsed == 0
        result = capital.validateAddIndustry('1', 1, ALLOY_FACTORY)
        assert result.startswith('Not enough Cities to build Basic Alloy Factory')

    def test_cannot_add_for_another_empires_system(self, capital):
        assert capital.validateAddIndustry('2', 1, ALLOY_FACTORY) == \
            'You are trying to add industry on System not owned by you'

    def test_cannot_add_zero_or_negative(self, capital):
        assert capital.validateAddIndustry('1', 0, ALLOY_FACTORY) == 'You cannot add 0 Industry'
        assert capital.validateAddIndustry('1', -1, ALLOY_FACTORY) == 'Cannot add negative amounts'

    def test_unknown_industry_type_is_an_error_string(self, capital):
        assert capital.validateAddIndustry('1', 1, 'nope') == 'system->validateAddIndustry error'

    def test_remove_validation(self, capital):
        assert capital.validateRemoveIndustry('1', 1, ALLOY_FACTORY) == 1
        assert capital.validateRemoveIndustry('1', 18, ALLOY_FACTORY) == 1
        assert capital.validateRemoveIndustry('1', 19, ALLOY_FACTORY).startswith('Not enough Basic Alloy Factory')
        assert capital.validateRemoveIndustry('1', 0, ALLOY_FACTORY) == 'You cannot remove 0 Industry'
        assert capital.validateRemoveIndustry('2', 1, ALLOY_FACTORY) == \
            'You are trying to remove industry on System not owned by you'


class TestIndustryTransactions(object):
    def remove_one(self, system):
        """Remove one factory the way the server does (xmlrpc_removeIndustry): remove, then refund."""
        assert system.validateRemoveIndustry('1', 1, ALLOY_FACTORY) == 1
        assert system.removeIndustry(1, ALLOY_FACTORY) == 1
        assert system.refundForRemoveIndustry(1, ALLOY_FACTORY) == 1

    def test_removing_established_industry_frees_a_city_and_refunds_alloys_but_not_credits(self, capital, empire):
        # CR is only refunded for industry that was added this round (see getCRToRefundToRemoveIndustry)
        cr, al = empire.CR, capital.AL
        self.remove_one(capital)
        assert capital.myIndustry[ALLOY_FACTORY] == 17
        assert capital.citiesUsed == 39
        assert empire.CR == cr
        assert capital.AL == al + 100

    def test_credit_refund_rule(self, capital):
        # refund CR only when the count (after any removal) is not below last round's count (18)
        assert capital.getCRToRefundToRemoveIndustry(1, ALLOY_FACTORY) == 1   # 18 now, 18 before
        capital.removeIndustry(1, ALLOY_FACTORY)
        assert capital.getCRToRefundToRemoveIndustry(1, ALLOY_FACTORY) == 0   # 17 now: established industry
        capital.addIndustry(3, ALLOY_FACTORY)
        assert capital.getCRToRefundToRemoveIndustry(1, ALLOY_FACTORY) == 1   # 20 now: added this round

    def test_can_add_back_after_removing(self, capital):
        self.remove_one(capital)
        assert capital.validateAddIndustry('1', 1, ALLOY_FACTORY) == 1

    def test_credits_are_charged_only_for_new_industry(self, capital):
        # myOldIndustry is last round's count (18). Re-adding what was removed this round is free in CR.
        assert capital.getCRToChargeToAddIndustry(1, ALLOY_FACTORY) == 1   # 18 now, 18 before: all new
        self.remove_one(capital)
        assert capital.getCRToChargeToAddIndustry(1, ALLOY_FACTORY) == 0   # 17 now, 18 before: restoring
        assert capital.getCRToChargeToAddIndustry(2, ALLOY_FACTORY) == 1   # one restored, one new

    def test_pay_for_add_industry_charges_al_but_not_cr_when_restoring(self, capital, empire):
        self.remove_one(capital)
        cr, al, used = empire.CR, capital.AL, capital.citiesUsed
        assert capital.payForAddIndustry(1, ALLOY_FACTORY) == 1
        assert empire.CR == cr          # restoring: no credits
        assert capital.AL == al - 100   # but alloys are always charged
        assert capital.citiesUsed == used + 1

    def test_add_and_remove_industry_change_counts(self, capital):
        assert capital.addIndustry(2, ALLOY_FACTORY) == 1
        assert capital.myIndustry[ALLOY_FACTORY] == 20
        assert capital.removeIndustry(5, ALLOY_FACTORY) == 1
        assert capital.myIndustry[ALLOY_FACTORY] == 15
        assert capital.addIndustry(1, 'nope') == 'system->addIndustry error'

    def test_current_industry_resource_value_sums_costs(self, capital):
        data = capital.myGalaxy.industrydata
        expected = [sum(getattr(data[i], attr) * n for i, n in capital.myIndustry.items())
                    for attr in ('costAL', 'costEC', 'costIA')]
        assert capital.getCurrentIndustryResourceValue() == expected
        assert expected[0] >= 18 * 100  # at least the 18 alloy factories


class TestCities(object):
    def test_add_city_cost_comes_from_globals(self, capital, empire):
        cost = game_globals.addCityResource
        assert capital.validateAddCity() == 1
        cr, al, ec, ia = empire.CR, capital.AL, capital.EC, capital.IA
        assert capital.payForAddCity() == 1
        assert empire.CR == cr - cost['CR']
        assert capital.AL == al - cost['AL']
        assert capital.EC == ec - cost['EC']
        assert capital.IA == ia - cost['IA']

    def test_refund_add_city_restores_the_cost(self, capital, empire):
        cr, al = empire.CR, capital.AL
        capital.payForAddCity()
        capital.refundAddCity()
        assert (empire.CR, capital.AL) == (cr, al)

    def test_cannot_add_city_without_resources(self, capital):
        capital.AL = 0
        assert capital.validateAddCity().startswith('You Require:')

    def test_add_city_increments_cities_and_focus(self, capital):
        cities, focus = capital.cities, list(capital.cityIndustry)
        assert capital.addCity(0) == 'ADD 1 CITY TO:%s' % capital.name
        assert capital.cities == cities + 1
        assert capital.cityIndustry[0] == focus[0] + 1

    def test_city_industry_update_must_keep_total_cities(self, capital):
        assert capital.validateUpdateCityIndustry('1', [capital.cities, 0, 0]) == 1
        assert capital.validateUpdateCityIndustry('1', [capital.cities - 1, 0, 0]).startswith(
            'You are trying to update City Industry where total cities')
        assert capital.validateUpdateCityIndustry('2', [capital.cities, 0, 0]) == \
            'You are trying to update City Industry on System not owned by you'


class TestShipyard(object):
    DESIGN = '1'  # needs 80 shipyard capacity per ship; capital has 384, so 4 ships fit

    def test_shipyard_capacity_limits_ship_count(self, capital):
        assert capital.myEmpire.shipDesigns[self.DESIGN].getSYCRequired() == 80
        assert capital.availSYC - capital.usedSYC == 384
        assert capital.validateAddShip(4, self.DESIGN) == 1
        assert capital.validateAddShip(5, self.DESIGN).startswith('Not have enough Shipyard Capacity')

    def test_cannot_add_zero_ships(self, capital):
        assert capital.validateAddShip(0, self.DESIGN) == 'You cannot add 0 Ships'

    def test_unaffordable_ship_reports_required_resources(self, capital, empire):
        empire.CR = 0
        assert capital.validateAddShip(1, self.DESIGN).startswith('You Require:')

    def test_add_ship_creates_ship_and_captain_in_the_galaxy(self, galaxy, capital):
        ships, captains = len(galaxy.ships), len(galaxy.captains)
        ship = capital.addShip(1, '1', self.DESIGN)
        assert ship.empireID == '1'
        assert ship.fromSystem == ship.toSystem == capital.id
        assert len(galaxy.ships) == ships + 1
        assert len(galaxy.captains) == captains + 1
        assert galaxy.ships[ship.id] is ship
        assert ship.myCaptain is galaxy.captains[ship.captainID]

    def test_add_ship_uses_a_fleet_cadet_for_a_veteran_captain(self, galaxy, capital):
        cadets = capital.fleetCadets
        ship = capital.addShip(1, '1', self.DESIGN, addCadet=1)
        assert capital.fleetCadets == cadets - 1
        assert ship.myCaptain.experience == 100

    def test_add_ship_without_cadet_leaves_a_green_captain(self, galaxy, capital):
        cadets = capital.fleetCadets
        ship = capital.addShip(1, '1', self.DESIGN, addCadet=0)
        assert capital.fleetCadets == cadets
        assert ship.myCaptain.experience == 0

    def test_pay_for_add_ship_charges_design_cost(self, capital, empire):
        design = empire.shipDesigns[self.DESIGN]
        cr, al = empire.CR, capital.AL
        assert capital.payForAddShip(2, self.DESIGN) == 1
        assert empire.CR == cr - 2 * design.costCR
        assert capital.AL == al - 2 * design.costAL


class TestRegiments(object):
    def test_military_capacity_is_100_per_regiment(self, capital):
        assert capital.availMIC - capital.usedMIC == 400
        regiment_type = sorted(capital.myGalaxy.regimentdata)[0]
        assert capital.validateAddRegiment(5, regiment_type).startswith('Not have enough Military Installation Capacity')

    def test_cannot_add_zero_regiments(self, capital):
        regiment_type = sorted(capital.myGalaxy.regimentdata)[0]
        assert capital.validateAddRegiment(0, regiment_type) == 'You cannot add 0 Regiments'


def test_captured_planet_cancels_independent_trade_routes(galaxy):
    from anw.aw.traderoute import TradeRoute

    target = galaxy.getMyCaptialSystem('1')
    other = next(system for system in galaxy.systems.values() if system.id != target.id)
    for regiment in list(galaxy.regiments.values()):
        if regiment.fromSystem == target.id or regiment.toSystem == target.id:
            galaxy.removeRegiment(regiment.id)
    for industry_id in target.myIndustry:
        if galaxy.industrydata[industry_id].abr[1:] == 'MF':
            target.myIndustry[industry_id] = 0
    galaxy.setNewRegiment('2', target.id, '2')
    route_ids = [f'{target.id}-{other.id}-REG-o{suffix}' for suffix in ('one', 'two')]
    for route_id in route_ids:
        route = TradeRoute({'id': route_id, 'fromSystem': target.id, 'toSystem': other.id,
                            'type': 'REG', 'oneTime': 1, 'AL': 0, 'EC': 0, 'IA': 0})
        route.setMyGalaxy(galaxy)
    result = target.processGroundInvasion()
    assert 'taken over' in result
    assert target.myEmpireID == '2'
    assert all(route_id not in galaxy.tradeRoutes for route_id in route_ids)
