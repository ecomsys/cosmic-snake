# Snake

Snake is a neon space arcade game.
Guide a cartoon snake on a 32x21 grid arena, collect fruit, crystals and
gold, and — in Arcade mode — clear a 20-level campaign and escape through
the exit tunnel.

Live site (after deployment): https://ecomsys.github.io/cosmic-snake/

## Modes

- **Classic** — the pure endless snake: energy spheres, gentle speed growth,
  no obstacles, no tunnel, no level goals. Walls and your own tail end the
  game. Classic records are stored separately and never touched by the
  campaign.
- **Arcade (campaign)** — 20 sequential levels, each on its own shaped arena.
  Every level defines its floor shape (`shape` + `shapeParams` in
  `src/campaign/shapes.js`), a theme, typed obstacles, start cell/direction,
  start length (5 → 24), start speed (5.0 → 11.0 cells/s), max speed
  (8.0 → 15.2 cells/s), fruit target (5 → 18), exit cell, specials and reward —
  all in `src/campaign/levels.js`. Speed grows by `speedPerFruit` and is
  capped by the level max speed. Collect the level fruit, the tunnel opens,
  and entering it completes the level once, awards the reward and unlocks the
  next level. Level 20 shows the Campaign Complete screen.

## Campaign arenas

Engineering note: Classic and the legacy endless Arcade still use the full
32x21 rectangle. Campaign levels use a logical 32x21 grid too, but only cells
inside the generated arena floor exist; everything outside is `void` and
behaves as a wall. The 20 floor generators (with 7 colour themes) are:

| # | Shape | Name (EN) | Theme | Idea |
|---|-------|-----------|-------|------|
| 1 | rounded | Rounded Hall | nebula | wide open arena with clipped corners |
| 2 | cross | Crossroads | ice | cross-shaped hall with central columns |
| 3 | ring | Ring Road | jungle | loop around a central island |
| 4 | hourglass | Hourglass | ember | two chambers joined by a narrow waist |
| 5 | hshape | H-Bridge | royal | two towers connected by a bridge |
| 6 | diamond | Diamond Cut | nebula | chamfered diamond with central pillars |
| 7 | arrow | Arrowhead | ember | arrow silhouette with a narrow tip |
| 8 | tshape | T-Tower | ice | wide top bar and a tall central stem |
| 9 | bowtie | Bowtie | royal | two wide sides pinched in the middle |
| 10 | stair | Stairway | solar | stepped diagonal terraces and walls |
| 11 | keyhole | Keyhole | void | round head and long narrow shaft |
| 12 | figure8 | Figure Eight | nebula | two loops with carved inner holes |
| 13 | cshape | Crescent | jungle | C-shaped ring with an open bay |
| 14 | fourRooms | Four Rooms | royal | four rooms linked by corridor slits |
| 15 | spiral | Spiral Heart | void | outer ring network with a guarded core |
| 16 | ziggurat | Ziggurat | solar | stepped pyramid ledges and islands |
| 17 | asym | Twin Halls | ice | asymmetric halls of different widths |
| 18 | triple | Three Towers | nebula | three chambers joined by necks |
| 19 | citadel | Citadel | royal | outer bastions around a void sanctum |
| 20 | star | Star Core | solar | eight-pointed star with a full equator |

Obstacles are typed rectangles `[x, y, w, h, type]` with five distinct
visual/physical types — `wall`, `crystal`, `energy`, `column`, `island` —
plus the implicit `void` outside the arena contour. Every type has its own
Canvas drawing; all block movement, but each level uses the mix that fits
its architecture. The renderer draws the arena contour, floor tiles and
background per theme and caches the static arena layer.

## Adaptive scaling

`src/core/viewport.js` computes a uniform per-level viewport: it takes the
actual arena bounds (not the whole grid), fits them to the available canvas
minus inner padding, uses one `cell` value for both axes (no distortion),
caps growth at `maxCell` and centres the arena. Small arenas such as Rounded
Hall render with larger cells than the 32x21 Classic field; large arenas
shrink to fit without ever cropping. The canvas fills `#stage` (CSS 100%,
backing store scaled by DPR), so available height under the HUD is used
fully. The same calculation drives input mapping and all drawing.
- **Arcade (legacy endless)** — starting Arcade without a level id keeps the
  old endless ruleset (crystals, star cores, Slow/Shield, flood-fill-checked
  dynamic obstacles).

## Food and bonuses

- Fruit (campaign, drawn as pre-rendered Canvas sprites, not circles):
  apple, strawberry, cherry, orange, banana, carrot — 10–15 points, +1 segment.
- Golden Fruit: +50 points, +2 segments (level specials, guaranteed spawn).
- Energy Crystal: +30 points, +1 segment, short speed boost (capped by the
  level max speed in the campaign).
- Star Core (legacy Arcade): +100 points, +2 segments.
- Slow: 70% speed for 10 seconds. Shield: survives one fatal collision.
- Food and campaign specials spawn only on cells reachable from the head
  (flood fill over the current body) and, in the campaign, only on cells that
  belong to a cycle of walkable floor (never in a dead end), and never on the
  tunnel cell.

