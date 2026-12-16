/**
 * Campaign levels for Arcade mode. Pure data + geometry helpers, no DOM.
 *
 * Each level describes its own arena:
 * - `shape` / `shapeParams` build the playable floor (src/campaign/shapes.js);
 *   every grid cell outside the floor is void and blocks the snake.
 * - `obstacles` are typed rectangles [x, y, w, h, type] on floor cells.
 *   Types: wall, crystal, energy, column, island.
 * - `start` is the head cell; the tail extends to the left (direction right).
 * - `exit` is the tunnel cell; it opens after `fruits` fruit are eaten.
 * - `theme` picks the visual palette from THEMES in gameConfig.js.
 */
import { GRID, OBSTACLE_TYPES } from '../config/gameConfig.js';
import { arenaCells, arenaBounds, cellKey } from './shapes.js';

const VALID_TYPES = new Set(OBSTACLE_TYPES);

function normalizeObstacle(r) {
  const [x, y, w, h, type = 'wall'] = r;
  return Object.freeze([x, y, w, h, VALID_TYPES.has(type) ? type : 'wall']);
}

function level(o) {
  return Object.freeze({
    ...o,
    shapeParams: Object.freeze({ ...(o.shapeParams || {}) }),
    obstacles: Object.freeze((o.obstacles || []).map(normalizeObstacle)),
    specials: Object.freeze([...(o.specials || [])]),
    fruitKinds: Object.freeze([...o.fruitKinds]),
  });
}

