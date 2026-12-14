# Battle engine interface (protocol 1)

Status: the interface is implemented on both sides and tested, and the engine behind it simulates battles (movement, targeting, weapons, missiles, drones, damage, boarding). Its results are not the same as the old Python simulator's: the random numbers differ and some rules were deliberately changed (see `AGENTS.md`, "Rule changes and open questions").
The JSON Schema files in `schema/` are the contract; this document explains them.

## Who talks to whom

```
Python game server --(request JSON on stdin)--> Node engine process --(response JSON on stdout)--> Python
                                                        |
                                                        +--> recording file (keyframes, events), when options.record
```

- One Node process per battle. A round with many battles starts them in parallel.
- The same engine package also runs in the browser (in a Web Worker). That use is not covered
  here: it takes the same request and `rules` and steps the battle itself.
- The Python side lives in `Packages/anw/war/engineio.py`. The engine is `engine/` (pure TypeScript) and the command is `engine-cli/`.

## Files

| File | Purpose |
|---|---|
| `schema/rules.schema.json` | The rules file: component, hull, drone hull and weapon tables and the battle constants. |
| `schema/battle-request.schema.json` | One battle: empires, designs, ships, captains, seed, options. |
| `schema/battle-result.schema.json` | What the server applies to the galaxy afterwards, plus the log. |
| `schema/engine-response.schema.json` | The envelope the command prints: result or error. |
| `schema/fixtures/` | Real examples (see below). Regenerate with `scripts/py3 run python scripts/make_battle_fixtures.py`. |

## Rules file

- Built from the CSV data and `anw.func.globals` by `engineio.build_rules(galaxy)`. Cost, description
  and tech columns are left out: the engine does not use them.
- `version` is the first 16 hex characters of the SHA-256 of the canonical JSON (sorted keys, no
  spaces) of everything else. Same content gives the same version, so an old battle can be replayed
  under the rules it was fought with.
- Stored as `rules/<version>.json` and loaded once by Node and by the browser. Requests name the
  version they need (`rulesVersion`). Today the server builds the file from the loaded galaxy; later
  it should write it to disk whenever the CSV data change.
- `constants` holds the values from `globals.py` that the battle code uses (tick length 0.02 s,
  armor modifiers, rank modifiers, target preferences, quadrant angles, diplomacy engage flags, ...).

## Request

`engineio.build_request(battle, rulesVersion, options)` turns the old `ShipBattle` snapshot into this.

- **Primary data only.** Mass, thrust, shields, accelerations and costs are not sent; the engine
  derives them from the rules and the design. The request for six ships is about 30 KB of JSON,
  less than half of the old pickled snapshot. Tests check that the request is smaller than half.
- **Designs** list their components (`id`, `type`, optional `weaponId`) and weapons (`id`, `type`,
  `facing`, optional `droneDesignId`) per quadrant. Drone designs have the same shape and refer to
  `droneHulls`. Ids are strings and unique only within their quadrant.
- **Ships** carry: design, captain, owner, start position and facing, current internal structure
  points (`currentISP`), the ids they may attack (`targets`, from diplomacy), whether they are
  marine transports, and `missingComponents`.
- **Shields, armor, component hit points and ammunition always start full.** The old simulator
  rebuilt every quadrant at full strength at the start of a battle, so none of that is sent. What a
  ship carries from earlier battles is which components were destroyed and not yet repaired:
  `missingComponents` lists those ids per quadrant.
- **Seed:** an unsigned 32 bit integer (the old float seed in [0, 1) is multiplied by 2^32).
- **Options:** `maxTicks` (40000 as before), `keyframeInterval` and `hashInterval` (0 = off) and
  `record`.

## Response and result

The command prints `{"ok": true, "result": {...}, "stats": {...}}` or
`{"ok": false, "error": {"code": ..., "message": ...}}` and exits with status 0 in both cases when it
could answer, non-zero only for a crash. Error codes: `badRequest`, `unsupportedProtocol`,
`unknownRules`, `engineError`. On any error the server leaves the galaxy unchanged and may retry.

