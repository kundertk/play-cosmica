> **Archived.** This is the original AGENTS.md, written from the older `../anw` repo (ANW 0.13). Numbers and layout here may not match `play-cosmica`. The current notes are in `/AGENTS.md`. Kept for the sibling-repo surveys, the web port assessment and the TS test strategy.

# AGENTS.md

> **Context note**: this file was written during a session in the older `../anw` repo (ANW 0.13). Where it says "this repo", "current code" or lists file sizes and layout, it means `../anw` unless stated. `play-cosmica` (this folder, Cosmica 0.22.19) has the same layout and is the intended base for the port (see the `play-cosmica` section). Re-verify any detail before relying on it here, especially in the battle engine, test and Python 3 sections, which were measured on `../anw`. `pytest/` exists only in `../anw`.

Project notes for AI agents. Update this file as we learn more. Mark anything unverified as such.

## Resuming in `play-cosmica`: start here
Decisions so far (all from the user): port to a web UI served by the game server (with an admin interface); battle engine rewritten in TypeScript (functional port, need not match the Python results, no backwards compatibility), invoked by the server and reused by the browser; client simulation must match the server; upgrade the server side to Python 3; no GAE; the old launcher repos (`anwlaunch`, `anwrelease`) are dropped. `play-cosmica` (Cosmica 0.22.19) is the base, not `anw`.

First steps, because most numbers and findings below were measured on `../anw` (0.13):
1. Re-measure on this repo: line counts per package, `2to3` dry-run scope, `serverMode` guard counts, and the XML-RPC method list (already known to be identical to `anw`).
2. Re-read the battle code that differs here (`war/ship.py`, `war/shipsimulator.py` (+11 lines), `war/regiment.py`, `aw/ai.py` with A* pathfinding) before specifying the TypeScript engine rules.
3. This repo has no `pytest/`. Copy `../anw/pytest/` for the `aw`, `server`, `funcs` and `admin` suites and see which still pass under Python 3 after conversion (no Python 2 on this machine).
4. Find or reimplement the accounts and game-list server that the launcher calls at `neurojump.hopto.org:8090` (not in any local repo).
5. Then continue with the plan: Python 3 baseline, API layer, TypeScript battle engine, web frontend in slices.
Sibling repos for reference: `../anw` (older), `../cosmica-python` (upstream with `anw/build/`, `anwmisc/`, longer history), `../anwlaunch`, `../anwmisc`, `../anwrelease`.

## What this is
ANW is **Armada Net Wars** (see `Client/release.txt`, www.armadanetwars.com). It is a turn-based multiplayer space strategy game. About 36k lines of Python.

## Stack (verified from imports and scripts)
- **Python 2**: `print "..."` statements and `xmlrpclib` are used. Don't apply Python 3 syntax.
- **Panda3D** (`direct`, `pandac` imports) for the client 3D UI.
- **wxPython** (`wx`) for the Admin tool.
- **XML-RPC** for client/server communication.
- **Google App Engine** (`anwgae`, a separate repo not on this machine) was used for accounts and game lists (see `Server/howto.txt`). **Decision (user): not needed.** The goal is for the server itself to expose a web interface that serves game data, with possibly an admin interface. The GAE code in this repo (`Packages/anw/gae/access.py`, 61 lines) is already a stub: `GAE` returns "valid" for every player token and no email addresses, and `LocalGAE` only changes the connection to `localhost:8090`. It is imported by `server/anwserver.py` and `aw/galaxy.py` and used by the wizards (`Server/wizard.py`, `serverwizard.py`, `main.py`). Replacing it means the server owns its own accounts, game list, game creation and email, which the stub methods hint at (`createNewGame`, `isPlayerTokenValidForGameAndEmpire`, `getEmailAddressesForUsersInGalaxy`, `endEmpireTurn`).
- No top-level README, no requirements file. Dependency versions are unknown.

