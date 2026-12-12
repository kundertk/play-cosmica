"""Characterization tests for the XML-RPC game server (anw.server.anwserver.COSMICAServer).

The server object is used in-process: the `xmlrpc_*` methods are called directly with the same
arguments the client sends over the wire. Recorded from the Python 2.7 code.

Conventions that tests rely on (and that the web API will have to keep or change on purpose):
  * empire IDs and system IDs are strings
  * almost every method returns 1 / a dict / a string on success and an error STRING on failure
  * argument order differs per method (see the call sites)
"""
from __future__ import print_function, division
import re
import pytest

from anw.func import funcs, globals as game_globals
from anw.server import anwserver
from helpers import to_text


@pytest.fixture
def database(game_cwd):
    """An empty ../Database/COSMICA1 folder (saving a galaxy needs it to exist)."""
    import os
    import shutil
    path = os.path.join('..', 'Database', 'COSMICA1')
    if os.path.exists(path):
        shutil.rmtree(path)
    os.makedirs(path)
    return path


@pytest.fixture
def server(galaxy):
    srv = anwserver.COSMICAServer()
    srv.singleplayer = 1
    srv.galaxies = {galaxy.name: galaxy}
    return srv


def login_key(galaxy_name='COSMICA1', empire_id='1', password='singleplayer', version=None):
    return {'galaxyName': galaxy_name, 'empireID': empire_id, 'galaxyPass': '', 'empirePass': password,
            'ip': '127.0.0.1', 'round': 0, 'version': version or game_globals.currentVersion}


@pytest.fixture
def client(server, galaxy):
    """Log in as empire '1' and return (clientKey dict, decoded login data)."""
    result = server.xmlrpc_login(login_key())
    data = eval(to_text(funcs.decompressString(result)))
    key = login_key()
    key['key'] = galaxy.empires['1'].key
    key['round'] = galaxy.currentRound
    return key, data


class TestLogin(object):
    def test_lists_galaxies(self, server):
        assert server.xmlrpc_getGalaxies() == ['COSMICA1']

    def test_login_returns_compressed_game_state(self, server):
        result = server.xmlrpc_login(login_key())
        data = eval(to_text(funcs.decompressString(result)))
        assert sorted(data) == sorted([
            'allEmpires', 'allSystems', 'droneDesignsDict', 'empireStats', 'marketOrders', 'marketStats',
            'myArmadas', 'myArmies', 'myCaptains', 'myGalaxy', 'myRegiments', 'myShips', 'myTech',
            'otherArmadas', 'otherArmies', 'prices', 'shipBattleDict', 'shipDesignsDict', 'tradeRoutes',
            'warpedArmadas', 'warpedArmies'])
        assert data['myGalaxy']['currentRound'] == 6
        assert sorted(data['allEmpires']) == ['0', '1', '2']
        assert len(data['allSystems']) == 31

    def test_login_creates_a_32_character_hex_session_key(self, server, galaxy):
        assert galaxy.empires['1'].key == ''
        server.xmlrpc_login(login_key())
        assert re.match(r'^[0-9a-f]{32}$', galaxy.empires['1'].key)

    def test_login_marks_empire_logged_in(self, server, galaxy):
        server.xmlrpc_login(login_key())
        assert galaxy.empires['1'].loggedIn == 1
        assert galaxy.empires['1'].ip == '127.0.0.1'

    def test_each_login_gets_a_new_key(self, server, galaxy):
        server.xmlrpc_login(login_key())
        first = galaxy.empires['1'].key
        server.xmlrpc_login(login_key())
        assert re.match(r'^[0-9a-f]{32}$', galaxy.empires['1'].key)
        assert first != galaxy.empires['1'].key

    def test_wrong_client_version_is_rejected(self, server):
        result = server.xmlrpc_login(login_key(version='0.0'))
        assert result == {'error': 'This current game requires client version: 0.22'}

    def test_unknown_empire_is_an_error_not_an_exception(self, server):
        # Fixed: this used to raise KeyError (an XML-RPC fault) from the logging code.
        result = server.xmlrpc_login(login_key(empire_id='99'))
        assert result == {'error': 'Invalid Login: general error'}

    def test_unknown_galaxy_is_an_error_not_an_exception(self, server):
        result = server.xmlrpc_login(login_key(galaxy_name='NOPE'))
        assert result == {'error': 'Invalid Login: general error'}

    def test_login_error_is_always_xml_rpc_serializable(self, server):
        # the old code returned a tuple holding a traceback object, which XML-RPC cannot send
        import xmlrpclib
        for bad in (login_key(empire_id='99'), login_key(galaxy_name='NOPE'), login_key(version='0.0')):
            xmlrpclib.dumps((server.xmlrpc_login(bad),))

    def test_password_is_not_written_to_the_log(self, server, caplog):
        import logging
        with caplog.at_level(logging.CRITICAL):
            server.xmlrpc_login(login_key(password='hunter2-secret'))
        assert 'hunter2-secret' not in caplog.text

    def test_password_is_not_checked_in_single_player(self, server, galaxy):
        galaxy.empires['1'].password = 'secret'
        result = server.xmlrpc_login(login_key(password='wrong'))
        assert not isinstance(result, dict)

    def test_password_is_checked_in_multiplayer(self, server, galaxy):
        server.singleplayer = 0
        galaxy.empires['1'].password = 'secret'
        assert server.xmlrpc_login(login_key(password='wrong')) == \
            {'error': 'Invalid Login: empire password is incorrect'}
        assert not isinstance(server.xmlrpc_login(login_key(password='secret')), dict)

    def test_login_refused_while_round_is_ending(self, server):
        server.endRoundGalaxyFlag.append('COSMICA1')
        assert server.xmlrpc_login(login_key()) == \
            {'error': 'Cannot Login, Galaxy currently ending Round, please wait for email'}

    def test_logout_saves_the_galaxy(self, server, client, database):
        import os
        key, _ = client
        assert server.xmlrpc_logout(key) == 1
        assert os.path.exists(os.path.join(database, 'COSMICA1.anw'))


