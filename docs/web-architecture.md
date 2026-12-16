# Web architecture plan

Status: architecture and historical decisions. The server, Arena, battle viewer and portions of the frontend have since been implemented. See the phase status below and `docs/plan-phase2-3.md`. The actionable plan for the full galaxy game is [Galaxy game implementation roadmap](galaxy-implementation-roadmap.md).

Words used: **game** is one playthrough of a map with its empires (the old code calls it a
galaxy). **Round** is one turn for all empires. **Recording** is the stored replay of one battle.

## 1. Goals and non-goals

Goals
- Players play Cosmica in a browser, including on an iPhone (iOS 26 and newer) for at least the battle viewer.
- One standalone server hosts accounts, games, rounds and battles. It runs the game rules in Python 3 and fights battles with the TypeScript engine.
- Battles can be watched as replays, shared by link, and re-simulated for development.

Non-goals (for now)
- No compatibility with the old Panda3D client, the PyQt launcher, XML-RPC or old Python 2 saves.
- No central directory of servers, no connection between servers.
- No single-player or tutorial in the first release (run the server locally and create a one-player game as admin).
- No true 3D simulation. 3D is a view of the 2D simulation.
- No email at first (designed for, built later).
- No horizontal scaling. One process, one server.

## 2. Decisions

"Decided" means the owner chose it. "Proposed" means I suggest it and it has not been discussed.

| Area | Decision | Status |
|---|---|---|
| Audience | Small multiplayer community, roughly 5 to 50 concurrent players, one server | Decided |
| Server | FastAPI on uvicorn, one process; game logic behind a `GameService` facade | Decided |
| Python | 3.14 in the Docker image (done; 3.15 waits for panda3d wheels or the end of the old simulator) | Done |
| Old API | Retire XML-RPC and Twisted once the web API covers it. No GraphQL | Decided |
| API | Versioned JSON endpoints, screen-shaped reads, command POSTs, WebSocket push, OpenAPI as the source of truth | Decided |
| Storage | Galaxy stays pickled; SQLite for accounts, game list, shares, through SQLAlchemy 2.0 with Alembic migrations (Postgres possible later) | Decided |
| Accounts | Email, nickname and password; others only ever see nicknames, email only to the owner and admins; random UUIDs; accounts are per server | Decided |
| Registration | `invite` by default (a game code, needed only to register), or `open`, `closed`; the first admin through a one-time setup code printed at first start | Decided (see `docs/plan-phase2-3.md`) |
| Email | Deferred. An `EmailSender` interface with a console backend now, SMTP later (provider chosen by configuration) | Decided |
| Games | Admin creates and starts games; empty slots become AI; player-created games later (Phase 7); games have a kind, `galaxy` or `arena` | Decided |
| Arena | First playable mode (Phase 3): full tech, design ships, a fleet within a Battle Value budget, free-for-all over several rounds | Decided (see `docs/plan-phase2-3.md`) |
| Rounds | Ends when the last human ends their turn, or at a stored end time (`roundEndsAt`), whichever comes first. Hourly checks are enough | Decided |
| Battle storage | A version-independent recording is the canonical replay (A). Re-simulating with the current engine is also possible (C) | Decided |
| Sharing | Participants and admin can always watch; any participant can create a share link (UUID v4); revocable; no expiry | Decided (defaults accepted) |
| UI | React, TypeScript, Vite, Tailwind, shadcn/ui, TanStack Table | Decided |
| Rendering | Three.js with the WebGL 2 renderer, behind a thin wrapper | Decided (renderer choice: proposed) |
| Ship visuals | 3D camera over the 2D sim; ships as extruded sprites first, models later | Decided |
| Galaxy map | Three.js too, with a top-down camera, reusing the battle viewer's camera, touch, selection and glow code (not SVG or PixiJS) | Decided (owner, December 2026) |
| Devices | Desktop first; iPhone iOS 26+ must run battles; fully responsive long term | Decided |
| First pilot | Battle viewer with canned demo battles; dev-only side by side replay vs. live re-simulation | Decided |
| Server state in the UI | TanStack Query for server data, React Router for routes | Proposed |
| Sessions | Server-side sessions in SQLite, HttpOnly cookie | Decided |
| Password hashing | argon2id, at least 10 characters | Decided |

Rejected: GraphQL (one client, and visibility rules belong in one place on the server); webpack (nothing legacy to support); Svelte (React chosen for ecosystem and tooling); Discord login (not wanted); extending Twisted (no typed contract); a mixed tunnel/central-directory design for phase 1.

## 3. System overview

```
 Browser (desktop / iPhone)                        Server (one container, one process)
 +------------------------------+   HTTPS    +--------------------------------------------+
 | React app (Vite build)       |<---------->| FastAPI (uvicorn)                          |
 |  panels: shadcn/ui, Tailwind |  JSON API  |  /api/v1/...  static files  /ws            |
 |  viewer: Three.js (WebGL 2)  |  WebSocket |   |                                        |
 |  Web Worker: engine (dev)    |            |   v                                        |
 +------------------------------+            |  GameService  (one lock, worker threads)   |
                                             |   |        |            |                  |
                                             |   v        v            v                  |
                                             | game rules  SQLite     battle runner       |
                                             | (aw/, in    (accounts, (engineio.py)       |
                                             |  memory)    games,        |                |
                                             |   |         shares)       v                |
                                             |   v                  Node engine processes |
                                             | pickled galaxy        (one per battle)     |
                                             | files, recordings                          |
                                             +--------------------------------------------+
```

