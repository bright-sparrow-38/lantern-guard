// Lantern Guard main module: game state, the initiative turn loop, player
// input (mouse and keyboard), animation sequencing, rift reinforcements,
// win/lose checks and the scripted hooks the screenshot poses and smoke
// tests drive. Combat math lives in combat.js, shadow decisions in ai.js,
// board queries in grid.js and all drawing in render.js.

import {
  canAttackFrom,
  key,
  lineOfSight,
  manhattan,
  moveTiles,
  pathTo,
  rangeBand,
  standable,
  unitAt,
} from './grid.js';
import {
  GUARD_DEFS,
  SHADOW_DEFS,
  guardsOf,
  initiativeOrder,
  makeUnit,
  resetUnitIds,
  shadowsOf,
} from './units.js';
import {
  applyDamage,
  forecastAttack,
  healUnit,
  makeRng,
  novaTargets,
  resolveAttack,
  resolveSweep,
  tickBurn,
} from './combat.js';
import { chooseGuardAction, chooseShadowAction } from './ai.js';
import {
  MAPS,
  applyUpgrade,
  campaignGrade,
  draftUpgrades,
  gradeFor,
  recoverSquad,
} from './campaign.js';
import { draw, pixelToTile, tileCenter } from './render.js';
import { isMuted, setMuted, sfx } from './audio.js';
import { loadBest, saveBest } from './storage.js';
import { applyShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 7);

const state = {
  screen: 'title',
  maps: MAPS,
  mapIndex: 0,
  map: null,
  units: [],
  squad: [],
  round: 1,
  queue: [],
  queueIdx: 0,
  currentId: null,
  selectedId: null,
  hover: null,
  mode: 'move',
  phase: 'player',
  movedThisTurn: false,
  undoPos: null,
  forecast: null,
  view: null,
  log: [],
  message: '',
  stats: { kills: 0, deaths: 0, damageDealt: 0 },
  campaignGrades: [],
  campaignRounds: 0,
  campaignGrade: null,
  lastGrade: null,
  upgradeDraft: [],
  upgradesTaken: [],
  floaters: [],
  particles: [],
  projectile: null,
  animQueue: [],
  afterAnim: null,
  instant: false,
  freeze: false,
  muted: false,
  best: loadBest(),
  rng: makeRng(seed),
  uiButtons: [],
  enemyTimer: 0,
};

function logLine(text) {
  state.log.push(text);
  if (state.log.length > 30) state.log.shift();
}

function currentUnit() {
  return state.units.find((u) => u.id === state.currentId) || null;
}

function cloneMap(index) {
  const src = MAPS[index];
  return {
    name: src.name,
    subtitle: src.subtitle,
    par: src.par,
    terrain: src.terrain.slice(),
    lamps: src.lamps.map((l) => ({ ...l })),
    rifts: src.rifts.map((r) => ({ ...r })),
  };
}

function startCampaign() {
  resetUnitIds();
  state.rng = makeRng(seed);
  state.squad = GUARD_DEFS.map((def) => makeUnit(def, 'guard', 0, 0));
  state.campaignGrades = [];
  state.campaignRounds = 0;
  state.upgradesTaken = [];
  state.screen = 'battle';
  startMap(0);
  logLine('The lantern road must hold. Defeat every shadow!');
}

function startMap(index) {
  state.mapIndex = index;
  state.map = cloneMap(index);
  const def = MAPS[index];
  state.units = [];
  state.squad.forEach((guard, i) => {
    const spawn = def.guardSpawns[i];
    guard.x = spawn.x;
    guard.y = spawn.y;
    guard.px = spawn.x;
    guard.py = spawn.y;
    guard.acted = false;
    guard.moved = false;
    state.units.push(guard);
  });
  for (const s of def.shadowSpawns) {
    const unit = makeUnit(SHADOW_DEFS[s.kind], 'shadow', s.x, s.y);
    if (s.kind === 'nightmare' && index === 0) {
      // The first Nightmare is a young one; later maps field the full brute.
      unit.maxHp -= 6;
      unit.hp -= 6;
      unit.atk -= 1;
    }
    if (s.kind === 'nightmare' && index === 1) {
      unit.maxHp -= 4;
      unit.hp -= 4;
      unit.atk -= 1;
    }
    if (s.kind === 'nightmare' && index === 2) {
      // The tower Nightmare fights at full strength; the map, not bigger
      // numbers, is what makes the finale hard.
    }
    state.units.push(unit);
  }
  state.round = 1;
  state.stats = { kills: 0, deaths: 0, damageDealt: 0 };
  state.floaters = [];
  state.particles = [];
  state.projectile = null;
  state.animQueue = [];
  state.afterAnim = null;
  state.forecast = null;
  state.mode = 'move';
  logLine('Map ' + (index + 1) + ': ' + def.name + ' — ' + def.subtitle + '.');
  buildQueue();
}

function buildQueue() {
  state.queue = initiativeOrder(state.units);
  state.queueIdx = 0;
  for (const u of state.units) {
    u.acted = false;
    u.moved = false;
  }
  beginActivation();
}

