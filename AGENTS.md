# AGENTS.md

Notes for AI agents working in `play-cosmica`. Facts marked "measured" or "verified" were checked on this repo (Cosmica 0.22.19, commit `64af9b5`), the latter by running the Python 2 code in the legacy container. Anything marked "unverified" was not run or read in full. Update this file as you learn more.

Older survey notes (sibling repos, web port assessment, TypeScript test strategy) are in `docs/anw-era-notes.md`. They were written from `../anw` (ANW 0.13), so re-check numbers before relying on them.

## What this is
Cosmica (NeuroJump, 2018-2019), successor of Armada Net Wars (ANW). A turn-based multiplayer space strategy game. Written by Chris Lewis (`colshag`); this is `kundertk/play-cosmica`, 27 commits, version `0.22.19` (`globals.currentVersion` + `currentVersionTag`). File headers say "All rights reserved by NeuroJump Trademark 2018", and the upstream `colshag/cosmica-python` has no license. Ask the user before publishing or redistributing.

## Decisions (from the user)
- Port the client to a **web UI served by the game server**, with an admin interface.
- Rewrite the **battle engine in TypeScript**. It is a functional port of the rules and need not match Python results. No backwards compatibility with old saves, seeds or pickles.
- The server invokes the TS engine. The browser reuses it. **The client simulation must match the server result** (accurate simulation on both sides), and finished battles must be **replayable with rewind** (see "Battle engine design requirements").
- Upgrade the server side to **Python 3**. Don't port the Panda3D client, PyQt4 launcher or old Admin GUI.
- No Google App Engine. The old launcher repos (`anwlaunch`, `anwrelease`) are dropped.

## Current state: Python 3 (converted on branch `web-port`)
- `Packages/anw` (all packages), `Server/main.py` and `Server/tools/admin.py` are now **Python 3** (tested on 3.9). The last Python 2 version is the git tag **`py2-baseline`** (commit `ab7975b`, 411 tests passing on Python 2.7). Check that tag out to run the old code (see "Running the old Python 2 code").
- Run everything in Docker: `scripts/py3 test tests` (471 tests, about 47 s), `scripts/py3 server-test`, `scripts/py3 battle-test`, `scripts/py3 smoke`, `scripts/py3 shell`. Image: `docker/Dockerfile.py3` (Python 3.9, Twisted, zope.interface, service_identity, panda3d, pytest, jsonschema; service `py3`, profile `py3`).
- `gui/`, `modes/` and `client/` were converted mechanically by `2to3` (so they import and compile) but are **not run or tested** and are not maintained. `Client/` (run.py, launcher.py, servermain.py, update.py, the PyQt4 launcher) is **still Python 2 and untouched**. The old Panda3D client will not work against this server (it speaks the old `key` format and Python 2 pickles).
- Original Python 2 runtime (from `cosmica-python/anw/build`): Python 2.7.16, PyQt4 4.11.4, panda3d 1.10.2, Twisted 18.9.0.
- No requirements file, README or CI yet.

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
- TS engine risks: `Math.sin/cos/atan2` can differ between JS engines (checked against public reports, not tested here), so the engine must use its own trig. The JSON interface (snapshot in, galaxy effects, log and keyframes out) is still to be defined.

