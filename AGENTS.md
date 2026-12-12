# AGENTS.md

Notes for AI agents working in `play-cosmica`. Facts marked "measured" or "verified" were checked on this repo (Cosmica 0.22.19, commit `64af9b5`), the latter by running the Python 2 code in the legacy container. Anything marked "unverified" was not run or read in full. Update this file as you learn more.

Older survey notes (sibling repos, web port assessment, TypeScript test strategy) are in `docs/anw-era-notes.md`. They were written from `../anw` (ANW 0.13), so re-check numbers before relying on them.

## What this is
Cosmica (NeuroJump, 2018-2019), successor of Armada Net Wars (ANW). A turn-based multiplayer space strategy game. Written by Chris Lewis (`colshag`); this is `kundertk/play-cosmica`, 27 commits, version `0.22.19` (`globals.currentVersion` + `currentVersionTag`). File headers say "All rights reserved by NeuroJump Trademark 2018", and the upstream `colshag/cosmica-python` has no license. Ask the user before publishing or redistributing.

## Decisions (from the user)
- Port the client to a **web UI served by the game server**, with an admin interface.
- Rewrite the **battle engine in TypeScript**. It is a functional port of the rules and need not match Python results. No backwards compatibility with old saves, seeds or pickles.
- The server invokes the TS engine. The browser reuses it. **The client simulation must match the server result.**
- Upgrade the server side to **Python 3**. Don't port the Panda3D client, PyQt4 launcher or old Admin GUI.
- No Google App Engine. The old launcher repos (`anwlaunch`, `anwrelease`) are dropped.

## Current state: Python 2 only
- The code is **Python 2.7** (`print` statements, `xmlrpclib`, `ConfigParser`, `cPickle`, `iteritems`). Existing files must stay Python 2 until they are deliberately converted. New code for the port is Python 3.
- This machine has Python 3.9.12, `2to3`, Node 17.8.0 and npm. It has **no Python 2**, so the current code cannot run here.
- Original runtime (from `cosmica-python/anw/build`, unverified here): Python 2.7.16, PyQt4 4.11.4, panda3d 1.10.2, Twisted 18.9.0, zope.interface 4.6.0, gitpython, service_identity.
- Tests live in `tests/` (see "Tests" below). There is no requirements file, README or CI.

## Layout (measured)
Top level: `Client/`, `Server/`, `Data/`, `Database/`, `Packages/`, `AGENTS.md`, `docs/`. There is no `Admin/`, `build/` or `pytest/`.

`Packages/` must be on `PYTHONPATH`. Python lines per package in `Packages/anw/`:

| Package | Lines | Role |
|---|---|---|
| `gui` | 9.7k | Panda3D widgets (+ `gui/media`, art and models). Not ported |
| `aw` | 5.5k | Game logic: `galaxy`, `empire`, `system`, `ai`, `tech`, `traderoute`, `galacticmarket`, `diplomacy` |
| `modes` | 4.6k | Panda3D client screens. Not ported |
| `war` | 4.3k | Ships and battles |
| `func` | 1.9k | `globals` (constants), `funcs`, `storedata`, `mapgenerator` |
| `server` | 1.6k | `anwserver.py`, Twisted XML-RPC |
| `client` | 0.5k | Panda3D app and networking |
| `admin` | 0.5k | Map and galaxy generation helpers (`generate.py`) |
| `mail`, `util` | 0.2k | SMTP, dependency injection (`Services`) |

`Packages/pathfinding/` (about 1k lines) is a vendored A* library used by `aw/ai.py`. About 29.8k Python lines under `Packages/` in total.

