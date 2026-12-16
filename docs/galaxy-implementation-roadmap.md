# Galaxy game implementation roadmap

## Goal and current starting point

Deliver a playable browser-based galaxy game using the existing Python game rules, web server, TypeScript battle engine and replay viewer. An admin can create a game, players can join, issue orders, end turns, see the results and continue through the end of a game. Email notifications are deferred. Keep in-game reports so players can understand round results.

The account, lobby, admin, round scheduling, Arena designer and battle viewer already exist. Galaxy and planet navigation, management screens and the research tree have working mockups. Most galaxy orders and reads still need web API integration. The demo uses sample values and does not currently apply game rules. The planet demo has its own state, and several management screens are basic placeholders. Do not treat a mockup action as evidence that a live order exists.

## Screen reuse and demo mode

- [ ] Extract presentation and interaction components from each mockup as it is connected to the game. The live screen and the mockup should render the same components with different data and action providers.
- [ ] Keep a discoverable Mockups workspace with representative, resettable demo scenarios. Allow the interactions needed to inspect the screen without requiring a live game or account.
- [ ] Connect demo actions to coherent sample state for the relevant workflow. Label simulated results and avoid presenting sample production or order outcomes as game rules.
- [ ] Keep sample data at the demo boundary. Live providers use the authenticated game API and server rules. Handle loading, empty, error and rejected-order states in shared screens.
- [ ] Preserve desktop and phone interactions, including touch controls and accessible labels. Test shared screens in both demo and live entry points as they are integrated.

## Playable game demo

The app offers a **Game demo** that can be shown to the original creator to communicate progress. It is one shared, single-player sandbox galaxy, available to everyone without signing in. It starts from a specific, representative galaxy state and uses the same screen components, API and game rules as the live game. Anyone using the sandbox can issue orders, end the turn or reset the galaxy. All visitors see the same state and each other's changes. The individual mockup views remain available for inspecting particular screens.

- [ ] Define a named starting scenario with a consistent empire, connected planets, resources and production, research progress, designs, fleets, routes, orders and round number. Include both a developed planet and a pristine planet.
- [ ] Use one shared demo game state across the galaxy map, planet view, research, designs, movement, production, trade, reports and order review. A change made in one view appears in the others and survives navigation.
- [ ] Let a visitor play through a representative full round: inspect planets, queue industry and movement, allocate research, work with a design, set up or cancel a trade route, review orders, end the turn and inspect the resulting reports and changed map and planets.
- [ ] Run orders and end-turn processing through the real galaxy rules and server. Clearly identify any scripted or simplified behavior while those rules are being connected.
- [ ] Provide a clear reset that restores the original galaxy, round, orders and results for everyone. Serialize reset with game actions and round processing so simultaneous visitors cannot leave inconsistent state.
- [ ] Make the shared demo accessible with default credentials and without creating a personal account. Keep it visibly identified and separate from other games and accounts. All visitors can advance or reset it.
- [ ] Persist the shared demo state across navigation, reloads and server restarts until reset.
- [ ] Check the complete walkthrough on desktop and phone, including two visitors observing the same orders and round, order edits and cancellation, end-turn results, restart and reset.

Progress (current branch): the Game demo navigation opens a shared, lazily created galaxy using the real game generator and rules. Its map, end-turn and reset endpoints use a persistent isolated snapshot, serialized by the game lock. The initial snapshot is generated on first use and remains the reset target across restarts. The page refreshes periodically so other visitors see changes. Server tests cover two visitors, advancing and resetting; browser tests cover the public entry and controls with a mocked API. The initial state is generated once per server data directory rather than shipped as a fixed scenario, and the full-round workflow is not yet implemented. The planet construction demo and other mockup order queue still have separate state. The real system horizon is accessible from the demo map, and the demo links to the separate management mockups. City production, research, industry construction and unit movement now use shared real game state, and the round reports screen reads the empire mailbox. Connect remaining orders, reports, designs and the other management screens before presenting it as a complete playable round.

## Implementation slices

### 1. Enter a live galaxy and inspect it

