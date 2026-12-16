/**
 * Pure Cosmic Snake simulation. No DOM, no Canvas, no audio.
 * All randomness goes through an injectable RNG so tests are deterministic.
 *
 * Modes:
 * - classic: endless, no obstacles, no exit. Speed grows per fruit.
 * - arcade without a level: legacy endless arcade (crystals, star cores,
 *   bonuses and flood-fill-checked dynamic obstacles).
 * - arcade with a level (campaign): fixed obstacles, per-level start length
 *   and speed, fruit target, then an exit tunnel that ends the level.
 */
import { GRID, SNAKE, SCORING, GROWTH, FOODS, FRUIT_KINDS, FRUIT_WEIGHTS, SPAWN } from '../config/gameConfig.js';
import { levelById, levelBlockTypes, levelStartSnake } from '../campaign/levels.js';

export const DIR = Object.freeze({ up: 'up', down: 'down', left: 'left', right: 'right' });
const DELTA = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const keyOf = (x, y) => `${x},${y}`;

export class SnakeEngine {
  constructor({ mode = 'classic', rng = mulberry32(1234567), level = null, levelId = null } = {}) {
    this.mode = mode === 'arcade' ? 'arcade' : 'classic';
    this.rng = rng;
    this.level = level ?? (levelId != null ? levelById(levelId) : null);
    if (this.mode === 'arcade' && !this.level) this.level = null;
    if (this.mode === 'classic') this.level = null;
    this.isCampaign = this.mode === 'arcade' && !!this.level;
    this.reset();
  }

  reset() {
    this.obstacles = new Set();
    this.blockTypes = new Map();
    this.events = [];
    this.slowUntil = -1;
    this.shield = false;
    this.invulnerableUntil = -1;
    this.elapsed = 0;
    this.causeCell = null;
    this.causeKind = null;
    this.crystal = null;
    this.starCore = null;
    this.gold = null;
    this.slowBonus = null;
    this.shieldBonus = null;
    this.crystalBoostUntil = -1;
    this.score = 0;
    this.spheresEaten = 0;
    this.fruitsEaten = 0;
    this.alive = true;
    this.won = false;
    this.causeOfDeath = null;
    this.turnQueue = [];
    this.pendingGrowth = 0;
    this.exitOpen = false;
    this.levelComplete = false;
    this.goldSpawned = false;
    this.shieldBonusGuard = false;
    this.nextCrystalAt = this.pickInRange(SPAWN.crystalEveryMinSpheres, SPAWN.crystalEveryMaxSpheres);
    this.nextStarCoreAt = this.pickInRange(SPAWN.starCoreEveryMinSeconds, SPAWN.starCoreEveryMaxSeconds);
    this.nextBonusAt = this.pickInRange(SPAWN.bonusEveryMinSpheres, SPAWN.bonusEveryMaxSpheres);

    if (this.isCampaign) {
      const lv = this.level;
      this.snake = levelStartSnake(lv);
      this.blockTypes = levelBlockTypes(lv);
      this.obstacles = new Set(this.blockTypes.keys());
      this.direction = lv.start.dir || DIR.right;
      this.fruitsTarget = lv.fruits;
      this.exit = { x: lv.exit[0], y: lv.exit[1] };
      this.nextCrystalAt = this.pickInRange(SPAWN.campaignCrystalMinSpheres, SPAWN.campaignCrystalMaxSpheres);
      // Specials guaranteed by the level definition.
      if (lv.specials.includes('crystal')) this.placeTimedItem('crystal');
      if (lv.specials.includes('shield')) { this.shieldBonusGuard = true; this.placeBonus('shield'); }
      this.placeFood();
      return;
    }

    const startX = Math.floor(GRID.cols / 2) - 2;
    const startY = Math.floor(GRID.rows / 2);
    this.snake = [];
    for (let i = 0; i < SNAKE.startLength; i += 1) this.snake.push([startX - i, startY]);
    this.direction = DIR.right;
    this.exit = null;
    this.fruitsTarget = Infinity;
    this.placeFood();
  }

  pickInRange(min, max) {
    return min + Math.floor(this.rng() * (max - min + 1));
  }

