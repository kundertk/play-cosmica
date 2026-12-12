"""Characterization tests for ship battles run through the (headless) ShipSimulator.

Recorded from the Python 2.7 code. Battles are set up with `genShipBattle` the way end-of-round
processing does it, and run with the same loop as `Galaxy.runShipBattle`. Expected outcomes are
chosen so they hold for any random seed (a clearly stronger fleet beats a clearly weaker one);
exact tick counts are not asserted because they will differ after the Python 3 port.
"""
from __future__ import print_function, division
import pytest

from battle_helpers import (armed_designs, unarmed_designs, put_ships_in_system, make_battle,
                            run_battle, fingerprint)

BATTLE_TICKS = 6000   # plenty for these fights, and keeps the tests quick


@pytest.fixture
def arena(galaxy, database):
    """Empire 1's capital system: the place the two fleets meet."""
    return galaxy.getMyCaptialSystem('1')


@pytest.fixture
def lopsided(galaxy, arena, database):
    """Three of empire 1's strongest warships against one of empire 2's weakest."""
    strong = [d.id for d in armed_designs(galaxy.empires['1'])][-1:] * 3
    weak = [d.id for d in armed_designs(galaxy.empires['2'])][:1]
    a = put_ships_in_system(galaxy, arena, '1', strong)
    b = put_ships_in_system(galaxy, arena, '2', weak)
    return a, b


class TestBattleSnapshot(object):
    def test_snapshot_describes_the_fleets(self, galaxy, arena, database, lopsided):
        a, b = lopsided
        battle = make_battle(galaxy, arena, seed=0.25)
        assert battle is not None
        assert battle.systemName == arena.name and battle.systemID == arena.id
        assert battle.round == galaxy.currentRound
        assert battle.seed == 0.25
        assert sorted(battle.empiresDict) == ['1', '2']
        for ship in a + b:
            assert ship.id in battle.shipsDict
            assert ship.captainID in battle.captainsDict
        assert sorted(battle.shipsDict[a[0].id]['quads']) == ['aft', 'fore', 'port', 'star']

    def test_battle_is_recorded_in_the_galaxy_and_for_both_empires(self, galaxy, arena, database, lopsided):
        battle = make_battle(galaxy, arena)
        assert battle.id in galaxy.shipBattles
        assert battle.id in galaxy.empires['1'].myShipBattles
        assert battle.id in galaxy.empires['2'].myShipBattles

    def test_each_empire_gets_its_own_designs_in_the_snapshot(self, galaxy, arena, database, lopsided):
        battle = make_battle(galaxy, arena)
        assert battle.empiresDict['1']['shipDesigns']
        assert battle.empiresDict['2']['shipDesigns']

    def test_no_battle_when_diplomacy_forbids_fighting(self, galaxy, arena, database, lopsided):
        # Trade Agreement (4) means the ships do not fight each other
        galaxy.empires['1'].diplomacy['2'].diplomacyID = 4
        galaxy.empires['2'].diplomacy['1'].diplomacyID = 4
        assert make_battle(galaxy, arena) is None

    def test_no_battle_with_one_empire_present(self, galaxy, arena, database):
        put_ships_in_system(galaxy, arena, '1', [armed_designs(galaxy.empires['1'])[0].id])
        assert make_battle(galaxy, arena) is None


