// Four keyboard synthesizers for the wall rack, all synthesized live with Web Audio:
//   MS-1  monophonic, three oscillators into a 24 dB ladder-style filter (the classic 70s mono)
//   JX-6  six-voice poly with one DCO per voice, PWM, sub, high-pass and stereo chorus
//   PX-5  five-voice poly, two oscillators per voice, poly-mod, two envelopes
//   FM-7  eight-voice three-operator FM with algorithms
// Each one is cabled into its own console channel (14 to 17).
(() => {
'use strict';
const S = window.Studio;
S.noteName = n => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'][n % 12] + (Math.floor(n / 12) - 1);
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const expo = (v, a, b) => a * Math.pow(b / a, v);
const tm = v => 0.003 * Math.pow(3000, v);                 // 3 ms .. 9 s
const now = () => S.ctx.currentTime;

// band-limited pulse waves, cached by duty cycle
const waves = new Map();
function pulse(ctx, duty) {
  duty = Math.round(S.clamp(duty, 0.04, 0.5) * 50) / 50;
  if (!waves.has(duty)) {
    const N = 96, re = new Float32Array(N), im = new Float32Array(N);
    for (let n = 1; n < N; n++) re[n] = 2 * Math.sin(n * Math.PI * duty) / (n * Math.PI);
    waves.set(duty, ctx.createPeriodicWave(re, im));
  }
  return waves.get(duty);
}
function setWave(o, w, ctx) {
  if (w === 'pls') o.setPeriodicWave(pulse(ctx, 0.25));
  else if (w === 'npl') o.setPeriodicWave(pulse(ctx, 0.1));
  else o.type = w;
}
// envelopes: 0..1 on an AudioParam, scaled with `peak`
function attack(param, t, a, d, s, peak = 1, from = 0) {
  param.cancelScheduledValues(t);
  param.setValueAtTime(from, t);
  param.linearRampToValueAtTime(peak, t + a);
  param.setTargetAtTime(peak * s, t + a, Math.max(0.001, d / 3.5));
}
function release(param, t, r, to = 0) {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
  else { const v = param.value; param.cancelScheduledValues(t); param.setValueAtTime(v, t); }
  param.setTargetAtTime(to, t, Math.max(0.002, r / 4));
}
const csn = (ctx, v = 0) => { const c = ctx.createConstantSource(); c.offset.value = v; c.start(); return c; };
const gain = (ctx, v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
const lp = (ctx, f, q) => { const b = ctx.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = f; b.Q.value = q; return b; };
const softClip = (() => { const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; c[i] = Math.tanh(x * 1.6) / Math.tanh(1.6); } return c; })();

// ---------------------------------------------------------------- keyboard (shared by all four)
const BLACK = [1, 3, 6, 8, 10];
S.keyboard = ({ lo, hi, onDown, onUp }) => {
  const el = document.createElement('div');
  el.className = 'kbd';
  const keys = new Map();
  let wi = 0;
  for (let n = lo; n <= hi; n++) {
    const k = document.createElement('div'), b = BLACK.includes(n % 12);
    k.className = b ? 'skb' : 'skw';
    k.dataset.n = n;
    if (b) k.style.left = `calc(var(--kw) * ${wi} - var(--bw) / 2)`;
    else { k.style.left = `calc(var(--kw) * ${wi})`; wi++; }
    k.innerHTML = '<em></em>';
    keys.set(n, k); el.appendChild(k);
  }
  el.style.setProperty('--nw', wi);
  const held = new Map();                              // pointerId -> note
  const at = e => { const t = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.skw,.skb'); return t && keys.get(+t.dataset.n) === t ? +t.dataset.n : null; };
  el.addEventListener('pointerdown', e => {
    const t = e.target.closest('.skw,.skb'); if (!t) return;
    e.preventDefault(); el.setPointerCapture(e.pointerId);
    const n = +t.dataset.n; held.set(e.pointerId, n); onDown(n, 0.6 + 0.4 * S.clamp((e.offsetY || 0) / (t.offsetHeight || 1), 0, 1));
  });
  el.addEventListener('pointermove', e => {
    if (!held.has(e.pointerId) || S.gesture) return;
    const n = at(e), o = held.get(e.pointerId);
    if (n == null || n === o) return;
    onUp(o); held.set(e.pointerId, n); onDown(n, 0.8);      // glissando
  });
  const up = e => { if (!held.has(e.pointerId)) return; onUp(held.get(e.pointerId)); held.delete(e.pointerId); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.setOn = (n, on) => keys.get(n)?.classList.toggle('on', on);
  el.key = n => keys.get(n);
  el.label = map => { for (const [n, k] of keys) k.firstChild.textContent = map.get(n) || ''; };
  el.range = [lo, hi];
  return el;
};

// vertical slider (the poly synths use sliders like the originals)
S.slider = ({ value, onChange, label, h = 110 }) => {
  const el = S.h(`<div class="sld" role="slider" tabindex="0" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" style="--h:${h}px"><div class="sslot"></div><div class="scap"></div></div>`);
  const cap = el.querySelector('.scap'); let v = value, sy = 0, sv = 0;
  const draw = () => { cap.style.bottom = `calc(${v} * (100% - 16px))`; el.setAttribute('aria-valuenow', Math.round(v * 100)); };
  const set = (nv, fire = true) => { nv = S.clamp(nv, 0, 1); if (nv === v) return; v = nv; draw(); if (fire) onChange(v); };
  draw();
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); el.setPointerCapture(e.pointerId); el.focus({ preventScroll: true }); sy = e.clientY; sv = v; el.classList.add('drag');
    if (!e.target.closest('.scap')) { const r = el.getBoundingClientRect(); if (r.height > 4) { set(1 - (e.clientY - r.top) / r.height); sv = v; } }
  });
  el.addEventListener('pointermove', e => {
    if (!el.hasPointerCapture(e.pointerId)) return;
    if (S.gesture) { set(sv); return; }
    set(sv + (sy - e.clientY) / (el.getBoundingClientRect().height || h) * (e.shiftKey ? 0.25 : 1));
  });
  const up = () => el.classList.remove('drag');
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('keydown', e => {
    const st = e.shiftKey ? 0.01 : 0.04;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { set(v + st); e.preventDefault(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { set(v - st); e.preventDefault(); }
  });
  el.set = nv => set(nv, false);
  el.restore = () => { if (el.classList.contains('drag')) { set(sv); up(); } };
  return el;
};

// ---------------------------------------------------------------- base class
class Synth extends S.Machine {
  constructor(def, saved) {
    super(def.type, saved);
    this.def = def;
    this.preset = saved?.preset ?? 0;
    this.p = { ...def.base, ...def.presets[0].p, ...(saved?.p || {}) };
    this.voices = new Map(); this.order = [];
    this.stack = [];                                   // mono: held notes, last one sounds
    this.ui = {};
    this.kbBase = this.baseOk(saved?.kbBase) ? saved.kbBase : this.defBase();   // lowest note on the computer keyboard (the A key)
  }
  defBase() { return this.def.mono ? 48 : 60; }
  baseOk(n) { const [lo, hi] = this.def.keys; return Number.isInteger(n) && n >= lo && n <= hi - 12; }
  // move the computer-keyboard range by octaves; returns false at the ends of the keyboard
  setBase(n, quiet) {
    if (!this.baseOk(n)) return false;
    this.kbBase = n; this.drawBase();
    if (!quiet) { S.onSynthBase?.(this); S.saveSoon(); }
    return true;
  }
  drawBase() {
    const [lo, hi] = this.def.keys, b = this.kbBase;
    if (this.octLbl) this.octLbl.textContent = S.noteName(b);
    this.octBtns?.forEach(x => (x.disabled = !this.baseOk(b + 12 * +x.dataset.o)));
    for (let n = lo; n <= hi; n++) this.kbd?.key(n)?.classList.toggle('map', n >= b && n <= b + 17);
  }
  get ctx() { return S.ensureAudio(); }
  noteOn(n, vel = 0.85) {
    const ctx = this.ctx, t = now() + 0.005;
    S.lastNote = performance.now();
    this.kbd?.setOn(n, true);
    if (this.def.mono) return this.def.monoOn(this, n, vel, t);
    if (this.voices.has(n)) { this.voices.get(n).off(t, 0.02); this.voices.delete(n); this.order = this.order.filter(x => x !== n); }
    while (this.order.length >= this.def.poly) { const o = this.order.shift(); this.voices.get(o)?.off(t, 0.015); this.voices.delete(o); this.kbd?.setOn(o, false); }
    const v = this.def.voice(this, ctx, n, vel, t);
    this.voices.set(n, v); this.order.push(n);
  }
  noteOff(n) {
    this.kbd?.setOn(n, false);
    if (!S.ctx) return;
    const t = now() + 0.005;
    if (this.def.mono) return this.def.monoOff(this, n, t);
    const v = this.voices.get(n); if (!v) return;
    v.off(t); this.voices.delete(n); this.order = this.order.filter(x => x !== n);
    S.lastNote = performance.now();
  }
  allOff() { for (const n of [...this.voices.keys(), ...this.stack]) this.noteOff(n); this.stack = []; this.kbd?.querySelectorAll('.on').forEach(k => k.classList.remove('on')); }
  set(key, v) { this.p[key] = v; this.def.live?.(this, key, v); }
  load(i) {
    this.preset = i;
    Object.assign(this.p, this.def.base, this.def.presets[i].p);
    for (const [k, c] of Object.entries(this.ui)) c.set(this.p[k]);
    for (const k of Object.keys(this.p)) this.def.live?.(this, k, this.p[k]);
    this.el?.querySelectorAll('.pre').forEach((b, j) => b.classList.toggle('on', j === i));
    if (this.lcd) this.lcd.textContent = `${String(i + 1).padStart(2, '0')} ${this.def.presets[i].name}`;
    S.saveSoon();
  }
  // controls: <span data-k="key" data-t="knob|sld|sel|sw" data-l="label">
  bind(root) {
    root.querySelectorAll('[data-k]').forEach(ph => {
      const key = ph.dataset.k, t = ph.dataset.t || 'knob', lab = `${this.def.name} ${ph.dataset.l || key}`;
      const ch = v => { this.set(key, v); this.preset = -1; this.el?.querySelectorAll('.pre').forEach(b => b.classList.remove('on')); if (this.lcd) this.lcd.textContent = '-- EDIT'; S.saveSoon(); };
      let c;
      if (t === 'sld') c = S.slider({ value: this.p[key], label: lab, h: +ph.dataset.h || 110, onChange: ch });
      else if (t === 'sel') {
        const opts = ph.dataset.o.split(','), span = Math.min(270, 60 * (opts.length - 1));
        c = S.selector({ positions: opts.map((l, i) => ({ label: l, a: -span / 2 + (opts.length > 1 ? i * span / (opts.length - 1) : 0) })), value: this.p[key], size: +ph.dataset.s || 38, radius: +ph.dataset.r || 36, cls: ph.dataset.c || '', label: lab, onChange: ch });
      } else if (t === 'sw') {
        c = S.h(`<button class="sw" aria-pressed="false" aria-label="${lab}"><i></i></button>`);
        const draw = () => { c.classList.toggle('on', !!this.p[key]); c.setAttribute('aria-pressed', !!this.p[key]); };
        c.onclick = () => { ch(this.p[key] ? 0 : 1); draw(); };
        c.set = () => draw(); draw();
      } else {
        c = S.knob({ cls: ph.dataset.c || '', size: +ph.dataset.s || 40, value: this.p[key], def: this.def.base[key] ?? 0.5, label: lab, onChange: ch });
      }
      this.ui[key] = c;
      ph.replaceWith(c);
    });
  }
  render() {
    const el = this.el = S.h(this.def.html(this));
    this.bind(el);
    const vk = S.knob({ cls: el.dataset.vcls || '', size: 40, value: this.volume, def: 0.75, label: `${this.def.name} Lautstärke`, onChange: v => { this.volume = v; this.applyVol(); S.saveSoon(); } });
    el.querySelector('[data-vol]')?.replaceWith(vk);
    el.querySelectorAll('.pre').forEach((b, i) => { b.onclick = () => this.load(i); b.classList.toggle('on', i === this.preset); });
    this.lcd = el.querySelector('.lcd');
    if (this.lcd) this.lcd.textContent = this.preset >= 0 ? `${String(this.preset + 1).padStart(2, '0')} ${this.def.presets[this.preset].name}` : '-- EDIT';
    const [lo, hi] = this.def.keys;
    this.kbd = S.keyboard({ lo, hi, onDown: (n, v) => this.noteOn(n, v), onUp: n => this.noteOff(n) });
    el.querySelector('[data-kbd]').replaceWith(this.kbd);
    // octave switch for the computer keyboard, left of the keys above the wheels
    const side = S.h(`<div class="kbside"><div class="oct" title="Oktave der Computertastatur"><b>OCTAVE</b><div><button data-o="-1" aria-label="${this.def.name} Oktave runter">◀</button><span></span><button data-o="1" aria-label="${this.def.name} Oktave hoch">▶</button></div></div></div>`);
    const wh = el.querySelector('.pbwheels'); wh.replaceWith(side); side.appendChild(wh);
    this.octLbl = side.querySelector('span'); this.octBtns = [...side.querySelectorAll('button')];
    this.octBtns.forEach(b => (b.onclick = () => this.setBase(this.kbBase + 12 * +b.dataset.o)));
    this.drawBase();
    this.def.onRender?.(this);
    return el;
  }
  serialize() { return { ...this.base(), preset: this.preset, p: this.p, kbBase: this.kbBase }; }
  reset() { this.allOff(); this.volume = 0.75; this.applyVol(); this.load(0); this.setBase(this.defBase(), true); S.onSynthBase?.(this, true); }
  // the voice graph lands here, then the stereo bus (chorus etc.) to the console channel
  bus() {
    if (!this._bus) { this._bus = gain(this.ctx, 1); (this.def.fx ? this.def.fx(this, this._bus) : this._bus).connect(this.out); }
    return this._bus;
  }
}
S.Synth = Synth;

const presetButtons = (def, cls = '') => `<div class="pres ${cls}">${def.presets.map((p, i) => `<button class="pre" title="${p.name}"><b>${i + 1}</b><span>${p.name}</span></button>`).join('')}</div>`;
const K = (k, l, extra = '') => `<div class="kc"><span data-k="${k}" data-l="${l}" ${extra}></span><label>${l}</label></div>`;

// ================================================================ MS-1: monophonic, three oscillators, ladder filter
const RANGES = [-2, -1, 0, 1, 2], WAVES = ['triangle', 'sawtooth', 'square', 'pls'];
const MS1 = {
  type: 'ms1', name: 'MS-1', mono: true, keys: [36, 72],
  base: { o1r: 1, o1w: 1, o2r: 1, o2w: 1, o2f: 0.52, o3r: 0, o3w: 2, o3f: 0.5, m1: 0.8, m2: 0.6, m3: 0.4, nz: 0, cut: 0.42, emp: 0.35, amt: 0.5, fa: 0.05, fd: 0.38, fs: 0.3, la: 0.02, ld: 0.4, ls: 0.85, gl: 0.08, kt: 1 },
  presets: [
    { name: 'FAT BASS', p: { o1r: 1, o1w: 1, o2r: 1, o2w: 1, o2f: 0.515, o3r: 0, o3w: 2, m1: 0.85, m2: 0.7, m3: 0.55, cut: 0.34, emp: 0.32, amt: 0.52, fd: 0.36, fs: 0.18, ld: 0.45, ls: 0.9, gl: 0.04 } },
    { name: 'LEAD', p: { o1r: 2, o1w: 1, o2r: 2, o2w: 1, o2f: 0.53, o3r: 3, o3w: 3, m1: 0.8, m2: 0.75, m3: 0.35, cut: 0.52, emp: 0.48, amt: 0.4, fa: 0.12, fd: 0.5, fs: 0.55, ld: 0.6, ls: 1, gl: 0.3 } },
    { name: 'SUB DRONE', p: { o1r: 0, o1w: 0, o2r: 1, o2w: 0, o2f: 0.5, o3r: 0, o3w: 1, m1: 0.9, m2: 0.5, m3: 0.3, cut: 0.25, emp: 0.15, amt: 0.25, fa: 0.4, fd: 0.7, fs: 0.6, la: 0.25, ld: 0.7, ls: 1, gl: 0.15 } },
    { name: 'WAH PLUCK', p: { o1r: 1, o1w: 3, o2r: 2, o2w: 1, o2f: 0.505, o3r: 1, o3w: 2, m1: 0.8, m2: 0.6, m3: 0, nz: 0.08, cut: 0.2, emp: 0.72, amt: 0.75, fa: 0.05, fd: 0.33, fs: 0.05, ld: 0.36, ls: 0.2, gl: 0 } },
    { name: 'BRASS', p: { o1r: 2, o1w: 1, o2r: 2, o2w: 1, o2f: 0.51, o3r: 1, o3w: 1, m1: 0.8, m2: 0.8, m3: 0.5, cut: 0.3, emp: 0.2, amt: 0.62, fa: 0.3, fd: 0.55, fs: 0.45, la: 0.15, ld: 0.6, ls: 0.95, gl: 0.05 } },
  ],
  graph(s) {
    if (s.ag) return s.ag;
    const ctx = s.ctx, g = s.ag = {};            // the audio graph (s.g is the 3D mount)
    g.osc = [0, 1, 2].map(() => { const o = ctx.createOscillator(); o.start(); return o; });
    g.mix = g.osc.map(() => gain(ctx, 0));
    g.osc.forEach((o, i) => o.connect(g.mix[i]));
    g.noise = ctx.createBufferSource(); g.noise.buffer = S.noiseBuf; g.noise.loop = true; g.noise.start(); g.nz = gain(ctx, 0); g.noise.connect(g.nz);
    g.sum = gain(ctx, 0.45); g.mix.forEach(m => m.connect(g.sum)); g.nz.connect(g.sum);
    g.drive = ctx.createWaveShaper(); g.drive.curve = softClip; g.drive.oversample = '2x';
    g.f1 = lp(ctx, 800, 0.7); g.f2 = lp(ctx, 800, 0.5);
    g.env = csn(ctx, 0); g.envAmt = gain(ctx, 0); g.env.connect(g.envAmt); g.envAmt.connect(g.f1.detune); g.envAmt.connect(g.f2.detune);
    g.vca = gain(ctx, 0);
    g.pitch = csn(ctx, 0); g.osc.forEach(o => g.pitch.connect(o.detune));       // glide: one pitch for all three, in cents from A4
    g.osc.forEach(o => (o.frequency.value = 440));
    g.sum.connect(g.drive); g.drive.connect(g.f1); g.f1.connect(g.f2); g.f2.connect(g.vca); g.vca.connect(s.bus());
    for (const k of Object.keys(s.p)) MS1.live(s, k, s.p[k]);
    return g;
  },
  live(s, k, v) {
    const g = s.ag; if (!g) return;
    const t = now();
    if (/^o\dw$/.test(k)) setWave(g.osc[k[1] - 1], WAVES[v], s.ctx);
    if (/^o\d[rf]$/.test(k)) { const i = k[1] - 1; const semi = i === 0 ? 0 : (s.p[`o${i + 1}f`] - 0.5) * 14; g.osc[i].frequency.setTargetAtTime(440 * Math.pow(2, RANGES[s.p[`o${i + 1}r`]] + semi / 12), t, 0.01); }
    if (/^m\d$/.test(k)) g.mix[k[1] - 1].gain.setTargetAtTime(v * v, t, 0.02);
    if (k === 'nz') g.nz.gain.setTargetAtTime(v * v * 0.8, t, 0.02);
    if (k === 'cut' || k === 'kt') MS1.cutoff(s, t);
    if (k === 'emp') { g.f1.Q.setTargetAtTime(0.6 + v * v * 18, t, 0.02); g.sum.gain.setTargetAtTime(0.45 * (1 - v * 0.35), t, 0.02); }
    if (k === 'amt') g.envAmt.gain.setTargetAtTime(v * 6000, t, 0.02);
  },
  cutoff(s, t) { const n = s.stack.length ? s.stack[s.stack.length - 1] : 60, base = expo(s.p.cut, 40, 16000) * Math.pow(2, (n - 60) / 12 * 0.66); for (const f of [s.ag.f1, s.ag.f2]) f.frequency.setTargetAtTime(Math.min(20000, base), t, 0.005); },
  monoOn(s, n, vel, t) {
    const g = MS1.graph(s), legato = s.stack.length > 0;
    s.stack = s.stack.filter(x => x !== n); s.stack.push(n);
    const cents = (n - 69) * 100, gl = s.p.gl;
    if (legato && gl > 0.01) g.pitch.offset.setTargetAtTime(cents, t, gl * gl * 0.6);
    else { g.pitch.offset.cancelScheduledValues(t); g.pitch.offset.setValueAtTime(cents, t); }
    MS1.cutoff(s, t);
    if (!legato) {
      attack(g.env.offset, t, tm(s.p.fa * 0.8), tm(s.p.fd * 0.85), s.p.fs);
      attack(g.vca.gain, t, tm(s.p.la * 0.8) + 0.003, tm(s.p.ld * 0.85), s.p.ls, 0.55 + vel * 0.25, g.vca.gain.value * 0.3);
    }
  },
  monoOff(s, n, t) {
    const g = s.ag; if (!g) return;
    const was = s.stack[s.stack.length - 1];
    s.stack = s.stack.filter(x => x !== n);
    if (s.stack.length) { if (was === n) { const m = s.stack[s.stack.length - 1]; g.pitch.offset.setTargetAtTime((m - 69) * 100, t, Math.max(0.003, s.p.gl * s.p.gl * 0.6)); MS1.cutoff(s, t); } return; }
    release(g.env.offset, t, tm(s.p.fd * 0.85)); release(g.vca.gain, t, tm(s.p.ld * 0.85));
  },
  html: s => `<div class="machine syn ms1" data-vcls="k-ms">
    <div class="ms-panel">
      <div class="ms-sec"><h4>CONTROLLERS</h4>
        <div class="row">${K('gl', 'GLIDE', 'data-c="k-ms"')}${K('kt', 'KBD', 'data-c="k-ms" data-t="sw"')}</div>
        <div class="row"><div class="kc"><span data-vol></span><label>VOLUME</label></div></div>
      </div>
      <div class="ms-sec osc"><h4>OSCILLATOR BANK</h4>
        ${[1, 2, 3].map(i => `<div class="row">
          <div class="kc"><span data-k="o${i}r" data-t="sel" data-o="32,16,8,4,2" data-c="k-ms" data-s="34" data-r="32" data-l="OSC ${i} RANGE"></span><label>RANGE</label></div>
          ${i > 1 ? `<div class="kc"><span data-k="o${i}f" data-c="k-ms" data-s="40" data-l="OSC ${i} FREQ"></span><label>OSC ${i} FREQ</label></div>` : '<div class="kc tune"><i>OSC 1</i></div>'}
          <div class="kc"><span data-k="o${i}w" data-t="sel" data-o="∧,◿,⊓,▯" data-c="k-ms" data-s="34" data-r="32" data-l="OSC ${i} WAVEFORM"></span><label>WAVEFORM</label></div>
        </div>`).join('')}
      </div>
      <div class="ms-sec mixr"><h4>MIXER</h4>
        <div class="col">${K('m1', 'OSC 1', 'data-c="k-ms" data-s="36"')}${K('m2', 'OSC 2', 'data-c="k-ms" data-s="36"')}${K('m3', 'OSC 3', 'data-c="k-ms" data-s="36"')}</div>
        <div class="col">${K('nz', 'NOISE', 'data-c="k-ms" data-s="36"')}</div>
      </div>
      <div class="ms-sec mod"><h4>MODIFIERS</h4>
        <div class="row">${K('cut', 'CUTOFF', 'data-c="k-ms k-big" data-s="54"')}${K('emp', 'EMPHASIS', 'data-c="k-ms"')}${K('amt', 'CONTOUR', 'data-c="k-ms"')}</div>
        <div class="row">${K('fa', 'ATTACK', 'data-c="k-ms" data-s="34"')}${K('fd', 'DECAY', 'data-c="k-ms" data-s="34"')}${K('fs', 'SUSTAIN', 'data-c="k-ms" data-s="34"')}</div>
        <div class="row lo"><em>LOUDNESS CONTOUR</em>${K('la', 'ATTACK', 'data-c="k-ms" data-s="34"')}${K('ld', 'DECAY', 'data-c="k-ms" data-s="34"')}${K('ls', 'SUSTAIN', 'data-c="k-ms" data-s="34"')}</div>
      </div>
    </div>
    <div class="ms-strip"><b>RETROLAB</b><span>MS-1 Monophonic Synthesizer</span>${presetButtons(MS1, 'ms')}</div>
    <div class="kbwrap"><div class="pbwheels"><i></i><i></i></div><div data-kbd></div></div>
  </div>`,
};

// ================================================================ JX-6: DCO poly with PWM, sub, HPF and chorus
const HPF = [8, 140, 320, 700];
const JX6 = {
  type: 'jx6', name: 'JX-6', poly: 6, keys: [36, 84],
  base: { rate: 0.35, pw: 0.5, pwm: 0.3, saw: 1, pls: 0, sub: 0.3, nz: 0, hpf: 1, cut: 0.55, res: 0.2, env: 0.3, lfoF: 0, A: 0.05, D: 0.5, Ss: 0.6, Rr: 0.4, cho: 1 },
  presets: [
    { name: 'BRIGHT PAD', p: { saw: 1, pls: 1, pwm: 0.45, rate: 0.3, sub: 0.25, cut: 0.6, res: 0.15, env: 0.15, A: 0.45, D: 0.6, Ss: 0.8, Rr: 0.6, cho: 1 } },
    { name: 'STRINGS', p: { saw: 1, pls: 0, sub: 0, cut: 0.5, res: 0.05, env: 0.2, A: 0.55, D: 0.5, Ss: 0.85, Rr: 0.62, hpf: 2, cho: 2 } },
    { name: 'HOUSE CHORD', p: { saw: 1, pls: 1, pw: 0.6, pwm: 0, sub: 0.2, cut: 0.35, res: 0.35, env: 0.45, A: 0.02, D: 0.52, Ss: 0.12, Rr: 0.36, hpf: 1, cho: 1 } },
    { name: 'PWM BASS', p: { saw: 0, pls: 1, pw: 0.7, pwm: 0.35, rate: 0.25, sub: 0.75, cut: 0.32, res: 0.3, env: 0.4, A: 0.01, D: 0.38, Ss: 0.35, Rr: 0.2, hpf: 0, cho: 0 } },
    { name: 'HOOVER-ISH', p: { saw: 1, pls: 1, pw: 0.85, pwm: 0.6, rate: 0.55, sub: 0.6, cut: 0.7, res: 0.1, env: 0.1, A: 0.08, D: 0.6, Ss: 0.9, Rr: 0.45, hpf: 0, cho: 2 } },
  ],
  lfo(s) {
    if (!s.lfoO) { const o = s.lfoO = s.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 2; o.start(); }
    return s.lfoO;
  },
  fx(s, bus) {                                   // stereo chorus: two modulated delays, opposite phase
    const ctx = s.ctx, out = gain(ctx, 1), m = ctx.createChannelMerger(2), dry = gain(ctx, 1), wet = gain(ctx, 0);
    const lfo = ctx.createOscillator(); lfo.type = 'triangle'; lfo.start();
    const mk = (ch, sign) => { const d = ctx.createDelay(0.05); d.delayTime.value = 0.0045; const dep = gain(ctx, 0); lfo.connect(dep); dep.connect(d.delayTime); bus.connect(d); d.connect(m, 0, ch); return { d, dep, sign }; };
    const L = mk(0, 1), R = mk(1, -1);
    const dl = ctx.createChannelMerger(2); bus.connect(dl, 0, 0); bus.connect(dl, 0, 1); dl.connect(dry); dry.connect(out);
    m.connect(wet); wet.connect(out);
    s.chorus = mode => {
      const t = now(), on = mode > 0;
      lfo.frequency.setTargetAtTime(mode === 2 ? 0.83 : 0.51, t, 0.05);
      L.dep.gain.setTargetAtTime(on ? (mode === 2 ? 0.0019 : 0.0012) : 0, t, 0.05);
      R.dep.gain.setTargetAtTime(on ? -(mode === 2 ? 0.0019 : 0.0012) : 0, t, 0.05);
      wet.gain.setTargetAtTime(on ? 0.75 : 0, t, 0.05); dry.gain.setTargetAtTime(on ? 0.75 : 1, t, 0.05);
    };
    s.chorus(s.p.cho);
    return out;
  },
  live(s, k, v) {
    const t = S.ctx ? now() : 0;
    if (k === 'cho') s.chorus?.(v);
    if (k === 'rate' && s.lfoO) s.lfoO.frequency.setTargetAtTime(expo(v, 0.1, 14), t, 0.05);
    for (const vo of s.voices.values()) vo.live?.(k, v, t);
  },
  voice(s, ctx, n, vel, t) {
    const f = mtof(n), p = s.p, lfo = JX6.lfo(s);
    lfo.frequency.setValueAtTime(expo(p.rate, 0.1, 14), t);
    const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = f;
    // pulse = saw minus a delayed copy of itself; the delay sets the width and the LFO sweeps it (PWM)
    const inv = gain(ctx, -1), dly = ctx.createDelay(0.1), pwd = gain(ctx, 0), sawG = gain(ctx, 0), plsG = gain(ctx, 0);
    osc.connect(inv); inv.connect(dly); osc.connect(plsG); dly.connect(plsG); osc.connect(sawG);
    const per = 1 / f, width = () => per * (0.5 - (p.pw) * 0.42);
    dly.delayTime.value = width(); pwd.gain.value = per * p.pwm * 0.2; lfo.connect(pwd); pwd.connect(dly.delayTime);
    const sub = ctx.createOscillator(); sub.type = 'square'; sub.frequency.value = f / 2; const subG = gain(ctx, 0); sub.connect(subG);
    const nz = ctx.createBufferSource(); nz.buffer = S.noiseBuf; nz.loop = true; nz.loopStart = Math.random(); const nzG = gain(ctx, 0); nz.connect(nzG);
    const sum = gain(ctx, 0.3), hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = HPF[p.hpf]; hp.Q.value = 0.6;
    const f1 = lp(ctx, 1000, 0.7), f2 = lp(ctx, 1000, 0.5), vca = gain(ctx, 0);
    for (const x of [sawG, plsG, subG, nzG]) x.connect(sum);
    sum.connect(hp); hp.connect(f1); f1.connect(f2); f2.connect(vca); vca.connect(s.bus());
    const lvl = () => { sawG.gain.value = p.saw ? 1 : 0; plsG.gain.value = p.pls ? 0.9 : 0; subG.gain.value = p.sub * 0.7; nzG.gain.value = p.nz * p.nz * 0.6; };
    lvl();
    const cut0 = expo(p.cut, 50, 15000) * Math.pow(2, (n - 60) / 12 * 0.6);
    for (const fl of [f1, f2]) fl.frequency.value = Math.min(20000, cut0);
    f1.Q.value = 0.6 + p.res * p.res * 16;
    const env = csn(ctx, 0), eAmt = gain(ctx, p.env * 7000); env.connect(eAmt); eAmt.connect(f1.detune); eAmt.connect(f2.detune);
    const lfoF = gain(ctx, p.lfoF * 1800); lfo.connect(lfoF); lfoF.connect(f1.detune); lfoF.connect(f2.detune);
    attack(env.offset, t, tm(p.A * 0.75), tm(p.D * 0.8), p.Ss);
    attack(vca.gain, t, tm(p.A * 0.75) + 0.002, tm(p.D * 0.8), p.Ss, 0.28 + vel * 0.14);
    for (const o of [osc, sub, nz]) o.start(t);
    const cutDet = () => 1200 * Math.log2(Math.min(20000, expo(p.cut, 50, 15000) * Math.pow(2, (n - 60) / 12 * 0.6)) / cut0);
    return {
      live(k, v, tt) {
        if (k === 'cut') for (const fl of [f1, f2]) fl.detune.setTargetAtTime(cutDet(), tt, 0.01);
        if (k === 'res') f1.Q.setTargetAtTime(0.6 + v * v * 16, tt, 0.02);
        if (k === 'env') eAmt.gain.setTargetAtTime(v * 7000, tt, 0.02);
        if (k === 'lfoF') lfoF.gain.setTargetAtTime(v * 1800, tt, 0.02);
        if (k === 'pw') dly.delayTime.setTargetAtTime(width(), tt, 0.01);
        if (k === 'pwm') pwd.gain.setTargetAtTime(per * v * 0.2, tt, 0.02);
        if (k === 'hpf') hp.frequency.setTargetAtTime(HPF[v], tt, 0.02);
        if (['saw', 'pls', 'sub', 'nz'].includes(k)) lvl();
      },
      off(tt, r) {
        const rr = r ?? tm(p.Rr * 0.8);
        release(env.offset, tt, rr); release(vca.gain, tt, rr);
        for (const o of [osc, sub, nz]) o.stop(tt + rr * 1.5 + 0.1);
        osc.onended = () => { lfo.disconnect(pwd); lfo.disconnect(lfoF); env.stop(); };
      },
    };
  },
  html: s => `<div class="machine syn jx6" data-vcls="k-jx">
    <div class="jx-top"><div class="jx-brand"><b>RETROLAB</b><span>JX-6</span><em>Programmable Polyphonic Synthesizer</em></div>${presetButtons(JX6, 'jx')}</div>
    <div class="jx-panel">
      <div class="jx-sec lfo"><h4>LFO</h4><div class="sl">${['rate|RATE'].map(x => x.split('|')).map(([k, l]) => `<div class="sc"><span data-k="${k}" data-t="sld" data-l="LFO ${l}"></span><label>${l}</label></div>`).join('')}</div></div>
      <div class="jx-sec dco"><h4>DCO</h4><div class="sl">
        <div class="sc"><span data-k="pw" data-t="sld" data-l="PW"></span><label>PW</label></div>
        <div class="sc"><span data-k="pwm" data-t="sld" data-l="PWM"></span><label>LFO</label></div>
        <div class="sc sws"><span data-k="pls" data-t="sw" data-l="PULSE"></span><label>⊓</label><span data-k="saw" data-t="sw" data-l="SAW"></span><label>◿</label></div>
        <div class="sc"><span data-k="sub" data-t="sld" data-l="SUB"></span><label>SUB</label></div>
        <div class="sc"><span data-k="nz" data-t="sld" data-l="NOISE"></span><label>NOISE</label></div>
      </div></div>
      <div class="jx-sec hpf"><h4>HPF</h4><div class="kc"><span data-k="hpf" data-t="sel" data-o="0,1,2,3" data-c="k-jx" data-s="34" data-r="30" data-l="HPF"></span><label>FREQ</label></div></div>
      <div class="jx-sec vcf"><h4>VCF</h4><div class="sl">
        <div class="sc"><span data-k="cut" data-t="sld" data-l="FREQ"></span><label>FREQ</label></div>
        <div class="sc"><span data-k="res" data-t="sld" data-l="RES"></span><label>RES</label></div>
        <div class="sc"><span data-k="env" data-t="sld" data-l="ENV"></span><label>ENV</label></div>
        <div class="sc"><span data-k="lfoF" data-t="sld" data-l="LFO"></span><label>LFO</label></div>
      </div></div>
      <div class="jx-sec env"><h4>ENV</h4><div class="sl">
        <div class="sc"><span data-k="A" data-t="sld" data-l="A"></span><label>A</label></div>
        <div class="sc"><span data-k="D" data-t="sld" data-l="D"></span><label>D</label></div>
        <div class="sc"><span data-k="Ss" data-t="sld" data-l="S"></span><label>S</label></div>
        <div class="sc"><span data-k="Rr" data-t="sld" data-l="R"></span><label>R</label></div>
      </div></div>
      <div class="jx-sec cho"><h4>CHORUS</h4><div class="kc"><span data-k="cho" data-t="sel" data-o="OFF,I,II" data-c="k-jx" data-s="34" data-r="30" data-l="CHORUS"></span><label>MODE</label></div><div class="kc"><span data-vol></span><label>VOLUME</label></div></div>
    </div>
    <div class="kbwrap"><div class="pbwheels lever"><i></i></div><div data-kbd></div></div>
  </div>`,
};

// ================================================================ PX-5: two oscillators per voice, poly-mod
const PX5 = {
  type: 'px5', name: 'PX-5', poly: 5, keys: [36, 84],
  base: { aSaw: 1, aPls: 0, aPw: 0.5, aFrq: 0.5, bSaw: 1, bTri: 0, bPls: 0, bFrq: 0.5, bFin: 0.53, mA: 0.8, mB: 0.7, mN: 0, pmE: 0, pmB: 0, cut: 0.45, res: 0.25, fEnv: 0.45, fA: 0.05, fD: 0.45, fS: 0.35, fR: 0.4, aA: 0.03, aD: 0.5, aS: 0.8, aR: 0.4 },
  presets: [
    { name: 'POLY BRASS', p: { aSaw: 1, bSaw: 1, bFin: 0.54, cut: 0.32, res: 0.15, fEnv: 0.55, fA: 0.32, fD: 0.55, fS: 0.5, aA: 0.25, aD: 0.5, aS: 0.9, aR: 0.42 } },
    { name: 'SYNC LEAD', p: { aSaw: 1, aPls: 1, aPw: 0.35, bSaw: 1, bFrq: 0.75, bFin: 0.5, pmE: 0.45, cut: 0.6, res: 0.3, fEnv: 0.35, fA: 0, fD: 0.5, fS: 0.4, aA: 0.02, aS: 1, aR: 0.35 } },
    { name: 'GLASS KEYS', p: { aSaw: 0, aPls: 1, aPw: 0.15, bSaw: 0, bTri: 1, bFrq: 1, bFin: 0.5, mA: 0.6, mB: 0.8, pmB: 0.35, cut: 0.55, res: 0.15, fEnv: 0.3, fA: 0, fD: 0.45, fS: 0.2, aA: 0, aD: 0.6, aS: 0.2, aR: 0.55 } },
    { name: 'WARM PAD', p: { aSaw: 1, bSaw: 1, bTri: 1, bFin: 0.56, mA: 0.7, mB: 0.7, cut: 0.38, res: 0.1, fEnv: 0.25, fA: 0.55, fD: 0.7, fS: 0.6, fR: 0.6, aA: 0.55, aD: 0.6, aS: 0.9, aR: 0.65 } },
    { name: 'CLAV FUNK', p: { aSaw: 0, aPls: 1, aPw: 0.2, bPls: 1, bSaw: 0, bFrq: 1, bFin: 0.505, mA: 0.8, mB: 0.4, cut: 0.4, res: 0.4, fEnv: 0.6, fA: 0, fD: 0.45, fS: 0, aA: 0, aD: 0.6, aS: 0, aR: 0.3 } },
  ],
  live(s, k, v) { const t = S.ctx ? now() : 0; for (const vo of s.voices.values()) vo.live?.(k, v, t); },
  voice(s, ctx, n, vel, t) {
    const p = s.p, f = mtof(n);
    const semi = v => Math.round((v - 0.5) * 24);
    const fa = f * Math.pow(2, semi(p.aFrq) / 12), fb = f * Math.pow(2, (semi(p.bFrq) + (p.bFin - 0.5)) / 12);
    const mk = (type, fr, dest, lvl) => { const o = ctx.createOscillator(); if (type === 'pulse') o.setPeriodicWave(pulse(ctx, 0.5 - p.aPw * 0.44)); else o.type = type; o.frequency.value = fr; const g = gain(ctx, lvl); o.connect(g); g.connect(dest); o.start(t); return o; };
    const sum = gain(ctx, 0.28), oscs = [], aOsc = [];
    const aMix = gain(ctx, p.mA * p.mA), bMix = gain(ctx, p.mB * p.mB); aMix.connect(sum); bMix.connect(sum);
    if (p.aSaw) aOsc.push(mk('sawtooth', fa, aMix, 1));
    if (p.aPls) aOsc.push(mk('pulse', fa, aMix, 1));
    if (!aOsc.length) aOsc.push(mk('sawtooth', fa, aMix, 0));
    if (p.bSaw) oscs.push(mk('sawtooth', fb, bMix, 1));
    if (p.bTri) oscs.push(mk('triangle', fb, bMix, 1.3));
    if (p.bPls) oscs.push(mk('pulse', fb, bMix, 1));
    const bMod = mk('triangle', fb, gain(ctx, 0), 0);       // osc B as poly-mod source (always running)
    oscs.push(...aOsc, bMod);
    const nz = ctx.createBufferSource(); nz.buffer = S.noiseBuf; nz.loop = true; nz.loopStart = Math.random(); const nzG = gain(ctx, p.mN * p.mN * 0.6); nz.connect(nzG); nzG.connect(sum); nz.start(t); oscs.push(nz);
    const f1 = lp(ctx, 1000, 0.7), f2 = lp(ctx, 1000, 0.5), vca = gain(ctx, 0);
    sum.connect(f1); f1.connect(f2); f2.connect(vca); vca.connect(s.bus());
    const cut0 = Math.min(20000, expo(p.cut, 45, 16000) * Math.pow(2, (n - 60) / 12 * 0.5));
    f1.frequency.value = f2.frequency.value = cut0; f1.Q.value = 0.6 + p.res * p.res * 17;
    const fe = csn(ctx, 0), feAmt = gain(ctx, p.fEnv * 7200), pmE = gain(ctx, p.pmE * 3600);
    fe.connect(feAmt); feAmt.connect(f1.detune); feAmt.connect(f2.detune);
    fe.connect(pmE); for (const o of aOsc) pmE.connect(o.detune);         // poly-mod: filter envelope bends oscillator A
    const pmB = gain(ctx, p.pmB * cut0 * 1.5); bMod.disconnect(); bMod.connect(pmB); pmB.connect(f1.frequency);   // osc B sweeps the filter at audio rate
    attack(fe.offset, t, tm(p.fA * 0.8), tm(p.fD * 0.85), p.fS);
    attack(vca.gain, t, tm(p.aA * 0.8) + 0.002, tm(p.aD * 0.85), p.aS, 0.45 + vel * 0.2);
    return {
      live(k, v, tt) {
        if (k === 'cut') { const c = Math.min(20000, expo(v, 45, 16000) * Math.pow(2, (n - 60) / 12 * 0.5)); for (const fl of [f1, f2]) fl.detune.setTargetAtTime(1200 * Math.log2(c / cut0), tt, 0.01); }
        if (k === 'res') f1.Q.setTargetAtTime(0.6 + v * v * 17, tt, 0.02);
        if (k === 'fEnv') feAmt.gain.setTargetAtTime(v * 7200, tt, 0.02);
        if (k === 'pmE') pmE.gain.setTargetAtTime(v * 3600, tt, 0.02);
        if (k === 'pmB') pmB.gain.setTargetAtTime(v * cut0 * 1.5, tt, 0.02);
        if (k === 'mA') aMix.gain.setTargetAtTime(v * v, tt, 0.02);
        if (k === 'mB') bMix.gain.setTargetAtTime(v * v, tt, 0.02);
        if (k === 'mN') nzG.gain.setTargetAtTime(v * v * 0.6, tt, 0.02);
      },
      off(tt, r) {
        const fr = r ?? tm(p.fR * 0.85), ar = r ?? tm(p.aR * 0.85);
        release(fe.offset, tt, fr); release(vca.gain, tt, ar);
        for (const o of oscs) o.stop(tt + ar * 1.5 + 0.1);
        oscs[0].onended = () => fe.stop();
      },
    };
  },
  html: s => `<div class="machine syn px5" data-vcls="k-px">
    <div class="px-panel">
      <div class="px-sec"><h4>POLY-MOD</h4><div class="row">${K('pmE', 'FILT ENV', 'data-c="k-px" data-s="34"')}${K('pmB', 'OSC B', 'data-c="k-px" data-s="34"')}</div></div>
      <div class="px-sec"><h4>OSCILLATOR A</h4><div class="row">${K('aFrq', 'FREQUENCY', 'data-c="k-px"')}
        <div class="kc"><div class="sw2"><span data-k="aSaw" data-t="sw" data-l="A SAW"></span><small>SAW</small><span data-k="aPls" data-t="sw" data-l="A PULSE"></span><small>PULSE</small></div><label>SHAPE</label></div>${K('aPw', 'PULSE WIDTH', 'data-c="k-px" data-s="34"')}</div></div>
      <div class="px-sec"><h4>OSCILLATOR B</h4><div class="row">${K('bFrq', 'FREQUENCY', 'data-c="k-px"')}${K('bFin', 'FINE', 'data-c="k-px" data-s="34"')}
        <div class="kc"><div class="sw2"><span data-k="bSaw" data-t="sw" data-l="B SAW"></span><small>SAW</small><span data-k="bTri" data-t="sw" data-l="B TRI"></span><small>TRI</small><span data-k="bPls" data-t="sw" data-l="B PULSE"></span><small>PULSE</small></div><label>SHAPE</label></div></div></div>
      <div class="px-sec"><h4>MIXER</h4><div class="row">${K('mA', 'OSC A', 'data-c="k-px" data-s="34"')}${K('mB', 'OSC B', 'data-c="k-px" data-s="34"')}${K('mN', 'NOISE', 'data-c="k-px" data-s="34"')}</div></div>
      <div class="px-sec"><h4>FILTER</h4><div class="row">${K('cut', 'CUTOFF', 'data-c="k-px" data-s="46"')}${K('res', 'RESONANCE', 'data-c="k-px"')}${K('fEnv', 'ENV AMT', 'data-c="k-px"')}</div>
        <div class="row">${K('fA', 'ATTACK', 'data-c="k-px" data-s="32"')}${K('fD', 'DECAY', 'data-c="k-px" data-s="32"')}${K('fS', 'SUSTAIN', 'data-c="k-px" data-s="32"')}${K('fR', 'RELEASE', 'data-c="k-px" data-s="32"')}</div></div>
      <div class="px-sec"><h4>AMPLIFIER</h4><div class="row"><div class="kc"><span data-vol></span><label>VOLUME</label></div></div>
        <div class="row">${K('aA', 'ATTACK', 'data-c="k-px" data-s="32"')}${K('aD', 'DECAY', 'data-c="k-px" data-s="32"')}${K('aS', 'SUSTAIN', 'data-c="k-px" data-s="32"')}${K('aR', 'RELEASE', 'data-c="k-px" data-s="32"')}</div></div>
    </div>
    <div class="px-strip"><div class="px-brand"><b>RETROLAB</b> <span>PX-5</span> <em>Programmable Polyphonic</em></div>${presetButtons(PX5, 'px')}</div>
    <div class="kbwrap"><div class="pbwheels"><i></i><i></i></div><div data-kbd></div></div>
  </div>`,
};

// ================================================================ FM-7: three operators, four algorithms
const RATIOS = [0.5, 1, 1.5, 2, 3, 3.5, 4, 5, 6, 7, 8, 9, 11, 14];
const ratio = v => RATIOS[Math.round(v * (RATIOS.length - 1))];
const FM7 = {
  type: 'fm7', name: 'FM-7', poly: 8, keys: [36, 84],
  base: { alg: 0, r1: 1 / 13, r2: 1 / 13, r3: 1 / 13, l2: 0.4, l3: 0.3, d2: 0.45, d3: 0.4, s2: 0.2, s3: 0.1, det: 0.15, cA: 0, cD: 0.6, cS: 0.3, cR: 0.45 },
  presets: [
    { name: 'E.PIANO 1', p: { alg: 2, r1: 1 / 13, r2: 1 / 13, r3: 13 / 13, l2: 0.45, l3: 0.22, d2: 0.55, d3: 0.25, s2: 0.12, s3: 0, det: 0.2, cA: 0, cD: 0.72, cS: 0.15, cR: 0.45 } },
    { name: 'BELLS', p: { alg: 0, r1: 1 / 13, r2: 5 / 13, r3: 6 / 13, l2: 0.5, l3: 0.35, d2: 0.8, d3: 0.7, s2: 0.1, s3: 0.05, det: 0.1, cA: 0, cD: 0.92, cS: 0, cR: 0.78 } },
    { name: 'BASS 1', p: { alg: 1, r1: 0 / 13, r2: 1 / 13, r3: 3 / 13, l2: 0.6, l3: 0.25, d2: 0.38, d3: 0.3, s2: 0.25, s3: 0.1, det: 0.05, cA: 0, cD: 0.5, cS: 0.55, cR: 0.25 } },
    { name: 'BRASS', p: { alg: 1, r1: 1 / 13, r2: 1 / 13, r3: 3 / 13, l2: 0.55, l3: 0.15, d2: 0.5, d3: 0.4, s2: 0.6, s3: 0.3, det: 0.25, cA: 0.3, cD: 0.6, cS: 0.85, cR: 0.4 } },
    { name: 'MARIMBA', p: { alg: 0, r1: 1 / 13, r2: 4 / 13, r3: 9 / 13, l2: 0.42, l3: 0.3, d2: 0.42, d3: 0.3, s2: 0, s3: 0, det: 0.05, cA: 0, cD: 0.66, cS: 0, cR: 0.5 } },
    { name: 'GLASS PAD', p: { alg: 3, r1: 1 / 13, r2: 3 / 13, r3: 1 / 13, l2: 0.25, l3: 0.3, d2: 0.8, d3: 0.75, s2: 0.6, s3: 0.5, det: 0.35, cA: 0.55, cD: 0.7, cS: 0.8, cR: 0.7 } },
  ],
  live(s, k, v) { const t = S.ctx ? now() : 0; for (const vo of s.voices.values()) vo.live?.(k, v, t); },
  voice(s, ctx, n, vel, t) {
    const p = s.p, f = mtof(n), vs = 0.55 + vel * 0.6;
    const op = r => { const o = ctx.createOscillator(); o.frequency.value = f * r; o.start(t); return o; };
    const o1 = op(ratio(p.r1)), o1b = op(ratio(p.r1)), o2 = op(ratio(p.r2)), o3 = op(ratio(p.r3));
    o1b.detune.value = 3 + p.det * 14; o1.detune.value = -(p.det * 6);
    const i2 = gain(ctx, 0), i3 = gain(ctx, 0), vca = gain(ctx, 0), c1 = gain(ctx, 0.5), c3 = gain(ctx, 0);
    o2.connect(i2); o3.connect(i3);
    o1.connect(c1); o1b.connect(c1); c1.connect(vca); vca.connect(s.bus());
    // modulation depth in Hz = index * modulator frequency
    const pk2 = p.l2 * p.l2 * 9 * f * ratio(p.r2) * vs, pk3 = p.l3 * p.l3 * 9 * f * ratio(p.r3) * vs;
    const alg = p.alg;
    if (alg === 0) { i3.connect(o2.frequency); i2.connect(o1.frequency); i2.connect(o1b.frequency); }            // 3 > 2 > 1
    else if (alg === 1) { for (const i of [i2, i3]) { i.connect(o1.frequency); i.connect(o1b.frequency); } }    // 2 + 3 > 1
    else if (alg === 2) { i2.connect(o1.frequency); i2.connect(o1b.frequency); o3.connect(c3); c3.connect(vca); } // 2 > 1, 3 carrier (tine)
    else { i3.connect(o2.frequency); i2.connect(o1.frequency); o2.connect(c3); c3.connect(vca); }                  // 3 > 2 > 1, 2 also heard
    const modEnv = (g, pk, d, sus) => { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(pk, t + 0.003 + tm(p.cA * 0.6)); g.gain.setTargetAtTime(pk * sus, t + 0.003 + tm(p.cA * 0.6), tm(d * 0.85) / 3.5); };
    modEnv(i2, pk2, p.d2, p.s2); modEnv(i3, pk3, p.d3, p.s3);
    if (alg >= 2) attack(c3.gain, t, 0.002, tm(p.d3 * 0.85), p.s3 + 0.15, alg === 2 ? p.l3 * 0.5 : p.l2 * 0.35);
    attack(vca.gain, t, tm(p.cA * 0.8) + 0.002, tm(p.cD * 0.85), p.cS, 0.3 + vel * 0.25);
    const all = [o1, o1b, o2, o3];
    return {
      live(k, v, tt) {
        if (k === 'l2') i2.gain.setTargetAtTime(v * v * 9 * f * ratio(p.r2) * vs * Math.max(0.05, p.s2), tt, 0.03);
        if (k === 'l3') i3.gain.setTargetAtTime(v * v * 9 * f * ratio(p.r3) * vs * Math.max(0.05, p.s3), tt, 0.03);
      },
      off(tt, r) {
        const rr = r ?? tm(p.cR * 0.85);
        release(vca.gain, tt, rr); release(i2.gain, tt, rr); release(i3.gain, tt, rr);
        for (const o of all) o.stop(tt + rr * 1.5 + 0.1);
      },
    };
  },
  html: s => `<div class="machine syn fm7" data-vcls="k-fm">
    <div class="fm-top"><div class="fm-brand"><b>RETROLAB</b><span>FM-7</span><em>DIGITAL PROGRAMMABLE ALGORITHM SYNTHESIZER</em></div>
      <div class="fm-mid"><div class="lcd"></div><div class="fm-alg"><span data-k="alg" data-t="sel" data-o="1,2,3,4" data-c="k-fm" data-s="34" data-r="30" data-l="ALGORITHM"></span><label>ALGORITHM</label><svg viewBox="0 0 120 40" class="algv"></svg></div>
      <div class="kc"><span data-vol></span><label>VOLUME</label></div></div>
      ${presetButtons(FM7, 'fm')}</div>
    <div class="fm-ops">
      ${[1, 2, 3].map(i => `<div class="fm-op"><h4>OP ${i}${i === 1 ? ' · CARRIER' : ''}</h4><div class="row">
        ${K(`r${i}`, 'RATIO', 'data-c="k-fm" data-s="34"')}
        ${i === 1 ? K('det', 'DETUNE', 'data-c="k-fm" data-s="34"') + K('cA', 'ATTACK', 'data-c="k-fm" data-s="34"') + K('cD', 'DECAY', 'data-c="k-fm" data-s="34"') + K('cS', 'SUSTAIN', 'data-c="k-fm" data-s="34"') + K('cR', 'RELEASE', 'data-c="k-fm" data-s="34"')
          : K(`l${i}`, 'LEVEL', 'data-c="k-fm" data-s="34"') + K(`d${i}`, 'DECAY', 'data-c="k-fm" data-s="34"') + K(`s${i}`, 'SUSTAIN', 'data-c="k-fm" data-s="34"')}
      </div></div>`).join('')}
    </div>
    <div class="kbwrap"><div class="pbwheels"><i></i><i></i></div><div data-kbd></div></div>
  </div>`,
};
// little algorithm diagram next to the selector
const ALG_SVG = [
  '<rect x="4" y="12" width="16" height="16"/><text x="12" y="24">3</text><path d="M20 20h14"/><rect x="34" y="12" width="16" height="16"/><text x="42" y="24">2</text><path d="M50 20h14"/><rect x="64" y="12" width="16" height="16" class="c"/><text x="72" y="24">1</text>',
  '<rect x="10" y="2" width="16" height="16"/><text x="18" y="14">2</text><rect x="10" y="22" width="16" height="16"/><text x="18" y="34">3</text><path d="M26 10l24 8M26 30l24 -8"/><rect x="50" y="12" width="16" height="16" class="c"/><text x="58" y="24">1</text>',
  '<rect x="4" y="12" width="16" height="16"/><text x="12" y="24">2</text><path d="M20 20h14"/><rect x="34" y="12" width="16" height="16" class="c"/><text x="42" y="24">1</text><rect x="70" y="12" width="16" height="16" class="c"/><text x="78" y="24">3</text>',
  '<rect x="4" y="12" width="16" height="16"/><text x="12" y="24">3</text><path d="M20 20h14"/><rect x="34" y="12" width="16" height="16" class="c"/><text x="42" y="24">2</text><path d="M50 20h14"/><rect x="64" y="12" width="16" height="16" class="c"/><text x="72" y="24">1</text>',
];
FM7.onRender = s => { const svg = s.el.querySelector('.algv'); if (svg) svg.innerHTML = ALG_SVG[s.p.alg]; };
const fmLive = FM7.live;
FM7.live = (s, k, v) => { fmLive(s, k, v); if (k === 'alg') { const svg = s.el?.querySelector('.algv'); if (svg) svg.innerHTML = ALG_SVG[v]; } };

// ---------------------------------------------------------------- the four instances
S.SYNTH_DEFS = [MS1, JX6, PX5, FM7];
S.synths = [];
S.setupSynths = saved => {
  S.synths = S.SYNTH_DEFS.map(d => new Synth(d, saved?.find?.(x => x?.type === d.type)));
  return S.synths;
};
// shown in the mixer and the HUD
S.SYNTH_INFO = { ms1: 'MS-1 Monosynth', jx6: 'JX-6 Polysynth', px5: 'PX-5 Polysynth', fm7: 'FM-7 FM-Synth' };
})();