## Battle engine design requirements (agreed with the user)
Goal: the browser and the server simulate a battle with **identical results**, and a stored battle can be **replayed and rewound**.
- **All engine state is plain data** (typed arrays or plain objects): ships, quadrants, weapons, missiles, drones, assaults, the tick counter and the random generator's state. `saveState()` and `loadState()` must round-trip exactly. The Python engine keeps state in an object graph with hidden parts, which is why it is being rewritten, not translated.
- **One tick depends only on the saved state**: no globals, no `Math.random`, no dependence on object iteration order. Fixed tick length.
- **Own deterministic math**: own `sin`, `cos`, `atan2`, `pow`, `exp` (no `Math.*` for these) and an own seeded PRNG using integer operations. Basic `+ - * / sqrt` are exact in JS and WebAssembly. Avoid NaN. Reasons: [JS trig is implementation-defined](https://stackoverflow.com/questions/79944374/should-mathjs-give-the-same-value-for-sin2-5-in-all-browsers-and-in-nodejs); WebAssembly's [NaN bits and relaxed SIMD are not deterministic](https://github.com/WebAssembly/design/blob/main/Nondeterminism.md).
- **Per battle, the server stores**: the input snapshot and seed (about 6 to 13 KB compressed in the cases measured), keyframes (full state every 200 to 500 ticks), an event log (shots, hits, kills), and a state hash every ~100 ticks plus the final result. Keyframe sizes are an estimate (a few KB to a few tens of KB each for 50 ships, so a few hundred KB typical and about 5 MB for a 40,000-tick battle); measure once the state layout exists.
- **Rewind** = load the nearest keyframe at or before the target tick and simulate forward. The browser also records keyframes and events while simulating live (design test battles), so rewind works there too.
- **Desync check**: whenever the browser simulates, it compares its state hash with the stored one. A mismatch means the two sides diverged; fall back to the stored keyframes and flag it.
- **A position-only recording is a possible lighter replay mode**, not the main design. Measured on the Python engine at 10 frames per second with ships only: 2.8 KB compressed for a 56 s, 6-ship battle and 42 KB for a 120 s, 52-ship battle. Missiles, drones, beams and hits would add to this.
- **Speed**: the Python 3 engine runs about 4,100 ticks/s with 6 ships, 1,070 with 24 and 295 with 67 (single core, 2,000-tick runs). A full 40,000-tick battle is therefore 10 s to about 2 min. Collision and targeting check every pair of ships each tick, so use a spatial grid. Language: **TypeScript (decided by the user)**; no Rust/WebAssembly benchmark first. Keep a speed target of 20,000 ticks/s at 100 ships and add a benchmark test once the rules exist. The engine core's interface stays small, so it could still move to Rust later if the target is not met.

## Engine structure and interfaces (agreed with the user)
Three separate interfaces; only the first two are designed now.
1. **Python server to Node simulator**: input = battle snapshot (+ name of the rules version), output = effects to apply to the galaxy + battle log. Python starts **one Node child process per battle** (snapshot on stdin, result on stdout), so a round with many battles runs them in parallel.
2. **Engine to storage and browser**: keyframes, event log and state hashes (see the design requirements above). The keyframe `state` is a versioned opaque blob; events use a small typed set of kinds. Contents are filled in while building the engine.
3. **Python server to browser (web API)**: game state, orders, login. Later and separate; the browser never uses interfaces 1 or 2 directly.

Layout (created; see `docs/battle-interface.md`):
```
engine/        pure TypeScript engine and its tests (Vitest). No file, network, DOM or Node-only calls.
engine-cli/    Node entry point: JSON snapshot on stdin, JSON result on stdout
schema/        JSON Schema files and example fixtures (generated from real battles)
web/           the frontend (later, not created); runs the engine in a Web Worker
```
- Engine API: `init(snapshot, rules)`, `step(n)`, `runToEnd()`, `saveState()`, `loadState()`, plus getters for events and the state hash. Python uses `runToEnd`; the browser steps, scrubs and rewinds.
- **JSON Schema is the source of truth.** TypeScript types are generated from it and Python validates against the same files.
- **Rules data** (components, hulls, weapons, drone hulls) is one versioned JSON file, loaded once by Node and the browser; each snapshot names the version it needs, so an old battle replays under the rules it was fought with.
- Node: this machine has Node 17.8, which is old and irrelevant because everything runs in Docker. Use a **Node 26** Docker service (like `py3`): 26 is the Active LTS (since 28 Oct 2026, supported to 30 Apr 2029); 24 is Maintenance LTS (to 30 Apr 2028); 22 ends 30 Apr 2027. Also run the engine tests on 24. Source: the nodejs/Release schedule, checked Dec 2026.
- **Done (Python side of interface 1)**: `Packages/anw/war/engineio.py` (`build_rules`, `build_request`, `result_from_simulator`, `apply_result`), JSON Schemas in `schema/` (rules, request, result, response envelope), fixtures from real battles in `schema/fixtures/` (regenerate with `scripts/py3 run python scripts/make_battle_fixtures.py`), and 56 tests in `tests/test_engine_interface.py`. The legacy simulator stands in for the Node engine; applying its result through JSON leaves the galaxy identical to the old in-process update (four scenarios, including transports and component losses). `engineio.run_engine` / `run_engines` start one engine process per battle (parallel, with timeouts and error codes). Not done: the rules of battle in the engine, keyframe/event/hash formats.
- **Facts found while designing it** (all from reading `shipsimulator.py` and `ship.py`): at the start of every battle each quadrant is rebuilt with full shields, armor, component hit points and ammunition, so only *which components still exist* and the ship's `currentISP` carry over between battles. After a battle the old code copied the quadrants back to the galaxy ship but **never `currentISP`**, so structure damage was forgotten; kept as is behind `engineio.APPLY_STRUCTURE_DAMAGE = False` (needs a game design decision). Transports are temporary ships built per battle from regiments in flight (`createTransportsForBattle`, design id `'12'`); destroyed ones kill up to 10 exposed regiments each, which the server handles (the engine only reports `alive`). `ShipSimulator.count` is jumped to `maxCount` when a side runs out of targets, so it cannot tell how long a battle ran.
- **Engine skeleton exists** (`engine/`, `engine-cli/`, root `package.json` with npm workspaces): schema validation (ajv), reference checks, `simulate()` that currently simulates **nothing** (every ship survives after 0 ticks), and the command. 196 Vitest tests (185 engine, 11 command) on Node 26 and on Node 24. Commands: `scripts/node install` (once), `scripts/node check` (generate types, build, typecheck, test), `scripts/node shell`. Image: `docker/Dockerfile.node` (service `node`, profile `node`; `NODE_VERSION=24` to build the Node 24 image). `node_modules/`, `dist/` are git-ignored; `package-lock.json` and `engine/src/generated/` are committed.
- **Deterministic math done** (`engine/src/math/`, 25 tests): `Rng` wraps `pure-rand` 8.4.2 (xoroshiro128+), `sin/cos/atan2` come from `@stdlib/math-base-special-*` 0.3.1 (pure JavaScript fdlibm ports), plus our `sinDeg/cosDeg`. Versions pinned; results recorded in `engine/test/vectors/golden.json` and compared bit for bit (passes on Node 26 and 24); a test fails if `engine/src` uses `Math.sin/cos/atan2/pow/exp/log/hypot/random`, `**` or the clock. I first started hand-writing these and the user asked whether an npm package exists; it did, and the hand-written trig used constants I had recalled from memory. **Check for an existing, maintained package before writing infrastructure code.**
- **Derived ship stats done** (`engine/src/derive.ts`, 79 tests): totals, per quadrant stats, weapons (operational, lock time, hard points), weapon lists, radius, range, assault strength, rank. **Verified number for number against what the Python simulator derived** for every ship of both fixture battles (`schema/fixtures/*.initial-stats.json`), and the tests were shown to fail when a formula is broken. Differences from Python are listed in `docs/battle-interface.md`. Next in the engine, in this order: movement and the spatial grid, targeting, weapons and power, damage (`Quad.takeHit`; Python tests in `tests/test_war_quad.py` are the model), boarding, missiles and drones, then state save/restore, hashes and keyframes. Rules rows in `rules.schema.json` are now strictly typed.
- **Movement, geometry and contacts done** (`engine/src/geometry.ts`, `movement.ts`, `grid.ts`, `collide.ts`; 54 tests): geometry checked against Python on 2,500 random cases, movement rule by rule, the spatial grid proven to give the same contacts in the same order as the all-pairs loop. Rules constants `battleWorldWidth/Height` (200) now live in `globals.py` and the rules file. Boundary tests were added after a deliberate off-by-one at exactly 225 degrees got past the random tests. 
- **Targeting done** (`engine/src/targeting.ts`, 26 tests, vectors from `scripts/make_targeting_vectors.py` which runs the real Python `Ship` methods on stand-in objects: nearest target with hull preferences, assault target, mode, turn direction, retarget timing, the 32 boarding-start combinations). Mutation-checked (8 mutations, all caught). Pure functions on plain data; the tick loop will own the state. A ship searches on its first tick and then every `rankMods[rank].retarget + 1` ticks (the loop must read that rule). Deliberate difference: with no target, or after an assault ship finished boarding, the mode is `escape` (Python had `self.mode == 'escape'`, a comparison that did nothing, so the mode stayed). Python also leaves `currentTarget` pointing at a dead ship when none is left; the loop should clear it. Not in this slice: clearing `alternateTargets` each tick, `tellNewFriendsToStopTargeting` and the other target list edits after a takeover (boarding slice), and the weapon's own target choice (weapons slice). Still to do in the engine, in order: weapons and power (power, shields regeneration, lock, fire, ammo), damage (`Quad.takeHit`; model: `tests/test_war_quad.py`), boarding, missiles and drones, the tick loop and `simulate()`, then state save/restore, hashes and keyframes.
- **Power, shields, lock and weapon readiness done** (`engine/src/power.ts`, `weapons.ts`; 33 tests; vectors from `scripts/make_weapon_vectors.py`, which runs the real Python `Ship.powerWeapons`, `Ship.regenShields`, `Quad.regenShields`, `Weapon.lockTarget` and `Weapon.preFireCheck` on stand-in objects, 3,100 cases). Mutation-checked: 9 of 13 mutations caught, the other 4 are equivalent code (boundary values that give the same result). Ported: available power, shield regeneration, weapon charging (anti-missile weapons first, others share equally), battery, lock timer, ammo loading, the weapon's target choice (own ship's target, nearest alternate, not ships being boarded), `preFireCheck`. **Deliberate fix**: Python's `powerWeapons` takes the *unused* part of a share off the available energy instead of the part the weapon used, so energy that should reach the batteries is lost; the TypeScript version conserves energy (tested by a property test). This makes batteries charge more than in Python, which is a balance change for the user to confirm. The vectors compare only the 626 of 800 power cases where Python's own numbers add up. Order in a tick (from Python, for the tick loop): retarget, `preFireCheck` for all weapons (using last tick's power and lock, and `alternateTargets` from last tick's contacts), clear `alternateTargets`, power = battery + generation, shields, weapons, lock, battery, fire the ready weapons, rotate, move. Not yet: firing itself (rolls, damage, missiles, drones, anti-missile shots), which comes with damage.
- The engine command is deployed as one bundle, `engine-cli/dist/cli.bundle.mjs` (esbuild, about 410 KB, starts in about 0.16 s; the unbundled build took about 1.1 s). Tests run the bundle. Python's `run_engine` should be given `['node', 'engine-cli/dist/cli.bundle.mjs', '--rules-dir', ...]`.
- Open and deferred: frontend framework and bundler, the web API, Rust/WebAssembly for the engine core (the API above is small enough to swap later).

