# Live playtest fixes

The `jarvis demo` game and shared demo are active. Never reset or advance either for testing. Test against disposable data, preserve saves and queued orders, and do not change balance without the owner's decision. Deploy small verified batches; frontend builds are staged before switching, and Python edits trigger a brief server reload. Keep the Cloudflare tunnel running.

## Completed

- Research: immediate allocation, optimistic feedback, clear all, income, accurate existing roll probability and initial focus on active research.
- Shipyard: eligible stock and personal library designs can be previewed and queued; first use consumes one design slot per new design, including carried drones. Existing copies are reused. Preview and failed orders do not mutate game state. Show ship/regiment stats, preview cost and capacity, and queue names, reserved costs and scheduled round. Hide neutral templates in regular games while preserving existing ships and orders.
- Galaxy and Orders: end-turn action and status; readable production labels.
- Designs: search, ship/drone filters, sorting, stat summaries, editor validity and cost, unsaved-change warning.
- Movement: explain required warp capacity and owned-gate availability after a failed order; label connected versus gate routes.
- Planet view: explicit management entry, visible facility inventory, city-allocation explanation, inbound/outbound trade lists and fog wording. Narrow map-node hitboxes so fleet badges remain clickable.
- Navigation and orders: shared game-section navigation, always-visible production/movement/trade sections with empty states, and messaging under Diplomacy. Market price/volume history already exists.
- Fleet identity: show unit design, condition and known captain in movement controls, plus an empire captain roster even when no ships are present. The assignment control explains that existing captains are swapped and does not offer unsupported unassigned captains.
- Movement picker: read-only, group-specific destination checks power the map and dropdown; show warp cost and arrival timing. Distant routes involving foreign gates remain unknown to avoid revealing their capacity.
- Battle notices: the galaxy shows battles from the most recently completed round with links to the authorized replay and round reports. Counts cover all ships in the battle, not just the player's losses.

## Next

- [ ] Planet information: add production queues and richer unit details to the overview, and review facility/art labels and tooltips.
- [ ] Movement: assess whether a safe intermediate-hop suggestion is useful when a direct route is unavailable.
- [ ] Battle/intelligence: add player-specific loss details and richer reports; establish what scout intelligence can safely reveal under fog of war. The notice currently covers recorded ship battles only.
- [ ] Units and captains: investigate how unassigned captains should be assigned and whether any additional shield/cargo information is meaningful outside a battle; confirm rules before changing them.
- [ ] Market depth: establish whether safe per-price order-book data exists before adding it.
- [ ] Remaining polish: investigate tax float, Dreadnought spelling, loading states, join-by-code, shared-demo reset confirmation, simultaneous battle log order, route badge counts, city math and map icon overlap. Investigate Cloudflare blocking if reproducible.
- [ ] Live acceptance with the playtester: no automated turn advances; verify state, ship preview, research persistence, movement, reports, replay and the shared demo.

## Decisions and known limitations

- Confirm before changing the free Fusion Militia, Heavy Nuclear Infantry price, power validation, build-time rules, transport/invasion mechanics, captain mechanics, or research balance. HCO9/HCO10 legacy templates use different weapon types despite matching costs.
- One existing industry-upgrade test fails against the previously deployed code because its fixture has insufficient city capacity; investigate independently without changing balance.
- The game currently has no separate drone production flow. Shared demo retains legacy neutral templates so its shipyard remains usable.
- Warp-gate failures show capacity only for the player's own planets. Foreign distant-gate routes remain selectable with unknown status and are validated when ordered.
