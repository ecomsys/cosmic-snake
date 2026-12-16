import { describe, it, expect } from 'vitest';
import { LEVELS, levelArena, levelBounds, levelBlockTypes, levelObstacleCells, levelStartSnake } from '../../src/campaign/levels.js';
import { SHAPES, arenaBounds } from '../../src/campaign/shapes.js';
import { OBSTACLE_TYPES, GRID } from '../../src/config/gameConfig.js';
import en from '../../src/i18n/locales/en.json';
import ru from '../../src/i18n/locales/ru.json';

const key = (x, y) => `${x},${y}`;

describe('campaign arena geometry', () => {
  it('uses 20 distinct named shapes and 20 distinct floor layouts', () => {
    const shapeNames = LEVELS.map(l => l.shape);
    expect(new Set(shapeNames).size).toBe(20);
    for (const name of shapeNames) expect(SHAPES[name], `shape ${name}`).toBeTypeOf('function');
    const signatures = LEVELS.map(lv => [...levelArena(lv)].sort().join('|'));
    expect(new Set(signatures).size).toBe(20);
  });

  it('every arena is a shaped floor, not a full 32x21 rectangle', () => {
    const full = GRID.cols * GRID.rows;
    for (const lv of LEVELS) {
      const floor = levelArena(lv);
      expect(floor.size, `L${lv.id}`).toBeGreaterThan(250);
      expect(floor.size, `L${lv.id}`).toBeLessThan(full - 40);
      const b = arenaBounds(floor);
      expect(b.minX).toBeGreaterThanOrEqual(0); expect(b.maxX).toBeLessThan(GRID.cols);
      expect(b.minY).toBeGreaterThanOrEqual(0); expect(b.maxY).toBeLessThan(GRID.rows);
    }
  });

  it('non-rectangular silhouettes really carve out space', () => {
    const floor = (id) => levelArena(LEVELS.find(l => l.id === id));
    // Crossroads: middle band + central column, corners are void.
    expect(floor(2).has(key(0, 10))).toBe(true);
    expect(floor(2).has(key(16, 0))).toBe(true);
    expect(floor(2).has(key(0, 0))).toBe(false);
    // Ring: the centre is a void island.
    expect(floor(3).has(key(2, 10))).toBe(true);
    expect(floor(3).has(key(16, 10))).toBe(false);
    // Hourglass has a narrow waist.
    expect(floor(4).has(key(16, 10))).toBe(true);
    expect(floor(4).has(key(2, 10))).toBe(false);
    // H-shape has empty space above and below the bridge on both sides.
    expect(floor(5).has(key(16, 10))).toBe(true);
    expect(floor(5).has(key(16, 4))).toBe(false);
    // Diamond narrows at the top.
    expect(floor(6).has(key(15, 10))).toBe(true);
    expect(floor(6).has(key(2, 2))).toBe(false);
    // T-shape stem only.
    expect(floor(8).has(key(16, 18))).toBe(true);
    expect(floor(8).has(key(2, 10))).toBe(false);
    // Figure eight has two carved inner holes.
    expect(floor(12).has(key(16, 5))).toBe(false);
    expect(floor(12).has(key(16, 15))).toBe(false);
    expect(floor(12).has(key(6, 5))).toBe(true);
    // Four rooms: corridor slits between the rooms are void.
    expect(floor(14).has(key(11, 2))).toBe(false);
    expect(floor(14).has(key(16, 2))).toBe(true);
    // Citadel: cross-shaped inner sanctum is void.
    expect(floor(19).has(key(16, 10))).toBe(false);
    expect(floor(19).has(key(5, 10))).toBe(true);
    // Star: corners and the middle of the top edge are void; equator is full.
    expect(floor(20).has(key(0, 0))).toBe(false);
    expect(floor(20).has(key(16, 0))).toBe(false);
    expect(floor(20).has(key(0, 10))).toBe(true);
    expect(floor(20).has(key(31, 10))).toBe(true);
  });

  it('first level uses a smaller arena, the final level spans the full width', () => {
    expect(levelBounds(LEVELS[0])).toMatchObject({ minX: 4, maxX: 27, minY: 2, maxY: 18, cols: 24, rows: 17 });
    expect(levelBounds(LEVELS[19]).cols).toBe(32);
    expect(levelBounds(LEVELS[19]).rows).toBe(19);
  });
});