The result holds, per ship: `alive`, `takenOverBy` (empire that captured it by boarding, or `""`),
`currentISP` and the full `missingComponents` after the battle. Per captain: `experience`.
Also: `ticks`, `endedBy` (`allEmpiresDone`: every empire has nothing left to shoot at, or one ship with enemies has none left; `maxTicks`), the `log` lines and a `finalHash`.

### Applying a result (`engineio.apply_result`)

This is what the old `ShipSimulator.updateMyGalaxy` did, now done by the server from data:

1. Destroyed ships are marked dead. A destroyed marine transport destroys up to 10 of the regiments
   exposed aboard it (the server tracks those; they are not sent to the engine). Any other destroyed
   ship is removed from the galaxy together with its captain.
2. Surviving ships lose the components in `missingComponents`; their status and repair cost are
   recalculated. Their captains get the new experience.
3. A ship with `takenOverBy` changes owner (its captain and a copy of its design go to the new empire).
4. Every empire in the battle is mailed the log.

**Known quirk kept as it was:** the old code never copied a survivor's internal structure damage
back to the galaxy ship, so that damage was forgotten after the battle. `currentISP` is in the result
so it can be applied; set `engineio.APPLY_STRUCTURE_DAMAGE = True` to make it persist. This changes the
game, so it needs a decision from the game's designers.

## Tests

`tests/test_engine_interface.py` (47 tests):
- the rules, request, result and envelope match their schemas, and the fixtures are current;
- the request holds primary data only, lists lost components, marks transports, carries the right seed;
- **equivalence:** for four scenarios (a lopsided fight, marine transports flying in, ships that
  already lost components, an even fight where survivors lose components) the galaxy ends up
  identical whether the old simulator updated it in-process or the result went through JSON and
  `apply_result`. Breaking `apply_result` on purpose makes these tests fail.

## The command (`engine-cli`)

```
node engine-cli/dist/cli.bundle.mjs --rules-dir <dir> < request.json > response.json
node engine-cli/dist/cli.bundle.mjs --rules-file <file> < request.json
```
`cli.bundle.mjs` is one self-contained file (about 410 KB, built by esbuild), so the server needs Node but not
`node_modules`. It starts and answers in about 0.16 s; the unbundled build took about 1.1 s on the Docker bind mount
because it loads hundreds of small files.
- `--rules-dir`: the rules file is `<dir>/<rulesVersion>.json`. `--rules-file`: use that file whatever its name
  (its `version` must still match the request).
- Prints exactly one line of JSON: the response envelope. Exit status 0 whenever a response was written
  (also for `{"ok": false}`), 2 for bad usage (no rules option), 1 for a crash.
- Checks, in order: JSON syntax, protocol number, request schema, rules file readable and valid and of the
  right version, every id in the request points at something (`checkReferences`), then simulates, then
  validates its own result against the schema before printing it.

## Starting it from Python

`engineio.run_engine(request, command, timeout)` starts one process, sends the request on stdin and returns
`(result, stats)`, or raises `EngineFailed(code, message)` (the engine's error codes plus `processFailed`,
`badResponse` and `timeout`). `engineio.run_engines(requests, command, workers)` runs several battles at once, at
most `workers` processes at a time, and returns a dict battle id to `(result, stats)` or the `EngineFailed`; one
failing battle does not stop the others. `command` may be a function of the request. Tested with a stand-in
command (`tests/fake_engine.py`): good answer, error answer, crash, non-JSON output, missing command, timeout,
six 0.5 s battles finishing in under 2.5 s together, and the worker limit.

## Engine package (`engine/`)

- Pure TypeScript: the build config has no Node or DOM types, so a file, network or DOM call in `engine/src`
  does not compile. Runs unchanged in Node and in a browser worker.
- `src/generated/` (types and the embedded schemas) is **generated** from `schema/` by `npm run gen:types`
  (`scripts/gen-types.mjs`). Edit the schemas, not the generated files.
