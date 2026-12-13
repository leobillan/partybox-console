import { JblLink, PATTERNS } from './jbl.js';
import { SerialLink, encodeFrame } from './serial.js';
import { AudioEngine } from './audio.js';
import { Effects, hex2rgb } from './effects.js';

const $ = (id) => document.getElementById(id);
const logEl = $('log');
function log(msg, cls = '') {
  const t = new Date().toLocaleTimeString();
  logEl.textContent += `[${t}] ${msg}\n`;
  if (logEl.textContent.length > 20000) logEl.textContent = logEl.textContent.slice(-12000);
  logEl.scrollTop = logEl.scrollHeight;
}

const fx = new Effects();
const audio = new AudioEngine();
const dbgEl = $('dbg');
const hx = (u) => [...u].map((b) => b.toString(16).padStart(2, '0')).join(' ').toUpperCase();
function dbg(dir, bytes, tag) {
  const t = new Date().toISOString().slice(11, 23);
  const span = document.createElement('div'); span.className = dir;
  span.textContent = `${t} ${dir === 'tx' ? '→' : '←'} ${hx(bytes)}  ${tag ? '(' + tag + ')' : ''}`;
  dbgEl.append(span); while (dbgEl.childElementCount > 400) dbgEl.firstChild.remove();
  dbgEl.scrollTop = dbgEl.scrollHeight;
}
const jbl = new JblLink({ onFrame: dbg, onLog: log, onStatus: (s, n) => chip('jbl', s, n, 'JBL') });
const ser = new SerialLink({ onLog: log, onStatus: (s, n) => chip('ser', s, n, 'Serial') });

function chip(k, s, n, label) {
  const c = $(k + 'Chip');
  c.className = 'chip ' + (s === 'connected' ? 'on' : s === 'connecting' ? 'busy' : '');
  $(k + 'Txt').textContent = s === 'connected' ? `${label} : ${n || 'OK'}` : s === 'connecting' ? `${label} connexion…` : `${label} hors ligne`;
  $(k + 'Btn').textContent = s === 'connected' ? 'Déconnecter' : label === 'JBL' ? 'Connecter JBL (BLE)' : 'Connecter port série';
}

// --- compatibility ---
const problems = [];
if (!isSecureContext) problems.push('Page non sécurisée : Web Bluetooth / Serial exigent HTTPS.');
if (!JblLink.supported()) problems.push('Web Bluetooth indisponible (utilisez Chrome/Edge desktop ou Android).');
if (!SerialLink.supported()) problems.push('Web Serial indisponible (Chrome/Edge desktop uniquement).');
if (problems.length) { $('compat').hidden = false; $('compat').textContent = problems.join(' '); }

// --- connections ---
const guard = (fn) => async () => { try { await fn(); } catch (e) { log(`${e.name}: ${e.message}`, 'err'); chip('jbl', jbl.connected ? 'connected' : 'x', jbl.dev?.name, 'JBL'); } };
$('jblBtn').onclick = guard(async () => { jbl.connected ? await jbl.disconnect() : await jbl.connect(); jbl.connected && applyModeToJbl(); });
$('serBtn').onclick = async () => { try { ser.connected ? await ser.disconnect() : await ser.connect(+$('baud').value); } catch (e) { log(`${e.name}: ${e.message}`, 'err'); } };
$('micBtn').onclick = async () => { try { await audio.start('mic'); log('Micro actif', 'ok'); } catch (e) { log(e.message, 'err'); } };
$('tabBtn').onclick = async () => { try { await audio.start('display'); log('Capture audio onglet/système active', 'ok'); } catch (e) { log(e.message, 'err'); } };
$('stopBtn').onclick = () => { audio.stop(); log('Audio arrêté'); };

// --- controls ---
const bind = (id, fmt, fn) => { const el = $(id); const f = () => { fn(+el.value); $(id.replace(/S$/, 'V')).textContent = fmt(+el.value); }; el.oninput = f; f(); };
bind('thrS', (v) => v + '%', (v) => { fx.threshold = v / 100; $('thr').style.bottom = v + '%'; });
bind('spdS', (v) => v + '°/s', (v) => (fx.rainbowSpeed = v));
bind('pulS', (v) => v + '%', (v) => (fx.bassPulse = v / 100));
bind('hzS', (v) => v + ' Hz', (v) => (fx.strobeHz = v));
bind('holdS', (v) => (v / 1000).toFixed(1) + ' s', (v) => (fx.holdMs = v));
bind('bleS', (v) => v + ' Hz', (v) => jbl.setMaxRate(v));
$('autoStrobe').onchange = (e) => (fx.autoStrobe = e.target.checked);
$('flashCol').oninput = (e) => (fx.flashColor = hex2rgb(e.target.value));
$('solidCol').oninput = (e) => setSolid(hex2rgb(e.target.value));