## Python 3 conversion: what was done
Done with `2to3 -w` (without `-j`: parallel mode hung on this machine) plus these manual fixes. All are covered by the tests unless noted.
- `2to3` turned `types.StringType` into `bytes`. Replaced with `str` everywhere (`Root.setAttributes` coerced attributes to the wrong type until fixed).
- The `string` module functions (`string.split`, `upper`, `lower`) do not exist in Python 3: replaced by str methods (63 sites). They were hidden by `except: pass` blocks (tech tree loading silently produced nothing).
- Integer division: found by running the Python 2 test suite with `python -Qwarnall`, which reports every `/` on two ints that actually ran. 16 sites. Policy: counts and generation use `//` or `funcs.pydiv()` (Python 2 semantics: floor only when both are ints); battle physics use true division (`quad.takeHit` impact `amount/2`, `ship.py`, weapon arcs). Divisions the tests never executed were reviewed by hand and operate on floats. Behavior change: an **int** impact hit against shields is now halved exactly (it lost a point before).
- Data files: CSV opened as UTF-8 text; `system_names.txt` is not UTF-8 and is read as latin-1; `tech.csv` has a BOM (header row is skipped as before). Saves are pickles opened in binary mode (Python 2 saves cannot be loaded).
- `funcs.compressString/decompressString` take and return `str` (base64 text) instead of bytes. Session keys use `os.urandom(16).hex()`. `war/event.py` `__cmp__` replaced by `__lt__/__eq__`. `locale.format` replaced by `locale.format_string`. `email.MIMEText` imports renamed. `Server/main.py` writes the admin key file with `secrets` and mode 0600; `Server/tools/admin.py` reads it as text.
- `xmlrpc_getGalaxies` used a local named `list` that 2to3's `list(...)` wrapper then shadowed (AST scan for other such cases found none).
- `compare` data-class description code relied on `'text' > 0` being true in Python 2 (`componentdata.py`, `weapondata.py`): rewritten.
- Test changes for Python 3: the trade route count and starting techs depend on random numbers (Python 2 and 3 draw different sequences), so tests look techs up (`tests/helpers.ready_tech`) and assert `> 0` routes.
- Not verified: `xmlrpc_getShipBattle` (returns a pickled `ShipBattle`, now `bytes`; XML-RPC would send it as binary), `Server/main.py -s 0` multiplayer mode over the network, SMTP mail sending, the AI under long games, and everything in `gui/`, `modes/`, `client/`.

