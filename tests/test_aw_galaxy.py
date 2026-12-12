"""Characterization tests for anw.aw.galaxy.Galaxy.

Recorded from the Python 2.7 code on a generated 2player-quickstart galaxy. Empire '1' (human)
owns systems 20, 21, 7, 8, 13 (capital, 'Eccanif') and 14; empire '2' is AI. Neighbors of the
capital are all owned by empire '1'. The neutral empire is '0'.
"""
from __future__ import print_function, division
import pytest

from anw.func import globals as game_globals


class TestInformationHiding(object):
    def test_own_empire_info_is_complete(self, galaxy):
        mine = galaxy.getAllEmpireInfo('1')['1']
        for key in ('CR', 'AL', 'EC', 'IA', 'cities', 'name', 'diplomacy'):
            assert key in mine

    def test_other_empires_show_only_public_fields(self, galaxy):
        theirs = galaxy.getAllEmpireInfo('1')['2']
        assert sorted(theirs) == ['ai', 'alive', 'color1', 'color2', 'id', 'imageFile',
                                  'loggedIn', 'name', 'roundComplete']
        assert 'CR' not in theirs and 'password' not in theirs and 'key' not in theirs

    def test_own_systems_show_resources_other_systems_do_not(self, galaxy):
        info = galaxy.getAllSystemInfo('1')
        assert 'AL' in info['13'] and 'availSYC' in info['13']
        enemy = [s for s in galaxy.systems.values() if s.myEmpireID == '2'][0]
        assert sorted(info[enemy.id]) == ['cities', 'connectedSystems', 'id', 'imageFile',
                                          'intelReport', 'myEmpireID', 'name', 'x', 'y']

    def test_galaxy_info(self, galaxy):
        info = galaxy.getMyInfoAsDict()
        assert info['name'] == 'COSMICA1'
        assert info['currentRound'] == 6
        assert info['version'] == game_globals.currentVersion
        assert info['currentHoursLeft'] == 24

    def test_my_ships_exclude_other_empires_ships(self, galaxy):
        ships = galaxy.getMyShips('1')[0]
        assert all(s['empireID'] == '1' for s in ships.values())

    def test_next_id_is_the_lowest_unused_number(self, galaxy):
        assert galaxy.getNextID({'1': 0, '2': 0, '3': 0}) == '4'
        assert galaxy.getNextID({'1': 0, '7': 0, '12': 0}) == '2'   # fills the first gap
        assert galaxy.getNextID({'2': 0}) == '1'


class TestShipMovement(object):
    @pytest.fixture
    def ship(self, galaxy, capital):
        return capital.addShip(1, '1', '1', addCadet=0)

    def test_move_to_adjacent_system(self, galaxy, capital, ship):
        assert galaxy.moveShips([ship.id], '1', '20') == 1
        assert ship.fromSystem == capital.id
        assert ship.toSystem == '20'

    def test_cannot_move_twice_in_one_turn(self, galaxy, ship):
        galaxy.moveShips([ship.id], '1', '20')
        result = galaxy.moveShips([ship.id], '1', '21')
        assert result == 'Ship %s has already moved' % ship.name

    def test_cancel_move_returns_the_ship_to_its_origin(self, galaxy, capital, ship):
        galaxy.moveShips([ship.id], '1', '20')
        assert galaxy.cancelMoveShips([ship.id], '1') == 1
        assert ship.toSystem == capital.id
        # and it may be moved again
        assert galaxy.moveShips([ship.id], '1', '21') == 1

    def test_cannot_cancel_another_empires_move(self, galaxy, ship):
        galaxy.moveShips([ship.id], '1', '20')
        assert galaxy.cancelMoveShips([ship.id], '2') == 'Cannot move ship if it is not yours'

    def test_cannot_move_another_empires_ship(self, galaxy, ship):
        assert galaxy.moveShips([ship.id], '2', '20') == 'Cannot move ship if it is not yours'

    def test_not_adjacent_and_no_warp_capacity(self, galaxy, ship):
        far = [s for s in galaxy.systems if s not in galaxy.systems[ship.fromSystem].connectedSystems
               and s != ship.fromSystem][0]
        assert galaxy.moveShips([ship.id], '1', far) == 'Not enough Warp Capacity Points to move Ships'

    def test_diplomacy_can_forbid_entry(self, galaxy, ship):
        # Trade Agreement (4) does not allow moving onto the other empire's systems
        enemy_system = [s for s in galaxy.systems.values() if s.myEmpireID == '2'][0]
        galaxy.empires['1'].diplomacy['2'].diplomacyID = 4
        assert galaxy.moveShips([ship.id], '1', enemy_system.id) == \
            'Diplomacy will not allow your ships to move to this system'

    def test_unknown_system_is_an_error_string(self, galaxy, ship):
        assert galaxy.moveShips([ship.id], '1', '9999') == 'galaxy->moveShips error'