## Layout
- `Packages/anw/` is the shared library. Everything imports from `anw.*`, so `PYTHONPATH` must include `Packages/`.
  - `aw`: game logic (empire, galaxy, system, AI)
  - `war`: ships and battles
  - `modes`: client UI screens
  - `gui`: widgets
  - `client`, `server`: networking
  - `gae`: App Engine integration
  - `admin`, `func`, `mail`, `util`: supporting code
- `Client/`: player game. Entry point is `run.py`. `runsingle.sh` and `servermain.py` support single-player.
- `Server/`: `main.py`, setup wizards (`wizard.py`, `serverwizard.py`), start and kill scripts, `tools/admin.py` for ending rounds.
- `Admin/`: wx/Panda3D admin GUI (`anwAdmin.py` plus one panel file per area).
- `Data/`: game data.
- `build/`: Windows packaging (py2exe, Inno Setup).
- `pytest/`: test suite.

## Graphical UI (client)
- **Frame loop**: `client/directapp.py` `DirectApplication` builds a Panda3D `Func(self.gameLoop)` interval and loops it. Each frame `gameLoop` calls `ANWGame.update(interval)` (`client/game.py`), which calls the active mode's `update`. If `update` returns 0, the app quits. Pausing a battle pauses this interval.
- **Modes**: `modes/mode.py` has the base `Mode`. Each screen is a subclass (`modemap` is the galaxy map and is the largest at about 2k lines; others are `modedesign`, `modetech`, `modemail`, `modebattle`, `modehistory`, `modemarketstats`, `modelogin`). `ANWGame.enterMode` switches modes. A mode owns `self.gui` (widgets) and `self.sims` (sprites), plus a mouse-picker (`CollisionTraverser` and ray) for selecting things.
- **Widgets** are in `gui/`, mostly one class per file. `rootbutton.py` and `rootsim.py` are the bases. `rootsim.RootSim` is a textured plane sprite. `warsim.WarSim` and `shipsim.ShipSim` extend it for ships in battle (target line, damage text, particles, explosion). `camera.py` handles camera movement, `minimap.py` and `mapmove.py` the minimap. Media is in `gui/media/`.
- **Headless switch**: `globals.serverMode` (`func/globals.py`) is 0 for the client and set to 1 by `Server/main.py`. Almost all Panda3D imports and GUI calls are wrapped in `if globals.serverMode == 0:`. Keep that guard on any new GUI code in shared modules, or the server breaks.

## Battle engine (`Packages/anw/war/`)
- **The same code runs on the client and server.** `shipsimulator.ShipSimulator` is a `Mode`. It is the battle viewer on the client and the headless simulator on the server.
- **Server side**: `aw/galaxy.py` `runShipBattle` builds a headless `Application` and a `ShipSimulator`. It then loops `mode.update(globals.intervalValue)` until it returns 0. The seed from the `ShipBattle` object makes the result deterministic.
- **Client side**: `modebattle` (ship test simulator), `modehistory` (replay of past battles) and `ANWGame` (login with a `shipBattle`) create a `ShipSimulator`. The replay fetches the `ShipBattle` from the server (`getShipBattle`), so the client re-simulates the battle from the same seed.
- **Input**: `shipbattle.ShipBattle` is a serialized snapshot: the empires, ships, captains and designs as dicts, the component, hull and weapon data, and `seed`. The simulator rebuilds `Empire`, `Captain` and `Ship` objects from it.
- **INVARIANT: a client simulation must match the server result.** This is how the game originally worked, and the user wants it kept. Any change to battle code (`war/`, plus battle-related constants in `func/globals.py`) must give the same outcome on both sides for the same `ShipBattle`.
  - All rolls go through `ShipSimulator.getNextD100()`, which uses `Random(shipBattle.seed)`. Don't use the global `random` module in battle code. Several `war/` files import `random`, so check that none of them call it.
  - Setup in `createShips` and similar methods iterates in sorted order (`funcs.sortStringList`). The per-tick code still has many plain `dict.iteritems()` loops (for example in `ship.py`, `quad.py` and `shipsimulator.py`). Python 2 gives a stable order for the same keys and insertion history, so it works today. Don't rely on dict order if the result depends on it.
  - Client and server must use the same tick `interval` (`globals.intervalValue`) and the same game data (the `ShipBattle` carries the component, hull and weapon data).
  - The code paths that differ (`serverMode`, `myGalaxy` set or not, GUI calls) must not change simulation state.
  - Not yet verified whether the invariant holds in the current code. A good check is to run the same `ShipBattle` headless and in the viewer and compare `resultList` and `count`.
