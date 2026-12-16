/** Central tuning data for Cosmic Snake. */

export const GRID = Object.freeze({
  cols: 32,
  rows: 21,
  cell: 28,
  get width() { return this.cols * this.cell; },
  get height() { return this.rows * this.cell; },
});

export const SNAKE = Object.freeze({
  startLength: 5,
  startSpeed: 7,
  speedPerSphere: 0.25,
  classicMaxSpeed: 15,
  arcadeMaxSpeed: 17,
  crystalMaxSpeedBonus: 2,
  slowFactor: 0.7,
  slowDuration: 10,
  shieldInvulnerableSeconds: 1.5,
  maxQueuedTurns: 2,
});

export const SCORING = Object.freeze({
  sphere: 10,
  apple: 10,
  strawberry: 10,
  cherry: 15,
  orange: 10,
  banana: 15,
  carrot: 10,
  crystal: 30,
  starCore: 100,
  gold: 50,
});

export const GROWTH = Object.freeze({
  sphere: 1,
  apple: 1,
  strawberry: 1,
  cherry: 1,
  orange: 1,
  banana: 1,
  carrot: 1,
  crystal: 1,
  starCore: 2,
  gold: 2,
});

export const FOODS = Object.freeze({
  apple: Object.freeze({ points: 10, growth: 1, color: '#ff4757' }),
  strawberry: Object.freeze({ points: 10, growth: 1, color: '#ff2e63' }),
  cherry: Object.freeze({ points: 15, growth: 1, color: '#e91e63' }),
  orange: Object.freeze({ points: 10, growth: 1, color: '#ff9f1a' }),
  banana: Object.freeze({ points: 15, growth: 1, color: '#ffd93d' }),
  carrot: Object.freeze({ points: 10, growth: 1, color: '#ff7b00' }),
  sphere: Object.freeze({ points: 10, growth: 1, color: '#5dffab' }),
  gold: Object.freeze({ points: 50, growth: 2, color: '#ffd166' }),
  crystal: Object.freeze({ points: 30, growth: 1, color: '#c47bff' }),
  starCore: Object.freeze({ points: 100, growth: 2, color: '#ffd166' }),
});

export const FRUIT_KINDS = Object.freeze(['apple', 'strawberry', 'cherry', 'orange', 'banana', 'carrot']);

/** Relative spawn weights for ordinary fruit. Rare, higher-scoring fruit
 *  (cherry, banana) stays less common than the 10-point fruit. */
export const FRUIT_WEIGHTS = Object.freeze({
  apple: 24,
  strawberry: 20,
  orange: 20,
  carrot: 18,
  cherry: 10,
  banana: 8,
});

export const SPAWN = Object.freeze({
  // Endless modes (Classic and legacy Arcade): one crystal per 8-12 fruit,
  // one star core per 55-85 seconds, and one shield/slow bonus per 5-9 fruit.
  crystalEveryMinSpheres: 8,
  crystalEveryMaxSpheres: 12,
  crystalLifeSeconds: 10,
  starCoreEveryMinSeconds: 55,
  starCoreEveryMaxSeconds: 85,
  starCoreLifeSeconds: 6,
  bonusEveryMinSpheres: 5,
  bonusEveryMaxSpheres: 9,
  bonusLifeSeconds: 15,
  bonusShieldShare: 0.5,
  // Campaign: a crystal offered by the level spec returns after this many fruit.
  campaignCrystalMinSpheres: 9,
  campaignCrystalMaxSpheres: 13,
  // Safety limits for legacy endless Arcade.
  obstacleMaxFraction: 0.14,
  obstacleScoreStep: 50,
  obstacleMinDistanceFromHead: 3,
});

export const COLORS = Object.freeze({
  head: '#3ff2e0',
  headEdge: '#b8fff6',
  bodyFrom: '#2fe8c8',
  bodyTo: '#7a5cff',
  sphere: '#5dffab',
  sphereCore: '#eafff3',
  crystal: '#c47bff',
  crystalCore: '#f3e8ff',
  starCore: '#ffd166',
  starCoreCore: '#fff6dd',
  slow: '#5bb9ff',
  shield: '#45e9ff',
  obstacle: '#1b2a52',
  obstacleEdge: '#8a6bff',
  danger: '#ff5c7a',
  exitOpen: '#45e9ff',
  exitClosed: '#64748b',
});

export const OBSTACLE_TYPES = Object.freeze(['wall', 'crystal', 'energy', 'column', 'island']);

/** Per-level visual palettes. Geometry stays in src/campaign/levels.js. */
export const THEMES = Object.freeze({
  nebula: Object.freeze({ floor: '#0a1630', floorAlt: '#0d1c3d', edge: '#45e9ff', edge2: '#9b5cff', glow: 'rgba(69,233,255,0.55)', grid: 'rgba(120,200,255,0.07)' }),
  ice: Object.freeze({ floor: '#091c2c', floorAlt: '#0c263a', edge: '#7fe7ff', edge2: '#4aa8ff', glow: 'rgba(127,231,255,0.55)', grid: 'rgba(160,230,255,0.08)' }),
  jungle: Object.freeze({ floor: '#081f1a', floorAlt: '#0b2a21', edge: '#5dffab', edge2: '#2fbf8f', glow: 'rgba(93,255,171,0.5)', grid: 'rgba(150,255,200,0.07)' }),
  ember: Object.freeze({ floor: '#22110f', floorAlt: '#2c1712', edge: '#ff9f43', edge2: '#ff5c7a', glow: 'rgba(255,159,67,0.5)', grid: 'rgba(255,190,140,0.07)' }),
  royal: Object.freeze({ floor: '#150f2e', floorAlt: '#1c1540', edge: '#b88cff', edge2: '#ff7ad9', glow: 'rgba(184,140,255,0.5)', grid: 'rgba(200,170,255,0.07)' }),
  solar: Object.freeze({ floor: '#1f1a0b', floorAlt: '#2a220f', edge: '#ffd166', edge2: '#ff8a3d', glow: 'rgba(255,209,102,0.5)', grid: 'rgba(255,225,150,0.07)' }),
  void: Object.freeze({ floor: '#0d1224', floorAlt: '#121933', edge: '#8fa8ff', edge2: '#c47bff', glow: 'rgba(143,168,255,0.5)', grid: 'rgba(170,190,255,0.06)' }),
});

export const AUDIO = Object.freeze({ musicVolume: 0.25, sfxVolume: 0.5, fadeSeconds: 1.6 });

export const KEY_BINDINGS = Object.freeze({
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  pause: ['Escape', 'KeyP'],
});
