// Grid math for Lantern Guard: terrain queries, breadth-first movement
// ranges, shortest paths, line of sight for ranged attacks, wall cover and
// the tiles lit by lantern posts. Pure functions over a map object so the
// AI, the player input and the renderer all read the board the same way.

export const COLS = 12;
export const ROWS = 9;

export function key(x, y) {
  return x + ',' + y;
}

export function inBounds(x, y) {
  return x >= 0 && y >= 0 && x < COLS && y < ROWS;
}

export function manhattan(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function terrainAt(map, x, y) {
  if (!inBounds(x, y)) return '#';
  return map.terrain[y][x];
}

export function isWall(map, x, y) {
  return terrainAt(map, x, y) === '#';
}

export function lampAt(map, x, y) {
  return map.lamps.find((l) => l.x === x && l.y === y) || null;
}

export function riftAt(map, x, y) {
  return map.rifts.find((r) => r.x === x && r.y === y) || null;
}

// A tile a unit may stand on: inside the board, not a wall, not a lantern
// post, not a rift mouth.
export function standable(map, x, y) {
  if (!inBounds(x, y)) return false;
  if (isWall(map, x, y)) return false;
  if (lampAt(map, x, y)) return false;
  if (riftAt(map, x, y)) return false;
  return true;
}

export function unitAt(units, x, y) {
  return units.find((u) => u.alive && u.x === x && u.y === y) || null;
}

const DIRS = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

// Breadth-first flood from a unit's tile. Other living units block passage
// for the opposing side and block stopping for everyone, which is what makes
// body-blocking a real tactic. Returns a Map of "x,y" -> step cost plus the
// parent map used to rebuild a path.
export function floodMoves(map, units, unit) {
  const cost = new Map();
  const parent = new Map();
  const start = key(unit.x, unit.y);
  cost.set(start, 0);
  const queue = [{ x: unit.x, y: unit.y }];
  while (queue.length > 0) {
    const cur = queue.shift();
    const curCost = cost.get(key(cur.x, cur.y));
    if (curCost >= unit.move) continue;
    for (const d of DIRS) {
      const nx = cur.x + d.x;
      const ny = cur.y + d.y;
      const nk = key(nx, ny);
      if (cost.has(nk)) continue;
      if (!standable(map, nx, ny)) continue;
      const blocker = unitAt(units, nx, ny);
      if (blocker && blocker.side !== unit.side) continue;
      cost.set(nk, curCost + 1);
      parent.set(nk, key(cur.x, cur.y));
      queue.push({ x: nx, y: ny });
    }
  }
  return { cost, parent };
}

// Tiles the unit may end its move on: flooded, unoccupied, and not its own
// starting tile.
export function moveTiles(map, units, unit) {
  const { cost, parent } = floodMoves(map, units, unit);
  const tiles = [];
  for (const [k, c] of cost) {
    if (c === 0) continue;
    const [x, y] = k.split(',').map(Number);
    if (unitAt(units, x, y)) continue;
    tiles.push({ x, y, cost: c });
  }
  return { tiles, cost, parent };
}

export function pathTo(parent, unit, tx, ty) {
  const path = [];
  let cur = key(tx, ty);
  const start = key(unit.x, unit.y);
  while (cur && cur !== start) {
    const [x, y] = cur.split(',').map(Number);
    path.unshift({ x, y });
    cur = parent.get(cur);
  }
  return path;
}

// Bresenham line between tile centres; walls strictly between the two tiles
// block the shot. Adjacent tiles always see each other.
export function lineOfSight(map, a, b) {
  let x0 = a.x;
  let y0 = a.y;
  const x1 = b.x;
  const y1 = b.y;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  while (true) {
    const isEnd = (x0 === a.x && y0 === a.y) || (x0 === x1 && y0 === y1);
    if (!isEnd && isWall(map, x0, y0)) return false;
    if (x0 === x1 && y0 === y1) return true;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
}

// Wall cover: a unit hugging any wall is harder to hit with ranged attacks.
export function hasCover(map, unit) {
  for (const d of DIRS) {
    if (isWall(map, unit.x + d.x, unit.y + d.y)) return true;
  }
  return false;
}

// Every tile within lantern light: Manhattan distance 2 of a lit post.
export function litTiles(map) {
  const lit = new Set();
  for (const lamp of map.lamps) {
    if (!lamp.lit) continue;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (Math.abs(x - lamp.x) + Math.abs(y - lamp.y) <= 2) lit.add(key(x, y));
      }
    }
  }
  return lit;
}

export function inLight(map, x, y) {
  return litTiles(map).has(key(x, y));
}

// Tiles inside a weapon's range band from a position, for range overlays.
export function rangeBand(from, rangeMin, rangeMax) {
  const tiles = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const d = Math.abs(x - from.x) + Math.abs(y - from.y);
      if (d >= rangeMin && d <= rangeMax) tiles.push({ x, y });
    }
  }
  return tiles;
}

export function canAttackFrom(map, attacker, from, target, rangeMin, rangeMax, ignoreWalls) {
  const d = manhattan(from, target);
  if (d < rangeMin || d > rangeMax) return false;
  if (rangeMax > 1 && !ignoreWalls && !lineOfSight(map, from, target)) return false;
  return true;
}
