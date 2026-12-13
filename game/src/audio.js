// Synthesised sound for Lantern Guard: short WebAudio blips for footsteps,
// crossbow shots, flame, healing, shadow deaths and the victory arpeggio.
// No audio files ship with the game; everything is generated on first use
// and stays silent until the player interacts, as browsers require.

let ctx = null;
let muted = false;

function ensureCtx() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  return ctx;
}

export function setMuted(value) {
  muted = value;
}

export function isMuted() {
  return muted;
}

function tone(freq, dur, type, gain, slideTo) {
  if (muted) return;
  const ac = ensureCtx();
  if (!ac) return;
  if (ac.state === 'suspended') ac.resume();
  const osc = ac.createOscillator();
  const g = ac.createGain();
  const t = ac.currentTime;
  osc.type = type || 'square';
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  g.gain.setValueAtTime(gain || 0.08, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function noiseBurst(dur, gain, filterFreq) {
  if (muted) return;
  const ac = ensureCtx();
  if (!ac) return;
  if (ac.state === 'suspended') ac.resume();
  const len = Math.floor(ac.sampleRate * dur);
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = filterFreq || 1200;
  const g = ac.createGain();
  const t = ac.currentTime;
  g.gain.setValueAtTime(gain || 0.1, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(g).connect(ac.destination);
  src.start(t);
}

export const sfx = {
  step() {
    tone(180 + Math.random() * 40, 0.05, 'triangle', 0.04);
  },
  select() {
    tone(660, 0.06, 'sine', 0.05);
  },
  bolt() {
    noiseBurst(0.12, 0.12, 3000);
    tone(900, 0.1, 'sawtooth', 0.05, 300);
  },
  flame() {
    noiseBurst(0.3, 0.14, 900);
    tone(220, 0.25, 'sawtooth', 0.05, 90);
  },
  hit() {
    tone(140, 0.12, 'square', 0.09, 70);
    noiseBurst(0.08, 0.08, 800);
  },
  crit() {
    tone(1200, 0.16, 'square', 0.08, 200);
    noiseBurst(0.15, 0.12, 2000);
  },
  miss() {
    tone(500, 0.12, 'sine', 0.05, 900);
  },
  heal() {
    tone(523, 0.12, 'sine', 0.06);
    setTimeout(() => tone(784, 0.18, 'sine', 0.06), 90);
  },
  relight() {
    tone(392, 0.1, 'triangle', 0.07);
    setTimeout(() => tone(659, 0.2, 'triangle', 0.07), 80);
  },
  shadowDie() {
    tone(300, 0.35, 'sawtooth', 0.07, 40);
    noiseBurst(0.25, 0.08, 600);
  },
  guardDown() {
    tone(220, 0.4, 'triangle', 0.09, 55);
  },
  riftSpawn() {
    tone(110, 0.3, 'sine', 0.09, 330);
  },
  victory() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((n, i) => setTimeout(() => tone(n, 0.22, 'triangle', 0.08), i * 120));
  },
  defeat() {
    const notes = [392, 330, 262, 196];
    notes.forEach((n, i) => setTimeout(() => tone(n, 0.25, 'triangle', 0.08), i * 140));
  },
};