  queueDirection(dir) {
    if (!DELTA[dir] || !this.alive || this.won) return false;
    const reference = this.turnQueue.length ? this.turnQueue[this.turnQueue.length - 1] : this.direction;
    if (dir === reference || dir === OPPOSITE[reference]) return false;
    if (this.turnQueue.length >= SNAKE.maxQueuedTurns) return false;
    this.turnQueue.push(dir);
    return true;
  }

  setDirection(dir) { return this.queueDirection(dir); }

  currentSpeedCellsPerSecond() {
    if (this.isCampaign) {
      const lv = this.level;
      let speed = Math.min(lv.maxSpeed, lv.startSpeed + this.fruitsEaten * lv.speedPerFruit);
      if (this.crystalBoostUntil && this.elapsed < this.crystalBoostUntil) {
        speed = Math.min(lv.maxSpeed, speed + SNAKE.crystalMaxSpeedBonus);
      }
      if (this.elapsed < this.slowUntil) speed *= SNAKE.slowFactor;
      return Math.max(1, speed);
    }
    const baseCap = this.mode === 'arcade' ? SNAKE.arcadeMaxSpeed : SNAKE.classicMaxSpeed;
    let speed = Math.min(baseCap, SNAKE.startSpeed + this.spheresEaten * SNAKE.speedPerSphere);
    if (this.crystalBoostUntil && this.elapsed < this.crystalBoostUntil) speed += SNAKE.crystalMaxSpeedBonus;
    if (this.elapsed < this.slowUntil) speed *= SNAKE.slowFactor;
    return Math.max(1, speed);
  }

  occupiedKeys(extraFood = null) {
    const keys = new Set(this.snake.map(([x, y]) => keyOf(x, y)));
    for (const key of this.obstacles) keys.add(key);
    for (const item of [this.food, this.crystal, this.starCore, this.gold, this.slowBonus, this.shieldBonus, extraFood].filter(Boolean)) {
      keys.add(keyOf(item.x, item.y));
    }
    if (this.isCampaign && this.exit) keys.add(keyOf(this.exit.x, this.exit.y));
    return keys;
  }

  /**
   * A cell is fair for spawning when it lies on a cycle of passable floor:
   * after entering, a snake can leave through another direction without
   * backtracking through its own body. Dead-end corridors and pockets fail
   * this test, so food never lures the player into an inescapable corner.
   * The campaign result is cached because its obstacles are static.
   */
  isSpawnableCell(x, y) {
    if (!this.isCampaign) return true;
    if (!this.spawnableCache) {
      const exitKey = this.exit ? keyOf(this.exit.x, this.exit.y) : null;
      const blocked = this.obstacles;
      const cache = new Set();
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const passable = (cx, cy) => cx >= 0 && cy >= 0 && cx < GRID.cols && cy < GRID.rows
        && !blocked.has(keyOf(cx, cy)) && keyOf(cx, cy) !== exitKey;
      for (let cy = 0; cy < GRID.rows; cy += 1) {
        for (let cx = 0; cx < GRID.cols; cx += 1) {
          if (!passable(cx, cy)) continue;
          const neighbors = [];
          for (const [dx, dy] of dirs) if (passable(cx + dx, cy + dy)) neighbors.push([cx + dx, cy + dy]);
          if (neighbors.length < 2) continue;
          // BFS between neighbours without using the candidate cell itself.
          const seen = new Set([keyOf(neighbors[0][0], neighbors[0][1])]);
          const queue = [neighbors[0]];
          for (let qi = 0; qi < queue.length; qi += 1) {
            const [qx, qy] = queue[qi];
            for (const [dx, dy] of dirs) {
              const nx = qx + dx; const ny = qy + dy;
              if (nx === cx && ny === cy) continue;
              const k = keyOf(nx, ny);
              if (seen.has(k) || !passable(nx, ny)) continue;
              seen.add(k); queue.push([nx, ny]);
            }
          }
          let linked = 0;
          for (const [nx, ny] of neighbors) if (seen.has(keyOf(nx, ny))) linked += 1;
          if (linked >= 2) cache.add(keyOf(cx, cy));
        }
      }
      this.spawnableCache = cache;
    }
    return this.spawnableCache.has(keyOf(x, y));
  }

