"""Characterization tests for anw.aw.empire.Empire: credits, diplomacy, designs, research.

Recorded from the Python 2.7 code on empire '1' of a generated 2player-quickstart galaxy.
"""
from __future__ import print_function, division
import pytest

from anw.func import globals as game_globals


class TestCredits(object):
    def test_withdraw_reduces_credits(self, empire):
        empire.CR = 100
        assert empire.withdrawCR(40) == 1
        assert empire.CR == 60

    def test_withdraw_more_than_owned_fails_and_changes_nothing(self, empire):
        empire.CR = 100
        assert empire.withdrawCR(101) == 'not enough credits'
        assert empire.CR == 100

    def test_cannot_withdraw_or_deposit_negative(self, empire):
        empire.CR = 100
        assert empire.withdrawCR(-1) == 'cannot withdraw negative credits'
        assert empire.depositCR(-1) == 'cannot deposit negative credits'
        assert empire.CR == 100

    def test_deposit_adds_credits(self, empire):
        empire.CR = 100
        assert empire.depositCR(25) == 1
        assert empire.CR == 125

    def test_send_credits_holds_them_until_round_end(self, galaxy, empire):
        other = galaxy.empires['2']
        empire.CR, other.CR = 1000, 10
        assert empire.sendCreditsInLieu('2', 300) == 1
        assert empire.CR == 700 and other.CR == 10
        assert empire.creditsInLieu == {'2': 300}
        assert empire.sendMyCredits() == 1
        assert other.CR == 310
        assert empire.creditsInLieu == {}

    def test_send_credits_twice_accumulates(self, empire):
        empire.CR = 1000
        empire.sendCreditsInLieu('2', 100)
        empire.sendCreditsInLieu('2', 50)
        assert empire.creditsInLieu == {'2': 150}

    def test_send_more_than_owned_is_refused(self, empire):
        empire.CR = 10
        assert empire.sendCreditsInLieu('2', 100) == 'not enough credits'
        assert empire.creditsInLieu == {}

    def test_cancel_send_credits_refunds(self, empire):
        empire.CR = 1000
        empire.sendCreditsInLieu('2', 300)
        assert empire.cancelCreditsInLieu('2') == 1
        assert empire.CR == 1000
        assert empire.cancelCreditsInLieu('2') == 'invalid cancel credits order'


class TestDiplomacy(object):
    def test_everyone_starts_at_no_relations(self, galaxy, empire):
        assert sorted(empire.diplomacy) == ['0', '1', '2']
        for other in empire.diplomacy.values():
            assert other.diplomacyID == 2
        assert game_globals.diplomacy[2]['name'] == 'No Relations'

    @pytest.mark.parametrize('current,decreased', [(1, 1), (2, 1), (3, 2), (4, 3), (5, 4), (6, 5)])
    def test_decreased_level(self, empire, current, decreased):
        assert empire.getDecreasedDiplomacy(current) == decreased

    @pytest.mark.parametrize('current,increased', [(1, 2), (2, 3), (3, 4), (4, 5), (5, 6), (6, 6)])
    def test_increased_level_stops_at_alliance(self, empire, current, increased):
        assert empire.getIncreasedDiplomacy(current) == increased

    def test_intent_is_recorded_on_both_empires(self, galaxy, empire):
        other = galaxy.empires['2']
        assert empire.increaseDiplomacy('2') == 1
        assert empire.diplomacy['2'].myIntent == 'increase'
        assert other.diplomacy['1'].empireIntent == 'increase'
        assert empire.decreaseDiplomacy('2') == 1
        assert empire.diplomacy['2'].myIntent == 'decrease'
        assert other.diplomacy['1'].empireIntent == 'decrease'

    def test_unknown_empire_is_an_error_string(self, empire):
        assert empire.increaseDiplomacy('99') == 'empire->increaseDiplomacy error'
        assert empire.decreaseDiplomacy('99') == 'empire->decreaseDiplomacy error'

    def test_levels_allow_or_forbid_fighting_and_moving(self):
        d = game_globals.diplomacy
        assert d[1]['name'] == 'At War' and d[1]['engage'] == 1
        assert d[4]['engage'] == 0 and d[4]['move'] == 0   # Trade Agreement: ships don't fight, can't enter
        assert d[5]['engage'] == 0 and d[5]['move'] == 1   # Mutual Trading Partnership
        assert d[6]['alliance'] == 1 and d[6]['engage'] == 0


