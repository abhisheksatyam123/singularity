import { FALL_TICKS } from '../../simulation/civ/economy/civTrees.js';
import { drawCutWood, groveLook, shoreOffset, treeInstances } from './civTreeArt.js';
import { drawPixelSprite, pixelTreeFrames } from './pixelSprites.js';

// Angle is measured about the trunk foot, not the sprite centre. No camera clock:
// pausing, saving and panning back to a grove all preserve its pose.
export function trunkPose(cut, index, tick) {
  if (index >= cut.remaining) return { stump: true, logs: 0 };
  if (index < cut.remaining - 1) return {};
  if (cut.fallTick == null) {
    const shake = Math.sin(cut.hits * Math.PI * 6) * 0.009;
    return { angle: shake + cut.dir * cut.hits * 0.045 };
  }
  const elapsed = Math.max(0, tick - cut.fallTick);
  if (elapsed >= FALL_TICKS) return { stump: true, logs: cut.logs || 3 };
  // Give the crown time to land. Keep the trunk horizontal for the final
  // quarter of the sequence before replacing the fallen crown with logs.
  const p = Math.min(1, elapsed / (FALL_TICKS * 0.75));
  const lean = 0.045 + (Math.PI / 2 - 0.045) * (0.22 * p + 0.78 * p * p);
  return { angle: cut.dir * lean, falling: true, landed: p === 1 };
}

function remains(gi, ctx, t, x, y, zoom, logs, dir) {
  const variant = t.swaySeed % 8;
  if (!gi) {
    ctx.save(); ctx.translate(x, y); ctx.scale(zoom, zoom);
    drawCutWood(ctx, 0, 0, t.kind, variant, logs, dir);
    ctx.restore();
    return;
  }
  // Only finite art variants enter the atlas; position, time and world seed never do.
  const slot = gi.getSlot(['cut', t.kind, variant, logs, dir].join(':'), () => {
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(168, 64) : document.createElement('canvas');
    cv.width = 168; cv.height = 64;
    const c = cv.getContext('2d');
    if (!c) return null;
    c.scale(2, 2);
    drawCutWood(c, 42, 16, t.kind, variant, logs, dir);
    return { source: cv, w: 168, h: 64 };
  });
  if (slot) gi.push(slot, x, y, 84 * zoom, 32 * zoom, 0.5, 0.5, { shadow: false, fine: true });
}

// Short-lived debris uses three shared swatches rather than per-frame atlas entries.
function fleck(gi, ctx, color, x, y, size, alpha) {
  if (gi) {
    const slot = gi.getSlot('wood-fx:' + color, () => {
      const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas');
      cv.width = cv.height = 2;
      const c = cv.getContext('2d');
      c.fillStyle = color; c.fillRect(0, 0, 2, 2);
      return { source: cv, w: 2, h: 2 };
    });
    if (slot) gi.push(slot, x, y, size, size * 0.65, 0.5, 0.5, { shadow: false, alpha });
  } else {
    ctx.save(); ctx.globalAlpha *= alpha; ctx.fillStyle = color;
    ctx.fillRect(x - size / 2, y - size * 0.325, size, size * 0.65); ctx.restore();
  }
}

function debris(gi, ctx, cut, tick, x, y, z) {
  if (cut.fallTick == null) {
    if (!cut.hits) return;
    fleck(gi, ctx, '#edc783', x - cut.dir * 2 * z, y - 5 * z, (1 + 3 * cut.hits) * z, 1);
    return;
  }
  const age = tick - cut.fallTick - FALL_TICKS * 0.75;
  if (age < 0 || age >= 14) return;
  const p = age / 14;
  for (let i = 0; i < 7; i++) {
    const dx = 8 + i * 5 + (i % 2 ? -6 : 6) * p;
    const dy = (i % 3) * 2 - p * (5 + i);
    fleck(gi, ctx, i % 2 ? '#a5b242' : '#d8ba86', x + dx * cut.dir * z, y + dy * z, (3 + 4 * p) * z, 0.8 * (1 - p));
  }
}

export function drawFelling(gi, ctx, grove, item, zoom, tick) {
  const look = groveLook(grove, item);
  const trees = treeInstances(look.species, look.variant, 3, look.shore, look.seed, look.tx, look.ty, look.season);
  const o = look.shore ? shoreOffset(look.mask) : { x: 0, y: 0 };
  const cut = grove.cut;
  for (let i = 0; i < trees.length; i++) {
    const t = trees[i], pose = trunkPose(cut, i, tick);
    const x = item.sx + (o.x + t.x) * zoom, y = item.sy + (o.y + t.y) * zoom;
    if (pose.stump) {
      remains(gi, ctx, t, x, y, zoom, pose.logs, pose.logs ? cut.dir : 1);
      if (pose.logs) debris(gi, ctx, cut, tick, x, y, zoom);
      continue;
    }
    const key = t.young ? (t.kind === 'pine' ? 'sapling_pine' : 'sapling_leaf') : 'tree:' + t.model + ':' + (t.frame % pixelTreeFrames(t.model));
    if (!drawPixelSprite(gi, ctx, key, x, y, zoom * t.scale, { flip: !!(t.swaySeed & 4), fine: !t.young,
      angle: pose.angle, shadow: !pose.falling })) return false;
    if (i === cut.remaining - 1) debris(gi, ctx, cut, tick, x, y, zoom);
  }
  return true;
}
