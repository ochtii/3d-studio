// TR-7 reel-to-reel tape recorder: records the finished studio mix, plays it back,
// winds, trims silence at both ends and exports MP3 or WAV.
(() => {
'use strict';
const S = window.Studio;
const MAX_SEC = 600;                       // 10 minutes of tape
const T = S.tape = {
  sr: 48000, len: 0, L: null, R: null,      // recorded audio as 16-bit samples
  pos: 0,                                   // head position in frames
  mode: 'stop',                             // stop | play | rec | rew | ff
  recLevel: 0.5, outLevel: 0.75,
  el: null, reelA: [0, 0],
};
const fmt = (f, sr = T.sr, tenth = true) => {
  const s = Math.max(0, f / sr), m = Math.floor(s / 60), r = s - m * 60;
  return `${String(m).padStart(2, '0')}:${tenth ? r.toFixed(1).padStart(4, '0') : String(Math.floor(r)).padStart(2, '0')}`;
};
const toast = (...a) => S.toast?.(...a);

// ---------------------------------------------------------------- storage of the tape (grows as you record)
function ensureCap(n) {
  const cap = T.L ? T.L.length : 0;
  if (n <= cap) return;
  const nc = Math.min(T.sr * MAX_SEC, Math.max(n, cap * 2, T.sr * 20));
  const L = new Int16Array(nc), R = new Int16Array(nc);
  if (T.L) { L.set(T.L.subarray(0, T.len)); R.set(T.R.subarray(0, T.len)); }
  T.L = L; T.R = R;
}
const toI16 = v => (v = v < -1 ? -1 : v > 1 ? 1 : v, v < 0 ? v * 32768 : v * 32767) | 0;
function append(l, r) {
  if (!T.capturing) return;
  const max = T.sr * MAX_SEC, n = Math.min(l.length, max - T.len);
  if (n <= 0) { if (T.mode === 'rec') { stop(); toast('Das Band ist voll (10 Minuten)'); } return; }
  ensureCap(T.len + n);
  for (let i = 0; i < n; i++) { T.L[T.len + i] = toI16(l[i]); T.R[T.len + i] = toI16(r[i]); }
  T.len += n; T.pos = T.len;
}

// ---------------------------------------------------------------- audio nodes
let A = null;
const WORKLET = `class TapeRec extends AudioWorkletProcessor{
  constructor(){super();this.on=false;this.n=0;this.L=new Float32Array(4096);this.R=new Float32Array(4096);
    this.port.onmessage=e=>{this.on=e.data;if(!this.on){this.flush();this.port.postMessage('done');}};}
  flush(){if(this.n){this.port.postMessage([this.L.slice(0,this.n),this.R.slice(0,this.n)]);this.n=0;}}
  process(ins){if(!this.on)return true;const i=ins[0],l=i&&i[0],r=i&&(i[1]||i[0]);
    for(let k=0;k<128;k++){this.L[this.n]=l?l[k]:0;this.R[this.n]=r?r[k]:0;if(++this.n===4096)this.flush();}return true;}}
registerProcessor('tape-rec',TapeRec);`;
async function audio() {
  const ctx = S.ensureAudio();
  if (A) return A;
  const inGain = ctx.createGain(), inAn = ctx.createAnalyser(), outGain = ctx.createGain(), outAn = ctx.createAnalyser(), mute = ctx.createGain();
  inAn.fftSize = outAn.fftSize = 1024; mute.gain.value = 0;
  S.mixOut.connect(inGain); inGain.connect(inAn);
  outGain.connect(outAn); outGain.connect(ctx.destination);
  A = { ctx, inGain, inAn, outGain, outAn, buf: new Float32Array(1024), src: null };
  applyLevels();
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(url);
    const node = new AudioWorkletNode(ctx, 'tape-rec', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
    node.port.onmessage = e => { if (e.data === 'done') A.onDone?.(); else append(e.data[0], e.data[1]); };
    inGain.connect(node); node.connect(mute); mute.connect(ctx.destination);
    A.setRec = on => node.port.postMessage(on);
  } catch (err) {                          // older browsers or a strict policy: fall back to a script processor
    const sp = ctx.createScriptProcessor(4096, 2, 2);
    let on = false;
    sp.onaudioprocess = e => { if (on) append(e.inputBuffer.getChannelData(0).slice(0), e.inputBuffer.getChannelData(1).slice(0)); };
    inGain.connect(sp); sp.connect(mute); mute.connect(ctx.destination);
    A.setRec = v => { on = v; if (!v) setTimeout(() => A.onDone?.(), 0); };
  }
  return A;
}
function applyLevels() {
  if (!A) return;
  const t = A.ctx.currentTime;
  A.inGain.gain.setTargetAtTime(T.recLevel * 2, t, 0.02);         // knob centre = unity
  A.outGain.gain.setTargetAtTime(T.outLevel * T.outLevel * 1.6, t, 0.02);
}

// ---------------------------------------------------------------- transport
let playT0 = 0, playPos0 = 0;
function bufferOf(a, b) {
  const n = Math.max(1, b - a), buf = A.ctx.createBuffer(2, n, T.sr), l = buf.getChannelData(0), r = buf.getChannelData(1);
  for (let i = 0; i < n; i++) { l[i] = T.L[a + i] / 32768; r[i] = T.R[a + i] / 32768; }
  return buf;
}
async function play() {
  if (T.mode === 'rec') return;
  if (!T.len) { toast('Das Band ist noch leer. Erst mit ● REC aufnehmen.'); return; }
  if (T.pos >= T.len - 10) T.pos = 0;
  stopSource(); await audio();
  const src = A.src = A.ctx.createBufferSource();
  src.buffer = bufferOf(T.pos, T.len); src.connect(A.outGain);
  playT0 = A.ctx.currentTime + 0.02; playPos0 = T.pos;
  src.start(playT0);
  src.onended = () => { if (A.src === src && T.mode === 'play') { T.pos = T.len; setMode('stop'); } };
  setMode('play');
}
async function rec() {
  if (T.mode === 'rec') return;
  stopSource(); await audio();
  if (T.len && A.ctx.sampleRate !== T.sr) {
    if (!(await S.confirm('Das Band wurde mit einer anderen Abtastrate aufgenommen. Zum Weiteraufnehmen muss es gelöscht werden.', 'Band löschen'))) return;
    T.len = 0; T.pos = 0;
  }
  T.sr = A.ctx.sampleRate;
  if (T.pos < T.len) T.len = T.pos;          // recording overwrites everything after the head
  setMode('rec');
  T.capturing = true; A.setRec(true);
  if (!S.clock.playing) S.start();          // the studio starts playing with the tape
}
function stopSource() {
  if (A?.src) { try { A.src.onended = null; A.src.stop(); } catch (_) {} A.src = null; }
}
function stop() {
  if (T.mode === 'play' && A) T.pos = Math.min(T.len, curPos());
  if (T.mode === 'rec' && A) { A.onDone = () => { A.onDone = null; T.capturing = false; draw(true); persist(); }; A.setRec(false); }
  stopSource();
  setMode('stop');
}
function wind(dir) {
  if (T.mode === 'rec') stop();
  if (T.mode === 'play') stop();
  setMode(dir < 0 ? 'rew' : 'ff');
}
function curPos() {
  if (T.mode === 'play' && A) return Math.min(T.len, playPos0 + Math.max(0, A.ctx.currentTime - playT0) * T.sr);
  return T.pos;
}
async function erase() {
  if (!T.len) return;
  if (!(await S.confirm(`Die ganze Aufnahme (${fmt(T.len, T.sr, false)}) vom Band löschen?`, 'Löschen'))) return;
  stop(); T.len = 0; T.pos = 0; persist(); draw(true);
  toast('Band gelöscht');
}
function setMode(m) {
  T.mode = m;
  if (!T.el) return;
  T.el.querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === m));
  T.el.classList.toggle('recording', m === 'rec');
  T.el.querySelector('.lmp.r').classList.toggle('on', m === 'rec');
  T.el.querySelector('.lmp.g').classList.toggle('on', m === 'play');
}

