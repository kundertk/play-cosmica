# Live playtest fixes

The `jarvis demo` game and shared demo are active. Never reset or advance either for testing. Test against disposable data, preserve saves and queued orders, and do not change balance without the owner's decision. Deploy small verified batches; frontend builds are staged before switching, and Python edits trigger a brief server reload. Keep the Cloudflare tunnel running.

The December 20 live-playtest brief supersedes older feedback where they conflict. Report each deployed batch with retest steps and state/balance impact; refresh is needed for UI changes. Existing saves, accounts and designs must remain compatible. Show actionable errors with required and available amounts rather than silently failing.

## Completed

- [x] Research: immediate allocation, optimistic feedback, clear all, income, accurate existing roll probability and initial focus on active research.
- [x] Shipyard: eligible stock and personal library designs can be previewed and queued; first use consumes one design slot per new design, including carried drones. Existing copies are reused. Preview and failed orders do not mutate game state. Show ship/regiment stats, preview cost and capacity, and queue names, reserved costs and scheduled round. Hide neutral templates in regular games while preserving existing ships and orders.
- [x] Galaxy and Orders: end-turn action and status; readable production labels.
- [x] Designs: search, ship/drone filters, sorting, stat summaries, editor validity and cost, unsaved-change warning.
- [x] Movement: explain required warp capacity and owned-gate availability after a failed order; label connected versus gate routes.
- [x] Planet view: explicit management entry, visible facility inventory, city-allocation explanation, inbound/outbound trade lists and fog wording. Narrow map-node hitboxes so fleet badges remain clickable.
- [x] Navigation and orders: shared game-section navigation, always-visible production/movement/trade sections with empty states, and messaging under Diplomacy. Market price/volume history already exists.
- [x] Fleet identity: show unit design, condition and known captain in movement controls, plus an empire captain roster even when no ships are present. The assignment control explains that existing captains are swapped and does not offer unsupported unassigned captains.
- [x] Movement picker: read-only, group-specific destination checks power the map and dropdown; show warp cost and arrival timing. Distant routes involving foreign gates remain unknown to avoid revealing their capacity.
- [x] Battle notices: the galaxy shows battles from the most recently completed round with links to the authorized replay and round reports. Counts cover all ships in the battle, not just the player's losses.
- [x] Battle history can expand the participant-authorized recording into ship-by-ship outcomes by empire, including hull, destroyed/captured status and end-of-battle condition. It links to the existing replay and labels transports.
- [x] Construction: explain that a positive quantity is needed when there is no existing order; a zero quantity still cancels an existing order. Other construction failures and required/available amounts need investigation.
- [x] Construction failures now report required versus available cities or short resources using the existing cost rules; movement-map destinations are consumed after use so reopening a unit panel cannot submit an empty movement order.
- [x] Shipyard defaults to an owned planet with available shipyard capacity when one exists, while preserving the player's choice during the visit and any explicit planet selected in planet view.
- [x] Research: add touch-friendly decrement buttons that update the current allocation immediately and stop at zero.
- [x] Research: spread currently available points evenly across eligible incomplete technologies, respecting each remaining requirement and preserving existing allocations.
- [x] Research targets and automatic allocation: choose multiple targets, marked directly on the tree, or remove them individually; at round end, spread unused points across available prerequisite steps on deterministic low-cost paths, counting shared prerequisites once. If there are no targets or the player made manual allocations, spread across available technologies. Preserve manual orders, record automatic allocations in round reports, and preserve existing single targets.
- [x] Research target panel shows each target's progress and current next steps from the server's allocation logic.
- [x] Repeat last round's eligible research allocations using available points without reducing current orders. Existing games start recording allocations after their next completed round.
- [x] Designer validation calls the starboard quadrant by its full name without changing quadrant IDs or rules.
- [x] Turn controls show an updating/resolving message while an end-turn request runs and report refresh failures rather than displaying an unexplained stale status.
- [x] Shipyard hides library designs already present in the empire by comparing the actual designs, including carried drones; same-named designs with different contents remain selectable.
- [x] Shared demo: confirm end-turn and reset actions, and place reset behind a separate disclosure.
- [x] Multi-hop trade: deterministic pathfinding primitive chooses the fewest turns over the caller's authorized systems, preferring fewer warp hops on ties. It is not yet connected to trade orders or the map.
- [x] Multi-hop trade: capacity-splitting primitive uses the existing resource formula, proportionally ships what fits after higher-priority movements, and keeps the remainder. It is not yet connected to round processing.
- [x] Multi-hop trade: tested shipment-advance primitive moves at most one hop per turn, waits or splits at capacity, and adopts strictly shorter paths. It is not yet connected to live route orders or round processing.
- [x] Multi-hop trade: read-only path preview for destinations within the player's empire shows the route and minimum hops in planet trade controls; foreign gate details remain private.
- [x] Multi-hop trade first playable slice: new routes between owned planets reserve and ship cargo one hop per round, split and wait after ship/troop capacity, reroute to strictly shorter paths, show the selected path and shipment locations, and return cargo to its current planet on cancellation. Existing direct routes remain on their legacy processing path.
- [x] Multi-hop route cancellation uses an in-page confirmation with explicit cargo fate and visible errors instead of a browser dialog; covered in planet and Orders views. Live playtest verification remains pending.
- [x] Trade form resets schedule, resource, amount, destination and errors when changing planets; research panel explains the existing manual-allocation override; empire resource cells hide floating-point noise.
- [x] Movement destinations identify neutral and foreign planets, show invalidity reasons consistently, and keep destinations with unknown foreign gate capacity selectable. Investigate any remaining reports of disabled destinations.
- [x] End-turn checklist first slice: warn about unallocated research and cities without facilities, link to research or the specific planet's industry panel, and allow ending anyway. A clean turn takes one click; a failed check is reported with an end-anyway option.
- [x] End-turn checklist: identify enemy fleets and shipyards without ships queued; link to the affected planet, offer a disclosed one-facility build based on local production, and let players accept automatic research or suppress reminders by type. Server validation still decides whether an order can be queued.
- [x] Attention first slice: highlight current visible enemy fleets and idle cities on the galaxy map, with a legend and per-planet dismissal; show research and empty-shipyard navigation badges; add dismissible research, industry, design-slot and movement tips. Dismissals are local to the browser.

