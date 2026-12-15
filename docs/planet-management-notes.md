# Planet management UI notes

The planet surface is the main view. Start with a simple generated landscape, then show settlements and infrastructure appearing as the player develops the planet. The first mockup should make it easy to see what exists, what is queued, and what the planet can produce.

## Surface and development

- Try an angled view of one terrain patch with broad landforms, a coastline or other geographic landmark, and a clear settlement silhouette. A stable seed lets players recognize their planet from turn to turn.
- Show industry as structures on the surface. A shipyard, a power facility, and a settlement should be recognizable at the same zoom level. Groups of similar facilities can show a count if the surface gets crowded.
- Give finished buildings a solid silhouette. A queued construction site could use an outline, with its name and expected completion turn visible on selection. Show any missing resources in the queue.
- Use the same planet in two mockup states. Compare its starting settlement with the developed surface after a few orders have completed.

## Management controls

- Put the planet name, owner, and resource production beside the surface. Keep the construction queue within reach while inspecting a facility.
- Explore a flow where the player chooses an industry type, sees its cost and production, and adds an order. The terrain can show the proposed structure while the queue confirms the order.
- On desktop, try a surface with a side panel. On phone, keep the surface visible and open facility details or the queue in a bottom sheet.

## Open questions

- Should players choose where buildings go, or should buildings appear automatically when an order is placed? The existing galaxy model stores industry counts by type on a system. Automatic visual placement would let the mockup reflect those counts. Placement with gameplay effects would be a separate design decision.
- Does a surface represent the whole system through one planet, or does a system eventually contain several separately managed planets?
- How much of the landscape does the player need to explore? Compare a single readable terrain patch with a camera that can pan across more of the surface.