function spawnFromRifts(reason) {
  let spawned = 0;
  for (const rift of state.map.rifts) {
    if (rift.left <= 0) continue;
    const spots = [
      { x: rift.x - 1, y: rift.y },
      { x: rift.x, y: rift.y - 1 },
      { x: rift.x, y: rift.y + 1 },
      { x: rift.x - 1, y: rift.y - 1 },
      { x: rift.x - 1, y: rift.y + 1 },
    ];
    const spot = spots.find((s) => standable(state.map, s.x, s.y) && !unitAt(state.units, s.x, s.y));
    if (!spot) continue;
    const unit = makeUnit(SHADOW_DEFS[rift.spawnKind], 'shadow', spot.x, spot.y);
    state.units.push(unit);
    rift.left -= 1;
    spawned += 1;
    burst(spot.x, spot.y, '#c084fc', 14);
    logLine('A ' + unit.name + ' slips out of the rift!');
  }
  if (spawned > 0) sfx.riftSpawn();
  return spawned;
}

function beginActivation() {
  if (state.screen !== 'battle') return;
  while (state.queueIdx < state.queue.length) {
    const id = state.queue[state.queueIdx];
    const unit = state.units.find((u) => u.id === id);
    if (unit && unit.alive && !unit.acted) break;
    state.queueIdx += 1;
  }
  if (state.queueIdx >= state.queue.length) {
    endRound();
    return;
  }
  const unit = currentUnitFromQueue();
  state.currentId = unit.id;
  state.selectedId = unit.id;
  state.movedThisTurn = false;
  state.undoPos = null;
  state.mode = 'move';
  state.forecast = null;
  state.hover = { x: unit.x, y: unit.y };

  const burn = tickBurn(state, unit);
  if (burn) {
    addFloater(unit.x, unit.y, 'Burn -2', '#ff9a5c', 17);
    logLine(unit.name + ' burns for 2.');
    if (burn.died) {
      onUnitDeath(unit);
      if (checkEnd()) return;
      unit.acted = true;
      state.queueIdx += 1;
      beginActivation();
      return;
    }
  }
  if (unit.cooldownLeft > 0) unit.cooldownLeft -= 1;

  if (unit.side === 'shadow') {
    state.phase = 'enemy';
    state.view = null;
    state.enemyTimer = state.instant ? 0 : 0.45;
    if (state.instant) runEnemyActivation(unit);
  } else {
    state.phase = 'player';
    computeView();
    state.message = unit.name + ' to act — blue: move, red: attack.';
  }
}

function currentUnitFromQueue() {
  return state.units.find((u) => u.id === state.queue[state.queueIdx]);
}

function endRound() {
  state.round += 1;
  const shadowsAlive = shadowsOf(state.units).length;
  if (state.round % 3 === 1 || shadowsAlive === 0) spawnFromRifts();
  logLine('Round ' + state.round + ' begins.');
  buildQueue();
}

function endActivation() {
  const unit = currentUnit();
  if (unit) unit.acted = true;
  state.queueIdx += 1;
  state.forecast = null;
  if (checkEnd()) return;
  beginActivation();
}

function checkEnd() {
  if (state.screen !== 'battle') return true;
  const guards = guardsOf(state.units);
  const shadows = shadowsOf(state.units);
  const riftLeft = state.map.rifts.reduce((s, r) => s + r.left, 0);
  if (guards.length === 0) {
    state.screen = 'defeat';
    state.phase = 'over';
    sfx.defeat();
    logLine('All guards have fallen.');
    return true;
  }
  if (shadows.length === 0 && riftLeft === 0) {
    const grade = gradeFor(state.map, { ...state.stats, rounds: state.round });
    state.lastGrade = grade;
    state.campaignGrades[state.mapIndex] = grade;
    state.campaignRounds += state.round;
    sfx.victory();
    logLine(state.map.name + ' cleared in ' + state.round + ' rounds — grade ' + grade + '!');
    if (state.mapIndex >= MAPS.length - 1) {
      state.screen = 'campaignEnd';
      state.campaignGrade = campaignGrade(state.campaignGrades);
      state.best = saveBest({ grade: state.campaignGrade, rounds: state.campaignRounds });
    } else {
      state.screen = 'victory';
      state.upgradeDraft = draftUpgrades(state.rng);
    }
    state.phase = 'over';
    return true;
  }
  return false;
}

function onUnitDeath(unit) {
  burst(unit.x, unit.y, unit.side === 'shadow' ? '#c084fc' : '#ffd23c', 22);
  if (unit.side === 'shadow') sfx.shadowDie();
  else sfx.guardDown();
  logLine(unit.name + ' ' + (unit.side === 'shadow' ? 'dissolves into the dark.' : 'has fallen!'));
}

// --- view computation: ranges, targets, forecast -------------------------

function skillTilesFor(unit) {
  if (!unit.skill || unit.cooldownLeft > 0) return [];
  const tiles = [];
  if (unit.skill.id === 'sweep') {
    for (const u of shadowsOf(state.units)) {
      if (manhattan(u, unit) === 1) tiles.push({ x: u.x, y: u.y });
    }
  } else if (unit.skill.id === 'pierce') {
    for (const u of shadowsOf(state.units)) {
      const d = manhattan(u, unit);
      if (d >= 2 && d <= 4) tiles.push({ x: u.x, y: u.y });
    }
  } else if (unit.skill.id === 'nova') {
    for (const tile of rangeBand(unit, 1, 2)) {
      if (state.map.terrain[tile.y][tile.x] !== '#') tiles.push(tile);
    }
  } else if (unit.skill.id === 'mend') {
    for (const g of guardsOf(state.units)) {
      if (manhattan(g, unit) <= 2) tiles.push({ x: g.x, y: g.y });
    }
    for (const lamp of state.map.lamps) {
      if (!lamp.lit && manhattan(lamp, unit) <= 2) tiles.push({ x: lamp.x, y: lamp.y });
    }
  }
  return tiles;
}

