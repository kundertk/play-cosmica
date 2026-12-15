# Plan: Phase 2 (server) and Phase 3 (Arena)

Agreed with the owner in December 2026, in one question-by-question interview. It replaces the Phase 2 and Phase 3 items in
`docs/web-architecture.md` section 14. Where that document disagrees with this one, this one wins, and that document
should be updated to match. The implementation is on `phase-3`.

**Status, December 2026.** Phase 2 and the Phase 3 Arena implementation are complete. The 196 server tests and
the desktop and emulated iPhone Arena tests passed. The browser test covers two accounts, two rounds, editing a design,
submitting fleets, opening the 3D results and individual ship outcomes, rewinding a replay, and final standings. The
two-person playtest on physical devices below is still open. Phase 4 remains the full galaxy UI, starting with the map.

## Order

1. **Phase 2, server.** Accounts, game codes, admin pages, a WebSocket and the round loop. The loop is proven on the
   existing full galaxy game, with battles in the Node engine. The full galaxy game has a status page, with the map and orders planned for Phase 4.
2. **Phase 3, Arena.** The first playable mode: design ships, buy a fleet within a budget, and fight a free-for-all over
   several rounds.
3. **Phase 4 onwards.** The full galaxy game's screens, starting with the map in Three.js.

The Arena comes first because it needs far fewer screens than the full game, and it still exercises rounds, player
management, the engine and the viewer end to end.

## Phase 2: server

### Decisions

**Program and data**
- The new server is a separate program, a FastAPI app on uvicorn, with its own data folder `server-data/`.
- The old Twisted server (`Server/main.py`, `Database/`) stays untouched until the web API covers it, and is then
  retired.
- The two servers never serve the same game, and old games are not moved over.

**Code**
- `Packages/cosmica_server/`: the app, `GameService`, the database layer and migrations, and the Arena rules.
- `Packages/anw/` keeps the game rules. It changes only where the server needs a hook.
- Tests go in `tests/server/`.
- Pages go in the existing `web/` app as new routes.
- `scripts/server` is the Docker wrapper.

**Database**
- SQLAlchemy 2.0 with typed models, and Alembic migrations that run on start.
- API models (Pydantic) are separate from the tables, so private fields such as `password_hash` cannot leak into a
  response.
- Postgres stays possible later: a change of connection string plus a data copy. Avoid SQLite-only features in models
  and queries.
- Backups use SQLite's online backup for now. Postgres would use `pg_dump` instead.
- Galaxies stay in their own pickled files whichever database holds the accounts.

**Accounts**
- An account has an email address, a nickname and a password.
- Login is with email and password.
- Other players only ever see nicknames, never email addresses: not in lists, replays, rankings, logs or the API. Email
  is visible only to the account owner and to admins.
- Nicknames are unique (ignoring capitals) and can be changed.
- Passwords are hashed with argon2id, need at least 10 characters, and have no composition rules.

**Registration**
- The setting `COSMICA_REGISTRATION` is one of:
  - `invite` (the default);
  - `open` (anyone can register);
  - `closed` (only admins create accounts).
- With `invite`, every game has a short **game code**, for example `K7Q4-9XMB`.
  - The admin shares it.
  - Registering with it lands you in that game.
  - A code works until its game is full or starts.
  - The admin can make a new code if one leaks.
- The code is only needed to register. Once signed in, a player sees the open games and can join any of them.

**First admin**
- On its first start with no admin, the server generates a one-time **setup code**. It prints the code in its log and
  saves it in the data folder.
- Registering with that code creates the first admin, and the code is then deleted.
- After that, admins promote other accounts in the admin pages.

**Sessions and security**
- Sessions are kept on the server.
- The browser holds a random token in an HttpOnly, Secure, SameSite=Lax cookie. The database keeps only a hash of it.
- A session ends after 30 days without use, at logout, or when the password changes.
- Requests that change state need a custom header. Same origin only, no CORS.
- Rate limits apply to login, registration and game code attempts.
- Every game endpoint uses the empire taken from the session, never one from the request.

**Admin pages** (web pages under `/admin`)
- Create games: the kind, a map or player count, the round length, and for the Arena the budget, captain
  ranks and number of rounds.
- Start, end and delete games, and force a round end.
- See game codes and make new ones.
- List accounts, disable an account and reset a password.
- Promote an account to admin.
- See the server's status.
- Only admins create games. Player-created games come later (Phase 7 in `docs/web-architecture.md`).

**Games**
- A game has a **kind**, `galaxy` or `arena`.
- Full galaxy game:
  - The admin picks one of the 20 maps in `Data/`, which gives one slot per empire.
  - Players take the next free empire in the map's order, and can leave before the start.
  - At start the galaxy is generated, and empty slots become AI empires.

**Rounds**
- One mechanism for both kinds: a round ends when every human is done, or at the stored deadline (`round_ends_at`, UTC),
  whichever comes first.
