/**
 * Keeps things that can be made again, up to a number of bytes, and forgets the ones not used for longest. There are two
 * shelves: whatever is used moves to the new one, and when that holds half the limit, it becomes the old one and the
 * former old shelf is dropped. So a repeated look-up costs one Map.get, and at least the last half limit stays.
 */
export function createFrameStore({ limit, sizeOf, onDrop = null }) {
  const half = limit / 2;
  let fresh = new Map(), old = new Map(), freshBytes = 0, oldBytes = 0, dropped = 0;

  function keep(key, value) {
    const bytes = sizeOf(value);
    if (freshBytes + bytes > half && fresh.size) {
      const gone = old;
      old = fresh; oldBytes = freshBytes;
      fresh = new Map(); freshBytes = 0;
      dropped += gone.size;
      if (onDrop && gone.size) onDrop(gone.keys());
    }
    fresh.set(key, value);
    freshBytes += bytes;
  }

  return {
    /** The value, now counted as used, or undefined. */
    get(key) {
      const value = fresh.get(key);
      if (value !== undefined) return value;
      const older = old.get(key);
      if (older === undefined) return undefined;
      old.delete(key);
      oldBytes -= sizeOf(older);
      keep(key, older);
      return older;
    },
    /** Whether it is here, without counting as a use. */
    has: (key) => fresh.has(key) || old.has(key),
    /** Add a value that is not here yet. */
    add: keep,
    stats: () => ({ count: fresh.size + old.size, bytes: freshBytes + oldBytes, dropped }),
  };
}
