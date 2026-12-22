# Save action review

Goal: immediately apply reversible adjustments, explain what is pending, and provide a meaningful reset. A reset needs a well-defined baseline and must not undo unrelated orders or another player's later changes. This is a code review; the flows below were not all exercised live.

| Screen / action | Recommendation | Reset and constraints |
| --- | --- | --- |
| City production | Implemented: each adjustment saves immediately; unassigned cities remain in an incomplete draft until explicitly reassigned. The allocation from before the first change this turn is shown. | Reset to the allocation before editing when the city count still matches. The last complete allocation remains in effect while a draft is incomplete. |
| Industry | Cell controls already queue changes immediately. | Individual cancellation exists; add a planet-wide reset after handling shared city reservations and failure recovery. |
| Research | Node allocation already saves immediately with retry and local recovery. | Clear all exists; add an explicit restore-previous snapshot rather than assuming clear is reset. |
| Shipyard and military production | Replace the quantity/queue form with contextual design controls that immediately create or adjust orders. | Reset only the selected planet's pending orders; production orders and design-slot consumption need atomic adjustments and safe refunds. |
| Trade route editor | Auto-apply reversible amount and schedule adjustments after validation; retain destination/path preview before changing a route. | Restore the original route only while it is still editable and no cargo or later changes would be lost. Atomic replacement and concurrency handling are required. |
| Diplomacy credit transfer | Apply changed amounts immediately to the existing pending transfer. | Restore the original amount or clear it; avoid racing another tab. Diplomatic intent or declaring war needs deliberate action, not automatic editing. |
| Market | Keep explicit order placement: price and quantity together define a market commitment. | Reset draft fields before placing; cancel open orders via their existing cancellation action. Do not silently place market orders while typing. |
| Ship/drone designer | Keep a local draft with autosave/recovery; do not automatically publish invalid partial designs or consume design slots while editing. | Reset draft to last saved design; save remains an explicit commit when slot consumption or a shared design matters. |
| Arena fleet | Auto-save valid fleet changes where the server permits it, without silently marking the player ready. | Restore the fleet snapshot from when editing began, with conflict handling and budget validation. |
| Captain name, account name/password | Preserve explicit submission for text and credentials. | Reset unsent text locally; password changes are not safely reversible through a generic reset. |
| Messages, game creation, simulator run and end turn | Keep explicit action buttons: these send, create, run, or advance state rather than save a reversible adjustment. | Clear a draft where useful; do not represent irreversible actions as resettable. |

Cross-cutting requirements: show saving/failure status; retain drafts after network errors; serialize writes or version them to avoid lost changes; make reset scope explicit; and never undo confirmed changes from another user or tab without detecting the conflict.
