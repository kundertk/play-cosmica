# Independent resource trades

Goal: allow multiple separately editable and cancellable resource trades between the same planets, including one-time and recurring orders. Creating a trade reserves its own resources; retrying the same request must not reserve them twice.

- [x] Give web-created regular trades unique, idempotent request identities while retaining existing route IDs. API clients can provide `request_id` for the same behavior; requests without one retain legacy replacement semantics. All-production routes retain the game's existing source limit.
- [x] Remove game-rule assumptions that route IDs encode exactly three fields; use the route's actual source, destination and type when resolving, displaying and removing it.
- [x] Preserve independent identities through editing and cancellation, use route fields for capture cleanup, and support multiple orders in the shared mockup and map stacks.
- [x] Verify reservations, retries, cancellation/refunds, round delivery, changes to destination and legacy behavior with focused server and browser tests. General membership and visibility remain covered by the map tests.
- [x] Verify trade cleanup when a planet is captured, including more than one independently identified shipment.
