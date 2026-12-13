// Core: audio context, master clock, UI queue, knobs, selectors, persistence
(() => {
'use strict';
const S = window.Studio = { machines: [], types: {}, uiQ: [], tempoKnobs: new Set(), bus: {} };
S.state = { bpm: 125, master: 0.8 };
S.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
S.uid = () => Math.random().toString(36).slice(2, 9);
S.h = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
S.normToBpm = v => Math.round(40 + v * 200);
S.bpmToNorm = b => (b - 40) / 200;
S.pat = str => [...str].map(c => c === 'X' ? 2 : c === 'x' ? 1 : 0);
S.on = (n, f) => (S.bus[n] ||= new Set()).add(f);
S.emit = (n, ...a) => S.bus[n]?.forEach(f => f(...a));
// Uppercase letters drawn larger, like the abbreviation labels on the originals ("BassDrum" -> BD)
S.abbr = s => s.replace(/[A-Z.]/g, c => `<b>${c}</b>`);

// ---------- Audio ----------
S.ensureAudio = () => {
  if (!S.ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = S.ctx = new AC({ latencyHint: 'interactive' });
    S.master = ctx.createGain();
    S.master.gain.value = S.state.master;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.knee.value = 6; comp.ratio.value = 10;
    comp.attack.value = 0.002; comp.release.value = 0.12;
    S.haze = ctx.createBiquadFilter(); S.haze.type = 'lowpass'; S.haze.frequency.value = 20000; S.haze.Q.value = 0.5;
    // the finished mix (S.mixOut) is what the tape machine records; the haze only colours what you hear
    S.master.connect(comp); comp.connect(S.haze); S.haze.connect(ctx.destination); S.mixOut = comp;
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    S.noiseBuf = buf;
  }
  if (S.ctx.state === 'suspended') S.ctx.resume();
  return S.ctx;
};
S.setMaster = v => { S.state.master = v; if (S.master) S.master.gain.setTargetAtTime(v, S.ctx.currentTime, 0.02); S.emit('master', v); S.saveSoon(); };

// ---------- Clock (look-ahead scheduler, 16th notes) ----------
const clock = S.clock = { playing: false, step: 0, next: 0, timer: 0 };
function pump() {
  const ctx = S.ctx, d = 15 / S.state.bpm;
  while (clock.next < ctx.currentTime + 0.12) {
    for (const m of S.machines) { try { m.schedule(clock.step, clock.next, d); } catch (e) { console.error(e); } }
    clock.next += d; clock.step++;
  }
}
S.start = () => {
  if (clock.playing) return;
  const ctx = S.ensureAudio();
  clock.playing = true; clock.step = 0; clock.next = ctx.currentTime + 0.08;
  S.machines.forEach(m => m.onStart?.());
  pump(); clock.timer = setInterval(pump, 25);
  S.emit('transport', true);
};
S.stop = () => {
  if (!clock.playing) return;
  clock.playing = false; clearInterval(clock.timer); S.uiQ = [];
  S.machines.forEach(m => m.onStop?.());
  S.emit('transport', false);
};
S.toggle = () => clock.playing ? S.stop() : S.start();
S.setBpm = (b, from) => {
  S.state.bpm = S.clamp(Math.round(b), 40, 240);
  for (const k of S.tempoKnobs) { if (!k.isConnected) S.tempoKnobs.delete(k); else if (k !== from) k.set(S.bpmToNorm(S.state.bpm)); }
  S.emit('bpm', S.state.bpm); S.saveSoon();
};

// UI events are queued with their audio time and run when the sound is heard
S.ui = (fn, time) => S.uiQ.push({ fn, time });
(function frame() {
  if (S.ctx && S.uiQ.length) {
    const now = S.ctx.currentTime - (S.ctx.outputLatency || 0) * 0.5;
    S.uiQ = S.uiQ.filter(e => e.time <= now ? (e.fn(), false) : true);
  }
  requestAnimationFrame(frame);
})();

// ---------- Knob ----------
S.knob = ({ value = 0.5, def = 0.5, cls = '', size = 40, onChange = () => {}, label = '' }) => {
  const el = document.createElement('div');
  el.className = 'knob ' + cls;
  el.style.setProperty('--s', size + 'px');
  el.innerHTML = '<div class="kcap"><i></i></div>';
  el.tabIndex = 0;
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-valuemin', 0); el.setAttribute('aria-valuemax', 100);
  if (label) { el.setAttribute('aria-label', label); el.title = label; }
  let v = value, sy = 0, sv = 0;
  const draw = () => { el.style.setProperty('--a', (-135 + 270 * v) + 'deg'); el.setAttribute('aria-valuenow', Math.round(v * 100)); };
  const set = (nv, fire = true) => { nv = S.clamp(nv, 0, 1); if (nv === v) return; v = nv; draw(); if (fire) onChange(v); };
  draw();
  el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); sy = e.clientY; sv = v; el.classList.add('drag'); el.focus({ preventScroll: true }); });
  el.addEventListener('pointermove', e => { if (!el.hasPointerCapture(e.pointerId)) return; if (S.gesture) { set(sv); return; } set(sv + (sy - e.clientY) / (e.shiftKey ? 900 : 220)); });
  const up = () => el.classList.remove('drag');
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', e => { if (document.activeElement !== el) return; e.preventDefault(); set(v - Math.sign(e.deltaY) * (e.shiftKey ? 0.005 : 0.025)); }, { passive: false });
  el.addEventListener('dblclick', () => set(def));
  el.addEventListener('keydown', e => {
    const st = e.shiftKey ? 0.01 : 0.05;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { set(v + st); e.preventDefault(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { set(v - st); e.preventDefault(); }
  });
  el.set = nv => set(nv, false);
  el.get = () => v;
  el.restore = () => { if (el.classList.contains('drag')) { set(sv); el.classList.remove('drag'); } };
  return el;
};

// ---------- Rotary selector with labels around it ----------
S.selector = ({ positions, value = 0, size = 56, radius = 50, cls = '', onChange = () => {}, label = '' }) => {
  const wrap = document.createElement('div');
  wrap.className = 'selector';
  wrap.style.setProperty('--s', size + 'px');
  const knob = document.createElement('div');
  knob.className = 'knob sel ' + cls;
  knob.style.setProperty('--s', size + 'px');
  knob.innerHTML = '<div class="kcap"><i></i></div>';
  knob.tabIndex = 0; knob.title = label; knob.setAttribute('aria-label', label);
  wrap.appendChild(knob);
  let v = value;
  const labels = positions.map((p, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'slbl'; b.innerHTML = p.html || p.label;
    const r = p.r || radius, rad = p.a * Math.PI / 180, sx = Math.sin(rad);
    b.style.left = `calc(50% + ${(sx * r).toFixed(1)}px)`;
    b.style.top = `calc(50% - ${(Math.cos(rad) * r).toFixed(1)}px)`;
    b.dataset.al = sx < -0.25 ? 'r' : sx > 0.25 ? 'l' : 'c';
    b.onclick = () => set(i);
    wrap.appendChild(b);
    return b;
  });
  function set(i, fire = true) {
    v = (i + positions.length) % positions.length;
    knob.style.setProperty('--a', positions[v].a + 'deg');
    labels.forEach((b, j) => b.classList.toggle('on', j === v));
    if (fire) onChange(v);
  }
  knob.addEventListener('click', e => set(v + (e.shiftKey ? -1 : 1)));
  knob.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { set(v + 1); e.preventDefault(); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { set(v - 1); e.preventDefault(); }
  });
  set(v, false);
  wrap.set = i => set(i, false);
  wrap.get = () => v;
  return wrap;
};

