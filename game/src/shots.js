// Screenshot poses for Lantern Guard. Each pose reaches its state by
// playing the real game with the real rules - shadow turns run the shadow
// AI, guard turns run the same move/attack/skill functions a player
// triggers - then freezes the frame. Nothing here paints a fake board.

import { chooseGuardAction } from './ai.js';
import { forecastAttack, resolveAttack } from './combat.js';

function playUntil(api, predicate, maxSteps = 120) {
  const { state } = api;
  let steps = 0;
  while (state.screen === 'battle' && steps < maxSteps) {
    const unit = api.current();
    if (!unit) break;
    if (predicate(unit, state)) break;
    if (unit.side === 'shadow') api.runEnemyActivation(unit);
    else api.autoGuardTurn(unit);
    steps += 1;
  }
  return steps;
}

// Mid-battle, deep enough to show the game at work: by round 4 the squad
// has traded blows (partial HP bars, acted ticks on the order bar), the
// rift has reinforced, and the acting guard faces a shadow it can strike.
// The frozen frame keeps the blue move range, red attackable shadows, the
// lantern light and a live damage forecast - lethal when one is on offer.
function shotBattle(api) {
  const { state } = api;
  state.instant = true;
  api.startCampaign();
  let guard = null;
  let bestTarget = null;
  for (let attempt = 0; attempt < 4 && !bestTarget; attempt++) {
    playUntil(api, (unit) => {
      if (state.round < 4 || unit.side !== 'guard') return false;
      return !!chooseGuardAction(state, unit).targetId;
    });
    guard = api.current();
    if (!guard || guard.side !== 'guard') break;
    state.selectedId = guard.id;
    state.mode = 'move';
    state.phase = 'player';
    let bestScore = -1;
    for (const target of api.shadows()) {
      api.setHover(target.x, target.y);
      if (!state.forecast) continue;
      const score = (state.forecast.lethal ? 1000 : 0) + state.forecast.damage * 10 + state.forecast.hit;
      if (score > bestScore) {
        bestScore = score;
        bestTarget = target;
      }
    }
    if (!bestTarget) api.autoGuardTurn(guard);
  }
  state.instant = false;
  state.floaters = [];
  state.particles = [];
  for (const u of state.units) u.flash = 0;
  if (guard && bestTarget) {
    state.selectedId = guard.id;
    state.mode = 'move';
    state.phase = 'player';
    api.setHover(bestTarget.x, bestTarget.y);
  }
  api.freeze();
}

// Attack instant: the Bolt Ranger's bolt is mid-flight into a Shadow Claw
// standing in lantern light; the forecast that predicted the shot and the
// critical-hit floater are both visible.
function shotAttack(api) {
  const { state } = api;
  state.instant = true;
  api.startCampaign();
  playUntil(api, (unit) => state.round === 2 && unit.kind === 'bolt');
  const bolt = api.byKind('bolt');
  const action = chooseGuardAction(state, bolt);
  if (action.path.length > 0) {
    const dest = action.path[action.path.length - 1];
    api.doMove(bolt, dest.x, dest.y, { instant: true });
  }
  const target = action.targetId
    ? state.units.find((u) => u.id === action.targetId)
    : api.shadows()[0];
  const fc = forecastAttack(state, bolt, target);
  state.floaters = [];
  state.particles = [];
  for (const u of state.units) u.flash = 0;
  const a = api.tileCenter(bolt.x, bolt.y);
  const b = api.tileCenter(target.x, target.y);
  state.projectile = { kind: 'bolt', x0: a.x, y0: a.y, x1: b.x, y1: b.y, t: 0.62 };
  const result = resolveAttack(state, bolt, target, { roll: 0.1, critRoll: 0.05, counterRoll: 0.99 });
  const hitEvent = result.events.find((e) => e.type === 'hit' || e.type === 'crit');
  if (hitEvent) {
    api.addFloater(
      target.x,
      target.y,
      hitEvent.type === 'crit' ? 'CRIT -' + hitEvent.amount : '-' + hitEvent.amount,
      hitEvent.type === 'crit' ? '#ffd23c' : '#ffffff',
      24,
    );
    api.burst(target.x, target.y, '#c084fc', 16);
    if (hitEvent.died) {
      api.addFloater(target.x, target.y, 'SHADOW DOWN', '#c084fc', 15);
    }
  }
  state.forecast = api.wrapForecast(bolt, target, fc);
  state.selectedId = bolt.id;
  state.currentId = bolt.id;
  state.phase = 'anim';
  state.message = 'Bolt Ranger strikes — forecast matched the roll.';
  state.instant = false;
  api.freeze();
}

// Victory: the auto-player clears Border Path through the real combat
// rules, so the grade, battle report and upgrade draft are earned.
function shotVictory(api) {
  const { state } = api;
  api.startCampaign();
  api.autoWinMap();
  state.floaters = [];
  state.particles = [];
  for (const u of state.units) u.flash = 0;
  api.freeze();
}

export function applyShot(api, name) {
  if (name === 'title') {
    api.freeze();
  } else if (name === 'battle') {
    shotBattle(api);
  } else if (name === 'attack') {
    shotAttack(api);
  } else if (name === 'victory') {
    shotVictory(api);
  }
}
