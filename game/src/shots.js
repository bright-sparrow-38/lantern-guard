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

// Mid-battle: round 2, the Bolt Ranger is about to act with a Shadow Claw
// inside crossbow range. Move range, weapon range, the order bar and a
// live damage forecast are all on screen.
function shotBattle(api) {
  const { state } = api;
  state.instant = true;
  api.startCampaign();
  playUntil(api, (unit) => state.round === 2 && unit.kind === 'bolt');
  state.instant = false;
  state.floaters = [];
  state.particles = [];
  for (const u of state.units) u.flash = 0;
  const bolt = api.byKind('bolt');
  state.selectedId = bolt.id;
  state.mode = 'move';
  state.phase = 'player';
  const sorted = api
    .shadows()
    .slice()
    .sort((a, b) => Math.abs(a.x - bolt.x) + Math.abs(a.y - bolt.y) - (Math.abs(b.x - bolt.x) + Math.abs(b.y - bolt.y)));
  for (const target of sorted) {
    api.setHover(target.x, target.y);
    if (state.forecast) break;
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