- `validateRequest/Result/Rules/Response` (ajv), `checkReferences`, `simulate`, `EngineError`.
- `src/math/`: the deterministic random numbers and trigonometry (next section).
- `src/derive.ts`: `deriveShipStats` works out everything a ship has at the start of a battle from its design, lost components, structure points and captain's experience: totals (mass, thrust, power, battery, radar, ...), per quadrant shields, armor and targeting, weapons (operational, lock time, position), ordered weapon lists, radius, range, assault strength, rank. A port of the Python `setMyStatus` methods. **Checked against the Python version**: `schema/fixtures/*.initial-stats.json` holds the values the Python simulator derived for every ship of the two fixture battles (written by `scripts/make_battle_fixtures.py`), and the tests require the same numbers. Deliberate differences, all where Python depended on dictionary order or its own rounding: fixed quadrant order (fore, aft, port, star) and weapon id order for equal ranges, the longest anti-missile range as external radius, `Math.round` instead of Python's half-to-even for the 2 place rounding of accel and rotation.
- `src/geometry.ts`: compass bearings (0 up, 90 right), turn direction, weapon range and arc, hit quadrant, collision box test. Checked against the Python helpers on 2,500 random cases (`test/vectors/geometry.json`, written by `scripts/make_geometry_vectors.py`): exact for yes/no and side results, within 1e-9 for distances and angles.
- `src/movement.ts`: one tick of movement (`stepMotion`), same order as Python: speed moves toward the target speed, outside the battle area (a box from -200 to +200, `constants.battleWorldWidth/Height`) the ship slows by 1 % a tick (stops if it cannot turn), the direction is taken from the heading before the turn, then it turns and moves. Differences: speed snaps to the target speed when within one step of 0.01 (Python stepped past it and wobbled by 0.01), and the heading is kept in 0..360.
- `src/grid.ts`, `src/collide.ts`: a spatial grid and the ship-with-ship contact pass of `KWorld.checkCollide` (who may notice whom within `constants.alternateTargetRadius`, and which hulls touch for boarding). The grid returns neighbors in index order, so the contacts come out in exactly the order of the old all-pairs loop; tests compare the two on five random scenes, and the grid is faster. Dead ships no longer look for targets (no effect in Python). Missile contacts come with missiles.
- Rules rows are strictly typed in `schema/rules.schema.json` (every field of a component, hull and weapon, the hard points, the rank modifiers), so the generated TypeScript types catch a misspelled field. The rules file now also carries `constants.droneHardPoints` (fixed in the Python class, not in `globals.py`).
- Tests (Vitest) use the Python fixtures: schema validation of every fixture, broken ids found, `simulate` returns a
  schema-valid result, and the command's behavior (10 cases). Run: `scripts/node check` (generate types, build,
  typecheck, test). Passes on Node 26 and Node 24 (`NODE_VERSION=24 scripts/node build` first).

## Deterministic math (`engine/src/math/`)

The browser and the server must compute identical numbers, so the engine never uses `Math.sin`, `cos`, `atan2`,
`pow`, `exp`, `log`, `hypot`, `Math.random`, `**` or the clock. A test scans `engine/src` and fails on any of them.
Square root, floor, abs, min, max and `+ - * /` are exact in every engine and are fine.

| Need | Used | Notes |
|---|---|---|
| Seeded random numbers | `pure-rand` 8.4.2, xoroshiro128+ (`Rng`) | State is four 32 bit integers (goes into keyframes). `int(lo, hi)` is unbiased; `d100()` is 1 to 100. |
| `sin`, `cos`, `atan2` | `@stdlib/math-base-special-*` 0.3.1 | Pure JavaScript ports of fdlibm. Checked: no call to an engine-dependent `Math.*` anywhere in their code. |
| Degrees | `sinDeg`, `cosDeg` (ours, on top of the above) | Game angles are degrees. Exact at multiples of 90; never returns -0. |