class TestKeyValidation(object):
    def test_valid_key(self, server, client):
        key, _ = client
        assert server._ValidateKey(key) == 1

    def test_stale_round_returns_19(self, server, client):
        key, _ = client
        key['round'] = 3
        assert server._ValidateKey(key) == 19

    def test_unknown_galaxy_or_empire_is_0(self, server, client):
        key, _ = client
        assert server._ValidateKey(dict(key, galaxyName='NOPE')) == 0
        assert server._ValidateKey(dict(key, empireID='99')) == 0

    def test_rejected_while_round_is_ending(self, server, client):
        key, _ = client
        server.endRoundGalaxyFlag.append('COSMICA1')
        assert server._ValidateKey(key) == 0

    def test_session_key_must_match_the_one_issued_at_login(self, server, client):
        # Fixed (SECURITY): any value used to be accepted.
        key, _ = client
        assert server._ValidateKey(dict(key, key='bogus')) == 0
        assert server._ValidateKey(dict(key, key='')) == 0
        assert server._ValidateKey(dict(key, key=None)) == 0

    def test_key_from_an_earlier_login_stops_working(self, server, client, galaxy):
        key, _ = client
        server.xmlrpc_login(login_key())
        assert server._ValidateKey(key) == 0

    def test_nobody_logged_in_means_no_valid_key(self, server, galaxy):
        assert galaxy.empires['1'].key == ''
        assert server._ValidateKey(dict(login_key(), key='')) == 0
        assert server._ValidateKey(dict(login_key(), key=None)) == 0

    def test_a_request_with_a_bad_key_gets_an_error_string(self, server, client):
        key, _ = client
        result = server.xmlrpc_endEmpireTurn(dict(key, key='bogus'))
        assert result == 'invalid key: cannot endEmpireTurn'

    def test_missing_key_field_is_rejected(self, server, client):
        # Fixed: this used to raise UnboundLocalError from the error handler.
        key, _ = client
        del key['key']
        assert server._ValidateKey(key) == 0

    def test_stale_round_returns_an_error_string(self, server, client):
        key, _ = client
        assert server.xmlrpc_getEmpireUpdate(dict(key, round=1), ['CR']) == 'invalid key: cannot get Empire Update'

    def test_unknown_galaxy_in_a_request_is_an_error_string(self, server, client):
        key, _ = client
        assert server.xmlrpc_getEmpireUpdate(dict(key, galaxyName='NOPE'), ['CR']) == \
            'invalid key: cannot get Empire Update'