class TestShipDesigns(object):
    # hull '1' is a Scout (warship, 4 components). Components: '1' engine, '4' rotation thruster, '7' power plant.
    HULL = '1'
    GOOD = {'fore': ['1', '4', '7'], 'port': [], 'star': [], 'aft': []}

    def test_valid_design(self, empire):
        assert empire.validateShipDesign(self.HULL, self.GOOD, {}) == 1

    def test_design_needs_engine_power_and_thruster(self, empire):
        assert empire.validateShipDesign(self.HULL, {'fore': ['4', '7']}, {}) == \
            'Your Ship Design does not have any Engine components'
        assert empire.validateShipDesign(self.HULL, {'fore': ['1', '4']}, {}) == \
            'Your Ship Design does not have any Power Plant components'
        assert empire.validateShipDesign(self.HULL, {'fore': ['1', '7']}, {}) == \
            'Your Ship Design does not have any Rotational Thruster components'

    def test_too_many_components_for_the_hull(self, empire):
        too_many = {'fore': ['1', '4', '7', '1', '1']}
        assert empire.validateShipDesign(self.HULL, too_many, {}) == \
            'You are attempting to add more components then the max allowed'

    def test_unknown_hull_is_an_error_string(self, empire):
        assert empire.validateShipDesign('999', self.GOOD, {}) == 'empire->validateShipDesign error'

    def test_design_uses_up_a_design_slot(self, empire):
        assert empire.designsLeft == 1
        designs = len(empire.shipDesigns)
        result = empire.genShipDesign('Test', self.HULL, self.GOOD, {})
        new_id, name = result
        assert name == 'SCT%s-Test' % new_id
        assert len(empire.shipDesigns) == designs + 1
        assert empire.designsLeft == 0
        again = empire.genShipDesign('Test2', self.HULL, self.GOOD, {})
        assert again == 'You do not have enough Design Centers to build another Ship Design this Round'

    def test_bypass_ignores_the_design_limit(self, empire):
        empire.designsLeft = 0
        result = empire.genShipDesign('Free', self.HULL, self.GOOD, {}, bypass=1)
        assert isinstance(result, tuple)
        assert empire.designsLeft == 0

    def test_new_design_cost_and_shipyard_need_are_calculated(self, empire):
        new_id, _ = empire.genShipDesign('Test', self.HULL, self.GOOD, {})
        design = empire.shipDesigns[new_id]
        assert design.costCR > 0
        assert design.getSYCRequired() > 0
        assert design.thrust > 0 and design.maxPower > 0