A reverse proxy or tunnel (Caddy, nginx, Cloudflare Tunnel) sits in front for TLS. The application
is written to work behind any of them (see section 12).

## 4. Server

### 4.1 Process model
- One FastAPI app under uvicorn. The game rules in `Packages/anw/aw` are synchronous Python objects held in memory, one galaxy object per running game.
- **One lock.** Every change to a game takes the lock. Heavy work (end of round, saving, running battles) runs in worker threads while holding it, so the event loop stays responsive. Measured: a round on the 2 player quickstart galaxy takes about 0.1 s. Larger galaxies have not been measured.
- Read endpoints take the lock briefly (or read a per-round snapshot) so they never see a half-processed round.
- A background task checks round deadlines (every minute is cheap) and ends rounds that are due.

### 4.2 `GameService`
A plain Python module (no web code) that holds what the 53 `xmlrpc_*` methods in `server/anwserver.py` do today.
- Reads reuse the existing visibility functions in the game layer: `getAllSystemInfo(empireID)` (owned systems and systems with a trade agreement get full information, other systems get less, and a system's intel report is blank when the empire's radar does not beat the system's jamming), `getMyShips`, `getMyRegiments`, `getAllEmpireInfo`. The web API does not add its own visibility rules.
- Orders map one-to-one to the existing order methods (`moveShips`, `addIndustry`, `addTechOrder`, `addTradeRoute`, `sendMail`, ...), now taking and returning typed objects.
- The transport (FastAPI) calls `GameService` and nothing else, so the transport can be replaced and `GameService` can be tested without HTTP.
- Remove the calls to the old accounts service (`_notifyAccountsServer`, `end_round`, `end_empire_turn`).

### 4.3 Rounds
- Each game stores `roundEndsAt` (UTC) instead of counting hours down, so a restart cannot lose time.
- A round ends when every living human empire has ended its turn, or when `roundEndsAt` passes.
- The admin sets the round length (hours) per game; a server default applies.
- Warnings near the deadline are sent over the WebSocket and shown in the UI. Email warnings come with email.
- Round processing, in order: apply orders, end-of-round game logic, fight battles through the engine (section 7), apply results, save, set the next `roundEndsAt`, push events.

### 4.4 Battles at round end
Existing and tested: `engineio.run_battles(galaxy, battles, command, rules_dir)` writes the rules file, builds requests, runs one Node process per battle (four at a time) and applies each result. It is the server's default (`--engine legacy` brings back the old simulator; the py3 image includes Node). In the web server this becomes the only way battles are fought (the in-process Panda3D simulator is retired), and each battle is also recorded (section 7).

### 4.5 Python version
Done: `docker/Dockerfile.py3` is `python:3.14-slim` (3.14.11, Twisted 26.10, panda3d 1.10.16). All 481 tests, the old server probe (`scripts/py3 server-test`) and the battle probe pass unchanged; the only fix was a test fixture pytest deprecates. 3.15 is out, but panda3d has no 3.15 wheels, and the old in-process battle simulator (the server's default battle path and the reference for the engine interface tests) needs panda3d through `client/directapp.py`. Moving to 3.15 means making the Node engine the only battle path and retiring that simulator and its tests.

## 5. Data

### 5.1 SQLite (accounts and game list)
Proposed tables. Ids are random UUIDs stored as text.

| Table | Columns (main ones) |
|---|---|
| `accounts` | id, display_name (unique, case-insensitive), email (unique, nullable at first), password_hash, is_admin, created_at, disabled |
| `sessions` | id (random token hash), account_id, created_at, expires_at, last_seen, user_agent |
| `games` | id, name, map, round_length_hours, state (`open`, `running`, `finished`), created_by, created_at, started_at, galaxy_file |
| `memberships` | game_id, account_id, empire_id, joined_at (unique per game and account, and per game and empire) |
| `battles` | id, game_id, round, system_name, engine_version, rules_version, protocol, ticks, ended_by, final_hash, files_path, created_at |
| `battle_participants` | battle_id, empire_id (who may watch) |
| `shares` | token (UUID v4), battle_id, created_by, created_at, revoked_at |
| `schema_migrations` | version, applied_at |

Use a small migration runner (a numbered SQL files folder). Backups: SQLite online backup copy at each round end (section 12).

The old empire password in the game files is no longer typed by players. Web login maps an account to its empire through `memberships`; the game layer's per-empire key is generated and used internally.

### 5.2 Files
```
data/
  accounts.sqlite3
  rules/<rulesVersion>.json            written once, never changed (content hash)
  games/<gameId>/galaxy.pickle         current state, written at round end and after changes
  games/<gameId>/battles/<battleId>/
      request.json                     the engine request (small)
      result.json                      the engine result
      recording.cmcrec.gz              the version-independent recording (section 7.2)
```
Pickles are loaded only from files the server itself wrote. Never unpickle anything a user uploads.

## 6. API

### 6.1 Conventions (proposed)
- Base path `/api/v1`. Request and response bodies are JSON, validated by Pydantic. FastAPI produces the OpenAPI document; `openapi-typescript` turns it into types for the web app. A test checks that the committed OpenAPI file matches the app.
- Session cookie, no key in request bodies. State-changing requests need the cookie and a custom header (see section 11).
- Errors: one shape, `{ "error": { "code": "...", "message": "..." } }`, with sensible HTTP status codes.
- Reads are shaped per screen and already filtered for the logged-in empire. Orders are POSTs, one per kind.
- Every command that can be repeated by a double click either is idempotent or takes a client-generated id.

### 6.2 Endpoint groups (sketch, to be refined at implementation)
- Auth: `POST /auth/register`, `/auth/login`, `/auth/logout`, `GET /auth/me`.
- Games: `GET /games` (open and mine), `POST /games/{id}/join`, `GET /games/{id}` (status, round, deadline).
- Game views (the logged in empire's view): `/games/{id}/map`, `/systems/{sid}`, `/empire`, `/ships`, `/regiments`, `/captains`, `/industry`, `/research`, `/designs`, `/trade`, `/market`, `/diplomacy`, `/mail`.
- Orders: `/games/{id}/orders/...` for moves, industry, research, designs, trade routes, market orders, diplomacy, mail, captains, `end-turn`, surrender, vacation mode.
- Battles: `GET /games/{id}/battles`, `GET /battles/{id}` (metadata), `GET /battles/{id}/recording`, `GET /battles/{id}/request`, `POST /battles/{id}/share`, `DELETE /shares/{token}`.
- Public: `GET /share/{token}` (metadata) and `/share/{token}/recording`. No cookie needed. Rate limited.
- Rules: `GET /rules/{version}.json` (immutable, cacheable for a year).
- Admin (is_admin only): `/admin/games` (create, start, end, delete), `/admin/accounts` (list, disable, reset password), `/admin/games/{id}/force-end-round`.
- WebSocket `/ws`: after login, events such as `round.ended`, `round.deadline`, `mail.new`, `battle.ready`, `game.started`.

### 6.3 Visibility
Reuse the game layer (section 4.2). Replays show the whole battle, both sides. Because a share link reveals both fleets, the UI warns before creating one.

## 7. Battles and replays

### 7.1 What exists
The TypeScript engine (`engine/`) simulates a battle from a request and rules. It can save its state, hash it, emit events and write keyframes; the command can write them to a JSON-lines file with `--record-file`. See `docs/battle-interface.md`. Keyframes are full states and depend on the engine's version, so they are not the canonical replay.

### 7.2 Recording (built: engine side)
Implemented in `engine/src/recording.ts` (`RecordingWriter`, `RecordingReader`) with the file layout in `schema/recording.schema.json`. The command writes it with `--recording-file <path>` when the request has `record: true`. The file is gzipped JSON.
- Header: `format`, layout `version`, `engineVersion`, `protocol`, `rulesVersion`, battle id, seed, `tickSeconds`, the scales used, the names of the status columns, the empires (id, name, two colors) and the ship table (id, name, design, hull abbreviation, hull size, empire at the start, drone, carrier, transport, assault, weapon keys).
- Tracks: for each ship and each missile, one position and heading per tick from its first tick to its last. Positions are whole numbers (1/64 of a world unit), headings are whole numbers (0.1 degree), all written as differences from the previous tick. A ship's last tick is the tick it was destroyed in; drones start when they launch. A missile's last tick is the last one it was in flight.
- Status samples: every 25 ticks (0.5 s) and at the end, one row per ship: structure, strength, mode, target, empire, alive, battery, marines, shields and armor with their maximums per quadrant, and per weapon the charge, lock and rounds of ammunition.
- Events: the engine's typed events with their tick (shot, ams, launch, drone, hit with its layer, missileEnd, destroyed, board, boardRound, boardEnd, takeover, target).
- Size measured on the fixtures (gzipped): 12 KB for the 4 ship battle of 4,011 ticks, 8 KB for the 6 ship battle of 2,407 ticks, 10 KB for a 7 ship battle of 6,000 ticks with missiles, a drone and boarding. Large fleets are not measured yet.
- Reading needs no engine: `RecordingReader` decodes once, then gives a ship's pose, the missiles in flight, the newest status row and the events for any tick.

### 7.3 Re-simulation (C)
A stored `request.json` plus its rules file (kept by version) can be fed to the current engine in a Web Worker. Works only while the current engine still accepts the request format (`protocol`). Otherwise the UI says so. When the engine version equals the recording's, the state hashes in the header must match; a badge shows that.

### 7.4 Viewer design (the key interface)
The viewer draws "the state at tick t" from a **frame source**:
```
interface FrameSource {
  readonly header: BattleHeader        // ships, empires, tick length
  readonly lastTick: number | null     // null while still running
  frameAt(tick: number): Frame | Promise<Frame>   // positions, alive, missiles, status, events of that tick
}
```
Two implementations: `RecordingSource` (reads a recording) and `EngineSource` (a Web Worker around `Battle`, with keyframes for backward scrubbing). The viewer does not know which it has. The dev-only side by side page shows two viewers with one clock: the recording on the left, a live re-simulation on the right, with a hash badge and a "first differing tick" marker. The same viewer is the player's replay page and the public share page.

### 7.5 Engine and Python work implied
Done in the engine: the recorder hooks and `RecordingWriter`/`RecordingReader`; `ENGINE_VERSION` (in every result and recording, with a guard test that fails when the sample battles change without raising it); `STATE_VERSION` (saved states are refused when it differs); the extra events (hit layer, boarding rounds, target and mode changes).
Still to do:
- Keep rules files by version; never delete one while a battle refers to it.
- Server: store request, result and recording per battle; the `battles` and `shares` tables.
- Viewer side: the frame source interface, the `RecordingSource` over `RecordingReader`, and the `EngineSource` in a Web Worker.

## 8. Frontend

### 8.1 Repository layout (proposed)
`web/` becomes a third npm workspace next to `engine` and `engine-cli`, importing `@cosmica/engine` directly.
```
web/
  index.html  vite.config.ts  tailwind config  tsconfig
  src/
    app/        routes, layout, providers
    api/        generated OpenAPI types, fetch client, WebSocket client
    features/   one folder per area: auth, games, map, industry, research, designs, trade, market, mail, diplomacy, battles, admin
    viewer/     Three.js: scene, camera, ship visuals, effects, FrameSource, recording reader
    engine-worker/  Web Worker wrapper around the engine (EngineSource)
    ui/         shadcn/ui components copied into the repo (we own them)
  public/      ship sprite atlases, outlines
  test/        unit tests; e2e/ for Playwright
```

### 8.2 Libraries
React, React Router, TanStack Query (server data) and TanStack Table, Tailwind, shadcn/ui, Three.js, Vite and Vitest (same config), React Testing Library, Playwright. Versions pinned exactly, as in the engine package.

### 8.3 Viewer details
- Renderer: Three.js `WebGLRenderer` (WebGL 2) behind a small `Renderer` wrapper. WebGPU only if ever needed (Safari 26.4 had a WebGPU regression for at least one project).
- Camera: perspective, tilted, orbit; modes: free, follow ship, top down. Touch: one finger orbit, two fingers pan and zoom, tap selects.
- Ships: **extruded sprites.** At build time, trace each hull sprite's transparent edge into a polygon, extrude it to a thin slab, put the existing 128 px sprite on top and a darker material on the sides. 21 ship hulls and 9 drone hulls, each in 9 baked empire colors, packed into texture atlases. Instanced per hull and color.
- Visual scale is separate from the simulation radius (ship radii are 0.35 to 1.0 in a 400 by 400 arena). Weapon mounts come from the hull hard points in the rules, not from the art.
- Cosmetic motion (banking, bob, engine glow) is computed in the viewer from turn rate and acceleration.
- Effects come from events: beams, missile trails, explosions, shield flashes per quadrant, boarding.
- Interpolate between ticks (the engine runs 50 ticks per second).
- Axis convention: engine heading is a compass angle with 0 along +y. Fix the mapping to Three.js once, in one place, before any model work.
- Later: glTF models per hull, chosen by the viewer if present (draco or meshopt compression), with a tint mask replacing the baked colors.

### 8.3a Galaxy map
Drawn with Three.js like the battle viewer (decision of the owner): a top-down (orthographic or nearly so) camera over the systems, trade routes and fleets, with the viewer's pan and zoom, touch handling, tap to select and glow. The rest of the screen (empire status, system details, orders) is ordinary React and Tailwind around the canvas. Built in Phase 3, slice 1.

### 8.4 Responsive rules
Tailwind breakpoints and container queries, no fixed pixel layouts, `dvh` units, nothing that needs hover, bottom sheets (drawer) for details on small screens. Dense screens (galaxy map, market, design editor) get their own phone layouts later, one at a time.

### 8.5 Browser targets
Safari 26 and newer on iOS, current and previous versions of Chrome, Edge, Firefox and desktop Safari. Playwright runs Chromium, Firefox and WebKit, plus mobile emulation; real iPhone tests are manual. During development open the Vite dev server on the phone through the Mac's LAN address.

## 9. Admin interface
Decided for Phase 2 in `docs/plan-phase2-3.md` (web pages under `/admin`, first admin by setup code). The original proposal: list and create games (map, name, round length), start a game, force end a round, end or delete a game, list accounts, disable an account, reset a password, view server status. Absent players are an open question (section 15). The first admin is created from the command line (a script or environment setting), never through the website.

## 10. Email (later)
`EmailSender.send(to, subject, body)` with a console backend (logs the message) for development and tests, and an SMTP backend configured by environment (host, port, user, password, from). Provider can be changed without code changes. Phase 1 has no verification and no email; the admin resets forgotten passwords. When email arrives: address verification, password reset and round notices, using the existing `emailFirstTimePlayers` code as a reference.

## 11. Security (proposed)
- Passwords: argon2id (`argon2-cffi`), a minimum length, no composition rules.
- Sessions: random token in an HttpOnly, Secure, SameSite=Lax cookie; only a hash of it is stored; expire after inactivity; revoke on logout and on password change.
- CSRF: SameSite=Lax plus a required custom header on state-changing requests; same-origin only (no CORS).
- Rate limits: login and registration by IP and by account; the public share endpoints by IP.
- Authorization: every game endpoint checks membership and uses the empire derived from the session, never an id from the request; admin endpoints check `is_admin`.
- Input: Pydantic validation at every boundary; the old `setEmpire` whitelist and key checks stay.
- Share tokens: UUID v4 from the operating system's random source, compared as stored, revocable.
- Pickles only from the server's own files. Secrets (session key, SMTP password) come from environment variables, never from the repository or logs.
- Headers: a strict Content-Security-Policy (no inline scripts), `X-Content-Type-Options`, HSTS at the proxy.
- Logs: no passwords, tokens or cookies.

## 12. Deployment and operations
- One Docker image with Python, the app, the built web files and the Node engine bundle (`engine-cli/dist/cli.bundle.mjs`; a Node 24 or 26 runtime is needed for the child processes). A compose file with a data volume.
- Configuration by environment variables: data directory, base URL, secret key, engine command, default round length, later SMTP settings.
- Works behind a reverse proxy or tunnel: trust forwarded headers from a configured proxy only, support WebSocket upgrades, use relative URLs and Secure cookies, no hard-coded host. A small VPS needs no tunnel; a home machine can use Cloudflare Tunnel (stable address needs a domain) or any equivalent.
- Backups: at each round end copy `accounts.sqlite3` with SQLite's online backup and the galaxy pickle to a dated folder, keep a configurable number, document how to restore. Test the restore once.
- Health endpoint (`/healthz`), structured logs, a log line for every round end and every battle (id, ticks, engine time).
- Upgrade procedure: stop accepting orders, finish the round, back up, replace the image, start. SQLite migrations run on start.
- Local single-player: the same compose file on a player's machine, with that player as admin.

## 13. Testing
- Engine: unchanged (316 Vitest tests, Node 26 and 24, Python oracle vectors).
- Python: the 481 existing tests, plus API tests with FastAPI's test client against a generated galaxy; tests for the lock, round processing and deadlines; a committed OpenAPI snapshot compared in CI; SQLite migration tests; security tests (authorization by empire, admin only, rate limits, share revocation).
- Contract: the Python result schema and the TypeScript types already come from one schema; the API does the same through OpenAPI.
- Recording: round trip tests (engine writes, viewer reader reads), seeking tests, and a determinism test that re-simulating with the same engine version reproduces the recorded hashes.
- Frontend: component tests; Playwright end to end on Chromium, Firefox, WebKit and an iPhone-sized emulation; screenshots of the viewer for a few fixed ticks.
- Cross-browser determinism: run the engine's golden vectors and a full battle in WebKit and Firefox through Playwright.
- Performance: the engine benchmark (currently about 4,400 ticks per second at 100 ships; the 20,000 target is not met), a viewer frame-time check with 100 ships on a phone.

## 14. Roadmap

Phase 0, housekeeping
- Upgrade Python in the Docker image and fix what breaks.
- The open rule questions in `AGENTS.md` are not decided now. They are tuned after the simulator pilot exists, using it to see the effect (decision of the owner).
- Engine: position frame recorder, engine version, state version.

Phase 1, battle viewer pilot (no server): **built, see "Phase 1 as built" below.**
- `web/` workspace with Vite, React, Tailwind, shadcn/ui.
- Canned demo battles (duel, fleet, missiles against anti-missile guns, drones, boarding, one with 50 or more ships) as static JSON.
- Viewer with the frame source interface, recording writer and reader, `EngineSource` in a Web Worker.
- Controls, ship details panel, camera modes, touch input, and every effect of the old viewer (laser lines, damage text, smoke trails, explosions, target lines, mode and boarding text, selection ring). The owner wants all of them in the first version. Sound comes later.
- The dev-only side by side page.
- Exit: you are happy with the look, it is smooth on your iPhone, and the hash badge works.
- Status: the iPhone check passed (the owner, over Wi-Fi to the dev server: "runs good enough"). Still open: the hash badge in Firefox and WebKit (it never appears there; Chromium matches exactly).

Phase 2, server, and Phase 3, Arena (the first playable mode): **see `docs/plan-phase2-3.md`** (decisions, work in order, exit criteria). In short: Phase 2 is accounts, game codes, admin pages, WebSocket and the round loop, proven on the full galaxy game; Phase 3 is the Arena.

Phase 2 status: **built** (December 2026, branch `phase-2`): `Packages/cosmica_server/` (FastAPI, SQLAlchemy 2.0 + Alembic, argon2id, server-side sessions, WebSocket, round loop, `GameService`), the web pages (sign in, register, account, games, game status, admin), `schema/openapi.json` with generated types in `web/src/api/schema.d.ts`, 107 server tests in `tests/server/` and two Playwright specs (`web/e2e/server-*.spec.ts`, run by `scripts/e2e-app`). Deviations from the plan are listed in `AGENTS.md`, section "Web server (Phase 2)". Not in Phase 2: galaxy game screens and orders (Phase 4 on), Arena rules (Phase 3), email, battle recordings stored per round.

Phase 3 implementation lives in `Packages/cosmica_server/arena*.py` and `web/src/features/arena/`. The server snapshots each saved fleet so that edits to a player's personal library cannot alter a submitted fleet or finished replay. It stores the request, result, and compressed replay under the game's Arena round directory. The results page shows scoring, 3D fleet lineups, and ship-by-ship outcomes from the saved request and result. The designer uses a 3D hull preview and quadrant buckets for component placement. The full-screen viewer reads the recording and its rules version from the server. Time-limited battles include a warp-out for surviving ships.

Phase 4, the full galaxy game, in playable slices. The detailed implementation plan and current screen-reuse requirements are in [Galaxy game implementation roadmap](galaxy-implementation-roadmap.md). The original outline follows.
1. Galaxy map and empire status, read only.
2. Orders: end turn, move ships, industry. See [planet management UI notes](planet-management-notes.md) for the surface and construction mockup ideas.
3. Mail.
4. Research and ship design.
5. Trade, market and diplomacy.
6. Captains, statistics.

Phase 5, battles in the full game
- Fight and record battles at round end, store them, history list, replay page, share links, participants check.

Phase 6, polish
- Phone layouts for more screens, email (verification, reset, round notices), backups hardening, accessibility pass.

Phase 7, later
- Player-created games with caps, solo games, tutorial, glTF ship models, optional central directory, scenario builder in the viewer.

## 15. Risks and open questions

Open (to discuss)
- Absent players: the old server had an AI flag per empire, an admin-only vacation mode, surrender (permanent AI control) and a late-turn counter (`delay`). Automatic AI takeover after missed turns existed once and was commented out on purpose in `Galaxy.endRound`. Decide later whether to offer: admin sets AI control (A), players switch themselves to AI while away (B), automatic takeover after N missed rounds, off by default (C). Recommendation: all three with C off. The AI returns control when the player ends their next turn (existing behavior).
- Admin interface scope (section 9), security details (section 11), backup policy (section 12), testing approach for the web layer (section 13).
- The open rule decisions in `AGENTS.md` (weapon charging, impact versus shields, chambered ammo, lock time after promotion, structure damage persistence).
- Whether to run a statistical comparison of many seeded battles in the Python and TypeScript engines before trusting the engine for real games.
- Source headers say "All rights reserved by NeuroJump Trademark 2018": confirm that porting and publishing is fine (it is the owner's own repository).

Risks
- The large number of old screens is the biggest piece of work. Mitigation: slices, and the viewer pilot first.
- Round processing time on large galaxies with many AI empires is unmeasured. Mitigation: measure early in Phase 2; worker threads keep the API responsive.
- Engine speed target is not met (4,400 against 20,000 ticks per second at 100 ships). Mitigation: typical battles are far smaller; optimize later if needed.
- Safari WebGPU regression: stay on WebGL 2 until needed.
- Accounts service replacement is real new work with security weight; keep it small and tested.
- Art: models need an artist or generator; extruded sprites avoid this at first.
- Python: on 3.14 (supported until 2030); 3.15 is blocked by panda3d, see 4.5.

## 16. What can be reused from what exists

| Existing | Use |
|---|---|
| `Packages/anw/aw/` game logic and its tests | Unchanged; `GameService` wraps it |
| `Packages/anw/war/engineio.py` (`build_rules`, `build_request`, `apply_result`, `run_battles`, `write_rules`) | The battle runner |
| `engine/`, `engine-cli/` | Battle engine and command |
| `schema/` and the generated types | Contract for battles; the model for the API contract |
| `Packages/anw/gui/media` sprites (`<hull>_<empire>.png`) | Ship art for the extruded sprites |
| `Data/*.map`, CSV data | Maps and rules data |
| `server/anwserver.py` | Reference for the order methods, then retired |
| `docs/anw-era-notes.md` | The cherrypy prototype notes (reference only) |

## 17. Phase 1 as built

Where things are (all in `web/`, a third npm workspace):
- `src/viewer/`: the 3D view and its data side. `source.ts` (`BattleSource`: a recording read by tick, with positions smoothed between ticks, boardings and changes of owner), `playback.ts` (the clock), `scene.ts` (Three.js scene: arena, ships, missiles, overlays, camera, tap to select), `shipVisual.ts` (extruded sprites), `effects.ts` (laser lines, damage text, shield flashes, explosions, smoke, missile trails, launch and takeover rings), `particles.ts` (a point particle pool whose particles are placed from their birth tick, so pausing and scrubbing look right), `palette.ts` (the old game's colors), `assets.ts`, `loader.ts`, `compare.ts`, `BattleView.tsx`.
- `src/features/battles/`: the pages. `/` lists the demos, `/battle/<id>` is the replay page (panel on the side on desktop, in a bottom sheet on phones), `/dev/compare/<id>` is the development page with the recording next to a re-simulation in the browser; both views share one camera (`BattleScene.linkCamera`) and one clock.
- `src/engine-worker/`: the engine in a Web Worker (re-simulation for the compare page).
- `scripts/build-sprites.mjs`: makes `public/sprites/` from `Packages/anw/gui/media/<hull>b_<empire>.png` (256 px WebP copies and each hull's outline, traced with `d3-contour` and simplified with `simplify-js`). Runs on its own before `dev` and `build` when missing; not committed (4.7 MB, made from art in the repository).
- `public/demos/`: six demo battles built from the game's real designs by `scripts/make_demos.sh` (Python makes the requests, the engine command makes the recordings): duel, line battle, missile storm, drone swarm, boarding, armada (60 ships, drones make it 76). Two fronts 70 units apart; at most 7,500 ticks (2.5 minutes).

How to run: `scripts/node dev` starts Vite on port 5173 (open `http://<the Mac's LAN address>:5173` on the phone). `scripts/e2e test shots --project=desktop` (or `--project=phone`) writes screenshots of the busiest moment of every demo to `web/e2e/shots/`. `scripts/e2e test compare --project=desktop --project=firefox --project=webkit --project=iphone-webkit` checks that each browser engine re-simulates the demos exactly. `CLOSEUP=demo:ship:tick scripts/e2e test closeup` gives a close look at one ship.

Decisions made while building (not discussed):
- Ships are drawn at their true collision size (`VISUAL_SCALE` 1; the old client drew them 4 times bigger, which made fights look as if the ships sat on top of each other). Effects with a fixed size (beam widths, muzzle sparks, missiles, label heights, flash reach) were made for 4x ships and are scaled by `FX` = VISUAL_SCALE / 4; light brightness by FX squared, since a light falls off with the square of distance.
- The camera starts tilted and framed on the fleets, and keeps them framed when the view changes size until the user moves it. One finger orbits, two fingers zoom and pan, a tap selects.
- Ships that come close ease apart in height (the bigger one down), and ships bank into turns (`viewer/motion.ts`). No pitch: speed from positions rounded to 1/64 unit was too noisy and rocked the nose. Worked out from the tick alone, so pausing and scrubbing look the same; a destroyed ship's push fades over 50 ticks so its neighbors do not snap back. Beams, missiles, explosions, smoke, lines and labels follow the heights. The "Depth" switch turns it off.
- Ship shape: each hull is two rounded halves, top and belly, raised by how far each point is inside the outline (a 64 by 64 inset grid per hull in `hulls.json`, full height at 0.32 of the sprite side), drawn as a 32 by 32 grid; the sprite's see-through pixels cut the exact outline, and a thin dark seam (the outline extruded) closes the gap where the halves meet. The belly is the top mirrored, a little darker.
- Finish: lacquered metal (`MeshPhysicalMaterial` with a clear coat); a Shine slider (0 matte to 1 mirror-like, default 0.25) sets metalness, roughness, clear coat and reflection strength together (`finish()` in `shipVisual.ts`).
- Shields (`viewer/shields.ts`): a faint flattened bubble around every ship with shields; each side is as bright as that quadrant's shield is full (from the status samples, interpolated), so drained sides show as gaps. A shield hit lights the spot it struck and sends a ripple over the bubble; when a quadrant runs out (the last shield hit before hits on that side reach armor or hull, worked out in `BattleSource.collapses`) that side flares in bands and fades. "Shields" switch.
- Hull damage (`BattleSource.hullDamage`, `addDamage` in `shipVisual.ts`): hits that got past the shields wear their side of the hull (what got through to the components and structure, the hit's `through`, counts fully and armor soak half, measured against a fifth of the ship's structure; a hit's `layer` is only the first defence it met), shown as soot in a shader patch on the hull materials. The newest 12 hits leave scorch marks spread over their side; a fresh mark has a glowing rim and embers that cool over 60 ticks. Darkening dims diffuse, metal reflection and clear coat together, because the hull is lit past white and dimming the color alone does not show. Knocked-out components leave holes (`ComponentLoss`, up to 24 per ship, `holeSpot`): a black pit with a ragged torn edge, one crater per hit for ordinary parts (in the middle of the hit's scorch mark, bigger the more parts it took) and one at its hard point for each weapon. A fresh hole's edge glows and cools over 180 ticks to a lasting dull red rim; while it cools it sputters sparks (weapons longer), and every hole now and then lets out a wisp of smoke (`Effects.emitHoles`). Worn sides throw sparks; on badly worn sides the older scorch marks burn, each a steady swaying tongue of fire from its spot on the hull (its own additive particle pool whose particles fade from pale yellow to red over their life), with a red glow at the base and a thread of smoke (`Effects.emitHullFire`, under the "Smoke" switch).
- Damage numbers are off by default ("Numbers" switch) and always shown over the selected ship; the size of a hit shows in the number and size of its sparks and its flash instead.
- Sky: stars all around in three layers of size with a little color, and a few faint nebula glows (the camera mostly looks down, so stars must also be below the horizon).
- Lighting: ships use a lit, slightly metallic material with a normal map made from each sprite's painted shading (`scripts/build-sprites.mjs` writes `<hull>_normal.png`), under a hemisphere light, a main light and a small reflection map. Explosions, missile hits, anti-missile kills and laser shots and hits are flashes of light: a fixed set of 8 point lights is moved each frame to the brightest flashes (the count never changes, because three.js rebuilds shaders when it does). Bloom ("Glow") is a full screen pass, on by default on desktop and off on phones (`pointer: coarse`); "Lights" and "Glow" are switches. Measured in software rendering (relative only): the lights cost about 15 to 20% of the frame rate, the glow about as much again as everything else.
- Ships are drawn with a heading averaged over 8 ticks each side (`BattleSource.smoothFacing`), because the engine's aiming turns back and forth every tick and looked like shaking; banking is worked out from that smoothed heading.
- Boarding shows the two marine counts as numbers (the old star per two marines gets too long with large crews).
- Laser lines last 20 ticks (0.4 s) so they can be seen; the old viewer's fade times are not known in ticks.
- Wrecks (`viewer/wreck.ts`): a destroyed ship (not a drone) breaks into 2 to 6 pieces, picked at random per ship (seeded, so a battle always breaks the same way). Each piece is the whole hull drawn with a shader mask that keeps the points nearest its centre after a jagged shift, so the cracks are ragged; it keeps the hull's soot, marks and holes, glows along its fresh cracks for 1.2 s, is dark inside where the open edges show, drifts on with the ship's own motion and out from the middle, tumbles slowly in 3D, and burns away from noise with a glowing edge over its whole 10 s life, slowly at first. All of it follows from the ticks since the ship was destroyed. The explosion throws 40% fewer sparks for such ships, plus dark shards.
- Warp-in intro (`viewer/intro.ts`): the battle page's clock starts at T-2.5 s (`Playback.firstTick`; the clock shows T-2.5 … T-0.1, then the battle time). During it the ships that start the battle drop out of hyperspace, each at its own seeded moment spread over the whole intro, all sides mixed: a long blue-white streak rushing in from 160 units behind along its heading, braking hard, snapping into the ship with a flash that lights its neighbors and a ring. Ships of the system's owner (`systemOwner` in the battle request and the recording, from the Python `ShipBattle.empireID`) are at home: they are already in place. The camera starts pulled back and closes in on the opening view unless the user moves it. Purely for show: the battle starts at tick 0. The compare page plays the same intro (each side from its own recording: with the same seed they match).
- Demo layouts (`scripts/make_demo_battles.py`): 'lines' (two close lines facing each other, the first six demos) and 'fleets' (two loose groups scattered at random over a disc that grows with fleet size, 120+ units apart on a random axis, facing the enemy give or take 20 degrees: Skirmish, Fleet action and the 250-a-side Stress test, which lifts the game's 120 ships per battle cap for itself only). Empire 1 owns the demo system.
- Cockpit camera (`viewer/cockpit.ts`, "Cockpit" next to Free/Top/Follow, needs a selected ship): from inside the selected ship, looking at its current target (`BattleSource.targetOf`, from the `target` events; a dead target's last place until a new one is chosen; straight ahead when there is none). Two cameras at one spot: the world camera has a long lens that zooms itself so the target fills about a twelfth of the view (3 to 70 degrees, settling over 10 ticks), and its near plane lies past our own hull, so our ship, its muzzle sparks and its shield never block the view while our beams and missiles still leave toward the target; a wide canopy camera then draws only layer 1 over it: a faint see-through ghost of our hull (bright at the edges) with its outline in our empire's color, and our own shield bubble, from the inside and fainter, so hits on us ripple over the view. Drag to look around, wheel or pinch to zoom the lens; with "Lock" on (default) the view springs back to the target, off it looks where you drag (from the nose). Taps do not select in the cockpit. `COCKPIT_SHIP_SCALE` can draw ships smaller there; it is 1 now that ships have their true size.
- The ship panel shows shields and armor per quadrant, structure, strength, battery, marines and each weapon's charge, lock and ammunition, from the recording's status samples (every 0.5 s).
- Effects use a small seeded random number generator, so a battle looks the same every time it is played.
- Vite's dev server sends `.gz` files with `Content-Encoding: gzip`; the loader checks the first bytes and unpacks only when needed.

Not done yet: sound (decided for later), drones overlap when launched together (they leave in the same direction; engine behavior, not the viewer), a scenario builder, glTF models, the real iPhone check (only emulated so far).

