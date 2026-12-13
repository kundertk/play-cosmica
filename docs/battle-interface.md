# Battle engine interface (protocol 1)

Status: designed and tested on the Python side. The Node engine does not exist yet.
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
- The Python side lives in `Packages/anw/war/engineio.py`.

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
Also: `ticks`, `endedBy` (`allEmpiresDone` or `maxTicks`), the `log` lines and a `finalHash`.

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

## Not designed yet

- **Keyframes, events, state hashes.** The recording is written to a file by the engine and is not
  part of the result. Its content depends on the engine's state layout. Plan: a versioned, opaque
  `state` blob per keyframe, and a small typed set of event kinds (shot, hit, destroyed, boarding, ...).
  The result's `finalHash` is empty until the engine provides one.
- **How the command is started** (`node engine-cli/dist/cli.js --rules-dir rules < request.json`)
  and how Python collects results from several parallel processes.
- **Browser stepping API** (`init`, `step`, `saveState`, `loadState`); see AGENTS.md.
- **Versioning:** `protocol` is an integer. Additions that old readers can ignore keep the number;
  anything else increases it. The Schema files use `additionalProperties: false` so drift is caught.
