// Web Audio capture + FFT band analysis + kick detection
export class AudioEngine {
  constructor() {
    this.ctx = null; this.analyser = null; this.src = null; this.stream = null;
    this.freq = null; this.wave = null; this.running = false;
    this.bass = 0; this.mid = 0; this.high = 0; this.level = 0;
    this.kick = false; this._avg = 0; this._prev = 0; this._lastKick = 0; this.bpm = 0; this._kicks = [];
    this.peaks = null;
  }
  async start(kind) {
    await this.stop();
    if (kind === 'mic') {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } else {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false } });
      if (!s.getAudioTracks().length) { s.getTracks().forEach((t) => t.stop()); throw new Error("Aucun audio partagé : cochez « Partager l'audio de l'onglet/système »."); }
      s.getVideoTracks().forEach((t) => t.stop());
      this.stream = s;
    }
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    await this.ctx.resume();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 4096;               // ~11 Hz/bin @ 44.1k: precise bass resolution
    this.analyser.smoothingTimeConstant = 0.55;
    this.analyser.minDecibels = -95; this.analyser.maxDecibels = -10;
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.src.connect(this.analyser);            // not connected to destination: no feedback
    this.freq = new Uint8Array(this.analyser.frequencyBinCount);
    this.wave = new Uint8Array(this.analyser.fftSize);
    this.peaks = new Float32Array(this.freq.length);
    this.running = true;
    this.stream.getAudioTracks()[0].addEventListener('ended', () => this.stop());
  }
  async stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    try { await this.ctx?.close(); } catch {}
    this.ctx = this.analyser = this.src = this.stream = null;
    this.bass = this.mid = this.high = this.level = 0; this.kick = false;
  }
  hz2bin(hz) { return Math.min(this.freq.length - 1, Math.round(hz / (this.ctx.sampleRate / 2) * this.freq.length)); }
  _band(a, b) {
    const i0 = this.hz2bin(a), i1 = Math.max(i0 + 1, this.hz2bin(b)); let s = 0;
    for (let i = i0; i < i1; i++) s += this.freq[i];
    return s / (i1 - i0) / 255;
  }
  update(now) {
    if (!this.running) return;
    this.analyser.getByteFrequencyData(this.freq);
    this.analyser.getByteTimeDomainData(this.wave);
    this.bass = this._band(30, 150);
    this.mid = this._band(150, 2000);
    this.high = this._band(2000, 12000);
    this.level = (this.bass * 2 + this.mid + this.high) / 4;
    for (let i = 0; i < this.freq.length; i++) this.peaks[i] = Math.max(this.freq[i], this.peaks[i] - 0.8);
    // Kick: bass energy above its running average AND a sharp positive flux
    this._avg += (this.bass - this._avg) * 0.04;
    const flux = this.bass - this._prev; this._prev = this.bass;
    this.kick = false;
    if (this.bass > this._avg * 1.25 + 0.04 && flux > 0.035 && now - this._lastKick > 180) {
      this.kick = true;
      if (this._lastKick) {
        this._kicks.push(now - this._lastKick); if (this._kicks.length > 12) this._kicks.shift();
        const med = [...this._kicks].sort((a, b) => a - b)[this._kicks.length >> 1];
        let bpm = 60000 / med; while (bpm < 80) bpm *= 2; while (bpm > 180) bpm /= 2; this.bpm = Math.round(bpm);
      }
      this._lastKick = now;
    }
  }
}
