/**
 * Feedback for edible pickups. Standard fruit always uses the short ordinary
 * sound; valuable / bonus items use distinct celebratory sounds. Keeping the
 * mapping in one table guarantees that every item type has feedback and that
 * one pickup never triggers two competing effects.
 */
export const ORDINARY_FRUIT_KINDS = Object.freeze([
  'apple', 'strawberry', 'orange', 'carrot', 'cherry', 'banana', 'sphere',
]);

export const SPECIAL_PICKUP_KINDS = Object.freeze([
  'gold', 'crystal', 'starCore', 'shield', 'slow',
]);

const SOUND_BY_KIND = Object.freeze({
  gold: 'eatSpecial',
  starCore: 'eatSpecial',
  crystal: 'crystal',
  shield: 'shieldGot',
  slow: 'bonus',
});

export function isSpecialPickup(kind) {
  return SPECIAL_PICKUP_KINDS.includes(kind);
}

export function pickupSound(kind) {
  return SOUND_BY_KIND[kind] || 'eat';
}