- A check runs every minute.
- The admin can force a round end.
- Galaxy battles use `engineio.run_battles`. Arena runs one recorded battle with `engineio.run_engine`.
- `GameService` coordinates rounds under its lock. The FastAPI server uses its own accounts and game list.

**WebSocket**
- `/ws` is authenticated with the session cookie when it opens.
- Live events:
  - `game.started`;
  - `round.ended` (for the Arena: the fight is ready to watch);
  - `round.deadline` (a warning before the deadline);
  - `player.ready`, `player.joined`, and `player.left`;
  - `game.ended`.

**Development**
- The Vite dev server (port 5173) passes `/api` and `/ws` through to uvicorn (port 8000), so the iPhone keeps using one
  address.
- `scripts/dev` starts both servers, with the Python server reloading on code changes.
- Secure cookies are not stored over plain HTTP, so a development-only setting drops the Secure flag. The server refuses
  to start with it outside development mode.
- In production the Python server serves the built web files itself.

### Implemented work

1. **Skeleton.**
   - `Packages/cosmica_server/` with the FastAPI app, configuration from the environment, `/healthz` and structured logs.
   - The `scripts/server` and `scripts/dev` wrappers, a `server` service in `compose.yaml`, and the Vite proxy.
   - The FastAPI, uvicorn, SQLAlchemy, Alembic and argon2-cffi dependencies in the py3 image.
2. **Database.**
   - SQLAlchemy models and the first Alembic migration: accounts, sessions, games, memberships, game codes and the
     setup code.
   - Migrations run on start.
3. **Accounts.**
   - Register (with a game code or the setup code), log in, log out and `me`.
   - Change nickname and password.
   - Sessions, the custom header check and rate limits.
   - The first-start setup code.
4. **Games.**
   - The list (open games and mine), join and leave.
   - The game status (kind, round, deadline, players by nickname, my empire).
   - Admin create, start, end, delete and force end round.
   - Admin game codes, accounts and promotion.
5. **`GameService` and rounds.**
   - Load and save galaxies under `server-data/games/<id>/`.
   - The single lock and worker threads.
   - Galaxy generation at start, with AI for empty slots.
   - `roundEndsAt`, the per-minute check, "everyone done" ending the round, battles in the Node engine, and a backup at
     each round end.
6. **WebSocket.** Game, readiness, and round events, authentication when the connection opens, and pages that update themselves.
7. **Web pages.**
   - Register (game code or setup code), sign in and account.
   - The game list and game status page.
   - The admin pages.
   - Phone layouts from the start.
8. **Contract and tests.**
   - The OpenAPI file committed and compared in a test, with TypeScript types generated from it.
   - API tests with FastAPI's test client against generated galaxies.
   - Security tests: email never shown to others, the empire always from the session, admin only, rate limits, and
     codes that are single-game and expire at start.
   - Round tests: everyone done, deadline, force end, a battle fought.
9. **Docs.** README (commands, setup), `AGENTS.md`, and section 14 of `docs/web-architecture.md`.

### Verification

- A fresh server prints a setup code, and you become admin with it in the browser.
- You create a full galaxy game, share its code, and a second person registers with it and lands in the game.
- You start the game. Empty slots become AI, and rounds end when both players are done or at the deadline. Battles are
  fought in the Node engine, and the status page updates by itself.
- The server-backed desktop flow and emulated iPhone layout tests passed.

## Phase 3: Arena

### Decisions

**Players and tech**
- 2 to 8 players.
- Every empire has the full tech tree: all 218 techs complete.

**Designs**
- There are 30 new **stock designs**, one per hull: 21 ship hulls and 9 drone hulls. Each is built with full-tech
  components as a balanced loadout for its role (warship, carrier, assault ship, platform).
- They are checked by the game's validator (`validateShipDesign`), kept as a data file the owner can review, and
  cannot be deleted.
- Each player has a **personal design library** on their account, which lasts between games.
- A player can start from a stock design, duplicate and edit one, build one from scratch, or delete their own.
- Every design is validated by the server when saved.
- When a fleet is submitted, the game keeps its own copy of each design used, so later edits never change a past fight
  or replay.
- JSON export and import of designs, one or the whole library:
  - The file has its own version number.
  - Every imported design goes through the validator, and bad files are rejected with the reason.
  - The design library supports JSON import and export for one design or the whole library.

**Budget**
- The default cap is 1,000 Battle Value, configurable per game. The fitted price covers the hull, installed
  components, and weapons. The game computes it from credits, alloys, energy, and arrays using city production rates.
- The measured stock platform prices are 70.9 for Watchtower, 118.9 for Stardock, and 202.5 for Citadel. Their mass
  and speed match between the Python design lab and the TypeScript engine. Their stock builds carry 10, 9, and
  14 Ultra StarShip Engines respectively. Platform mobility remains a balance question.

**Ships**
- Every hull is allowed except the marine transport.
- Carriers keep their current price, with drones free. A carrier's drones add about 12% value with nuclear drones and
  34% with plasma drones. This is left to balance tuning.