function bestAttackTile(unit, target, moveData) {
  const candidates = [{ x: unit.x, y: unit.y, cost: 0 }, ...(moveData ? moveData.tiles : [])];
  let best = null;
  for (const tile of candidates) {
    const ok = canAttackFrom(state.map, unit, tile, target, unit.rangeMin, unit.rangeMax, false);
    if (!ok) continue;
    const ghost = { ...unit, x: tile.x, y: tile.y };
    const fc = forecastAttack(state, ghost, target);
    const score = fc.damage * (fc.hit / 100) - tile.cost * 0.3 - (fc.counter ? fc.counter.damage * 0.4 : 0);
    if (!best || score > best.score) best = { tile, score, forecast: fc };
  }
  return best;
}

function computeView() {
  const unit = currentUnit();
  if (!unit || unit.side !== 'guard' || state.phase !== 'player') {
    state.view = null;
    return;
  }
  const selected = state.units.find((u) => u.id === state.selectedId) || unit;
  const moveData = !state.movedThisTurn ? moveTiles(state.map, state.units, unit) : null;
  const attackable = new Set();
  for (const shadow of shadowsOf(state.units)) {
    if (bestAttackTile(unit, shadow, moveData)) attackable.add(shadow.id);
  }
  let path = null;
  if (state.hover && moveData && state.selectedId === unit.id) {
    const hit = moveData.tiles.find((t) => t.x === state.hover.x && t.y === state.hover.y);
    if (hit) path = pathTo(moveData.parent, unit, hit.x, hit.y);
  }
  state.view = {
    moveTiles: state.selectedId === unit.id && moveData ? moveData.tiles : moveTiles(state.map, state.units, selected).tiles,
    rangeBand: rangeBand(selected, selected.rangeMin, selected.rangeMax),
    attackable,
    skillTiles: state.mode === 'skill' ? skillTilesFor(unit) : null,
    path,
    moveData,
  };
  updateForecast();
}

function updateForecast() {
  state.forecast = null;
  const unit = currentUnit();
  if (!unit || unit.side !== 'guard' || state.phase !== 'player' || !state.hover) return;
  const target = unitAt(state.units, state.hover.x, state.hover.y);
  if (!target || target.side !== 'shadow') return;
  if (state.mode === 'skill' && unit.skill) {
    if (unit.skill.id === 'pierce') {
      const d = manhattan(unit, target);
      if (d >= 2 && d <= 4) {
        state.forecast = wrapForecast(unit, target, forecastAttack(state, unit, target, { skill: 'pierce' }));
      }
      return;
    }
    if (unit.skill.id === 'nova') {
      const d = manhattan(unit, target);
      if (d >= 1 && d <= 2) {
        state.forecast = wrapForecast(unit, target, forecastAttack(state, unit, target, { skill: 'nova' }));
      }
      return;
    }
    if (unit.skill.id === 'sweep' && manhattan(unit, target) === 1) {
      state.forecast = {
        attackerName: unit.name,
        defenderName: target.name,
        damage: 3,
        hit: 100,
        crit: 0,
        counter: null,
        notes: ['Lantern Sweep hits every adjacent shadow'],
        lethal: target.hp <= 3,
      };
      return;
    }
    return;
  }
  const moveData = !state.movedThisTurn ? moveTiles(state.map, state.units, unit) : null;
  const best = bestAttackTile(unit, target, moveData);
  if (!best) return;
  const fc = { ...best.forecast };
  if (best.tile.x !== unit.x || best.tile.y !== unit.y) {
    fc.notes = ['After moving into range', ...fc.notes];
  }
  state.forecast = wrapForecast(unit, target, fc);
}

function wrapForecast(attacker, defender, fc) {
  return {
    attackerName: attacker.name,
    defenderName: defender.name,
    damage: fc.damage,
    hit: fc.hit,
    crit: fc.crit,
    counter: fc.counter,
    notes: fc.notes,
    lethal: fc.lethal,
  };
}

// --- effects --------------------------------------------------------------

function addFloater(tx, ty, textValue, color, size = 19) {
  const c = tileCenter(tx, ty);
  state.floaters.push({ x: c.x, y: c.y - 30, text: textValue, color, size, life: 1 });
}

function burst(tx, ty, color, count) {
  const c = tileCenter(tx, ty);
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 30 + Math.random() * 90;
    state.particles.push({
      x: c.x,
      y: c.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 30,
      life: 0.5 + Math.random() * 0.5,
      color,
      size: 3 + Math.random() * 4,
    });
  }
}

// --- animation sequencing -------------------------------------------------

function enqueue(step) {
  state.animQueue.push(step);
}

function moveStep(unit, path) {
  let index = 0;
  let t = 0;
  const from = { x: unit.px, y: unit.py };
  return {
    update(dt) {
      if (path.length === 0) return true;
      t += dt / 0.11;
      const target = path[index];
      const start = index === 0 ? from : path[index - 1];
      unit.px = start.x + (target.x - start.x) * Math.min(1, t);
      unit.py = start.y + (target.y - start.y) * Math.min(1, t);
      if (t >= 1) {
        t = 0;
        index += 1;
        sfx.step();
        if (index >= path.length) {
          unit.px = unit.x;
          unit.py = unit.y;
          return true;
        }
      }
      return false;
    },
  };
}

