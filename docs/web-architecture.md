# Web architecture plan

Status: **plan, not built.** It records the decisions made in the planning discussion, and marks
every point that was proposed but not yet discussed with the owner. Nothing here is implemented
yet, apart from the battle engine, its command and the Python side of the engine interface
(see `docs/battle-interface.md` and `AGENTS.md`).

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
| Python | Upgrade the Docker image to the newest Python whose tests pass (3.13, try 3.14); currently 3.9 | Decided (do before the web work) |
| Old API | Retire XML-RPC and Twisted once the web API covers it. No GraphQL | Decided |
| API | Versioned JSON endpoints, screen-shaped reads, command POSTs, WebSocket push, OpenAPI as the source of truth | Decided |
| Storage | Galaxy stays pickled; SQLite for accounts, game list, shares | Decided |
| Accounts | Email and password with a display name; random UUIDs; accounts are per server | Decided |
| Email | Deferred. An `EmailSender` interface with a console backend now, SMTP later (provider chosen by configuration) | Decided |
| Games | Admin creates and starts games; empty slots become AI; player-created games in phase 2 | Decided |
| Rounds | Ends when the last human ends their turn, or at a stored end time (`roundEndsAt`), whichever comes first. Hourly checks are enough | Decided |
| Battle storage | A version-independent recording is the canonical replay (A). Re-simulating with the current engine is also possible (C) | Decided |
| Sharing | Participants and admin can always watch; any participant can create a share link (UUID v4); revocable; no expiry | Decided (defaults accepted) |
| UI | React, TypeScript, Vite, Tailwind, shadcn/ui, TanStack Table | Decided |
| Rendering | Three.js with the WebGL 2 renderer, behind a thin wrapper | Decided (renderer choice: proposed) |
| Ship visuals | 3D camera over the 2D sim; ships as extruded sprites first, models later | Decided |
| Devices | Desktop first; iPhone iOS 26+ must run battles; fully responsive long term | Decided |
| First pilot | Battle viewer with canned demo battles; dev-only side by side replay vs. live re-simulation | Decided |
| Server state in the UI | TanStack Query for server data, React Router for routes | Proposed |
| Sessions | Server-side sessions in SQLite, HttpOnly cookie | Proposed |
| Password hashing | argon2id | Proposed |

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
Existing and tested: `engineio.run_battles(galaxy, battles, command, rules_dir)` writes the rules file, builds requests, runs one Node process per battle (four at a time) and applies each result. `Server/main.py --engine "node .../cli.bundle.mjs"` turns it on. In the web server this becomes the only way battles are fought (the in-process Panda3D simulator is retired), and each battle is also recorded (section 7).

### 4.5 Python version
Do first. Change `docker/Dockerfile.py3`, run the 481 tests, fix what breaks, repeat on 3.14, keep the newest that passes. A pip dry run resolved all dependencies (including panda3d, Twisted, FastAPI) on 3.13 and 3.14. No removed standard-library modules are imported.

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

### 7.2 Recording (new, version independent)
Needed engine addition: a per-tick position frame callback in `Recorder`, next to keyframe, hash and events.
- Header: format version, engine version, rules version, tick length, ship table (index, id, name, hull abbreviation, empire index, design id, drone flag), empire table (id, name, colors), the battle id.
- Frames: for every tick, for every ship and missile alive, x, y, facing (quantized, for example 1/64 unit and 0.1 degree), delta encoded against the previous tick, with an alive flag for ships. New ships (drones) and missiles carry a creation record.
- Status samples every N ticks (for the details panel): structure, shields and armor per quadrant, power, weapon states.
- Events: the engine's typed events (shot, ams, launch, drone, hit, missileEnd, destroyed, board, boardEnd, takeover) with their tick.
- Additions found by reading the old Panda3D viewer (`gui/warsim.py`, `shipsim.py`, `line.py`, `explosion.py`, `smoketrail.py`), to be made in the engine:
  - `hit` gets a `layer` (`shield`, `armor` or `hull`: what absorbed the hit first). The old viewer colored floating damage text green, blue and red by it.
  - A `boardRound` event with both sides' marine counts (the old viewer drew "Assaulter = [***] Defender = [**]", a star per two marines).
  - Target and mode changes as events (target lines and mode text). Ship strength in the status samples (smoke trails begin below 99% strength and grow as strength falls).
  - Old effects to reproduce: laser lines in the empire color (a miss lands beside the target; anti-missile lines are thinner), floating damage text with the quadrant and amount, smoke trails, explosions of about 200 bits sized by hull size, target lines, mode and name text, a selection ring. Sounds (laser, missile launch, missile hit, destruction) are left for later because iOS only plays audio after a tap.