class TestLopsidedBattle(object):
    """Three strong ships against one weak ship."""

    def test_the_weak_ship_is_destroyed_and_the_strong_fleet_survives(self, galaxy, arena, database, lopsided):
        a, b = lopsided
        battle = make_battle(galaxy, arena)
        mode = run_battle(galaxy, battle, BATTLE_TICKS)
        assert b[0].id not in galaxy.ships
        assert all(ship.id in galaxy.ships for ship in a)
        assert any('DESTROYED' in line for line in mode.resultList)

    def test_destroyed_ships_lose_their_captains_too(self, galaxy, arena, database, lopsided):
        a, b = lopsided
        captain_id = b[0].captainID
        run_battle(galaxy, make_battle(galaxy, arena), BATTLE_TICKS)
        assert captain_id not in galaxy.captains

    def test_log_has_a_header_and_one_line_per_destroyed_ship(self, galaxy, arena, database, lopsided):
        a, b = lopsided
        battle = make_battle(galaxy, arena)
        mode = run_battle(galaxy, battle, BATTLE_TICKS)
        assert mode.resultList[0].startswith('SHIP BATTLE %s SUMMARY: Round:%d, On: %s' %
                                             (battle.id, battle.round, arena.name))
        destroyed = [line for line in mode.resultList if 'DESTROYED' in line]
        assert len(destroyed) == 1
        assert b[0].name in destroyed[0]

    def test_winners_gain_experience(self, galaxy, arena, database, lopsided):
        a, b = lopsided
        before = sum(galaxy.captains[s.captainID].experience for s in a)
        run_battle(galaxy, make_battle(galaxy, arena), BATTLE_TICKS)
        after = sum(galaxy.captains[s.captainID].experience for s in a)
        assert after > before

    def test_battle_never_runs_past_the_tick_limit(self, galaxy, arena, database, lopsided):
        mode = run_battle(galaxy, make_battle(galaxy, arena), BATTLE_TICKS)
        assert mode.count <= BATTLE_TICKS or mode.count == mode.maxCount

    def test_survivors_are_never_left_with_negative_defences(self, galaxy, arena, database, lopsided):
        a, b = lopsided
        run_battle(galaxy, make_battle(galaxy, arena), BATTLE_TICKS)
        for ship in a:
            for quad in galaxy.ships[ship.id].quads.values():
                assert quad.currentAP >= 0 and quad.currentSP >= 0
            assert galaxy.ships[ship.id].currentISP >= 0

    def test_the_number_of_ships_never_grows(self, galaxy, arena, database, lopsided):
        count = len(galaxy.ships)
        run_battle(galaxy, make_battle(galaxy, arena), BATTLE_TICKS)
        assert len(galaxy.ships) <= count


class TestDeterminism(object):
    """The snapshot (`ShipBattle`) fixes the start positions, which are drawn from the global
    `random` module when the snapshot is made. Once it exists, the simulation must depend on the
    snapshot and its seed only."""

    @pytest.fixture
    def snapshot(self, _pickled_galaxy, database):
        from anw.func import storedata
        g = storedata.loadFromString(_pickled_galaxy)
        arena = g.getMyCaptialSystem('1')
        put_ships_in_system(g, arena, '1', [armed_designs(g.empires['1'])[-1].id] * 2)
        put_ships_in_system(g, arena, '2', [armed_designs(g.empires['2'])[-1].id] * 2)
        battle = make_battle(g, arena, seed=0.3)
        return storedata.saveToString(g), storedata.saveToString(battle)

    def run_once(self, snapshot, global_seed):
        import random
        from anw.func import storedata
        galaxy_state, battle_state = snapshot
        galaxy = storedata.loadFromString(galaxy_state)
        battle = storedata.loadFromString(battle_state)
        random.seed(global_seed)
        mode = run_battle(galaxy, battle, BATTLE_TICKS)
        return list(mode.resultList), mode.count, fingerprint(galaxy)

    def test_same_snapshot_gives_the_same_result_whatever_the_global_random_state(self, snapshot):
        assert self.run_once(snapshot, 1) == self.run_once(snapshot, 999)

    def test_battle_seed_is_stored_in_the_log_header(self, snapshot):
        log, _, _ = self.run_once(snapshot, 1)
        assert 'Seed:(0.300000000)' in log[0]

    def test_the_battle_seed_drives_the_dice(self, snapshot):
        # Same start positions, different seeds: the sequence of rolls differs, so with equal fleets
        # the fight does not play out identically for every seed.
        from anw.func import storedata
        galaxy_state, battle_state = snapshot
        outcomes = set()
        for seed in (0.1, 0.3, 0.5, 0.7, 0.9):
            battle = storedata.loadFromString(battle_state)
            battle.seed = seed
            log, count, _ = self.run_once((galaxy_state, storedata.saveToString(battle)), 1)
            outcomes.add(tuple(log[2:]))        # skip the header, which contains the seed
        assert len(outcomes) > 1


class TestUnarmedShips(object):
    def test_ships_without_weapons_cannot_destroy_each_other(self, galaxy, arena, database):
        ids = {}
        for empire_id in ('1', '2'):
            empire = galaxy.empires[empire_id]
            new_id, _ = empire.genShipDesign('Unarmed', '1', {'fore': ['1', '4', '7']}, {}, bypass=1)
            assert empire.shipDesigns[new_id].totalWeapPower == 0
            ids[empire_id] = new_id
        a = put_ships_in_system(galaxy, arena, '1', [ids['1']] * 2)
        b = put_ships_in_system(galaxy, arena, '2', [ids['2']] * 2)
        battle = make_battle(galaxy, arena)
        assert battle is not None
        mode = run_battle(galaxy, battle, 2000)
        assert not [line for line in mode.resultList if 'DESTROYED' in line]
        assert all(s.id in galaxy.ships for s in a + b)
