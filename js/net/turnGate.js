/**
 * Decides when a browser in a LAN match may run a tick. The host seals ticks: after a seal through tick T no order can
 * be added for a tick <= T. So a tick runs only when it is sealed, with every order for it at hand, in the same order
 * everywhere. Pure: no clock, no network, no game.
 */
export const TURN_LEAD_TICKS = 4;

/** @param {{ epoch: number, tick: number }} start number of the match and its first tick */
export function createTurnGate({ epoch, tick }) {
  let lastSeq = 0;
  let sealedThrough = tick - 1;
  const orders = []; // by seq; their ticks never fall
  const fresh = (msg) => msg.epoch === epoch;

  return {
    epoch,
    /** Take in an order. Returns a text when the stream is broken, else null. */
    order(msg) {
      if (!fresh(msg) || msg.seq <= lastSeq) return null;
      if (msg.seq !== lastSeq + 1) return 'order ' + (lastSeq + 1) + ' is missing';
      if (msg.execTick <= sealedThrough) return 'order ' + msg.seq + ' came after its tick ' + msg.execTick;
      lastSeq = msg.seq;
      orders.push(msg);
      return null;
    },
    /** Take in a seal. Returns a text when orders before it are missing, else null. */
    seal(msg) {
      if (!fresh(msg)) return null;
      if (msg.seq > lastSeq) return 'order ' + (lastSeq + 1) + ' is missing';
      sealedThrough = Math.max(sealedThrough, msg.throughTick);
      return null;
    },
    /** Remove and return the orders to apply before running `now`. */
    take(now) {
      let n = 0;
      while (n < orders.length && orders[n].execTick <= now) n++;
      return orders.splice(0, n);
    },
    /** First tick that must not run yet. */
    limit: () => sealedThrough + 1,
  };
}