## Eat animations, effects and floating notifications

`src/core/EatAnimations.js` drives a short cartoon absorption sequence
(~0.42 s): the head tilts/lunges toward the object, opens its mouth,
stretches and enlarges, the fruit ghost is pulled back into the mouth and
shrinks, the mouth closes, the head bulges and returns to idle, while a body
pulse travels from head to tail and completion particles fire. Variants
differ per object: normal fruit (bite), rare fruit (brighter flash and longer
pulse), golden fruit (flash + shake), crystal (light burst, no ghost), shield
(shield ring), slow (blue pulses), star core. Updates use delta time
(FPS-independent); the sequence is frozen on pause and cannot trigger
scoring — score is awarded once by the engine `eat` event.

`src/core/ParticleSystem.js` also renders Floating Notifications next to the
event, rising, fading, stacking when several fire at one spot. Notifications
use real values from `FOODS`/`SCORING`: `APPLE +10`, `BANANA +15`,
`GOLDEN FRUIT +50`, `CRYSTAL BONUS +30`, `SHIELD UP`, `SLOW DOWN`,
`OBJECTIVE COMPLETE`, `EXIT OPENED`, `LEVEL COMPLETE` and are localized in
EN/RU (`notify.*`). Exit opening uses a distinct `status` style.

## Tunnel and level flow

1. The tunnel starts closed (grey rings with a cross) and shows the current
   fruit progress in the HUD.
2. At the fruit target the tunnel opens: glowing swirl, particles, `exitOpen`
   sound and HUD message; food is removed.
3. The head entering the open tunnel cell completes the level exactly once:
   reward is added, stars (1–3 by the level's own score and par-time
   thresholds) and best score are saved to
   `cosmic-snake.campaign.v1`, the next level unlocks, and the Victory screen
   appears (Next Level / Replay / Level Select). After level 20 the Campaign
   Complete screen shows the total best score.

## Campaign validation

`src/campaign/validate.js` checks every level: snake inside the grid, no
obstacle/exit overlap, valid obstacle types, all 20 arenas have distinct
shapes and unique configurations, exit inside the arena, at least 45% of
the arena floor reachable, room for the final length, speed limit and
dynamic reachability that accounts for the moving tail.

`scripts/campaignBot.mjs` is a reusable BFS bot (`chooseDir`, `playLevel`)
with one-step lookahead; it plays the real `SnakeEngine` and must finish
through the exit tunnel. Run the headless check with:

```bash
node scripts/verify-campaign.mjs     # prints PASS for all 20 levels
```

The unit tests also run this full playthrough and assert `validateCampaign()`
returns no errors.

## The snake

Cartoon Canvas rendering: phase-based head pose (tilt, mouth open, head
stretch/enlarge, swallow bulge, eye widen/cheek blush), pupils that look
toward food or the open tunnel, tapered gradient body with the growth pulse
and ghost fruit during absorption, particles/rings/floating notifications on
eats. Fruit sprites are prebuilt once into off-screen canvases; the per-frame
path only blits, so no objects are allocated per frame for fruit.

## Screens and interface

- Main menu without a big button card: dark starfield background, neon logo,
  animated decorative snake, Back to Universe with a left arrow SVG inside the
  button (top-left), compact EN/RU pill (top-right), Classic/Arcade switch,
  free-flowing Start / Choose Level row, Settings, Records, How to Play,
  Install App only when really available.
- Level select: compact 20-card grid (4–5 columns) with number, arena shape
  label, name, description, best score, fruit target, stars; locked levels
  are disabled; completed levels replay.
- Game HUD: score, best, length, mode, level, fruit progress, arena name,
  tunnel state, active effects, music/fullscreen/pause.
- Pause (Esc, button, tab switch or window blur), Settings, Records, Rules,
  Game Over (with death cause; Retry Level in the campaign) and a quit
  confirmation.
- Starting a game requests real browser fullscreen inside the user gesture;
  if the browser refuses, the game still starts in the normal layout.
  Fullscreen state always follows `document.fullscreenElement`.

The logical grid is 32x21 cells. Campaign arenas render through the adaptive
viewport (uniform cell size, centred, max cell cap, min comfort size on tiny
windows); the canvas fills the stage under the HUD with no overlap (checked
at 1600x900 and 1366x768). The game stays desktop-only.

## Desktop only

Cosmic Snake needs a keyboard and a larger screen, so touch devices and
narrow windows see a desktop-only blocker with a Back to Universe link,
in the same style as the other desktop titles in the ecosystem.

## Languages

English and Russian. Language priority: URL path segment (`/en/`, `/ru/`) >
shared `cosmic-universe-lang` key > saved Cosmic Snake preference >
legacy `?lang=` > browser language > English. Switching language updates
the URL through the History API without a reload, and Back/Forward reapplies
the language of the history entry without losing progress.

Routes: `/`, `/en/`, `/ru/`.

## Back to Universe