class TestTradeRoutes(object):
    def route(self, **kw):
        d = {'fromSystem': '13', 'toSystem': '20', 'type': 'REG', 'AL': 10, 'EC': 0, 'IA': 0}
        d.update(kw)
        return d

    def test_ten_routes_exist_after_generation(self, galaxy):
        assert len(galaxy.tradeRoutes) == 10

    def test_valid_route_is_created_and_takes_resources_from_origin(self, galaxy, capital):
        al = capital.AL
        galaxy.genTradeRoute(self.route(fromSystem='13', toSystem='20', AL=10))
        assert '13-20-REG' in galaxy.tradeRoutes
        assert capital.AL == al - 10

    def test_rules(self, galaxy, capital):
        v = galaxy.validateTradeRoute
        r = self.route
        assert v(dict(r(), id='13-20-REG')) == 1
        assert v(dict(r(AL=-1), id='13-20-REG')) == 'you cannot send negative values in trade'
        assert v(dict(r(AL=0), id='13-20-REG')) == 'no resources are being sent, trade route invalid'
        assert v(dict(r(AL=capital.AL + 1), id='13-20-REG')).endswith(
            'does not have enough resources to setup this trade route')

    def test_systems_must_be_adjacent_or_share_a_warp_gate(self, galaxy):
        far = [s for s in galaxy.systems if s not in galaxy.systems['13'].connectedSystems and s != '13'][0]
        route = dict(self.route(toSystem=far), id='13-%s-REG' % far)
        assert galaxy.validateTradeRoute(route) == 'Systems are not adjacent and have no warp gates between them'

    def test_cancel_route_removes_it(self, galaxy):
        galaxy.genTradeRoute(self.route())
        galaxy.cancelTradeRoute('13-20-REG', galaxy.currentRound)
        assert '13-20-REG' not in galaxy.tradeRoutes


