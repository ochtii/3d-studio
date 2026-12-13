// Drum machines: shared sequencer + three front panels (606, 808, 909)
(() => {
'use strict';
const S = Studio, V = S.V;

class DrumMachine extends S.Machine {
  constructor(spec, saved) {
    super(spec.type, saved);
    this.spec = spec;
    this.defaults = spec.defaults;
    this.p = Object.assign({}, spec.defaults, saved?.p);
    this.extra = Object.assign(JSON.parse(JSON.stringify(spec.extra || {})), saved?.extra);
    const pre = spec.presets();
    this.patterns = Array.from({ length: spec.nPatterns }, (_, i) => this.norm(saved?.patterns?.[i] || pre[i]));
    this.cur = saved?.cur ?? 0;
    this.queued = null;
    this.sel = spec.tracks[1];
    this.playStep = -1;
    this.order = spec.tracks.filter(t => t !== 'AC' && t !== 'OH').concat(spec.tracks.includes('OH') ? ['OH'] : []);
  }
  norm(pat) {
    const o = {};
    for (const tr of this.spec.tracks) o[tr] = (pat && pat[tr] && pat[tr].length === 16) ? pat[tr].slice() : Array(16).fill(0);
    return o;
  }
  serialize() { return { ...this.base(), p: this.p, extra: this.extra, patterns: this.patterns, cur: this.cur }; }
  get pat() { return this.patterns[this.cur]; }
  selectPattern(i) {
    if (S.clock.playing && i !== this.cur) this.queued = i; else { this.cur = i; this.queued = null; }
    this.ui.refresh(); S.saveSoon();
  }
  toggleStep(k) {
    const tr = this.pat[this.sel];
    tr[k] = this.spec.threeLevel && this.sel !== 'AC' ? (tr[k] + 1) % 3 : (tr[k] ? 0 : 1);
    if (tr[k] && !S.clock.playing) this.audition(this.sel, tr[k] === 2);
    this.ui.refresh(); S.saveSoon();
  }
  selectInst(id, audition = true) {
    this.sel = id; this.ui.refresh();
    if (audition && id !== 'AC') this.audition(id);
  }
  clearPattern() { this.patterns[this.cur] = this.norm(null); this.ui.refresh(); S.saveSoon(); }
  copy() { DrumMachine.clip[this.type] = JSON.parse(JSON.stringify(this.pat)); }
  paste() { const c = DrumMachine.clip[this.type]; if (c) { this.patterns[this.cur] = this.norm(c); this.ui.refresh(); S.saveSoon(); } }
  audition(id, acc = false) { S.ensureAudio(); this.spec.voice(this, id, S.ctx.currentTime + 0.005, acc ? 1 : 0); }
  schedule(step, time, d) {
    const ls = step % 16;
    if (ls === 0 && this.queued != null) {
      this.cur = this.queued; this.queued = null;
      S.ui(() => this.ui.refresh(), time);
    }
    const t = this.swingT(ls, time, d), pat = this.pat, ac = pat.AC ? pat.AC[ls] : 0;
    for (const tr of this.order) {
      const v = pat[tr][ls];
      if (v) this.spec.voice(this, tr, t, (v === 2 ? 1 : 0) + (ac ? 1 : 0));
    }
    S.ui(() => { this.playStep = ls; this.ui.step(ls); }, t);
  }
  onStart() { this.playStep = -1; }
  onStop() { this.playStep = -1; this.queued = null; this.ui.step(-1); this.ui.refresh(); }
  render() {
    const el = this.spec.render(this);
    this.bindKnobs(el);
    this.el = el;
    this.ui.refresh();
    return el;
  }
}
DrumMachine.clip = {};
S.DrumMachine = DrumMachine;

// Common wiring for the 16 step buttons
function wireSteps(m, root, { onStepClick } = {}) {
  const btns = [...root.querySelectorAll('[data-step]')];
  const leds = btns.map(b => b.querySelector('.led') || root.querySelector(`[data-led="${b.dataset.step}"]`));
  btns.forEach((b, i) => b.addEventListener('click', () => (onStepClick ? onStepClick(i) : m.toggleStep(i))));
  return { btns, leds };
}

// ====================================================================
//  RX-606  (silver Drumatix-style box)
// ====================================================================
const T606 = ['AC', 'BD', 'SD', 'LT', 'HT', 'CY', 'OH', 'CH'];
const spec606 = {
  type: '606', name: 'RX-606', nPatterns: 16, tracks: T606, voice: V.k606,
  defaults: { lvAC: 0.6, lvBD: 0.8, lvSD: 0.7, lvTM: 0.7, lvCY: 0.6, lvHH: 0.7 },
  extra: { mode: 3, group: 0 },
  presets() {
    const P = S.pat;
    return [
      { BD: P('x...x...x...x...'), SD: P('....x.......x...'), CH: P('x.x.x.x.x.x.x.x.'), OH: P('..............x.'), AC: P('x...x...x...x...') },
      { BD: P('x..x..x...x..x..'), SD: P('....x..x....x...'), CH: P('xxxxxxxxxxxxxxxx'), AC: P('x.x.x.x.x.x.x.x.'), CY: P('x...............') },
      { BD: P('x.....x.x.......'), SD: P('....x.......x.xx'), LT: P('..........x.....'), HT: P('...........x....'), CH: P('x.x.x.x.x.x.x...'), OH: P('..............x.') },
    ];
  },
  render(m) {
    const kn = (k, l) => `<div class="kc"><label>${S.abbr(l)}</label><span class="kn" data-p="lv${k}" data-c="k-606" data-s="36" data-l="${l} level"></span></div>`;
    const el = S.h(`<div class="machine m606" style="--panel:#cfcfca">
      <div class="r1">
        <div class="tiny tl"><span>▲ RUN/STOP (DP-2)</span><span>INPUT ▲ OUTPUT</span><span class="ra">SYNC ▲</span></div>
        <div class="logo606">RETROLAB</div>
        <div class="lv606">${kn('AC', 'ACcent')}${kn('BD', 'BassDrum')}${kn('SD', 'SnareDrum')}${kn('TM', 'L.H.Tom')}${kn('CY', 'CYmbal')}${kn('HH', 'O.C.HiHat')}</div>
        <div class="tiny tr"><span>▲LT ▲HT</span><span>TRIGGER OUT &nbsp; HEADPHONE &nbsp; OUTPUT &nbsp; DC 9V</span></div>
        <div class="name606">Drumbox</div>
      </div>
      <div class="r2">
        <div class="tempo kc"><label>TEMPO</label><span class="kn" data-p="tempo" data-c="k-606 big" data-s="64" data-l="Tempo"></span><div class="sf"><span>SLOW</span><span>FAST</span></div></div>
        <div class="isel"><div class="ttl"><span class="inv">TRACK</span> INSTRUMENT</div><div data-isel></div></div>
        <div class="msel"><div class="ttl">MODE</div><div data-msel></div>
          <div class="brk b1">TRACK</div><div class="brk b2">PATTERN</div></div>
        <div class="model"><div class="mn">RX-606</div><div class="cc">Computer Controlled</div></div>
        <div class="volume kc"><label>VOLUME</label><span class="kn" data-p="vol" data-c="k-606 big" data-s="64" data-l="Volume"></span><div class="sf"><span>POWER SW OFF</span><span>MAX</span></div></div>
      </div>
      <div class="r3">
        <div class="lc">
          <div class="blk"><div class="hd"><span class="inv">D.C.</span> BAR RESET</div><div class="lbl">PATTERN CLEAR</div><button class="b606" data-act="clear" title="Pattern löschen"></button></div>
          <div class="blk"><div class="hd">RUN <i class="led" data-runled></i> BATTERY</div><button class="b606 big" data-act="run" title="Start/Stop"></button><div class="lbl">RUN/STOP</div></div>
        </div>
        <div class="scale"><div class="sc"><span>4•</span><span>3•</span><span>2•</span><span>1•</span></div><div class="lbl">SCALE</div><div class="lbl">FUNCTION</div><button class="b606 thin" data-act="copy" title="Pattern kopieren / Shift: einfügen"></button></div>
        <div class="seq">
          ${S.noteBars()}
          <div class="row">${Array.from({ length: 16 }, (_, i) => `<div class="stc"><i class="led" data-led="${i}"></i><button class="st606" data-step="${i}" aria-label="Step ${i + 1}"></button></div>`).join('')}</div>
          <div class="row nums">${Array.from({ length: 16 }, (_, i) => `<span>${i + 1}</span>`).join('')}</div>
          <div class="row bar">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '100', '200', '/', '/', 'DEL', 'INS'].map(x => `<span><em>${x}</em></span>`).join('')}</div>
          <div class="ls">LAST STEP ⇨</div><div class="bl">BAR ⇨</div>
        </div>
        <div class="rc">
          <div class="blk pg"><div class="hd">𝄞</div><div class="pgl"><span>I <i class="led" data-g="0"></i></span><span><i class="led" data-g="1"></i> II</span></div><button class="b606" data-act="group" title="Pattern-Gruppe I/II"></button><div class="lbl">PATTERN GROUP</div></div>
          <div class="blk"><div class="hd"><span class="inv">D.S.</span></div><button class="b606 big wide" data-act="next" title="Nächstes Pattern"></button><div class="lbl"><span class="boxed">WRITE/NEXT</span><br>TAP<br>STEP RESET</div></div>
        </div>
      </div>
    </div>`);
    // instrument selector
    const ip = [['AC', 1, -128], ['BD', 2, -100], ['SD', 3, -72], ['LT', 4, -38], ['HT', 5, 38], ['CY', 6, 72], ['OH', 7, 100], ['CH', 8, 128]];
    const isel = S.selector({
      cls: 'k-606sel', size: 62, radius: 50, label: 'Instrument',
      positions: ip.map(([id, n, a]) => ({ a, html: a < 0 ? `${id} <span class="nbox">${n}</span>` : `<span class="nbox">${n}</span> ${id}` })),
      value: T606.indexOf(m.sel), onChange: i => m.selectInst(T606[i])
    });
    el.querySelector('[data-isel]').replaceWith(isel);
    const modes = ['WRITE', 'PLAY', 'PLAY', 'WRITE'];
    const msel = S.selector({
      cls: 'k-606sel', size: 62, radius: 50, label: 'Mode', value: m.extra.mode,
      positions: modes.map((l, i) => ({ a: [48, 76, 104, 132][i], html: i === 0 ? `<span class="inv">${l}</span>` : l })),
      onChange: i => { m.extra.mode = i; m.ui.refresh(); S.saveSoon(); }
    });
    el.querySelector('[data-msel]').replaceWith(msel);
    const { leds } = wireSteps(m, el, {
      onStepClick: i => {
        if (m.extra.mode === 3) m.toggleStep(i);
        else if (i < 8) m.selectPattern(m.extra.group * 8 + i);
      }
    });
    const runLed = el.querySelector('[data-runled]'), gl = el.querySelectorAll('[data-g]');
    el.querySelector('[data-act=run]').onclick = S.toggle;
    el.querySelector('[data-act=clear]').onclick = () => m.clearPattern();
    el.querySelector('[data-act=copy]').onclick = e => e.shiftKey ? m.paste() : m.copy();
    el.querySelector('[data-act=group]').onclick = () => { m.extra.group ^= 1; m.ui.refresh(); S.saveSoon(); };
    el.querySelector('[data-act=next]').onclick = () => m.selectPattern((m.cur + 1) % 16);
    m.ui = {
      refresh() {
        isel.set(T606.indexOf(m.sel));
        const write = m.extra.mode === 3, tr = m.pat[m.sel];
        leds.forEach((l, i) => {
          const on = write ? !!tr[i] : (i < 8 && (m.queued ?? m.cur) === m.extra.group * 8 + i);
          l.classList.toggle('on', on);
          l.classList.toggle('blink', !write && m.queued != null && m.queued === m.extra.group * 8 + i);
        });
        gl.forEach(g => g.classList.toggle('on', +g.dataset.g === m.extra.group));
        runLed.classList.toggle('on', S.clock.playing);
        el.classList.toggle('playmode', !write);
      },
      step(ls) {
        leds.forEach((l, i) => l.classList.toggle('cur', i === ls && m.extra.mode === 3));
        runLed.classList.toggle('on', ls >= 0 && ls % 4 < 2);
      }
    };
    return el;
  }
};

// ====================================================================
//  RX-808  (black Rhythm Composer)
// ====================================================================
const T808 = ['AC', 'BD', 'SD', 'LT', 'MT', 'HT', 'RS', 'CP', 'CB', 'CY', 'OH', 'CH'];
const spec808 = {
  type: '808', name: 'RX-808', nPatterns: 8, tracks: T808, voice: V.k808,
  defaults: { AC: 0.6, BDl: 0.85, BDt: 0.4, BDd: 0.5, SDl: 0.7, SDt: 0.5, SDs: 0.6, LTl: 0.7, LTt: 0.5, MTl: 0.7, MTt: 0.5, HTl: 0.7, HTt: 0.5, RSl: 0.65, CPl: 0.7, CBl: 0.6, CYl: 0.55, CYt: 0.5, CYd: 0.5, OHl: 0.6, OHd: 0.4, CHl: 0.65 },
  extra: { sw: { LT: false, MT: false, HT: false, RS: false, CP: false } },
  presets() {
    const P = S.pat;
    return [
      { BD: P('x.....x...x.....'), SD: P('....x.......x...'), CP: P('....x.......x...'), CH: P('x.xxx.x.x.xxx.x.'), OH: P('......x.......x.'), CB: P('..x.......x.....'), AC: P('x...x...x...x...') },
      { BD: P('x......xx.x.....'), SD: P('....x.......x..x'), CH: P('x.x.x.x.x.x.x.x.'), RS: P('..x.....x.....x.'), AC: P('....x.......x...') },
      { BD: P('x...x...x...x...'), CP: P('....x.......x...'), OH: P('..x...x...x...x.'), CH: P('x...x...x...x...'), MT: P('.....x.......x..'), CB: P('...x.......x....') },
      { BD: P('x.........x.....'), SD: P('....x.......x...'), LT: P('x..x..x.........'), MT: P('..........x..x..'), HT: P('..x.....x.....x.'), CH: P('xxxxxxxxxxxxxxxx'), CY: P('x...............') },
    ];
  },
  render(m) {
    const cols = [
      ['AC', 'ACcent', [['AC', 'LEVEL', 'k-808r']]],
      ['BD', 'BassDrum', [['BDl', 'LEVEL', 'k-808r'], ['BDt', 'TONE', 'k-808w'], ['BDd', 'DECAY', 'k-808w']]],
      ['SD', 'SnareDrum', [['SDl', 'LEVEL', 'k-808r'], ['SDt', 'TONE', 'k-808w'], ['SDs', 'SNAPPY', 'k-808w']]],
      ['LT', 'LowTom', [['LTl', 'LEVEL', 'k-808r'], ['LTt', 'TUNING', 'k-808w']], 'LowConga'],
      ['MT', 'MidTom', [['MTl', 'LEVEL', 'k-808r'], ['MTt', 'TUNING', 'k-808w']], 'MidConga'],
      ['HT', 'HiTom', [['HTl', 'LEVEL', 'k-808r'], ['HTt', 'TUNING', 'k-808w']], 'HiConga'],
      ['RS', 'RimShot', [['RSl', 'LEVEL', 'k-808r']], 'CLaves'],
      ['CP', 'handClaP', [['CPl', 'LEVEL', 'k-808r']], 'MAracas'],
      ['CB', 'CowBell', [['CBl', 'LEVEL', 'k-808r']]],
      ['CY', 'CYmbal', [['CYl', 'LEVEL', 'k-808r'], ['CYt', 'TONE', 'k-808w'], ['CYd', 'DECAY', 'k-808w']]],
      ['OH', 'OpenHihat', [['OHl', 'LEVEL', 'k-808r'], ['OHd', 'DECAY', 'k-808w']]],
      ['CH', 'ClsdHihat', [['CHl', 'LEVEL', 'k-808r']]],
    ];
    const colors = ['#e8382b', '#e8382b', '#e8382b', '#e8382b', '#f0752a', '#f0752a', '#f0752a', '#f0752a', '#f2c230', '#f2c230', '#f2c230', '#f2c230', '#ece6d2', '#ece6d2', '#ece6d2', '#ece6d2'];
    const under = ['BD', 'SD', 'LT', 'MT', 'HT', 'RS', 'CP', 'CB', 'CY', 'OH', 'CH', 'AC', '', '', '', ''];
    const el = S.h(`<div class="machine m808" style="--panel:#262626">
      <div class="top808">
        <div class="l808">
          <div class="lrow"><button class="mini" data-act="clear">CLEAR</button><div class="lcd" data-lcd>RX-808 Studio</div></div>
          <div class="lrow"><span class="t">PATTERN</span><div class="lcd sm" data-plcd>▸ A</div></div>
          <div class="lrow"><span class="t">KIT</span><div class="lcd sm">▸ Analog Kit</div></div>
          <div class="lmid">
            <div class="kc vol"><span class="kn" data-p="vol" data-c="k-808big" data-s="78" data-l="Volume"></span><label>VOLUME</label></div>
            <div class="isw"><div class="t">INSTRUMENT SELECT</div><div data-isel></div></div>
          </div>
          <div class="kc shf"><label>SHUFFLE</label><span class="kn" data-p="shuffle" data-c="k-808blk" data-s="34" data-l="Shuffle"></span></div>
        </div>
        <div class="r808">
          <div class="cols">${cols.map(([id, name, kk, alt]) => `<div class="col" data-col="${id}">
            ${[0, 1, 2].map(r => kk[r] ? `<div class="kc"><label>${kk[r][1]}</label><span class="kn" data-p="${kk[r][0]}" data-c="${kk[r][2]}" data-s="30" data-l="${name} ${kk[r][1].toLowerCase()}"></span></div>` : '<div class="kc empty"></div>').join('')}
            <div class="swrow">${alt ? `<div class="chip alt">${S.abbr(alt)}</div><button class="sw808" data-sw="${id}" title="${alt} / ${name}"><i></i></button>` : ''}</div>
            <button class="chip" data-chip="${id}">${S.abbr(name)}</button>
          </div>`).join('')}</div>
          <div class="brand808"><span class="rc">Rhythm Composer</span> <span class="mdl">RX-808</span><div class="cc">Computer Controlled</div></div>
          <div class="logo808">RETROLAB</div>
        </div>
      </div>
      <div class="bot808">
        <div class="pb">
          <div class="fn"><button class="mini" data-act="copy">COPY</button><button class="mini" data-act="paste">PASTE</button><button class="mini" data-act="clear2">CLEAR</button></div>
          <div class="abc">${'ABCDEFGH'.split('').map((c, i) => `<button class="pat808" data-pat="${i}">${c}</button>`).join('')}</div>
          <button class="ss808" data-act="run">START<br>STOP</button>
        </div>
        <div class="seq">
          ${S.noteBars()}
          <div class="row">${colors.map((c, i) => `<button class="st808" data-step="${i}" style="--c:${c}" aria-label="Step ${i + 1}"><span class="n">${i + 1}</span><i class="led"></i></button>`).join('')}</div>
          <div class="row lab">${under.map(u => u ? `<button class="ul" data-u="${u}">${u}</button>` : '<span></span>').join('')}</div>
        </div>
      </div>
    </div>`);
    const isel = S.selector({
      cls: 'k-808blk', size: 46, radius: 42, label: 'Instrument select', value: T808.indexOf(m.sel),
      positions: T808.map((id, i) => ({ a: -150 + i * (300 / 11), label: id })),
      onChange: i => m.selectInst(T808[i])
    });
    el.querySelector('[data-isel]').replaceWith(isel);
    const { btns } = wireSteps(m, el);
    const pats = [...el.querySelectorAll('[data-pat]')], plcd = el.querySelector('[data-plcd]');
    pats.forEach(b => b.onclick = () => m.selectPattern(+b.dataset.pat));
    el.querySelectorAll('[data-u],[data-chip]').forEach(b => b.onclick = () => m.selectInst(b.dataset.u || b.dataset.chip));
    el.querySelectorAll('[data-sw]').forEach(b => {
      const id = b.dataset.sw;
      b.classList.toggle('on', m.extra.sw[id]);
      b.onclick = () => { m.extra.sw[id] = !m.extra.sw[id]; b.classList.toggle('on', m.extra.sw[id]); m.audition(id); S.saveSoon(); };
    });
    el.querySelector('[data-act=run]').onclick = S.toggle;
    el.querySelector('[data-act=clear]').onclick = el.querySelector('[data-act=clear2]').onclick = () => m.clearPattern();
    el.querySelector('[data-act=copy]').onclick = () => m.copy();
    el.querySelector('[data-act=paste]').onclick = () => m.paste();
    const chips = el.querySelectorAll('[data-chip],[data-u]');
    m.ui = {
      refresh() {
        isel.set(T808.indexOf(m.sel));
        const tr = m.pat[m.sel];
        btns.forEach((b, i) => b.classList.toggle('on', !!tr[i]));
        pats.forEach((b, i) => { b.classList.toggle('on', i === m.cur); b.classList.toggle('blink', i === m.queued); });
        chips.forEach(c => c.classList.toggle('sel', (c.dataset.chip || c.dataset.u) === m.sel));
        plcd.textContent = '▸ ' + 'ABCDEFGH'[m.cur] + (m.queued != null ? ' → ' + 'ABCDEFGH'[m.queued] : '');
      },
      step(ls) { btns.forEach((b, i) => b.classList.toggle('cur', i === ls)); }
    };
    return el;
  }
};

// ====================================================================
//  RX-909  (light grey Rhythm Composer)
// ====================================================================
const T909 = ['AC', 'BD', 'SD', 'LT', 'MT', 'HT', 'RS', 'CP', 'CH', 'OH', 'CR', 'RD'];
const spec909 = {
  type: '909', name: 'RX-909', nPatterns: 8, tracks: T909, voice: V.k909, threeLevel: true,
  defaults: { TA: 0.6, BDt: 0.4, BDl: 0.85, BDa: 0.5, BDd: 0.45, SDt: 0.5, SDl: 0.7, SDn: 0.5, SDs: 0.6, LTt: 0.5, LTl: 0.7, LTd: 0.5, MTt: 0.5, MTl: 0.7, MTd: 0.5, HTt: 0.5, HTl: 0.7, HTd: 0.5, RSl: 0.6, CPl: 0.7, HHl: 0.65, CHd: 0.3, OHd: 0.45, CRl: 0.55, RDl: 0.5, CRt: 0.5, RDt: 0.5 },
  presets() {
    const P = S.pat;
    return [
      { BD: P('X...X...X...X...'), OH: P('..X...X...X...X.'), CH: P('x..xx..xx..xx..x'), CP: P('....x.......x...') },
      { BD: P('X...X...X...X..x'), SD: P('....X.......X.x.'), CH: P('xxXxxxXxxxXxxxXx'), RS: P('...x..x....x....'), CR: P('X...............') },
      { BD: P('X..x..X...X..x..'), CP: P('....X.......X...'), OH: P('..x...x...x...x.'), RD: P('x.x.x.x.x.x.x.x.'), LT: P('.............x..'), MT: P('..............x.'), HT: P('...............x') },
      { BD: P('X...X...X...X...'), SD: P('................'), CH: P('x.x.x.x.x.x.x.x.'), OH: P('................'), AC: P('x...x...x...x...') },
    ];
  },
  render(m) {
    const sect = (title, rows, cls = '') => `<div class="sec ${cls}"><div class="sh">${title}</div><div class="sk">${rows.map(r => `<div class="kr">${r.map(([k, l]) => `<div class="kc"><label>${l}</label><span class="kn" data-p="${k}" data-c="k-909" data-s="32" data-l="${title} ${l.toLowerCase()}"></span></div>`).join('')}</div>`).join('')}</div></div>`;
    const groups = [['BASS DRUM', [0, 1], 'BD'], ['SNARE DRUM', [2, 3], 'SD'], ['LOW TOM', [4, 5], 'LT'], ['MID TOM', [6, 7], 'MT'], ['HI TOM', [8, 9], 'HT'], ['RIM', [10], 'RS'], ['CLAP', [11], 'CP']];
    const el = S.h(`<div class="machine m909" style="--panel:#e9e7e2">
      <div class="logo909">RETROLAB</div>
      <div class="secs">
        ${sect('TOTAL ACCENT', [[['TA', 'LEVEL']]], 'w1')}
        ${sect('BASS DRUM', [[['BDt', 'TUNE'], ['BDl', 'LEVEL']], [['BDa', 'ATTACK'], ['BDd', 'DECAY']]])}
        ${sect('SNARE DRUM', [[['SDt', 'TUNE'], ['SDl', 'LEVEL']], [['SDn', 'TONE'], ['SDs', 'SNAPPY']]])}
        ${sect('LOW TOM', [[['LTt', 'TUNE'], ['LTl', 'LEVEL']], [['LTd', 'DECAY']]])}
        ${sect('MID TOM', [[['MTt', 'TUNE'], ['MTl', 'LEVEL']], [['MTd', 'DECAY']]])}
        ${sect('HI TOM', [[['HTt', 'TUNE'], ['HTl', 'LEVEL']], [['HTd', 'DECAY']]])}
        ${sect('RIM', [[['RSl', 'LEVEL']]], 'w1')}
        ${sect('CLAP', [[['CPl', 'LEVEL']]], 'w1')}
        ${sect('HI HAT', [[['HHl', 'LEVEL']], [['CHd', 'CH DECAY'], ['OHd', 'OH DECAY']]])}
        ${sect('CYMBAL', [[['CRl', 'CRASH LVL'], ['RDl', 'RIDE LVL']], [['CRt', 'CRASH TUNE'], ['RDt', 'RIDE TUNE']]])}
      </div>
      <div class="mid909">
        <div class="name909">RX-909</div>
        <div class="abc">${'ABCDEFGH'.split('').map((c, i) => `<button class="pat909" data-pat="${i}">${c}</button>`).join('')}</div>
        <div class="disp">
          <div class="lrow"><span class="t">LIST</span><div class="lcd909" data-plcd>PATTERN A</div></div>
          <div class="lrow"><span class="t"></span><button class="mini9" data-act="copy">COPY</button><button class="mini9" data-act="paste">PASTE</button><button class="mini9" data-act="clear">CLEAR</button></div>
        </div>
        <div class="kc vol"><label>VOLUME</label><span class="kn" data-p="vol" data-c="k-909 big" data-s="66" data-l="Volume"></span></div>
        <div class="kc"><label>SHUFFLE</label><span class="kn" data-p="shuffle" data-c="k-909" data-s="34" data-l="Shuffle"></span></div>
        <div class="rcomp">RHYTHM COMPOSER</div>
      </div>
      <div class="bot909">
        <div class="ss"><button class="big9" data-act="start">START</button><button class="big9" data-act="stop">STOP</button>
          <div class="edit">EDIT <i class="led on"></i></div>
          <button class="acc9" data-u="AC" title="Total Accent Spur">TOTAL<br>ACCENT</button></div>
        <div class="seq">
          ${S.noteBars()}
          <div class="row">${Array.from({ length: 16 }, (_, i) => `<button class="st909" data-step="${i}" aria-label="Step ${i + 1}"><i class="led"></i><span class="n">${i + 1}</span></button>`).join('')}</div>
          <div class="row lab">
            ${groups.map(([n, st, id]) => `<button class="ul" data-u="${id}" style="grid-column:${st[0] + 1}/span ${st.length}">${n}</button>`).join('')}
            <button class="ul" data-u="CH" style="grid-column:13">CLOSED</button><button class="ul" data-u="OH" style="grid-column:14">OPEN</button>
            <button class="ul" data-u="CR" style="grid-column:15">CRASH</button><button class="ul" data-u="RD" style="grid-column:16">RIDE</button>
          </div>
          <div class="hint9">Klick: an · nochmal: Akzent · nochmal: aus</div>
        </div>
      </div>
    </div>`);
    const { btns } = wireSteps(m, el);
    const pats = [...el.querySelectorAll('[data-pat]')], plcd = el.querySelector('[data-plcd]');
    pats.forEach(b => b.onclick = () => m.selectPattern(+b.dataset.pat));
    const labs = el.querySelectorAll('[data-u]');
    labs.forEach(b => b.onclick = () => m.selectInst(b.dataset.u));
    el.querySelector('[data-act=start]').onclick = S.start;
    el.querySelector('[data-act=stop]').onclick = S.stop;
    el.querySelector('[data-act=copy]').onclick = () => m.copy();
    el.querySelector('[data-act=paste]').onclick = () => m.paste();
    el.querySelector('[data-act=clear]').onclick = () => m.clearPattern();
    const names = { AC: 'ACCENT', BD: 'BASS DRUM', SD: 'SNARE', LT: 'LOW TOM', MT: 'MID TOM', HT: 'HI TOM', RS: 'RIM', CP: 'CLAP', CH: 'CL. HAT', OH: 'OP. HAT', CR: 'CRASH', RD: 'RIDE' };
    m.ui = {
      refresh() {
        const tr = m.pat[m.sel];
        btns.forEach((b, i) => { b.classList.toggle('on', tr[i] > 0); b.classList.toggle('acc', tr[i] === 2); });
        pats.forEach((b, i) => { b.classList.toggle('on', i === m.cur); b.classList.toggle('blink', i === m.queued); });
        labs.forEach(l => l.classList.toggle('sel', l.dataset.u === m.sel));
        plcd.textContent = `PTN ${'ABCDEFGH'[m.cur]}${m.queued != null ? '>' + 'ABCDEFGH'[m.queued] : ''} · ${names[m.sel]}`;
      },
      step(ls) { btns.forEach((b, i) => b.classList.toggle('cur', i === ls)); }
    };
    return el;
  }
};

for (const sp of [spec606, spec808, spec909]) S.types[sp.type] = { name: sp.name, create: saved => new DrumMachine(sp, saved) };
})();
