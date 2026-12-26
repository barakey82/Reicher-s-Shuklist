// Every sound is synthesised, so there is nothing to download and it all works
// offline. iOS and Android only allow audio after a tap: call unlock() from one.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let soundOn = true;
let voiceOn = true;

export function configureAudio(prefs: { sound: boolean; voice: boolean }) {
  soundOn = prefs.sound;
  voiceOn = prefs.voice;
  if (ctx && master) master.gain.setTargetAtTime(soundOn ? 0.55 : 0, ctx.currentTime, 0.02);
  if (!soundOn || !voiceOn) window.speechSynthesis?.cancel();
}

let voiceUnlocked = false;

export function unlockAudio() {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = soundOn ? 0.55 : 0;
      const limiter = ctx.createDynamicsCompressor();
      master.connect(limiter).connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    if (!voiceUnlocked && window.speechSynthesis) {
      const silent = new SpeechSynthesisUtterance(' ');
      silent.volume = 0;
      window.speechSynthesis.speak(silent);
      voiceUnlocked = true;
    }
  } catch {
    // No audio on this device: the app is still fully usable.
  }
}

/** Anything still sounding is cut off when the returned function is called. */
type Stop = () => void;
const active = new Set<Stop>();

export function stopSounds() {
  for (const stop of [...active]) stop();
  window.speechSynthesis?.cancel();
}

function voice(duration: number, build: (c: AudioContext, out: GainNode, t: number) => AudioScheduledSourceNode[]) {
  if (!ctx || !master || !soundOn || ctx.state === 'closed') return;
  const t = ctx.currentTime + 0.02;
  const out = ctx.createGain();
  out.connect(master);
  const sources = build(ctx, out, t);
  const stop = () => {
    active.delete(stop);
    out.disconnect();
    for (const s of sources) {
      try {
        s.stop();
      } catch {
        // already stopped
      }
    }
  };
  active.add(stop);
  for (const s of sources) {
    s.start(t);
    s.stop(t + duration);
  }
  sources[0].onended = stop;
}

function noiseSource(c: AudioContext) {
  const src = c.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  return src;
}

/** Two revs, then the car launches. */
export function playRev() {
  voice(3, (c, out, t) => {
    const revs: [number, number][] = [[0, 42], [0.35, 118], [0.75, 55], [1.1, 165], [1.5, 70], [2.3, 230], [3, 120]];
    const shape = c.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = Math.tanh((i / 128 - 1) * 4);
    shape.curve = curve;
    const low = c.createBiquadFilter();
    low.type = 'lowpass';
    low.Q.value = 3;
    const throb = c.createGain(); // cylinders firing
    throb.gain.value = 0.7;
    const oscs = [1, 1.008, 0.5].map((ratio, i) => {
      const osc = c.createOscillator();
      osc.type = i === 2 ? 'square' : 'sawtooth';
      for (const [at, f] of revs) {
        if (at === 0) osc.frequency.setValueAtTime(f * ratio, t);
        else osc.frequency.linearRampToValueAtTime(f * ratio, t + at);
      }
      const g = c.createGain();
      g.gain.value = 0.35;
      osc.connect(g).connect(shape);
      return osc;
    });
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    lfoGain.gain.value = 0.3;
    for (const [at, f] of revs) {
      if (at === 0) lfo.frequency.setValueAtTime(f / 4, t);
      else lfo.frequency.linearRampToValueAtTime(f / 4, t + at);
      if (at === 0) low.frequency.setValueAtTime(f * 5, t);
      else low.frequency.linearRampToValueAtTime(f * 7, t + at);
    }
    lfo.connect(lfoGain).connect(throb.gain);
    shape.connect(low).connect(throb).connect(out);
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.42, t + 0.15);
    out.gain.setValueAtTime(0.42, t + 2.3);
    out.gain.linearRampToValueAtTime(0, t + 3);
    return [...oscs, lfo];
  });
}

