"""Characterization tests for anw.func.storedata (pickle save and load)."""
from __future__ import print_function, division
import os

from anw.func import storedata

SAMPLE = {'name': 'Yellow Empire', 'ids': [1, 2, 3], 'nested': {'x': 1.5, 'y': None}}


def test_string_round_trip():
    assert storedata.loadFromString(storedata.saveToString(SAMPLE)) == SAMPLE


def test_file_round_trip(tmp_path):
    path = str(tmp_path / 'sample.data')
    assert storedata.saveToFile(SAMPLE, path) == 1
    assert os.path.exists(path)
    assert storedata.loadFromFile(path) == SAMPLE


def test_save_to_unwritable_path_returns_message(tmp_path):
    path = str(tmp_path / 'missing_dir' / 'x.data')
    result = storedata.saveToFile(SAMPLE, path)
    assert result == 'Unable to Save File:%s' % path


def test_load_missing_file_returns_none(tmp_path):
    assert storedata.loadFromFile(str(tmp_path / 'nope.data')) is None


def test_load_garbage_string_returns_zero():
    assert storedata.loadFromString('this is not a pickle') == 0


def test_print_list_to_file(tmp_path):
    path = str(tmp_path / 'list.txt')
    assert storedata.printListToFile(['a', 1, 'b'], path) == 1
    with open(path) as f:
        assert f.read() == 'a1b'
