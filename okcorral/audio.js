/** Procedural sundown ambience for the O.K. Corral scene. */

export function createAmbience() {
  let ctx = null;
  let master = null;
  let muted = false;
  let started = false;
  let windGain = null;
  let nextWhinny = 8;
  let nextCreak = 3;
  let nextPiano = 2.5;
  let t = 0;

  function noiseBuffer(seconds = 2) {
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.96 + white * 0.04;
      data[i] = last;
    }
    return buffer;
  }

  function start() {
    if (started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.55;
    master.connect(ctx.destination);

    // Desert wind
    const wind = ctx.createBufferSource();
    wind.buffer = noiseBuffer(3);
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.6;
    windGain = ctx.createGain();
    windGain.gain.value = 0.22;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    wind.start();

    // Low air
    const air = ctx.createBufferSource();
    air.buffer = noiseBuffer(4);
    air.loop = true;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = "lowpass";
    airFilter.frequency.value = 180;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.12;
    air.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(master);
    air.start();

    started = true;
    if (ctx.state === "suspended") ctx.resume();
  }

  function envGain(peak, attack, hold, release) {
    const g = ctx.createGain();
    const now = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peak, now + attack);
    g.gain.setValueAtTime(peak, now + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, now + attack + hold + release);
    g.connect(master);
    return g;
  }

  function whinny() {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(310, now + 0.55);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.95);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 900;
    filter.Q.value = 2.4;
    const g = envGain(0.07, 0.05, 0.35, 0.55);
    osc.connect(filter);
    filter.connect(g);
    osc.start(now);
    osc.stop(now + 1.05);

    const osc2 = ctx.createOscillator();
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(210, now);
    osc2.frequency.exponentialRampToValueAtTime(160, now + 0.9);
    const g2 = envGain(0.04, 0.08, 0.3, 0.5);
    osc2.connect(g2);
    osc2.start(now);
    osc2.stop(now + 1.0);
  }

  function creak() {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(0.6);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.45);
    filter.Q.value = 6;
    const g = envGain(0.05, 0.04, 0.12, 0.35);
    src.connect(filter);
    filter.connect(g);
    src.start(now);
    src.stop(now + 0.55);
  }

  function pianoNote(freq, when, dur = 1.6) {
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = freq;
    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.value = freq * 2.01;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 1400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(0.045, when + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(g);
    g.connect(master);
    osc.start(when);
    osc2.start(when);
    osc.stop(when + dur + 0.05);
    osc2.stop(when + dur + 0.05);
  }

  function pianoPhrase() {
    if (!ctx || muted) return;
    // Sparse, distant saloon figure in a minor pentatonic color.
    const notes = [196.0, 233.08, 261.63, 293.66, 349.23, 392.0];
    const now = ctx.currentTime + 0.05;
    const count = 3 + Math.floor(Math.random() * 3);
    let t0 = now;
    for (let i = 0; i < count; i++) {
      const n = notes[Math.floor(Math.random() * notes.length)];
      pianoNote(n, t0, 1.4 + Math.random());
      if (Math.random() > 0.55) pianoNote(n * 1.5, t0 + 0.02, 1.2);
      t0 += 0.38 + Math.random() * 0.45;
    }
  }

  function update(dt) {
    if (!started || !ctx) return;
    t += dt;
    if (windGain) {
      windGain.gain.value = 0.16 + Math.sin(t * 0.17) * 0.05 + Math.sin(t * 0.41) * 0.03;
    }
    nextWhinny -= dt;
    nextCreak -= dt;
    nextPiano -= dt;
    if (nextWhinny <= 0) {
      whinny();
      nextWhinny = 11 + Math.random() * 14;
    }
    if (nextCreak <= 0) {
      creak();
      nextCreak = 4 + Math.random() * 7;
    }
    if (nextPiano <= 0) {
      pianoPhrase();
      nextPiano = 7 + Math.random() * 9;
    }
  }

  function setMuted(value) {
    muted = value;
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.55, ctx.currentTime, 0.05);
  }

  function isMuted() {
    return muted;
  }

  return { start, update, setMuted, isMuted, get started() { return started; } };
}
