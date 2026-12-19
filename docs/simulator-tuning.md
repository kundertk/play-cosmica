# Simulator tuning

Open **Simulator** in the top navigation. Set the players, fleet size and seed, then choose a pilot for each side.
Choose a specific stock ship or random stock fleets. **Weapon type** lets you keep the stock loadout or fit one
test weapon from the energy gun, impact gun, torpedo, missile, or drone launcher families. The test fit removes stock
weapons and their ammunition, then adds the selected weapon and its ammunition or matching stock drone. A random
fleet draws from hulls that can carry the fit. **Gun facing** can point the offensive weapons forward, starboard or aft to isolate one firing direction. Use **Fit radar scanners** to
equip experimental fleets, since the stock fleet pool has no radar. The test fit uses a free slot where available and
otherwise replaces an armor component. **Identical fleets** and **Swap starting sides** help compare pilots with the same seed.

## Controls available now

| Option | Values or behavior |
| --- | --- |
| Pilot profile per side | **Classic** keeps current behavior. **Classic · slow on turns** keeps Classic steering with a tunable turning speed (45% by default). **Hold range** adjusts heading and desired speed to keep an appropriate gun trained on the target within a preferred range band. **Maneuvering fire** keeps moving while aiming within the band. |
| Rank-based command network | Off by default. Fleets start with an Admiral, Commanders, and Lieutenants. Higher ranks relay their target to up to three ships in the next available lower rank within the command radius. Followers closing on the enemy regroup if they drift too far from their leader. Experience breaks priority ties within a rank. |
| Pilot variation | At 40% by default, each ship gets seeded differences in reaction time, pace, engagement range, and retreat threshold. Set it to 0% for uniform pilots. Differences belong to individual ships and stay consistent through the run. |
| Preferred range band | The default band is 75–85% of the leading weapon’s range. Begin braking before entering the band. Close if the target moves beyond it and make room if the target closes inside it. |
| Evasion per side | **Off**, **When under fire**, or **When threatened**. Incoming missiles and shots are stronger signals than simply being selected as an enemy target. Threat-based evasion also checks whether a nearby enemy is targeting the ship with a weapon in range and arc. |
| Radar early warning | Working radar increases missile warning time when evasion is enabled. |
| Prefer targets in firing arc | Per-player checkbox for any pilot profile. At the normal retarget interval, favor an enemy already in range and arc of a working, supplied offensive weapon, regardless of mount direction. Keep the current target if it still qualifies; otherwise use normal targeting when no shot is available. Rank-based command orders still take priority. |

### Weapon mounts

- **Forward guns.** Slow before entering the range band, then face the target and fire.
- **Side guns.** Turn the armed side toward the target and slow if there is a shot. Maneuvering fire keeps crossing the target’s line of sight while it has a shot.
- **Aft guns.** Approach until there is room to turn inside useful firing range, bring the stern to bear, and slow or stop for sustained fire when safe. Pull away when threatened if that keeps the aft guns in arc. A later attack-loop profile could reapproach after pulling beyond range.
- **Mixed mounts.** Decide whether to steer for the longest working gun, the strongest group of guns that can bear together, or a player-selected preference.

In Classic, closing points the bow at the target. In range, steering aligns the longest working gun. Weapon firing checks each gun's own range and arc, and movement continues toward the ship's full engine-derived speed. See [targeting](../engine/src/targeting.ts), [battle](../engine/src/battle.ts), and [movement](../engine/src/movement.ts).

## Later experiments

- **Jamming.** Decide what it can disrupt before feeding it into piloting. Candidate effects include delaying enemy lock or interfering with missile tracking. Treat a missile already inbound as a threat until the tracking rules say otherwise. The engine derives radar and jamming stats today, and radar can provide early warning in the simulator.
- **Attack loops.** Compare deliberate forward passes and aft-gun withdrawal loops against the current Maneuvering fire setting.
- **Flyby target selection.** Compare the firing-arc option against current targeting with the same seed for forward, side, and aft guns. Observe sustained fire and tight turns, and compare battle outcomes; the option selects targets but does not itself change steering or speed.
- **Focus fire.** Compare coordinating ship targets with the current preference for the nearest eligible target of a preferred hull type.

## How to compare

Use identical fleets for Classic and the experimental profile. Run paired battles with the same seed and swap the sides' starting positions. Test forward, side, and aft loadouts separately before trying mixed fleets. Compare time with guns in range and arc, damage dealt, and surviving Battle Value. Record the settings alongside the seed so a run can be reproduced.
