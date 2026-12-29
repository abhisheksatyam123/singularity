// Run in a fresh Bun process. gateFacing and the world share the renderer's one-shot
// manifest loader; both must see the real manifest, regardless of test import order.
import { existsSync, readFileSync } from 'node:fs';

globalThis.fetch = async (src) => new Response(readFileSync(src));
globalThis.Image = class {
  set src(path) {
    this.complete = existsSync(path);
    this.naturalWidth = this.naturalHeight = Number(this.complete);
  }
};
const ps = await import('../../js/renderer/core/paintedSprites.js');
await new Promise((resolve) => ps.onPaintedManifestLoaded(resolve));
const { facingFor } = await import('../../js/renderer/civ/gateFacing.js');
const buildings = {};
for (const id of process.argv.slice(2)) {
  buildings[id] = Array.from({ length: 8 }, (_, age) => ({
    world: ps.getPaintedBuilding(id, age),
    hud: ps.getPaintedBuildingSrc(id, age),
    x: facingFor(id, age, 'x'),
    y: facingFor(id, age, 'y'),
  }));
}
console.log(JSON.stringify(buildings));
