"""Characterization tests for anw.func.funcs.

Expected values were recorded from the Python 2.7 code (Cosmica 0.22.19). Tests marked
INTEGER DIVISION depend on Python 2 integer `/`; after the port they must still pass,
which means the converted code needs `//` in those places.
"""
from __future__ import print_function, division
import pytest

from anw.func import funcs, globals as game_globals
from helpers import to_text


class TestClampAndBool(object):
    def test_clamp_inside_range_unchanged(self):
        assert funcs.clampScalar(2, 0, 3) == 2

    def test_clamp_above_and_below(self):
        assert funcs.clampScalar(5, 0, 3) == 3
        assert funcs.clampScalar(-1, 0, 3) == 0

    def test_clamp_accepts_reversed_bounds(self):
        assert funcs.clampScalar(2, 3, 0) == 2
        assert funcs.clampScalar(9, 3, 0) == 3

    @pytest.mark.parametrize('value', [1, '1', 'True', 'yes', 'Yes', 'Y'])
    def test_true_values(self, value):
        assert funcs.getTrueOrFalse(value) is True

    @pytest.mark.parametrize('value', [0, '0', 'no', '', None, 'true'])
    def test_false_values(self, value):
        assert funcs.getTrueOrFalse(value) is False


class TestCounting(object):
    def test_marines_per_transport_is_ten(self):
        # the expected values below assume this constant
        assert game_globals.marinesPerTransport == 10

    @pytest.mark.parametrize('regiments,transports', [
        (0, 0), (1, 1), (9, 1), (10, 1), (11, 2), (25, 3), (100, 10)])
    def test_transports_required(self, regiments, transports):
        # INTEGER DIVISION: regimentNum / marinesPerTransport
        assert funcs.getTransportsRequired(regiments) == transports

    def test_purchase_number_is_floor_of_funds_over_cost(self):
        # INTEGER DIVISION: funds[i] / cost[i] (50 / 20 must be 2, not 2.5)
        assert funcs.getPurchaseNumFromFunds([100, 50, 50, 50], [10, 20, 0, 0]) == 2

    def test_purchase_number_uses_scarcest_resource(self):
        assert funcs.getPurchaseNumFromFunds([100, 50, 50, 50], [10, 20, 30, 0]) == 1
        assert funcs.getPurchaseNumFromFunds([100, 7, 50, 50], [0, 2, 0, 0]) == 3

    def test_purchase_number_zero_without_credits(self):
        assert funcs.getPurchaseNumFromFunds([0, 50, 50, 50], [10, 0, 0, 0]) == 0

    def test_purchase_number_capped_at_999_for_free_items(self):
        assert funcs.getPurchaseNumFromFunds([10, 50, 50, 50], [0, 0, 0, 0]) == 999

    @pytest.mark.parametrize('n,text', [(1, '1st'), (2, '2nd'), (3, '3rd'), (4, '4th'), (11, '11th')])
    def test_nice_number(self, n, text):
        assert funcs.getNiceNumber(n) == text


class TestSorting(object):
    def test_sort_string_list_sorts_numeric_strings_numerically(self):
        assert funcs.sortStringList(['10', '9', '1', '100']) == ['1', '9', '10', '100']

    def test_sort_string_list_reverse(self):
        assert funcs.sortStringList(['10', '9', '1'], 1) == ['10', '9', '1']

    def test_sort_string_list_falls_back_to_case_insensitive(self):
        assert funcs.sortStringList(['b', 'A', 'c']) == ['A', 'b', 'c']

    def test_sort_dict_values_by_numeric_string_key(self):
        assert funcs.sortDictValues({'10': 'x', '9': 'y', '1': 'z'}) == ['z', 'y', 'x']

    def test_sort_dict_values_by_int_key(self):
        assert funcs.sortDictValues({3: 'c', 1: 'a', 2: 'b'}) == ['a', 'b', 'c']

    def test_sort_dict_by_value_returns_keys(self):
        d = {'a': 3, 'b': 1, 'c': 2}
        assert funcs.sortDictByValue(d) == ['b', 'c', 'a']
        assert funcs.sortDictByValue(d, True) == ['a', 'c', 'b']


class TestStrings(object):
    def test_return_dict_from_string_chops_into_numbered_chunks(self):
        assert funcs.returnDictFromString('abcdefg', 3) == {1: 'abc', 2: 'def', 3: 'g'}

    def test_return_dict_from_short_string(self):
        assert funcs.returnDictFromString('ab', 3) == {1: 'ab'}

    def test_compress_round_trip(self):
        text = 'hello' * 100
        packed = funcs.compressString(text)
        assert len(packed) < len(text)
        assert to_text(funcs.decompressString(packed)) == text


