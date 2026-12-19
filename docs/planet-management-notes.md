# Planet management UI notes

## Current game workspace

The shared demo and live galaxy now use a management-first planet workspace: a smaller interactive horizon and compact real galaxy map sit beside a persistent resource and production summary and sections for Overview, City, Industry, Trade, Market, Shipyard, Military, and Units. The compact map uses the same galaxy layers as the full map, supports panning, pinch, mouse-wheel and keyboard zoom, direct planet selection, and expands around the area being viewed. It has no zoom buttons. City allocation has touch-friendly plus/minus controls. Industry uses a family-by-tier grid, current and queued counts, and the real construction, removal and upgrade actions. Industry and unit production quantities offer ±1, ±5 and ±10 controls as well as direct entry. Market and production screens reuse the same live game operations with the current planet selected. The dashboard shows actual stored resources, current production and city allocation; the original's comparative production projections and infrastructure bars are not connected yet. The Mockups planet entry uses the same management view with isolated fictional data; city allocation, construction, trade and turn advancement are illustrative local interactions. Market, shipyard, military and units are not simulated there yet.

The horizon can expand to fill the screen. It animates factory smoke, mine crystals, synthetic city lights, radar, shipyards and warp gates; reduced-motion preferences stop the animation. Up to eight visible stationary ships appear as orbiting hull models. At a player-owned planet, the server also reveals stationed enemy hull types and counts; the horizon illustrates their presence with bombardment, without applying damage. Enemy fleets elsewhere and their movement orders remain hidden. Battle reports and replays can reveal information from a battle to its participants. Trade can be configured in the planet panel, including choosing a destination on the compact map; selecting a visible route shows its details and cancellation when permitted. Arrows use the original resource colors (blue alloy, yellow energy crystals, red intelligent arrays), with multiple colors for mixed cargo and gray where production is unknown.

The planet surface is the main view. Start with a simple generated landscape, then show settlements and infrastructure appearing as the player develops the planet. The first mockup should make it easy to see what exists, what is queued, and what the planet can produce.

## Surface and development

- Give each planet one fixed signature view from the surface with the horizon in frame. Leave enough sky for orbital facilities to read clearly above the landscape. Use broad landforms and a recognizable landmark, with a stable seed so the same planet is recognizable from turn to turn.
- Grow one visual complex per industry family as its count increases. Expand its footprint, structures, or activity as appropriate to the industry.
- Group Basic, Advanced, and Intelligent facilities into the same complex. Give higher tiers distinctive structures within it and show the count of each tier in the side panel.
- Keep development clustered as the planet grows. Preserve enough natural terrain and landmarks that a mature planet still looks like the same place.
- Show shipyards and warp gates in orbit, and radar stations on the surface. These locations describe how the facilities appear in the view.
- Explore smog above Alloy Factories, terraced open pits for Crystal Mines, and a cluster of skyscrapers for Synthetic Systems. Give the orbital shipyard and warp gate distinct silhouettes.
- A planet with no development starts pristine, with only natural terrain. The view generates all structure locations automatically from the planet and its development. Players choose what to build.
- Explore an animated construction site after a player queues industry. When the next turn resolves, the completed facility appears at that site if the order completed. Show the expected completion turn and any missing resources in the queue.
- Original creator's suggestion: “Make the grey production buildings flash or glow to indicate being built or destroyed?” Explore a clear visual distinction for construction and destruction, including a reduced-motion alternative.
- Show one active construction area per industry complex for queued additions. Put the quantity in the queue, such as `+3 Crystal Mines`, and grow the complex when the additions complete.
- Use the same surface in three mockup states. Compare the pristine landscape, a queued construction site, and the finished facility after turn resolution.

## Galaxy and planet navigation

- Show the galaxy as a grid of planets with visible connections. Select a planet to zoom from the map into its signature horizon view. On arrival, show familiar natural landmarks alongside the latest completed facilities and orbital structures.
- In the planet view, use named arrows in the corners of the screen to show directly connected neighbors. Select an arrow to warp straight to that neighbor's signature view.
- Pan the galaxy map by dragging with a mouse or swiping on touchscreens. A minimap shows the connected worlds and the visible portion of the map. Click or drag on it to move the main view.
- Keep a **Galaxy map** control within reach in every planet view. Using it zooms out from the current planet to the connected overview.
- Show the legacy industry symbols beside planets on the galaxy map. Put stations and orbital facilities toward the upper left, and production facilities toward the lower left. Use white for operational industry and green when more of that industry is queued. A pristine planet has an empty industry display.
- The demo map can toggle directional trade arrows and inspect their cargo and schedule. Use a solid blue arrow for regular Alloy shipments and a dashed red arrow with an open head for a one-time Intelligent Array shipment. Show a fleet symbol beside Halcyon.
- Defer a dedicated construction-complete marker on the galaxy overview. The legacy map used color-coded industry icons to compare current and previous counts, and the server sent round-end industry results by in-game mail.

## Management controls

- Make visible facilities clickable on the ground and in orbit. Selecting a facility opens the side panel to its details.
- Offer **Expand** in the facility details. It opens the planet's build options with that industry family already selected, so both paths use the same construction queue.
- Use a side panel for planet-wide management, including the planet name, owner, resource production, construction queue, and build options. The panel gives a pristine planet the same entry point for choosing its first industry.
- Explore a flow where the player chooses an industry type, sees its cost and production, and adds an order. The terrain can show the proposed structure while the queue confirms the order.
- On desktop, try a surface with a side panel. On phone, keep the surface visible and open facility details or the queue in a bottom sheet.

## Existing industry

The game has 14 industry families with Basic, Advanced, and Intelligent tiers. Production uses Alloy Factories, Crystal Mines, and Synthetic Systems. Science and ship planning use Research, Simulation, and Design Centers. The remaining families are Radar Stations, Jamming Stations, Militia Fortresses, Fleet Academies, Marine Academies, Shipyards, Marine Installations, and Warp Gates. Cities are tracked separately. [Industry data](../Data/industrydata.csv)

## Open questions

- For the mockup, each connected map node opens one planet view. If the game later supports multiple managed planets per system, decide how that changes map navigation.

- In the galaxy demo, select a source planet and choose Trade, then set the resource, amount and schedule and select a destination on the map. Select a route arrow to inspect or cancel it. Routes are sample state for the current visit.

The fictional planet mockup has an enemy fleet at Vesper to preview orbit visibility and bombardment. This local scenario does not alter the shared game demo.