## Next

- [ ] Batch A, quick wins: investigate any remaining silent construction failures; format tax; correct Dreadnought labels without changing saved IDs; investigate remaining badge overlap.
- [ ] Planet information: add production queues and richer unit details to the overview, and review facility/art labels and tooltips.
- [ ] Movement: assess safe intermediate-hop suggestions, travel timing and picker consistency; show no error when no move was attempted.
- [ ] Fleet movement: support multi-hop ship routes to an ally, using owned or movement-authorized allied systems as intermediate stops. Preserve one-hop-per-turn movement, gate capacity and current diplomacy checks; stop safely if access changes. Keep resource transit through allied planets separate from ship access and do not expose private foreign gate capacity.
- [ ] Battle/intelligence: add player-specific loss counts to notices and establish what scout intelligence can safely reveal under fog of war. Ship outcomes currently require a recorded battle and report condition at battle end, not the ship's current condition.
- [ ] Attention and guidance: add tracked battle, capture, construction, arrival and trade-event highlights with server-backed read/dismiss state; consider orders, diplomacy and market badges when trustworthy attention data exists. Avoid implying that old events are unread without tracking read state.
- [ ] Research: show the full target path and estimates, completion notification and queued next target; offer selectable automatic-allocation policies and evaluate probability-aware path choices. Current target path is a deterministic low-cost heuristic, not a proven probability-optimal strategy. Preserve current probability rules.
- [ ] Trade routes: extend multi-hop to authorized foreign destinations without leaking gate information; make legacy direct routes honor military priority and split/wait behavior; provide per-route reroute controls and capacity-aware ETA decisions, full map visualization during creation, and editing of in-transit routes. Current playable multi-hop routes are limited to owned planets and use a strictly shorter hop-count heuristic. Multi-stop load/unload is later work.
- [ ] End turn: add reliable advice for idle forces, captured planets and stockpile imbalances; offer contextual transfer setup and richer build recommendations. The current automatic research action leaves existing server allocation behavior unchanged.
- [ ] Designer and production: the in-game ship and drone editors show locked hulls, weapons and components with required technology; warn when weapons draw exceeds power; disable saving invalid designs; and show remaining design slots in the editor and shipyard. The optional researched-only filter hides locked items. Still to do: show design-center counts and slot usage, and verify the remaining filters, search, sorting and stat chips.
- [ ] Units and captains: investigate how unassigned captains should be assigned and whether any additional shield/cargo information is meaningful outside a battle; confirm rules before changing them.
- [ ] Market: verify actual depth/history availability, attribute activity where supported, and show fees and expected execution without promising a fill.
- [ ] Remaining polish: loading states, export/import guidance, join-by-code, simultaneous battle log order, route badge counts and city math. Investigate Cloudflare blocking if reproducible.
- [ ] Investigate the reported disappearing Fusion Militia and relative-strength warnings based only on authorized intelligence; do not change unit costs or combat rules without a decision.
- [ ] Live acceptance with the playtester: no automated turn advances; verify state, ship preview, research persistence, movement, reports, replay and the shared demo.

## Decisions and known limitations

- Confirm before changing the free Fusion Militia, Heavy Nuclear Infantry price, power validation, build-time rules, transport/invasion mechanics, captain mechanics, or research balance. HCO9/HCO10 legacy templates use different weapon types despite matching costs.
- Confirm scout intelligence visibility before expanding information. Research automation and routing must preserve existing games and queued orders.
- One existing industry-upgrade test fails against the previously deployed code because its fixture has insufficient city capacity; investigate independently without changing balance.
- The game currently has no separate drone production flow. Shared demo retains legacy neutral templates so its shipyard remains usable.
- Warp-gate failures show capacity only for the player's own planets. Foreign distant-gate routes remain selectable with unknown status and are validated when ordered.
- Rollback: before reverting multi-hop server processing, back up the current game and cancel each active multi-hop route in the UI; cancellation returns its cargo to the current planets. Reverting without that step would strand cargo in the saved route records.
