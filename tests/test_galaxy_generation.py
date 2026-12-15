"""Characterization tests for galaxy generation from the .map files in Data/.

Expected counts were recorded from the Python 2.7 code. Generation is slow (seconds per
map), so only the small maps are generated here and each galaxy is built once per module.
Note: `4player-star.map` took 206 seconds in the recording run (the others took 1 to 40 s),
so it is left out on purpose.
"""
from __future__ import print_function, division
import os
import pytest

from anw.admin import generate
from conftest import DATA_DIR

# map -> (empires including neutral '0', systems, round after generation)
EXPECTED = {
    '1player-triangle.map': (2, 34, 6),
    '2player-quickstart.map': (3, 31, 6),
    '3player-triangle.map': (4, 34, 6),
    '4player-quickstart.map': (5, 29, 6),
}


@pytest.fixture(scope='module', params=sorted(EXPECTED))
def galaxy(request, tmp_path_factory):
    """Generate a single player galaxy.

    The game code expects to run from a sibling of Data/ (galaxy.py reads
    '<cwd>/../Data/captain_names.txt') and genGalaxy writes client.data and logs into the
    working directory. So build <tmp>/Data (symlink to the real Data) and <tmp>/Server and
    run from the latter. Without ../Data, ships silently fail to be created."""
    root = tmp_path_factory.mktemp('galaxy')
    os.symlink(DATA_DIR, str(root / 'Data'))
    workdir = root / 'Server'
    workdir.mkdir()
    old = os.getcwd()
    os.chdir(str(workdir))
    try:
        g = generate.GenerateGalaxy()
        g.genGalaxy(dataPath=DATA_DIR + os.sep, starMapFile=request.param,
                    playerList=['singleplayer'], doAI=1, galaxyName='TEST',
                    serverPort=8000, playerGenData={})
        yield request.param, g.getGalaxy()
    finally:
        os.chdir(old)


def test_empire_system_and_round_counts(galaxy):
    mapname, gal = galaxy
    empires, systems, rnd = EXPECTED[mapname]
    assert len(gal.empires) == empires
    assert len(gal.systems) == systems
    assert gal.currentRound == rnd


def test_empire_one_is_human_and_the_rest_are_ai(galaxy):
    _, gal = galaxy
    assert gal.empires['1'].ai == 0
    assert gal.empires['1'].player == 'singleplayer'
    for eid, emp in gal.empires.items():
        if eid != '1':
            assert emp.ai == 1


def test_empire_ids_are_strings_starting_at_neutral_zero(galaxy):
    _, gal = galaxy
    assert '0' in gal.empires
    assert all(isinstance(eid, str) for eid in gal.empires)


def test_every_system_owner_is_a_known_empire(galaxy):
    _, gal = galaxy
    for system in gal.systems.values():
        assert system.myEmpireID in gal.empires


def test_each_real_empire_owns_at_least_one_system(galaxy):
    _, gal = galaxy
    owners = set(s.myEmpireID for s in gal.systems.values())
    for eid in gal.empires:
        if eid != '0':
            assert eid in owners


def test_player_empire_has_designs_and_resources(galaxy):
    _, gal = galaxy
    emp = gal.empires['1']
    assert len(emp.shipDesigns) > 0
    assert emp.CR > 0 and emp.AL > 0 and emp.EC > 0 and emp.IA > 0
    assert emp.alive == 1


def test_ships_exist_and_belong_to_known_empires(galaxy):
    _, gal = galaxy
    assert len(gal.ships) > 0
    for ship in gal.ships.values():
        assert ship.empireID in gal.empires
        assert ship.toSystem in gal.systems


def test_rules_data_loaded_from_csv(galaxy):
    _, gal = galaxy
    assert len(gal.componentdata) == 69
    assert len(gal.shiphulldata) == 21
    assert len(gal.dronehulldata) == 9
    assert len(gal.weapondata) == 51
    assert len(gal.regimentdata) == 30
    assert len(gal.industrydata) == 42


def test_generation_writes_client_data_file(galaxy):
    # the battle simulator later reads game data from this file in the working directory
    assert os.path.exists('client.data')


class TestMultiplayerGeneration(object):
    """A multiplayer galaxy: every human has an email, an empire ID and a password chosen by the
    launcher (`playerGenData`), and nobody is the 'singleplayer' empire."""

    @pytest.fixture(scope='class')
    @classmethod
    def multi(cls, tmp_path_factory):
        root = tmp_path_factory.mktemp('multi')
        os.symlink(DATA_DIR, str(root / 'Data'))
        (root / 'Server').mkdir()
        old = os.getcwd()
        os.chdir(str(root / 'Server'))
        try:
            data = {'1': {'email': 'a@example.com', 'password': 'pw-a'},
                    '2': {'email': 'b@example.com', 'password': 'pw-b'}}
            g = generate.GenerateGalaxy()
            g.genGalaxy(dataPath=DATA_DIR + os.sep, starMapFile='2player-quickstart.map',
                        playerList=['a@example.com', 'b@example.com'], doAI=1, galaxyName='MULTI',
                        serverPort=8001, playerGenData=data)
            yield g.getGalaxy()
        finally:
            os.chdir(old)

    def test_players_get_their_empire_and_password(self, multi):
        assert multi.empires['1'].player == 'a@example.com' and multi.empires['1'].password == 'pw-a'
        assert multi.empires['2'].player == 'b@example.com' and multi.empires['2'].password == 'pw-b'

    def test_players_are_human_controlled(self, multi):
        assert multi.empires['1'].ai == 0 and multi.empires['2'].ai == 0

    def test_galaxy_has_the_expected_size(self, multi):
        assert sorted(multi.empires) == ['0', '1', '2']
        assert len(multi.systems) == 31

    def test_unfilled_slots_are_filled_by_the_ai(self, tmp_path_factory):
        root = tmp_path_factory.mktemp('multi_ai')
        os.symlink(DATA_DIR, str(root / 'Data'))
        (root / 'Server').mkdir()
        old = os.getcwd()
        os.chdir(str(root / 'Server'))
        try:
            data = {'1': {'email': 'a@example.com', 'password': 'pw-a'}}
            g = generate.GenerateGalaxy()
            g.genGalaxy(dataPath=DATA_DIR + os.sep, starMapFile='2player-quickstart.map',
                        playerList=['a@example.com'], doAI=1, galaxyName='MULTI2',
                        serverPort=8001, playerGenData=data)
            gal = g.getGalaxy()
        finally:
            os.chdir(old)
        humans = [e for e in gal.empires.values() if e.id != '0' and e.ai == 0]
        assert [e.player for e in humans] == ['a@example.com']
