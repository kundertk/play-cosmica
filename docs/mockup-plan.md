# Galaxy game mockup plan

Create a browsable mockup workspace for the original game workflows. Use representative sample data and make controls illustrate the intended interaction. Connect workflows to live game data in later implementation work.

- [x] Add a Mockups navigation tab and side menu. Move the existing galaxy and planet demo, demo battles, and battle simulator into the workspace. Preserve existing links.
- [ ] Build a resettable Game demo backed by one shared single-player sandbox galaxy with default credentials and a specific starting state. Share empire, planets, fleets, resources, research, designs, orders and round state across visitors and views. Support a coherent full-round walkthrough for showing progress to the original creator.
- [ ] Extend galaxy and planet views with fleet and regiment movement, planet industry, shipyard and military industry panels.
- [ ] Mock up research, trade routes, market orders and market history.
- [ ] Mock up diplomacy, credit transfers, unit and captain management.
- [ ] Mock up battle history, mail, round status, player options and surrender.
- [ ] Review the lobby and designer against the galaxy game workflows and provide mockups for missing interactions.
- [ ] In galaxy games, add a **Show only researched technology** checkbox to the designer and design list, enabled by default. When checked, show designs, hulls, components, weapons and drone options available to the empire. When unchecked, also show locked options, greyed out with their research requirements. Locked parts cannot be selected for a buildable design, and designs requiring unavailable technology cannot be built. Validate restrictions when orders are submitted. Preserve the full-technology Arena designer.
- [ ] Review navigation and representative workflows on desktop and mobile.

The implementation sequence and the requirement to share screen components between demo and live providers are in [the galaxy implementation roadmap](galaxy-implementation-roadmap.md).

## Current walkthrough

The menu includes a first pass at each workflow. Movement, production, research, trade, market, diplomacy and captain assignment add entries to a shared demo order queue. Ending a demo turn clears the queue and creates a report. These entries demonstrate navigation and order entry, and do not apply game rules or change the underlying sample fleet and resources. The planet demo maintains its own construction and turn state. The lobby and design entries link to the existing authenticated screens.

Before using these screens for the real game, replace the sample order source with the server API, add rule-based validation and resolved game state, connect the planet demo to the shared state, and flesh out the lobby and design walkthroughs for unauthenticated demo use. Review the layouts and interactions on desktop and mobile.