export function playWhoosh() {
  voice(0.8, (c, out, t) => {
    const src = noiseSource(c);
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.4;
    band.frequency.setValueAtTime(250, t);
    band.frequency.exponentialRampToValueAtTime(3800, t + 0.35);
    band.frequency.exponentialRampToValueAtTime(300, t + 0.8);
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.7, t + 0.3);
    out.gain.linearRampToValueAtTime(0, t + 0.8);
    src.connect(band).connect(out);
    return [src];
  });
}

export function playSlam() {
  voice(0.7, (c, out, t) => {
    const boom = c.createOscillator();
    boom.frequency.setValueAtTime(150, t);
    boom.frequency.exponentialRampToValueAtTime(38, t + 0.45);
    const crack = noiseSource(c);
    const crackGain = c.createGain();
    crackGain.gain.setValueAtTime(0.5, t);
    crackGain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    out.gain.setValueAtTime(0.9, t);
    out.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    boom.connect(out);
    crack.connect(crackGain).connect(out);
    return [boom, crack];
  });
}

/** Short rising blip; step 0, 1, 2 climb in pitch. */
export function playBlip(step = 0) {
  voice(0.22, (c, out, t) => {
    const osc = c.createOscillator();
    osc.type = 'triangle';
    const f = 440 * 1.26 ** step;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.12);
    out.gain.setValueAtTime(0.35, t);
    out.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(out);
    return [osc];
  });
}

export function playFanfare() {
  [0, 4, 7, 12].forEach((semi, i) =>
    voice(0.95, (c, out, t) => {
      const osc = c.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 392 * 2 ** (semi / 12);
      const at = t + i * 0.09;
      out.gain.setValueAtTime(0, t);
      out.gain.setValueAtTime(0.22, at);
      out.gain.exponentialRampToValueAtTime(0.001, at + 0.65);
      osc.connect(out);
      return [osc];
    }),
  );
}

/** A motor that keeps running until stopped; `set` takes speed 0 to 1. */
export function startMotor(): { set(speed: number, boost: boolean): void; stop: Stop } {
  let set: ((speed: number, boost: boolean) => void) | null = null;
  const before = new Set(active);
  voice(600, (c, out, t) => {
    const low = c.createBiquadFilter();
    low.type = 'lowpass';
    low.Q.value = 2;
    const oscs = [1, 1.01, 0.5].map((ratio) => {
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      const g = c.createGain();
      g.gain.value = 0.3;
      osc.connect(g).connect(low);
      return { osc, ratio };
    });
    const wind = noiseSource(c);
    const windGain = c.createGain();
    windGain.gain.value = 0;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 900;
    wind.connect(band).connect(windGain).connect(out);
    low.connect(out);
    out.gain.setValueAtTime(0, t);
    set = (speed, boost) => {
      const now = c.currentTime;
      const f = 48 + speed * 150 + (boost ? 22 : 0);
      for (const { osc, ratio } of oscs) osc.frequency.setTargetAtTime(f * ratio, now, 0.06);
      low.frequency.setTargetAtTime(280 + speed * 1500 + (boost ? 700 : 0), now, 0.06);
      out.gain.setTargetAtTime(0.13 + speed * 0.1, now, 0.08);
      windGain.gain.setTargetAtTime(boost ? 0.7 : speed * 0.2, now, 0.08);
    };
    set(0, false);
    return [...oscs.map((o) => o.osc), wind];
  });
  const mine = [...active].filter((s) => !before.has(s));
  return { set: (speed, boost) => set?.(speed, boost), stop: () => mine.forEach((s) => s()) };
}

export function speak(text: string) {
  const synth = window.speechSynthesis;
  if (!synth || !soundOn || !voiceOn || !text) return;
  synth.cancel();
  const line = new SpeechSynthesisUtterance(text);
  line.lang = 'en-US';
  line.voice = synth.getVoices().find((v) => v.lang.startsWith('en') && v.localService) ?? null;
  line.rate = 1.05;
  line.pitch = 0.9;
  synth.speak(line);
}