The header actions link to the matching portal language:
https://ecomsys.github.io/cosmic-games/en/ or
https://ecomsys.github.io/cosmic-games/ru/. Links update when the language
changes. The game is registered in the Cosmic Games catalog as
`cosmic-snake` (Arcade category, 7th card, `mobileSupported: false`,
path language mode).

## Music and sound

Music is streamed from the shared ecosystem CDN
(`https://cdn.jsdelivr.net/gh/ecomsys/cosmic-game-assets@v1.0.0/exports/cdn-tracks.js`,
15 tracks, shuffled queue without immediate repeats, crossfades). If the CDN
module or a track fails to load, the game continues silently. Sound effects
are synthesized locally with the Web Audio API and mapped to events: normal
fruit (`eat`), rare fruit (`eatRare`), crystal, shield gain/use, bonus
(boost/slow), points (throttled), exit open, level complete, campaign done,
victory, collision, pause/resume, start, new record, game over, UI. Game
Sounds and Music have independent switches/volumes; events are emitted once
by the engine so a sound is never replayed for the same event. There is no
sound on every step.

## Saves

Versioned localStorage keys: `cosmic-snake.settings.v1`,
`cosmic-snake.progress.v1`, `cosmic-snake.records.v1`,
`cosmic-snake.campaign.v1`. Records keep the best score per mode, max length,
games played and the last five games (mode, score, length, date, levelId,
won). Campaign progress (unlocked, completed, best, stars) lives in its own
key, so old Classic records migrate safely and are never erased. Corrupt
data is sanitized to safe defaults.

## PWA

- Manifest name/short name: `Snake` (the game title stays Cosmic Snake).
- Icons 192x192, 512x512 and a maskable 512x512 icon, standalone display,
  `start_url` and `scope` set to `./`.
- Install App in the menu and in Settings uses one shared deferred
  `beforeinstallprompt` manager. The button is hidden when installation is
  unavailable or the app is already installed; no fake install is shown.
- Safe updates: `registerType: 'prompt'` with `skipWaiting: false`.
  A Later / Update now dialog appears and the new service worker activates
  only after the user confirms.
- Offline: after the first successful load the precached shell runs offline;
  CDN music is not guaranteed offline.

## SEO

Localized title/description, canonical and hreflang links, Open Graph and
Twitter Cards with 1200x630 images for EN and RU, `og:locale`, correct
`html lang`, plus `robots.txt`, `sitemap.xml` and JSON-LD
(WebSite, VideoGame, WebPage). No invented ratings or reviews.

## Development

```bash
npm install
npm run dev        # local development server
npm test           # Vitest unit tests (engine, campaign, maps, viewport, fx, audio, bot, i18n, storage)
npm run test:e2e   # Playwright browser tests
node scripts/verify-campaign.mjs   # headless bot clears all 20 levels
npm run build      # local production build
GITHUB_REPOSITORY=ecomsys/cosmic-snake npm run build   # GitHub Pages build
npm run preview    # preview the production build
```

GitHub Pages builds use the repository name as the base path; local builds
use `/`. No commit, push or deploy is part of the build.

## Architecture

- `src/core/SnakeEngine.js` — pure grid simulation (movement queue,
  collisions, growth, food/bonus spawning, safe obstacle placement, shield,
  campaign fruit target, exit tunnel, level completion). No DOM or Canvas;
  deterministic with an injectable seeded RNG.
- `src/campaign/shapes.js` — 20 arena floor generators, bounds, cycle cells.
- `src/campaign/levels.js` — centralized 20-level campaign configuration
  (shape, theme, typed obstacles, start, exit, speeds, targets).
- `src/campaign/validate.js` — static + dynamic level validation.
- `src/core/viewport.js` — adaptive uniform scaling and grid/screen mapping.
- `src/core/EatAnimations.js` — head pose phases and per-object eat variants.
- `src/core/GameRenderer.js` — Canvas 2D rendering with interpolation between
  grid cells: themed arenas, typed obstacles, fruit sprites, exit tunnel,
  animated cartoon head, ghost fruit, glow, effects.
- `src/core/ParticleSystem.js` — pooled bursts, rings and floating
  notifications with styles and stacking.
- `scripts/campaignBot.mjs`, `scripts/verify-campaign.mjs` — BFS playthrough
  bot and CLI verifier.
- `src/audio/` — shared CDN music player and synthesized SFX.
- `src/i18n/` — EN/RU dictionaries and the ecosystem language resolver.
- `src/storage/storage.js` — settings, records and campaign stores with
  sanitization.
- `src/ui/screens.js` — menu, level select, HUD, pause, settings, records,
  rules, game over, victory and campaign-done screens.
- `src/pwa/install.js` — deferred install prompt manager.
- `src/main.js` — game loop (fixed step + interpolation), input, fullscreen,
  auto-pause, history/language handling and service-worker update dialog.
- `vite.config.js` — localized `/en/` and `/ru/` page generation with SEO
  injection, and the prompt-mode PWA service worker.
# cosmic-snake