function projectileStep(attacker, defender, kind) {
  const a = tileCenter(attacker.x, attacker.y);
  const b = tileCenter(defender.x, defender.y);
  state.projectile = { kind, x0: a.x, y0: a.y, x1: b.x, y1: b.y, t: 0 };
  let t = 0;
  return {
    update(dt) {
      t += dt / 0.28;
      state.projectile.t = Math.min(1, t);
      if (t >= 1) {
        state.projectile = null;
        return true;
      }
      return false;
    },
  };
}

function waitStep(dur) {
  let t = 0;
  return {
    update(dt) {
      t += dt;
      return t >= dur;
    },
  };
}

function runAnims(dt) {
  if (state.animQueue.length === 0) return;
  state.phase = 'anim';
  const step = state.animQueue[0];
  if (step.update(dt)) {
    state.animQueue.shift();
    if (state.animQueue.length === 0 && state.afterAnim) {
      const fn = state.afterAnim;
      state.afterAnim = null;
      fn();
    }
  }
}

// --- actions --------------------------------------------------------------

function doMove(unit, tx, ty, opts = {}) {
  const moveData = moveTiles(state.map, state.units, unit);
  const tile = moveData.tiles.find((t) => t.x === tx && t.y === ty);
  if (!tile && !(tx === unit.x && ty === unit.y)) return false;
  const path = pathTo(moveData.parent, unit, tx, ty);
  state.undoPos = { x: unit.x, y: unit.y };
  unit.x = tx;
  unit.y = ty;
  unit.moved = true;
  if (unit.id === state.currentId) state.movedThisTurn = true;
  if (state.instant || opts.instant) {
    unit.px = tx;
    unit.py = ty;
    return true;
  }
  enqueue(moveStep(unit, path));
  return true;
}

function presentEvents(events) {
  for (const ev of events) {
    if (ev.type === 'miss') {
      addFloater(ev.defender.x, ev.defender.y, 'MISS', '#dbe4ff', 17);
      sfx.miss();
      logLine(ev.attacker.name + ' misses ' + ev.defender.name + ' (needed ' + ev.forecast.hit + '%).');
    } else if (ev.type === 'counter-miss') {
      addFloater(ev.defender.x, ev.defender.y, 'Counter missed', '#dbe4ff', 14);
    } else if (ev.type === 'burn') {
      addFloater(ev.defender.x, ev.defender.y, 'Burn -2', '#ff9a5c', 16);
    } else {
      const label = ev.type === 'crit' ? 'CRIT -' + ev.amount : '-' + ev.amount;
      addFloater(ev.defender.x, ev.defender.y, label, ev.type === 'crit' ? '#ffd23c' : '#ffffff', ev.type === 'crit' ? 23 : 20);
      burst(ev.defender.x, ev.defender.y, ev.defender.side === 'shadow' ? '#c084fc' : '#ff8fa0', 10);
      if (ev.type === 'crit') sfx.crit();
      else sfx.hit();
      logLine(
        ev.attacker.name + (ev.type === 'counter' ? ' counters ' : ' hits ') + ev.defender.name +
          ' for ' + ev.amount + (ev.type === 'crit' ? ' (crit!)' : '') + '.',
      );
      if (ev.died) onUnitDeath(ev.defender);
    }
  }
}

function doAttack(attacker, defender, opts = {}) {
  const ranged = attacker.rangeMax > 1 || opts.skill === 'pierce';
  const finish = () => {
    const result = resolveAttack(state, attacker, defender, opts);
    presentEvents(result.events);
    if (!state.instant) enqueue(waitStep(0.3));
    state.afterAnim = () => {
      if (!checkEnd()) endActivation();
    };
    if (state.instant) {
      state.afterAnim = null;
      if (!checkEnd()) endActivation();
    }
  };
  if (state.instant) {
    finish();
    return;
  }
  if (ranged) {
    sfx.bolt();
    enqueue(projectileStep(attacker, defender, opts.skill === 'nova' ? 'flame' : 'bolt'));
  } else {
    enqueue(waitStep(0.12));
  }
  state.afterAnim = finish;
  state.phase = 'anim';
}

