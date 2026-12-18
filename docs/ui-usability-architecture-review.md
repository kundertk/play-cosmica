# UI usability and architecture review

Reviewed 18 December 2026. This is a proposal, not an implementation plan or a claim that the UI has been user-tested. The review covers the current working tree, including the movement-order changes in progress, and focuses on the galaxy, planet management, orders and research. I reviewed the React components, styles, API paths and existing browser tests, and visually inspected the galaxy/planet and research mockups on the running development server at port 5173. My earlier blank-page observation came from port 8000 and should not be treated as a problem with the working development server. The visual review was desktop-only and used fictional mockup data; a phone review and real-game usability session are still needed. No performance profiling or accessibility audit was performed.

## Implementation progress

The first selection and feedback slice is implemented: map markers open a unit-order popup on the galaxy map or unit details in planet view, and open trade details, destination selection has a shared prompt and cancellation, movement and trade show order feedback, and existing trade routes can be edited from either map. The server replaces edited routes atomically.

The first planet-workspace slice is implemented: the shared game and mockup overview shows resources, production, queued industry and server-reported city capacity (including reserved construction); the server only exposes the capacity for owned planets. On phones the management panel comes first, with shortcuts to a full-width nearby map and the horizon. Map destination selection brings the nearby map into view. Industry selection shows built and queued counts and disables increases requiring research. Desktop and phone browser tests cover the mockup, planet navigation and map orders; a hands-on real-game usability session remains to be done.

Crowded trade and movement markers now form selectable stacks close to their connections on both maps. Hover or focus opens a stack; click or tap keeps it open. Its scrollable list retains individual orders and their resource colors, and selecting one opens the existing order details. Desktop and phone tests cover crossing routes, trade and movement selection, and the compact map including zoom.

Hovering or keyboard-focusing a traffic marker highlights its connection. A stack highlights all connections it contains, and an individual stack entry highlights its own connection.

Galaxy-map resource and production details now appear on planet hover or keyboard focus, with the same visible data in the selected-system panel for touch. This reduces the space that labels occupy around trade markers. A larger planet containing its own data is a possible future visual experiment; the user asked to try the tooltip first.

Planet diameter follows the original `.5 + .5 * cities / 40` scale on both maps, capped at the 80-city display size so exceptionally large systems do not obscure the map. Connection lines remain centered on the planets.

Original facility artwork is shown for industry disclosed by the server, including queued changes when available. Symbols have hover/focus descriptions; selecting an owned facility opens its industry editor. Foreign facilities are informational only and no hidden industry is inferred by the browser.

The research navigation highlights the current empire's unallocated points using the game-map projection; the shared demo refreshes its status along with the map. Research increments and direct entry are capped by the available points plus the selected technology's existing allocation, and by its remaining cost. Other attention indicators still need explicit game-state rules before being added.

**Next:** review the planet workspace and crowded-map behavior in a real game, improve facility costs and pending-change presentation where the rules can provide accurate figures, and extract shared workspace state and data fetching. Profile particularly large maps and check stack behavior at additional zoom levels. Industry, research and other order workflows have not yet been unified.

## Main finding

The game already has many of the right pieces: a detailed galaxy, an expandable planet scene, connected-planet navigation, an industry table, a research tree and direct map interactions. The clumsiness comes largely from how those pieces compete for attention and how similar actions use different sequences. The goal should be a consistent **select → inspect → act → see the resulting order** interaction, while preserving the creator's preference for a data-rich galaxy view and the user's desire to reuse the real screens in mockups and the shared demo.

## Highest-priority usability improvements

### 1. Make the galaxy map the command center

**Observation.** The map, planet workspace and separate Empire, Research, Orders, Designs, Production, Command, Diplomacy, Market and Reports pages are connected by long rows of links ([GalaxyPage](../web/src/features/games/GalaxyPage.tsx), [DemoGalaxyPage](../web/src/features/games/DemoGalaxyPage.tsx)). Moving between those surfaces can make the player reconstruct context.

**Proposal.** Use a persistent game shell with a clear Galaxy control, current round, resources, order status and compact navigation grouped by task: Galaxy, Empire, Research, Designs and Reports. Keep detailed map information on the map, with a selected-object inspector for planets, trade routes and movements. Open planet management from the selected planet, retaining the active section and map location when navigating back. Keep the current minimap and panning/zooming behavior.

**Payoff.** Fewer context switches without hiding strategic information. On a phone, place secondary destinations in a menu or drawer and keep the map and current selection prominent.

### 2. Give the planet workspace a clear hierarchy

**Observation.** The planet view combines an animated horizon, compact galaxy, resource overview, eight management sections, facility-specific controls and potentially a selected route ([GalaxyPage](../web/src/features/games/GalaxyPage.tsx)). The feature set is useful, but the player's next action can be hard to identify.