- **Versions are pinned** (exact numbers, no `^`). `test/math.test.ts` compares 50 dice rolls, random states and 200 each of
  `sin`, `cos`, `sinDeg`, `cosDeg` and `atan2` results **bit for bit** with `test/vectors/golden.json`. A library upgrade
  or a different Node version or browser that changes one bit fails the test, because stored battles have to replay.
  Regenerate on purpose with `UPDATE_GOLDEN=1 npm test` inside `engine/`. Passes on Node 26 and Node 24 (browsers still
  to be checked, for example with Playwright).
- Accuracy against `Math.sin/cos/atan2` is within 2 ulps; results are not identical to them, only to themselves.
- Python's `round(x, 2)` and integer division have no direct equivalent: the engine will define its own rounding
  helpers where the rules need them.

## Not designed yet

- **Keyframes, events, state hashes.** The recording is written to a file by the engine and is not
  part of the result. Its content depends on the engine's state layout. Plan: a versioned, opaque
  `state` blob per keyframe, and a small typed set of event kinds (shot, hit, destroyed, boarding, ...).
  The result's `finalHash` is empty until the engine provides one.
- **Checking the golden results in real browsers** (Chrome, Firefox, Safari engines).
- **Browser stepping API** (`init`, `step`, `saveState`, `loadState`); see AGENTS.md.
- **Writing the rules file to disk** (`rules/<version>.json`) from the server when the data change.
- **Versioning:** `protocol` is an integer. Additions that old readers can ignore keep the number;
  anything else increases it. The Schema files use `additionalProperties: false` so drift is caught.
- `src/targeting.ts`: when a ship looks for a target (`retargetDue`), which one (`nearestTarget` with hull preferences, `assaultTarget`), its mode (`chooseMode`), which way it turns (`rotationDirection`) and when boarding may start (`mayAssault`). Checked against the real Python `Ship` methods (`engine/test/vectors/targeting.json`). Difference: no target, or finished boarding, gives mode `escape`; Python's assignment was a typo for a comparison.
- `src/power.ts`, `src/weapons.ts`: a ship's energy each tick (shield regeneration, weapon charging, batteries, lock timer) and whether a weapon is ready to fire and at what (`preFireCheck`, target choice, ammunition). Checked against the real Python methods (`engine/test/vectors/weapons.json`). Difference: weapon charging conserves energy (Python lost the unused part of a share).
- `src/damage.ts`, `src/fire.ts`: what a hit does (shields, armor, components, structure; `takeQuadHit`) and how a direct or anti-missile shot is rolled (`directShot`, `amsShot`). Checked against the real Python `Quad.takeHit` and `Weapon.fire*` (`engine/test/vectors/damage.json`). `derive.ts` takes `damagedComponents`: parts hurt in this battle keep their mass and count but do nothing.
- `src/battle.ts` (+ `state.ts`, `missile.ts`, `events.ts`, `hash.ts`): the battle itself. `new Battle(request, rules)` builds the state, `step()` runs a tick, `result()` gives the effects for the galaxy. `saveState()` returns a JSON copy of the state (a keyframe); `new Battle(request, rules, state)` continues from it, so rewinding is "load the nearest keyframe, step forward". `hash()` fingerprints the state so two copies can be compared. `runBattle(battle, options, recorder)` runs to the end and calls a `Recorder` with keyframes (start, every `keyframeInterval` ticks, end), hashes (every `hashInterval` ticks, and the end) and each tick's events. The command's `--record-file <path>` writes them as JSON lines (`header`, `keyframe`, `hash`, `events`, `end`) when the request has `record: true`. The state holds only plain data (ships refer to each other by index), so a keyframe is the same on the server and in a browser; the request and the rules are not part of it.
- `src/recording.ts`, `src/version.ts`: the playback recording and the version numbers. See `schema/recording.schema.json` for the file and `docs/web-architecture.md` section 7 for how it is used. `ENGINE_VERSION` is in every result (`engineVersion`, optional because the old Python simulator did not know it) and recording; `STATE_VERSION` is in every saved state; `RECORDING_VERSION` is in every recording. The command takes `--recording-file <path>` (gzipped JSON, written when the request has `record: true`; the response's `stats.recordingPath` says where) next to `--record-file <path>` (the engine's own keyframes, hashes and events, for debugging).

