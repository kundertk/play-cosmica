"""Helpers that set up and run a ship battle with the legacy simulator (no GUI)."""
from __future__ import print_function, division
import os

from anw.func import globals as game_globals


def armed_designs(empire):
    """Mobile, armed, non-assault designs of an empire, weakest first (by battle value)."""
    designs = [d for d in empire.shipDesigns.values()
               if d.totalWeapPower > 0 and d.thrust > 0 and d.maxAssault == 0]
    return sorted(designs, key=lambda d: (d.getMyBattleValue(), int(d.id)))


def unarmed_designs(empire):
    """Designs with no weapons that can move."""
    designs = [d for d in empire.shipDesigns.values()
               if d.totalWeapPower == 0 and d.totalAMSPower == 0 and d.thrust > 0 and d.maxAssault == 0
               and d.myShipHull.function == 'warship']
    return sorted(designs, key=lambda d: int(d.id))


def put_ships_in_system(galaxy, system, empire_id, design_ids):
    """Create one ship per design id in `system`. Returns the ships."""
    ships = []
    for design_id in design_ids:
        ship = system.addShip(1, empire_id, design_id, addCadet=0)
        assert not isinstance(ship, str), ship
        ship.fromSystem = ship.toSystem = system.id
        ships.append(ship)
    return ships


def make_battle(galaxy, system, seed=0.5):
    """Build the ShipBattle snapshot for `system` the way end-of-round processing does.
    Needs ../Database/<galaxy> to exist (use the `database` fixture). Returns the ShipBattle or None."""
    before = set(galaxy.shipBattles)
    galaxy.genShipBattle(system.id)
    new = sorted(set(galaxy.shipBattles) - before)
    if not new:
        return None
    from anw.func import storedata
    battle = storedata.loadFromFile(os.path.join('..', 'Database', galaxy.name, '%s.ship' % new[0]))
    battle.seed = seed
    return battle


def run_battle(galaxy, battle, max_ticks=None):
    """Run the battle headless, apply the results to `galaxy`, and return the finished simulator."""
    from anw.client.app import Application
    from anw.war import shipsimulator
    app = Application('', '', '', '', battle, glow=0)
    app.loadGame()
    app.setIntervalValue(game_globals.intervalValue)
    battle.setData(galaxy.componentdata, galaxy.shiphulldata, galaxy.dronehulldata, galaxy.weapondata)
    mode = shipsimulator.ShipSimulator(app.game, battle, False, galaxy)
    if max_ticks is not None:
        mode.maxCount = max_ticks
    ticks = 0
    while mode.update(game_globals.intervalValue) != 0:
        ticks += 1
    mode.loopTicks = ticks          # calls to update(); `mode.count` is jumped to its maximum on early ends
    return mode


def fingerprint(galaxy):
    """A comparable summary of every ship and captain in the galaxy."""
    ships = dict((sid, repr(sorted(s.getMyShipInfo().items()))) for sid, s in galaxy.ships.items())
    captains = dict((cid, c.experience) for cid, c in galaxy.captains.items())
    return ships, captains