// ---------- Machine base ----------
class Machine {
  constructor(type, saved) {
    this.type = type;
    this.id = saved?.id || S.uid();
    this.volume = saved?.volume ?? 0.75;
    this.muted = !!saved?.muted;
    this.shuffle = saved?.shuffle ?? 0;
  }
  // each output of the device (drum machines have individual outs) is cabled to its mixer channel
  outFor(stem = 'main') {
    const o = this._outs ||= {};
    if (!o[stem]) { const g = o[stem] = S.ctx.createGain(); g.gain.value = this.gainVal(); g.connect(S.mixer ? S.mixer.input(this.type, stem) : S.master); }
    return o[stem];
  }
  get out() { return this.outFor('main'); }
  gainVal() { return this.muted ? 0 : this.volume * this.volume; }
  applyVol() { for (const g of Object.values(this._outs || {})) g.gain.setTargetAtTime(this.gainVal(), S.ctx.currentTime, 0.015); }
  destroy() {
    for (const o of Object.values(this._outs || {})) { o.gain.setTargetAtTime(0, S.ctx.currentTime, 0.02); setTimeout(() => o.disconnect(), 400); }
  }
  swingT(ls, t, d) { return ls % 2 ? t + d * this.shuffle * 0.5 : t; }
  base() { return { type: this.type, id: this.id, volume: this.volume, muted: this.muted, shuffle: this.shuffle }; }
  // Replace <span class="kn" data-p=".." data-c=".." data-s=".."> placeholders with live knobs
  bindKnobs(root) {
    root.querySelectorAll('.kn').forEach(ph => {
      const key = ph.dataset.p;
      const get = () => key === 'vol' ? this.volume : key === 'shuffle' ? this.shuffle : key === 'tempo' ? S.bpmToNorm(S.state.bpm) : this.p[key];
      const def = key === 'vol' ? 0.75 : key === 'shuffle' ? 0 : key === 'tempo' ? S.bpmToNorm(120) : (this.defaults?.[key] ?? 0.5);
      const k = S.knob({
        cls: ph.dataset.c || '', size: +ph.dataset.s || 40, value: get(), def, label: ph.dataset.l || key,
        onChange: v => {
          if (key === 'vol') { this.volume = v; this.applyVol(); }
          else if (key === 'shuffle') this.shuffle = v;
          else if (key === 'tempo') S.setBpm(S.normToBpm(v), k);
          else { this.p[key] = v; this.onParam?.(key, v); }
          S.saveSoon();
        }
      });
      if (key === 'tempo') S.tempoKnobs.add(k);
      ph.replaceWith(k);
    });
  }
}
S.Machine = Machine;