class TestGeometry(object):
    @pytest.mark.parametrize('dx,dy,angle', [
        (0, 5, 0.0), (5, 0, 90.0), (0, -5, 180.0), (-5, 0, 270.0),
        (5, 5, 45.0), (5, -5, 135.0), (-5, -5, 225.0), (-5, 5, 315.0), (0, 0, 0.0)])
    def test_relative_angle_clockwise_from_north(self, dx, dy, angle):
        assert funcs.getRelativeAngle(0, 0, dx, dy) == pytest.approx(angle)

    @pytest.mark.parametrize('a,b,offset', [
        (10, 350, 20), (350, 10, 20), (90, 270, 180), (0, 0, 0), (100, 40, 60)])
    def test_angle_offset_is_shortest_way_round(self, a, b, offset):
        assert funcs.getAngleOffset(a, b) == offset

    def test_xy_from_angle(self):
        assert funcs.getXYfromAngle(0, 0, 10, 0) == pytest.approx((10.0, 0.0))
        assert funcs.getXYfromAngle(0, 0, 10, 90) == pytest.approx((0.0, 10.0), abs=1e-9)

    def test_find_offset_uses_north_as_zero(self):
        assert funcs.findOffset(0, 0, 0, 10) == pytest.approx((0.0, 10.0))
        assert funcs.findOffset(0, 0, 90, 10) == pytest.approx((10.0, 0.0), abs=1e-9)

    def test_collision_is_box_overlap_inclusive(self):
        assert funcs.doWeCollide(0, 0, 1, 2, 2, 1) == 1
        assert funcs.doWeCollide(0, 0, 1, 3, 0, 1) == 0
        assert funcs.doWeCollide(0, 0, 1, 2.01, 0, 1) == 0

    def test_target_range(self):
        assert funcs.getTargetRange(0, 0, 3, 4) == 5.0
        assert funcs.getTargetRangeSquared(0, 0, 3, 4) == 25

    def test_target_rotate_direction(self):
        assert funcs.getTargetRotate(0, 0, 0, 10, 0) == 0    # already facing
        assert funcs.getTargetRotate(0, 0, 10, 0, 0) == 1    # target to the right
        assert funcs.getTargetRotate(0, 0, -10, 0, 0) == -1  # target to the left

    def test_offset_point(self):
        assert funcs.getOffsetPoint(0, 0, 10, 0, 1) == pytest.approx((6, 0))
        assert funcs.getOffsetPoint(0, 0, 0, 10, 1) == pytest.approx((0, 4))


class TestHitPosition(object):
    """Which quadrant of the target is hit, from the shooter's bearing and target rotation."""

    @pytest.mark.parametrize('shooter,rotation,quad', [
        ((0, 10), 0, 'fore'), ((10, 0), 0, 'star'), ((0, -10), 0, 'aft'), ((-10, 0), 0, 'port'),
        ((0, 10), 90, 'port'), ((0, 10), 180, 'aft'), ((0, 10), 270, 'star')])
    def test_quadrant(self, shooter, rotation, quad):
        assert funcs.getHitPosition(shooter[0], shooter[1], 0, 0, rotation) == quad


class TestWeaponArc(object):
    def test_target_in_range_and_arc_returns_range(self):
        assert funcs.targetInRangeArc(0, 0, 0, 0, 10, 20, 90) == pytest.approx(10.0)

    def test_target_out_of_range_returns_zero(self):
        assert funcs.targetInRangeArc(0, 0, 0, 0, 30, 20, 90) == 0

    def test_target_outside_arc_returns_zero(self):
        assert funcs.targetInRangeArc(90, 0, 0, 0, 10, 20, 90) == 0

    def test_arc_edge_is_half_the_arc_each_side(self):
        # target due east (bearing 90), 90 degree arc: facing 46 is 44 off (in), facing 44 is 46 off (out)
        assert funcs.targetInRangeArc(46, 0, 0, 10, 0, 20, 90) == pytest.approx(10.0)
        assert funcs.targetInRangeArc(44, 0, 0, 10, 0, 20, 90) == 0

    @pytest.mark.parametrize('facing', [0, 45, 90, 135, 180, 270, 359])
    @pytest.mark.parametrize('target', [(0, 10), (10, 0), (7, 7), (-8, 3), (3, -9)])
    def test_matches_the_unoptimized_version(self, facing, target):
        fast = funcs.targetInRangeArc(facing, 0, 0, target[0], target[1], 20, 90)
        slow = funcs.targetInRangeArcOrig(facing, 0, 0, target[0], target[1], 20, 90)
        assert bool(fast) == bool(slow)