Progress (current branch): `GET /api/v1/games/{id}/map` returns membership-scoped system data using `Galaxy.getAllSystemInfo` under the game lock. Its OpenAPI and generated web types are checked in. The running galaxy status page links to a read-only map showing real positions, connections, ownership, city counts, permitted resource values and production. It uses the same pan, zoom and minimap component as the planet demo, and expands the map canvas as the galaxy grid grows. Selecting a system shows its known resources. A focused server test covers membership and resource visibility, and desktop/phone browser checks cover the map and existing planet demo. The browser test uses a mocked API; a complete real-server browser playthrough remains to be checked. The selected system opens the shared generated horizon with visible resource and modeled industry data. A connected-system minimap permits jumps between neighbors. The galaxy map initially centers on the largest owned system, matching the original client, and returns centered on the planet just visited. Terrain templates are illustrative, and only six industry families have landmarks. The map currently uses generic planet colors and lacks industry icons, fleets, routes and order controls. The shared sandbox map, round/reset controls, city production, research, construction and movement exist; remaining galaxy orders and full demo/live screen unification remain outstanding.

- [ ] Connect a running galaxy game from the lobby to a game workspace. Show empire, round and turn readiness, with a route back to the lobby.
- [ ] Add authenticated, typed reads for the player's galaxy overview and selected system through the existing game service. Reuse existing visibility and intelligence rules. Verify that another empire's hidden state is not returned.
- [ ] Use the map mockup to show real planets, connections, ownership, city counts, known resources and production, industry indicators, fleets, regiments and trade routes as visibility permits. Keep pan, minimap and map-to-planet navigation.
- [ ] Use the generated horizon for each system. Show known owner, resources, production, facilities and connected neighbors in the side panel. Keep landmark interaction and return-to-map navigation.
- [ ] Verify a player can sign in, join or reopen a running game, inspect owned and foreign systems, and refresh without leaking hidden information.

### 2. Orders, movement and planet development

Progress: city production allocation is implemented in the real planet panel for the shared demo and authenticated games. Typed read/write endpoints validate ownership and city totals, persist the allocation and apply the existing production rules at round end. The server checks membership and rejects updates after a player ends their turn. Automated server checks cover invalid allocations, ownership, persistence, shared demo state, round production and reset. The planet panel now lists owned ships and regiments and supports selecting units, ordering movement and cancellation in both the shared demo and live games. Movement uses the existing game rules, validates ownership, and handles repeated requests without duplicating movement. Demo server tests cover a real regiment and browser checks cover the panel with a mocked API. The UI currently lists all systems as destinations and lets the server explain rule failures. Construction orders now reserve the original industry costs and city capacity, appear in the planet queue and construction scene, and complete during round processing. Setting a new queued total replaces the old order and zero cancels it with a refund. Server tests cover reservation, rejection, cancellation and completion. This queued construction adapts the legacy immediate-build rule to the requested next-turn behavior. Removal and upgrades, map fleet and transit symbols, and unified order review remain to be built.

- [ ] Add the API and service boundary for reading pending orders and submitting or cancelling supported orders. Derive empire identity from the session, validate against existing rules and keep game state consistent on errors or repeated requests.
- [ ] Connect industry and city production controls to actual capacity, costs, resource availability, prerequisites, queues and turn results. Show pending construction in the planet view and completed facilities after resolution.
- [ ] Add fleet and regiment lists, individual and bulk selection, destinations, movement and cancellation. Show units at planets and in transit on the map.
- [ ] Connect turn readiness and pending-order review to the existing round loop. Show rejected orders and refresh the game after a round resolves.
- [ ] Provide in-game round reports for orders, production and movement. Verify a complete turn, including a rejected order and a cancelled order, across reload and round resolution.

### 3. Research, designs and production

Progress: the shared research tree now accepts live empire progress and orders through authenticated and shared-demo endpoints. Allocations set a total, including reducing it to zero, and use the existing research rule validation and round processing. The API enforces available points and technology capacity. Desktop and phone checks cover the live demo screen using mocked responses. Server tests cover real shared allocations and replacement. Further work: verify a full round and multiplayer access in a live browser, connect technology restrictions to the designer and implement shipyard and regiment orders.

- [ ] Connect the research tree to the empire's actual technology, prerequisite requirements, accumulated points, available research and current orders. Preserve the node indicators, pan, zoom and touch-friendly allocation controls. Setting an allocation changes its total and zero clears it. Show the game's success chance and results.
- [ ] Use the existing designer and design library in a galaxy context. Add **Show only researched technology**, enabled by default, to filter designs and selectable hulls, components, weapons and drone options. With the filter off, show locked options and the research required. Do not allow locked parts to be selected for a buildable design or locked designs to be ordered. Validate on the server and retain Arena's full-tech behavior.
- [ ] Connect shipyard screens for construction, repair and upgrades, and military industry for recruitment, restoration and upgrades. Show local capacity, costs, eligible designs or units, pending orders and errors.
- [ ] Verify research allocation and resolution, technology unlocks, editing a permitted design, rejecting a locked design and building a ship over subsequent turns.