class TestReadCalls(object):
    def test_empire_update_returns_requested_attributes(self, server, client, galaxy):
        key, _ = client
        result = server.xmlrpc_getEmpireUpdate(key, ['CR', 'AL'])
        assert result == {'CR': galaxy.empires['1'].CR, 'AL': galaxy.empires['1'].AL}

    def test_galaxy_update_takes_attribute_list_first(self, server, client):
        key, _ = client
        assert server.xmlrpc_getGalaxyUpdate(['currentRound', 'currentHoursLeft'], key) == \
            {'currentRound': 6, 'currentHoursLeft': 24}

    def test_system_update(self, server, client, galaxy):
        key, _ = client
        result = server.xmlrpc_getSystemUpdate(['AL', 'cities'], '13', key)
        assert result == {'AL': galaxy.systems['13'].AL, 'cities': 40}

    def test_mail_update(self, server, client, galaxy):
        key, _ = client
        result = server.xmlrpc_getMailUpdate(key, [])
        assert isinstance(result, dict)

    def test_trade_routes_for_this_empire(self, server, client):
        key, _ = client
        result = server.xmlrpc_getTradeRoutes(key)
        assert isinstance(result, dict)

    def test_market_orders_start_empty(self, server, client):
        key, _ = client
        assert server.xmlrpc_getMarketOrders(key) == {}

    def test_ship_battle_dict(self, server, client):
        # Fixed: it used to reference an undefined name and always return an error.
        key, _ = client
        assert server.xmlrpc_getShipBattleDict(key) == {}

    def test_ask_for_help_returns_a_report(self, server, client):
        key, _ = client
        assert server.xmlrpc_askForHelp(key)