// Decorative note-value bars that sit above the step buttons on the originals
S.noteBars = () => `<div class="nbars">
  <div class="nb" style="grid-column:1/7">♪ ⁀ ♪ ⁀ ♪</div><div class="nb" style="grid-column:7/12">♪ ⁀ ♪ ⁀ ♪</div><div class="nb" style="grid-column:12/17">♪ ⁀ ♪ ⁀ ♪</div>
  <div class="nb" style="grid-column:1/5">♪ ♪</div><div class="nb" style="grid-column:5/9">♪ ♪</div><div class="nb" style="grid-column:9/13">♪ ♪</div><div class="nb" style="grid-column:13/17">♪ ♪</div>
  <div class="nb" style="grid-column:1/9">♩</div><div class="nb" style="grid-column:9/17">♩</div>
  </div>`;

// ---------- Persistence ----------
const KEY = 'retro-studio-v1';
S.save = () => {
  try { localStorage.setItem(KEY, JSON.stringify({ bpm: S.state.bpm, master: S.state.master, machines: S.machines.map(m => m.serialize()), mixer: S.mixer?.serialize(), ...(S.saveExtra?.() || {}) })); } catch (e) { /* storage unavailable */ }
};
let saveT;
S.saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(S.save, 400); };
// in-page confirmation dialog (the viewer's frame refuses window.confirm)
S.confirm = (text, ok = 'OK', cancel = 'Abbrechen') => new Promise(res => {
  const d = S.h(`<div class="dlg" role="dialog" aria-modal="true"><div class="dlgbox"><p></p><div class="dlgb"><button class="no"></button><button class="yes pri"></button></div></div></div>`);
  d.querySelector('p').textContent = text; d.querySelector('.no').textContent = cancel; d.querySelector('.yes').textContent = ok;
  const done = v => { d.remove(); document.body.classList.remove('modal'); removeEventListener('keydown', key, true); res(v); };
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
  d.querySelector('.no').onclick = () => done(false); d.querySelector('.yes').onclick = () => done(true);
  d.addEventListener('pointerdown', e => { if (e.target === d) done(false); });
  addEventListener('keydown', key, true);
  document.body.appendChild(d); document.body.classList.add('modal'); d.querySelector('.yes').focus();
});
S.load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } };
})();