  randomFreeCell() {
    const occupied = this.occupiedKeys();
    const free = [];
    for (let y = 0; y < GRID.rows; y += 1) {
      for (let x = 0; x < GRID.cols; x += 1) {
        if (occupied.has(keyOf(x, y))) continue;
        if (this.isCampaign && !this.isSpawnableCell(x, y)) continue;
        free.push([x, y]);
      }
    }
    if (!free.length) return null;
    return free[Math.floor(this.rng() * free.length)];
  }

  /** Flood fill from the head over currently free cells (body minus moving tail is blocked). */
  reachableFromHead(extraBlocked = new Set()) {
    const blocked = new Set(this.obstacles);
    const tailSkip = this.pendingGrowth === 0 ? 1 : 0;
    const body = this.snake.slice(0, Math.max(1, this.snake.length - tailSkip));
    for (const [x, y] of body) blocked.add(keyOf(x, y));
    for (const k of extraBlocked) blocked.add(k);
    const headKey = keyOf(this.snake[0][0], this.snake[0][1]);
    blocked.delete(headKey);
    const seen = new Set([headKey]);
    const queue = [headKey];
    while (queue.length) {
      const [cx, cy] = queue.shift().split(',').map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx; const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= GRID.cols || ny >= GRID.rows) continue;
        const k = keyOf(nx, ny);
        if (seen.has(k) || blocked.has(k)) continue;
        seen.add(k); queue.push(k);
      }
    }
    return seen;
  }

  randomReachableCell() {
    const occupied = this.occupiedKeys();
    const reachable = this.reachableFromHead();
    const exitKey = this.isCampaign && this.exit ? keyOf(this.exit.x, this.exit.y) : null;
    const candidates = [];
    for (const k of reachable) {
      if (occupied.has(k) || k === exitKey) continue;
      const [x, y] = k.split(',').map(Number);
      if (this.isCampaign && !this.isSpawnableCell(x, y)) continue;
      candidates.push([x, y]);
    }
    if (!candidates.length) return this.isCampaign ? null : this.randomFreeCell();
    return candidates[Math.floor(this.rng() * candidates.length)];
  }

  pickFruitKind(kind) {
    if (kind) return kind;
    const kinds = this.isCampaign && this.level.fruitKinds?.length ? this.level.fruitKinds : FRUIT_KINDS;
    let total = 0;
    for (const k of kinds) total += FRUIT_WEIGHTS[k] ?? 1;
    let roll = this.rng() * total;
    for (const k of kinds) {
      roll -= FRUIT_WEIGHTS[k] ?? 1;
      if (roll < 0) return k;
    }
    return kinds[kinds.length - 1];
  }

  placeFood(kind) {
    const k = this.pickFruitKind(kind);
    const cell = this.isCampaign ? this.randomReachableCell() : this.randomFreeCell();
    if (!cell) { this.food = null; return null; }
    this.food = { x: cell[0], y: cell[1], kind: k };
    return this.food;
  }

  placeRandomBonus() {
    const r = this.rng();
    const preferred = r < SPAWN.bonusShieldShare ? 'shield' : 'slow';
    let kind = preferred;
    if (kind === 'shield' && (this.shield || this.shieldBonus)) kind = 'slow';
    if (kind === 'slow' && this.slowBonus) kind = 'shield';
    if (kind === 'shield' && (this.shield || this.shieldBonus)) return null;
    if (kind === 'slow' && this.slowBonus) return null;
    return this.placeBonus(kind);
  }

  placeBonus(kind) {
    if (kind === 'shield' && this.shieldBonus) return this.shieldBonus;
    if (kind === 'slow' && this.slowBonus) return this.slowBonus;
    const cell = this.isCampaign ? this.randomReachableCell() : this.randomFreeCell();
    if (!cell) return null;
    const item = { x: cell[0], y: cell[1], kind, expiresAt: this.elapsed + SPAWN.bonusLifeSeconds };
    if (kind === 'shield') this.shieldBonus = item;
    else if (kind === 'slow') this.slowBonus = item;
    return item;
  }

  placeTimedItem(kind) {
    if (kind === 'crystal' && this.crystal) return this.crystal;
    if (kind === 'gold' && this.gold) return this.gold;
    if (kind === 'starCore' && this.starCore) return this.starCore;
    const cell = this.isCampaign ? this.randomReachableCell() : this.randomFreeCell();
    if (!cell) return null;
    const life = kind === 'crystal' ? SPAWN.crystalLifeSeconds
      : kind === 'gold' ? SPAWN.bonusLifeSeconds
        : SPAWN.starCoreLifeSeconds;
    const item = { x: cell[0], y: cell[1], kind, expiresAt: this.elapsed + life };
    if (kind === 'crystal') this.crystal = item;
    else if (kind === 'gold') this.gold = item;
    else this.starCore = item;
    return item;
  }

  placeGold() {
    if (this.gold) return this.gold;
    return this.placeTimedItem('gold');
  }

  isReachable(freeSet, fromKey, toKey) {
    if (fromKey === toKey) return true;
    const seen = new Set([fromKey]);
    const queue = [fromKey];
    while (queue.length) {
      const [cx, cy] = queue.shift().split(',').map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx; const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= GRID.cols || ny >= GRID.rows) continue;
        const key = keyOf(nx, ny);
        if (seen.has(key)) continue;
        if (!freeSet.has(key) && key !== toKey) continue;
        if (key === toKey) return true;
        seen.add(key); queue.push(key);
      }
    }
    return false;
  }

  freeCellSet(withObstacles) {
    const blocked = new Set(this.snake.map(([x, y]) => keyOf(x, y)));
    if (withObstacles) for (const key of this.obstacles) blocked.add(key);
    const free = new Set();
    for (let y = 0; y < GRID.rows; y += 1) {
      for (let x = 0; x < GRID.cols; x += 1) {
        const key = keyOf(x, y);
        if (!blocked.has(key)) free.add(key);
      }
    }
    return free;
  }

  tryAddObstacle() {
    if (this.mode !== 'arcade' || this.isCampaign) return false;
    const maxObstacles = Math.floor(GRID.cols * GRID.rows * SPAWN.obstacleMaxFraction);
    if (this.obstacles.size >= maxObstacles) return false;
    const [hx, hy] = this.snake[0];
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const x = Math.floor(this.rng() * GRID.cols);
      const y = Math.floor(this.rng() * GRID.rows);
      const key = keyOf(x, y);
      if (Math.abs(x - hx) + Math.abs(y - hy) < SPAWN.obstacleMinDistanceFromHead) continue;
      if (this.occupiedKeys().has(key)) continue;
      const trial = new Set(this.obstacles); trial.add(key);
      const free = this.freeCellSet(false);
      for (const blocked of trial) free.delete(blocked);
      const headKey = keyOf(hx, hy);
      if (this.food && !this.isReachable(free, headKey, keyOf(this.food.x, this.food.y))) continue;
      if (this.crystal && !this.isReachable(free, headKey, keyOf(this.crystal.x, this.crystal.y))) continue;
      if (this.starCore && !this.isReachable(free, headKey, keyOf(this.starCore.x, this.starCore.y))) continue;
      if (this.slowBonus && !this.isReachable(free, headKey, keyOf(this.slowBonus.x, this.slowBonus.y))) continue;
      if (this.shieldBonus && !this.isReachable(free, headKey, keyOf(this.shieldBonus.x, this.shieldBonus.y))) continue;
      let reachableCount = 0;
      const seen = new Set([headKey]); const queue = [headKey];
      while (queue.length) {
        const [cx, cy] = queue.shift().split(',').map(Number);
        reachableCount += 1;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx; const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= GRID.cols || ny >= GRID.rows) continue;
          const nkey = keyOf(nx, ny);
          if (seen.has(nkey) || !free.has(nkey)) continue;
          seen.add(nkey); queue.push(nkey);
        }
      }
      if (reachableCount < Math.floor(GRID.cols * GRID.rows * 0.55)) continue;
      this.obstacles.add(key);
      this.blockTypes.set(key, 'dynamic');
      this.events.push({ type: 'obstaclePlaced', x, y });
      return true;
    }
    return false;
  }

  expireTimedItems() {
    if (this.crystal && this.elapsed >= this.crystal.expiresAt) { this.crystal = null; this.events.push({ type: 'crystalExpired' }); }
    if (this.starCore && this.elapsed >= this.starCore.expiresAt) { this.starCore = null; this.events.push({ type: 'starCoreExpired' }); }
    if (this.gold && this.elapsed >= this.gold.expiresAt) { this.gold = null; this.events.push({ type: 'goldExpired' }); }
    if (this.slowBonus && this.elapsed >= this.slowBonus.expiresAt) { this.slowBonus = null; this.events.push({ type: 'bonusExpired', kind: 'slow' }); }
    if (this.shieldBonus && this.elapsed >= this.shieldBonus.expiresAt) { this.shieldBonus = null; this.events.push({ type: 'bonusExpired', kind: 'shield' }); }
  }

  maybeSpawnTimed() {
    if (this.isCampaign) {
      // Recovery: if the board was too tight to place food right after an
      // eat, try again as soon as the body has moved.
      if (!this.food && !this.exitOpen && this.fruitsEaten < this.fruitsTarget) this.placeFood();
      if (this.level.specials.includes('gold') && !this.goldSpawned && !this.gold && !this.exitOpen
        && this.fruitsEaten >= Math.ceil(this.fruitsTarget / 2)) {
        if (this.placeGold()) this.goldSpawned = true;
      }
      if (this.level.specials.includes('crystal') && !this.crystal && !this.exitOpen
        && this.spheresEaten >= this.nextCrystalAt) {
        if (this.placeTimedItem('crystal')) {
          this.nextCrystalAt = this.spheresEaten
            + this.pickInRange(SPAWN.campaignCrystalMinSpheres, SPAWN.campaignCrystalMaxSpheres);
        }
      }
      return;
    }
    // Endless Classic and legacy Arcade: timed specials and regular bonuses.
    if (!this.crystal && this.spheresEaten >= this.nextCrystalAt) {
      if (this.placeTimedItem('crystal')) {
        this.nextCrystalAt = this.spheresEaten
          + this.pickInRange(SPAWN.crystalEveryMinSpheres, SPAWN.crystalEveryMaxSpheres);
      }
    }
    if (!this.starCore && this.elapsed >= this.nextStarCoreAt) {
      if (this.placeTimedItem('starCore')) {
        this.nextStarCoreAt = this.elapsed
          + this.pickInRange(SPAWN.starCoreEveryMinSeconds, SPAWN.starCoreEveryMaxSeconds);
      }
    }
    if (!this.slowBonus && !this.shieldBonus && this.spheresEaten >= this.nextBonusAt) {
      // Prefer the bonus the player does not already have active.
      let kind = this.rng() < SPAWN.bonusShieldShare ? 'shield' : 'slow';
      if (kind === 'shield' && this.shield) kind = 'slow';
      if (kind === 'slow' && this.elapsed < this.slowUntil) kind = 'shield';
      if (kind === 'shield' && this.shield) kind = 'slow';
      if (this.placeBonus(kind)) {
        this.nextBonusAt = this.spheresEaten
          + this.pickInRange(SPAWN.bonusEveryMinSpheres, SPAWN.bonusEveryMaxSpheres);
      }
    }
  }

  handleCollision(kind, cell, blockType = null) {
    this.causeKind = kind;
    this.causeCell = cell;
    if (blockType) this.causeBlockType = blockType;
    if (this.shield && this.elapsed >= this.invulnerableUntil) {
      this.shield = false;
      this.invulnerableUntil = this.elapsed + SNAKE.shieldInvulnerableSeconds;
      this.events.push({ type: 'shieldUsed', kind, x: cell?.[0], y: cell?.[1] });
      return false;
    }
    if (this.elapsed < this.invulnerableUntil) {
      this.events.push({ type: 'shieldBlocked', kind, x: cell?.[0], y: cell?.[1] });
      return false;
    }
    this.alive = false;
    this.causeOfDeath = kind;
    this.events.push({ type: 'death', kind, x: cell?.[0], y: cell?.[1] });
    return true;
  }

  openExitIfReady() {
    if (!this.isCampaign || this.exitOpen) return;
    if (this.fruitsEaten >= this.fruitsTarget) {
      this.exitOpen = true;
      this.food = null;
      this.events.push({ type: 'exitOpen', x: this.exit.x, y: this.exit.y });
    }
  }

  completeLevel(nx, ny) {
    this.levelComplete = true;
    this.won = true;
    const reward = this.level.reward || 0;
    this.score += reward;
    this.events.push({ type: 'levelComplete', x: nx, y: ny, reward, levelId: this.level.id });
  }

  step(dt = 0) {
    if (!this.alive || this.won) return;
    this.elapsed += Math.max(0, dt);
    this.expireTimedItems();
    this.maybeSpawnTimed();

    if (this.turnQueue.length) {
      const next = this.turnQueue.shift();
      if (next !== OPPOSITE[this.direction]) this.direction = next;
    }
    this.pendingDirection = this.direction;

    const [hx, hy] = this.snake[0];
    const [dx, dy] = DELTA[this.direction];
    const nx = hx + dx; const ny = hy + dy;
    const nextHead = [nx, ny];

    if (nx < 0 || ny < 0 || nx >= GRID.cols || ny >= GRID.rows) {
      const died = this.handleCollision('wall', nextHead);
      if (!died) {
        this.direction = OPPOSITE[this.direction];
        this.turnQueue.length = 0;
        this.events.push({ type: 'shieldTurn', x: hx, y: hy });
      }
      return;
    }

    const tailWillMove = this.pendingGrowth === 0;
    const bodyToCheck = tailWillMove ? this.snake.slice(0, -1) : this.snake;
    if (bodyToCheck.some(([x, y]) => x === nx && y === ny)) {
      const died = this.handleCollision('self', nextHead);
      if (!died) {
        this.direction = OPPOSITE[this.direction];
        this.turnQueue.length = 0;
      }
      return;
    }

    if (this.obstacles.has(keyOf(nx, ny))) {
      const blockType = this.blockTypes.get(keyOf(nx, ny)) || 'obstacle';
      const died = this.handleCollision(blockType === 'void' ? 'wall' : 'obstacle', nextHead, blockType);
      if (!died) {
        this.direction = OPPOSITE[this.direction];
        this.turnQueue.length = 0;
      }
      return;
    }

    this.snake.unshift(nextHead);
    if (this.pendingGrowth > 0) this.pendingGrowth -= 1;
    else this.snake.pop();

    const eat = (kind, points, growth) => {
      this.score += points;
      this.pendingGrowth += growth;
      this.events.push({ type: 'eat', kind, x: nx, y: ny, points });
    };

    const isMainFood = this.food && this.food.x === nx && this.food.y === ny;
    if (isMainFood) {
      const kind = this.food.kind || 'sphere';
      const spec = FOODS[kind] || FOODS.sphere;
      eat(kind, spec.points, spec.growth);
      this.spheresEaten += 1;
      if (this.isCampaign) {
        this.fruitsEaten += 1;
        this.openExitIfReady();
        if (!this.exitOpen) this.placeFood();
        else this.food = null;
      } else {
        this.placeFood();
        if (this.mode === 'arcade') {
          if (this.score > 0 && this.score % SPAWN.obstacleScoreStep === 0) this.tryAddObstacle();
        }
      }
    }
    if (!this.won && this.isCampaign && this.exitOpen && nx === this.exit.x && ny === this.exit.y) {
      this.completeLevel(nx, ny);
      return;
    }
    if (this.crystal && this.crystal.x === nx && this.crystal.y === ny) {
      eat('crystal', SCORING.crystal, GROWTH.crystal);
      this.crystalBoostUntil = this.elapsed + 4;
      this.crystal = null;
      this.events.push({ type: 'bonus', kind: 'crystal', x: nx, y: ny });
    } else if (this.gold && this.gold.x === nx && this.gold.y === ny) {
      eat('gold', FOODS.gold.points, FOODS.gold.growth);
      this.gold = null;
    } else if (this.starCore && this.starCore.x === nx && this.starCore.y === ny) {
      eat('starCore', SCORING.starCore, GROWTH.starCore);
      this.starCore = null;
    } else if (this.slowBonus && this.slowBonus.x === nx && this.slowBonus.y === ny) {
      this.slowUntil = this.elapsed + SNAKE.slowDuration;
      this.events.push({ type: 'bonus', kind: 'slow', x: nx, y: ny });
      this.slowBonus = null;
    } else if (this.shieldBonus && this.shieldBonus.x === nx && this.shieldBonus.y === ny) {
      this.shield = true;
      this.events.push({ type: 'bonus', kind: 'shield', x: nx, y: ny });
      this.shieldBonus = null;
    }
    this.openExitIfReady();
  }

  drainEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }
}
