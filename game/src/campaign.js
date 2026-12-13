// Campaign data for Lantern Guard: three maps whose walls, lantern posts
// and rift mouths change the plan each time, the between-map upgrade draft,
// and the S/A/B/C grading that judges a clear by rounds and survivors.

export const MAPS = [
  {
    name: 'Border Path',
    subtitle: 'Hold the lantern road',
    par: 9,
    terrain: [
      '............',
      '...##.......',
      '.....#......',
      '..#....##...',
      '............',
      '....##......',
      '.#......#...',
      '.......##...',
      '............',
    ],
    lamps: [
      { x: 3, y: 4, lit: true },
      { x: 9, y: 6, lit: false },
    ],
    rifts: [{ x: 10, y: 0, left: 2, spawnKind: 'claw' }],
    guardSpawns: [
      { x: 1, y: 4 },
      { x: 1, y: 3 },
      { x: 1, y: 5 },
      { x: 2, y: 4 },
    ],
    shadowSpawns: [
      { kind: 'claw', x: 9, y: 3 },
      { kind: 'claw', x: 10, y: 5 },
      { kind: 'archer', x: 10, y: 2 },
      { kind: 'nightmare', x: 11, y: 4 },
    ],
  },
  {
    name: 'Rift Courtyard',
    subtitle: 'Light the courtyard heart',
    par: 11,
    terrain: [
      '............',
      '..##....##..',
      '..#......#..',
      '....#..#....',
      '....#..#....',
      '....#..#....',
      '..#......#..',
      '..##....##..',
      '............',
    ],
    lamps: [
      { x: 2, y: 4, lit: true },
      { x: 5, y: 4, lit: false },
      { x: 9, y: 4, lit: false },
    ],
    rifts: [
      { x: 11, y: 0, left: 2, spawnKind: 'claw' },
      { x: 11, y: 8, left: 1, spawnKind: 'archer' },
    ],
    guardSpawns: [
      { x: 1, y: 4 },
      { x: 0, y: 3 },
      { x: 0, y: 5 },
      { x: 1, y: 5 },
    ],
    shadowSpawns: [
      { kind: 'claw', x: 8, y: 2 },
      { kind: 'claw', x: 8, y: 6 },
      { kind: 'claw', x: 10, y: 4 },
      { kind: 'archer', x: 11, y: 3 },
      { kind: 'archer', x: 11, y: 5 },
      { kind: 'nightmare', x: 8, y: 4 },
    ],
  },
  {
    name: 'Lantern Tower',
    subtitle: 'The last light on the border',
    par: 13,
    terrain: [
      '..#....#....',
      '..#....#..#.',
      '....##....#.',
      '.##....##...',
      '......#.....',
      '.##....##.#.',
      '....##......',
      '..#....#..#.',
      '..#....#....',
    ],
    lamps: [
      { x: 2, y: 4, lit: true },
      { x: 5, y: 1, lit: false },
      { x: 8, y: 4, lit: false },
      { x: 5, y: 7, lit: false },
    ],
    rifts: [
      { x: 11, y: 1, left: 2, spawnKind: 'claw' },
      { x: 11, y: 7, left: 2, spawnKind: 'archer' },
    ],
    guardSpawns: [
      { x: 0, y: 4 },
      { x: 1, y: 3 },
      { x: 1, y: 5 },
      { x: 0, y: 3 },
    ],
    shadowSpawns: [
      { kind: 'claw', x: 7, y: 2 },
      { kind: 'claw', x: 7, y: 6 },
      { kind: 'claw', x: 9, y: 4 },
      { kind: 'archer', x: 11, y: 3 },
      { kind: 'archer', x: 11, y: 5 },
      { kind: 'nightmare', x: 10, y: 4 },
    ],
  },
];

export const UPGRADES = [
  {
    id: 'atk',
    name: 'Sharper Flames',
    desc: 'Every guard gains +2 ATK for the rest of the campaign.',
  },
  {
    id: 'hp',
    name: 'Thicker Coats',
    desc: 'Every guard gains +4 max HP and heals 4 now.',
  },
  {
    id: 'cd',
    name: 'Quick Hands',
    desc: 'Guard skills recharge 1 round faster (minimum 1).',
  },
  {
    id: 'move',
    name: 'Light Boots',
    desc: 'Every guard gains +1 MOVE for the rest of the campaign.',
  },
];

export function draftUpgrades(rng) {
  const pool = UPGRADES.slice();
  const draft = [];
  while (draft.length < 3 && pool.length > 0) {
    const i = Math.floor(rng() * pool.length);
    draft.push(pool.splice(i, 1)[0]);
  }
  return draft;
}

export function applyUpgrade(state, upgrade) {
  for (const u of state.units) {
    if (u.side !== 'guard') continue;
    if (upgrade.id === 'atk') u.atk += 2;
    if (upgrade.id === 'hp') {
      u.maxHp += 4;
      u.hp = Math.min(u.maxHp, u.hp + 4);
    }
    if (upgrade.id === 'move') u.move += 1;
    if (upgrade.id === 'cd' && u.skill) {
      u.skill = { ...u.skill, cooldown: Math.max(1, u.skill.cooldown - 1) };
    }
  }
  state.upgradesTaken.push(upgrade.id);
}

// Grade a cleared map: speed and survivors both count, so a slow flawless
// clear and a fast bloody one land in the same band.
export function gradeFor(map, stats) {
  if (stats.deaths === 0 && stats.rounds <= map.par) return 'S';
  if (stats.deaths <= 1 && stats.rounds <= map.par + 3) return 'A';
  if (stats.deaths <= 2) return 'B';
  return 'C';
}

const GRADE_SCORE = { S: 4, A: 3, B: 2, C: 1 };

export function campaignGrade(grades) {
  if (grades.length === 0) return 'C';
  const avg = grades.reduce((s, g) => s + GRADE_SCORE[g], 0) / grades.length;
  if (avg >= 3.5) return 'S';
  if (avg >= 2.5) return 'A';
  if (avg >= 1.5) return 'B';
  return 'C';
}

// Between maps the squad catches its breath: fallen guards return at
// three-quarter strength and the living recover most of what they lost.
export function recoverSquad(units) {
  for (const u of units) {
    if (u.side !== 'guard') continue;
    if (!u.alive) {
      u.alive = true;
      u.hp = Math.ceil(u.maxHp * 0.75);
    } else {
      u.hp = Math.min(u.maxHp, u.hp + Math.ceil((u.maxHp - u.hp) * 0.75));
    }
    u.burnTurns = 0;
    u.cooldownLeft = 0;
  }
}