export const LEVELS = Object.freeze([
  level({
    id: 1, nameKey: 'levels.l1.name', descKey: 'levels.l1.desc', shape: 'rounded',
    shapeParams: { x0: 4, x1: 27, y0: 2, y1: 18, cut: 2 }, theme: 'nebula',
    fruits: 5, fruitKinds: ['apple'], startLength: 5, startSpeed: 5.0, maxSpeed: 8.0, speedPerFruit: 0.25,
    start: { x: 8, y: 10, dir: 'right' }, exit: [24, 10], obstacles: [], specials: [], reward: 150,
  }),
  level({
    id: 2, nameKey: 'levels.l2.name', descKey: 'levels.l2.desc', shape: 'cross', theme: 'ice',
    fruits: 6, fruitKinds: ['apple', 'strawberry'], startLength: 6, startSpeed: 5.2, maxSpeed: 8.2, speedPerFruit: 0.25,
    start: { x: 5, y: 10, dir: 'right' }, exit: [27, 10],
    obstacles: [[12, 12, 1, 1, 'column'], [19, 8, 1, 1, 'column']], specials: [], reward: 180,
  }),
  level({
    id: 3, nameKey: 'levels.l3.name', descKey: 'levels.l3.desc', shape: 'ring', theme: 'jungle',
    fruits: 7, fruitKinds: ['strawberry', 'orange'], startLength: 7, startSpeed: 5.5, maxSpeed: 8.5, speedPerFruit: 0.25,
    start: { x: 8, y: 2, dir: 'right' }, exit: [25, 18],
    obstacles: [[12, 1, 3, 1, 'crystal'], [26, 8, 4, 4, 'island']], specials: [], reward: 210,
  }),
  level({
    id: 4, nameKey: 'levels.l4.name', descKey: 'levels.l4.desc', shape: 'hourglass', theme: 'ember',
    fruits: 8, fruitKinds: ['apple', 'carrot'], startLength: 8, startSpeed: 5.8, maxSpeed: 9.0, speedPerFruit: 0.25,
    start: { x: 8, y: 2, dir: 'right' }, exit: [26, 18],
    obstacles: [[12, 1, 4, 1, 'energy'], [14, 17, 4, 1, 'energy'], [12, 10, 1, 1, 'column'], [19, 10, 1, 1, 'column']],
    specials: [], reward: 240,
  }),
  level({
    id: 5, nameKey: 'levels.l5.name', descKey: 'levels.l5.desc', shape: 'hshape', theme: 'royal',
    fruits: 9, fruitKinds: ['apple', 'strawberry', 'cherry'], startLength: 9, startSpeed: 6.2, maxSpeed: 9.4, speedPerFruit: 0.25,
    start: { x: 8, y: 10, dir: 'right' }, exit: [24, 10],
    obstacles: [[3, 4, 1, 3, 'crystal'], [4, 16, 2, 1, 'wall'], [25, 4, 1, 3, 'crystal'], [27, 16, 1, 2, 'energy'], [15, 8, 2, 1, 'energy']],
    specials: ['gold'], reward: 300,
  }),
  level({
    id: 6, nameKey: 'levels.l6.name', descKey: 'levels.l6.desc', shape: 'diamond', theme: 'nebula',
    fruits: 10, fruitKinds: ['orange', 'banana'], startLength: 10, startSpeed: 6.6, maxSpeed: 9.8, speedPerFruit: 0.25,
    start: { x: 11, y: 10, dir: 'right' }, exit: [15, 2],
    obstacles: [[12, 5, 3, 2, 'crystal'], [18, 13, 3, 2, 'crystal'], [13, 9, 1, 1, 'column'], [20, 11, 1, 1, 'column']],
    specials: ['gold'], reward: 340,
  }),
  level({
    id: 7, nameKey: 'levels.l7.name', descKey: 'levels.l7.desc', shape: 'arrow', theme: 'ember',
    fruits: 10, fruitKinds: ['apple', 'banana', 'carrot'], startLength: 11, startSpeed: 7.0, maxSpeed: 10.2, speedPerFruit: 0.25,
    start: { x: 10, y: 5, dir: 'right' }, exit: [29, 10],
    obstacles: [[3, 8, 2, 1, 'wall'], [4, 13, 2, 1, 'column'], [16, 6, 1, 4, 'energy'], [22, 12, 1, 3, 'crystal']],
    specials: [], reward: 370,
  }),
  level({
    id: 8, nameKey: 'levels.l8.name', descKey: 'levels.l8.desc', shape: 'tshape', theme: 'ice',
    fruits: 11, fruitKinds: ['strawberry', 'cherry', 'orange'], startLength: 12, startSpeed: 7.4, maxSpeed: 10.6, speedPerFruit: 0.25,
    start: { x: 12, y: 3, dir: 'right' }, exit: [16, 18],
    obstacles: [[5, 1, 3, 1, 'crystal'], [23, 1, 3, 1, 'crystal'], [10, 10, 1, 2, 'wall'], [21, 14, 1, 3, 'energy']],
    specials: [], reward: 400,
  }),
  level({
    id: 9, nameKey: 'levels.l9.name', descKey: 'levels.l9.desc', shape: 'bowtie', theme: 'royal',
    fruits: 12, fruitKinds: ['apple', 'orange', 'banana', 'carrot'], startLength: 13, startSpeed: 7.8, maxSpeed: 11.0, speedPerFruit: 0.2,
    start: { x: 12, y: 10, dir: 'right' }, exit: [27, 10],
    obstacles: [[15, 9, 1, 1, 'column'], [16, 11, 1, 1, 'column'], [3, 6, 3, 1, 'wall'], [4, 14, 3, 1, 'crystal'], [24, 6, 3, 1, 'wall'], [25, 14, 3, 1, 'energy']],
    specials: ['crystal'], reward: 450,
  }),
  level({
    id: 10, nameKey: 'levels.l10.name', descKey: 'levels.l10.desc', shape: 'stair', theme: 'solar',
    fruits: 12, fruitKinds: ['strawberry', 'cherry', 'banana'], startLength: 14, startSpeed: 8.2, maxSpeed: 11.4, speedPerFruit: 0.2,
    start: { x: 13, y: 15, dir: 'right' }, exit: [29, 3],
    obstacles: [[3, 13, 4, 1, 'wall'], [10, 11, 4, 1, 'crystal'], [17, 8, 4, 1, 'energy'], [23, 5, 4, 1, 'wall']],
    specials: ['gold', 'shield'], reward: 500,
  }),
  level({
    id: 11, nameKey: 'levels.l11.name', descKey: 'levels.l11.desc', shape: 'keyhole', theme: 'void',
    fruits: 13, fruitKinds: ['apple', 'strawberry', 'orange', 'carrot'], startLength: 15, startSpeed: 8.5, maxSpeed: 11.8, speedPerFruit: 0.2,
    start: { x: 19, y: 5, dir: 'right' }, exit: [15, 19],
    obstacles: [[7, 3, 1, 2, 'crystal'], [21, 3, 1, 2, 'energy'], [13, 14, 1, 1, 'column'], [18, 16, 1, 1, 'column']],
    specials: [], reward: 550,
  }),
  level({
    id: 12, nameKey: 'levels.l12.name', descKey: 'levels.l12.desc', shape: 'figure8', theme: 'nebula',
    fruits: 13, fruitKinds: ['cherry', 'banana', 'orange'], startLength: 16, startSpeed: 8.8, maxSpeed: 12.2, speedPerFruit: 0.2,
    start: { x: 19, y: 1, dir: 'right' }, exit: [24, 19],
    obstacles: [[5, 4, 1, 3, 'energy'], [26, 5, 1, 3, 'crystal'], [5, 14, 1, 3, 'energy'], [26, 14, 1, 3, 'crystal']],
    specials: ['crystal'], reward: 600,
  }),
  level({
    id: 13, nameKey: 'levels.l13.name', descKey: 'levels.l13.desc', shape: 'cshape', theme: 'jungle',
    fruits: 14, fruitKinds: ['apple', 'strawberry', 'banana', 'carrot'], startLength: 17, startSpeed: 9.2, maxSpeed: 12.6, speedPerFruit: 0.2,
    start: { x: 17, y: 2, dir: 'right' }, exit: [27, 18],
    obstacles: [[10, 1, 4, 1, 'energy'], [20, 3, 4, 1, 'crystal'], [3, 8, 2, 4, 'island'], [10, 19, 4, 1, 'energy'], [22, 16, 3, 1, 'crystal']],
    specials: ['gold'], reward: 650,
  }),
  level({
    id: 14, nameKey: 'levels.l14.name', descKey: 'levels.l14.desc', shape: 'fourRooms', theme: 'royal',
    fruits: 14, fruitKinds: ['orange', 'cherry', 'strawberry'], startLength: 18, startSpeed: 9.5, maxSpeed: 13.0, speedPerFruit: 0.2,
    start: { x: 18, y: 10, dir: 'right' }, exit: [26, 16],
    obstacles: [[3, 4, 3, 1, 'crystal'], [25, 4, 3, 1, 'wall'], [3, 15, 3, 1, 'energy'], [25, 15, 2, 1, 'column'], [8, 9, 3, 1, 'energy'], [21, 11, 3, 1, 'crystal'], [15, 4, 1, 2, 'wall']],
    specials: ['shield'], reward: 700,
  }),
  level({
    id: 15, nameKey: 'levels.l15.name', descKey: 'levels.l15.desc', shape: 'spiral', theme: 'void',
    fruits: 15, fruitKinds: ['apple', 'orange', 'banana', 'strawberry', 'carrot'], startLength: 19, startSpeed: 9.6, maxSpeed: 13.2, speedPerFruit: 0.15,
    start: { x: 18, y: 1, dir: 'right' }, exit: [13, 11],
    obstacles: [[26, 1, 1, 1, 'column'], [1, 14, 1, 1, 'crystal'], [10, 7, 1, 1, 'energy'], [19, 12, 1, 1, 'crystal'], [12, 15, 1, 1, 'column']],
    specials: ['gold', 'crystal'], reward: 800,
  }),
  level({
    id: 16, nameKey: 'levels.l16.name', descKey: 'levels.l16.desc', shape: 'ziggurat', theme: 'solar',
    fruits: 15, fruitKinds: ['strawberry', 'cherry', 'banana', 'orange'], startLength: 20, startSpeed: 10.0, maxSpeed: 13.6, speedPerFruit: 0.15,
    start: { x: 19, y: 19, dir: 'right' }, exit: [15, 1],
    obstacles: [[9, 4, 4, 1, 'wall'], [18, 4, 4, 1, 'wall'], [8, 7, 4, 1, 'energy'], [20, 7, 4, 1, 'energy'], [6, 10, 4, 1, 'crystal'], [22, 10, 4, 1, 'crystal'], [3, 13, 5, 1, 'wall'], [24, 13, 5, 1, 'wall'], [1, 16, 7, 1, 'energy'], [24, 16, 7, 1, 'energy']],
    specials: [], reward: 850,
  }),
  level({
    id: 17, nameKey: 'levels.l17.name', descKey: 'levels.l17.desc', shape: 'asym', theme: 'ice',
    fruits: 16, fruitKinds: ['apple', 'banana', 'cherry', 'carrot'], startLength: 21, startSpeed: 10.2, maxSpeed: 14.0, speedPerFruit: 0.15,
    start: { x: 20, y: 10, dir: 'right' }, exit: [2, 15],
    obstacles: [[3, 5, 2, 3, 'wall'], [9, 13, 3, 1, 'crystal'], [24, 5, 3, 1, 'energy'], [27, 13, 2, 2, 'island'], [16, 9, 1, 1, 'column'], [17, 11, 1, 1, 'column']],
    specials: ['gold'], reward: 900,
  }),
  level({
    id: 18, nameKey: 'levels.l18.name', descKey: 'levels.l18.desc', shape: 'triple', theme: 'nebula',
    fruits: 16, fruitKinds: ['orange', 'strawberry', 'banana'], startLength: 22, startSpeed: 10.4, maxSpeed: 14.3, speedPerFruit: 0.15,
    start: { x: 21, y: 10, dir: 'right' }, exit: [4, 15],
    obstacles: [[26, 5, 3, 1, 'crystal'], [26, 14, 2, 2, 'island'], [14, 4, 2, 1, 'wall'], [16, 15, 2, 1, 'energy'], [3, 6, 2, 1, 'energy'], [4, 14, 2, 1, 'crystal'], [21, 11, 1, 1, 'column']],
    specials: ['crystal', 'shield'], reward: 1000,
  }),
  level({
    id: 19, nameKey: 'levels.l19.name', descKey: 'levels.l19.desc', shape: 'citadel', theme: 'royal',
    fruits: 17, fruitKinds: ['apple', 'cherry', 'orange', 'banana', 'carrot', 'strawberry'], startLength: 23, startSpeed: 10.8, maxSpeed: 14.8, speedPerFruit: 0.15,
    start: { x: 23, y: 6, dir: 'right' }, exit: [28, 10],
    obstacles: [[4, 2, 1, 3, 'crystal'], [27, 2, 1, 3, 'energy'], [4, 14, 1, 4, 'energy'], [27, 14, 1, 4, 'crystal'], [8, 17, 4, 1, 'wall'], [20, 2, 4, 1, 'wall']],
    specials: ['gold', 'shield'], reward: 1100,
  }),
  level({
    id: 20, nameKey: 'levels.l20.name', descKey: 'levels.l20.desc', shape: 'star', theme: 'solar',
    fruits: 18, fruitKinds: ['apple', 'strawberry', 'cherry', 'orange', 'banana', 'carrot'], startLength: 24, startSpeed: 11.0, maxSpeed: 15.2, speedPerFruit: 0.15,
    start: { x: 23, y: 10, dir: 'right' }, exit: [15, 2],
    obstacles: [[14, 8, 4, 1, 'crystal'], [10, 6, 3, 1, 'energy'], [19, 6, 3, 1, 'energy'], [8, 13, 4, 1, 'wall'], [20, 13, 4, 1, 'wall'], [15, 12, 2, 1, 'column']],
    specials: ['gold', 'crystal', 'shield'], reward: 1500,
  }),
]);