function applyModeToJbl() {
  if (!jbl.connected) return;
  if (fx.mode === 'rainbow' || fx.mode === 'solid') { jbl.lights(true); jbl.setPattern(8); }   // Custom: Neon ignores streamed RGB
}
function setMode(m) {
  fx.mode = m; fx.blackout = false;
  $('rainbowBtn').classList.toggle('active', m === 'rainbow');
  document.querySelectorAll('#patterns .pad').forEach((p) => p.classList.remove('sel'));
  applyModeToJbl();
}
function setSolid(rgb) { fx.solid = rgb; setMode('solid'); }
$('rainbowBtn').onclick = () => setMode(fx.mode === 'rainbow' ? 'idle' : 'rainbow');
$('offBtn').onclick = () => { setMode('idle'); jbl.setPattern(0); jbl.setColor(0, 0, 0); };
$('freezeBtn').onclick = () => { setSolid(last.rgb.slice()); $('solidCol').value = '#' + last.rgb.map((v) => v.toString(16).padStart(2, '0')).join(''); log('Couleur figée', 'ok'); };

// --- pads ---
function holdPad(el, down, up) {
  const on = (e) => { e.preventDefault(); el.classList.add('hot'); down(); };
  const off = () => { el.classList.remove('hot'); up?.(); };
  el.addEventListener('pointerdown', on); ['pointerup', 'pointerleave', 'pointercancel'].forEach((n) => el.addEventListener(n, off));
}
const mkPad = (parent, label, color) => { const b = document.createElement('button'); b.className = 'pad'; b.textContent = label; b.style.setProperty('--pc', color); $(parent).append(b); return b; };
holdPad(mkPad('pads', 'FLASH BLANC', '#fff'), () => (fx.padFlash = [255, 255, 255]), () => (fx.padFlash = null));
holdPad(mkPad('pads', 'FLASH COULEUR', '#19e3ff'), () => (fx.padFlash = fx.flashColor), () => (fx.padFlash = null));
holdPad(mkPad('pads', 'STROBE (maintenir)', '#ff2a4d'), () => (fx.manualStrobe = true), () => (fx.manualStrobe = false));
const bo = mkPad('pads', 'BLACKOUT', '#444'); bo.onclick = () => { fx.blackout = !fx.blackout; bo.classList.toggle('sel', fx.blackout); };
[['ROUGE', [255, 0, 0]], ['VERT', [0, 255, 0]], ['BLEU', [0, 80, 255]], ['MAGENTA', [255, 0, 200]]].forEach(([n, c]) => {
  const p = mkPad('pads', 'FIGER ' + n, `rgb(${c})`); p.onclick = () => setSolid(c);
});
Object.entries(PATTERNS).forEach(([id, name]) => {
  const p = mkPad('patterns', `${id} ${name}`.toUpperCase(), '#ff7a1a');
  p.onclick = () => {
    fx.mode = 'idle'; fx.blackout = false; $('rainbowBtn').classList.remove('active');
    document.querySelectorAll('#patterns .pad').forEach((x) => x.classList.remove('sel')); p.classList.add('sel');
    jbl.lights(+id !== 0); jbl.setPattern(+id);
  };
});

// --- output loop (setInterval keeps running better than rAF in background) ---
let wasSw = false;
let last = { rgb: [0, 0, 0], dropping: false, strobing: false };
setInterval(() => {
  const now = performance.now();
  audio.update(now);
  last = fx.frame(audio, now);
  const [r, g, b] = last.rgb;
  const active = fx.mode !== 'idle' || last.strobing || fx.padFlash || fx.blackout;
  const swMode = $('strobeMode').value === 'switch';
  if (last.strobing && swMode && last.strobeOn !== null) { jbl.setColor(...fx.flashColor); jbl.lights(last.strobeOn); wasSw = true; }
  else {
    if (wasSw) { jbl.lights(true); wasSw = false; }
    if (active) jbl.setColor(r, g, b);
  }
  if (ser.connected) {
    const q = (x) => Math.round(Math.min(1, x) * 255);
    ser.send(encodeFrame($('fmt').value, { r, g, b, bass: q(audio.bass), mid: q(audio.mid), high: q(audio.high), drop: +last.dropping, kick: +audio.kick }));
  }
}, 33);