function doSkill(unit, tile) {
  if (!unit.skill || unit.cooldownLeft > 0) return false;
  const skill = unit.skill;
  const finishWith = (fn) => {
    if (state.instant) {
      fn();
      if (!checkEnd()) endActivation();
    } else {
      state.afterAnim = () => {
        fn();
        enqueue(waitStep(0.3));
        state.afterAnim = () => {
          if (!checkEnd()) endActivation();
        };
      };
      state.phase = 'anim';
    }
  };
  if (skill.id === 'sweep') {
    const targets = shadowsOf(state.units).filter((u) => manhattan(u, unit) === 1);
    if (targets.length === 0) return false;
    unit.cooldownLeft = skill.cooldown;
    sfx.flame();
    finishWith(() => presentEvents(resolveSweep(state, unit)));
    return true;
  }
  if (skill.id === 'pierce') {
    const target = unitAt(state.units, tile.x, tile.y);
    if (!target || target.side !== 'shadow') return false;
    const d = manhattan(unit, target);
    if (d < 2 || d > 4) return false;
    unit.cooldownLeft = skill.cooldown;
    if (state.instant) {
      presentEvents(resolveAttack(state, unit, target, { skill: 'pierce' }).events);
      if (!checkEnd()) endActivation();
    } else {
      sfx.bolt();
      enqueue(projectileStep(unit, target, 'bolt'));
      state.afterAnim = () => {
        presentEvents(resolveAttack(state, unit, target, { skill: 'pierce' }).events);
        enqueue(waitStep(0.3));
        state.afterAnim = () => {
          if (!checkEnd()) endActivation();
        };
      };
      state.phase = 'anim';
    }
    return true;
  }
  if (skill.id === 'nova') {
    if (manhattan(unit, tile) < 1 || manhattan(unit, tile) > 2) return false;
    const targets = novaTargets(state, tile);
    if (targets.length === 0) return false;
    unit.cooldownLeft = skill.cooldown;
    const cast = () => {
      sfx.flame();
      burst(tile.x, tile.y, '#ff9a3c', 26);
      const events = [];
      for (const target of targets) {
        const res = applyDamage(state, target, 4, unit);
        if (!res.died) target.burnTurns = Math.max(target.burnTurns, 2);
        events.push({ type: 'hit', attacker: unit, defender: target, amount: 4, died: res.died, skill: 'nova' });
      }
      presentEvents(events);
      logLine('Ember Nova scorches ' + targets.length + ' shadow(s) and sets them burning.');
    };
    if (state.instant) {
      cast();
      if (!checkEnd()) endActivation();
    } else {
      enqueue(projectileStep(unit, { x: tile.x, y: tile.y }, 'flame'));
      state.afterAnim = () => {
        cast();
        enqueue(waitStep(0.3));
        state.afterAnim = () => {
          if (!checkEnd()) endActivation();
        };
      };
      state.phase = 'anim';
    }
    return true;
  }
  if (skill.id === 'mend') {
    const target = unitAt(state.units, tile.x, tile.y);
    const lamp = state.map.lamps.find((l) => l.x === tile.x && l.y === tile.y && !l.lit);
    if (lamp && manhattan(unit, lamp) <= 2) {
      unit.cooldownLeft = skill.cooldown;
      finishWith(() => {
        lamp.lit = true;
        sfx.relight();
        burst(lamp.x, lamp.y, '#ffd23c', 18);
        addFloater(lamp.x, lamp.y, 'RELIT!', '#ffd23c', 18);
        logLine('Lamp Mender relights a lantern post. Shadows in its light take +2 damage.');
      });
      return true;
    }
    if (target && target.side === 'guard' && manhattan(unit, target) <= 2) {
      unit.cooldownLeft = skill.cooldown;
      finishWith(() => {
        const healed = healUnit(state, target, 7);
        sfx.heal();
        addFloater(target.x, target.y, '+' + healed, '#9fe8a8', 20);
        burst(target.x, target.y, '#9fe8a8', 12);
        logLine('Lamp Mender heals ' + target.name + ' for ' + healed + '.');
      });
      return true;
    }
    return false;
  }
  return false;
}

function runEnemyActivation(unit) {
  const action = chooseShadowAction(state, unit);
  const target = action.targetId ? state.units.find((u) => u.id === action.targetId) : null;
  const doStrike = () => {
    if (target && target.alive && unit.alive) {
      const ok = canAttackFrom(state.map, unit, unit, target, unit.rangeMin, unit.rangeMax, false);
      if (ok) {
        doAttack(unit, target);
        return;
      }
    }
    endActivation();
  };
  if (action.path.length > 0) {
    const dest = action.path[action.path.length - 1];
    if (state.instant) {
      doMove(unit, dest.x, dest.y, { instant: true });
      doStrike();
    } else {
      doMove(unit, dest.x, dest.y);
      state.afterAnim = doStrike;
      state.phase = 'anim';
    }
  } else {
    doStrike();
  }
}

// --- input ----------------------------------------------------------------

function canvasPoint(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * 1280,
    y: ((ev.clientY - rect.top) / rect.height) * 800,
  };
}

function buttonAt(p) {
  for (let i = state.uiButtons.length - 1; i >= 0; i--) {
    const b = state.uiButtons[i];
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b;
  }
  return null;
}

function handleButton(id) {
  if (id === 'mute') {
    state.muted = !state.muted;
    setMuted(state.muted);
    return;
  }
  if (id === 'start' || id === 'play-again') {
    startCampaign();
    sfx.select();
    return;
  }
  if (id === 'title') {
    setupTitle();
    return;
  }
  if (id === 'retry') {
    recoverSquad(state.squad);
    state.screen = 'battle';
    startMap(state.mapIndex);
    return;
  }
  if (id.startsWith('upgrade-')) {
    const up = state.upgradeDraft[Number(id.split('-')[1])];
    if (!up) return;
    applyUpgrade(state, up);
    logLine('Upgrade chosen: ' + up.name + '.');
    recoverSquad(state.squad);
    state.screen = 'battle';
    startMap(state.mapIndex + 1);
    return;
  }
  const unit = currentUnit();
  if (id === 'attack' && unit) {
    state.mode = 'attack';
    state.message = 'Click a red shadow to attack it.';
    computeView();
  }
  if (id === 'skill' && unit) {
    if (unit.skill && unit.cooldownLeft <= 0) {
      state.mode = 'skill';
      state.message = unit.skill.name + ': choose a gold target.';
    } else {
      state.message = 'Skill is still recharging.';
    }
    computeView();
  }
  if (id === 'wait' && state.phase === 'player') {
    logLine(unit.name + ' waits.');
    endActivation();
  }
  if (id === 'undo' && unit && state.movedThisTurn && state.undoPos) {
    unit.x = state.undoPos.x;
    unit.y = state.undoPos.y;
    unit.px = unit.x;
    unit.py = unit.y;
    unit.moved = false;
    state.movedThisTurn = false;
    state.undoPos = null;
    computeView();
  }
  if (id === 'inspect-next') cycleInspect();
}