- **Per tick** (`ShipSimulator.update`): it returns early if ended, if `count >= maxCount` (40000, then `endSimulation`), or if paused. Otherwise `kworld.update(interval)` runs, and every `assaultDelay` (10) ticks `processAssaults` runs.
- **`KWorld`** (`kworld.py`) is a 200x200 world that holds ships and missiles. Each update does `checkCollide`, then `ship.update`, then `missile.update`. It does collision with axis-aligned box tests (`funcs.doWeCollide`) at several radii: external, hull, weapon-retarget, and assault contact.
- **`Ship.update`** order: retarget, update weapons, compute available power (battery plus generation), regen shields, power weapons, lock weapons, fire ready weapons, rotate to target, move. Leftover power charges the batteries.
- **Damage model**: a ship has quadrants (`quad.py`). `Quad.takeHit(amount, type, enemyShip)` has type `energy` or `impact`. A hit goes through shields (SP), then armor (AP, with `reflectiveArmorModifier` or `impactArmorModifier` when the armor type matches), then internal components. Impact does half damage against shields. The hit quadrant comes from `funcs.getHitPosition`.
- **Weapons** (`weapon.py`): `fire` branches into drone launch, anti-missile (AMS), direct fire (lasers) or missile. Direct fire rolls a D100 against the captain rank's `toHit` (`globals.rankMods`). Drones on a fore-facing target get a `droneDodge` roll. `missile.py` and `drone.py` are the projectile objects.
- **Assault/boarding**: when ships touch, `shallIAssault` and `processAssaults` resolve boarding by regiment strength. A win can switch the ship's owner (`switchShipOwner`).
- **Captains** (`captain.py`) set rank, which feeds hit chance, retarget distance, shield regen and missile speed.
- Tuning constants (`rankMods`, armor modifiers, radii, `intervalValue`) live in `func/globals.py`.