## Later: round-turnover notifications
Players need to be told when a round ends. This is a later item, not part of the first slices. Today the server does it by SMTP: `endRound` (`anwserver.py` line about 1508, mail at about 1546) and the "round will end in one hour" warning in `endRoundCounter` (about 1620) both call `sendSMTPMail`. The web port will need to keep this working, or add web push or in-page notices, once accounts exist.

## Web port: state
The Python 3 server and a test suite exist; no web API or frontend yet. The earlier prototype is the unmerged `origin/cherrypy` branch of `../anw` (CherryPy + Mako + PixiJS, session login, read-only map and mail). See `docs/anw-era-notes.md`. It's a pattern reference only.

Next steps:
1. (Done) Convert to Python 3: `Server/main.py` runs on Python 3, answers XML-RPC, and 462 tests pass.
2. Define the JSON API and the battle snapshot/result schema.
3. Build the TS battle engine with rule tests (see the test strategy in `docs/anw-era-notes.md`).
4. Build the web frontend in slices, starting with the galaxy map.
5. Implement the accounts and game-list service that the launcher expects.

## Running the old Python 2 code (reference only)
Python 2.7 service `legacy` (`docker/Dockerfile.legacy`, wrapper `scripts/legacy`). It mounts the current tree, which is now Python 3, so it only works on a checkout of tag `py2-baseline`: `git worktree add ../play-cosmica-py2 py2-baseline`, then mount that folder on `/app` (see how `docker run -v` was used for the `-Qwarnall` run: `docker run --rm -v <worktree>:/app -w /app -e PYTHONPATH=/app/Packages play-cosmica_legacy python -Qwarnall -m pytest tests`). The probe scripts in `scripts/` (`legacy_smoke.py`, `legacy_gen_galaxy.py`, `legacy_probe.py`, `legacy_battle_probe.py`, `legacy_server_test.sh`) run on both Pythons; `scripts/py3` uses them.
- Running game code leaves files in the working directory (`client.data`, `ai_*.log`, `galacticmarket.log`). Delete them and keep them out of commits.
- Panda3D 1.10.2 has no Linux wheel for Python 2.7, so the legacy image uses 1.10.6.