- The whole file is gzip compressed. Earlier measurement: about 3 KB for 56 s and 6 ships, about 42 KB for 120 s and 52 ships (positions only). A tuned format must be measured again.
- Seeking is by tick index; a table of byte offsets every 100 ticks makes scrubbing fast. No engine is needed to play it, which is why an iPhone can watch battles cheaply.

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
- `Recorder.frame` and a recording writer (engine side, TypeScript) plus a reader (viewer side).
- An `ENGINE_VERSION` constant written into every result and recording.
- A `version` field in the saved battle state.
- Keep rules files by version; never delete them while a battle refers to them.
- Server: store request, result and recording per battle; the `battles` and `shares` tables.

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

### 8.4 Responsive rules
Tailwind breakpoints and container queries, no fixed pixel layouts, `dvh` units, nothing that needs hover, bottom sheets (drawer) for details on small screens. Dense screens (galaxy map, market, design editor) get their own phone layouts later, one at a time.

### 8.5 Browser targets
Safari 26 and newer on iOS, current and previous versions of Chrome, Edge, Firefox and desktop Safari. Playwright runs Chromium, Firefox and WebKit, plus mobile emulation; real iPhone tests are manual. During development open the Vite dev server on the phone through the Mac's LAN address.

## 9. Admin interface
Phase 1 scope (proposed, to confirm): list and create games (map, name, round length), start a game, force end a round, end or delete a game, list accounts, disable an account, reset a password, view server status. Absent players are an open question (section 15). The first admin is created from the command line (a script or environment setting), never through the website.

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

Phase 1, battle viewer pilot (no server)
- `web/` workspace with Vite, React, Tailwind, shadcn/ui.
- Canned demo battles (duel, fleet, missiles against anti-missile guns, drones, boarding, one with 50 or more ships) as static JSON.
- Viewer with the frame source interface, recording writer and reader, `EngineSource` in a Web Worker.
- Controls, ship details panel, camera modes, touch input, and every effect of the old viewer (laser lines, damage text, smoke trails, explosions, target lines, mode and boarding text, selection ring). The owner wants all of them in the first version. Sound comes later.
- The dev-only side by side page.
- Exit: you are happy with the look, it is smooth on your iPhone, and the hash badge works.

Phase 2, server skeleton
- FastAPI app, SQLite, accounts and sessions, game list, join, admin create and start, WebSocket, the OpenAPI to TypeScript pipeline, Docker image and compose.
- Exit: register, log in, admin creates and starts a game, a player joins.

Phase 3, playable slices (each ends with something usable)
1. Galaxy map and empire status, read only.
2. Orders: end turn, move ships, industry.
3. Mail.
4. Research and ship design.
5. Trade, market and diplomacy.
6. Captains, statistics.

Phase 4, battles in the product
- Fight and record battles at round end, store them, history list, replay page, share links, participants check.

Phase 5, polish
- Phone layouts for more screens, email (verification, reset, round notices), backups hardening, accessibility pass.

Phase 6, later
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
- Python 3.9 end of life; upgrade first.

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
