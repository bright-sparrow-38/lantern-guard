// Shadow AI for Lantern Guard. Each shadow scores every tile it can reach
// against every guard it could strike from there, then picks the best
// combination: expected damage, a large bonus for a kill, a preference for
// wounded guards, wall cover, and a penalty for ending its move inside
// lantern light. Archers add a bonus for striking from the far edge of
// their range. When nothing is in reach, the shadow advances on the
// nearest guard along the same flood the player sees.

import { canAttackFrom, hasCover, inLight, manhattan, moveTiles, pathTo } from './grid.js';
import { forecastAttack } from './combat.js';
import { guardsOf } from './units.js';

function scoreTile(state, unit, tile) {
  let score = 0;
  if (hasCover(state.map, { x: tile.x, y: tile.y })) score += 2;
  if (inLight(state.map, tile.x, tile.y)) score -= 4;
  const guards = guardsOf(state.units);
  let nearest = 99;
  for (const g of guards) nearest = Math.min(nearest, manhattan(tile, g));
  score -= nearest * 0.6;
  if (unit.kind === 'archer') {
    if (nearest === 3) score += 3;
    if (nearest === 1) score -= 4;
  }
  return score;
}

export function chooseShadowAction(state, unit) {
  const guards = guardsOf(state.units);
  if (guards.length === 0) return { path: [], targetId: null };
  const { tiles, parent } = moveTiles(state.map, state.units, unit);
  const candidates = [{ x: unit.x, y: unit.y, cost: 0 }, ...tiles];

  let best = null;
  for (const tile of candidates) {
    for (const guard of guards) {
      const ok = canAttackFrom(
        state.map,
        unit,
        tile,
        guard,
        unit.rangeMin,
        unit.rangeMax,
        false,
      );
      if (!ok) continue;
      const ghost = { ...unit, x: tile.x, y: tile.y };
      const fc = forecastAttack(state, ghost, guard);
      let score = fc.damage * (fc.hit / 100) * 4;
      if (fc.lethal) score += 30;
      score += (1 - guard.hp / guard.maxHp) * 3;
      score += scoreTile(state, unit, tile);
      score -= tile.cost * 0.2;
      if (!best || score > best.score) {
        best = { score, tile, targetId: guard.id };
      }
    }
  }

  if (best) {
    return {
      path: pathTo(parent, unit, best.tile.x, best.tile.y),
      targetId: best.targetId,
    };
  }

  // Nothing in reach: advance toward the nearest guard, favouring cover and
  // darkness on the way.
  let bestTile = { x: unit.x, y: unit.y };
  let bestScore = -Infinity;
  for (const tile of candidates) {
    let nearest = 99;
    for (const g of guards) nearest = Math.min(nearest, manhattan(tile, g));
    let score = -nearest * 3 + scoreTile(state, unit, tile) - tile.cost * 0.1;
    if (score > bestScore) {
      bestScore = score;
      bestTile = tile;
    }
  }
  return { path: pathTo(parent, unit, bestTile.x, bestTile.y), targetId: null };
}

// A simple helper the screenshot script uses to play the guards well:
// move into range of the weakest reachable shadow and strike it, heal with
// the mender when a guard is badly hurt, relight lanterns when safe.
export function chooseGuardAction(state, unit, helpers) {
  const shadows = state.units.filter((u) => u.alive && u.side === 'shadow');
  const { tiles, parent } = moveTiles(state.map, state.units, unit);
  const candidates = [{ x: unit.x, y: unit.y, cost: 0 }, ...tiles];

  if (unit.kind === 'mender' && unit.cooldownLeft <= 0) {
    const hurt = guardsOf(state.units)
      .filter((g) => g.hp <= g.maxHp - 4)
      .sort((a, b) => a.hp - b.hp)[0];
    if (hurt) {
      for (const tile of candidates) {
        if (manhattan(tile, hurt) <= 2) {
          return {
            path: pathTo(parent, unit, tile.x, tile.y),
            skill: 'mend',
            targetId: hurt.id,
          };
        }
      }
    }
    const darkLamp = state.map.lamps.find((l) => !l.lit);
    if (darkLamp) {
      for (const tile of candidates) {
        if (manhattan(tile, darkLamp) <= 2) {
          return {
            path: pathTo(parent, unit, tile.x, tile.y),
            skill: 'mend',
            lamp: darkLamp,
          };
        }
      }
    }
  }

  // Danger of ending a move on a tile: shadows that could reach and strike
  // it next round, weighted by their attack. The Nightmare counts double.
  const dangerAt = (tile) => {
    let danger = 0;
    for (const s of shadows) {
      if (manhattan(tile, s) <= s.move + s.rangeMax) {
        danger += s.atk * (s.kind === 'nightmare' ? 1.0 : 0.35);
      }
    }
    return danger;
  };

  let best = null;
  for (const tile of candidates) {
    for (const shadow of shadows) {
      const ok = canAttackFrom(
        state.map,
        unit,
        tile,
        shadow,
        unit.rangeMin,
        unit.rangeMax,
        false,
      );
      if (!ok) continue;
      const ghost = { ...unit, x: tile.x, y: tile.y };
      const fc = forecastAttack(state, ghost, shadow);
      let score = fc.damage * (fc.hit / 100) * 4 - tile.cost * 0.2;
      score += (shadow.maxHp - shadow.hp) * 0.9; // focus fire on the wounded
      if (fc.lethal) score += 30;
      if (fc.counter) score -= fc.counter.damage * 0.5;
      if (fc.counter && fc.counter.damage >= unit.hp && !fc.lethal) score -= 25;
      if (inLight(state.map, tile.x, tile.y)) score += 2;
      if (hasCover(state.map, { x: tile.x, y: tile.y })) score += 1.5;
      score -= dangerAt(tile) * (unit.hp <= 6 ? 1.3 : 0.45);
      if (unit.rangeMax > 1 && manhattan(tile, shadow) === 1) score -= 6;
      if (!best || score > best.score) best = { score, tile, targetId: shadow.id };
    }
  }
  if (best) {
    return { path: pathTo(parent, unit, best.tile.x, best.tile.y), targetId: best.targetId };
  }

  const mender = guardsOf(state.units).find((g) => g.kind === 'mender');
  let bestTile = { x: unit.x, y: unit.y };
  let bestScore = -Infinity;
  for (const tile of candidates) {
    let nearest = 99;
    for (const s of shadows) nearest = Math.min(nearest, manhattan(tile, s));
    let score = -nearest * 3 - tile.cost * 0.1 - dangerAt(tile) * 0.5;
    // Cohesion: stay near the squad so the mender can reach everyone.
    let nearestAlly = 99;
    for (const g of guardsOf(state.units)) {
      if (g.id !== unit.id) nearestAlly = Math.min(nearestAlly, manhattan(tile, g));
    }
    score -= nearestAlly * 0.7;
    if (unit.rangeMax > 1 && nearest <= 1) score -= 8;
    if (inLight(state.map, tile.x, tile.y)) score += 2;
    if (hasCover(state.map, { x: tile.x, y: tile.y })) score += 1.5;
    if (unit.rangeMax > 1 && nearest >= unit.rangeMin && nearest <= unit.rangeMax + 1) score += 2;
    if (unit.hp <= 6 && mender && unit.kind !== 'mender') {
      // Hurt guards fall back toward the mender and the light.
      score += nearest * 1.2 - manhattan(tile, mender) * 1.5;
    }
    if (score > bestScore) {
      bestScore = score;
      bestTile = tile;
    }
  }
  return { path: pathTo(parent, unit, bestTile.x, bestTile.y), targetId: null };
}