class TestOrders(object):
    def test_remove_then_add_industry(self, server, client, galaxy):
        key, _ = client
        capital = galaxy.systems['13']
        assert server.xmlrpc_removeIndustry(key, '13', 2, '1') == 1
        assert capital.myIndustry['1'] == 16
        assert capital.citiesUsed == 38
        assert server.xmlrpc_addIndustry(key, '13', 1, '1') == 1
        assert capital.myIndustry['1'] == 17

    def test_add_industry_without_free_cities_is_refused(self, server, client):
        key, _ = client
        result = server.xmlrpc_addIndustry(key, '13', 1, '1')
        assert result.startswith('Not enough Cities')

    def test_remove_does_not_refund_credits_for_established_industry(self, server, client, galaxy):
        # The server removes first and refunds second. By then the count is below last round's
        # (myOldIndustry), so CR is not refunded (AL is).
        key, _ = client
        cr, al = galaxy.empires['1'].CR, galaxy.systems['13'].AL
        server.xmlrpc_removeIndustry(key, '13', 1, '1')
        assert galaxy.empires['1'].CR == cr
        assert galaxy.systems['13'].AL == al + 100

    def test_change_city_industry(self, server, client, galaxy):
        key, _ = client
        cities = galaxy.systems['13'].cities
        assert server.xmlrpc_changeCityIndustry(key, '13', [cities - 10, 10, 0]) == 1
        assert galaxy.systems['13'].cityIndustry == [cities - 10, 10, 0]
        bad = server.xmlrpc_changeCityIndustry(key, '13', [1, 1, 1])
        assert bad.startswith('You are trying to update City Industry where total cities')

    def test_ship_build_order_reserves_resources_and_can_be_cancelled(self, server, client, galaxy):
        key, _ = client
        cr = galaxy.empires['1'].CR
        order = {'system': '13', 'round': 6, 'type': 'Add Ship', 'value': '2-1'}
        assert server.xmlrpc_addIndustryOrder(key, order) == 1
        assert len(galaxy.empires['1'].industryOrders) == 1
        assert galaxy.empires['1'].CR < cr
        order_id = list(galaxy.empires['1'].industryOrders)[0]
        assert server.xmlrpc_cancelIndustryOrder(key, order_id) == 1
        assert galaxy.empires['1'].CR == cr
        assert galaxy.empires['1'].industryOrders == {}

    def test_ship_build_order_beyond_shipyard_capacity_is_refused(self, server, client):
        key, _ = client
        order = {'system': '13', 'round': 6, 'type': 'Add Ship', 'value': '5-1'}
        assert server.xmlrpc_addIndustryOrder(key, order).startswith('Not have enough Shipyard Capacity')

    def test_order_for_a_system_you_do_not_own_is_refused(self, server, client, galaxy):
        key, _ = client
        enemy = [s for s in galaxy.systems.values() if s.myEmpireID == '2'][0]
        order = {'system': enemy.id, 'round': 6, 'type': 'Add Ship', 'value': '1-1'}
        assert server.xmlrpc_addIndustryOrder(key, order) == 'Invalid Order, coming from system not owned by Empire'

    def test_tech_order(self, server, client, galaxy):
        key, _ = client
        order = {'type': '110', 'value': 100, 'round': 6}
        assert server.xmlrpc_addTechOrder(key, order) == 1
        assert galaxy.empires['1'].rpAvail == 50
        assert '110-6' in galaxy.empires['1'].techOrders

    def test_tech_order_too_expensive(self, server, client):
        key, _ = client
        order = {'type': '110', 'value': 1000, 'round': 6}
        assert server.xmlrpc_addTechOrder(key, order).startswith('You do not have enough research points')

    def test_trade_route_round_trip(self, server, client, galaxy):
        key, _ = client
        route = {'fromSystem': '13', 'toSystem': '20', 'type': 'REG', 'AL': 10, 'EC': 0, 'IA': 0}
        assert server.xmlrpc_addTradeRoute(key, route) == 1
        assert '13-20-REG' in galaxy.tradeRoutes
        server.xmlrpc_cancelTradeRoute(key, '13-20-REG')
        assert '13-20-REG' not in galaxy.tradeRoutes

    def test_market_order_round_trip(self, server, client, galaxy):
        key, _ = client
        al = galaxy.systems['13'].AL
        order = {'system': '13', 'type': 'sell', 'value': 'AL', 'min': 5.0, 'max': 0.0, 'amount': 100.0}
        result = server.xmlrpc_addMarketOrder(key, order)
        assert result['id'] == '1' and galaxy.systems['13'].AL == al - 100
        assert server.xmlrpc_cancelMarketOrder(key, '1') == 1
        assert galaxy.systems['13'].AL == al

    def test_ship_design_round_trip(self, server, client, galaxy):
        key, _ = client
        design = {'name': 'Test', 'hullID': '1', 'compDict': {'fore': ['1', '4', '7']}, 'weaponDict': {}}
        result = server.xmlrpc_addShipDesign(key, design)
        design_id, name = result
        assert design_id in galaxy.empires['1'].shipDesigns
        assert galaxy.empires['1'].shipDesigns[design_id].obsolete == 0
        assert server.xmlrpc_removeShipDesign(key, design_id) == 1
        # removing only marks the design obsolete
        assert galaxy.empires['1'].shipDesigns[design_id].obsolete == 1

    def test_invalid_ship_design_returns_the_reason(self, server, client):
        key, _ = client
        design = {'name': 'Bad', 'hullID': '1', 'compDict': {'fore': ['4', '7']}, 'weaponDict': {}}
        assert server.xmlrpc_addShipDesign(key, design) == 'Your Ship Design does not have any Engine components'

    def test_move_and_cancel_move_ships(self, server, client, galaxy):
        key, _ = client
        ship = galaxy.systems['13'].addShip(1, '1', '1', addCadet=0)
        assert server.xmlrpc_moveShips(key, [ship.id], '20') == 1
        assert ship.toSystem == '20'
        assert server.xmlrpc_cancelMoveShips(key, [ship.id]) == 1
        assert ship.toSystem == '13'

    def test_diplomacy_intent(self, server, client, galaxy):
        key, _ = client
        assert server.xmlrpc_increaseDiplomacy(key, '2') == 1
        assert galaxy.empires['1'].diplomacy['2'].myIntent == 'increase'
        assert server.xmlrpc_decreaseDiplomacy(key, '2') == 1
        assert galaxy.empires['1'].diplomacy['2'].myIntent == 'decrease'

    def test_send_and_cancel_credits(self, server, client, galaxy):
        key, _ = client
        cr = galaxy.empires['1'].CR
        assert server.xmlrpc_sendCredits(key, '2', 1000) == 1
        assert galaxy.empires['1'].CR == cr - 1000
        assert server.xmlrpc_cancelSendCredits(key, '2') == 1
        assert galaxy.empires['1'].CR == cr

    def test_set_empire_attributes(self, server, client, galaxy):
        key, _ = client
        assert server.xmlrpc_setEmpire(key, {'help': ['Map', 'Tech']}) == 1
        assert galaxy.empires['1'].help == ['Map', 'Tech']

    def test_set_empire_does_not_evaluate_code(self, server, client, galaxy):
        # Fixed (SECURITY): string values for list attributes used to go through eval(), so a client
        # could run arbitrary Python on the server. Now only Python literals are accepted.
        key, _ = client
        assert server.xmlrpc_setEmpire(key, {'help': "['Map']"}) == 1
        assert galaxy.empires['1'].help == ['Map']
        assert server.xmlrpc_setEmpire(key, {'help': '[1 + 1]'}) == 'server->setEmpire error'
        assert server.xmlrpc_setEmpire(key, {'help': "__import__('os').getcwd()"}) == 'server->setEmpire error'
        assert galaxy.empires['1'].help == ['Map']

    def test_set_empire_refuses_attributes_the_client_may_not_change(self, server, client, galaxy):
        # Fixed (SECURITY): any default attribute, including credits and the password, used to be settable.
        key, _ = client
        cr = galaxy.empires['1'].CR
        assert server.xmlrpc_setEmpire(key, {'CR': 1.0e9}) == 'setEmpire: cannot set CR'
        assert server.xmlrpc_setEmpire(key, {'password': 'x', 'ai': 1}) == 'setEmpire: cannot set ai, password'
        assert galaxy.empires['1'].CR == cr
        assert galaxy.empires['1'].password != 'x'

    def test_set_empire_allows_the_settings_the_client_screens_use(self, server, client, galaxy):
        key, _ = client
        values = {'viewIndustry': 0, 'viewMilitary': 0, 'viewResources': 0, 'viewTradeRoutes': 0, 'simulationsLeft': 3}
        assert server.xmlrpc_setEmpire(key, values) == 1
        for name, value in values.items():
            assert getattr(galaxy.empires['1'], name) == value

    def test_captain_rename(self, server, client, galaxy):
        key, _ = client
        ship = galaxy.systems['13'].addShip(1, '1', '1', addCadet=0)
        assert server.xmlrpc_setCaptainName(key, ship.captainID, 'Captain Test') == 1
        assert galaxy.captains[ship.captainID].name == 'Captain Test'
        other = galaxy.systems['13'].addShip(1, '1', '1', addCadet=0)
        assert server.xmlrpc_setCaptainName(key, other.captainID, 'Captain Test').startswith(
            'Another captain already has the name')


