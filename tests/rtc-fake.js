/**
 * RTCPeerConnection in memory. `opts.carry(channel, deliver)` may delay a message; it must keep the order per channel.
 */
export function createFakeRtcWorld(opts = {}) {
  const created = [];
  const byLocalSdp = new Map();
  let seq = 0;

  class FakeChannel {
    constructor(label, options = {}) {
      this.label = label;
      this.ordered = options.ordered !== false;
      this.binaryType = 'arraybuffer';
      this.readyState = 'connecting';
      this.bufferedAmount = 0;
      this.bufferedAmountLowThreshold = 0;
      this.peer = null;
      this.onopen = null;
      this.onclose = null;
      this.onerror = null;
      this.onmessage = null;
      this.onbufferedamountlow = null;
      this.sent = [];
      this.closed = false;
      this.stall = false;
    }
    send(data) {
      if (this.readyState !== 'open') throw new Error('channel not open');
      this.sent.push(data);
      if (this.stall) {
        const size = typeof data === 'string' ? data.length : (data.byteLength || 0);
        this.bufferedAmount += size;
        return;
      }
      const peer = this.peer;
      const deliver = () => {
        if (peer && peer.readyState === 'open') peer.onmessage?.({ data });
      };
      if (opts.carry) opts.carry(this, deliver);
      else deliver();
    }
    drain(to = 0) {
      this.bufferedAmount = Math.min(this.bufferedAmount, to);
      if (this.bufferedAmount <= this.bufferedAmountLowThreshold) {
        this.onbufferedamountlow?.();
      }
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.readyState = 'closed';
      this.onclose?.();
      const peer = this.peer;
      if (peer && !peer.closed) {
        peer.closed = true;
        peer.readyState = 'closed';
        peer.onclose?.();
      }
    }
  }

  class FakePC {
    constructor(config = {}) {
      this.id = ++seq;
      this.config = config;
      this.iceGatheringState = 'complete';
      this.connectionState = 'new';
      this.localDescription = null;
      this.remoteDescription = null;
      this.ondatachannel = null;
      this.onconnectionstatechange = null;
      this.channels = new Map();
      this.closed = false;
      this._listeners = new Map();
      this._remotePc = null;
      created.push(this);
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    createDataChannel(label, options) {
      const ch = new FakeChannel(label, options);
      this.channels.set(label, ch);
      return ch;
    }
    async createOffer() {
      return { type: 'offer', sdp: 'v=0\r\no=- ' + this.id + ' 1 IN IP4 127.0.0.1\r\ns=host-' + this.id + '\r\nt=0 0\r\n' };
    }
    async createAnswer() {
      return { type: 'answer', sdp: 'v=0\r\no=- ' + this.id + ' 2 IN IP4 127.0.0.1\r\ns=guest-' + this.id + '\r\nt=0 0\r\n' };
    }
    async setLocalDescription(desc) {
      this.localDescription = desc;
      byLocalSdp.set(desc.sdp, this);
    }
    async setRemoteDescription(desc) {
      if (opts.failSetRemoteDescription?.(this, desc)) {
        throw new Error('simulated setRemoteDescription failure');
      }
      this.remoteDescription = desc;
      const other = byLocalSdp.get(desc.sdp);
      if (desc.type === 'offer' && other) {
        this._remotePc = other;
        other._remotePc = this;
      }
      if (desc.type === 'answer' && other && other._remotePc === this) {
        // Connect data channels symmetrically like a real WebRTC handshake.
        for (const [label, hostCh] of this.channels.entries()) {
          const guestCh = new FakeChannel(label, { ordered: hostCh.ordered });
          hostCh.peer = guestCh;
          guestCh.peer = hostCh;
          other.channels.set(label, guestCh);
          other.ondatachannel?.({ channel: guestCh });
        }
        this.connectionState = 'connected';
        other.connectionState = 'connected';
        this.onconnectionstatechange?.();
        other.onconnectionstatechange?.();
        for (const hostCh of this.channels.values()) {
          const guestCh = hostCh.peer;
          hostCh.readyState = 'open';
          guestCh.readyState = 'open';
          hostCh.onopen?.();
          guestCh.onopen?.();
        }
      }
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.connectionState = 'closed';
      for (const ch of this.channels.values()) {
        if (!ch.closed) {
          ch.closed = true;
          ch.readyState = 'closed';
        }
      }
    }
  }

  return { FakePC, FakeChannel, created, byLocalSdp };
}