**Proposal.** Keep the original-inspired, information-dense management layout. Give the planet name, ownership, stored resources, production, available city space and queued changes a compact, stable header. Below it, show a clearly selected management section. Keep the horizon and galaxy map as resizable or collapsible supporting viewports, with an obvious expand control. On phones, put the management panel first and make the visual and map panels easy to expand, instead of forcing long scrolling between an action and the data it changes.

**Desktop observation.** The horizon and minimap already occupy a separate left column and the resource summary is clear. In the mockup, the persistent mockup navigation and sandbox header also consume screen space; those are demo-specific and should not be mistaken for game navigation. In Industry, the grid and selected-facility controls extend below the initial viewport, so compare how far a player must scroll between choosing a facility and completing an order.

**Payoff.** The player can compare planets and make decisions quickly, while still showing the evolving planet surface.

### 3. Use one interaction pattern for orders

**Observation.** Industry, city allocation, trade, research and movement have different controls and feedback. Movement can be selected on the map; trade has its own selection mode; queued orders are also listed separately ([MovementPanel](../web/src/features/games/MovementPanel.tsx), [IndustryPanel](../web/src/features/games/IndustryPanel.tsx), [OrdersPage](../web/src/features/games/OrdersPage.tsx)).

**Proposal.** Establish a shared order pattern:

1. Select a source or existing order; show what is selected.
2. Choose an action and, where relevant, enter a clearly labeled map-selection mode with a visible Cancel action.
3. On destination click, issue the order immediately, as requested for movement and trade. Show the queued result and any server validation error in context.
4. Clicking an existing marker opens its details and lets the player change or cancel it. Keep the original order if a replacement is rejected.

Use the same pattern for keyboard and touch. Explain unavailable destinations and capacity limits when the server can safely provide them; until then, show the server's reason without implying a destination is valid. Support selecting all or a subset of ships and regiments.

**Payoff.** Once a player understands one map action, the others become predictable. Immediate map actions remain reversible by editing or cancelling the pending order.

### 4. Make the state of a turn visible

**Observation.** Orders are available on a separate page, and individual panels show their own notices. A player may not see which planets have pending work, whether something failed or what remains before ending a turn.

**Proposal.** Add a compact turn summary accessible from the game shell: research allocated, construction and production queued, units moving, trade changes and any unresolved failures. Show pending changes near their relevant planet and facilities; link each summary item back to its editor. Make the distinction between *current*, *queued for this turn* and *applied next turn* consistent. Keep the full Orders page for inspection and cancellation.

**Payoff.** Players can review a complex turn without losing their place. Shared-demo changes and turn/reset actions should remain visibly identified as shared.

### 5. Improve dense controls without sacrificing detail

**Observation.** Industry has a useful facility-by-technology grid, but also a second facility selector, detailed costs, construction queue and removal/upgrade controls in the same panel. City production requires manually removing cities from one resource before adding to another ([CityProduction](../web/src/features/games/CityProduction.tsx)).

**Proposal.** Let a selected grid cell drive one consistent detail area. Show built, queued, available capacity, per-unit and total cost together. Keep unavailable technologies visible but clearly disabled with a reason. For city allocation, offer a direct transfer between resources and touch-friendly step buttons while showing the total and the change before saving. Use shared amount controls and consistent labels such as Set amount, Queue, Cancel order and Undo.

**Payoff.** Less repeated input and fewer ambiguous states; the full facility grid and resource numbers remain visible.

### 6. Research, fleet and trade overview

