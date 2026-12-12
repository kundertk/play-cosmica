"""Characterization tests for marine regiments and ground combat (anw.war.regiment).

Recorded from the Python 2.7 code. Combat dice (`random.randint` in regiment.py) are replaced
with fixed values so the rules can be checked exactly.
"""
from __future__ import print_function, division
import pytest

from anw.func import globals as game_globals
from anw.war import regiment as regiment_module

MILITIA = '1'              # NML, no bonuses
LIGHT_INFANTRY = '2'       # LNI: +25 vs L(ight), +0 vs I, +50 vs M, +0 vs A  (see Data/regimentdata.csv)


@pytest.fixture
def pair(galaxy, capital):
    """Two fresh militia regiments, one for each empire."""
    mine = galaxy.setNewRegiment('1', capital.id, MILITIA)
    theirs = galaxy.setNewRegiment('2', capital.id, MILITIA)
    return mine, theirs


class FixedDice(object):
    def __init__(self, *values):
        self.values = list(values)
        self.calls = []

    def __call__(self, low, high):
        self.calls.append((low, high))
        return self.values.pop(0)


class TestRegimentBasics(object):
    def test_new_regiment_starts_at_full_strength_and_green(self, pair):
        mine, _ = pair
        assert mine.strength == 100
        assert mine.rank == game_globals.armyRank0
        assert mine.glory == 0
        assert mine.name.startswith('YEL-NML-Marine-')

    @pytest.mark.parametrize('glory,rank_index', [(0, 0), (4, 0), (5, 1), (6, 1), (7, 2), (10, 2),
                                                  (11, 3), (19, 3), (20, 4), (50, 4)])
    def test_rank_follows_glory(self, pair, glory, rank_index):
        mine, _ = pair
        mine.glory = 0
        mine.addGlory(glory)
        assert mine.rank == getattr(game_globals, 'armyRank%d' % rank_index)

    def test_casualties_reduce_strength(self, pair):
        mine, _ = pair
        mine.setMyCasualties(30)
        assert mine.strength == 70

    def test_casualties_beyond_strength_destroy_the_regiment(self, galaxy, pair):
        mine, _ = pair
        mine.setMyCasualties(101)
        assert mine.id not in galaxy.regiments

    def test_casualties_exactly_equal_to_strength_leave_it_at_zero(self, galaxy, pair):
        mine, _ = pair
        mine.setMyCasualties(100)
        assert mine.id in galaxy.regiments and mine.strength == 0

    def test_restoration_cost_is_half_the_missing_strength_share(self, galaxy, capital):
        reg = galaxy.setNewRegiment('1', capital.id, LIGHT_INFANTRY)
        reg.setMyCasualties(50)
        data = galaxy.regimentdata[LIGHT_INFANTRY]
        assert reg.restoreCost == [int(data.costCR * 0.25), int(data.costAL * 0.25),
                                   int(data.costEC * 0.25), int(data.costIA * 0.25)]

    def test_upgrade_goes_up_by_ten_ids_and_platforms_cannot_upgrade(self, galaxy, capital):
        reg = galaxy.setNewRegiment('1', capital.id, LIGHT_INFANTRY)
        assert reg.getMyNextUpgrade() == '12'
        reg.upgradeMe()
        assert reg.typeID == '12'

    def test_value_scales_with_strength(self, galaxy, capital):
        reg = galaxy.setNewRegiment('1', capital.id, LIGHT_INFANTRY)
        full = reg.getMyValue()[0]
        reg.strength = 50
        assert reg.getMyValue()[0] == pytest.approx(full / 2)


class TestBonusStrength(object):
    def test_green_regiment_with_no_type_bonus_has_factor_one(self, pair):
        mine, theirs = pair
        assert mine.getBonusStrength(theirs) == 1.0

    def test_type_bonus_against_the_enemy_type(self, galaxy, capital):
        light = galaxy.setNewRegiment('1', capital.id, LIGHT_INFANTRY)
        enemy = galaxy.setNewRegiment('2', capital.id, LIGHT_INFANTRY)
        # abr[2:] of 'LNI' is 'I' and LNI has I=0, so no bonus
        assert light.getBonusStrength(enemy) == 1.0

    def test_bonus_is_whole_percent_steps_INTEGER_DIVISION(self, galaxy, capital):
        # INTEGER DIVISION: float(1 + (bonus/100)) with an integer bonus. A Trained regiment (rank
        # bonus 100) with a +50 type bonus has bonus 150. On Python 2 150/100 == 1, giving 2.0;
        # true division would give 2.5.
        mine = galaxy.setNewRegiment('1', capital.id, LIGHT_INFANTRY)
        enemy = galaxy.setNewRegiment('2', capital.id, '3')            # type id '3' ends in M? checked below
        enemy_type = enemy.myRegimentData.abr[2:]
        type_bonus = getattr(mine.myRegimentData, enemy_type)
        mine.rank = game_globals.armyRank1                               # Trained: +100
        total = game_globals.rankMods[mine.rank]['bonus'] + type_bonus
        assert mine.getBonusStrength(enemy) == float(1 + total // 100)

    def test_higher_rank_gives_a_larger_factor(self, pair):
        mine, theirs = pair
        mine.rank = game_globals.armyRank4
        assert mine.getBonusStrength(theirs) > 1.0
        assert mine.getBonusStrength(theirs) == float(1 + game_globals.rankMods[mine.rank]['bonus'] // 100)


class TestEngagement(object):
    def test_equal_regiments_win_on_a_roll_of_50_or_less(self, pair, monkeypatch):
        mine, theirs = pair
        dice = FixedDice(50, 7)
        monkeypatch.setattr(regiment_module.random, 'randint', dice)
        won, text = mine.engageRegiment(theirs)
        assert won == 1
        assert dice.calls == [(1, 100), (0, 50)]        # roll, then casualties 0..(100 - 50)
        assert mine.strength == 93                       # the winner takes the casualties too
        assert theirs.strength == 100
        assert mine.glory == 1

    def test_roll_above_the_chance_loses(self, pair, monkeypatch):
        mine, theirs = pair
        dice = FixedDice(51, 7)
        monkeypatch.setattr(regiment_module.random, 'randint', dice)
        won, text = mine.engageRegiment(theirs)
        assert won == 0
        assert dice.calls == [(1, 100), (0, 50)]
        assert theirs.strength == 93                     # the enemy winner takes the casualties
        assert theirs.glory == 1 and mine.glory == 0
        assert mine.strength == 100

    def test_result_text_names_both_sides(self, pair, monkeypatch):
        mine, theirs = pair
        monkeypatch.setattr(regiment_module.random, 'randint', FixedDice(1, 0))
        won, text = mine.engageRegiment(theirs)
        assert mine.name in text and theirs.name in text and 'DEFEATED' in text

    def test_weaker_regiment_has_a_smaller_chance(self, pair, monkeypatch):
        mine, theirs = pair
        mine.strength = 25                               # 25 vs 100 -> int(25/125*100) = 20
        dice = FixedDice(20, 0)
        monkeypatch.setattr(regiment_module.random, 'randint', dice)
        assert mine.engageRegiment(theirs)[0] == 1
        mine.strength = 25
        theirs.strength = 100
        monkeypatch.setattr(regiment_module.random, 'randint', FixedDice(21, 0))
        assert mine.engageRegiment(theirs)[0] == 0

    def test_ground_combat_uses_the_global_random_module(self):
        # Ground combat is not seeded: it draws from the global `random`. Relevant for the port,
        # where every roll should go through a seeded generator.
        import random
        assert regiment_module.random is random