## Tests
`tests/` holds characterization tests recorded from the Python 2.7 code. Run them with `scripts/py3 test tests` (471 tests, about 47 s on Python 3). They were recorded on Python 2.7 and written in a Python 2/3 compatible style (`from __future__ import print_function, division`, `tests/helpers.py` for str/bytes). A few expectations changed with the Python 3 port (listed under "Python 3 conversion"); the original versions are at tag `py2-baseline`.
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
Commands (`scripts/py3` on the current tree; `scripts/legacy` on the Python 2 tag): `server-test` (starts `Server/main.py` on a generated galaxy and probes it over XML-RPC) and `battle-test [N]` (builds an N-per-side battle and runs it four times). Both give the same results on Python 2 and 3 apart from random-dependent numbers. The notes in this section were recorded on Python 2; the fixes listed after it apply to both.
- **Starting the server**: `Server/main.py -d COSMICA1 -o 8000 -e 0 -s 1` needs `~/.anw/server.config` with `[CosmicaServer]`, `serveruser` and `serverpass` (otherwise `UnboundLocalError`), and the galaxy at `../Database/COSMICA1/COSMICA1.anw`. `-e 0` skips the email test and `-s 1` is single player (no password check). Galaxy folders must contain `COSMICA` in the name to be auto-loaded.
- **Empire IDs are strings** (`'1'`). An int `1` is simply an unknown empire.
- **Login**: a wrong client version returns `{'error': 'This current game requires client version: 0.22'}`. A good login returns a compressed `str(dict)` of 16.8 KB with keys `allEmpires`, `allSystems`, `myGalaxy`, `myShips`, `myTech`, `tradeRoutes`, `marketOrders`, `shipDesignsDict`, `myCaptains`, `shipBattleDict` and others. The session key (32 hex characters) is in `allEmpires['1']['key']`; the client sends it back as `clientKey['key']`.
- **Argument order differs by method**: `getEmpireUpdate(clientKey, listAttr)`, `getGalaxyUpdate(listAttr, clientKey)`, `getSystemUpdate(listAttr, systemID, clientKey)`, `getMailUpdate(clientKey, listMailID)`. Errors come back as plain strings such as `'server->getEmpireUpdate error'`, not as XML-RPC faults.
- **The battle simulator reads its game data from `./client.data`** in the working directory (`COSMICAGame.loadClientData`), which `genGalaxy` writes. It does not use the data attached to the `ShipBattle` by `setData`, as far as I can tell. A server started from a directory without a matching `client.data` would simulate with the wrong data or fail. Run the battle probe from `Server/` and keep `client.data` until it finishes.
- **Battles write files**: `genShipBattle` pickles each battle to `../Database/<galaxy>/<id>.ship`, and the simulator writes `shipBattles<id>.log` in the working directory.
- **Battle reproducibility (one scenario)**: a 3 vs 3 battle (Virie system, 2player-quickstart galaxy) gave identical tick counts, result log and final galaxy state in four runs, with the global `random` seeded differently each time (1, 1, 99, 12345). Empire 2's three ships were destroyed at counts 1022, 1738 and 2543, and empire 1 lost none. This only shows the simulator does not depend on the global `random` in this scenario. Boarding and ground combat were not exercised, so the `regiment.py` question is still open.
- `ShipSimulator.count` ended at 40000 (`maxCount`) even when one side was wiped out much earlier. Not investigated.

## Bugs found by the tests and fixed before the conversion (commit `f3903ab`)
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
