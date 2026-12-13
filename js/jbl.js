// JBL / Harman BLE link: GATT scanner + sniffer + pluggable command drivers.
// Known driver "aa" = BaggaBruh/jbl-partybox-ha protocol (AA <cmd> <len> <payload>, no checksum).
// Driver "tpl" = user-defined templates (text/JSON/hex) for a format discovered with the sniffer (e.g. JBL One).
export const BASE = '65786365-6c70-6f69-6e74-2e636f6d'; // "excelpoint.com"
export const SVC = BASE + '0000';
export const RX = BASE + '0001';
export const TX = BASE + '0002';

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
  color: (r, g, b, loop = 1) => frame(0x33, [IDX, 0x36, 0x01, loop & 255, 0x32, 0x03, r & 255, g & 255, b & 255]),
  deviceInfo: () => frame(0x11),
  lightInfo: () => frame(0x31),
};

// ---------- helpers ----------
export const toHex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join(' ').toUpperCase();
export const toAscii = (u8) => [...u8].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '·')).join('');
export function parseHex(str) {
  const b = new Uint8Array(str.trim().replace(/0x/gi, '').split(/[\s,:]+/).filter(Boolean).map((x) => parseInt(x, 16)));
  if (!b.length || [...b].some(Number.isNaN)) throw new Error('hex invalide');
  return b;
}
export const u8 = (dv) => new Uint8Array(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const h4 = (n) => n.toString(16).padStart(4, '0');

/** Web Bluetooth can only reach services declared BEFORE connecting, so declare as many as possible. */
export function allServices(extra = []) {
  const s = new Set();
  for (let i = 0x1800; i <= 0x18ff; i++) s.add(h4(i));      // SIG assigned services
  for (let i = 0xfd00; i <= 0xfeff; i++) s.add(h4(i));      // 16-bit member/vendor UUIDs (Harman fddf/dffd/fc69 family)
  ['fc69', 'dffd', 'fddf', 'ffe0', 'fff0', 'ffd0', 'ae00', 'ae30', 'fe59'].forEach((x) => s.add(x));
  for (let i = 0; i <= 0xff; i++) s.add(BASE + h4(i));       // Harman "excelpoint" family
  for (let i = 0x0af0; i <= 0x0aff; i++) s.add(BASE + h4(i));
  [ // common vendor UART / OTA services
    '6e400001-b5a3-f393-e0a9-e50e24dcca9e', '0000fee7-0000-1000-8000-00805f9b34fb',
    '00010203-0405-0607-0809-0a0b0c0d1912', '0000ffe0-0000-1000-8000-00805f9b34fb',
    '8d53dc1d-1db7-4cd3-868b-8a527460aa84', '0000fe59-0000-1000-8000-00805f9b34fb',
  ].forEach((x) => s.add(x));
  try { JSON.parse(localStorage.getItem('gattSeen') || '[]').forEach((x) => s.add(x)); } catch {}
  extra.forEach((x) => s.add(x));
  return [...s].map((x) => (/^[0-9a-f]{4}$/.test(x) ? parseInt(x, 16) : x));
}

export class JblLink {
  constructor({ onStatus, onLog, onFrame, onTree }) {
    this.onStatus = onStatus || (() => {}); this.log = onLog || (() => {});
    this.onFrame = onFrame || (() => {}); this.onTree = onTree || (() => {});
    this.dev = null; this.tx = null; this.hb = null; this.chars = [];
    this.pending = new Map(); this.busy = false; this.minGap = 90; this.lastColor = '';
    this.connected = false; this.pattern = null; this.loopByte = 1; this.verbose = false; this.autoCustom = true;
    this.driver = 'aa';                        // 'aa' | 'tpl'
    this.tpl = { charId: '', mode: 'text', color: '', pattern: '', sw: '', withResponse: false };
    this.extraUuids = []; this.subAll = false;
  }
  static supported() { return 'bluetooth' in navigator; }
  setMaxRate(hz) { this.minGap = Math.round(1000 / hz); }

  async connect() {
    this.dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: allServices(this.extraUuids) });
    this.dev.addEventListener('gattserverdisconnected', () => this._down());
    this.onStatus('connecting', this.dev.name);
    const server = await this.dev.gatt.connect();
    this.connected = true;
    await this.scan(server);
    // AA write characteristic: …0002 normally; Club 120 here exposes …0081 (notify) / …0082 (write)
    const w = (c) => c.uuid.startsWith(BASE) && (c.props.includes('write') || c.props.includes('writeWithoutResponse'));
    const aa = this.chars.find((c) => c.uuid === TX) || this.chars.find((c) => c.uuid === BASE + '0082') || this.chars.find(w);
    if (aa) {
      this.tx = aa.ch; this.driver = 'aa';
      this.hb = setInterval(() => this._write(Cmd.heartbeat(), 'hb').catch(() => {}), 5000);
      await this._write(Cmd.deviceInfo()).catch(() => {});
      await this._write(Cmd.lightInfo()).catch(() => {});
    } else {
      this.log('Service Harman AA (…0002) absent : mode sniffer. Définissez un format dans « Driver ».', 'warn');
      this.driver = 'tpl';
    }
    this.onStatus('connected', this.dev.name);
    this.log('JBL connecté : ' + (this.dev.name || 'speaker') + ` — ${this.chars.length} caractéristiques`, 'ok');
  }

  /** Full GATT discovery + subscribe to every notifiable characteristic + read every readable one. */
  async scan(server = this.dev?.gatt) {
    this.chars = [];
    let services = [];
    try { services = await server.getPrimaryServices(); } catch (e) { this.log('getPrimaryServices: ' + e.message, 'warn'); }
    const seen = [];
    for (const s of services) {
      seen.push(s.uuid);
      let cs = [];
      try { cs = await s.getCharacteristics(); } catch (e) { this.log(`chars ${s.uuid}: ${e.message}`, 'warn'); }
      for (const ch of cs) {
        const p = ch.properties;
        const props = ['broadcast', 'read', 'writeWithoutResponse', 'write', 'notify', 'indicate'].filter((k) => p[k]);
        const rec = { id: this.chars.length, svc: s.uuid, uuid: ch.uuid, props, ch };
        this.chars.push(rec);
      }
    }
    try { localStorage.setItem('gattSeen', JSON.stringify([...new Set([...JSON.parse(localStorage.getItem('gattSeen') || '[]'), ...seen])])); } catch {}
    this.onTree(this.chars);
    for (const c of this.chars) {
      const tag = c.uuid.slice(0, 8) + '…' + c.uuid.slice(-4);
      const harman = c.uuid.startsWith(BASE);
      if ((c.props.includes('notify') || c.props.includes('indicate')) && (harman || this.subAll)) {
        await sleep(250);                    // CoreBluetooth dislikes bursts of CCCD writes
        for (let attempt = 0; attempt < 2; attempt++) try {
          c.ch.addEventListener('characteristicvaluechanged', (e) =>
            this.onFrame('rx', u8(e.target.value), tag));
          await c.ch.startNotifications(); c.subscribed = true; break;
        } catch (e) { this.log(`notify ${tag}: ${e.message}${attempt ? '' : ' (retry)'}`, 'warn'); await sleep(600); }
      }
      if (c.props.includes('read')) {
        try { const v = await c.ch.readValue(); this.onFrame('read', u8(v), tag); } catch {}
      }
    }
    this.onTree(this.chars);
  }

  async disconnect() { if (this.dev?.gatt?.connected) this.dev.gatt.disconnect(); this._down(); }
  _down() {
    clearInterval(this.hb); this.connected = false; this.tx = null; this.pending.clear();
    this.pattern = null; this._sw = undefined; this.onStatus('disconnected'); this.log('JBL déconnecté', 'warn');
  }

  async _writeCh(ch, bytes, withResponse = false) {
    if (!ch) return;
    if (!withResponse && ch.writeValueWithoutResponse) await ch.writeValueWithoutResponse(bytes);
    else await ch.writeValue(bytes);
  }
  async _write(bytes, tag = 'cmd', ch = this.tx, withResponse = false) {
    if (!ch) return;
    if (this.verbose || (tag !== 'stream' && tag !== 'hb')) this.onFrame('tx', bytes, tag);
    await this._writeCh(ch, bytes, withResponse);
  }
  /** Sniffer: write bytes on a chosen characteristic id. */
  async writeChar(id, bytes, withResponse) {
    const c = this.chars[id]; if (!c) throw new Error('caractéristique inconnue');
    await this._write(bytes, 'raw ' + c.uuid.slice(-4), c.ch, withResponse);
  }

  // ---------- command layer (driver aware) ----------
  queue(key, bytes, tag = 'cmd', ch = null) {
    if (!this.connected || !bytes) return;
    this.pending.set(key, { bytes, tag, ch }); this._pump();
  }
  _tplBytes(str, r = 0, g = 0, b = 0, p = 0, on = 1) {
    if (!str) return null;
    const hx = (n) => n.toString(16).padStart(2, '0');
    const s = str.replace(/\{r\}/g, r).replace(/\{g\}/g, g).replace(/\{b\}/g, b)
      .replace(/\{R\}/g, hx(r)).replace(/\{G\}/g, hx(g)).replace(/\{B\}/g, hx(b))
      .replace(/\{hex\}/g, hx(r) + hx(g) + hx(b)).replace(/\{p\}/g, p).replace(/\{P\}/g, hx(p)).replace(/\{on\}/g, on).replace(/\{ON\}/g, hx(on));
    return this.tpl.mode === 'hex' ? parseHex(s) : new TextEncoder().encode(s);
  }
  _tplCh() { return this.chars[+this.tpl.charId]?.ch || null; }

  setColor(r, g, b) {
    if (this.driver === 'tpl') {
      const k = [r, g, b].join();
      if (k === this.lastColor) return; this.lastColor = k;
      return this.queue('color', this._tplBytes(this.tpl.color, r, g, b), 'stream', this._tplCh());
    }
    if (this.autoCustom && this.pattern !== 8) this.setPattern(8);   // Neon & co. ignore streamed RGB
    const k = [r, g, b, this.loopByte].join();
    if (k === this.lastColor) return;
    this.lastColor = k; this.queue('color', Cmd.color(r, g, b, this.loopByte), 'stream');
  }
  setPattern(p) {
    this.pattern = p; this.lastColor = '';
    if (this.driver === 'tpl') return this.queue('pattern:' + p, this._tplBytes(this.tpl.pattern, 0, 0, 0, p), 'cmd', this._tplCh());
    this.queue('pattern:' + p, Cmd.pattern(p));
  }
  lights(on) {
    if (on === this._sw) return; this._sw = on;
    if (this.driver === 'tpl') return this.queue('switch', this._tplBytes(this.tpl.sw, 0, 0, 0, 0, on ? 1 : 0), 'cmd', this._tplCh());
    this.queue('switch', Cmd.lightSwitch(on));
  }
  raw(hexStr) {
    this.pattern = null; this._sw = undefined; this.lastColor = '';
    this.queue('raw' + performance.now(), parseHex(hexStr), 'raw');
  }
  async _pump() {
    if (this.busy) return; this.busy = true;
    try {
      while (this.pending.size && this.connected) {
        const [k, it] = this.pending.entries().next().value;
        this.pending.delete(k);
        await this._write(it.bytes, it.tag, it.ch || this.tx, this.tpl.withResponse && this.driver === 'tpl');
        await sleep(this.minGap);
      }
    } catch (e) { this.log('BLE write: ' + e.message, 'err'); await sleep(200); }
    finally { this.busy = false; }
  }
}
