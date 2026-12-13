/* Pociones Revueltas — efectos y música sintetizados con Web Audio (sin archivos externos). */
(function (root) {
  'use strict';
  const A = { ctx: null, master: null, sfxBus: null, musicBus: null, sfxOn: true, musicOn: true, noiseBuf: null, timer: null, nextBeat: 0, beat: 0 };

  A.init = function () {
    if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume().catch(() => {}); return; }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return;
    try { A.ctx = new AC(); } catch (e) { A.ctx = null; return; }
    const c = A.ctx;
    A.master = c.createGain(); A.master.gain.value = 0.9; A.master.connect(c.destination);
    A.sfxBus = c.createGain(); A.sfxBus.gain.value = A.sfxOn ? 0.55 : 0; A.sfxBus.connect(A.master);
    A.musicBus = c.createGain(); A.musicBus.gain.value = 0; A.musicBus.connect(A.master);
    const len = c.sampleRate * 0.6; A.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = A.noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    A.setMusic(A.musicOn);
  };
  A.setSfx = function (on) { A.sfxOn = on; if (A.sfxBus) A.sfxBus.gain.setTargetAtTime(on ? 0.55 : 0, A.ctx.currentTime, 0.02); };
  A.setMusic = function (on) {
    A.musicOn = on;
    if (!A.ctx) return;
    A.musicBus.gain.setTargetAtTime(on ? 0.16 : 0, A.ctx.currentTime, 0.4);
    if (on && !A.timer) { A.nextBeat = A.ctx.currentTime + 0.1; A.timer = setInterval(schedule, 120); }
    if (!on && A.timer) { clearInterval(A.timer); A.timer = null; }
  };
  A.suspend = function (hidden) {
    if (!A.ctx) return;
    if (hidden) A.ctx.suspend().catch(() => {}); else A.ctx.resume().catch(() => {});
  };

  function tone(type, f0, f1, dur, vol, when = 0, bus) {
    const c = A.ctx; if (!c) return;
    const t = c.currentTime + when;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus || A.sfxBus); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(dur, vol, f0, f1, type = 'bandpass', when = 0, q = 1) {
    const c = A.ctx; if (!c) return;
    const t = c.currentTime + when;
    const s = c.createBufferSource(); s.buffer = A.noiseBuf;
    const fl = c.createBiquadFilter(); fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f0, t);
    if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(A.sfxBus); s.start(t); s.stop(t + dur + 0.05);
  }
  const SCALE = [0, 2, 3, 5, 7, 9, 10, 12, 14, 15, 17, 19];
  const hz = (semi) => 440 * Math.pow(2, (semi - 9) / 12) / 2;

  A.play = function (name, k = 0) {
    if (!A.ctx || !A.sfxOn) return;
    switch (name) {
      case 'pop': { const f = hz(12 + SCALE[Math.min(SCALE.length - 1, k)]) * 2; tone('sine', f, f * 1.5, 0.14, 0.35); tone('triangle', f * 2, f * 2.6, 0.08, 0.12); break; }
      case 'swap': noise(0.12, 0.18, 900, 2400, 'bandpass', 0, 2); break;
      case 'nope': tone('square', 220, 160, 0.1, 0.08); tone('square', 200, 140, 0.1, 0.08, 0.09); break;
      case 'create': [0, 4, 7, 12].forEach((s, i) => tone('triangle', hz(24 + s), hz(24 + s), 0.18, 0.18, i * 0.045)); break;
      case 'zap': tone('sawtooth', 1800, 200, 0.28, 0.12); noise(0.25, 0.15, 3000, 600, 'bandpass', 0, 3); break;
      case 'boom': tone('sine', 140, 40, 0.4, 0.6); noise(0.35, 0.35, 1200, 200, 'lowpass'); break;
      case 'orb': for (let i = 0; i < 8; i++) tone('sine', hz(24 + SCALE[i]), hz(24 + SCALE[i]) * 1.02, 0.25, 0.12, i * 0.035); noise(0.4, 0.1, 6000, 2000, 'highpass'); break;
      case 'web': noise(0.18, 0.25, 4000, 1500, 'bandpass', 0, 1.5); break;
      case 'stone': noise(0.16, 0.4, 700, 200, 'lowpass'); tone('square', 110, 60, 0.08, 0.08); break;
      case 'ice': noise(0.14, 0.3, 5200, 2600, 'highpass', 0, 1); tone('sine', 2637, 3136, 0.09, 0.06); tone('sine', 3520, 3520, 0.12, 0.04, 0.04); break;
      case 'meow': { const c = A.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
        o.type = 'sawtooth'; o.frequency.setValueAtTime(500, t); o.frequency.linearRampToValueAtTime(820, t + 0.12); o.frequency.linearRampToValueAtTime(420, t + 0.42);
        f.type = 'bandpass'; f.Q.value = 4; f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(1600, t + 0.15); f.frequency.linearRampToValueAtTime(700, t + 0.42);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
        o.connect(f); f.connect(g); g.connect(A.sfxBus); o.start(t); o.stop(t + 0.5); break; }
      case 'click': tone('triangle', 900, 700, 0.06, 0.18); break;
      case 'star': tone('sine', hz(31 + k * 4), hz(31 + k * 4), 0.5, 0.3); tone('triangle', hz(43 + k * 4), hz(43 + k * 4), 0.3, 0.1); break;
      case 'coin': tone('square', 988, 988, 0.07, 0.08); tone('square', 1319, 1319, 0.2, 0.08, 0.07); break;
      case 'win': [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone('triangle', hz(19 + s), hz(19 + s), 0.35, 0.2, i * 0.09)); break;
      case 'lose': [7, 5, 3, 0].forEach((s, i) => tone('triangle', hz(12 + s), hz(11 + s), 0.4, 0.18, i * 0.16)); break;
      case 'magic': for (let i = 0; i < 12; i++) tone('sine', hz(19 + SCALE[i]), hz(19 + SCALE[i]), 0.3, 0.1, i * 0.05); break;
      case 'goal': tone('sine', 1320, 1760, 0.12, 0.14); break;
      case 'shuffle': noise(0.5, 0.15, 500, 3000, 'bandpass', 0, 1); break;
      case 'gift': [0, 7, 12, 16, 19].forEach((s2, i) => tone('sine', hz(24 + s2), hz(24 + s2), 0.3, 0.16, i * 0.07)); break;
      case 'booster': tone('triangle', 520, 1040, 0.2, 0.2); break;
      default: break;
    }
  };

  /* Música: acordes suaves y un arpegio en la menor dórico, programados con antelación. */
  const PROG = [[-12, 3, 7, 10], [-7, 5, 8, 12], [-14, 2, 5, 9], [-9, 3, 7, 11]];
  const ARP = [0, 2, 1, 3, 2, 1, 3, 2];
  function schedule() {
    const c = A.ctx; if (!c) return;
    const spb = 0.42;
    while (A.nextBeat < c.currentTime + 0.5) {
      const t = A.nextBeat, bar = Math.floor(A.beat / 8) % PROG.length, ch = PROG[bar], step = A.beat % 8;
      if (step === 0) ch.forEach((s, i) => pad(hz(s + 12), t, spb * 8, i === 0 ? 0.16 : 0.07));
      const n = ch[ARP[step]] + 24 + (step >= 4 && bar % 2 ? 12 : 0);
      pluck(hz(n), t, 0.06 + (step === 0 ? 0.02 : 0));
      A.nextBeat += spb; A.beat++;
    }
  }
  function pad(f, t, dur, vol) {
    const c = A.ctx, o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter();
    o.type = 'triangle'; o2.type = 'sine'; o.frequency.value = f; o2.frequency.value = f * 1.003;
    fl.type = 'lowpass'; fl.frequency.value = 900;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.8); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(fl); o2.connect(fl); fl.connect(g); g.connect(A.musicBus); o.start(t); o2.start(t); o.stop(t + dur + 0.1); o2.stop(t + dur + 0.1);
  }
  function pluck(f, t, vol) {
    const c = A.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(g); g.connect(A.musicBus); o.start(t); o.stop(t + 1);
  }

  root.PR = root.PR || {};
  root.PR.Audio = A;
})(window);
