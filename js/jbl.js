// JBL PartyBox BLE protocol (reverse-engineered by BaggaBruh/jbl-partybox-ha, PROTOCOL.md)
// Frame: AA <cmd> <len> <payload...>   -- NO checksum in the documented protocol.
export const SVC = '65786365-6c70-6f69-6e74-2e636f6d0000';
export const RX = '65786365-6c70-6f69-6e74-2e636f6d0001';
export const TX = '65786365-6c70-6f69-6e74-2e636f6d0002';

export const PATTERNS = {
  0: 'Off', 1: 'Rock', 2: 'Neon', 3: 'Club', 4: 'Flow', 5: 'Ripple', 6: 'Cross',
  7: 'Flash', 8: 'Custom', 9: 'Loop', 10: 'Bounce', 11: 'Trim', 12: 'Switch', 13: 'Freeze',
};

export const frame = (cmd, payload = []) => new Uint8Array([0xaa, cmd, payload.length, ...payload]);
const IDX = 0x00;
export const Cmd = {
  heartbeat: () => frame(0xea),
  lightSwitch: (on) => frame(0x33, [IDX, 0x99, 0x01, on ? 1 : 0]),
  pattern: (p) => frame(0x33, [IDX, 0x31, 0x01, p & 0xff]),
  // token 0x36 (LIGHT_LOOP) value + token 0x32 (LIGHT_COLOR) rgb -- exactly as in protocol.py set_light_color
  color: (r, g, b, loop = 1) => frame(0x33, [IDX, 0x36, 0x01, loop & 255, 0x32, 0x03, r & 255, g & 255, b & 255]),
  deviceInfo: () => frame(0x11),
  lightInfo: () => frame(0x31),
  volume: (v) => frame(0x43, [IDX, 0x42, 0x01, Math.max(0, Math.min(32, v))]),
};

const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join(' ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class JblLink {
  constructor({ onStatus, onLog, onFrame }) {
    this.onFrame = onFrame || (() => {}); this.pattern = null; this.loopByte = 1; this.verbose = false; this.autoCustom = true;
    this.onStatus = onStatus || (() => {});
    this.log = onLog || (() => {});
    this.dev = null; this.tx = null; this.hb = null;
    this.pending = new Map(); this.busy = false;
    this.minGap = 90; this.lastColor = ''; this.connected = false;
  }
  static supported() { return 'bluetooth' in navigator; }
  setMaxRate(hz) { this.minGap = Math.round(1000 / hz); }

  async connect() {
    this.dev = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [SVC],
    });
    this.dev.addEventListener('gattserverdisconnected', () => this._down());
    this.onStatus('connecting', this.dev.name);
    const server = await this.dev.gatt.connect();
    const svc = await server.getPrimaryService(SVC);
    this.tx = await svc.getCharacteristic(TX);
    // Notifications: RX on most models, TX on Pro/Ultimate.
    for (const uuid of [RX, TX]) {
      try {
        const ch = uuid === TX ? this.tx : await svc.getCharacteristic(uuid);
        ch.addEventListener('characteristicvaluechanged', (e) =>
          this.onFrame('rx', new Uint8Array(e.target.value.buffer.slice(0)), uuid.slice(-4)));
        await ch.startNotifications();
        break;
      } catch (e) { this.log('notify ' + uuid.slice(-4) + ' : ' + e.message, 'warn'); }
    }
    this.connected = true;
    this.hb = setInterval(() => this._write(Cmd.heartbeat(), 'hb').catch(() => {}), 5000);
    this.onStatus('connected', this.dev.name);
    this.log('JBL connecté : ' + (this.dev.name || 'speaker'), 'ok');
    await this._write(Cmd.deviceInfo()).catch(() => {});
    await this._write(Cmd.lightInfo()).catch(() => {});
  }
  async disconnect() {
    if (this.dev?.gatt?.connected) this.dev.gatt.disconnect();
    this._down();
  }
  _down() {
    clearInterval(this.hb); this.connected = false; this.pattern = null; this._sw = undefined; this.tx = null; this.pending.clear();
    this.onStatus('disconnected'); this.log('JBL déconnecté', 'warn');
  }
  async _write(bytes, tag = 'cmd') {
    if (!this.tx) return;
    if (this.verbose || (tag !== 'stream' && tag !== 'hb')) this.onFrame('tx', bytes, tag);
    if (this.tx.writeValueWithoutResponse) await this.tx.writeValueWithoutResponse(bytes);
    else await this.tx.writeValue(bytes);
  }
  /** Latest-wins queue: stale colour frames are replaced, never piled up. */
  queue(key, bytes, tag = 'cmd') {
    if (!this.connected) return;
    this.pending.set(key, { bytes, tag }); this._pump();
  }
  /** Streamed colours need pattern Custom (8): Neon & co. ignore them, so switch automatically. */
  setColor(r, g, b) {
    if (this.autoCustom && this.pattern !== 8) this.setPattern(8);
    const k = r + ',' + g + ',' + b + ',' + this.loopByte;
    if (k === this.lastColor) return;
    this.lastColor = k; this.queue('color', Cmd.color(r, g, b, this.loopByte), 'stream');
  }
  setPattern(p) { this.pattern = p; this.lastColor = ''; this.queue('pattern:' + p, Cmd.pattern(p)); }
  lights(on) { if (on === this._sw) return; this._sw = on; this.queue('switch', Cmd.lightSwitch(on)); }
  raw(hexStr) {
    const b = new Uint8Array(hexStr.trim().split(/[\s,]+/).filter(Boolean).map((x) => parseInt(x, 16)));
    if (!b.length || [...b].some(Number.isNaN)) throw new Error('hex invalide');
    this.pattern = null; this._sw = undefined; this.lastColor = '';
    this.queue('raw' + performance.now(), b, 'raw');
  }
  async _pump() {
    if (this.busy) return; this.busy = true;
    try {
      while (this.pending.size && this.connected) {
        const [k, it] = this.pending.entries().next().value;
        this.pending.delete(k);
        await this._write(it.bytes, it.tag);
        await sleep(this.minGap);
      }
    } catch (e) { this.log('BLE write: ' + e.message, 'err'); await sleep(200); }
    finally { this.busy = false; }
  }
}
