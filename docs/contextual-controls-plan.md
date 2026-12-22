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