// ---------------------------------------------------------------- keep the tape between visits (IndexedDB)
const IDB = 'retro-studio-tape';
const db = () => new Promise((res, rej) => { const r = indexedDB.open(IDB, 1); r.onupgradeneeded = () => r.result.createObjectStore('t'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function persist() {
  try {
    const d = await db(), tx = d.transaction('t', 'readwrite');
    tx.objectStore('t').put(T.len ? { sr: T.sr, len: T.len, L: T.L.slice(0, T.len), R: T.R.slice(0, T.len) } : null, 'tape');
  } catch (_) { /* storage unavailable: the tape lives until the page is closed */ }
}
(async () => {
  try {
    const d = await db(), r = d.transaction('t').objectStore('t').get('tape');
    r.onsuccess = () => { const v = r.result; if (v?.len) { T.sr = v.sr; T.len = v.len; T.L = v.L; T.R = v.R; T.pos = 0; draw(true); } };
  } catch (_) {}
})();

// ---------------------------------------------------------------- panel
const reelSvg = `<svg viewBox="-100 -100 200 200" class="flange"><defs><radialGradient id="fl" cx="40%" cy="35%"><stop offset="0" stop-color="#f4f5f6"/><stop offset=".6" stop-color="#b9bcc0"/><stop offset="1" stop-color="#7d8186"/></radialGradient></defs>
  <path fill="url(#fl)" fill-rule="evenodd" d="M0-98A98 98 0 1 1 0 98A98 98 0 1 1 0-98Z${[0, 120, 240].map(a => { const r = Math.PI / 180, p = (ang, rad) => `${(Math.sin((a + ang) * r) * rad).toFixed(1)} ${(-Math.cos((a + ang) * r) * rad).toFixed(1)}`; return `M${p(-38, 30)}L${p(-44, 86)}A86 86 0 0 1 ${p(44, 86)}L${p(38, 30)}A30 30 0 0 0 ${p(-38, 30)}Z`; }).join('')}"/>
  <circle r="98" fill="none" stroke="#5d6166" stroke-width="2"/><circle r="17" fill="#2a2c2f"/><circle r="9" fill="#9a9ea3"/>
  ${[0, 120, 240].map(a => `<rect x="-3" y="-17" width="6" height="8" fill="#9a9ea3" transform="rotate(${a})"/>`).join('')}</svg>`;
T.render = () => {
  const el = S.h(`<div class="machine tape">
    <div class="deck">
      <svg class="path" viewBox="0 0 880 520"><path d=""/></svg>
      <div class="reel l"><div class="pack"></div>${reelSvg}</div>
      <div class="reel r"><div class="pack"></div>${reelSvg}</div>
      <div class="roll g1"></div><div class="roll g2"></div><div class="roll cap"></div><div class="roll pinch"></div>
      <div class="heads"><span>ERASE</span><span>REC</span><span>PLAY</span><b></b><b></b><b></b></div>
    </div>
    <div class="face">
      <div class="brand"><b>RETROLAB</b><span>TR-7</span><em>¼" STUDIO TAPE RECORDER · 38 cm/s</em></div>
      <div class="cnt"><div class="dig">00:00.0</div><div class="len">Band: 00:00 / 10:00</div><button class="rtz" data-act="zero">ANFANG</button></div>
      <div class="vus">${['L', 'R'].map(c => `<div class="tvu"><div class="tsc"><i>-20</i><i>-10</i><i>-5</i><i>0</i><i class="red">+3</i></div><div class="tndl" data-vu="${c}"></div><span>VU ${c}</span></div>`).join('')}</div>
    </div>
    <div class="ctl">
      <div class="kc"><span class="kn" data-tk="recLevel"></span><label>REC LEVEL</label></div>
      <div class="kc"><span class="kn" data-tk="outLevel"></span><label>OUTPUT</label></div>
      <div class="lamps"><span class="lmp r"></span><label>REC</label><span class="lmp g"></span><label>PLAY</label></div>
      <div class="tkeys">
        <button data-t="rew" aria-label="Zurückspulen">◀◀<small>REW</small></button>
        <button data-t="ff" aria-label="Vorspulen">▶▶<small>F.FWD</small></button>
        <button data-t="play" aria-label="Abspielen">▶<small>PLAY</small></button>
        <button data-t="stop" aria-label="Stopp">■<small>STOP</small></button>
        <button data-t="rec" class="recb" aria-label="Aufnehmen">●<small>REC</small></button>
      </div>
    </div>
    <div class="ed"><button data-act="edit">✂ SCHNITT &amp; EXPORT</button><button data-act="erase" class="er">BAND LÖSCHEN</button></div>
  </div>`);
  T.el = el;
  el.querySelectorAll('[data-tk]').forEach(ph => {
    const key = ph.dataset.tk;
    const k = S.knob({ cls: 'k-tape', size: 54, value: T[key], def: key === 'recLevel' ? 0.5 : 0.75, label: key === 'recLevel' ? 'Aufnahmepegel' : 'Wiedergabe-Lautstärke', onChange: v => { T[key] = v; applyLevels(); } });
    ph.replaceWith(k);
  });
  const act = { rew: () => wind(-1), ff: () => wind(1), play, stop, rec };
  el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => act[b.dataset.t]());
  el.querySelector('[data-act=zero]').onclick = () => { if (T.mode === 'play' || T.mode === 'rec') stop(); setMode('rew'); };
  el.querySelector('[data-act=edit]').onclick = () => { stop(); openEditor(); };
  el.querySelector('[data-act=erase]').onclick = erase;
  T.dig = el.querySelector('.dig'); T.lenEl = el.querySelector('.len');
  T.reels = [...el.querySelectorAll('.reel')]; T.packs = [...el.querySelectorAll('.pack')]; T.flanges = [...el.querySelectorAll('.flange')];
  T.path = el.querySelector('.path path'); T.ndl = [...el.querySelectorAll('.tndl')];
  setMode(T.mode); draw(true);
  return el;
};

// reels, tape path, counter, VU needles
const RC = [[210, 215], [670, 215]], GUIDE = [[300, 455], [580, 455]];
function tangent(c, r, p, side) {          // tangent point on circle c,r seen from p (side picks the outer one)
  const dx = c[0] - p[0], dy = c[1] - p[1], d = Math.hypot(dx, dy), a = Math.atan2(dy, dx), b = Math.asin(Math.min(1, r / d)) * side;
  const t = Math.sqrt(Math.max(0, d * d - r * r)), ang = a + b;
  return [p[0] + Math.cos(ang) * t, p[1] + Math.sin(ang) * t];
}
let vuL = 0, vuR = 0, lastNow = performance.now(), lastDrawn = '';
function draw(force) {
  if (!T.el) return;
  const pos = curPos(), max = T.sr * MAX_SEC, f = Math.min(1, pos / max);
  const rIn = 42, rOut = 92, ra = rIn + (rOut - rIn) * Math.sqrt(1 - f * 0.92), rb = rIn + (rOut - rIn) * Math.sqrt(0.08 + f * 0.92);
  const key = `${Math.round(pos / 1000)}|${T.len}`;
  if (force || key !== lastDrawn) {
    lastDrawn = key;
    T.dig.textContent = fmt(pos);
    T.lenEl.textContent = `Band: ${fmt(T.len, T.sr, false)} / 10:00`;
    T.packs[0].style.setProperty('--p', ra * 2 + 'px'); T.packs[1].style.setProperty('--p', rb * 2 + 'px');
    const s = 200 / 200, A1 = tangent(RC[0], ra * s, GUIDE[0], -1), B1 = tangent(RC[1], rb * s, GUIDE[1], 1);
    T.path.setAttribute('d', `M${A1[0].toFixed(1)} ${A1[1].toFixed(1)}L${GUIDE[0][0] - 14} ${GUIDE[0][1]}L${GUIDE[0][0]} ${GUIDE[0][1] + 14}L${GUIDE[1][0]} ${GUIDE[1][1] + 14}L${GUIDE[1][0] + 14} ${GUIDE[1][1]}L${B1[0].toFixed(1)} ${B1[1].toFixed(1)}`);
  }
  T.rad = [ra, rb];
}
function peak(an) {
  const b = A.buf; an.getFloatTimeDomainData(b);
  let p = 0; for (let i = 0; i < b.length; i++) { const v = Math.abs(b[i]); if (v > p) p = v; }
  return p;
}
(function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
  if (!T.el || !T.el.isConnected) return;
  // winding
  if (T.mode === 'rew' || T.mode === 'ff') {
    const v = T.sr * 24 * dt * (T.mode === 'rew' ? -1 : 1);
    T.pos = Math.max(0, Math.min(T.len, T.pos + v));
    if (T.pos === 0 || T.pos === T.len) setMode('stop');
  }
  const moving = T.mode !== 'stop';
  if (moving) {
    draw();
    const sp = (T.mode === 'rew' || T.mode === 'ff' ? 24 : 1) * (T.mode === 'rew' ? -1 : 1) * 380 * dt;   // tape speed in px/s at the reel
    T.reelA[0] += sp / T.rad[0]; T.reelA[1] += sp / T.rad[1];
    T.flanges[0].style.transform = `rotate(${T.reelA[0]}rad)`; T.flanges[1].style.transform = `rotate(${T.reelA[1]}rad)`;
  }
  // VU meters: what goes onto the tape while recording / monitoring, the tape while playing
  let l = 0, r = 0;
  if (A) {
    const an = T.mode === 'play' ? A.outAn : A.inAn;
    const p = peak(an); l = p; r = p;
  }
  const db = x => x > 1e-4 ? 20 * Math.log10(x) : -60;
  const tgt = x => Math.max(0, Math.min(1, (db(x) + 23) / 27));
  vuL += (tgt(l) - vuL) * Math.min(1, dt * 9); vuR += (tgt(r) - vuR) * Math.min(1, dt * 7);
  T.ndl[0].style.transform = `rotate(${-48 + vuL * 96}deg)`; T.ndl[1].style.transform = `rotate(${-48 + vuR * 96}deg)`;
})(performance.now());

// ---------------------------------------------------------------- editor: trim + export
let E = null;
function openEditor() {
  if (!T.len) { toast('Das Band ist leer – erst etwas aufnehmen.'); return; }
  const d = S.h(`<div class="dlg ed-dlg" role="dialog" aria-modal="true" aria-label="Band schneiden und exportieren"><div class="dlgbox wide">
    <h2>Band schneiden &amp; exportieren</h2>
    <p class="sub">Ziehe die beiden Griffe, um vorne und hinten abzuschneiden. Die graue Fläche wird nicht exportiert.</p>
    <div class="twave"><canvas></canvas><div class="wsh a"></div><div class="wsh b"></div><div class="whd in" tabindex="0" aria-label="Anfang"></div><div class="whd out" tabindex="0" aria-label="Ende"></div><div class="wph"></div></div>
    <div class="times"><span>Anfang <b class="ti"></b></span><span>Länge <b class="tl"></b></span><span>Ende <b class="to"></b></span></div>
    <div class="row">
      <button data-e="auto">Stille vorne &amp; hinten finden</button>
      <button data-e="listen">▶ Auswahl anhören</button>
      <button data-e="apply">Schnitt aufs Band übernehmen</button>
    </div>
    <div class="row ex">
      <label class="fmt"><input type="radio" name="fmt" value="mp3" checked> MP3 (192 kbit/s)</label>
      <label class="fmt"><input type="radio" name="fmt" value="wav"> WAV (16 Bit)</label>
      <input class="fn" type="text" aria-label="Dateiname">
    </div>
    <p class="note"></p>
    <div class="dlgb"><button class="no">Schließen</button><button class="yes pri">Exportieren</button></div>
  </div></div>`);
  const now = new Date(), pad = n => String(n).padStart(2, '0');
  d.querySelector('.fn').value = `retro-studio-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  document.body.appendChild(d); document.body.classList.add('modal');
  E = { d, a: 0, b: T.len, cv: d.querySelector('canvas'), src: null };
  const close = () => { stopPreview(); d.remove(); document.body.classList.remove('modal'); removeEventListener('keydown', key, true); E = null; };
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  addEventListener('keydown', key, true);
  d.querySelector('.no').onclick = close;
  d.addEventListener('pointerdown', e => { if (e.target === d) close(); });
  d.querySelector('[data-e=auto]').onclick = () => { autoTrim(); upd(); };
  d.querySelector('[data-e=listen]').onclick = preview;
  d.querySelector('[data-e=apply]').onclick = applyTrim;
  d.querySelector('.yes').onclick = doExport;
  d.querySelectorAll('[name=fmt]').forEach(r => r.onchange = note);
  // handles
  const wave = d.querySelector('.twave');
  for (const [cls, k] of [['in', 'a'], ['out', 'b']]) {
    const h = d.querySelector('.whd.' + cls);
    h.addEventListener('pointerdown', e => { e.preventDefault(); h.setPointerCapture(e.pointerId); });
    h.addEventListener('pointermove', e => {
      if (!h.hasPointerCapture(e.pointerId)) return;
      const r = wave.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * T.len;
      E[k] = k === 'a' ? Math.min(f, E.b - T.sr * 0.1) : Math.max(f, E.a + T.sr * 0.1); E[k] = Math.max(0, Math.min(T.len, E[k])); upd();
    });
    h.addEventListener('keydown', e => {
      const st = T.sr * (e.shiftKey ? 1 : 0.1);
      if (e.key === 'ArrowLeft') { E[k] = Math.max(k === 'a' ? 0 : E.a + T.sr * 0.1, E[k] - st); upd(); e.preventDefault(); }
      if (e.key === 'ArrowRight') { E[k] = Math.min(k === 'b' ? T.len : E.b - T.sr * 0.1, E[k] + st); upd(); e.preventDefault(); }
    });
  }
  new ResizeObserver(drawWave).observe(wave);
  autoTrim(); upd(); note();
}
function note() {
  if (!E) return;
  const wav = E.d.querySelector('[name=fmt]:checked').value === 'wav';
  E.d.querySelector('.note').textContent = wav && inClaude() ? 'Hinweis: Diese Seite darf .wav-Dateien nicht direkt speichern. Die WAV-Datei kommt deshalb in einer ZIP-Datei verpackt.' : '';
}
function drawWave() {
  if (!E) return;
  const cv = E.cv, w = cv.clientWidth, h = cv.clientHeight, dpr = devicePixelRatio || 1;
  cv.width = w * dpr; cv.height = h * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  g.fillStyle = '#151311'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#ff8a3a';
  const per = T.len / w;
  for (let x = 0; x < w; x++) {
    const a = Math.floor(x * per), b = Math.min(T.len, Math.floor((x + 1) * per));
    let p = 0; for (let i = a; i < b; i += 4) { const v = Math.max(Math.abs(T.L[i]), Math.abs(T.R[i])); if (v > p) p = v; }
    const y = (p / 32768) * (h / 2 - 4);
    g.fillRect(x, h / 2 - y, 1, Math.max(1, y * 2));
  }
  g.fillStyle = '#ffffff22'; g.fillRect(0, h / 2, w, 1);
}
function upd() {
  if (!E) return;
  const pa = E.a / T.len * 100, pb = E.b / T.len * 100, q = s => E.d.querySelector(s);
  q('.wsh.a').style.width = pa + '%'; q('.wsh.b').style.left = pb + '%'; q('.wsh.b').style.width = (100 - pb) + '%';
  q('.whd.in').style.left = pa + '%'; q('.whd.out').style.left = pb + '%';
  q('.ti').textContent = fmt(E.a); q('.to').textContent = fmt(E.b); q('.tl').textContent = fmt(E.b - E.a);
}
// first and last moment the music is louder than about -48 dBFS, with a little air around it
function autoTrim() {
  const th = 32768 * 0.004, pad = Math.floor(T.sr * 0.12);
  let a = 0, b = T.len - 1;
  while (a < T.len && Math.abs(T.L[a]) < th && Math.abs(T.R[a]) < th) a++;
  while (b > a && Math.abs(T.L[b]) < th && Math.abs(T.R[b]) < th) b--;
  if (a >= T.len) { E.a = 0; E.b = T.len; toast('Auf dem Band ist nur Stille'); return; }
  const tail = Math.floor(T.sr * 0.6);        // let reverb and echo tails ring out
  E.a = Math.max(0, a - pad); E.b = Math.min(T.len, b + tail);
}
async function preview() {
  if (E.src) { stopPreview(); return; }
  await audio();
  const src = E.src = A.ctx.createBufferSource();
  src.buffer = bufferOf(Math.floor(E.a), Math.floor(E.b)); src.connect(A.outGain);
  const t0 = A.ctx.currentTime, ph = E.d.querySelector('.wph'), btn = E.d.querySelector('[data-e=listen]');
  btn.textContent = '■ Anhören stoppen'; src.start();
  const run = () => { if (!E || E.src !== src) return; const f = (E.a + (A.ctx.currentTime - t0) * T.sr) / T.len; ph.style.left = f * 100 + '%'; ph.style.display = 'block'; requestAnimationFrame(run); };
  run();
  src.onended = () => { if (E?.src === src) stopPreview(); };
}
function stopPreview() {
  if (!E?.src) return;
  try { E.src.onended = null; E.src.stop(); } catch (_) {}
  E.src = null; E.d.querySelector('.wph').style.display = 'none'; E.d.querySelector('[data-e=listen]').textContent = '▶ Auswahl anhören';
}
async function applyTrim() {
  const a = Math.floor(E.a), b = Math.floor(E.b);
  if (a === 0 && b >= T.len) { toast('Es ist nichts zum Abschneiden ausgewählt'); return; }
  stopPreview();
  T.L = T.L.slice(a, b); T.R = T.R.slice(a, b); T.len = b - a; T.pos = 0;
  E.a = 0; E.b = T.len; drawWave(); upd(); draw(true); persist();
  toast(`Band geschnitten – neue Länge ${fmt(T.len)}`);
}

// ---------------------------------------------------------------- export
const inClaude = () => !!window.claude?.use;
let dlNs; const downloads = () => (dlNs ||= window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null));
if (inClaude()) downloads();
function wavBytes(a, b) {
  const n = b - a, data = new DataView(new ArrayBuffer(44 + n * 4));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); data.setUint32(4, 36 + n * 4, true); str(8, 'WAVE'); str(12, 'fmt ');
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 2, true); data.setUint32(24, T.sr, true);
  data.setUint32(28, T.sr * 4, true); data.setUint16(32, 4, true); data.setUint16(34, 16, true); str(36, 'data'); data.setUint32(40, n * 4, true);
  for (let i = 0, o = 44; i < n; i++, o += 4) { data.setInt16(o, T.L[a + i], true); data.setInt16(o + 2, T.R[a + i], true); }
  return new Uint8Array(data.buffer);
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function zipOne(name, bytes) {                // a ZIP with one stored (uncompressed) file
  let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); c = (c ^ 0xffffffff) >>> 0;
  const nm = new TextEncoder().encode(name), lh = new DataView(new ArrayBuffer(30)), ch = new DataView(new ArrayBuffer(46)), end = new DataView(new ArrayBuffer(22));
  const d = new Date(), dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(10, tm, true); lh.setUint16(12, dt, true); lh.setUint32(14, c, true); lh.setUint32(18, bytes.length, true); lh.setUint32(22, bytes.length, true); lh.setUint16(26, nm.length, true);
  ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(12, tm, true); ch.setUint16(14, dt, true); ch.setUint32(16, c, true); ch.setUint32(20, bytes.length, true); ch.setUint32(24, bytes.length, true); ch.setUint16(28, nm.length, true);
  const off = 30 + nm.length + bytes.length;
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true); end.setUint32(12, 46 + nm.length, true); end.setUint32(16, off, true);
  return new Blob([lh, nm, bytes, ch, nm, end], { type: 'application/zip' });
}
let lameP = null;
const loadLame = () => lameP ||= new Promise((res, rej) => {
  if (window.lamejs) return res(window.lamejs);
  const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js';
  s.onload = () => window.lamejs ? res(window.lamejs) : rej(new Error('lame')); s.onerror = () => { lameP = null; rej(new Error('lame')); };
  document.head.appendChild(s);
});
async function mp3Blob(a, b, prog) {
  const lame = await loadLame(), enc = new lame.Mp3Encoder(2, T.sr, 192), out = [], step = 1152 * 40;
  for (let i = a; i < b; i += step) {
    const e = Math.min(b, i + step);
    for (let j = i; j < e; j += 1152) { const k = Math.min(e, j + 1152), m = enc.encodeBuffer(T.L.subarray(j, k), T.R.subarray(j, k)); if (m.length) out.push(new Uint8Array(m)); }
    prog((e - a) / (b - a)); await new Promise(r => setTimeout(r, 0));
  }
  const m = enc.flush(); if (m.length) out.push(new Uint8Array(m));
  return new Blob(out, { type: 'audio/mpeg' });
}
async function save(name, blob) {
  if (inClaude()) {
    const dl = await downloads();
    if (!dl) throw { code: 'unavailable' };
    return dl.save({ filename: name, data: blob });
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function doExport() {
  const btn = E.d.querySelector('.yes'), nt = E.d.querySelector('.note'), fmtv = E.d.querySelector('[name=fmt]:checked').value;
  const base = (E.d.querySelector('.fn').value.trim() || 'retro-studio').replace(/[\\/:*?"<>|]+/g, '-').replace(/\.(mp3|wav|zip)$/i, '');
  const a = Math.floor(E.a), b = Math.floor(E.b);
  stopPreview(); btn.disabled = true;
  try {
    let name, blob;
    if (fmtv === 'mp3') {
      nt.textContent = 'MP3 wird kodiert … 0 %';
      blob = await mp3Blob(a, b, p => { if (E) nt.textContent = `MP3 wird kodiert … ${Math.round(p * 100)} %`; });
      name = base + '.mp3';
    } else {
      const wav = wavBytes(a, b);
      if (inClaude()) { blob = zipOne(base + '.wav', wav); name = base + '.zip'; } else { blob = new Blob([wav], { type: 'audio/wav' }); name = base + '.wav'; }
    }
    if (!E) return;
    nt.textContent = 'Datei wird übergeben …';
    await save(name, blob);
    if (E) nt.textContent = `Gespeichert: ${name} (${(blob.size / 1048576).toFixed(1)} MB)`;
  } catch (e) {
    const c = e?.code;
    const msg = c === 'declined' ? 'Speichern abgebrochen.' : c === 'rate_limited' ? 'Es ist schon ein Speichern-Dialog offen. Bitte kurz warten und nochmal versuchen.'
      : c === 'unavailable' || c === 'host_unavailable' || c === 'not_granted' ? 'Speichern ist in dieser Ansicht nicht möglich. Öffne das Studio im Browser auf claude.ai.'
      : e?.message === 'lame' ? 'Der MP3-Encoder konnte nicht geladen werden. Versuch es mit WAV.' : 'Export fehlgeschlagen.';
    if (E) nt.textContent = msg;
  } finally { if (E) btn.disabled = false; }
}
})();
