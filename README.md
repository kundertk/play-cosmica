# Cosmica

Cosmica is a turn-based multiplayer space strategy game: the successor of Armada Net Wars (version 0.22.19), being moved
to the web. It has a Python game server and a new battle engine in TypeScript, which the server runs at the end of each
round. The browser reuses the same engine for its battle viewer.

Branches: `master` has the finished phases (Phase 1 merged in December 2026); work on a phase happens on its own branch
(now `phase-2`). The original Python 2 game is the tag `py2-baseline`.

Keep this file up to date when setup steps, commands or the layout change.

## Status

- **Game server**: the original server, converted from Python 2 to Python 3 (3.14), with its XML-RPC interface.
  It fights ship battles in the TypeScript engine by default.
- **Battle engine**: complete (movement, targeting, weapons, missiles, drones, shields and armor, boarding), with recordings
  for replay. Its results need not match the old Python simulator, but a battle always gives the same result for the same
  seed.
- **Web battle viewer** (Phase 1, done): demo battles in 3D in the browser, on desktop and iPhone. It has damage, shields,
  wrecks, the warp-in intro and a cockpit camera.
- **Web server** (Phase 2, done): FastAPI with accounts (email, nickname, password), game codes, admin pages, a WebSocket
  for live updates, and the round loop (everyone done, or a deadline) that fights battles in the engine. It runs the
  existing galaxy game, with game list, status, and admin pages.
- **Arena** (Phase 3): 2 to 8 players design ships, build fleets within a Battle Value limit, fight free-for-all rounds,
  and watch replays. The design library includes 30 stock designs and supports JSON import and export.
- **Next**: the galaxy game screens in slices. See
  `docs/plan-phase2-3.md` and `docs/web-architecture.md`, section 14.
- The old Panda3D client and the PyQt launcher are not ported. `Client/` is kept for reference.

## Requirements

Only Docker (Docker Desktop on a Mac). Everything else (Node 26, Python 3.14, the browsers for the tests) runs in containers.
Nothing is installed on the host.

## Setup

```sh
scripts/setup            # build the images, install npm packages, build the engine and the web app
scripts/setup --check    # the same, then run all the test suites
scripts/setup --no-e2e   # skip the browser-test image (a large download)
```

Run it again after a pull. It is safe to repeat, and the image builds are cached.

## Everyday commands

| What | Command |
| --- | --- |
| Web app and server for development | `scripts/dev`, then http://localhost:5173 (from a phone on the same Wi-Fi: `http://<the Mac's address>:5173`; `ipconfig getifaddr en0` shows it). It starts the Python server (reloads on code changes) and the web dev server together. The first start prints a one-time setup code in the server log and saves it in `server-data/setup-code.txt`; register with it to become the admin |
| Battle viewer only (no server) | `scripts/node dev` (the pages that need the server then show errors) |
| Web server only | `scripts/server dev` (plain-HTTP cookie, reload) or `scripts/server run` (production settings, see below) |
| Temporary HTTPS playtest | `scripts/tunnel` (starts the built app and a Cloudflare tunnel together) |
| Server tests | `scripts/server test` (or `scripts/py3 test tests/server`) |
| Browser tests against the real server | `scripts/e2e-app test server- --project=desktop --project=phone` (starts a second server on `server-data-e2e/`) |
| Regenerate the API contract | `scripts/gen-api` (writes `schema/openapi.json` and `web/src/api/schema.d.ts`; commit both) |
| Engine, command line and web tests | `scripts/node check` |
| Web tests only | `scripts/node run npm test -w web` |
| Web typecheck | `scripts/node run npm run typecheck -w web` |
| Browser tests | `scripts/e2e test <spec> --project=desktop` (projects: `desktop`, `phone`, `firefox`, `webkit`, `iphone-webkit`; specs in `web/e2e/`) |
| Python tests | `scripts/py3 test tests` |
| Long AI stock-map campaign (opt in) | `scripts/py3 run env COSMICA_STOCK_CAMPAIGN=1 python -m pytest tests/test_ai_stock_campaign.py -s -q` |
| Old game server, probed end to end | `scripts/py3 server-test` |
| Old battle simulator, repeatability probe | `scripts/py3 battle-test [ships per side]` |
| Shell in a container | `scripts/node shell`, `scripts/py3 shell` |
| Rebuild the demo battles | `scripts/make_demos.sh` (after changing the demos or an engine rule) |
| Rebuild the ship sprites | `scripts/node run npm run sprites -w web` (after changing the ship art in `Packages/anw/gui/media/`) |
| Rebuild the engine bundle | `scripts/node run npm run build -w engine-cli` |