function cycleInspect() {
  const guards = guardsOf(state.units);
  if (guards.length === 0) return;
  const idx = guards.findIndex((g) => g.id === state.selectedId);
  const next = guards[(idx + 1) % guards.length];
  state.selectedId = next.id;
  state.hover = { x: next.x, y: next.y };
  sfx.select();
  computeView();
}

function clickTile(tile) {
  if (state.screen !== 'battle' || state.phase !== 'player') return;
  const unit = currentUnit();
  if (!unit || unit.side !== 'guard') return;
  const occupant = unitAt(state.units, tile.x, tile.y);

  if (state.mode === 'skill') {
    if (doSkill(unit, tile)) return;
    state.message = 'That is not a valid skill target.';
    return;
  }
  if (occupant && occupant.side === 'shadow') {
    const moveData = !state.movedThisTurn ? moveTiles(state.map, state.units, unit) : null;
    const best = bestAttackTile(unit, occupant, moveData);
    if (best) {
      const strike = () => doAttack(unit, occupant);
      if (best.tile.x !== unit.x || best.tile.y !== unit.y) {
        doMove(unit, best.tile.x, best.tile.y);
        if (state.instant) strike();
        else {
          state.afterAnim = strike;
          state.phase = 'anim';
        }
      } else strike();
      return;
    }
    state.selectedId = occupant.id;
    state.message = occupant.name + ' is out of reach — move closer first.';
    computeView();
    return;
  }
  if (occupant && occupant.side === 'guard') {
    state.selectedId = occupant.id;
    sfx.select();
    computeView();
    return;
  }
  if (state.selectedId === unit.id && !state.movedThisTurn) {
    const moveData = moveTiles(state.map, state.units, unit);
    if (moveData.tiles.some((t) => t.x === tile.x && t.y === tile.y)) {
      doMove(unit, tile.x, tile.y);
      if (state.instant) computeView();
      else {
        state.afterAnim = () => {
          state.phase = 'player';
          computeView();
        };
        state.phase = 'anim';
      }
      state.message = unit.name + ' moved — now attack, use a skill, or wait.';
      return;
    }
  }
}

canvas.addEventListener('mousemove', (ev) => {
  const p = canvasPoint(ev);
  const tile = pixelToTile(p.x, p.y);
  if (tile) {
    state.hover = tile;
    if (state.phase === 'player') computeView();
  }
});

canvas.addEventListener('click', (ev) => {
  const p = canvasPoint(ev);
  const btn = buttonAt(p);
  if (btn && btn.enabled !== false) {
    handleButton(btn.id);
    return;
  }
  const tile = pixelToTile(p.x, p.y);
  if (tile) clickTile(tile);
});

window.addEventListener('keydown', (ev) => {
  if (state.screen === 'title' && (ev.key === 'Enter' || ev.key === ' ')) {
    startCampaign();
    return;
  }
  if (state.screen === 'victory' && ['1', '2', '3'].includes(ev.key)) {
    handleButton('upgrade-' + (Number(ev.key) - 1));
    return;
  }
  if (state.screen === 'campaignEnd' && ev.key === 'Enter') {
    startCampaign();
    return;
  }
  if (state.screen !== 'battle') return;
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] };
  if (arrows[ev.key]) {
    ev.preventDefault();
    const cur = state.hover || { x: 0, y: 0 };
    state.hover = {
      x: Math.max(0, Math.min(11, cur.x + arrows[ev.key][0])),
      y: Math.max(0, Math.min(8, cur.y + arrows[ev.key][1])),
    };
    if (state.phase === 'player') computeView();
  } else if (ev.key === 'Enter' && state.hover) {
    clickTile(state.hover);
  } else if (ev.key === 'Escape') {
    state.mode = 'move';
    state.selectedId = state.currentId;
    computeView();
  } else if (ev.key === 'Tab') {
    ev.preventDefault();
    cycleInspect();
  } else if (ev.key === ' ' && state.phase === 'player') {
    ev.preventDefault();
    handleButton('wait');
  } else if (ev.key === 'm' || ev.key === 'M') {
    handleButton('mute');
  }
});

// --- scripted play: screenshot poses, smoke tests, auto-player ------------

