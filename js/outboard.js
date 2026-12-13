// Outboard rack next to the console: patchbay, compressor with VU meter, parametric EQ, tape echo and spring/plate reverb.
// The patchbay is a real insert patchbay: every channel (1-20) and the main mix has a SEND (out of the console, post EQ /
// pre fader) and a RETURN (back in). Drag cables: SEND -> a device's IN, its OUT -> the next device's IN ... -> the RETURN
// of the same channel, and that chain sits in the channel. A chain that does not lead back to its RETURN does nothing
// (half-normalled: the channel keeps sounding as before).
(() => {
'use strict';
const S = window.Studio;
const POINTS = [...Array(20).keys(), 'main'];
const DEVS = ['eq', 'comp', 'echo', 'hall'];
const INFO = {
  eq: { name: 'EQ-4', color: '#3f8fe8' },
  comp: { name: 'CL-2', color: '#e0442f' },
  echo: { name: 'TE-3', color: '#e8b923' },
  hall: { name: 'SR-2', color: '#3fb860' },
};
const DEF = {
  eq: { hpf: 0, lg: 0.5, lf: 0.35, m1g: 0.5, m1f: 0.35, m1q: 0.4, m2g: 0.5, m2f: 0.65, m2q: 0.4, hg: 0.5, hf: 0.55 },
  comp: { thr: 0.55, ratio: 1, att: 0.3, rel: 0.4, gain: 0.5, meter: 0 },
  echo: { rate: 0.4, int: 0.35, vol: 0.45, tone: 0.5, wow: 0.3 },
  hall: { type: 0, dwell: 0.45, decay: 0.45, tone: 0.55, mix: 0.35 },
};
const RATIOS = [2, 4, 8, 20];
const expo = (v, a, b) => a * Math.pow(b / a, v);
const O = S.outboard = {
  p: structuredClone(DEF), bypass: { eq: false, comp: false, echo: false, hall: false },
  cables: [],                    // { a: output jack, b: input jack, c: colour index }; jacks: s<pt> r<pt> i:<dev> o:<dev>
  active: {},                    // insert point -> devices in the chain
  dev: null, el: null, culled: true, info: INFO,
};

// ---------------------------------------------------------------- audio
const soft = (() => { const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; c[i] = Math.tanh(x * 1.4) / Math.tanh(1.4); } return c; })();
function shell(ctx) {                    // input -> dry -> output, and input -> [process] -> wet -> output
  const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
  input.connect(dry); dry.connect(output); wet.connect(output);
  return { input, output, dry, wet };
}
function makeEq(ctx) {
  const d = shell(ctx);
  const hp = ctx.createBiquadFilter(), ls = ctx.createBiquadFilter(), p1 = ctx.createBiquadFilter(), p2 = ctx.createBiquadFilter(), hs = ctx.createBiquadFilter();
  hp.type = 'highpass'; ls.type = 'lowshelf'; p1.type = p2.type = 'peaking'; hs.type = 'highshelf';
  d.input.connect(hp); hp.connect(ls); ls.connect(p1); p1.connect(p2); p2.connect(hs); hs.connect(d.wet);
  d.apply = (p, t) => {
    const db = v => (v - 0.5) * 30, st = (a, v) => a.setTargetAtTime(v, t, 0.02);
    st(hp.frequency, p.hpf ? 90 : 10); st(hp.Q, 0.7);
    st(ls.gain, db(p.lg)); st(ls.frequency, expo(p.lf, 30, 400));
    st(p1.gain, db(p.m1g)); st(p1.frequency, expo(p.m1f, 100, 2500)); st(p1.Q, expo(p.m1q, 0.3, 6));
    st(p2.gain, db(p.m2g)); st(p2.frequency, expo(p.m2f, 600, 12000)); st(p2.Q, expo(p.m2q, 0.3, 6));
    st(hs.gain, db(p.hg)); st(hs.frequency, expo(p.hf, 2000, 16000));
  };
  return d;
}
function makeComp(ctx) {
  const d = shell(ctx);
  const c = ctx.createDynamicsCompressor(), mk = ctx.createGain(), an = ctx.createAnalyser();
  an.fftSize = 1024;
  d.input.connect(c); c.connect(mk); mk.connect(d.wet); d.output.connect(an);
  d.comp = c; d.an = an; d.buf = new Float32Array(1024);
  d.apply = (p, t) => {
    c.threshold.setTargetAtTime(-40 + p.thr * 40, t, 0.02);
    c.ratio.setTargetAtTime(RATIOS[p.ratio], t, 0.02);
    c.knee.setTargetAtTime(p.ratio > 1 ? 2 : 8, t, 0.02);
    c.attack.setTargetAtTime(expo(p.att, 0.0005, 0.1), t, 0.02);
    c.release.setTargetAtTime(expo(p.rel, 0.04, 1.2), t, 0.02);
    // WebAudio's compressor adds its own make-up gain (0.6 x the reduction at full scale); take it back out so that
    // OUTPUT at 12 o'clock means "about as loud as before" and the knob does what it says
    const thr = -40 + p.thr * 40, r = RATIOS[p.ratio], auto = 0.6 * -thr * (1 - 1 / r);
    mk.gain.setTargetAtTime(10 ** ((-12 + p.gain * 24 - auto) / 20), t, 0.02);
  };
  return d;
}
function makeEcho(ctx) {
  const d = shell(ctx);
  const drive = ctx.createWaveShaper(), dl = ctx.createDelay(2), lp = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter(), fb = ctx.createGain(), vol = ctx.createGain();
  drive.curve = soft; drive.oversample = '2x';
  lp.type = 'lowpass'; hp.type = 'highpass';
  d.input.connect(drive); drive.connect(dl); dl.connect(hp); hp.connect(lp); lp.connect(fb); fb.connect(drive);   // the tape loop: saturates and darkens with every repeat
  lp.connect(vol); vol.connect(d.wet);
  // wow (slow) and flutter (fast) wobble the tape speed
  const wow = ctx.createOscillator(), flut = ctx.createOscillator(), wg = ctx.createGain(), fg = ctx.createGain();
  wow.frequency.value = 0.55; flut.frequency.value = 6.3; wow.connect(wg); flut.connect(fg); wg.connect(dl.delayTime); fg.connect(dl.delayTime); wow.start(); flut.start();
  d.apply = (p, t) => {
    dl.delayTime.setTargetAtTime(expo(p.rate, 0.06, 0.8), t, 0.08);     // a slow glide, like turning the motor speed
    fb.gain.setTargetAtTime(p.int * 1.02, t, 0.02);
    vol.gain.setTargetAtTime(p.vol * 1.3, t, 0.02);
    lp.frequency.setTargetAtTime(expo(p.tone, 1200, 9000), t, 0.02);
    hp.frequency.setTargetAtTime(expo(1 - p.tone, 60, 400), t, 0.02);
    wg.gain.setTargetAtTime(p.wow * 0.0028, t, 0.05); fg.gain.setTargetAtTime(p.wow * 0.0004, t, 0.05);
  };
  d.alwaysDry = true;
  return d;
}
// impulse responses, made right here: a plate (dense, smooth, darkening tail) or a spring (drippy chirps every ~35 ms)
function makeIR(ctx, type, decay) {
  const sr = ctx.sampleRate, rt = 0.6 + decay * 4.4, len = Math.floor(sr * Math.min(5, rt * 1.1 + 0.2)), ir = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr, env = Math.exp(-6.9 * t / rt), k = Math.min(0.97, 0.15 + t / rt * 0.9);   // more damping later on
      lp = lp * k + (Math.random() * 2 - 1) * (1 - k);
      d[i] = lp * env * (type ? 0.35 : 1.6);
    }
    if (type) {                          // spring: dispersive chirps repeating along the spring, two springs slightly apart
      for (const [T, a0] of [[0.0335 + ch * 0.002, 0.9], [0.0412 - ch * 0.0015, 0.7]]) {
        for (let k = 1; k * T < rt * 0.9; k++) {
          const start = Math.floor(k * T * sr), amp = a0 * Math.exp(-6.9 * k * T / rt), dur = 0.028, f0 = 3200, f1 = 260;
          for (let j = 0; j < dur * sr && start + j < len; j++) {
            const tt = j / sr, ph = 2 * Math.PI * (f0 * tt - (f0 - f1) * tt * tt / (2 * dur));
            d[start + j] += Math.sin(ph) * amp * Math.sin(Math.PI * tt / dur) * 0.6;
          }
        }
      }
    }
  }
  return ir;
}
function makeHall(ctx) {
  const d = shell(ctx);
  const dw = ctx.createGain(), sat = ctx.createWaveShaper(), cv = ctx.createConvolver(), lp = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter(), mix = ctx.createGain();
  sat.curve = soft; lp.type = 'lowpass'; hp.type = 'highpass'; hp.frequency.value = 120;
  cv.normalize = true;
  d.input.connect(dw); dw.connect(sat); sat.connect(hp); hp.connect(cv); cv.connect(lp); lp.connect(mix); mix.connect(d.wet);
  let irKey = '', irT = 0;
  d.apply = (p, t) => {
    dw.gain.setTargetAtTime(0.4 + p.dwell * 1.8, t, 0.02);
    lp.frequency.setTargetAtTime(expo(p.tone, 1500, 12000), t, 0.02);
    mix.gain.setTargetAtTime(p.mix * 1.4, t, 0.02);
    d.dry.gain.setTargetAtTime(d.bypassed ? 1 : 1 - p.mix * 0.45, t, 0.02);
    const key = p.type + ':' + Math.round(p.decay * 40);
    if (key !== irKey) { irKey = key; clearTimeout(irT); irT = setTimeout(() => { cv.buffer = makeIR(ctx, p.type, p.decay); }, cv.buffer ? 180 : 0); }
  };
  d.alwaysDry = true;
  return d;
}
const MAKERS = { eq: makeEq, comp: makeComp, echo: makeEcho, hall: makeHall };
function devices() {
  if (O.dev || !S.ctx) return O.dev;
  O.dev = {};
  for (const k of DEVS) { O.dev[k] = MAKERS[k](S.ctx); applyDev(k); }
  return O.dev;
}
function applyDev(k) {
  const d = O.dev?.[k]; if (!d) return;
  const t = S.ctx.currentTime, by = O.bypass[k];
  d.bypassed = by;
  d.apply(O.p[k], t);
  d.wet.gain.setTargetAtTime(by ? 0 : 1, t, 0.015);
  if (!d.alwaysDry || by) d.dry.gain.setTargetAtTime(by ? 1 : 0, t, 0.015);
  else if (k === 'echo') d.dry.gain.setTargetAtTime(1, t, 0.015);
}
// follow the cables from every SEND; a chain that comes back to its own RETURN is wired into the channel
const isOut = j => j[0] === 's' || j.startsWith('o:');
function chains() {
  const out = {}, act = {};
  for (const c of O.cables) out[c.a] = c.b;
  for (const pt of POINTS) {
    let j = 's' + pt; const list = [];
    for (;;) {
      const t = out[j];
      if (t === 'r' + pt) { if (list.length) act[pt] = list; break; }
      if (!t || !t.startsWith('i:') || list.includes(t.slice(2))) break;
      list.push(t.slice(2)); j = 'o:' + t.slice(2);
    }
  }
  return act;
}
function route() {
  O.active = chains();
  if (S.ctx && S.mixer.n) {
    const dev = devices();
    for (const pt of POINTS) if (S.mixer.n.ins[pt]) S.mixer.setInsert(pt, null);
    for (const k of DEVS) dev[k].output.disconnect();
    dev.comp.output.connect(dev.comp.an);
    for (const [pt, list] of Object.entries(O.active)) {
      for (let i = 0; i < list.length - 1; i++) dev[list[i]].output.connect(dev[list[i + 1]].input);
      S.mixer.setInsert(pt === 'main' ? 'main' : +pt, { input: dev[list[0]].input, output: dev[list.at(-1)].output });
    }
  }
  for (const pt of POINTS) S.mixer.markInsert?.(pt, (O.active[pt] || []).map(k => INFO[k].color));
}
S.onMixerBuilt = () => route();