## Web UI port assessment (rough, from a quick read, not a plan)
- **Size**: about 14k lines are Panda3D client code to replace (`gui/` 9.4k, `modes/` 4.1k, `client/` 0.5k). `modemap.py` (2k lines) is the main screen. `gui/media/` holds about 1.8k files (png sprites and `.egg` 3D models); the PNGs can be reused, the `.egg` models need converting.
- **Server API is already usable**: `server/anwserver.py` is a Twisted XML-RPC server with about 60 `xmlrpc_*` methods that take a `clientKey` dict and return dicts or strings. `login` returns one compressed `str(dict)` snapshot of the whole game state for that empire. A web client needs a JSON or WebSocket gateway in front of this (browsers can't use XML-RPC easily) plus the same auth key handling.
- **Game logic is already headless**: the server runs `aw/` and `war/` with `serverMode = 1`, so game rules don't depend on the UI. Only about 40 `serverMode` guards exist, mostly in `war/shipsimulator.py` (14), `war/weapon.py` (7) and `modes/mode.py`.
- **Battles are the hard part.** Today the client re-runs the simulation locally from the seed (see the invariant above). Options for the browser:
  1. Server records per-tick state and the browser only plays it back. Simplest, and the match is guaranteed. The cost is recording size and a new recording format.
  2. Port `war/` (about 4.3k lines) to JavaScript. Needs bit-exact behavior, including Python's Mersenne Twister `Random(seed)` and float math. Risky and doubles maintenance.
  3. Run the Python in the browser (Pyodide). Not possible as-is, because the code is Python 2.
- **Python 2 is a separate risk**: the whole backend (Twisted, `xmlrpclib`, `print` statements, `iteritems`, pickle via `cPickle`) is Python 2. A web port would probably also need a Python 3 migration, or keep the Python 2 server unchanged behind a gateway.
- **Pickle on the wire**: `getShipBattle` returns a pickled `ShipBattle`, which a web client can't read. It would need a JSON form.
- **Battle engine complexity**: moderate. About 3k lines carry the rules (`ship.py` 1000, `shipsimulator.py` 800 with roughly half being GUI, `weapon.py` 375, `quad.py` 228, `missile.py`, `drone.py`, `captain.py`, `kworld.py`, plus constants in `func/globals.py` and helpers in `func/funcs.py`). It uses no physics library: movement is simple velocity and turn-rate math and collision is box overlap. The difficulty is many interacting rules, not hard math.
- **Idea: run the sim in Node, invoked from Python.** The boundary is fairly clean. Input is the `ShipBattle` snapshot (convert to JSON). Output is what `ShipSimulator.updateMyGalaxy` writes back to the galaxy: which ships died, surviving ships' quad damage, captain experience, ships taken over, regiments lost in transports, plus the `resultList` log. The same JS could then also run in the browser, giving one engine for both sides.
  - **Decision (user)**: the Node/TypeScript engine does not have to reproduce the Python engine's results. It is a functional port of the rules. The Python server would invoke the Node simulator with defined inputs and outputs, and the new frontend would use the same TypeScript simulator. This drops the old RNG, integer-division and dict-order concerns. Python-era results are not a test target.
  - Still true: the client and server results must match each other (invariant above), now meaning Node on the server and the same TS in the browser.
  - Risks that remain:
    - `Math.sin`, `cos` and `atan2` are not required to give bit-identical results across JS engines (V8 vs SpiderMonkey vs JavaScriptCore) or versions. Ship rotation and aiming use them, so a browser could drift from the Node result over thousands of ticks. Options: custom deterministic trig, or have the browser play back a recording from the server instead of re-simulating.
    - No backwards compatibility is required (user decision). Old saved battles and seeds don't need to replay.
    - Rules coverage needs tests that assert the intended rules (shield, then armor, then component damage, boarding, targeting, etc.), since there is no oracle to compare against.
    - The interface needs defining: JSON in (battle snapshot) and out (the `updateMyGalaxy` effects and a log or recording). Decide between a child process per battle and a long-running service.
## Python 3 upgrade (user wants this; scoped from a read-only scan)
- This machine has `python3` 3.9.12 and `2to3`, but no `python` or `python2`. The Python 2 code cannot be run here, so there is no way to get a Python 2 test baseline locally. Plan to run the tests under Python 3 after the conversion.
- A dry run of `2to3` (no files written) would touch 106 of 183 `.py` files. The common patterns: `print` statements (about 180 lines in 25 files), `dict.iteritems` and similar (about 290), `has_key` (26), `xmlrpclib` (29, becomes `xmlrpc.client`), `cPickle` (7), `raw_input` (12), `import string` (45) and `types.*` (65), `xrange`, and `<>`.
- `2to3` does not catch these: `/` on integers (the damage code uses `amount/2`, so each division needs a decision between `/` and `//`), `round()` and `sorted()` behavior changes, bytes vs str on the XML-RPC and pickle paths, and `dict.keys()` and `.values()` now returning views.
- Python 3 dicts keep insertion order, which makes iteration order stable.
- Saved games and battles are Python 2 pickles. Python 3 cannot reliably load them, and no backwards compatibility is required.
- Third-party code: Twisted and wxPython support Python 3. Panda3D 1.10 supports Python 3, but the old `pandac.PandaModules` imports are deprecated and may be gone in newer releases. Since the client is likely to be replaced by a web UI, don't port `gui/`, `modes/`, `client/` or the Admin GUI. Port the server side (`aw`, `server`, `func`, `admin`, `mail`) and the shared `war/` data classes only if they stay in use.
- `anwgae` is being dropped, so it is not part of the upgrade. `gae/` is replaced by server-owned accounts.
- Suggested order: first run the existing server tests under Python 3 after the conversion, then the battle engine port, so there is a test suite for the Python side while the TypeScript engine replaces `war/`.
## Related repos (siblings in `/Users/kundertk/Projects/`, all Bitbucket `kundertk/*`, scanned briefly)
- **`anwlaunch`** (about 44k lines of Python): the launcher and distribution system. It is Python 2 too.
  - `launcher/`: `LauncherMain.py` and a service-injection setup with config, engine, game and profile managers, a GAE client (`gae/GAE.py`), and UI options (`WebGUI.py` with CherryPy, Mako, CSS and JS; a Tk/wx `GUI.py`; `CLIUIManager.py`). Includes a Twitter module. `launch/` builds per-OS options and starts the game.
  - `server/`: a patch/version server (`VersionManager.py`, `generatepatch.py`, `scantree.py`, `cgi-bin`). `serversetup/` has Apache, cron and a setup script. `test/` has `test_patch.py` and `test_VersionManager.py`.
  - `release/`: scripts that compile the game to `.pyc` for Python 2.5, 2.6 and 2.7 and rsync it into `../anwrelease/<version>_<pyver>`.
  - `appify/` (Mac `.app`), `cxfreeze/` (Windows) and `installers/` (Linux, OSX, Windows). The appify TODO notes that the app doesn't warn when Panda3D or wxPython is missing.
  - A web-based launcher already exists here, and a web client port could take over its role.
- **`anwmisc`** (80 MB, last commit 2014-05): assets and old material.
  - `graphics/` (446 files, including `.xcf` sources), `sounds/` (60), `fonts/`, `ownercredit/` (an unrelated "Owner Credit System" with its own README).
  - `anw-pyui/` is an older copy of the whole project layout (Admin, Client, Data, Docs, Packages, Server) that uses PyUI. `anwp/` is an older package (it has `sims` and `sl` directories that the current repo doesn't).
  - Use the graphics sources here if art for a web UI is needed. Not checked: how current these are relative to `gui/media/`.
- **Decision (user)**: `anwlaunch` and `anwrelease` were an old launcher that downloaded small code updates for the game. They are not needed once the game goes web. Don't port or maintain them. Treat them as reference only, for example for how the old update server and Python 2.5 to 2.7 builds worked.
- **`anwrelease`**: the compiled release output of `anwlaunch/release/copyRelease.sh` (415 MB working tree, 82 MB `.git`, 66 commits titled "committing current master from anw ver <sha>"; the latest is `8437a07`, the current `anw` HEAD).
  - Folders: `master_2.5`, `master_2.6`, `master_2.7` (current master, 52 MB each, `.pyc` only, no `.py`, plus the `Data` and media assets), `0.11_2.5/2.6/2.7` (the 0.11 release, with an extra `Database` dir), and `launcher_2.5/2.6/2.7` (compiled launcher, 4.6 MB each).
  - `registry` is a Python 2 pickle of the launcher's `VersionManager` that maps file SHA1 to the (version folder, path) it lives in. The patch server uses it for updates.
  - Generated output. Don't edit it by hand. Anything that changes `anw` code or assets would need to be re-released through the scripts. Pythons 2.5 and 2.6 are far past end of life, and a Python 3 upgrade or web client would make the per-version `.pyc` build and this registry obsolete.
- An earlier note here said `anwrelease` was empty. That was wrong: the clone had not finished when I looked.
- The App Engine backend (`anwgae`) mentioned in `Server/howto.txt` is not among these siblings and is no longer wanted (see Stack).

## Existing web prototype: `origin/cherrypy` branch (last commit 2016-01-23, not merged)
- **What it is**: an earlier, unfinished attempt at exactly the goal above (the server exposes a web interface). 20 commits on top of the 2014 master (`8437a07`). It touches 178 files, but most of that is vendored `Packages/cherrypy/` (126 files) and `Packages/mako/` (24 files).
- **How it works**: `Server/main.py` adds a `-w` option (web port, default 8090) and starts CherryPy next to the Twisted reactor (`start_web`), with an `ANWServer` registered through the dependency injector (`Services`). `server/webserver.py` has the controllers (`ANWWeb` index, `AuthController` login and logout with sessions, `MapAPI.systems` returning JSON, `MailAPI` inbox, message form and `sendmessage`, a `RestrictedArea` for admins that is only a placeholder). `server/auth.py` is session auth built on `_GetClientKeyWithPassword(galaxy, email, password)`. Pages are Mako templates in `web/templates/` (base, header, index, login, inbox, mailform, map). The map view is `web/static/js/map.js` (a `ViewPort` class with zoom and pan, drawing with PixiJS). Mobile-friendly inbox layout.
- **Server changes** (`server/anwserver.py`, about 200 lines): new methods `get_galaxy_names`, `getAllMail`, `getMyInfo`, `getMyEmpireInfo`, `getSystemInfo`, `getEmpireIdsAndColors`, `sendSMTPMailToEmpireID`, `_GetClientKey`, `_GetClientKeyWithPassword`, `_ValidateKey2`. `xmlrpc_login` gained a `stringcompress` flag. Email sending via GAE was removed in favor of SMTP.
- **Its own commit message states the key issue**: "really need to overhaul the server xmlrpc calls, but keeping legacy GUI support fairly important to start". The new web methods are wrappers on the XML-RPC server code, not a clean API.
- **Status**: described by the author as "playing around". The map is "fairly junky looking". No game actions beyond reading data and sending mail.
- **Other unmerged branches**: `kivy` (2017, 2 commits, a pong demo for a Kivy UI), `singleplayerui` (2014, 1 commit with single-player game list utilities). The remaining old branches (`0.8` to `0.13`, `cl80`, `kk80`, `serveradmin`, `gaemods` etc.) are release or feature lines from 2011-2014. I haven't looked at them.
- **Reuse**: the pattern (a web server in the same process as the game server, JSON endpoints, session login) is a reasonable starting point. The CherryPy 2014-era vendored copy, the Python 2 code and the Mako templates are probably not worth reusing as-is. I haven't run it.

## `../play-cosmica`: newer version of this game (user-provided; scanned, not run)
- **What it is**: "Cosmica" (NeuroJump, 2019), the renamed and evolved successor of ANW. GitHub `kundertk/play-cosmica`, 27 commits from 2019-02 to 2019-04, version `0.22.19` (`globals.currentVersion`; this repo is 0.13). Same layout (`Packages/anw/{aw,war,server,func,gui,modes,client,...}`) and about 92k lines of Python in total including a vendored `pathfinding` package.
- **Treat it as the source of truth for the port**: the rules and AI are newer here. Check which repo the user wants as the base before changing anything in either.
- **Still Python 2** (`<>`, `xmlrpclib`, `iteritems` about 264 times, `print` statements in 6 files). Same stack: Panda3D client, Twisted XML-RPC server. The `anw` XML-RPC method list is identical to this repo's (no methods added or removed in `anwserver.py`). Class renamed `COSMICAServer`.
- **What changed versus `anw`** (diff ignoring line endings; most "differing" files only change the header comment):
  - `war/`: small, about 100 changed lines, mostly header text. Real rule changes: carriers no longer keep circling (the carrier clause in `setCurrentTarget` is commented out as a balance change), assault ships no longer require a 1.5x strength advantage (`canItakeEnemyShip` removed) and ignore the `strength < 100` filter, person strength is `mass/100` instead of `mass/200`, and assault strength and regiment damage ratios are halved or scaled (`regiment.py`, `ship.py`). `shipsimulator.py` grew by 11 lines (not read).
  - `aw/`: about 540 changed lines, mostly `ai.py` (609 to 818 lines, A* pathfinding via the vendored `Packages/pathfinding` and a `galaxyMaze` grid in `galaxy.py`), plus `empire.py`, `galaxy.py` and `traderoute.py`.
  - `server/anwserver.py`: GAE removed. It adds `emailFirstTimePlayers` (SMTP) and a `serverAddress` default of `http://neurojump.hopto.org:8090`.
  - Client: a PyQt4 launcher (`Client/launcher.py`, `design.ui`, `resources_rc.py`) handles registration, login, single-player, hosting and joining. `Client/update.py` self-updates by `git fetch` and `git reset --hard origin/master`. A tutorial and many new named maps (`1player-tutorial.map`, `4player-star.map` etc. in `Data/`).
  - Removed or missing: `pytest/` is gone (no tests in this repo), as are `Admin/`, `build/`, `Packages/anw/gae` and the old numbered maps.
- **Accounts and game list now live on another server.** The launcher calls these methods on `neurojump.hopto.org:8090`: `register_new_player`, `login_player`, `request_active_multiplayer_games`, `request_my_active_servers`, `join_multiplayer_game`, `create_new_game`, `register_players_into_game`, `cont_multiplayer_server`. That server's code is not in `play-cosmica`, `anw` or `anwlaunch` (I grepped), so it is probably a separate, unfound codebase. This is the replacement for GAE. A web port would need to reimplement accounts, game list and game creation, and that list of calls is the spec (argument and return shapes are in `Client/launcher.py` lines 278 to 460, not read in full).
- **Headers say "All rights reserved by NeuroJump Trademark 2018"**: confirm with the user that porting and any AGENTS or doc updates are fine, though it is the user's own repo.

## `github.com/colshag/cosmica-python` (checked via GitHub API and a shallow clone; the clone was in `/tmp` and is deleted)
- **What it is**: the upstream "Cosmica" repo, owned by `colshag` (Chris Lewis, who wrote most of the original ANW code per file headers). Description "www.playcosmica.com". Created 2018-10-29, last push 2019-04-08, 101 commits, no license, no stars or forks. Head commit is "0.22.19 - ai improvements".
- **Layout**: `anw/` (Client, Data, Database, Packages, Server, build) plus `anwmisc/` (the same art and old material as the `anwmisc` repo). `README.md` is two lines.
- **Local clone**: `../cosmica-python` (cloned by the user, 101 commits, branches `master` and `ai`; `ai` is already merged into `master`, last commit 2019-03-04). Full comparison done against `../play-cosmica`: `Server`, `Database`, `Client`, `Data` and `Packages` are identical (ignoring line endings and `.pyc`). The only content `cosmica-python` has that `play-cosmica` lacks: `anw/build/` (installers, Windows wheels, Linux/Mac scripts), `anwmisc/` (art, old PyUI-era code and its unit tests, `ownercredit`), `README.md`, and the older 74 commits of history (from 2018-10-28). History includes deleted Python (a `launcher` dir, `Packages/selfupdate`, some old `modes` and `gui` files); not inspected. No test suite exists in the current code of either repo. The only tests are old ones inside `anwmisc/anwp` and `anwmisc/anw-pyui` (aw, func, war `unittests`).
- **Relation to `../play-cosmica`**: the `anw/Packages`, `anw/Client` and `anw/Data` trees are identical to `../play-cosmica` (no differences after ignoring line endings). `play-cosmica` is the code part of this repo with a shorter history (27 commits), and it is what the Cosmica launcher's `update.py` pulls. So there is one code base. `play-cosmica` lacks `build/` and `anwmisc/`.
- **Build and runtime environment (from `anw/build/`)**: Python **2.7.16** (64-bit MSI included), **PyQt4 4.11.4**, **panda3d==1.10.2**, **Twisted 18.9.0**, `zope.interface 4.6.0`, `gitpython`, `service_identity`. Windows installer via Inno Setup (`setupCosmica.iss`, `setup-dependencies.bat`). Linux and Mac setup scripts install `python-pip`, `python-qt4` and the pip packages above, then `getCosmica.py` clones `play-cosmica`. Git is required on the player's machine because the game updates itself with it. The installer exe was not recognised by virus scanners, so a zip route exists. Players talk on Discord.
- Panda3D 1.10.2 is a Python 2 compatible release. My earlier statement that `pandac.PandaModules` is gone in Panda3D 1.10 was too strong: it was deprecated, and the code mixes `pandac` and `panda3d` imports (21 `panda3d` import lines in `play-cosmica`). Not verified which release removes it.

## Running
- Client: `cd Client && ./run.sh` (sets `PYTHONPATH=../Packages/` and runs `python run.py`). `runmac.sh` is the Mac variant.
- Server and local test game setup: see `Server/howto.txt`. The documented local setup needs the local GAE from the separate `anwgae` repo, which is being dropped.

## Tests (current state)
- `pytest/` uses py.test. Run `pytest/testall.sh`, or a per-area script (`testaw.sh`, `testwar.sh`, `testserver.sh`, `testgae.sh`, `testfuncs.sh`, `testadmin.sh`). `testall.sh` also starts a local GAE dev server (`gaesetup.sh`).
- Not yet run. Current pass/fail state is unknown.
- **No battle tests exist.** `war/test_ship.py` has 5 live tests (ship resource value, ship value, weapon XY offset, design battle value, design tuple). `aw/test_galaxy.py` only checks that a `ShipBattle` snapshot is built and serialized. Nothing runs `ShipSimulator`, `Quad.takeHit`, weapons, missiles, drones, targeting or boarding. `testGetNearestTarget` is commented out.

## Test strategy for the TypeScript battle engine (proposed, agree before building)
Goal: no Python oracle exists, so tests must assert the intended rules directly, and catch the client/server mismatch.
1. **Rule unit tests** (small, pure, fast): `takeHit` ordering (shield, then armor, then components) for energy and impact; armor-type modifiers; impact half damage vs shields; weapon arc and range checks; hit-quadrant selection; power and battery accounting; shield regen; rank modifiers. Hand-computed expected values, one rule per test. Write the expected value from the game rules (`Data/*.csv`, `globals.py`) and note the source in a comment.
2. **Scenario tests** (tiny fixed battles): 1v1 with one weapon type, stationary and moving targets, missile vs anti-missile, drone and carrier, boarding. Assert outcomes that follow from the rules (the stronger ship wins, a ship with no weapon in arc deals no damage, a missile out of fuel expires), not exact tick counts.
3. **Determinism tests**: the same snapshot and seed twice gives an identical result and log; run on more than one Node version in CI. If the browser also simulates, run the same suite in a browser engine (for example via Playwright) and compare results. This replaces the old "client matches server" check.
4. **Property tests** (for example fast-check): no NaN or negative health, no object outside the world after settling, the ship count never increases, tick count never exceeds the cap, total damage dealt matches total damage taken.
5. **Interface contract tests**: JSON schema for input (battle snapshot) and output (galaxy effects and log or recording), validated on both the Python and TypeScript sides. Include a few canned JSON fixtures that Python tests load.
6. **Performance check**: a large battle benchmark with a time budget, to decide whether the spatial grid is needed.
7. **Python side**: tests that `Galaxy` applies the engine's output correctly (dead ships removed, damage applied, captain experience, takeovers, regiments lost). Mock the Node call.
- Open: choose the test runner (Vitest or Jest), whether to extract the shared rules into a pure TypeScript package with no I/O, and how CI runs Python 2 tests, if the old suite stays.

## Git
- Recent work was the `0.13_singleplayer` branch, now merged. It added single-player mode, a standalone server, and `ANWRunner` resolution and fullscreen arguments.
- `.gitignore` covers `*.pyc`, `*~`, `*.log`, and some IDE files.

## Open questions
- Which Python 2 and Panda3D versions are needed to run this?
- Do the tests pass, and how are they invoked from the repo root?
- Does the client/server match invariant still hold in the current code? Recent commits touched `war/` (balance changes, carrier and drone behavior), so it is worth testing.
- What lives in `Data/`, and how is it loaded?
