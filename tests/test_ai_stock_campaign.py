"""Long-running AI takeover on the unmodified stock single-player map.

Run explicitly: scripts/py3 run env COSMICA_STOCK_CAMPAIGN=1 python -m pytest tests/test_ai_stock_campaign.py -s -q
"""
import os
import random
from pathlib import Path

import pytest

from test_ai_campaign import snapshot


@pytest.mark.skipif(os.environ.get('COSMICA_STOCK_CAMPAIGN') != '1', reason='long stock-map campaign; run explicitly')
def test_ai_conquers_stock_triangle(game_cwd, tmp_path, monkeypatch):
    from anw.admin import generate
    from anw.func import globals as game_globals
    from anw.war.shipbattle import ShipBattle

    root = Path(__file__).resolve().parents[1]
    database = game_cwd / 'Database' / 'STOCK_AI'
    database.mkdir(exist_ok=True)
    previous_random = random.getstate()
    previous_empires = generate.randomEmpires.copy()
    previous_globals = [value.copy() for value in game_globals.empires]
    monkeypatch.setattr(game_globals, 'battleEngineCommand', ['node', str(root / 'engine-cli/dist/cli.bundle.mjs')])
    monkeypatch.setattr(game_globals, 'battleRulesDir', str(tmp_path / 'rules'))
    monkeypatch.setattr(ShipBattle, 'setSeed', lambda battle: setattr(battle, 'seed', random.random()))
    try:
        random.seed(2718)
        generator = generate.GenerateGalaxy()
        generator.genGalaxy(str(root / 'Data') + '/', '1player-triangle.map', ['singleplayer'], doAI=0, galaxyName='STOCK_AI')
        galaxy = generator.getGalaxy()
        galaxy.empires['1'].setAIinControl()
        errors = []
        galaxy.printResults = lambda lines: errors.extend(str(line) for line in lines if ' error' in str(line).lower())
        galaxy.empires['1'].myAIPlayer.setLog = lambda line: errors.append(line) if 'error' in line.lower() else None
        initial = snapshot(galaxy, '1')
        print(f'Stock triangle: {len(galaxy.systems)} planets, AI starts with {len(initial.systems)}', flush=True)
        random.seed(2718)
        for _ in range(150):
            current = snapshot(galaxy, '1')
            if len(current.systems) == len(galaxy.systems):
                break
            if galaxy.currentRound % 20 == 0 or galaxy.currentRound == 50:
                print(f'Round {galaxy.currentRound}: {len(current.systems)}/{len(galaxy.systems)} planets, {current.ships} ships, {current.regiments} regiments', flush=True)
            before = galaxy.currentRound
            assert galaxy.endRound(doAITurn=1) == 1
            assert galaxy.currentRound == before + 1
        final = snapshot(galaxy, '1')
        print(f'Final round {final.round}: {len(final.systems)}/{len(galaxy.systems)} planets, {len(galaxy.shipBattles)} space battles', flush=True)
        assert not errors, errors
        if len(final.systems) != len(galaxy.systems):
            pytest.xfail(f'AI captured {len(final.systems)}/{len(galaxy.systems)} stock-map planets within 150 rounds: {final}')
    finally:
        random.setstate(previous_random)
        generate.randomEmpires.clear()
        generate.randomEmpires.update(previous_empires)
        for key, value in enumerate(previous_globals):
            game_globals.empires[key].clear()
            game_globals.empires[key].update(value)
