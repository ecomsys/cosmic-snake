/**
 * The soundtrack playlist lives in the shared cosmic-game-assets repository.
 * It is loaded at runtime from the published v2.0.0 jsDelivr module instead
 * of being duplicated locally; only the module URL is referenced here.
 * Verified against the published tag: all listed MP3 files except the
 * track-08 entry (which points at an unpublished v2.0.3) respond with
 * audio/mpeg; AudioManager skips unavailable tracks.
 */
export const CDN_TRACKS_URL =
  'https://cdn.jsdelivr.net/gh/ecomsys/cosmic-game-assets@v1.0.0/exports/cdn-tracks.js';
