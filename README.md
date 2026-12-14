# Lantern Guard

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/bright-sparrow-38/lantern-guard/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/bright-sparrow-38/lantern-guard/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

A complete, original turn-based tactics game for the desktop browser. Four
lantern-carrying guards hold a rift-lit border against shadow creatures on a
12x9 grid, across a three-map campaign with S/A/B/C grades and between-map
upgrades. Everything is drawn and sounded in code: no image or audio files,
no libraries, no network requests.

Serve `game/` with any static file server, or run `node serve.ts` and open
http://localhost:8123. Hand the entry in with
`mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

## How to play

Units act one at a time in initiative order (fastest first; the order bar at
the top shows the whole queue with the current actor highlighted). On a
guard's turn: move across the blue tiles (a move can be undone until the
guard acts), then attack a red shadow, use a skill on a gold target, or
wait. Hovering a shadow shows an honest damage forecast - damage, hit and
crit chances, the counterattack, and every modifier that produced those
numbers - including a preview of the shot after moving into range. Clicking
a shadow that is reachable after a move moves and attacks in one click.

Keyboard: arrow keys or WASD move the cursor, Enter confirms, Tab inspects
the next guard, Space waits, Esc cancels, M mutes.

A map is won when every shadow is defeated and the rifts have no spawns
left; it is lost when all four guards fall. Grades reward speed and
survivors. Between maps the squad recovers and drafts one of three upgrades
(+2 ATK, +4 HP, faster skills, +1 MOVE). The best campaign grade and round
count are kept in localStorage.

## The squad

- **Watchman** (HP 20, ATK 7, MOVE 4, melee) - *Lantern Sweep*: 3 damage to
  every adjacent shadow, no counterattack.
- **Bolt Ranger** (HP 13, ATK 6, MOVE 3, range 2-3) - *Piercing Bolt*:
  range 2-4, ignores walls and cover, 7 damage.
- **Ember Sage** (HP 12, ATK 5, MOVE 3, range 1-2) - *Ember Nova*: a tile
  and its neighbours take 4 and burn for 2 rounds.
- **Lamp Mender** (HP 15, ATK 3, MOVE 4, melee) - *Mend / Relight*: heal an
  ally for 7, or relight a dark lantern post.

## The shadows

- **Shadow Claw** - fast melee hunter (MOVE 5, speed 8).
- **Shadow Archer** - range 2-3; keeps to the far edge of its range.
- **Nightmare** - elite brute (one per map, stronger each map); its dread
  aura lowers the hit chance of adjacent guards by 10.

Shadow AI scores every reachable tile against every guard it could strike:
expected damage, a large bonus for a kill, a preference for wounded guards,
wall cover, and a penalty for ending inside lantern light. When nothing is
in reach it advances on the nearest guard along the same movement flood the
player sees.

## Terrain and the light

- **Lantern posts** light every tile within Manhattan distance 2. Shadows
  standing in light take +2 damage; shadows in darkness gain +1 DEF and +5
  hit. Guards standing in light hit 10% more often. Dark posts can be
  relit by the Lamp Mender, so light is a resource you fight to expand.
- **Stone walls** block movement and ranged line of sight. A unit hugging a
  wall has cover: ranged attacks against it lose 15 hit.
- **Rift mouths** spawn a new shadow every third round (and immediately if
  the map is ever emptied while spawns remain), up to a per-rift budget
  shown on the tile.

Combat: base hit 85, crit 10% for 1.5x damage, counterattacks at 60%
damage and 70% hit when the defender survives and the attacker is inside
its range. Skills never draw a counterattack. Burning units take 2 damage
at the start of their activation.

## The campaign

1. **Border Path** (par 9) - an open road, one lit post, one rift.
2. **Rift Courtyard** (par 11) - a walled keep around a dark central post;
   two rifts feed claws and archers from both corners.
3. **Lantern Tower** (par 13) - split corridors, four posts, a full-strength
   Nightmare guarding the tower door.

## Design notes

```
 index.html --> src/main.js (state, turns, input, animation)
                  |  |  |  |  |
   grid.js <------+  |  |  |  +--> render.js (board, sprites, panels)
   units.js <--------+  |  +-----> audio.js  (WebAudio synth)
   combat.js <----------+--------> storage.js (best campaign)
   ai.js <--------------+
   campaign.js <--------+
   shots.js (screenshot poses, plays real turns then freezes)