Admins can choose **Observe empire** for a running galaxy on the Admin page. The full-screen observer shows the selected empire's view, pending orders, reports, and available intelligence without allowing changes. The Activity tab groups AI decisions by round and lets you copy them. AI activity starts recording when this feature is enabled; earlier decisions are unavailable.

The Admin page can also advance a running game by 1–100 rounds. This processes the live game's orders one round at a time; keep the page open while it runs. Stop takes effect after the current round.

## Running the web server

`scripts/server run` serves the built web app (`web/dist`, made by `scripts/setup`) and the API on port 8000. Settings are
environment variables (see `Packages/cosmica_server/config.py` and the `server` service in `compose.yaml`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `COSMICA_DATA_DIR` | `server-data` | accounts database, galaxies, rules files, backups, the setup code |
| `COSMICA_REGISTRATION` | `invite` | `invite` (a game code is needed to register), `open`, or `closed` (admins make accounts) |
| `COSMICA_ENGINE` | the Node bundle | battle engine command |
| `COSMICA_ROUND_CHECK_SECONDS` | `60` | how often deadlines are checked |
| `COSMICA_TRUST_PROXY` | `0` | take the client address from `X-Forwarded-For` (set it only behind your own reverse proxy) |
| `COSMICA_DEV`, `COSMICA_INSECURE_COOKIES` | `0` | development only: the session cookie loses its `Secure` flag so it works over plain HTTP. The server refuses to start with the second one unless the first is set |

The session cookie is `Secure`, so outside development the server must sit behind HTTPS (Caddy, nginx, a tunnel). The
data folder is `server-data/` (not `data/`: on a Mac, `data` and `Data` are the same folder). Back it up: accounts are in
`accounts.sqlite3`, each game in `games/<id>/galaxy.pickle`; copies are made at every round end.

### Temporary HTTPS playtest with Cloudflare

With Docker Desktop running, start the built app and tunnel together from the repository root:

```sh
scripts/tunnel
```

Open the public HTTPS URL printed under `trycloudflare.com` and share it with playtesters. Press Ctrl+C to stop the
tunnel and the server started by the command. If a Compose server was already running, the command uses it and leaves
it running. Restarting the tunnel gives it a new URL. If another process occupies port 8000, stop it first. Run
`scripts/setup` after pulling changes to rebuild the app served by the server. When the tunnel starts the server,
Python changes reload automatically and HTTPS cookies remain enabled. An already-running server keeps its existing
reload settings. The browser interface is served from `web/dist` and does not rebuild automatically; after interface
changes, run `scripts/node run npm run build -w web` and refresh the page.

For a temporary HTTPS tunnel to the live-reloading development interface, use `scripts/tunnel-dev` instead. It starts a
development web server on port 5173 and prints a Cloudflare URL. UI changes reload automatically; Python changes reload
when this command starts the game server. Press Ctrl+C to stop the tunnel and the services it started. This development
interface is intended for trusted playtesters.

## Battle simulator

Open **Simulator** from the top navigation. Choose 2 to 8 players and the number of randomly selected stock ships per player,
up to 128 ships total. Run the battle and use the replay controls to watch it. Enter a seed to repeat the same fleets and battle. The
simulation runs in the browser and opens the regular battle viewer. Choose a pilot and evasion settings per player, or use identical fleets and a fixed seed to compare them. See [simulator tuning](docs/simulator-tuning.md) for the available controls.

## Planet demo

Open **Game demo** in the navigation for a shared galaxy. The server creates it on first use, and all visitors can inspect it, end a turn, or reset it to its initial state. The demo is shared across visitors and persists in the server data directory. The demo includes the galaxy and planet views, research, designs, production, movement, trade, and round reports. Open **Round reports** to watch recorded battles from completed rounds. Resetting the demo clears its battle history. Additional galaxy operations are still being connected.

In planet view, the overview shows stored resources, production, available industry cities and queued industry changes for your planets. On a phone, management comes first; **Nearby map** and **Planet view** jump to the map and horizon, and the map's **Management** button returns to the controls.

Crowded trade and unit orders appear as a numbered stack near their connections. Hover or focus to reveal the orders, or click or tap to keep the list open; select an order to inspect and edit it. Hovering or focusing a marker highlights its connection; a stack highlights all of its connections until an individual order is pointed at.

On the galaxy map, hover over or keyboard-focus a planet to see its available resource and production details. Selecting a planet also shows those details in the selected-system panel, including on touch screens.
Planet size reflects its city count on the galaxy map and nearby map, following the original game's scaling with a visual cap for very large systems.
Facility symbols show industry the server has disclosed. Hover or focus a symbol for its name and counts; select one at your own planet to open that facility in the industry editor.
The Research link highlights unallocated research points. Allocation controls cap the total at the points available to that technology, including its existing allocation, and its remaining cost.
Multiple regular resource trades between the same planets can be queued, edited and cancelled independently, with separate one-time or recurring schedules. All-production routes retain the game's existing source limit.

Galaxy battle recordings, snapshots, results, and engine keyframes are kept under `server-data/games/<game-id>/battles/<round>/<battle-id>/` (the shared demo uses `server-data/demo-galaxy/battles/`). Players can view battles their empire participated in. Battles fought before recording was enabled do not have web replays.

The **Mockups** menu also includes sample screens for galaxy-game orders and management. Their shared demo queue lasts for the current visit.

**Mockups → Ship Design Lab** generates ship designs for a chosen technology age and tests them in bounded, seeded battles. Select a result to inspect its build cost and watch trial replays. Results live in the current browser visit. Opening a design as a draft uses the shared game demo's editor, where saving affects the shared demo.

Open **Mockups** and select **Galaxy and planet** to explore fictional planets using the same management view. Select a planet and use the magnifying glass (or double-click it) to open its horizon and panel. The sample supports city allocation, construction, trade and simulated turn advancement; it is local to the visit and does not change the shared game demo. The market, shipyard, military and units sections are not simulated here yet.

## Playing Arena

1. In **Admin**, create an **Arena** game. Set the player count, Battle Value limit, number of rounds, captain ranks, and round length.
2. Share the game code. Existing players can join from the game page. Start the game once at least two players have joined.
3. In **Designs**, choose **Copy and edit** on a stock ship, create a new design, or choose **Edit** under **Your designs**. Drag components onto the quadrant buckets around the 3D hull, or select a quadrant and tap a component. Select a bucket to edit its loadout.
4. In the game, add ships, choose a flagship, and select **Save and ready**.
5. Once everyone is ready or the deadline passes, open the round results to see each fleet’s 3D lineup and watch the replay. Select a design in the lineup to see what happened to each ship. The next round starts with a fresh budget. The game page shows the final standings after the last round.

The browser test exercises a two-player, two-round game. Run it with `scripts/e2e-app test server-play-arena --project=desktop --project=phone`.

## Running the old game server

`Server/main.py` is the original server (Twisted, XML-RPC). It fights ship battles at the end of each round with
`node engine-cli/dist/cli.bundle.mjs`. Build that bundle first; `scripts/setup` does it. Options:

- `--engine legacy`: use the old in-process Python simulator instead.
- `--engine "<command>"`: use another engine command.

If the engine cannot run, the server stops at startup rather than silently switching engines.
`scripts/py3 server-test` shows a complete start on a generated galaxy (`scripts/legacy_server_test.sh`).

## Layout

| Path | What |
| --- | --- |
| `Packages/anw/` | the game in Python: `aw` (galaxy, empires, AI), `war` (ships, the old battle simulator), `server` (XML-RPC), `func`, `util`, `mail`; `gui`, `modes`, `client` are the old Panda3D client (not ported) |
| `Packages/cosmica_server/` | the web server (FastAPI): `app.py` routes, `accounts.py`, `games.py` (`GameService`), `models.py`, `migrations/` |
| `Server/` | `main.py` (the old Twisted server) and its tools |
| `Data/` | game data: maps, components, hulls, weapons |
| `engine/` | the battle engine (TypeScript; deterministic math and hashing from small libraries, no I/O) |
| `engine-cli/` | its command line: battle request in on stdin, result (and optionally a recording) out |
| `schema/` | `openapi.json` (the web API) and JSON Schemas of the engine interface (rules, request, result, recording) and fixtures; TypeScript types are generated from them (`npm run gen:types`) |
| `web/` | the web app: Vite, React, Tailwind, shadcn/ui, Three.js; the battle viewer is in `web/src/viewer/` |
| `web/public/demos/` | the demo battles (requests and recordings, made by `scripts/make_demos.sh`) |
| `tests/` | Python tests (pytest); `tests/server/` tests the web server |
| `scripts/` | the Docker wrappers (`node`, `py3`, `e2e`), `setup`, and the generators for demos and test data |
| `docker/`, `compose.yaml` | the images: `node` (Node 26), `py3` (Python 3.14 with Node), `e2e` (Playwright), `legacy` (Python 2, for the old code) |
| `docs/` | `web-architecture.md` (the plan, decisions and what is built), `battle-interface.md` (server and engine contract), `anw-era-notes.md` |
| `AGENTS.md` | working notes for AI agents: conventions, findings, open questions |

## Documentation

- `docs/web-architecture.md`: goals, decisions, the server and frontend plan, the roadmap. Section 17 covers
  Phase 1 as built.
- `docs/battle-interface.md`: how the Python server and the battle engine talk (JSON in and out, versions).
- `AGENTS.md`: detailed notes on the code, the engine port and the rule questions still open.