// --- UI render @ rAF ---
const cv = $('spec'), c2 = cv.getContext('2d');
let kickUntil = 0;
function draw(now) {
  requestAnimationFrame(draw);
  const W = cv.width, H = cv.height; c2.fillStyle = '#05060a'; c2.fillRect(0, 0, W, H);
  if (audio.running) {
    const N = audio.freq.length, sr = audio.ctx.sampleRate, lo = Math.log10(20), hi = Math.log10(Math.min(20000, sr / 2));
    const xOf = (hz) => ((Math.log10(hz) - lo) / (hi - lo)) * W;
    // band backdrops
    [[30, 150, '#ff3b5c'], [150, 2000, '#27e68a'], [2000, 12000, '#19e3ff']].forEach(([a, b, col]) => { c2.fillStyle = col + '14'; c2.fillRect(xOf(a), 0, xOf(b) - xOf(a), H); });
    const hz = (i) => (i * sr) / 2 / N;
    const bw = (i) => Math.max(1, xOf(hz(i + 1)) - xOf(hz(i)));
    for (let i = 1; i < N; i++) {
      const f = hz(i); if (f < 20 || f > 20000) continue;
      const h = (audio.freq[i] / 255) * H, x = xOf(f);
      c2.fillStyle = f < 150 ? '#ff3b5c' : f < 2000 ? '#27e68a' : '#19e3ff';
      c2.fillRect(x, H - h, bw(i) + 0.5, h);
      c2.fillStyle = '#ffffff88'; c2.fillRect(x, H - (audio.peaks[i] / 255) * H - 1, bw(i) + 0.5, 2);
    }
    // threshold line (applies to bass band)
    c2.strokeStyle = '#fff'; c2.setLineDash([6, 6]); const ty = H - fx.threshold * H;
    c2.beginPath(); c2.moveTo(xOf(30), ty); c2.lineTo(xOf(150), ty); c2.stroke(); c2.setLineDash([]);
    // freq ticks
    c2.fillStyle = '#7c8294'; c2.font = '12px monospace';
    [50, 100, 500, 1000, 5000, 10000].forEach((f) => c2.fillText(f >= 1000 ? f / 1000 + 'k' : f, xOf(f) + 3, H - 4));
  } else { c2.fillStyle = '#7c8294'; c2.font = '16px system-ui'; c2.fillText('Démarrez le micro ou la capture audio onglet/système', 24, H / 2); }
  $('mB').style.height = audio.bass * 100 + '%'; $('mM').style.height = audio.mid * 100 + '%'; $('mH').style.height = audio.high * 100 + '%';
  if (audio.kick) kickUntil = now + 90;
  $('kickLed').classList.toggle('on', now < kickUntil);
  $('dropLed').classList.toggle('on', last.dropping);
  $('bpm').textContent = (audio.bpm || '—') + ' BPM';
  const [r, g, b] = last.rgb; const col = `rgb(${r},${g},${b})`;
  $('fixture').style.background = col; $('fixture').style.setProperty('--glow', col);
  $('rgbTxt').textContent = `RGB ${r} ${g} ${b}` + (last.dropping ? '  ·  DROP' : '');
}
requestAnimationFrame(draw);
log('Prêt. Connectez la JBL (BLE) et/ou un port série, puis lancez une source audio.');

// --- debug panel ---
const seq = (r, g, b) => { jbl.autoCustom = false; jbl.lights(true); jbl.setPattern(8); jbl.lastColor = ''; jbl.loopByte = +$('loopByte').value; jbl.autoCustom = $('autoCustom').checked; jbl.setColor(r, g, b); log(`Test RGB ${r},${g},${b}`); };
$('tWhite').onclick = () => { fx.mode = 'idle'; seq(255, 255, 255); };
$('tR').onclick = () => { fx.mode = 'idle'; seq(255, 0, 0); };
$('tG').onclick = () => { fx.mode = 'idle'; seq(0, 255, 0); };
$('tB').onclick = () => { fx.mode = 'idle'; seq(0, 0, 255); };
$('tOff').onclick = () => { fx.mode = 'idle'; seq(0, 0, 0); };
$('tInfo').onclick = () => jbl.raw('AA 31 00');
$('loopByte').onchange = (e) => { jbl.loopByte = +e.target.value; jbl.lastColor = ''; };
$('autoCustom').onchange = (e) => (jbl.autoCustom = e.target.checked);
$('verbose').onchange = (e) => (jbl.verbose = e.target.checked);
$('rawSend').onclick = () => { try { jbl.raw($('rawHex').value); } catch (e) { log(e.message, 'err'); } };
$('dbgClear').onclick = () => (dbgEl.textContent = '');
setInterval(() => ($('dbgPat').textContent = 'motif ' + (jbl.pattern ?? '?')), 500);
