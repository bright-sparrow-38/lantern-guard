// Combat resolution for Lantern Guard: damage forecasts the player can
// trust, hit and crit rolls, counterattacks, lantern-light and wall-cover
// modifiers, burn ticks and the four guard skills. Every number shown in
// the forecast panel comes from forecastAttack, and resolveAttack applies
// exactly those numbers, so the preview never lies.

import { hasCover, inLight, manhattan } from './grid.js';

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function rng() {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dreadAura(state, attacker) {
  if (attacker.side !== 'guard') return false;
  return state.units.some(
    (u) => u.alive && u.kind === 'nightmare' && manhattan(u, attacker) <= 1,
  );
}

// Forecast one attack. opts: { skill: 'pierce' | 'nova' | null, from }.
// Returns damage, hit chance, crit chance, counter forecast and the list of
// modifier notes the panel prints.
export function forecastAttack(state, attacker, defender, opts = {}) {
  const notes = [];
  const ranged = (opts.skill === 'pierce' ? 4 : attacker.rangeMax) > 1;
  let damage = attacker.atk - defender.def;
  let hit = 85;

  if (opts.skill === 'pierce') {
    damage = 7 - defender.def;
    hit = 90;
    notes.push('Piercing: ignores walls + cover');
  }
  if (opts.skill === 'nova') {
    damage = 4;
    hit = 100;
    notes.push('Nova: splashes neighbours, burns 2');
  }

  const defInLight = inLight(state.map, defender.x, defender.y);
  const attInLight = inLight(state.map, attacker.x, attacker.y);

  if (defender.side === 'shadow' && defInLight) {
    damage += 2;
    notes.push('Lantern light: shadow DEF -2');
  }
  if (defender.side === 'shadow' && !defInLight && opts.skill !== 'nova') {
    damage -= 1;
    notes.push('Darkness: shadow DEF +1');
  }
  if (attacker.side === 'guard' && attInLight) {
    hit += 10;
    notes.push('Attacker in light: HIT +10');
  }
  if (attacker.side === 'shadow' && !attInLight) {
    hit += 5;
    notes.push('Shadow strikes from dark: HIT +5');
  }
  if (ranged && opts.skill !== 'pierce' && hasCover(state.map, defender)) {
    hit -= 15;
    notes.push('Wall cover: HIT -15');
  }
  if (dreadAura(state, attacker)) {
    hit -= 10;
    notes.push('Nightmare dread: HIT -10');
  }

  damage = Math.max(1, damage);
  hit = Math.max(30, Math.min(100, hit));
  const crit = opts.skill === 'nova' ? 0 : 10;

  let counter = null;
  const noCounter = opts.skill === 'pierce' || opts.skill === 'nova' || opts.skill === 'sweep';
  if (!noCounter && defender.alive && damage < defender.hp) {
    const d = manhattan(attacker, defender);
    if (d >= defender.rangeMin && d <= defender.rangeMax) {
      const back = Math.max(1, Math.ceil((defender.atk - attacker.def) * 0.6));
      counter = { damage: back, hit: 70 };
    }
  }

  return {
    damage,
    hit,
    crit,
    counter,
    notes,
    lethal: damage >= defender.hp,
    ranged,
  };
}

// Apply damage and report what happened for floaters, log and sound.
export function applyDamage(state, target, amount, source) {
  target.hp -= amount;
  target.flash = 1;
  const died = target.hp <= 0;
  if (died) {
    target.hp = 0;
    target.alive = false;
    if (target.side === 'shadow') state.stats.kills += 1;
    if (target.side === 'guard') state.stats.deaths += 1;
  }
  if (source && source.side === 'guard') state.stats.damageDealt += amount;
  return { died, amount };
}

// Resolve an attack with the state's rng (or a supplied roll for scripted
// screenshot moments, which still runs the same forecast math).
export function resolveAttack(state, attacker, defender, opts = {}) {
  const fc = forecastAttack(state, attacker, defender, opts);
  const roll = opts.roll !== undefined ? opts.roll : state.rng();
  const events = [];
  if (roll * 100 >= fc.hit) {
    events.push({ type: 'miss', attacker, defender, forecast: fc });
    return { forecast: fc, events, hit: false };
  }
  const critRoll = opts.critRoll !== undefined ? opts.critRoll : state.rng();
  const crit = critRoll * 100 < fc.crit;
  const dmg = crit ? Math.ceil(fc.damage * 1.5) : fc.damage;
  const res = applyDamage(state, defender, dmg, attacker);
  events.push({
    type: crit ? 'crit' : 'hit',
    attacker,
    defender,
    amount: dmg,
    died: res.died,
    forecast: fc,
  });
  if (opts.skill === 'nova' && defender.alive) {
    defender.burnTurns = Math.max(defender.burnTurns, 2);
  }
  if (!res.died && fc.counter) {
    const cRoll = opts.counterRoll !== undefined ? opts.counterRoll : state.rng();
    if (cRoll * 100 < fc.counter.hit) {
      const cres = applyDamage(state, attacker, fc.counter.damage, defender);
      events.push({
        type: 'counter',
        attacker: defender,
        defender: attacker,
        amount: fc.counter.damage,
        died: cres.died,
        forecast: fc,
      });
    } else {
      events.push({ type: 'counter-miss', attacker: defender, defender: attacker, forecast: fc });
    }
  }
  return { forecast: fc, events, hit: true };
}

// Lantern Sweep: flat 3 to every adjacent shadow, no counterattack.
export function resolveSweep(state, attacker) {
  const events = [];
  for (const u of state.units) {
    if (!u.alive || u.side !== 'shadow') continue;
    if (manhattan(u, attacker) !== 1) continue;
    const res = applyDamage(state, u, 3, attacker);
    events.push({ type: 'hit', attacker, defender: u, amount: 3, died: res.died, skill: 'sweep' });
  }
  return events;
}

// Ember Nova splash: the target tile's shadow plus adjacent shadows.
export function novaTargets(state, tile) {
  return state.units.filter(
    (u) => u.alive && u.side === 'shadow' && manhattan(u, tile) <= 1,
  );
}

export function tickBurn(state, unit) {
  if (!unit.alive || unit.burnTurns <= 0) return null;
  unit.burnTurns -= 1;
  const res = applyDamage(state, unit, 2, null);
  return { type: 'burn', defender: unit, amount: 2, died: res.died };
}

export function healUnit(state, target, amount) {
  const before = target.hp;
  target.hp = Math.min(target.maxHp, target.hp + amount);
  return target.hp - before;
}
