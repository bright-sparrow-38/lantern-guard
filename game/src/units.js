// Unit roster for Lantern Guard: four guards with one signature skill each
// and three shadow kinds. Every stat the combat and AI modules read lives
// here, so balance changes touch one file.

export const GUARD_DEFS = [
  {
    kind: 'watch',
    name: 'Watchman',
    short: 'WA',
    role: 'Melee lantern-keeper',
    hp: 20,
    atk: 7,
    def: 2,
    move: 4,
    rangeMin: 1,
    rangeMax: 1,
    speed: 6,
    color: '#f2b544',
    skill: {
      id: 'sweep',
      name: 'Lantern Sweep',
      cooldown: 3,
      desc: 'Hit every adjacent shadow for 3. No counter.',
    },
  },
  {
    kind: 'bolt',
    name: 'Bolt Ranger',
    short: 'BO',
    role: 'Crossbow, range 2-3',
    hp: 13,
    atk: 6,
    def: 1,
    move: 3,
    rangeMin: 2,
    rangeMax: 3,
    speed: 7,
    color: '#39c2c9',
    skill: {
      id: 'pierce',
      name: 'Piercing Bolt',
      cooldown: 3,
      desc: 'Range 2-4, ignores walls and cover, 7 damage.',
    },
  },
  {
    kind: 'ember',
    name: 'Ember Sage',
    short: 'EM',
    role: 'Flame caster, range 1-2',
    hp: 12,
    atk: 5,
    def: 1,
    move: 3,
    rangeMin: 1,
    rangeMax: 2,
    speed: 5,
    color: '#ff7a3c',
    skill: {
      id: 'nova',
      name: 'Ember Nova',
      cooldown: 3,
      desc: 'Target tile and neighbours take 4 and burn 2 rounds.',
    },
  },
  {
    kind: 'mender',
    name: 'Lamp Mender',
    short: 'ME',
    role: 'Healer and lamplighter',
    hp: 15,
    atk: 3,
    def: 1,
    move: 4,
    rangeMin: 1,
    rangeMax: 1,
    speed: 6,
    color: '#7ed957',
    skill: {
      id: 'mend',
      name: 'Mend / Relight',
      cooldown: 2,
      desc: 'Heal an ally for 7, or relight a dark lantern post.',
    },
  },
];

export const SHADOW_DEFS = {
  claw: {
    kind: 'claw',
    name: 'Shadow Claw',
    short: 'CL',
    role: 'Fast melee hunter',
    hp: 10,
    atk: 5,
    def: 0,
    move: 5,
    rangeMin: 1,
    rangeMax: 1,
    speed: 8,
    color: '#b388ff',
  },
  archer: {
    kind: 'archer',
    name: 'Shadow Archer',
    short: 'AR',
    role: 'Ranged, keeps its distance',
    hp: 8,
    atk: 4,
    def: 0,
    move: 3,
    rangeMin: 2,
    rangeMax: 3,
    speed: 6,
    color: '#7e57c2',
  },
  nightmare: {
    kind: 'nightmare',
    name: 'Nightmare',
    short: 'NM',
    role: 'Elite brute; its dread aura lowers nearby hit chance',
    hp: 26,
    atk: 8,
    def: 2,
    move: 4,
    rangeMin: 1,
    rangeMax: 1,
    speed: 4,
    color: '#e5484d',
  },
};

let nextId = 1;

export function makeUnit(def, side, x, y) {
  return {
    id: nextId++,
    kind: def.kind,
    name: def.name,
    short: def.short,
    role: def.role,
    side,
    x,
    y,
    hp: def.hp,
    maxHp: def.hp,
    atk: def.atk,
    def: def.def,
    move: def.move,
    rangeMin: def.rangeMin,
    rangeMax: def.rangeMax,
    speed: def.speed,
    color: def.color,
    skill: def.skill || null,
    cooldownLeft: 0,
    burnTurns: 0,
    alive: true,
    acted: false,
    moved: false,
    flash: 0,
    px: x,
    py: y,
  };
}

export function resetUnitIds() {
  nextId = 1;
}

export function guardsOf(units) {
  return units.filter((u) => u.side === 'guard' && u.alive);
}

export function shadowsOf(units) {
  return units.filter((u) => u.side === 'shadow' && u.alive);
}

// Initiative order for a round: fastest first, guards win ties so the player
// usually opens, then roster order keeps it stable.
export function initiativeOrder(units) {
  return units
    .filter((u) => u.alive)
    .slice()
    .sort((a, b) => {
      if (b.speed !== a.speed) return b.speed - a.speed;
      if (a.side !== b.side) return a.side === 'guard' ? -1 : 1;
      return a.id - b.id;
    })
    .map((u) => u.id);
}