class TestEndOfTurn(object):
    def test_end_turn_marks_the_empire_done(self, server, client, galaxy):
        key, _ = client
        galaxy.empires['2'].roundComplete = 0
        server.singleplayer = 1
        assert server.xmlrpc_endEmpireTurn(key) == 0
        assert galaxy.empires['1'].roundComplete == 1

    def test_end_turn_returns_2_when_everyone_is_done(self, server, client, galaxy):
        key, _ = client
        galaxy.empires['2'].roundComplete = 1
        assert server.xmlrpc_endEmpireTurn(key) == 2

    def test_end_turn_with_a_stale_round_returns_19(self, server, client):
        key, _ = client
        key['round'] = 2
        assert server.xmlrpc_endEmpireTurn(key) == 19

    def test_end_round_works_when_the_accounts_server_is_unreachable(self, server, client, galaxy, monkeypatch,
                                                                       database):
        # Fixed: xmlrpc_endRound used to call end_round() on the remote accounts server unguarded,
        # so an unreachable server stopped the round from ending. Now it is best effort.
        key, _ = client
        server.singleplayer = 0   # the notification is skipped entirely in single player

        class Unreachable(object):
            def __init__(self, address):
                pass

            def __getattr__(self, name):
                def call(*args):
                    raise IOError('Name or service not known')
                return call

        monkeypatch.setattr(anwserver, 'ServerProxy', Unreachable)
        server.xmlrpc_endRound(key)
        assert galaxy.currentRound == 7

    def test_end_round_does_not_contact_the_accounts_server_in_single_player(self, server, client, galaxy,
                                                                              monkeypatch, database):
        key, _ = client
        calls = []

        class Recording(object):
            def __init__(self, address):
                pass

            def __getattr__(self, name):
                return lambda *args: calls.append(name)

        monkeypatch.setattr(anwserver, 'ServerProxy', Recording)
        server.xmlrpc_endRound(key)
        assert calls == []

    def test_end_round_tells_the_accounts_server_in_multiplayer(self, server, client, galaxy, monkeypatch, database):
        key, _ = client
        server.singleplayer = 0
        calls = []

        class Recording(object):
            def __init__(self, address):
                pass

            def __getattr__(self, name):
                return lambda *args: calls.append((name, args))

        monkeypatch.setattr(anwserver, 'ServerProxy', Recording)
        server.xmlrpc_endRound(key)
        assert calls == [('end_round', ('COSMICA1', 7))]

    def test_end_round_saves_the_galaxy(self, server, client, galaxy, database):
        import os
        key, _ = client
        server.xmlrpc_endRound(key)
        assert galaxy.currentRound == 7
        assert os.path.exists(os.path.join(database, 'COSMICA1.anw'))