export function levelById(id) {
  return LEVELS.find((l) => l.id === id) ?? null;
}

export function levelArena(lv) {
  return arenaCells(lv);
}

export function levelBounds(lv) {
  return arenaBounds(arenaCells(lv));
}

/**
 * Blocked cell map: void cells have type 'void', typed obstacles keep their
 * type. Both block movement; the engine reports void as a wall hit.
 */
export function levelBlockTypes(lv) {
  const map = new Map();
  const floor = arenaCells(lv);
  for (let y = 0; y < GRID.rows; y += 1) {
    for (let x = 0; x < GRID.cols; x += 1) {
      const k = cellKey(x, y);
      if (!floor.has(k)) map.set(k, 'void');
    }
  }
  for (const [x, y, w, h, type] of lv.obstacles) {
    for (let yy = y; yy < y + h; yy += 1) {
      for (let xx = x; xx < x + w; xx += 1) {
        const k = cellKey(xx, yy);
        if (floor.has(k)) map.set(k, type);
      }
    }
  }
  return map;
}

/** All blocked cells for collision/spawning: void cells plus typed obstacles. */
export function levelObstacleCells(lv) {
  return new Set(levelBlockTypes(lv).keys());
}

/** Initial snake cells (head first) for a level start row. */
export function levelStartSnake(lv) {
  const { x, y } = lv.start;
  const cells = [];
  for (let i = 0; i < lv.startLength; i += 1) cells.push([x - i, y]);
  return cells;
}
