# AI campaign handoff

## Goal

Build two small, repeatable campaign tests using full round resolution. One has a single AI attempt to conquer a map of neutral systems. The other pits two AI empires against each other. An AI can surrender when its position is hopeless. The user chose to leave its remaining planets and forces neutral.

## Current state

- Branch: `codex/ai`. Preserve existing uncommitted changes; check git status before editing.
- `tests/test_ai_campaign.py` covers a 25-round human-versus-AI legacy scenario, troop production, movement, visibility, and a staged invasion. Last focused run: 11 passed. The broader Python suite passed 719 tests before the most recent small AI edits.
- `Packages/anw/aw/ai.py` now builds a bounded force, queues marine installations, gathers troops, clears orbits before troop transports in most cases, and occasionally commits transports early (15%). Existing game rules create temporary transports for moving regiments.
- `findTargetSystems` was just changed to consider other AI empires when diplomacy permits movement. This change has not yet been tested.
- `tests/test_ai_solo_campaign.py` runs a seeded seven-planet campaign: three AI planets (50/20/20 cities), a five-city neutral choke point, and three more five-city neutral planets. Each neutral starts with three defenders. The AI now builds a fleet and regiments and captures all seven systems within 60 rounds. The focused solo and existing campaign suites pass (13 tests).
- AI economic planning now assigns connected systems by paths from the homeworld, keeps resource roles stable between rounds, forwards stock along legal adjacent trade routes, and supports five-city industry plans. Large clusters cycle resource roles instead of failing after eight planets. Further work: assess broader balance, disconnected territories, and multi-seed reliability; legacy AI still uses stock designs and legacy industry behavior.
- The two-AI campaign test and surrender implementation do not exist yet.

## Next steps

1. Create a tiny test-only map where two AI empires compete. The solo takeover scenario now passes for its seeded map; expand coverage as needed. Use the real galaxy generator, real round resolution and TypeScript battle engine. Seed both turn and battle RNG in the tests, capture errors, and cap the number of rounds. Record ownership and force history. Check whether the solo AI controls every system and whether one of the two rivals defeats the other. If the current AI fails a goal, report that honestly with an expected-failure acceptance test while keeping infrastructure checks meaningful.
2. Define a conservative, testable hopelessness criterion for surrender. Transfer the surrendering empire's planets **and forces** to neutral. The old human surrender merely hands control to AI and does not implement these semantics. Preserve ship design and captain references, cancel or resolve pending orders and trade routes safely, and verify persistence and subsequent battles. Do not let surrender fire merely because an AI is temporarily weak or still building its first fleet.
3. Test AI-versus-AI target selection, surrender thresholds, neutral ownership of planets and forces, and full round behavior. Run `scripts/py3 test tests/test_ai_campaign.py` plus the new focused tests, then relevant regression checks. Update this file and `docs/rival-ai-plan.md` with results.

## Important constraints

- AI empires must follow the same rules and visibility as human players. Do not inspect other players' pending orders. Current legacy AI still uses pre-existing ship designs and legacy industry decisions, so the full equal-rules and original design work remains outstanding.
- A 100% takeover means all map systems belong to one AI, including previously neutral systems. Surrender can leave planets neutral, so the surviving AI still needs to take them.
- Use test-only fixtures and temporary data. Do not add the test map to the playable map list.
- A prior broad test run completed 719 Python tests successfully, but preceded the most recent AI edits. No changes have been committed or pushed on this branch.
