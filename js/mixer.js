// 20-channel studio mixing console: every device on the desk is patched into its own channels.
// Drum machines use their individual outputs (kick / snare+claps / toms+perc / hats+cymbals).
(() => {
'use strict';
const S = window.Studio;

const PATCH = [
  ['808', 'bd', '808 BD'], ['808', 'sd', '808 SD'], ['808', 'tom', '808 TOM'], ['808', 'hat', '808 HAT'],
  ['909', 'bd', '909 BD'], ['909', 'sd', '909 SD'], ['909', 'tom', '909 TOM'], ['909', 'hat', '909 HAT'],
  ['606', 'bd', '606 BD'], ['606', 'sd', '606 SD'], ['606', 'tom', '606 TOM'], ['606', 'hat', '606 HAT'],
  ['303', 'main', '303 BASS'], ['ms1', 'main', 'MS-1 MONO', '#b8743a'], ['jx6', 'main', 'JX-6 POLY', '#d0d4d8'], ['px5', 'main', 'PX-5 POLY', '#7a4bd0'],
  ['fm7', 'main', 'FM-7 FM', '#2aa7a0'], [null, null, ''], [null, null, ''], [null, null, ''],
].map(([type, stem, name, color], i) => ({ i, type, stem, name, color }));
// which individual output each drum voice comes out of
S.STEM = { BD: 'bd', SD: 'sd', RS: 'sd', CP: 'sd', LT: 'tom', MT: 'tom', HT: 'tom', CB: 'tom', CY: 'hat', OH: 'hat', CH: 'hat', CR: 'hat', RD: 'hat' };
const STEM_COLOR = { bd: '#d8432f', sd: '#e8b923', tom: '#2f74d8', hat: '#33a852', main: '#c9c9c9' };

const defCh = () => ({ hi: 0.5, mid: 0.5, lo: 0.5, aux: 0, pan: 0.5, fader: 0.75, mute: false, solo: false });
const DELAYS = [{ l: '1/16', b: 0.25 }, { l: '1/8', b: 0.5 }, { l: '3/16', b: 0.75 }, { l: '1/4', b: 1 }, { l: '3/8', b: 1.5 }];
const X = S.mixer = {
  patch: PATCH, stemColor: STEM_COLOR,
  ch: PATCH.map(defCh),
  fx: { time: 2, fb: 0.45, ret: 0.6 },
  connected: new Set(),
  n: null, el: null,
};

// fader position -> dB, like a real console scale (+10 at the top, 0 dB at 3/4, -inf at the bottom)
const faderDb = v => v >= 0.5 ? (v - 0.75) * 40 : v >= 0.25 ? -10 + (v - 0.5) * 80 : -30 + (v - 0.25) * 160;
const faderGain = v => v < 0.015 ? 0 : 10 ** (faderDb(v) / 20);
const eqDb = v => (v - 0.5) * 30;

function build() {
  const ctx = S.ensureAudio();
  if (X.n) return X.n;
  // bus -> [main insert] -> post -> master; the meters read post
  const bus = ctx.createGain(), post = ctx.createGain(); bus.connect(post); post.connect(S.master);
  // tape echo on AUX 1
  const fxIn = ctx.createGain(), dl = ctx.createDelay(3), fb = ctx.createGain(), lp = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter(), ret = ctx.createGain();
  lp.type = 'lowpass'; lp.frequency.value = 3200; hp.type = 'highpass'; hp.frequency.value = 280;
  fxIn.connect(dl); dl.connect(lp); lp.connect(hp); hp.connect(fb); fb.connect(dl); hp.connect(ret); ret.connect(bus);
  const split = ctx.createChannelSplitter(2), mL = ctx.createAnalyser(), mR = ctx.createAnalyser();
  mL.fftSize = mR.fftSize = 512; post.connect(split); split.connect(mL, 0); split.connect(mR, 1);
  const chans = PATCH.map(() => {
    const inp = ctx.createGain(), lo = ctx.createBiquadFilter(), mid = ctx.createBiquadFilter(), hi = ctx.createBiquadFilter();
    lo.type = 'lowshelf'; lo.frequency.value = 100; mid.type = 'peaking'; mid.frequency.value = 1500; mid.Q.value = 0.9; hi.type = 'highshelf'; hi.frequency.value = 8000;
    const fader = ctx.createGain(), gate = ctx.createGain(), pan = ctx.createStereoPanner(), aux = ctx.createGain(), an = ctx.createAnalyser();
    inp.gain.value = Math.SQRT2;                  // the pan law takes 3 dB off a centred mono signal: give it back
    an.fftSize = 512;
    inp.connect(lo); lo.connect(mid); mid.connect(hi); hi.connect(fader); fader.connect(gate); gate.connect(pan); pan.connect(bus);
    gate.connect(aux); aux.connect(fxIn); gate.connect(an);
    return { inp, lo, mid, hi, fader, gate, pan, aux, an };
  });
  X.n = { bus, post, fxIn, dl, fb, ret, mL, mR, chans, buf: new Float32Array(512), ins: {} };
  X.ch.forEach((_, i) => applyCh(i));
  applyFx();
  S.onMixerBuilt?.();                             // outboard gear patched before the first sound gets wired in now
  return X.n;
}
function applyCh(i) {
  if (!X.n) return;
  const c = X.ch[i], n = X.n.chans[i], t = S.ctx.currentTime, anySolo = X.ch.some(x => x.solo);
  n.lo.gain.setTargetAtTime(eqDb(c.lo), t, 0.02);
  n.mid.gain.setTargetAtTime(eqDb(c.mid), t, 0.02);
  n.hi.gain.setTargetAtTime(eqDb(c.hi), t, 0.02);
  n.fader.gain.setTargetAtTime(faderGain(c.fader), t, 0.015);
  n.gate.gain.setTargetAtTime(c.mute || (anySolo && !c.solo) ? 0 : 1, t, 0.01);
  n.pan.pan.setTargetAtTime((c.pan - 0.5) * 2, t, 0.02);
  n.aux.gain.setTargetAtTime(c.aux * c.aux, t, 0.02);
}
function applyFx() {
  if (!X.n) return;
  const t = S.ctx.currentTime;
  X.n.dl.delayTime.setTargetAtTime(DELAYS[X.fx.time].b * 60 / S.state.bpm, t, 0.05);
  X.n.fb.gain.setTargetAtTime(X.fx.fb * 0.85, t, 0.02);
  X.n.ret.gain.setTargetAtTime(X.fx.ret * X.fx.ret * 1.4, t, 0.02);
}
S.on('bpm', applyFx);

// a machine output asks for the channel it is patched into
X.input = (type, stem) => {
  const n = build();
  const ch = PATCH.find(p => p.type === type && p.stem === stem) || PATCH.find(p => p.type === type);
  return ch ? n.chans[ch.i].inp : n.bus;
};
// insert points (post-EQ, pre-fader on a channel; between the mix bus and the main fader on 'main'):
// chain = { input, output } of the outboard gear patched there, or null for the normal path
X.setInsert = (pt, chain) => {
  const n = build(), [src, dst] = pt === 'main' ? [n.bus, n.post] : [n.chans[pt].hi, n.chans[pt].fader];
  src.disconnect();
  if (chain) { src.connect(chain.input); chain.output.connect(dst); } else src.connect(dst);
  n.ins[pt] = chain;
};
// a small LED on the strip (or the master section) in the colour of the gear inserted there
X.markInsert = (pt, colors) => {
  const el = pt === 'main' ? X.el?.querySelector('.master .insl') : X.el?.querySelectorAll('.strip .insl')[pt];
  if (!el) return;
  el.classList.toggle('on', colors.length > 0);
  el.style.background = colors.length ? (colors.length > 1 ? `linear-gradient(90deg,${colors.join(',')})` : colors[0]) : '';
};
X.channelsOf = type => PATCH.filter(p => p.type === type);
X.setConnected = types => {
  X.connected = new Set(types);
  X.el?.querySelectorAll('.strip').forEach((s, i) => s.classList.toggle('nc', !X.connected.has(PATCH[i].type)));
};
X.serialize = () => ({ ch: X.ch, fx: X.fx });
X.restore = d => {
  if (!d) return;
  if (Array.isArray(d.ch)) d.ch.forEach((c, i) => { if (X.ch[i]) Object.assign(X.ch[i], c); });
  if (d.fx) Object.assign(X.fx, d.fx);
};
X.reset = () => { X.ch = PATCH.map(defCh); X.fx = { time: 2, fb: 0.45, ret: 0.6 }; X.ch.forEach((_, i) => applyCh(i)); applyFx(); if (X.el) X.syncUi(); };

// ---------------------------------------------------------------- panel
function fader({ value, onChange, label, master }) {
  const el = S.h(`<div class="fader${master ? ' mst' : ''}" role="slider" tabindex="0" aria-label="${label}" aria-valuemin="0" aria-valuemax="100">
    <div class="fscale">${[['+10', 1], ['+5', 0.875], ['0', 0.75], ['5', 0.625], ['10', 0.5], ['20', 0.375], ['30', 0.25], ['∞', 0]].map(([l, v]) => `<span style="bottom:${v * 100}%">${l}</span>`).join('')}</div>
    <div class="fslot"></div><div class="fcap"><i></i></div></div>`);
  const cap = el.querySelector('.fcap'), slot = el.querySelector('.fslot');
  let v = value, sy = 0, sv = 0;
  const draw = () => { cap.style.bottom = `calc(${v * 100}% - ${v * 30}px)`; el.setAttribute('aria-valuenow', Math.round(v * 100)); };
  const set = (nv, fire = true) => { nv = S.clamp(nv, 0, 1); if (nv === v) return; v = nv; draw(); if (fire) onChange(v); };
  draw();
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); el.setPointerCapture(e.pointerId); el.focus({ preventScroll: true });
    sy = e.clientY; sv = v; el.classList.add('drag');
    if (!e.target.closest('.fcap')) {     // click on the slot: jump there
      const r = slot.getBoundingClientRect();
      if (r.height > 4) { set(1 - (e.clientY - r.top) / r.height); sv = v; }
    }
  });
  el.addEventListener('pointermove', e => {
    if (!el.hasPointerCapture(e.pointerId)) return;
    if (S.gesture) { set(sv); return; }
    const h = slot.getBoundingClientRect().height || 200;
    set(sv + (sy - e.clientY) / h * (e.shiftKey ? 0.25 : 1));
  });
  const up = () => el.classList.remove('drag');
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('dblclick', () => set(0.75));
  el.addEventListener('keydown', e => {
    const st = e.shiftKey ? 0.01 : 0.04;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { set(v + st); e.preventDefault(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { set(v - st); e.preventDefault(); }
  });
  el.set = nv => set(nv, false);
  el.restore = () => { if (el.classList.contains('drag')) { set(sv); up(); } };
  return el;
}
const meterHtml = (n, cls = '') => `<div class="meter ${cls}">${Array.from({ length: n }, (_, i) => `<i data-s="${i}"></i>`).join('')}</div>`;

X.render = () => {
  const el = S.h(`<div class="machine mixer">
    <div class="strips">${PATCH.map(p => `<div class="strip" data-ch="${p.i}">
      <div class="chn">${p.i + 1}</div>
      <div class="jack" style="--c:${p.color || STEM_COLOR[p.stem] || '#555'}"></div><i class="insl" title="Insert"></i>
      <div class="sec">EQ</div>
      <div class="kc"><span data-k="hi" data-c="--cap:#c8402c"></span><label>HI</label></div>
      <div class="kc"><span data-k="mid" data-c="--cap:#2f8f5b"></span><label>MID</label></div>
      <div class="kc"><span data-k="lo" data-c="--cap:#2c64c8"></span><label>LO</label></div>
      <div class="sec">AUX</div>
      <div class="kc"><span data-k="aux" data-c="--cap:#d8a41c"></span><label>ECHO</label></div>
      <div class="kc"><span data-k="pan" data-c="--cap:#9a9a9a"></span><label>L PAN R</label></div>
      <div class="ms"><button class="mute" data-b="mute" aria-label="Mute Kanal ${p.i + 1}">MUTE</button><button class="solo" data-b="solo" aria-label="Solo Kanal ${p.i + 1}">SOLO</button></div>
      <div class="fz">${meterHtml(10)}<div data-fader></div></div>
      <div class="scrib">${p.name || '—'}</div>
    </div>`).join('')}</div>
    <div class="master">
      <div class="brand"><b>RETROLAB</b><span>MX-2004</span><em>20 CH STUDIO CONSOLE</em></div>
      <div class="fxbox"><div class="sec">TAPE ECHO · AUX</div>
        <div class="fxk"><div class="kc"><div data-sel></div><label>TIME</label></div>
        <div class="kc"><span data-fx="fb" data-c="--cap:#d8a41c"></span><label>REPEAT</label></div>
        <div class="kc"><span data-fx="ret" data-c="--cap:#d8a41c"></span><label>RETURN</label></div></div>
      </div>
      <div class="mfz"><div class="mlbl"><span>L</span><span>R</span></div>${meterHtml(14, 'L')}${meterHtml(14, 'R')}<div data-mfader></div><div class="mname">MAIN MIX <i class="insl" title="Insert"></i></div></div>
    </div>
  </div>`);
  X.el = el; X.ui = [];
  el.querySelectorAll('.strip').forEach((s, i) => {
    const c = X.ch[i], ui = { s, k: {}, leds: [...s.querySelectorAll('.meter i')], lvl: 0 };
    s.querySelectorAll('[data-k]').forEach(ph => {
      const key = ph.dataset.k;
      const k = S.knob({ cls: 'k-mix', size: 34, value: c[key], def: key === 'aux' ? 0 : 0.5, label: `Kanal ${i + 1} ${key.toUpperCase()}`, onChange: v => { X.ch[i][key] = v; applyCh(i); S.saveSoon(); } });
      k.setAttribute('style', k.getAttribute('style') + ';' + ph.dataset.c);
      ph.replaceWith(k); ui.k[key] = k;
    });
    s.querySelectorAll('[data-b]').forEach(b => b.onclick = () => {
      const key = b.dataset.b; X.ch[i][key] = !X.ch[i][key];
      if (key === 'solo') X.ch.forEach((_, j) => applyCh(j)); else applyCh(i);
      syncButtons(); S.saveSoon();
    });
    ui.f = fader({ value: c.fader, label: `Kanal ${i + 1} Fader`, onChange: v => { X.ch[i].fader = v; applyCh(i); S.saveSoon(); } });
    s.querySelector('[data-fader]').replaceWith(ui.f);
    X.ui.push(ui);
  });
  const fx = {};
  el.querySelectorAll('[data-fx]').forEach(ph => {
    const key = ph.dataset.fx;
    const k = S.knob({ cls: 'k-mix', size: 40, value: X.fx[key], def: key === 'fb' ? 0.45 : 0.6, label: key === 'fb' ? 'Echo Wiederholungen' : 'Echo Rückweg', onChange: v => { X.fx[key] = v; applyFx(); S.saveSoon(); } });
    k.setAttribute('style', k.getAttribute('style') + ';' + ph.dataset.c);
    ph.replaceWith(k); fx[key] = k;
  });
  fx.time = S.selector({ positions: DELAYS.map((d, i) => ({ label: d.l, a: -120 + i * 60 })), value: X.fx.time, size: 40, radius: 38, cls: 'k-mix', label: 'Echo Zeit', onChange: v => { X.fx.time = v; applyFx(); S.saveSoon(); } });
  el.querySelector('[data-sel]').replaceWith(fx.time);
  X.fxUi = fx;
  X.mf = fader({ value: S.state.master, master: true, label: 'Summe', onChange: v => S.setMaster(v) });
  el.querySelector('[data-mfader]').replaceWith(X.mf);
  X.mLeds = [[...el.querySelectorAll('.meter.L i')], [...el.querySelectorAll('.meter.R i')]];
  syncButtons();
  X.setConnected([...X.connected]);
  return el;
};
function syncButtons() {
  if (!X.ui) return;
  const anySolo = X.ch.some(c => c.solo);
  X.ui.forEach((u, i) => {
    u.s.querySelector('.mute').classList.toggle('on', X.ch[i].mute);
    u.s.querySelector('.solo').classList.toggle('on', X.ch[i].solo);
    u.s.classList.toggle('dim', anySolo && !X.ch[i].solo);
  });
}
X.syncUi = () => {
  X.ui.forEach((u, i) => { const c = X.ch[i]; for (const k in u.k) u.k[k].set(c[k]); u.f.set(c.fader); });
  X.fxUi.fb.set(X.fx.fb); X.fxUi.ret.set(X.fx.ret); X.fxUi.time.set(X.fx.time);
  X.mf.set(S.state.master); syncButtons();
};
S.on('master', v => X.mf?.set(v));

// ---------------------------------------------------------------- LED meters
// segment thresholds in dBFS (bottom to top)
const CH_DB = [-36, -27, -20, -14, -10, -7, -4, -2, 0, 2];
const M_DB = [-40, -30, -24, -20, -16, -12, -9, -6, -4, -2, 0, 1, 2, 3];
const peakDb = an => {
  const b = X.n.buf; an.getFloatTimeDomainData(b);
  let p = 0; for (let i = 0; i < b.length; i++) { const a = Math.abs(b[i]); if (a > p) p = a; }
  return p > 1e-5 ? 20 * Math.log10(p) : -120;
};
function light(leds, db, prev, th) {
  const lvl = Math.max(db, prev - 1.6);        // fall back slowly, like real LED ballistics
  leds.forEach((l, i) => l.classList.toggle('on', lvl >= th[i]));
  return lvl;
}
let mPrev = [-120, -120], idle = 0;
(function meters() {
  requestAnimationFrame(meters);
  if (!X.n || !X.ui || !X.el.isConnected) return;
  if (!S.clock.playing && performance.now() - (S.lastNote || 0) > 4000) { if (++idle > 90) return; } else idle = 0;
  if (X.culled) return;                        // console is out of view: skip the DOM work
  X.ui.forEach((u, i) => { u.lvl = light(u.leds, peakDb(X.n.chans[i].an), u.lvl, CH_DB); });
  mPrev = [light(X.mLeds[0], peakDb(X.n.mL), mPrev[0], M_DB), light(X.mLeds[1], peakDb(X.n.mR), mPrev[1], M_DB)];
})();
})();
