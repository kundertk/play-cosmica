# Admin empire observer

Goal: let an administrator inspect an AI empire through the same information boundaries as that empire, without being able to issue orders or expose private data to ordinary players. An observer may see that empire's own pending orders and intelligence; it must not receive other empires' hidden orders or state.

## First slice: read-only observer

- [x] Add an admin-only entry point for a running galaxy and an empire picker, including AI seats. Clearly label the observed empire, round and read-only status; provide an exit back to admin.
- [x] Add explicit admin-only read APIs backed by the existing per-empire projections for galaxy/planet data, research, units, designs, trade, orders and available reports. Apply the chosen empire's visibility rules on the server, not merely in the UI. Do not impersonate or modify a player session.
- [x] Reuse the real galaxy, planet and research views with an explicit read-only mode. Remove or disable mutation controls and prevent all writes server-side; preserve navigation, pan and zoom.
- [x] Verify admin authorization, visibility, read-only behavior and desktop and phone navigation.

## Next slice: AI activity and intelligence

- [x] Record bounded, per-empire existing planner messages with round, timestamp and stage/decision/error classification. Older turns cannot be reconstructed.
- [x] Show last-known intelligence with source and age, including radar and battle information; identify the AI planning timing.
- [x] Group AI activity into copyable rounds, including empire, timestamps and chronological messages; indicate when the bounded history may have truncated a round.
- [x] Log fleet and invasion assessments, scouting and movement waits, troop allocations, production targets, reserves and sampled production rejections. These explain the decisions the current planner actually makes.
- [ ] Add structured links from activity entries to relevant systems/orders and expand decision explanations to other parts of the planner.
- [x] Verify activity persistence, empire isolation and read-only admin access.

Existing code: `GameService._map_view` already accepts an empire ID; regular game reads require membership. The AI currently writes unstructured local logs, so an activity history needs new storage rather than assuming those files are a reliable game record.