### 4. Economy, diplomacy and unit management

Progress: real trade routes are exposed on the galaxy map and can be created and cancelled in the shared demo and signed-in games. The map flow selects a source, trade settings and destination; it also displays and cancels visible routes. Server changes use existing route validation, a copy of the galaxy for atomic replacement, source ownership checks and idempotent retries. A focused real-server test passed for shared demo creation, failed replacement, retry, cancellation and refunds. Desktop and phone browser tests passed against a mocked API. The server/API regression checks and desktop and phone browser checks passed. Market progress: the real and shared-demo market screens now show prices, history, owned orders, and buy/sell order entry and cancellation. The server validates ownership and amounts, reserves and refunds resources through the original rules, and stores request IDs to prevent duplicate orders on retry. Server tests cover reservation, retries, refunds and permissions; desktop/phone browser tests cover the screen with mocked API data. Diplomacy progress: live and shared-demo players can inspect relations, set improvement or reduction intent, and set or cancel a total credit transfer. The server validates membership, recipient and funds and applies the original rules transactionally. Tests cover shared state, replacement, refund and access control, with desktop/phone UI checks using a mocked API. Captain progress: live and shared-demo players can inspect owned ships, their structure, captain rank and experience, assign and rename captains, and sort stationary captains by experience and ship battle value at a system. Assignment is idempotent and access is restricted to owned ships and captains. The original sorting helper fails on ties under Python 3, so the web service uses IDs to break ties deterministically. Server tests cover assignment, retry, naming, sorting and access, and desktop/phone UI checks use mocked data. Regiment detail, planet-panel trade, live multiplayer round-resolution checks, and market results in an end-to-end playtest remain.

- [ ] Connect trade routes to actual rules and state. From the galaxy map, select a source, choose Trade, set resource, amount and schedule, then select a destination. Allow route inspection and cancellation from its arrow and from the planet panel. Support route types and restrictions in the existing game rules.
- [ ] Add market prices, buy and sell orders, cancellation, results and price/volume history. Show local resources and the consequences of orders.
- [ ] Connect empire intelligence, diplomacy changes, credit transfers and their pending orders. Apply visibility and eligibility rules on the server.
- [ ] Add ship, regiment and captain inspection and the supported assignment, swap and sorting actions. Show location, condition, rank and experience.
- [ ] Verify routes, market and diplomacy orders through round resolution, including invalid and cancelled orders.

### 5. Battles, messages and game completion

Progress: authenticated players and shared-demo visitors can read their empire's existing in-game round reports. The reports screen supports selecting reports on desktop and phone. The server uses the empire mailbox, validates membership for live games and excludes other empires' mail. Server checks cover privacy and reports produced by a demo round. Players can now send in-game messages to another living empire from the reports screen. The server records sent and received copies transactionally, checks membership and recipient, and prevents duplicate messages on retry. Server tests cover privacy and retries, and desktop/phone UI checks use a mocked API. Battle replays and end-game flows remain to be implemented.

- [ ] Record galaxy battles during round processing and store their requests, rules and recordings. Provide player-authorized battle history, outcomes and playback through the existing viewer. Preserve replay access after subsequent rounds.
- [ ] Show round reports for research, trade, market, diplomacy and battles. Connect in-game player messages and report history to the game data.
- [ ] Provide empire status and surrender, final game results, and the existing admin controls. Review vacation mode for the first release.
- [ ] Run a multi-player playtest over several rounds, with construction, research, movement, trade and a battle. Reopen the game and replay after restart. Exercise desktop and phone workflows, end-turn processing, authorization and persisted results.

## Cross-cutting work

- [ ] Define and document each screen's request and response schema in OpenAPI, generate the web types, and keep server and browser validation aligned with the existing rules.
- [ ] Use the existing per-game locking, persistence and round processing paths. Test simultaneous requests and recovery around order submission and round resolution as each path is added.
- [ ] Make pending and resolved state distinct, including failures and visibility changes. Ensure no player can issue orders for another empire or inspect data unavailable under the game rules.
- [ ] Extend meaningful API and browser tests with each slice. Keep the existing setup and commands in README current if they change.

## Decisions to resolve during implementation

- Decide how to present and manage multiple planets if a game system contains more than one managed planet. The current mockup treats one map node as one planet view.
- Confirm the first release's vacation-mode behavior and any game-end presentation details when those screens are implemented.
- Map the existing rule-driven order and visibility behavior before specifying UI validation and API details. Keep unresolved battle-balance choices separate from the work needed to make the galaxy game playable.
