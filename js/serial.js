// Web Serial link to any ESP32 / Arduino. Chrome/Edge desktop only, HTTPS required.
export class SerialLink {
  constructor({ onStatus, onLog }) {
    this.onStatus = onStatus || (() => {}); this.log = onLog || (() => {});
    this.port = null; this.writer = null; this.reader = null; this.busy = false; this.connected = false;
    this.enc = new TextEncoder();
  }
  static supported() { return 'serial' in navigator; }

  async connect(baudRate) {
    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate });
    this.writer = this.port.writable.getWriter();
    this.connected = true;
    const i = this.port.getInfo();
    const id = i.usbVendorId ? `VID ${i.usbVendorId.toString(16)}:${(i.usbProductId || 0).toString(16)}` : 'port série';
    this.onStatus('connected', `${id} @ ${baudRate}`);
    this.log(`Serial ouvert (${id}, ${baudRate} bauds)`, 'ok');
    this._readLoop();
  }
  async _readLoop() {
    const dec = new TextDecoderStream();
    this.port.readable.pipeTo(dec.writable).catch(() => {});
    this.reader = dec.readable.getReader();
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        buf += value; let n;
        while ((n = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, n).trim(); buf = buf.slice(n + 1); if (l) this.log('← ' + l, 'rx'); }
      }
    } catch { /* closed */ }
  }
  async disconnect() {
    this.connected = false;
    try { await this.reader?.cancel(); } catch {}
    try { this.writer?.releaseLock(); } catch {}
    try { await this.port?.close(); } catch {}
    this.port = this.writer = null;
    this.onStatus('disconnected'); this.log('Serial fermé', 'warn');
  }
  /** Drops a frame if the previous write is still in flight (keeps latency low). */
  async send(data) {
    if (!this.connected || this.busy) return;
    this.busy = true;
    try { await this.writer.write(typeof data === 'string' ? this.enc.encode(data) : data); }
    catch (e) { this.log('Serial: ' + e.message, 'err'); this.disconnect(); }
    finally { this.busy = false; }
  }
}

/** f = {r,g,b,bass,mid,high (0-255), drop (0/1), kick (0/1)} */
export function encodeFrame(fmt, f) {
  if (fmt === 'csv') return `${f.r},${f.g},${f.b},${f.bass},${f.mid},${f.high},${f.drop},${f.kick}\n`;
  if (fmt === 'binary') return new Uint8Array([0xaa, 0x4c, 0x08, f.r, f.g, f.b, f.bass, f.mid, f.high, f.drop | (f.kick << 1), 0]);
  return JSON.stringify(f) + '\n';
}
