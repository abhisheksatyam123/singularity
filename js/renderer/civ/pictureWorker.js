/** Worker thread: draws the art codes of unit pictures (pictureWorkers.js sends the keys). It keeps none of them. */
import { drawFrame } from './pixelPeople.js';

self.onmessage = (e) => {
  const done = [], transfer = [];
  for (const key of e.data) {
    let frame = null, error = null;
    try {
      const f = drawFrame(key);
      if (f) {
        frame = { codes: f.codes, w: f.w, h: f.h, px: f.px, py: f.py, lamps: f.lamps };
        transfer.push(f.codes.buffer);
      }
    } catch (err) { error = String(err?.message || err); }
    done.push({ key, frame, error });
  }
  self.postMessage(done, transfer);
};
