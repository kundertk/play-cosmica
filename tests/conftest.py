"""Shared pytest setup. Works on Python 2.7 and Python 3."""
from __future__ import print_function, division
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACKAGES = os.path.join(ROOT, 'Packages')
if PACKAGES not in sys.path:
    sys.path.insert(0, PACKAGES)

# Run the game code the way the server does: no GUI imports. Must happen before game imports.
from anw.func import globals as game_globals  # noqa: E402
game_globals.serverMode = 1

DATA_DIR = os.path.join(ROOT, 'Data')
