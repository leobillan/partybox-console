// Lighting effects engine: rainbow / manual / auto-strobe drop / live pads
export function hsv2rgb(h, s, v) {
  h = ((h % 360) + 360) % 360 / 60; const c = v * s, x = c * (1 - Math.abs((h % 2) - 1)), m = v - c;
  const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h) % 6];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
export const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

export class Effects {
  constructor() {
    this.mode = 'idle';            // idle | rainbow | solid
    this.solid = [255, 255, 255];
    this.rainbowSpeed = 60;        // deg/s
    this.bassPulse = 0.5;          // brightness reacting to bass
    this.autoStrobe = true;
    this.threshold = 0.75;         // drop threshold on bass level (0..1)
    this.holdMs = 1500;            // strobe duration after last over-threshold frame
    this.strobeHz = 8;
    this.flashColor = [255, 255, 255];
    this.manualStrobe = false;     // pad held
    this.padFlash = null;          // [r,g,b] while pad held
    this.blackout = false;
    this.dropUntil = 0; this.dropping = false; this._t0 = performance.now();
  }
  /** returns {rgb:[r,g,b], dropping, strobing} */
  frame(a, now) {
    const t = (now - this._t0) / 1000;
    if (this.autoStrobe && a.running && a.bass >= this.threshold) this.dropUntil = now + this.holdMs;
    this.dropping = this.autoStrobe && now < this.dropUntil;
    const strobing = this.dropping || this.manualStrobe;
    let rgb;
    if (this.blackout) rgb = [0, 0, 0];
    else if (this.padFlash) rgb = this.padFlash;
    else if (strobing) {
      const on = Math.floor(now / 1000 * this.strobeHz * 2) % 2 === 0;
      rgb = on ? this.flashColor : [0, 0, 0];
    } else if (this.mode === 'rainbow') {
      const hue = t * this.rainbowSpeed;
      const v = 1 - this.bassPulse + this.bassPulse * Math.min(1, a.bass * 1.6);
      rgb = hsv2rgb(hue, 1, Math.max(0.15, v));
    } else if (this.mode === 'solid') rgb = this.solid;
    else rgb = [0, 0, 0];
    const strobeOn = strobing && !this.blackout && !this.padFlash ? Math.floor(now / 1000 * this.strobeHz * 2) % 2 === 0 : null;
    return { rgb, dropping: this.dropping, strobing, strobeOn };
  }
}
