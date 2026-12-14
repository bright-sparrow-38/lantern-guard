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