- **Research:** the desktop mockup already has a readable selected-technology panel beside the tree and visible allocation shortcuts. Keep the original-style tree, pan/zoom and allocation indicators. Keep the selected technology and allocation controls visible while panning; provide clear total allocated and remaining points and large touch increment/decrement actions. Avoid requiring a drag for any essential action.
- **Fleet management:** provide grouped lists by planet, destination and hull, with select all, filters, visible pending movement and quick access to repairs or captains. Movement markers should identify ships versus regiments and expose their orders on selection.
- **Trade:** make “All production” discoverable as a route type, explicitly distinguish it from sending accumulated stock, and show source, destination, cargo and recurrence in the inspector. A route marker and its list entry should edit the same order.
- **Accessibility:** verify keyboard operation, focus after switching planets, color-independent labels, text contrast, reduced motion and sufficient touch targets. WCAG 2.2 specifies a 24×24 CSS-pixel minimum target subject to exceptions; larger targets are advisable for frequent touch actions. It also requires a single-pointer alternative to dragging where applicable ([W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/#target-size-minimum), [dragging movements](https://www.w3.org/TR/WCAG22/#dragging-movements)). These are review targets, not claims of current noncompliance.

## Code organization

### Separate the workspace from its actions

[GalaxyPage](../web/src/features/games/GalaxyPage.tsx) currently owns map geometry, planet selection, viewport state, trade and movement selection modes, scene state, and multiple panels. Extract `GalaxyWorkspace`, `PlanetWorkspace`, `PlanetInspector`, `MapLayers` and focused order editors. Keep `GalaxyViewport` responsible for camera, pan and zoom; keep game rules and API requests outside map rendering. Use an explicit interaction state such as `idle`, `select-trade-destination` or `select-unit-destination`, rather than independent booleans that can accidentally coexist. Add reducer tests for entering, completing and cancelling modes.

Keep one set of production components shared by live games and the demo. Put sample state and API adapters at the boundary so mockups can exercise the real components without accidentally writing to a real game. Make the distinction between simulated and live actions visible. Preserve existing server-side visibility checks: UI state must never become the authority for what an empire may see or do.

### Give game data one owner

`useAsync` is a small reusable hook, but independent panels fetch overlapping data; for example, embedded production requests the galaxy and units in addition to the parent map, while demo screens poll every ten seconds ([useAsync](../web/src/lib/useAsync.ts), [ProductionPage](../web/src/features/games/ProductionPage.tsx), [DemoGalaxyPage](../web/src/features/games/DemoGalaxyPage.tsx)). Consider a shared per-game data layer with keyed queries, request deduplication, selective invalidation and server-event integration. React notes that direct effect-based fetching requires manual handling of caching and out-of-order responses ([React `useEffect` guidance](https://react.dev/reference/react/useEffect#what-are-good-alternatives-to-data-fetching-in-effects)).

Start with correctness: prevent an older response or demo poll from overwriting a newer mutation result, handle loading/error/stale states consistently, and keep server validation authoritative. Then measure whether deduplication or fewer refreshes materially improves responsiveness. A library is optional; adopt one only if it simplifies the team's needs.

### Centralize order commands and domain models

Use typed commands and shared status/error handling for movement, trade, production, industry and research. Preserve server-side atomicity and ownership checks. Remove UI assumptions based on numeric ID sequences or names where explicit server-provided family, tier and upgrade information can be added safely; [IndustryPanel](../web/src/features/games/IndustryPanel.tsx) currently derives some relationships from IDs and names. Keep the generated API schema as the contract and add tests for replacement, cancellation, stale data and visibility.

Consider splitting the 1,560-line [games.py](../Packages/cosmica_server/games.py) by capability—queries/projections, orders, turn processing and demo adapter—behind the existing service interface. Do this incrementally with tests rather than rewriting all flows at once.

### Keep visualization separate from game state

[PlanetScene](../web/src/features/planets/PlanetScene.tsx) owns a Three.js renderer and animation loop; changing its serialized scene key reconstructs the scene and renderer. It already disposes resources and respects reduced motion. Profile whether changes and polling cause visible rebuilds, then consider retaining the renderer and updating only changed scene objects, pausing animation while hidden or offscreen, and caching reusable assets. Do not assume these changes help without measuring frame time, GPU use and memory on representative desktop and phone devices.

[GalaxyMapContent](../web/src/features/games/GalaxyMapContent.tsx) repeatedly searches the planet list for each movement and trade route. On larger maps, indexed lookups and memoized map geometry may reduce work; measure first. Use level-of-detail labels and marker aggregation only if they preserve access to detailed information and individual orders. Profile initial bundle size before introducing lazy loading for heavy screens and Three.js.

## Suggested sequence and acceptance checks

1. **Measure and observe:** capture desktop and phone sessions of scanning a galaxy, queuing industry, redirecting a fleet, creating trade and allocating research. Record task time, clicks, errors, network requests and frame time. Repeat the review in a real game and on a phone; the inspected mockups use fictional data.
2. **Unify selection and order feedback:** one explicit map interaction model, inspect/edit/cancel existing movement and trade orders, show queued status and preserve context. Verify with keyboard, mouse and touch and tests for server rejection.
3. **Restructure the planet workspace:** prototype the dense management-first layout with expandable horizon/minimap. Test cross-planet comparison and user-selected tab persistence on owned and foreign planets.
4. **Extract components and shared data:** separate workspace state, commands and data fetching while keeping live, demo and mockup screens on shared components. Add visibility and stale-response tests before changing refresh behavior.
5. **Optimize measured bottlenecks:** prioritize only improvements supported by profiles. Compare large-map pan/zoom, planet-switch latency, request counts and idle/background resource use before and after.

The large stock-map AI pacing problem is separate from the UI review: a clearer interface can expose decisions and reports, but it will not itself make the rival play faster or better.
