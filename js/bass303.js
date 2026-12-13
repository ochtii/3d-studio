// BX-303 bass line: saw/square oscillator, 4-pole resonant lowpass, accent and slide
(() => {
'use strict';
const S = Studio, V = S.V;
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B', "C'"];
const rest = () => ({ n: 0, o: 0, a: false, s: false, g: 0 });
// "C|C+s|D#-a|_" : note, octave (+/-), flags a=accent s=slide, _=rest
function parse(str) {
  return str.split('|').map(tok => {
    if (tok === '_') return rest();
    const m = tok.match(/^([A-G]#?'?)([+-]?)([as]*)$/);
    return { n: NOTES.indexOf(m[1]), o: m[2] === '+' ? 1 : m[2] === '-' ? -1 : 0, a: m[3].includes('a'), s: m[3].includes('s'), g: 1 };
  });
}
const PRESETS = [
  'C|C+s|C|Ca|D#|C|G-a|C|Cs|C+|A#|Ca|G|C+as|D#|F',
  'A-a|_|A-|A|A-s|C|A-|_|G-a|A-|A|A-s|E|A-|C+a|A-',
  'F|F+as|F|_|G#|F|C+a|F|D#s|F|F+|_|A#a|F|G#s|C',
];

class Bass303 extends S.Machine {
  constructor(saved) {
    super('303', saved);
    this.defaults = { tune: 0.5, cut: 0.3, res: 0.7, env: 0.55, dec: 0.4, acc: 0.6 };
    this.p = Object.assign({}, this.defaults, saved?.p);
    this.wave = saved?.wave ?? 0; // 0 saw, 1 square
    this.patterns = Array.from({ length: 8 }, (_, i) => saved?.patterns?.[i]?.length === 16 ? saved.patterns[i] : PRESETS[i] ? parse(PRESETS[i]) : Array.from({ length: 16 }, rest));
    this.cur = saved?.cur ?? 0; this.queued = null;
    this.selStep = 0; this.playStep = -1; this.gateOpen = false;
  }
  serialize() { return { ...this.base(), p: this.p, wave: this.wave, patterns: this.patterns, cur: this.cur }; }
  get pat() { return this.patterns[this.cur]; }

  voice() {
    if (this.v) return this.v;
    const ctx = S.ctx, osc = ctx.createOscillator();
    osc.type = this.wave ? 'square' : 'sawtooth'; osc.frequency.value = 65;
    const f1 = V.filt('lowpass', 400), f2 = V.filt('lowpass', 400), vca = V.gain(0), hp = V.filt('highpass', 25);
    f2.Q.value = 0;
    const post = V.gain(0.55);
    V.chain(osc, f1, f2, vca, V.shaper(1.6), hp, post, this.out);
    osc.start();
    this.v = { osc, f: [f1, f2], vca };
    this.onParam('res');
    return this.v;
  }
  onParam(k) {
    if (!this.v) return;
    if (k === 'res') this.v.f[0].Q.setTargetAtTime(this.p.res * 25, S.ctx.currentTime, 0.01);
    if (k === 'cut' || k === 'env') this.v.f.forEach(f => f.frequency.setTargetAtTime(this.baseCut(), S.ctx.currentTime, 0.03));
  }
  setWave(w) { this.wave = w; if (this.v) this.v.osc.type = w ? 'square' : 'sawtooth'; S.saveSoon(); }
  baseCut() { return 110 * 2 ** (this.p.cut * 5.8); }
  freq(st) { return 440 * 2 ** ((36 + st.n + 12 * st.o + (this.p.tune - 0.5) * 24 - 69) / 12); }

  noteOn(st, t, sliding) {
    const { osc, f, vca } = this.voice(), p = this.p;
    const lvl = st.a ? 0.55 + 0.45 * p.acc : 0.5, fr = this.freq(st);
    if (sliding) {
      osc.frequency.setTargetAtTime(fr, t, 0.022);
      vca.gain.setTargetAtTime(lvl, t, 0.006);
      return;
    }
    osc.frequency.setValueAtTime(fr, t);
    const base = this.baseCut();
    const peak = Math.min(base * 2 ** (p.env * 4.2 + (st.a ? p.acc * 1.6 : 0)), 16000);
    const tau = st.a ? 0.07 : 0.035 + p.dec * 0.55;
    for (const fl of f) {
      fl.frequency.cancelScheduledValues(t);
      fl.frequency.setValueAtTime(peak, t);
      fl.frequency.setTargetAtTime(base, t + 0.002, tau);
    }
    vca.gain.cancelScheduledValues(t);
    vca.gain.setValueAtTime(0, t);
    vca.gain.linearRampToValueAtTime(lvl, t + 0.003);
    vca.gain.setTargetAtTime(lvl * 0.7, t + 0.004, 0.5);
  }
  gateOff(t) { this.v?.vca.gain.setTargetAtTime(0, t, 0.006); }

  schedule(step, time, d) {
    const ls = step % 16;
    if (ls === 0 && this.queued != null) { this.cur = this.queued; this.queued = null; S.ui(() => this.ui.refresh(), time); }
    const t = this.swingT(ls, time, d), pat = this.pat, st = pat[ls], prev = pat[(ls + 15) % 16];
    S.ui(() => { this.playStep = ls; this.ui.step(ls); }, t);
    if (!st.g) { if (this.gateOpen) this.gateOff(t); this.gateOpen = false; return; }
    this.noteOn(st, t, this.gateOpen && prev.g && prev.s);
    if (st.s) this.gateOpen = true;
    else { this.gateOff(t + d * 0.55); this.gateOpen = false; }
  }
  onStart() { this.gateOpen = false; }
  onStop() {
    this.gateOpen = false; this.playStep = -1; this.queued = null;
    if (this.v) { const g = this.v.vca.gain; g.cancelScheduledValues(S.ctx.currentTime); g.setTargetAtTime(0, S.ctx.currentTime, 0.01); }
    this.ui.step(-1); this.ui.refresh();
  }
  preview(st) {
    if (S.clock.playing) return;
    S.ensureAudio();
    const t = S.ctx.currentTime + 0.01;
    this.noteOn({ ...st, g: 1 }, t, false); this.gateOff(t + 0.22);
  }
  destroy() { super.destroy(); if (this.v) this.v.osc.stop(S.ctx.currentTime + 0.5); }

  editStep(fn, advance = false) {
    const st = this.pat[this.selStep];
    fn(st);
    if (advance) this.selStep = (this.selStep + 1) % 16;
    this.ui.refresh(); S.saveSoon();
    return st;
  }
  randomize() {
    const scale = [0, 3, 5, 7, 10, 12], pat = this.pat;
    for (let i = 0; i < 16; i++) {
      const on = Math.random() < 0.8;
      pat[i] = on ? { n: scale[Math.floor(Math.random() ** 1.6 * scale.length)], o: Math.random() < 0.18 ? 1 : Math.random() < 0.12 ? -1 : 0, a: Math.random() < 0.28, s: Math.random() < 0.22, g: 1 } : rest();
    }
    this.ui.refresh(); S.saveSoon();
  }
  clearPattern() { this.patterns[this.cur] = Array.from({ length: 16 }, rest); this.ui.refresh(); S.saveSoon(); }
  selectPattern(i) { if (S.clock.playing && i !== this.cur) this.queued = i; else { this.cur = i; this.queued = null; } this.ui.refresh(); S.saveSoon(); }

  render() {
    const kn = (k, l) => `<div class="kc"><label>${l}</label><span class="kn" data-p="${k}" data-c="k-303" data-s="44" data-l="${l}"></span></div>`;
    const black = [[1, 1], [3, 2], [6, 4], [8, 5], [10, 6]]; // note index, position between white keys
    const white = [0, 2, 4, 5, 7, 9, 11, 12];
    const el = S.h(`<div class="machine m303" style="--panel:#cbcbc8">
      <div class="r1">
        <div class="wave"><div class="ws"><span title="Sägezahn">⩘</span><span title="Rechteck">⊓⊔</span></div><button class="wsw" data-act="wave" aria-label="Waveform"><i></i></button><label>WAVEFORM</label></div>
        <div class="knobs">${kn('tune', 'TUNING')}${kn('cut', 'CUT OFF FREQ')}${kn('res', 'RESONANCE')}${kn('env', 'ENV MOD')}${kn('dec', 'DECAY')}${kn('acc', 'ACCENT')}</div>
      </div>
      <div class="r2">
        <div class="logo303">RETROLAB</div>
        <div class="fnb"><button class="m3" data-act="clear">CLEAR</button><button class="m3" data-act="rand">RANDOM</button></div>
        <div class="pats">${Array.from({ length: 8 }, (_, i) => `<button class="m3 p" data-pat="${i}">${i + 1}</button>`).join('')}</div>
        <div class="kc"><label>SHUFFLE</label><span class="kn" data-p="shuffle" data-c="k-303" data-s="44" data-l="Shuffle"></span></div>
        <div class="title303"><div class="bl">Bass Line</div><div class="mdl">BX-303</div><div class="cc">Computer Controlled</div></div>
        <div class="kc"><label>VOLUME</label><span class="kn" data-p="vol" data-c="k-303" data-s="54" data-l="Volume"></span></div>
      </div>
      <div class="r3">
        <div class="lb"><div class="blk"><div class="hd">PATTERN</div><div class="lcd3" data-lcd>1</div></div><div class="blk"><button class="b3 big" data-act="run" aria-label="Run/Stop"></button><div class="lbl">RUN / STOP</div></div></div>
        <div class="kb">
          <div class="kbt">KEYBOARD</div>
          <div class="keys">
            ${black.map(([n, pos]) => `<div class="bk" style="left:calc(${pos} * var(--kw) - 17px)"><span class="nn">${NOTES[n]}</span><i class="led" data-kled="${n}"></i><button class="key black" data-key="${n}" aria-label="${NOTES[n]}"></button></div>`).join('')}
            ${white.map((n, i) => `<div class="wk" style="left:calc(${i} * var(--kw))"><span class="nn">${NOTES[n]}</span><i class="led" data-kled="${n}"></i><button class="key white" data-key="${n}" aria-label="${NOTES[n]}"></button></div>`).join('')}
          </div>
        </div>
        <div class="fx">
          ${[['acc', 'ACCENT', '›'], ['sld', 'SLIDE', '⌒'], ['dn', 'DOWN', '▾'], ['up', 'UP', '▴'], ['rst', 'REST', '𝄽']].map(([k, l, s]) => `<div class="fb"><span class="sym">${s}</span><i class="led" data-fled="${k}"></i><button class="b3" data-fx="${k}" aria-label="${l}"></button><span class="fl">${l}</span></div>`).join('')}
          <div class="oct">OCTAVE</div>
        </div>
      </div>
      <div class="r4">
        <div class="stl">STEP</div>
        <div class="steps">${Array.from({ length: 16 }, (_, i) => `<button class="sc" data-st="${i}"><span class="i">${i + 1}</span><span class="nt"></span><span class="fg"></span></button>`).join('')}</div>
      </div>
    </div>`);
    this.bindKnobs(el);
    this.el = el;
    const wsw = el.querySelector('[data-act=wave]');
    wsw.classList.toggle('on', !!this.wave);
    wsw.onclick = () => { this.setWave(this.wave ? 0 : 1); wsw.classList.toggle('on', !!this.wave); };
    el.querySelector('[data-act=run]').onclick = S.toggle;
    el.querySelector('[data-act=clear]').onclick = () => this.clearPattern();
    el.querySelector('[data-act=rand]').onclick = () => this.randomize();
    const pats = [...el.querySelectorAll('[data-pat]')];
    pats.forEach(b => b.onclick = () => this.selectPattern(+b.dataset.pat));
    el.querySelectorAll('[data-key]').forEach(b => b.onclick = () => {
      const st = this.editStep(s => { s.n = +b.dataset.key; s.g = 1; }, true);
      this.preview(st);
    });
    const fxFn = {
      acc: s => { s.a = !s.a; }, sld: s => { s.s = !s.s; },
      dn: s => { s.o = s.o === -1 ? 0 : -1; }, up: s => { s.o = s.o === 1 ? 0 : 1; }, rst: s => { s.g = s.g ? 0 : 1; }
    };
    el.querySelectorAll('[data-fx]').forEach(b => b.onclick = () => {
      const st = this.editStep(fxFn[b.dataset.fx]);
      if (b.dataset.fx !== 'rst' && b.dataset.fx !== 'sld') this.preview(st);
    });
    const cells = [...el.querySelectorAll('[data-st]')];
    cells.forEach((c, i) => c.onclick = () => { this.selStep = i; this.ui.refresh(); if (this.pat[i].g) this.preview(this.pat[i]); });
    const kleds = [...el.querySelectorAll('[data-kled]')], fleds = Object.fromEntries([...el.querySelectorAll('[data-fled]')].map(l => [l.dataset.fled, l]));
    const lcd = el.querySelector('[data-lcd]');
    const showLeds = st => {
      kleds.forEach(l => l.classList.toggle('on', !!st.g && +l.dataset.kled === st.n));
      fleds.acc.classList.toggle('on', st.a); fleds.sld.classList.toggle('on', st.s);
      fleds.dn.classList.toggle('on', st.o === -1); fleds.up.classList.toggle('on', st.o === 1);
      fleds.rst.classList.toggle('on', !st.g);
    };
    this.ui = {
      refresh: () => {
        const pat = this.pat;
        cells.forEach((c, i) => {
          const st = pat[i];
          c.classList.toggle('sel', i === this.selStep);
          c.classList.toggle('rest', !st.g);
          c.querySelector('.nt').textContent = st.g ? NOTES[st.n] + (st.o > 0 ? '↑' : st.o < 0 ? '↓' : '') : '–';
          c.querySelector('.fg').textContent = st.g ? (st.a ? 'A' : '') + (st.s ? 'S' : '') : '';
        });
        pats.forEach((b, i) => { b.classList.toggle('on', i === this.cur); b.classList.toggle('blink', i === this.queued); });
        lcd.textContent = (this.cur + 1) + (this.queued != null ? '›' + (this.queued + 1) : '');
        showLeds(pat[this.playStep >= 0 ? this.playStep : this.selStep]);
      },
      step: ls => {
        cells.forEach((c, i) => c.classList.toggle('cur', i === ls));
        showLeds(this.pat[ls >= 0 ? ls : this.selStep]);
      }
    };
    this.ui.refresh();
    return el;
  }
}
S.types['303'] = { name: 'BX-303', create: saved => new Bass303(saved) };
})();