class TestResearch(object):
    def ready_tech(self, empire):
        """An unfinished tech whose prerequisites are done and which still needs at least 100 points."""
        for tech in sorted(empire.techTree.values(), key=lambda t: int(t.id)):
            done = sum(1 for p in tech.preTechs if empire.techTree[p].complete)
            if (not tech.complete and done >= tech.preTechNum
                    and tech.requiredPoints - tech.currentPoints >= 100):
                return tech
        raise AssertionError('no researchable tech found')

    def locked_tech(self, empire):
        for tech in sorted(empire.techTree.values(), key=lambda t: int(t.id)):
            done = sum(1 for p in tech.preTechs if empire.techTree[p].complete)
            if not tech.complete and done < tech.preTechNum:
                return tech
        raise AssertionError('no locked tech found')

    def order(self, empire, tech, value, rnd=6):
        # genTechOrder adds 'id'; validateTechOrder called directly needs it too
        return {'id': '%s-%d' % (tech.id, rnd), 'type': tech.id, 'value': value, 'round': rnd}

    def test_research_points_available(self, empire):
        assert empire.rpAvail == 150 and empire.rpUsed == 0

    def test_tech_order_spends_research_points(self, empire):
        tech = self.ready_tech(empire)
        assert empire.genTechOrder(self.order(empire, tech, 100)) == 1
        assert empire.rpAvail == 50 and empire.rpUsed == 100
        assert '%s-6' % tech.id in empire.techOrders

    def test_second_order_for_same_tech_and_round_adds_to_it(self, empire):
        tech = self.ready_tech(empire)
        empire.genTechOrder(self.order(empire, tech, 60))
        empire.genTechOrder(self.order(empire, tech, 30))
        assert len(empire.techOrders) == 1
        assert empire.techOrders['%s-6' % tech.id].value == '90'
        assert empire.rpAvail == 60

    def test_negative_order_takes_points_back_and_removes_an_emptied_order(self, empire):
        # This is how a research order is cancelled: order the same tech with a negative value.
        tech = self.ready_tech(empire)
        empire.genTechOrder(self.order(empire, tech, 100))
        assert empire.genTechOrder(self.order(empire, tech, -100)) == 1
        assert empire.rpAvail == 150 and empire.rpUsed == 0
        assert empire.techOrders == {}

    def test_cancel_tech_order_deletes_the_order_and_reports_success(self, empire):
        # Fixed: it used to return an undefined name and so always reported an error. It does not
        # refund (processTechOrder only calls it after a negative order already returned the points).
        tech = self.ready_tech(empire)
        empire.genTechOrder(self.order(empire, tech, 100))
        assert empire.cancelTechOrder('%s-6' % tech.id) == 1
        assert empire.techOrders == {}
        assert empire.rpAvail == 50

    def test_cancel_unknown_tech_order_is_an_error_string(self, empire):
        assert empire.cancelTechOrder('nope') == 'empire->cancelTechOrder error'

    def test_tech_order_value_is_never_evaluated_as_code(self, empire):
        tech = self.ready_tech(empire)
        empire.genTechOrder(self.order(empire, tech, 10))
        empire.techOrders['%s-6' % tech.id].value = "__import__('os').getcwd()"
        result = empire.genTechOrder(self.order(empire, tech, 5))
        assert result == 'empire->genTechOrder error'

    def test_cannot_spend_more_than_available(self, empire):
        tech = self.ready_tech(empire)
        result = empire.validateTechOrder(self.order(empire, tech, 151))
        assert result == 'You do not have enough research points left: Req=151, Avail=150'

    def test_cannot_overfund_a_tech(self, empire):
        tech = self.ready_tech(empire)
        empire.rpAvail = 100000
        value = tech.requiredPoints - tech.currentPoints + 1
        assert empire.validateTechOrder(self.order(empire, tech, value)) == \
            'You are placing too much research on this technology'

    def test_cannot_research_a_finished_tech(self, empire):
        done = [t for t in empire.techTree.values() if t.complete][0]
        assert empire.validateTechOrder(self.order(empire, done, 1)) == \
            'You have already researched this technology'

    def test_prerequisites_must_be_finished_first(self, empire):
        tech = self.locked_tech(empire)
        result = empire.validateTechOrder(self.order(empire, tech, 1))
        assert result.startswith('Research:')


class TestRoundData(object):
    def test_empire_dies_without_cities(self, empire):
        empire.cities = 0
        empire.amIDead()
        assert empire.alive == 0

    def test_reset_round_data_recounts_cities(self, galaxy, empire):
        owned = sum(s.cities for s in galaxy.systems.values() if s.myEmpireID == '1')
        empire.cities = 0
        empire.roundComplete = 1
        empire.resetRoundData()
        assert empire.roundComplete == 0
        assert empire.cities == owned
        assert empire.alive == 1

    def test_late_empire_gets_a_delay_point_only_with_more_than_two_players(self, galaxy, empire):
        empire.roundComplete = 0
        empire.addDelay()
        assert empire.delay == 0   # a 2 player game never accrues delay
