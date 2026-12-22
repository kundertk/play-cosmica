# Contextual controls rollout

Goal: select an item, see its actions in context, and apply reversible actions immediately. Preserve existing games and rules. Movement and trade creation require previews; destructive actions require consequence-aware confirmation.

## Batches and status

- [ ] Industry: selectable facility cells, immediate queue/dequeue, resource and city blockers, undo, and confirmed removal of built facilities. Check reservation semantics before calculating available materials.
- [ ] Research: node controls and retryable drafts exist. Verify exact Repeat + Spread behavior and navigation during failed or hung saves; improve prerequisite allocation and blockers where necessary.
- [ ] Galaxy and attention: contextual planet actions; separately dismissible alerts that remain visible when opened. Opening an alert no longer dismisses it. Check multiple simultaneous alerts and live behavior.
- [ ] Movement: make map and dropdown destinations agree; explain restrictions and capacity; preview and confirm; support cancellation.
- [ ] Trade: ownership-labelled valid destinations, multi-hop previews and recurring production validation; readable map bundles and delivery reports.
- [ ] Shipyard: contextual immediate quantity controls, design slots, and actionable empty states.
- [ ] Designer: dirty-navigation warning, reliable cancel, unique defaults, and drone validation.
- [ ] Diplomacy: contextual empire actions, confirmations, identity labels, messages, and formatted credits.
- [ ] Market: capital default, contextual trades, fees and execution preview.
- [ ] End-turn: fleet and stockpile review items, individual dismissals and fixes, one-click clean turn.
- [ ] Navigation and help: consistent research and shipyard badges across screens. Dismissed first-visit tips can be reopened.
- [ ] Remaining known bugs and copy: investigate the movement dropdown, draft navigation, research repeat, trade ownership labels, market default, credits formatting, singular cities, turn status, auth navigation, hull spelling, import/export and join-by-code.

## Verification

Run focused automated checks for each batch and exercise the acceptance scenarios in a live game without resetting or changing existing state unnecessarily. Track any behavior not verified live here; do not treat typechecking as live verification. Existing unrelated tunnel development files must remain untouched.

## Live tester handoff (round 39)

Tester confirmed industry cell controls and reservation/cancellation safeguards, saved city drafts and reset, research information, shared amount controls, reopened tips, and trade destination ownership labels. Reported that planet attention disappeared, movement dropdown destinations were disabled, the market defaulted to Ydraco, diplomacy credits were unformatted and lacked an inbox, and Games lacked join-by-code. The tester also requested confirmation for built-facility removal and single-step research buttons; bulk industry grouping and upgrade conversion need live verification.

Follow-up changes: removed automatic alert dismissal and restored previously hidden alerts using a new dismissal key; opening an alert preserves the panel. Added removal confirmation, single-point research adjustments, singular industry-symbol wording, and formatted the available diplomacy credits. Focused desktop browser tests passed for attention persistence, industry removal/upgrade and batched clicks, and blocked city reservations. Research and simulated movement dropdown tests also passed. These changes still need retesting in the live game. The movement dropdown root cause remains under investigation; do not mark it fixed without reproducing the reported case.

The end-turn review now stays visible across live game screens, refreshes after game updates and while open, and keeps its place when returning after navigation. Its industry suggestion names a researched facility and estimates the per-turn production increase from the planet's assigned cities and the facility's bonus. It ranks numerical resource gains; it does not currently compare market values or verify available empire credits in that recommendation.

One-time trade creation now shares stockpile-aware controls in planet and galaxy views: unavailable resources are disabled, amounts are capped to current stock, and 25%, 50%, and All shortcuts are available. Recurring routes retain access to resources that may be produced later. Browser tests cover both views, fractional stock, and empty planets; editing existing routes still uses its separate cargo editor.

## Follow-up live test (round 39)

The tester confirmed city reservation, city draft/reset, industry removal confirmation, trade shortcuts, attention inspection, designer warnings and recurring trade. Outstanding reports included clipped research controls, the research sidebar wheel moving one point, an intermittent attention panel, disabled movement destinations and a blank map picker, long industry saves, missing trade ownership/cargo details, and intermittent blank screens during hot reload.

Follow-up: the research sidebar now also uses 10%-of-cost steps and wraps its buttons; it displays queued save progress. Trade inputs explain stockpile caps, and planet/map destination selection marks neutral systems and empires without trade agreements unavailable while retaining allies with trade agreements. The path preview shows a minimum duration and explains warp capacity checks. The live industry view applies the returned map directly instead of waiting for a second map request. A Fast Refresh incompatibility in the trade component was removed.

Read-only round-39 investigation found valid movement destinations for all three current Empire 1 fleets, and an isolated browser replay of the Niscerctu snapshot showed an enabled destination and a working map picker. An in-memory industry order completed quickly. These observations do not reproduce or resolve the tester's live failures. Further live retesting is needed; collect the origin, unit selection, destination reason, and browser errors if they recur. The reported intermittent attention collapse and hot-reload blanking also need retesting.

Focused desktop browser tests cover trade permissions and stock limits, research controls at 1160 px, clearing research while saves are in flight, and industry behavior when a follow-up map reload is slow. A network failure or reload during pending research still uses explicit recovery; wait for Saved or retry recovered changes before assuming all server orders have changed.
