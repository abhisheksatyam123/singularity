/** Worker thread: draws the art codes of unit pictures (pictureWorkers.js sends the keys). */
import { personFrame, frameCodes } from './pixelPeople.js';

self.onmessage = (e) => {
  const done = [], transfer = [];
  for (const key of e.data) {
    let frame = null, error = null;
    try {
      const f = personFrame(key), codes = f && frameCodes(f);
      if (codes) {
        frame = { codes, w: f.w, h: f.h, px: f.px, py: f.py, lamps: f.lamps };
        transfer.push(codes.buffer);
        delete f.codes; // its buffer leaves with the message
      }
    } catch (err) { error = String(err?.message || err); }
    done.push({ key, frame, error });
  }
  self.postMessage(done, transfer);
};