class TestAdmin(object):
    def test_no_admin_key_means_admin_calls_are_denied(self, server):
        # Fixed (SECURITY): the unset admin key used to be the literal string 'will be filled in by main',
        # which anyone could send. Now an unset key denies everything, even an empty password.
        assert game_globals.adminaccess == ''
        for password in ('', 'will be filled in by main', None):
            admin = {'adminPassword': password, 'galaxyName': 'COSMICA1'}
            assert server.xmlrpc_getUserInformation(admin) is False
            assert server.xmlrpc_vacationMode(admin, '1', 1) is False

    def test_wrong_admin_password_is_denied(self, server):
        admin = {'adminPassword': 'nope', 'galaxyName': 'COSMICA1'}
        assert server.xmlrpc_getUserInformation(admin) is False
        assert server.xmlrpc_forceSave(admin) == 'server->forceSave Permission Denied'
        assert server.xmlrpc_forceEndRound(admin) == 'server->ForceEndRound Permission Denied'
        assert server.xmlrpc_vacationMode(admin, '1', 1) is False

    def test_user_information_lists_real_empires(self, server, monkeypatch):
        monkeypatch.setattr(game_globals, 'adminaccess', 'letmein')
        info = server.xmlrpc_getUserInformation({'adminPassword': 'letmein', 'galaxyName': 'COSMICA1'})
        assert sorted(info) == ['1', '2']
        assert sorted(info['1']) == ['AL', 'CR', 'EC', 'IA', 'ai', 'alive', 'empireName', 'id',
                                      'loggedIn', 'roundComplete', 'username']

    def test_vacation_mode_hands_the_empire_to_the_ai(self, server, galaxy, monkeypatch):
        monkeypatch.setattr(game_globals, 'adminaccess', 'letmein')
        admin = {'adminPassword': 'letmein', 'galaxyName': 'COSMICA1'}
        assert server.xmlrpc_vacationMode(admin, '1', 1) is True
        assert galaxy.empires['1'].ai == 1
        server.xmlrpc_vacationMode(admin, '1', 0)
        assert galaxy.empires['1'].ai == 0

    def test_force_save_writes_galaxy_files(self, server, database, monkeypatch):
        import os
        monkeypatch.setattr(game_globals, 'adminaccess', 'letmein')
        server.xmlrpc_forceSave({'adminPassword': 'letmein', 'galaxyName': 'COSMICA1'})
        assert os.path.exists(os.path.join(database, 'COSMICA1.anw'))