class TestMarket(object):
    def order(self, capital, **kw):
        d = {'system': capital.id, 'type': 'sell', 'value': 'AL', 'min': 5.0, 'max': 10.0, 'amount': 100.0}
        d.update(kw)
        return d

    def test_sell_order_reserves_the_resources(self, galaxy, capital):
        al = capital.AL
        result = galaxy.genMarketOrder(self.order(capital))
        assert isinstance(result, dict)
        assert capital.AL == al - 100
        assert result['round'] == galaxy.currentRound
        assert len(galaxy.marketOrders) == 1

    def test_buy_order_reserves_credits_at_the_max_price(self, galaxy, capital, empire):
        cr = empire.CR
        galaxy.genMarketOrder(self.order(capital, type='buy', value='EC', amount=50.0, max=10.0))
        assert empire.CR == cr - 500

    def test_cannot_sell_more_than_the_system_has(self, galaxy, capital):
        result = galaxy.genMarketOrder(self.order(capital, amount=capital.AL + 1))
        assert result == 'You do not have enough AL to place this SELL order on the market'
        assert galaxy.marketOrders == {}

    def test_cannot_buy_without_credits(self, galaxy, capital, empire):
        empire.CR = 10
        result = galaxy.genMarketOrder(self.order(capital, type='buy', amount=50.0, max=10.0))
        assert result == 'You do not have 500 CR to place this BUY order on the market'

    def test_order_needs_an_amount_and_a_price(self, galaxy, capital):
        msg = 'You must place an order with a min/max and amount > 0'
        assert galaxy.genMarketOrder(self.order(capital, amount=0)) == msg
        assert galaxy.genMarketOrder(self.order(capital, min=0.0, max=0.0)) == msg

    def test_cancel_refunds_a_sell_order(self, galaxy, capital):
        al = capital.AL
        order_id = galaxy.genMarketOrder(self.order(capital))['id']
        assert galaxy.cancelMarketOrder(order_id) == 1
        assert capital.AL == al
        assert galaxy.marketOrders == {}

    def test_cancel_refunds_a_buy_order(self, galaxy, capital, empire):
        cr = empire.CR
        order_id = galaxy.genMarketOrder(self.order(capital, type='buy', amount=50.0, max=10.0))['id']
        galaxy.cancelMarketOrder(order_id)
        assert empire.CR == cr

    def test_matching_orders_trade_at_the_sellers_minimum_price(self, galaxy, capital):
        # Buy orders are recognized by min == 0 and sell orders by max == 0 (processMarketOrders
        # filters on that). The trade happens at the SELLER's min price, and the buyer is
        # refunded the difference between the reserved max price and the price paid.
        enemy = [s for s in galaxy.systems.values() if s.myEmpireID == '2'][0]
        # The buyer's stats record for the current round must exist (the seller side creates it
        # on demand, the buyer side does not). Normal end-of-round processing creates it earlier.
        enemy.myEmpire.genEmpireStat()
        seller_cr, buyer_cr = capital.myEmpire.CR, enemy.myEmpire.CR = capital.myEmpire.CR, 100000.0
        seller_al, buyer_al = capital.AL, enemy.AL
        galaxy.genMarketOrder(self.order(capital, type='sell', min=5.0, max=0.0, amount=100.0))
        galaxy.genMarketOrder(self.order(enemy, type='buy', min=0.0, max=10.0, amount=100.0))
        assert enemy.myEmpire.CR == buyer_cr - 1000    # reserved at max price
        galaxy.processMarketOrders(doGalacticMarket=0)
        assert capital.myEmpire.CR == seller_cr + 500   # 100 units at 5
        assert capital.AL == seller_al - 100
        assert enemy.AL == buyer_al + 100
        assert enemy.myEmpire.CR == buyer_cr - 500      # paid 500, 500 refunded
        assert galaxy.marketOrders == {}                # fully used orders are cleared

    def test_orders_that_do_not_cross_do_not_trade(self, galaxy, capital):
        enemy = [s for s in galaxy.systems.values() if s.myEmpireID == '2'][0]
        enemy.myEmpire.CR = 100000.0
        enemy_al = enemy.AL
        galaxy.genMarketOrder(self.order(capital, type='sell', min=9.0, max=0.0, amount=100.0))
        galaxy.genMarketOrder(self.order(enemy, type='buy', min=0.0, max=5.0, amount=100.0))
        galaxy.processMarketOrders(doGalacticMarket=0)
        assert enemy.AL == enemy_al
        assert len(galaxy.marketOrders) == 2


class TestEndRound(object):
    def test_end_turn_waits_for_all_living_empires(self, galaxy, empire):
        galaxy.empires['2'].roundComplete = 0
        assert galaxy.endEmpireTurn(empire) == 0
        assert empire.roundComplete == 1

    def test_end_turn_reports_when_everyone_is_done(self, galaxy, empire):
        galaxy.empires['2'].roundComplete = 1
        assert galaxy.endEmpireTurn(empire) == 1

    def test_end_round_advances_the_round_and_resets_turns(self, galaxy, empire):
        empire.roundComplete = 1
        galaxy.endRound(doAITurn=0)
        assert galaxy.currentRound == 7
        assert empire.roundComplete == 0
        assert galaxy.currentHoursLeft == 24

    def test_end_round_produces_resources(self, galaxy, capital, empire):
        al, ec, ia = capital.AL, capital.EC, capital.IA
        galaxy.endRound(doAITurn=0)
        assert capital.AL > al
        assert capital.EC >= ec and capital.IA >= ia

    def test_end_round_pays_research_points_each_round(self, galaxy, empire):
        empire.rpAvail = 0
        galaxy.endRound(doAITurn=0)
        assert empire.rpAvail > 0

    def test_end_round_records_stats_and_mail(self, galaxy, empire):
        mail_before = len(empire.mailBox) if hasattr(empire, 'mailBox') else len(empire.mail)
        galaxy.endRound(doAITurn=0)
        mail_after = len(empire.mailBox) if hasattr(empire, 'mailBox') else len(empire.mail)
        assert mail_after > mail_before
        assert str(galaxy.currentRound - 1) in empire.empireStats

    def test_end_round_with_ai_turns_runs(self, galaxy):
        galaxy.endRound(doAITurn=1)
        assert galaxy.currentRound == 7