**Captains**
- Every ship gets a **Lieutenant** (80% hit chance).
- Each player picks one **flagship**, which gets a **Commander** (100% hit chance, faster lock).
- The admin can change both ranks per game.
- There is no experience between rounds.
- Note for later: captain rank could cost Battle Value, so a crew of Rookies is cheaper than an Admiral.

**Game flow**
1. The admin creates an Arena game: the player count, cap, ranks, number of rounds (default 3) and round deadline.
2. Players join, and the admin starts the game.
3. Each round, every player submits a fleet: designs and counts within the cap, plus the flagship. They can change it
   until they press **Ready**.
4. A round ends when everyone is ready or the deadline passes. The default is 24 hours, with a supported range of
   1 minute to 14 days.
5. Fleets are hidden until the fight. A player who submits nothing has no ships and places last.
6. After each fight the next round starts at once.

**Rounds are fresh starts**
- The full budget again each round, with no losses carried over.
- Designs stay.
- Everyone can watch the replay before submitting again.

**The fight**
- A **free-for-all** in one battle, everyone at war with everyone. The engine already supports this through each ship's
  `targets` list.
- Round robin and knockout bracket come later, as a game setting.
- Fleets start evenly around a circle, as loose groups (like the demo "fleets" layout) facing the middle. Who starts
  where is shuffled each round, from the round's seed.
- The time limit is 5 minutes of battle time (15,000 ticks).
- Places follow the order fleets are wiped out.
- At the time limit, survivors are placed above the wiped-out fleets, ordered by the Battle Value they have left
  (design value times remaining strength, as in `Ship.getMyValue`).
- At the time limit the surviving ships **warp out**: the intro in reverse, shown by the viewer only.
- Captured ships fight for, and count for, their captor. A player whose last ship is captured is out.

**Scoring**
- Each round, one point per player outlasted: with 8 players, 1st scores 7 and last scores 0.
- Points add up over the rounds.
- Ties go to more 1st places, then to more Battle Value surviving in total.
- The final standings give the game's 1st, 2nd and 3rd.

**After a fight**
- Round results show fleet standings and a lineup with a rendered 3D portrait for each submitted design. Each design
  shows its starting ship count and a breakdown of outcomes.
- Open a design to inspect the read-only loadout and each ship’s final status. Survivors show remaining hull integrity.
  Captured survivors name their final owner. A fleet that had no opponent is marked as having had no fight.
- The lineup uses the submitted snapshots and reads outcomes from the round’s stored request and result. The replay
  links back to the fleet designs.

### Implemented work

1. **Stock designs.**
   - Write the 30 full-tech designs as a data file, validated by a test.
   - Use a full-tech design lab and start Arena without generating a galaxy map.
2. **Library.**
   - The designs table, per account and stock.
   - Endpoints to list, create, duplicate, edit and delete, with server-side validation and the Battle Value of each
     design.
3. **Designer screen.**
   - Choose a hull and drag components into the quadrant buckets around its 3D preview. On touchscreens, select a
     quadrant and tap a component. The selected quadrant also has controls for weapon mounts, facings, and launcher drones.
   - **Copy and edit** opens the new personal design directly, and **Your designs** provides an edit link.
   - Show the Battle Value and the validator's messages live.
   - Works on a phone.
4. **Fleet screen.**
   - Designs and counts against the cap ("740 of 1,000"), the flagship choice, and Ready.
   - Hidden from others until the fight.
5. **Fight.**
   - Build the free-for-all battle request: circle placement shuffled from the seed, all enemies as targets, the captain
     ranks, and a limit of 15,000 ticks.
   - Run it in the engine with a recording, and store the request, result and recording.
   - Work out places, surviving Battle Value and points.
6. **Results.**
   - A round results page with places and points, and the replay in the existing viewer.
   - The warp-out at the time limit.
   - 3D fleet lineups, read-only design snapshots, and ship-by-ship outcomes.
   - Final standings.
7. **Admin.** The Arena options in the create-game form.
8. **Tests.**
   - Placement fairness.
   - Placing order, including survivors at the time limit and captures.
   - Scoring and tie-breaks.
   - Fleets hidden before the fight, the cap enforced on the server, snapshot copies of designs, and validation of
     imports.
9. **Export and import** of designs as JSON.
10. **Docs.** README, `AGENTS.md` and `docs/web-architecture.md`.

### Remaining acceptance playtest

- You and at least one other person play an Arena game of several rounds on desktop and iPhone.
- Each round you design ships, submit a fleet within the budget, watch the free-for-all, and adapt.
- The game ends with standings.

## Not decided (later)

- Absent players in the full galaxy game: admin-set AI, players switching to AI while away, or automatic takeover after
  missed rounds (`docs/web-architecture.md` section 15).
- A server-wide Arena ranking across games.
- Arena settings for later: round robin and knockout formats, a captain rank cost in Battle Value, copying an
  opponent's design, private games that need a code to join, and choosing an empire on team maps.
- Balance tuning: carrier and drone pricing, the hold-range rule for ships (they currently fly into close range), and
  the open rule questions in `AGENTS.md`.