function setupTitle() {
  state.instant = true;
  startCampaign();
  state.instant = false;
  state.screen = 'title';
  // Let the two fast claws act so the backdrop shows a battle in progress
  // with the Bolt Ranger about to move.
  state.instant = true;
  let guard = 0;
  while (state.screen === 'battle' && guard < 6) {
    const unit = currentUnit();
    if (!unit || unit.kind === 'bolt') break;
    if (unit.side === 'shadow') runEnemyActivation(unit);
    else endActivation();
    guard += 1;
  }
  state.instant = false;
  state.screen = 'title';
  state.phase = 'player';
  const bolt = state.units.find((u) => u.kind === 'bolt');
  if (bolt) {
    state.currentId = bolt.id;
    state.selectedId = bolt.id;
    state.hover = { x: 5, y: 3 };
  }
  state.message = '';
  computeView();
}

function autoGuardTurn(unit) {
  // Skills first when they clearly pay off, moving into position first if
  // the payoff needs it - the same combos a player would look for.
  if (unit.skill && unit.cooldownLeft <= 0) {
    const moveData = moveTiles(state.map, state.units, unit);
    const spots = [{ x: unit.x, y: unit.y, cost: 0 }, ...moveData.tiles];
    const moveTo = (tile) => {
      if (tile.x !== unit.x || tile.y !== unit.y) doMove(unit, tile.x, tile.y, { instant: true });
    };
    if (unit.skill.id === 'sweep') {
      let bestSpot = null;
      let bestCount = 0;
      for (const spot of spots) {
        const count = shadowsOf(state.units).filter((u) => manhattan(u, spot) === 1).length;
        if (count > bestCount) {
          bestCount = count;
          bestSpot = spot;
        }
      }
      if (bestSpot && bestCount >= 2) {
        moveTo(bestSpot);
        doSkill(unit, { x: unit.x, y: unit.y });
        return;
      }
    }
    if (unit.skill.id === 'pierce') {
      let bestSpot = null;
      let bestTarget = null;
      for (const spot of spots) {
        for (const target of shadowsOf(state.units)) {
          const d = manhattan(spot, target);
          if (d >= 2 && d <= 4 && target.hp <= 7 - target.def) {
            if (!bestTarget || target.hp < bestTarget.hp) {
              bestTarget = target;
              bestSpot = spot;
            }
          }
        }
      }
      if (bestTarget) {
        moveTo(bestSpot);
        doSkill(unit, { x: bestTarget.x, y: bestTarget.y });
        return;
      }
    }
    if (unit.skill.id === 'nova') {
      let bestSpot = null;
      let bestTile = null;
      let bestCount = 0;
      for (const spot of spots) {
        for (const tile of rangeBand(spot, 1, 2)) {
          const targets = novaTargets(state, tile);
          const kills = targets.filter((u) => u.hp <= 4).length;
          const score = targets.length * 2 + kills * 3;
          if (score > bestCount) {
            bestCount = score;
            bestSpot = spot;
            bestTile = tile;
          }
        }
      }
      if (bestTile && bestCount >= 4) {
        moveTo(bestSpot);
        doSkill(unit, bestTile);
        return;
      }
    }
  }
  const action = chooseGuardAction(state, unit);
  if (action.path.length > 0) {
    const dest = action.path[action.path.length - 1];
    doMove(unit, dest.x, dest.y, { instant: true });
  }
  if (action.skill === 'mend') {
    const tile = action.lamp
      ? { x: action.lamp.x, y: action.lamp.y }
      : (() => {
          const t = state.units.find((u) => u.id === action.targetId);
          return t ? { x: t.x, y: t.y } : null;
        })();
    if (tile && doSkill(unit, tile)) return;
  }
  if (action.targetId) {
    const target = state.units.find((u) => u.id === action.targetId);
    if (target && target.alive) {
      doAttack(unit, target);
      return;
    }
  }
  endActivation();
}

function autoWinMap(maxSteps = 400) {
  state.instant = true;
  let steps = 0;
  while (state.screen === 'battle' && steps < maxSteps) {
    const unit = currentUnit();
    if (!unit) break;
    if (unit.side === 'guard') autoGuardTurn(unit);
    else runEnemyActivation(unit);
    steps += 1;
  }
  state.instant = false;
  return steps;
}

const api = {
  state,
  startCampaign,
  startMap,
  doMove,
  doAttack,
  doSkill,
  endActivation,
  runEnemyActivation,
  autoGuardTurn,
  autoWinMap,
  computeView,
  clickTile,
  handleButton,
  forecastAttack: (a, d, opts) => forecastAttack(state, a, d, opts),
  wrapForecast,
  tileCenter,
  burst,
  addFloater,
  byKind(kind) {
    return state.units.find((u) => u.kind === kind && u.alive) || null;
  },
  shadows() {
    return shadowsOf(state.units);
  },
  current() {
    return currentUnit();
  },
  setHover(x, y) {
    state.hover = { x, y };
    computeView();
  },
  freeze() {
    state.freeze = true;
  },
};
window.__lg = api;