describe('typed obstacles', () => {
  it('uses all five obstacle types across the campaign', () => {
    const used = new Set();
    for (const lv of LEVELS) for (const rect of lv.obstacles) used.add(rect[4]);
    for (const type of OBSTACLE_TYPES) expect(used.has(type), `type ${type}`).toBe(true);
    expect(OBSTACLE_TYPES).toEqual(['wall', 'crystal', 'energy', 'column', 'island']);
  });

  it('block map distinguishes void, each obstacle type, and floor', () => {
    const byId = (id) => levelBlockTypes(LEVELS.find(l => l.id === id));
    const l2 = byId(2);
    expect(l2.get('12,12')).toBe('column');
    expect(l2.get('0,0')).toBe('void');
    const l3 = byId(3);
    expect(l3.get('26,8')).toBe('island');
    expect(l3.get('12,1')).toBe('crystal');
    expect(l3.get('16,10')).toBe('void');
    expect(l3.has('16,10')).toBe(true);
    expect(byId(4).get('12,1')).toBe('energy');
    expect(byId(10).get('3,13')).toBe('wall');
    expect(byId(10).get('10,11')).toBe('crystal');
    // Blocked set equals the union of void and typed obstacles.
    const l20 = byId(20);
    expect(levelObstacleCells(LEVELS[19]).size).toBe(l20.size);
    expect(l20.get('14,8')).toBe('crystal');
    expect(l20.get('10,6')).toBe('energy');
    expect(l20.get('8,13')).toBe('wall');
    expect(l20.get('15,12')).toBe('column');
    expect(levelObstacleCells(LEVELS[0]).has('0,0')).toBe(true);
  });

  it('never places a typed obstacle on void or on the start/exit cells', () => {
    for (const lv of LEVELS) {
      const floor = levelArena(lv);
      const types = levelBlockTypes(lv);
      for (const [x, y, w, h] of lv.obstacles) {
        for (let yy = y; yy < y + h; yy += 1) {
          for (let xx = x; xx < x + w; xx += 1) {
            expect(floor.has(key(xx, yy)), `L${lv.id} ${xx},${yy}`).toBe(true);
            expect(types.get(key(xx, yy))).not.toBe('void');
          }
        }
      }
      for (const [x, y] of levelStartSnake(lv)) expect(floor.has(key(x, y)), `L${lv.id} start`).toBe(true);
      expect(floor.has(key(lv.exit[0], lv.exit[1])), `L${lv.id} exit`).toBe(true);
      expect(types.has(key(lv.exit[0], lv.exit[1])), `L${lv.id} exit`).toBe(false);
    }
  });

  it('gives every level a fair start runway (no instant wall)', () => {
    for (const lv of LEVELS) {
      const types = levelBlockTypes(lv);
      let x = lv.start.x; const y = lv.start.y;
      let runway = 0;
      while (!types.has(key(x, y)) && x < GRID.cols) { runway += 1; x += 1; }
      // x starts on the next free cell after the head, so runway includes it.
      expect(runway - 1, `L${lv.id} runway`).toBeGreaterThanOrEqual(4);
      expect((runway - 1) / lv.startSpeed, `L${lv.id} reaction time`).toBeGreaterThanOrEqual(0.4);
    }
  });

  it('has localized names, descriptions and shape labels for all 20 levels', () => {
    for (const lang of [en, ru]) {
      for (const lv of LEVELS) {
        expect(lang.levels[`l${lv.id}`]?.name, `l${lv.id} name`).toBeTruthy();
        expect(lang.levels[`l${lv.id}`]?.desc, `l${lv.id} desc`).toBeTruthy();
        expect(lang.shapes[lv.shape], `${lv.shape}`).toBeTruthy();
      }
    }
  });
});
