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
  color: (r, g, b) => frame(0x33, [IDX, 0x36, 0x01, 0x01, 0x32, 0x03, r & 255, g & 255, b & 255]),
  deviceInfo: () => frame(0x11),
  lightInfo: () => frame(0x31),
  volume: (v) => frame(0x43, [IDX, 0x42, 0x01, Math.max(0, Math.min(32, v))]),
};

const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join(' ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class JblLink {
  constructor({ onStatus, onLog }) {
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
          this.log('← ' + hex(new Uint8Array(e.target.value.buffer)), 'rx'));
        await ch.startNotifications();
        break;
      } catch (e) { this.log('notify ' + uuid.slice(-4) + ' : ' + e.message, 'warn'); }
    }
    this.connected = true;
    this.hb = setInterval(() => this._write(Cmd.heartbeat()).catch(() => {}), 5000);
    this.onStatus('connected', this.dev.name);
    this.log('JBL connecté : ' + (this.dev.name || 'speaker'), 'ok');
    await this._write(Cmd.deviceInfo()).catch(() => {});
  }
  async disconnect() {
    if (this.dev?.gatt?.connected) this.dev.gatt.disconnect();
    this._down();
  }
  _down() {
    clearInterval(this.hb); this.connected = false; this.tx = null; this.pending.clear();
    this.onStatus('disconnected'); this.log('JBL déconnecté', 'warn');
  }
  async _write(bytes) {
    if (!this.tx) return;
    if (this.tx.writeValueWithoutResponse) await this.tx.writeValueWithoutResponse(bytes);
    else await this.tx.writeValue(bytes);
  }
  /** Latest-wins queue: stale colour frames are replaced, never piled up. */
  queue(key, bytes) {
    if (!this.connected) return;
    this.pending.set(key, bytes); this._pump();
  }
  setColor(r, g, b) {
    const k = r + ',' + g + ',' + b;
    if (k === this.lastColor) return;
    this.lastColor = k; this.queue('color', Cmd.color(r, g, b));
  }
  setPattern(p) { this.lastColor = ''; this.queue('pattern:' + p, Cmd.pattern(p)); this.log('→ pattern ' + p + ' ' + PATTERNS[p], 'tx'); }
  lights(on) { this.queue('switch', Cmd.lightSwitch(on)); }
  async _pump() {
    if (this.busy) return; this.busy = true;
    try {
      while (this.pending.size && this.connected) {
        const [k, b] = this.pending.entries().next().value;
        this.pending.delete(k);
        await this._write(b);
        await sleep(this.minGap);
      }
    } catch (e) { this.log('BLE write: ' + e.message, 'err'); await sleep(200); }
    finally { this.busy = false; }
  }
}