function runSmoke() {
  const results = [];
  const check = (name, ok) => results.push((ok ? 'PASS ' : 'FAIL ') + name);
  state.instant = true;
  startCampaign();
  check('campaign starts with 8 units', state.units.length === 8);
  check('initiative queue covers all units', state.queue.length === 8);
  const watch = api.byKind('watch');
  const moves = moveTiles(state.map, state.units, watch);
  check('watchman has legal moves', moves.tiles.length > 0);
  const claw = api.byKind('claw');
  const fc = forecastAttack(state, { ...watch, x: claw.x - 1, y: claw.y }, claw);
  check('forecast damage at least 1', fc.damage >= 1 && fc.hit >= 30);
  const hpBefore = claw.hp;
  resolveAttack(state, watch, claw, { roll: 0.01, critRoll: 0.99, counterRoll: 0.99 });
  check('attack with a good roll deals damage', claw.hp < hpBefore);
  const shadowAction = chooseShadowAction(state, claw);
  check('shadow AI returns a plan', Array.isArray(shadowAction.path));
  check('line of sight helper answers', typeof lineOfSight(state.map, watch, claw) === 'boolean');
  // Drive the real click path: shadows act, then the first guard moves by
  // clicking a blue tile and waits by button.
  startCampaign();
  let guardSteps = 0;
  while (currentUnit() && currentUnit().side === 'shadow' && guardSteps < 10) {
    runEnemyActivation(currentUnit());
    guardSteps += 1;
  }
  const firstGuard = currentUnit();
  check('initiative reaches a guard turn', !!firstGuard && firstGuard.side === 'guard');
  const before = { x: firstGuard.x, y: firstGuard.y };
  const dest = moveTiles(state.map, state.units, firstGuard).tiles[0];
  clickTile({ x: dest.x, y: dest.y });
  check('clicking a blue tile moves the guard', firstGuard.x === dest.x && firstGuard.y === dest.y);
  handleButton('undo');
  check('undo returns the guard', firstGuard.x === before.x && firstGuard.y === before.y);
  handleButton('wait');
  check('wait ends the activation', firstGuard.acted === true);
  startCampaign();
  autoWinMap();
  check('auto-player clears map 1 to a victory screen', state.screen === 'victory');
  check('map 1 grade is S/A/B/C', ['S', 'A', 'B', 'C'].includes(state.lastGrade));
  results.push('INFO map1 grade=' + state.lastGrade + ' rounds=' + state.round + ' deaths=' + state.stats.deaths);
  handleButton('upgrade-0');
  check('upgrade draft advances to map 2', state.mapIndex === 1 && state.screen === 'battle');
  check('map 2 fields 6 shadows', shadowsOf(state.units).length === 6);
  for (const g of guardsOf(state.units)) applyDamage(state, g, 999, null);
  checkEnd();
  check('losing every guard ends in defeat', state.screen === 'defeat');
  startCampaign();
  autoWinMap();
  handleButton('upgrade-0');
  autoWinMap();
  check('auto-player clears map 2', state.screen === 'victory');
  results.push(
    'INFO map2 screen=' + state.screen + ' rounds=' + state.round + ' deaths=' + state.stats.deaths +
      ' guardsAlive=' + guardsOf(state.units).length + ' shadowsAlive=' + shadowsOf(state.units).length +
      ' grade=' + state.lastGrade,
  );
  handleButton('upgrade-0');
  autoWinMap();
  check('auto-player finishes the campaign', state.screen === 'campaignEnd');
  results.push(
    'INFO map3 screen=' + state.screen + ' rounds=' + state.round + ' deaths=' + state.stats.deaths +
      ' guardsAlive=' + guardsOf(state.units).length + ' shadowsAlive=' + shadowsOf(state.units).length,
  );
  results.push('INFO campaign grade=' + state.campaignGrade + ' rounds=' + state.campaignRounds);
  state.instant = false;
  const pre = document.createElement('pre');
  pre.id = 'smoke';
  pre.textContent = results.join('\n');
  document.body.appendChild(pre);
  console.log(results.join('\n'));
}

// --- boot and main loop -----------------------------------------------------

const shot = params.get('shot');
if (!shot || shot === 'title') setupTitle();
if (shot) {
  applyShot(api, shot);
  const pre = document.createElement('pre');
  pre.id = 'shotdebug';
  pre.textContent = JSON.stringify({
    screen: state.screen,
    round: state.round,
    current: currentUnit() ? currentUnit().kind : null,
    forecast: state.forecast,
    attackable: state.view && state.view.attackable ? [...state.view.attackable] : null,
    moveCount: state.view && state.view.moveTiles ? state.view.moveTiles.length : null,
    moveTiles: state.view && state.view.moveTiles ? state.view.moveTiles.map((t) => t.x + ',' + t.y) : null,
    hover: state.hover,
    phase: state.phase,
    movedThisTurn: state.movedThisTurn,
    units: state.units.map((u) => u.kind + '@' + u.x + ',' + u.y + ' hp' + u.hp + (u.alive ? '' : ' dead')),
  });
  document.body.appendChild(pre);
} else if (params.get('smoke')) {
  runSmoke();
  setupTitle();
}

let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  if (!state.freeze) {
    if (state.enemyTimer > 0 && state.phase === 'enemy') {
      state.enemyTimer -= dt;
      if (state.enemyTimer <= 0) {
        const unit = currentUnit();
        if (unit && unit.side === 'shadow') runEnemyActivation(unit);
      }
    }
    runAnims(dt);
    for (const p of state.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 140 * dt;
      p.life -= dt;
    }
    state.particles = state.particles.filter((p) => p.life > 0);
    for (const f of state.floaters) f.life -= dt * 0.8;
    state.floaters = state.floaters.filter((f) => f.life > 0);
    for (const u of state.units) if (u.flash > 0) u.flash = Math.max(0, u.flash - dt * 4);
  }
  draw(ctx, state, state.freeze ? 1.3 : now / 1000);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