```

Three decisions shaped the game:

1. **One initiative queue, not alternating phases.** Interleaved turns make
   the order bar a real planning tool: you can see that the fast Claw acts
   before your Bolt Ranger, and spend a move to break its line instead of
   discovering the fact afterwards. It also keeps the board state readable
   in a single screenshot - the acting unit, the queue and the ranges are
   all on screen at once.
2. **The forecast never lies.** `forecastAttack` in combat.js is the single
   source of every number the panel shows, and `resolveAttack` applies
   exactly those numbers. The preview even works through a planned move,
   pricing the shot from the tile you would move to, so positioning
   decisions are made with full information and misses always have a
   visible reason (cover, dread, darkness).
3. **Light is terrain you manufacture.** Lantern posts start mostly dark;
   the Mender's relight skill turns a support action into permanent board
   control that weakens shadows and steadies guard aim. Because the shadow
   AI avoids ending its move in light, relighting a post also herds the
   enemy - the same mechanic serves offence, defence and area denial.

## System design intent

Each system exists to force a specific kind of decision; none of them is
decoration.

### Speed-interleaved initiative

Turn order is a single queue sorted by speed, not alternating team phases.
The intent is to make *time* a visible resource: the order bar shows the
fast Shadow Claw acting before your Bolt Ranger, so a move is often spent
breaking a line of fire or stepping out of reach rather than dealing
damage. Decision points: kill the unit that acts next or the unit that
hits hardest; spend the Mender's heal now or hold it for the guard the
Nightmare is about to strike; use the Watchman's sweep before or after
the Claw's activation, knowing the counterattack rules change with the
order. Because the queue is fully visible, a death is almost always
traceable to a choice, not to hidden information.

### Lantern light

Light is the game's central terrain, and it is manufactured, not given.
Lit tiles weaken shadows (+2 damage taken, no darkness bonus) and steady
guard aim (+10 hit), while dark posts sit on the map as objectives the
Lamp Mender can claim with an action. The intent is to make positioning
compound: a post lit in round 2 pays out on every exchange for the rest
of the map, and because the shadow AI avoids ending its move in light,
relighting also herds enemies toward the corridors you have covered.
Decision points: spend the Mender's turn healing now or lighting the
post that makes the next three turns safer; fight inside your light and
concede ground, or push into darkness for a kill and accept worse odds;
which post to light first when the squad can only hold one.

### Stone walls and cover

Walls block movement and ranged line of sight, and any unit hugging a
wall gains cover (−15 hit against ranged attacks). The intent is to give
the 12x9 board a readable geometry: corridors, chokepoints and firing
lanes that both sides must route around, with the Bolt Ranger's Piercing
Bolt as the one paid exception that ignores cover. Decision points: park
the Ranger behind a wall corner for cover and accept a narrower firing
lane; bait a Shadow Archer into the open where it loses cover; spend a
skill charge on Piercing Bolt to delete a covered target, or save it for
the Nightmare. The forecast always names cover when it applies, so the
geometry is priced into every shot before it is taken.

### Rift reinforcements

Rift mouths spawn a shadow every third round up to a shown budget, and
spawn immediately if the map is ever emptied early. The intent is to put
a clock on turtling: a squad that sits in its lantern light and waits
will be outnumbered, while a squad that rushes the rift fights at worse
odds far from its posts. Decision points: advance to camp the rift's
spawn tiles or hold the lit ground and absorb waves; burn skills on the
current wave or save them for the spawn round; split the squad to cover
two rifts on later maps or stay together and concede one flank. The
"+N" badge on each rift keeps the remaining pressure legible at a
glance.

### Three-map campaign and S/A/B/C grades

The campaign escalates by geometry before it escalates by numbers:
Border Path teaches light and forecasts on an open road, Rift Courtyard
adds a walled keep, a dark central post and two rifts, and Lantern Tower
splits the squad across corridors against a full-strength Nightmare.
Grades (S/A/B/C from rounds against par and guards standing) exist to
make the same map replayable as an optimisation problem, and the
between-map upgrade draft (+2 ATK, +4 HP, faster skills, +1 MOVE) lets a
run specialise: a damage squad clears faster but bleeds, a mobility
squad lights posts earlier but hits softer. Decision points: chase par
for the grade or play safe for survivors; draft the upgrade the next
map's geometry rewards rather than the one that flatters the last map;
accept a B with four guards standing over an S bought with a death the
campaign still has to carry.

## Files

- `main.ts` - hand-in program: copies `game/` and `screenshots/` to the
  output directory and writes `dossier.json` with the vendored library.
- `serve.ts` - dependency-free local server for play-testing.
- `game/` - the playable game (HTML, CSS, ES modules under `src/`).
- `screenshots/` - four real renders: title, mid-battle with forecast,
  a critical-hit attack, and the S-grade victory report.
- `shots.json` - the `?shot=` poses used to take the screenshots.

Run `?smoke=1` in the browser to execute the built-in smoke tests, which
play the whole campaign with the auto-player and assert the win, loss,
upgrade and grading paths.