// ---------------------------------------------------------------- panel
const ptLabel = pt => (pt === 'main' ? 'MIX' : String(pt + 1));
const K = (dev, key, label, extra = '') => `<div class="ok"><span data-d="${dev}" data-k="${key}" ${extra}></span><label>${label}</label></div>`;
const inSw = dev => `<div class="ok insw"><button class="obsw" data-by="${dev}" aria-label="${INFO[dev].name} ein/aus"><i></i></button><label>IN</label></div>`;
const ears = '<i class="ear l"><b></b><b></b></i><i class="ear r"><b></b><b></b></i>';
function html() {
  return `<div class="machine rack19">
  <div class="ru pb u3">${ears}
    <div class="pbname">RETROLAB PB-21 PATCHBAY <em>INSERT: SEND → GERÄT IN · GERÄT OUT → RETURN</em></div>
    <div class="pbrow"><b class="rl">SEND</b>${POINTS.map(pt => `<div class="pj" data-j="s${pt}"><i></i></div>`).join('')}</div>
    <div class="pbrow nums"><b class="rl"></b>${POINTS.map(pt => `<span>${ptLabel(pt)}</span>`).join('')}</div>
    <div class="pbrow"><b class="rl">RETURN</b>${POINTS.map(pt => `<div class="pj in" data-j="r${pt}"><i></i></div>`).join('')}</div>
    <div class="pbrow devs">${DEVS.map(k => `<div class="dj" style="--c:${INFO[k].color}"><span class="dn">${INFO[k].name}</span><div class="pj in" data-j="i:${k}"><i></i><span>IN</span></div><div class="pj" data-j="o:${k}"><i></i><span>OUT</span></div></div>`).join('')}</div>
    <div class="pbhelp">Stecker ziehen und auf eine Buchse fallen lassen · Stecker greifen: umstecken · daneben fallen lassen: Kabel weg</div>
    <svg class="pbcables"></svg>
  </div>
  <div class="ru comp u2">${ears}
    <div class="brand"><b>RETROLAB</b><span>CL-2</span><em>COMPRESSOR · LIMITER</em></div>
    <div class="vu"><svg viewBox="0 0 160 92"><path class="sc" d="M18 70 A72 72 0 0 1 142 70"/><path class="red" d="M120 30 A72 72 0 0 1 142 70"/>${[-20, -10, -7, -5, -3, 0, 3].map(v => { const a = (-50 + (v + 20) / 23 * 100) * Math.PI / 180; return `<line x1="${80 + Math.sin(a) * 66}" y1="${82 - Math.cos(a) * 66}" x2="${80 + Math.sin(a) * 74}" y2="${82 - Math.cos(a) * 74}"/><text x="${80 + Math.sin(a) * 58}" y="${86 - Math.cos(a) * 58}">${v > 0 ? '+' + v : v}</text>`; }).join('')}<text class="vut" x="80" y="62">VU</text><line class="needle" x1="80" y1="88" x2="80" y2="14"/><circle cx="80" cy="88" r="6"/></svg><div class="vum"></div></div>
    <div class="ctl">${K('comp', 'thr', 'THRESHOLD')}${K('comp', 'ratio', 'RATIO', 'data-t="sel" data-o="2,4,8,20"')}${K('comp', 'att', 'ATTACK')}${K('comp', 'rel', 'RELEASE')}${K('comp', 'gain', 'OUTPUT')}${K('comp', 'meter', 'METER', 'data-t="sel" data-o="GR,OUT"')}${inSw('comp')}</div>
  </div>
  <div class="ru eq u2">${ears}
    <div class="brand"><b>RETROLAB</b><span>EQ-4</span><em>PARAMETRIC EQUALIZER</em></div>
    <div class="ctl">
      <div class="band"><h5>LOW</h5><div>${K('eq', 'lg', 'GAIN', 'data-s="40"')}${K('eq', 'lf', 'FREQ', 'data-s="30"')}</div></div>
      <div class="band"><h5>LOW MID</h5><div>${K('eq', 'm1g', 'GAIN', 'data-s="40"')}${K('eq', 'm1f', 'FREQ', 'data-s="30"')}${K('eq', 'm1q', 'Q', 'data-s="26"')}</div></div>
      <div class="band"><h5>HIGH MID</h5><div>${K('eq', 'm2g', 'GAIN', 'data-s="40"')}${K('eq', 'm2f', 'FREQ', 'data-s="30"')}${K('eq', 'm2q', 'Q', 'data-s="26"')}</div></div>
      <div class="band"><h5>HIGH</h5><div>${K('eq', 'hg', 'GAIN', 'data-s="40"')}${K('eq', 'hf', 'FREQ', 'data-s="30"')}</div></div>
      <div class="band sw"><h5>&nbsp;</h5><div><div class="ok"><button class="obsw hp" data-hpf aria-label="EQ Hochpass"><i></i></button><label>HPF 90</label></div>${inSw('eq')}</div></div>
    </div>
  </div>
  <div class="ru echo u3">${ears}
    <div class="ebrand"><b>RETROLAB</b><span>TE-3</span><em>TAPE ECHO</em><div class="tape"><i class="loop"></i><i class="head"></i><i class="head h2"></i></div></div>
    <div class="ctl">${K('echo', 'rate', 'REPEAT RATE', 'data-s="52"')}${K('echo', 'int', 'INTENSITY', 'data-s="52"')}${K('echo', 'vol', 'ECHO VOLUME', 'data-s="52"')}${K('echo', 'tone', 'TONE', 'data-s="42"')}${K('echo', 'wow', 'WOW &amp; FLUTTER', 'data-s="42"')}${inSw('echo')}</div>
  </div>
  <div class="ru hall u2">${ears}
    <div class="brand"><b>RETROLAB</b><span>SR-2</span><em>SPRING · PLATE REVERB</em></div>
    <div class="springs"><i></i><i></i></div>
    <div class="ctl">${K('hall', 'type', 'TYPE', 'data-t="sel" data-o="PLATE,SPRING"')}${K('hall', 'dwell', 'DWELL')}${K('hall', 'decay', 'DECAY')}${K('hall', 'tone', 'TONE')}${K('hall', 'mix', 'MIX')}${inSw('hall')}</div>
  </div>
</div>`;
}
O.ui = {};
O.render = () => {
  const el = O.el = S.h(html());
  el.querySelectorAll('[data-d]').forEach(ph => {
    const dev = ph.dataset.d, key = ph.dataset.k, lab = `${INFO[dev].name} ${ph.parentElement.querySelector('label').textContent}`;
    const ch = v => { O.p[dev][key] = v; applyDev(dev); S.saveSoon(); };
    let c;
    if (ph.dataset.t === 'sel') {
      const opts = ph.dataset.o.split(','), span = 60 * (opts.length - 1);
      c = S.selector({ positions: opts.map((l, i) => ({ label: l, a: -span / 2 + i * 60 })), value: O.p[dev][key], size: 32, radius: 30, cls: 'k-ob', label: lab, onChange: ch });
    } else c = S.knob({ cls: 'k-ob k-' + dev, size: +ph.dataset.s || 36, value: O.p[dev][key], def: DEF[dev][key], label: lab, onChange: ch });
    O.ui[dev + '.' + key] = c; ph.replaceWith(c);
  });
  el.querySelectorAll('[data-by]').forEach(b => {
    const k = b.dataset.by;
    b.onclick = () => { O.bypass[k] = !O.bypass[k]; applyDev(k); syncSw(); S.saveSoon(); };
  });
  el.querySelector('[data-hpf]').onclick = () => { O.p.eq.hpf = O.p.eq.hpf ? 0 : 1; applyDev('eq'); syncSw(); S.saveSoon(); };
  // patching with real cables: grab a plug (or an empty jack for a new cable), drag it onto another jack.
  // A short click picks the plug up instead; it then follows the pointer until the next click.
  const pb = el.querySelector('.pb');
  const local = e => { const o = offs(e.target === pb ? pb : e.target, pb); return { x: o.x + e.offsetX, y: o.y + e.offsetY }; };
  pb.addEventListener('pointerdown', e => {
    const jEl = e.target.closest('.pj');
    e.stopPropagation(); e.preventDefault();
    if (O.drag) { drop(jEl); return; }
    if (!jEl) return;
    const j = jEl.dataset.j, c = O.cables.find(c => c.a === j || c.b === j);
    if (c) { O.cables.splice(O.cables.indexOf(c), 1); route(); O.drag = { fixed: c.a === j ? c.b : c.a, c: c.c, from: j }; }
    else O.drag = { fixed: j, c: O.nextC = ((O.nextC ?? -1) + 1) % COLS.length };
    Object.assign(O.drag, local(e), { sx: e.clientX, sy: e.clientY, moved: false });
    try { pb.setPointerCapture(e.pointerId); } catch {}
    pb.classList.add('dragging', isOut(O.drag.fixed) ? 'want-in' : 'want-out');
    drawCables();
  });
  pb.addEventListener('pointermove', e => {
    const d = O.drag; if (!d) return;
    if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 6) d.moved = true;
    const tgt = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.pb .pj');
    // over a jack the plug snaps onto it
    if (tgt && pb.contains(tgt)) Object.assign(d, jackPos(tgt)); else if (e.target === pb || pb.contains(e.target)) Object.assign(d, local(e));
    el.querySelectorAll('.pj.hover').forEach(x => x !== tgt && x.classList.remove('hover')); tgt?.classList.add('hover');
    drawCables();
  });
  pb.addEventListener('pointerup', e => {
    const d = O.drag; if (!d || !d.moved) return;      // a click: keep holding the plug
    drop(document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.pb .pj'));
  });
  pb.addEventListener('lostpointercapture', () => { if (O.drag?.moved) drop(null); });
  syncSw();
  requestAnimationFrame(drawCables);
  return el;
};
const COLS = ['#d8312a', '#e8b923', '#2f9e44', '#2a6fd8', '#202022', '#e9e6df', '#8a3fd0', '#e07020'];
function offs(n, root) { let x = 0, y = 0; while (n && n !== root) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; } return { x, y }; }
function jackPos(jEl) { const i = jEl.querySelector('i'), o = offs(i, jEl.closest('.pb')); return { x: o.x + 9, y: o.y + 9 }; }
function drop(jEl) {
  const d = O.drag, pb = O.el.querySelector('.pb');
  O.drag = null;
  pb.classList.remove('dragging', 'want-in', 'want-out');
  O.el.querySelectorAll('.pj.hover').forEach(x => x.classList.remove('hover'));
  const j = jEl?.dataset.j;
  if (j && j !== d.fixed) {
    if (isOut(j) === isOut(d.fixed)) S.toast?.(isOut(j) ? 'Ausgang an Ausgang geht nicht: SEND oder OUT gehört in ein IN oder RETURN' : 'Eingang an Eingang geht nicht: IN oder RETURN braucht ein SEND oder OUT');
    else if (O.cables.some(c => c.a === j || c.b === j)) S.toast?.('Da steckt schon ein Kabel');
    else O.cables.push(isOut(j) ? { a: j, b: d.fixed, c: d.c } : { a: d.fixed, b: j, c: d.c });
  }
  route(); syncSw(); drawCables(); S.saveSoon();
}
function syncSw() {
  if (!O.el) return;
  O.el.querySelectorAll('[data-by]').forEach(b => { const on = !O.bypass[b.dataset.by]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const h = O.el.querySelector('[data-hpf]'); h.classList.toggle('on', !!O.p.eq.hpf); h.setAttribute('aria-pressed', !!O.p.eq.hpf);
  O.el.querySelector('.echo .tape').classList.toggle('run', Object.values(O.active).some(l => l.includes('echo')) && !O.bypass.echo);
}
// short patch cables, hanging in a little arc between the jacks
function cablePath(A, B, col) {
  const sag = Math.min(70, 16 + Math.hypot(A.x - B.x, A.y - B.y) * 0.18), d = `M${A.x} ${A.y} C${A.x} ${A.y + sag} ${B.x} ${B.y + sag} ${B.x} ${B.y}`;
  return `<path d="${d}" stroke="#000" stroke-width="9" opacity=".4" transform="translate(2 5)"/><path d="${d}" stroke="${col}" stroke-width="7"/><path d="${d}" stroke="#fff" stroke-width="1.5" opacity=".3" transform="translate(-1.5 -1)"/>`;
}
const plug = (P, col, held) => `<g transform="translate(${P.x} ${P.y})"${held ? ' class="held"' : ''}><circle r="${held ? 10 : 8}" fill="${col}" stroke="#111" stroke-width="2"/><circle r="4" fill="#d8d8d8" stroke="#555"/></g>`;
function drawCables() {
  const el = O.el; if (!el) return;
  const pb = el.querySelector('.pb'), svg = pb.querySelector('.pbcables'), J = j => el.querySelector(`.pj[data-j="${j}"]`);
  let out = '', plugs = '';
  for (const c of O.cables) {
    const a = J(c.a), b = J(c.b); if (!a || !b) continue;
    const A = jackPos(a), B = jackPos(b), col = COLS[c.c % COLS.length];
    out += cablePath(A, B, col); plugs += plug(A, col) + plug(B, col);
  }
  const d = O.drag;
  if (d) { const f = J(d.fixed), A = jackPos(f), col = COLS[d.c % COLS.length]; out += cablePath(A, d, col); plugs += plug(A, col) + plug(d, col, true); }
  svg.innerHTML = out + plugs;
  const used = new Set(O.cables.flatMap(c => [c.a, c.b])); if (d) used.add(d.fixed);
  el.querySelectorAll('.pb .pj').forEach(j => j.classList.toggle('plugged', used.has(j.dataset.j)));
}
const JACKS = new Set([...POINTS.flatMap(pt => ['s' + pt, 'r' + pt]), ...DEVS.flatMap(k => ['i:' + k, 'o:' + k])]);
O.setCables = list => {
  O.cables = []; const used = new Set();
  for (const c of list || []) {
    if (!JACKS.has(c?.a) || !JACKS.has(c?.b) || !isOut(c.a) || isOut(c.b) || used.has(c.a) || used.has(c.b)) continue;
    used.add(c.a); used.add(c.b); O.cables.push({ a: c.a, b: c.b, c: (c.c | 0) % COLS.length });
  }
  route(); syncSw(); drawCables();
};
O.serialize = () => ({ p: O.p, bypass: O.bypass, cables: O.cables });
O.restore = d => {
  if (!d) return;
  for (const k of DEVS) { Object.assign(O.p[k], d.p?.[k] || {}); O.bypass[k] = !!d.bypass?.[k]; }
  for (const [id, c] of Object.entries(O.ui)) { const [dv, k] = id.split('.'); c.set(O.p[dv][k]); }
  O.setCables(d.cables);
};
O.reset = () => {
  O.p = structuredClone(DEF);
  for (const k of DEVS) { O.bypass[k] = false; if (O.dev) applyDev(k); }
  for (const [id, c] of Object.entries(O.ui)) { const [d, k] = id.split('.'); c.set(O.p[d][k]); }
  O.setCables([]);
};

// ---------------------------------------------------------------- VU needle (only while the rack is in view and audio runs)
let vu = 0, vuIdle = 0;
(function meter() {
  requestAnimationFrame(meter);
  const d = O.dev?.comp; if (!d || O.culled || !O.el?.isConnected) return;
  let v;
  const on = !O.bypass.comp && Object.values(O.active).some(l => l.includes('comp'));
  if (O.p.comp.meter === 0) v = on ? -Math.min(20, Math.max(0, -d.comp.reduction)) : 0;   // gain reduction: swings left from 0 VU
  else {
    d.an.getFloatTimeDomainData(d.buf);
    let s = 0; for (let i = 0; i < d.buf.length; i++) s += d.buf[i] * d.buf[i];
    v = 20 * Math.log10(Math.sqrt(s / d.buf.length) + 1e-6) + 14;                       // -14 dBFS RMS reads 0 VU
  }
  v = Math.max(-20, Math.min(3, v));
  const nv = vu + (v - vu) * 0.18;
  if (Math.abs(nv - vu) < 0.01) { if (++vuIdle > 30) return; } else vuIdle = 0;
  vu = nv;
  const a = -50 + (vu + 20) / 23 * 100;
  O.el.querySelector('.vu .needle').style.transform = `rotate(${a.toFixed(2)}deg)`;
  O.el.querySelector('.vum').textContent = O.p.comp.meter ? 'OUTPUT' : 'GAIN REDUCTION';
})();
})();