- `Server/main.py`: Twisted server. Options via `optparse`; profile in `~/.anw/server.config` (sections `[CosmicaServer]`, optional `[Email]`). It calls `reactor.listenTCP`. `Server/tools/admin.py` forces round ends. `Server/kill_anw.sh`.
- `Client/`: `run.py` (game, `argparse`: `--galaxy`, `--empireid`, `--empirepass`, `--remoteserver` default `http://localhost:8000`, `--disableSound`), `servermain.py` (embedded server for single player), `launcher.py` + `design.ui` + `resources_rc.py` (PyQt4 launcher), `update.py` (self-update by `git fetch --all` and `git reset --hard origin/master`, so never run it in this working copy), `cosmica.sh`/`cosmica.bat`, `release.txt` (changelog).
- `Data/`: 20 `.map` files (for example `1player-tutorial.map`, `4player-star.map`), CSV rules data (`componentdata`, `shiphulldata`, `dronehulldata`, `weapondata`, `regimentdata`, `industrydata`, `tech`), AI design files, name lists, `reader.py`. `Database/` is the runtime save location and is git-ignored.
- `.gitignore`: `*.pyc`, `*.log`, `*.wpr`, `*.wpu`, `*.info`, `*.exe`, `Database/`.

## Server API (measured)
`server/anwserver.py` (class `COSMICAServer`) is a Twisted XML-RPC server with 53 `xmlrpc_*` methods. They take a `clientKey` dict and return dicts or strings. Groups:
- Session: `login` (returns one compressed `str(dict)` snapshot of the empire's game state), `logout`, `getGalaxies`.
- Read: `getEmpireUpdate`, `getGalaxyUpdate`, `getSystemUpdate`, `getMailUpdate`, `getEmpireOrders`, `getTradeRoutes`, `getMarketOrders`, `getShipBattle` (pickled `ShipBattle`), `getShipBattleDict`, `getUserInformation`.
- Orders: `moveShips`, `moveReg`, `addIndustry`, `addIndustryOrder`, `addTechOrder`, `addTradeRoute`, `addMarketOrder`, `addShipDesign`, `addDroneDesign`, the matching `cancel*`/`remove*`, `modifyShipOrder`, `modifyRegimentOrder`, `setRegimentOrder`, `setCaptainName`, `swapCaptains`, `sortAllCaptains`, `sendMail`, `sendGlobalInternalMail`, `sendCredits`, `increaseDiplomacy`/`decreaseDiplomacy`, `surrender`, `vacationMode`.
- Turn and admin: `endEmpireTurn`, `endRound`, `forceEndRound`, `forceSave`, `askForHelp`, `shareShipBattle`.
- Server address default `http://neurojump.hopto.org:8090` (in `Client/launcher.py`, overridden by a local `neurojump.info` file). `emailFirstTimePlayers` sends SMTP mail.

**Accounts and the game list are on a separate server that is not in this repo.** `Client/launcher.py` calls these XML-RPC methods on it: `register_new_player`, `login_player`, `request_active_multiplayer_games`, `request_my_active_servers`, `join_multiplayer_game`, `create_new_game`, `register_players_into_game`, `cont_multiplayer_server` (launcher lines about 276 to 460). The web port must implement these itself for multiplayer (accounts, game list, game creation, email). Argument and return shapes were not read in full.
- **Single player does not need it.** The launcher starts a local server on `localhost:8000` with password `singleplayer` and never contacts the accounts service. `Client/run.py` and `client/game.py` don't call it either.
- **The game server also calls it**, using `serverAddress` in `anwserver.py`: `end_empire_turn(galaxy, empireID)` in `xmlrpc_endEmpireTurn` (only when `singleplayer == 0`, errors swallowed), and `end_round(galaxy, roundNum)` in `xmlrpc_endRound` (line about 954) and in the hourly `endRoundCounter` (line about 1609). The `end_round` calls are not guarded by `singleplayer` or their own `try`, so an unreachable service makes `xmlrpc_endRound` return an error before `endRound` runs (confirmed in the legacy container, see below). Remove or replace these calls in the port.

## Graphical client (not ported, but shared code touches it)
- `client/directapp.py` runs a Panda3D frame loop that calls the active `Mode.update`. `modes/` holds the screens (`modemap` is the main one). `gui/` holds widgets.
- **`globals.serverMode`** is 0 on the client and 1 on the server. Panda3D imports and GUI calls in shared modules are guarded by `if globals.serverMode == 0:`. There are 43 `serverMode` references, mostly `war/shipsimulator.py` (14), `war/weapon.py` (7) and `modes/mode.py` (4). Keep the guard on any GUI call in code the server imports.

## Battle engine (`Packages/anw/war/`, measured unless noted)
- `shipsimulator.ShipSimulator` is a `Mode`. It is the viewer on the client and the headless simulator on the server. `aw/galaxy.py` `runShipBattle` builds a headless `Application`, creates a `ShipSimulator` from a `ShipBattle`, and loops `mode.update(globals.intervalValue)` (0.02) until it returns 0. The simulator writes results back to the galaxy (`updateMyGalaxy`). `maxCount` is 40000 ticks.
- Input is `shipbattle.ShipBattle`: a snapshot of empires, ships, captains, designs, component/hull/weapon data and a `seed`. Rolls use `ShipSimulator.getNextD100()`, which uses `Random(seed)`.
- File sizes: `ship.py` 1002, `shipsimulator.py` 812 (about half GUI), `shipdesign.py` 410, `weapon.py` 375, `quad.py` 228, `regiment.py` 212, `statistics.py` 172, `missile.py` 131, `captain.py` 113, `drone.py` 104, `kworld.py` 75.
- Tick: `kworld.update` runs `checkCollide`, then `ship.update` for each ship, then `missile.update`. `processAssaults` runs every 10 ticks. `Ship.update` order: retarget, update weapons, power and shield regen, power and lock weapons, fire, rotate, move.
- Damage: quadrants (`quad.py`). `takeHit(amount, type, enemyShip)` with type `energy` or `impact` goes through shields, then armor (with reflective or impact modifiers), then components. Direct fire rolls a D100 against the captain rank's `toHit` (`globals.rankMods`). Assault/boarding is resolved by regiment strength (`shallIAssault`, `processAssault`, `switchShipOwner`).
- **Rule changes versus the older `anw`** (read earlier from a diff, not re-read now): carriers no longer circle targets, assault ships don't need a 1.5x strength advantage, person strength is `mass/100`, and assault and regiment damage ratios were scaled. Re-read `ship.py`, `regiment.py` and `shipsimulator.py` before writing the TS rules.
- **Global `random` is used in `war/regiment.py`** (`engageRegiment`, lines 89, 92, 102) for ground combat. It is only called from `aw/system.py` `processGroundInvasion` (line 593), never from the ship simulator, so ship battles use only the seeded `Random(shipBattle.seed)`. Ground combat is not reproducible from a seed. In the TS engine every roll must go through a seeded generator.
- **Start positions of a battle come from the global `random`** when the snapshot is made (`Galaxy.setupShipsForBattle`: `random.randint`), and are stored in the snapshot. After that the simulation depends only on the snapshot and its seed (tested).
- `shipbattle.py` sets `seed = random.Random().random()`.
- The invariant "client simulation equals server result" is **not verified** for the current code. Python 3 dict order is stable, but `/` on integers changes meaning.
- TS engine risks: `Math.sin/cos/atan2` can differ between JS engines, so a browser could drift from the Node result over thousands of ticks. Options are custom deterministic trig, or a server-recorded playback. The JSON interface (snapshot in, galaxy effects and log out) is still to be defined.

## Python 3 upgrade (measured scope, nothing converted yet)
- `2to3` dry run on `Packages/` would modify 80 files. Counts: `iteritems`/`itervalues`/`iterkeys` 264 lines, `<>` 14, `has_key` 15, `print` statements in 10 files, `xmlrpclib` in 2 files, `cPickle` in 1 file.
- `2to3` does not catch: integer `/` (damage code uses `/2`, each needs `/` or `//`), `round()` and `sorted()` changes, bytes vs str on the XML-RPC and pickle paths, `dict.keys()` views.
- `func/storedata.py` pickles objects, and saves are Python 2 pickles that Python 3 can't load (no compatibility needed).
- Port `aw`, `server`, `func`, `admin`, `mail`, `util`, the data classes in `war` that stay in use, and `pathfinding`. Skip `gui`, `modes`, `client` and the Qt launcher.
- Suggested order: write tests for `aw`, `server` and `func` first (none exist), convert, then replace `war/` with the TS engine.

## Later: round-turnover notifications
Players need to be told when a round ends. This is a later item, not part of the first slices. Today the server does it by SMTP: `endRound` (`anwserver.py` line about 1508, mail at about 1546) and the "round will end in one hour" warning in `endRoundCounter` (about 1620) both call `sendSMTPMail`. The web port will need to keep this working, or add web push or in-page notices, once accounts exist.

## Web port: state
Nothing is built yet. The earlier prototype is the unmerged `origin/cherrypy` branch of `../anw` (CherryPy + Mako + PixiJS, session login, read-only map and mail). See `docs/anw-era-notes.md`. It's a pattern reference only.

Next steps:
1. Convert to Python 3 on a branch and get the server importing and running a single-player galaxy.
2. Define the JSON API and the battle snapshot/result schema.
3. Build the TS battle engine with rule tests (see the test strategy in `docs/anw-era-notes.md`).
4. Build the web frontend in slices, starting with the galaxy map.
5. Implement the accounts and game-list service that the launcher expects.

## Running the legacy Python 2 code (Docker, verified)
`compose.yaml` has a `legacy` service (profile `legacy`) built from `docker/Dockerfile.legacy`: Python 2.7.18, Twisted 18.9.0, zope.interface 4.6.0, service_identity, panda3d 1.10.6 (1.10.2 has no Linux wheel for Python 2.7), pytest 4.6.11. PyQt4 and gitpython are not installed. The repo is mounted at `/app` and `PYTHONPATH=/app/Packages`.
- Wrapper: `scripts/legacy <build|shell|run|smoke|server-test|battle-test|test>`. `smoke` runs `scripts/legacy_smoke.py` (imports plus a generated galaxy). `test` runs pytest, but no tests exist yet.
- Build: `docker compose --profile legacy build legacy`
- Run: `docker compose --profile legacy run --rm legacy python <script>` (add `-w /app/Server` to run from a subdirectory, since the code uses `../Data` and `../Database` paths).
- Verified: with `globals.serverMode = 1`, `anw.aw.galaxy`, `anw.server.anwserver`, `anw.war.shipsimulator` and `anw.client.app.Application` import, and `generate.GenerateGalaxy().genGalaxy(..., starMapFile='2player-quickstart.map', playerList=['singleplayer'])` builds a galaxy (3 empires, 31 systems) headless. Passing a real email in `playerList` needs `playerGenData`, otherwise `genEmpires` raises `UnboundLocalError`.
- Running the code can leave files in the working directory (for example `Server/client.data`). Delete them and keep them out of commits.
- Not yet run: the PyQt4 launcher (needs a display) and the Panda3D client.

## Tests
`tests/` holds characterization tests recorded from the Python 2.7 code. Run them with `scripts/legacy test tests` (about 400 tests, about 1 minute). They are written to run unchanged on Python 2.7 and Python 3: `from __future__ import print_function, division`, no `iteritems`/`has_key`, `tests/helpers.py` for str/bytes, JSON (not pickle) for any stored fixtures.
- `test_funcs.py`: `anw.func.funcs` (geometry, sorting, counting, compression, weapon arc). Tests marked INTEGER DIVISION pin Python 2 `/` behavior (`getTransportsRequired`, `getPurchaseNumFromFunds`). I checked by mutation that they fail if those divisions become true division.
- `test_storedata.py`: pickle save/load round trips and error returns.
- `test_galaxy_generation.py`: generates four small maps and checks counts (empires, systems, round), AI flags, ownership, designs and the CSV data counts (69 components, 21 hulls, 9 drone hulls, 51 weapons, 30 regiments, 42 industries).
- `test_aw_system.py`, `test_aw_empire.py`, `test_aw_galaxy.py`: resources, industry, cities, shipyards, credits, diplomacy, ship designs, research, ship movement, trade routes, market, end of round. `test_server_api.py`: login and key validation, read calls, order calls, end of turn and round, admin calls (called in-process, not over the network).
- `test_war_quad.py` (damage order shields, armor, components, structure; energy vs impact; reflective and impact armor; shield regeneration), `test_war_design.py` (cost, mass, thrust, acceleration and rotation caps, shipyard capacity, battle value, upgrade cost), `test_war_regiment.py` (ranks, casualties, bonus strength, ground combat with fixed dice), `test_war_battle.py` (battle snapshot, a lopsided battle run through the simulator, determinism from the snapshot, unarmed ships). `tests/battle_helpers.py` builds and runs battles.
- Battle tests assert outcomes that hold for any seed (a strong fleet beats a weak one), not exact tick counts.
- INTEGER DIVISION tests (marked in their names or comments): `getTransportsRequired`, `getPurchaseNumFromFunds`, `Quad.takeHit` impact `amount/2`, `Regiment.getBonusStrength`. They must still pass after the Python 3 conversion.
- Not covered: the AI (`aw/ai.py`), mail text, weapons, missiles and drones in detail (only through whole battles), boarding/assault, and the Panda3D client.
- Random output can't be pinned across Python 2 and 3 (`random.seed` gives different sequences), so tests assert counts, ranges and invariants.
- **The game code must run from a directory that has `../Data`.** `aw/galaxy.py` line 692 reads `<cwd>/../Data/captain_names.txt`. If it's missing, `System.addShip` swallows the error and returns the string `'system->addShip error'`, and generation then fails with `AttributeError: 'str' object has no attribute 'setDesiredPosition'`. The test fixture builds `<tmp>/Data` (symlink) and `<tmp>/Server` and runs from the latter.
- Many methods catch every exception and return an error string (`addShip`, the `xmlrpc_*` methods). A failure shows up far from its cause, so check the return type.
- Generation time per map (recorded): 1 to 40 s, except `4player-star.map` at 206 s (cause unknown, not investigated). The tests skip it.
- Recorded galaxy sizes (empires including neutral `0`, systems): 1player-triangle 2/34, 1player-tutorial 3/65 (round 1), 2player-quickstart 3/31, 2player-slow 3/65, 2player-star 3/74, 3player-triangle 4/34, 4player-crossing 5/93, 4player-inverted 5/64, 4player-pigmiddle 5/34, 4player-quickstart 5/29, 4player-slow 5/117, 4player-small and small-speed 5/45, 4player-star 5/73, 4player-steve 5/49, 5player-quickstart 6/57, 6player-3v3 7/119, 6player-small 7/73, 8player-2v2v2v2 9/161, 8player-4v4 9/165. Round after generation is 6 for all except the tutorial.

## Legacy behavior verified in the container
Commands: `scripts/legacy server-test` (starts `Server/main.py` on a generated galaxy and probes it over XML-RPC) and `scripts/legacy battle-test [N]` (builds an N-per-side battle and runs it four times).
- **Starting the server**: `Server/main.py -d COSMICA1 -o 8000 -e 0 -s 1` needs `~/.anw/server.config` with `[CosmicaServer]`, `serveruser` and `serverpass` (otherwise `UnboundLocalError`), and the galaxy at `../Database/COSMICA1/COSMICA1.anw`. `-e 0` skips the email test and `-s 1` is single player (no password check). Galaxy folders must contain `COSMICA` in the name to be auto-loaded.
- **Empire IDs are strings** (`'1'`). An int `1` is simply an unknown empire.
- **Login**: a wrong client version returns `{'error': 'This current game requires client version: 0.22'}`. A good login returns a compressed `str(dict)` of 16.8 KB with keys `allEmpires`, `allSystems`, `myGalaxy`, `myShips`, `myTech`, `tradeRoutes`, `marketOrders`, `shipDesignsDict`, `myCaptains`, `shipBattleDict` and others. The session key (32 hex characters) is in `allEmpires['1']['key']`; the client sends it back as `clientKey['key']`.
- **Argument order differs by method**: `getEmpireUpdate(clientKey, listAttr)`, `getGalaxyUpdate(listAttr, clientKey)`, `getSystemUpdate(listAttr, systemID, clientKey)`, `getMailUpdate(clientKey, listMailID)`. Errors come back as plain strings such as `'server->getEmpireUpdate error'`, not as XML-RPC faults.
- **The battle simulator reads its game data from `./client.data`** in the working directory (`COSMICAGame.loadClientData`), which `genGalaxy` writes. It does not use the data attached to the `ShipBattle` by `setData`, as far as I can tell. A server started from a directory without a matching `client.data` would simulate with the wrong data or fail. Run the battle probe from `Server/` and keep `client.data` until it finishes.
- **Battles write files**: `genShipBattle` pickles each battle to `../Database/<galaxy>/<id>.ship`, and the simulator writes `shipBattles<id>.log` in the working directory.
- **Battle reproducibility (one scenario)**: a 3 vs 3 battle (Virie system, 2player-quickstart galaxy) gave identical tick counts, result log and final galaxy state in four runs, with the global `random` seeded differently each time (1, 1, 99, 12345). Empire 2's three ships were destroyed at counts 1022, 1738 and 2543, and empire 1 lost none. This only shows the simulator does not depend on the global `random` in this scenario. Boarding and ground combat were not exercised, so the `regiment.py` question is still open.
- `ShipSimulator.count` ended at 40000 (`maxCount`) even when one side was wiped out much earlier. Not investigated.

## Bugs found by the tests and fixed in the Python 2 code (commit after `932d8dd`)
These were fixed in place so the Python 3 conversion starts from correct behavior. Tests now assert the fixed behavior.
- **Session key was never compared** (`_ValidateKey`). Now the key must equal the one issued at login (constant-time compare, `hmac.compare_digest`); empty, missing or old keys are rejected. Keys are 32 hex characters from `os.urandom` (they were 20 digits from `random.Random()`).
- **`setEmpire` ran `eval()` and allowed any attribute.** Now only `viewIndustry`, `viewMilitary`, `viewResources`, `viewTradeRoutes`, `simulationsLeft` and `help` can be set (these are what the old client sends), and `Root.setAttributes` plus the other server-side `eval` calls (`genMail`, `processTechOrder`, `ai.py`) use `ast.literal_eval`. `anwserver.py` line about 1537 (`eval(mail.body)`, end-of-round email) still uses `eval` on server-built text; not changed.
- **Admin password defaulted to a known string.** `globals.adminaccess` now defaults to `''` and `_isAdmin` denies every admin call unless a key was generated at startup (`Server/main.py -d`, `Client/servermain.py`).
- **Error paths raised.** `_Log` and `_ValidateKey` no longer raise for an unknown galaxy, unknown empire or missing `key` field, and a failed login returns a plain string (it returned a tuple containing a traceback, which XML-RPC cannot send).
- **The login password was written to the server log.** Removed.
- **`endRound` and `endRoundCounter` called the remote accounts server unguarded.** Now `_notifyAccountsServer` makes these calls best-effort, and skips them in single player. `end_empire_turn` uses the same helper. There is still no timeout on the remote call.
- **`getShipBattleDict`** always errored (undefined name). Fixed.
- **`cancelTechOrder`** returned an undefined name. Fixed (returns 1).
- **`System.payResources`** returned 1 even when the credit withdrawal failed. It now returns the failure string, and pays nothing.
- **Market buy orders** crashed when the buyer had no stats record for the current round. Fixed.
- **`xmlrpc_surrender`** returned nothing for an invalid key and had a wrong error text. Fixed.
- Not fixed: many methods still return an error string for a failure and `None` for some invalid-key paths (for example `sendMail` in single player); passwords are still stored and compared in plain text (`empire.password`); `Root.setAttributes` coerces types leniently.

## Conventions
- Follow existing style. Keep header comments on existing files. Don't commit `Database/` or `.pyc`.
- Keep the `serverMode` guard on GUI code in shared modules.
- Don't use the global `random` module in battle code.
- Don't run `Client/update.py` here, since it hard-resets to `origin/master`.
- Check the line endings before large diffs (`.gitattributes` exists).
