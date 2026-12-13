// Analog-style drum synthesis for the three drum machines (no samples)
(() => {
'use strict';
const S = Studio;
const V = S.V = {};

V.osc = (type, f, t, stop) => { const o = S.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.start(t); o.stop(stop); return o; };
V.gain = v => { const g = S.ctx.createGain(); g.gain.value = v; return g; };
V.filt = (type, f, q = 0.707) => { const b = S.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
V.noise = (t, stop) => { const s = S.ctx.createBufferSource(); s.buffer = S.noiseBuf; s.loop = true; s.start(t, Math.random() * 1.5); s.stop(stop); return s; };
// attack then exponential decay; dur = time to fall ~80 dB
V.env = (g, t, peak, dur, att = 0.001) => {
  const p = g.gain;
  peak = Math.max(peak, 0.0002);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + att);
  p.exponentialRampToValueAtTime(0.0001, t + att + dur);
  p.setValueAtTime(0, t + att + dur + 0.001);
};
V.chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; };
const curves = {};
V.shaper = k => {
  const w = S.ctx.createWaveShaper();
  if (!curves[k]) { const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; c[i] = Math.tanh(x * k) / Math.tanh(k); } curves[k] = c; }
  w.curve = curves[k];
  return w;
};

// Pitched hit: sine/triangle with pitch sweep f0 -> f1
function tone(type, f0, f1, sweep, t, dec, peak, dest, att = 0.001) {
  const o = V.osc(type, f0, t, t + att + dec + 0.05);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + sweep);
  const g = V.gain(0); V.env(g, t, peak, dec, att);
  o.connect(g); g.connect(dest);
  return o;
}
// Filtered noise burst
function noiseHit(t, dec, peak, filters, dest, att = 0.001) {
  const n = V.noise(t, t + att + dec + 0.05);
  const last = filters.length ? V.chain(n, ...filters) : n;
  const g = V.gain(0); V.env(g, t, peak, dec, att);
  last.connect(g); g.connect(dest);
  return g;
}
// Six square oscillators -> the classic metallic cymbal/hihat source
function metal(t, stop, freqs, lvl = 0.15) {
  const sum = V.gain(lvl);
  for (const f of freqs) V.osc('square', f, t, stop).connect(sum);
  return sum;
}
// Hand clap: a few rapid noise bursts followed by a reverberant tail
function clap(t, peak, freq, tail, dest) {
  const n = V.noise(t, t + tail + 0.1);
  const bp = V.filt('bandpass', freq, 1.3), hp = V.filt('highpass', 600);
  const g = V.gain(0), p = g.gain;
  p.setValueAtTime(0, t);
  [0, 0.011, 0.022].forEach(o => { p.setValueAtTime(peak, t + o); p.exponentialRampToValueAtTime(peak * 0.08, t + o + 0.0095); });
  p.setValueAtTime(peak * 0.85, t + 0.031);
  p.exponentialRampToValueAtTime(0.0001, t + 0.031 + tail);
  V.chain(n, hp, bp, g, dest);
}
// Hihat choke: CH cuts a ringing OH
function chokeOH(m, t) { if (m.ohChoke) { const p = m.ohChoke.gain; p.setValueAtTime(1, t); p.setTargetAtTime(0, t, 0.006); m.ohChoke = null; } }
function chokeNode(m) { const c = V.gain(1); m.ohChoke = c; return c; }

const M808 = [205.3, 304.4, 369.6, 522.7, 540, 800];
const sq = v => v * v;

// ---------- RX-808 ----------
V.k808 = (m, tr, t, acc) => {
  const p = m.p, out = m.outFor(S.STEM[tr] || 'main'), sw = m.extra.sw;
  const A = 1 + (acc ? p.AC * 0.9 : 0);
  const L = k => sq(p[k]) * A;
  switch (tr) {
    case 'BD': {
      const dec = 0.3 + p.BDd * 1.9;
      tone('sine', 96, 51, 0.045, t, dec, 1.15 * L('BDl'), out);
      noiseHit(t, 0.014, (0.08 + 0.5 * p.BDt) * L('BDl'), [V.filt('lowpass', 250 + p.BDt * 3800)], out, 0.0005);
      break;
    }
    case 'SD': {
      const l = L('SDl');
      tone('sine', 190, 180, 0.03, t, 0.2, (0.25 + 0.55 * (1 - p.SDt)) * l, out);
      tone('sine', 345, 330, 0.03, t, 0.14, (0.2 + 0.55 * p.SDt) * l, out);
      noiseHit(t, 0.2 + 0.12 * p.SDs, (0.1 + 0.8 * p.SDs) * 0.7 * l, [V.filt('highpass', 1800), V.filt('lowpass', 9500)], out);
      break;
    }
    case 'LT': case 'MT': case 'HT': {
      const i = ['LT', 'MT', 'HT'].indexOf(tr), tune = p[tr + 't'], l = L(tr + 'l');
      if (sw[tr]) { // conga
        const f = [165, 250, 370][i] * (0.85 + 0.3 * tune);
        tone('sine', f * 1.07, f, 0.02, t, [0.32, 0.27, 0.22][i], 0.85 * l, out);
      } else {
        const f = [82, 120, 168][i] * (0.8 + 0.4 * tune);
        tone('sine', f * 1.25, f, 0.1, t, [0.9, 0.75, 0.6][i], 0.9 * l, out);
        noiseHit(t, 0.08, 0.06 * l, [V.filt('lowpass', 1600)], out);
      }
      break;
    }
    case 'RS': {
      const l = L('RSl');
      if (sw.RS) { tone('sine', 2500, 2450, 0.01, t, 0.07, 0.75 * l, out); break; } // claves
      const hp = V.filt('highpass', 450); hp.connect(out);
      tone('triangle', 455, 455, 0, t, 0.045, 0.55 * l, hp);
      tone('triangle', 1667, 1667, 0, t, 0.03, 0.5 * l, hp);
      break;
    }
    case 'CP': {
      const l = L('CPl');
      if (sw.CP) { noiseHit(t, 0.07, 0.5 * l, [V.filt('highpass', 5200)], out, 0.012); break; } // maracas
      clap(t, 0.9 * l, 1050, 0.32, out);
      break;
    }
    case 'CB': {
      const l = L('CBl'), bp = V.filt('bandpass', 1000, 0.8), g = V.gain(0), q = g.gain;
      const s = metal(t, t + 0.6, [540, 800], 0.5);
      q.setValueAtTime(0, t); q.linearRampToValueAtTime(0.55 * l, t + 0.001);
      q.exponentialRampToValueAtTime(0.2 * l + 0.0001, t + 0.018);
      q.exponentialRampToValueAtTime(0.0001, t + 0.5);
      V.chain(s, bp, g, out);
      break;
    }
    case 'CY': {
      const dur = 0.6 + p.CYd * 2.6, l = L('CYl'), s = metal(t, t + dur + 0.1, M808);
      const hi = V.filt('highpass', 7800), lo = V.filt('bandpass', 3440, 1.2);
      const gh = V.gain(0.3 + 0.9 * p.CYt), gl = V.gain(1.1 - 0.8 * p.CYt), g = V.gain(0);
      s.connect(hi).connect(gh).connect(g); s.connect(lo).connect(gl).connect(g);
      V.env(g, t, 0.55 * l, dur, 0.001); g.connect(out);
      break;
    }
    case 'OH': case 'CH': {
      const open = tr === 'OH', dur = open ? 0.18 + p.OHd * 0.9 : 0.07, l = L(open ? 'OHl' : 'CHl');
      if (!open) chokeOH(m, t);
      const s = metal(t, t + dur + 0.1, M808), g = V.gain(0);
      V.env(g, t, 0.7 * l, dur, 0.0008);
      const last = V.chain(s, V.filt('bandpass', 10000, 0.8), V.filt('highpass', 7200), g);
      last.connect(open ? chokeNode(m) : out);
      if (open) m.ohChoke.connect(out);
      break;
    }
  }
};

// ---------- RX-909 ----------
V.k909 = (m, tr, t, acc) => {
  const p = m.p, out = m.outFor(S.STEM[tr] || 'main');
  const A = 1 + acc * p.TA * 0.6;
  const L = k => sq(p[k]) * A;
  switch (tr) {
    case 'BD': {
      const f1 = 44 + p.BDt * 24, dec = 0.25 + p.BDd * 1.1, l = L('BDl');
      const o = V.osc('sine', f1 * 5, t, t + dec + 0.1);
      o.frequency.exponentialRampToValueAtTime(f1 * 1.5, t + 0.012);
      o.frequency.exponentialRampToValueAtTime(f1, t + 0.14);
      const g = V.gain(0); V.env(g, t, 1, dec, 0.0008);
      const post = V.gain(0.95 * l);
      V.chain(o, V.shaper(2.2), g, post, out);
      noiseHit(t, 0.008, (0.05 + 0.5 * p.BDa) * l, [V.filt('highpass', 1300)], out, 0.0003);
      tone('triangle', 1800, 600, 0.006, t, 0.008, 0.35 * p.BDa * l, out, 0.0003);
      break;
    }
    case 'SD': {
      const f = 170 + p.SDt * 80, l = L('SDl');
      tone('triangle', f * 1.7, f, 0.025, t, 0.16, 0.75 * l, out);
      tone('sine', f * 3.2, f * 1.85, 0.02, t, 0.1, 0.3 * l, out);
      noiseHit(t, 0.17 + 0.1 * p.SDn, (0.1 + 0.85 * p.SDs) * 0.75 * l, [V.filt('lowpass', 3500 + p.SDn * 9000), V.filt('highpass', 1000)], out);
      break;
    }
    case 'LT': case 'MT': case 'HT': {
      const i = ['LT', 'MT', 'HT'].indexOf(tr), f = [95, 135, 185][i] * (0.75 + 0.5 * p[tr + 't']), l = L(tr + 'l');
      tone('sine', f * 1.55, f, 0.07, t, 0.28 + p[tr + 'd'] * 0.9, 0.95 * l, out);
      noiseHit(t, 0.06, 0.12 * l, [V.filt('lowpass', 900 + f * 4)], out);
      break;
    }
    case 'RS': {
      const l = L('RSl'), hp = V.filt('highpass', 380); hp.connect(out);
      tone('triangle', 480, 470, 0.01, t, 0.05, 0.6 * l, hp);
      tone('sine', 1750, 1700, 0.01, t, 0.025, 0.45 * l, hp);
      noiseHit(t, 0.012, 0.3 * l, [V.filt('highpass', 3000)], hp);
      break;
    }
    case 'CP': clap(t, 0.95 * L('CPl'), 1250, 0.42, out); break;
    case 'CH': case 'OH': {
      const open = tr === 'OH', dur = open ? 0.15 + p.OHd * 0.95 : 0.04 + p.CHd * 0.16, l = L('HHl');
      if (!open) chokeOH(m, t);
      const s = metal(t, t + dur + 0.1, M808.map(f => f * 1.72), 0.12), g = V.gain(0);
      const nz = noiseHit(t, dur * 0.8, 0.25 * l, [V.filt('highpass', 9000)], open ? chokeNode(m) : out);
      V.env(g, t, 0.75 * l, dur, 0.0006);
      const last = V.chain(s, V.filt('highpass', 8200), V.filt('peaking', 11000), g);
      last.connect(open ? m.ohChoke : out);
      if (open) m.ohChoke.connect(out);
      void nz;
      break;
    }
    case 'CR': {
      const dur = 1.3 + 0.8 * p.CRt, l = L('CRl'), r = 1.7 + p.CRt * 0.9;
      const s = metal(t, t + dur + 0.1, [...M808.map(f => f * r), ...M808.map(f => f * r * 1.13)], 0.09), g = V.gain(0);
      V.env(g, t, 0.6 * l, dur, 0.002);
      V.chain(s, V.filt('highpass', 4800), g, out);
      noiseHit(t, dur * 0.7, 0.28 * l, [V.filt('highpass', 6000)], out, 0.002);
      break;
    }
    case 'RD': {
      const dur = 1.6, l = L('RDl'), r = 2.2 + p.RDt * 1.0;
      const s = metal(t, t + dur + 0.1, M808.map(f => f * r), 0.13), g = V.gain(0);
      V.env(g, t, 0.55 * l, dur, 0.001);
      V.chain(s, V.filt('bandpass', 8000 + p.RDt * 3000, 1.4), V.filt('highpass', 5000), g, out);
      noiseHit(t, 0.4, 0.08 * l, [V.filt('highpass', 9000)], out);
      break;
    }
  }
};

// ---------- RX-606 ----------
V.k606 = (m, tr, t, acc) => {
  const p = m.p, out = m.outFor(S.STEM[tr] || 'main');
  const A = 1 + (acc ? p.lvAC * 0.9 : 0);
  const L = k => sq(p[k]) * A;
  switch (tr) {
    case 'BD':
      tone('sine', 82, 55, 0.035, t, 0.32, 1.1 * L('lvBD'), out);
      noiseHit(t, 0.007, 0.25 * L('lvBD'), [V.filt('lowpass', 2200)], out, 0.0005);
      break;
    case 'SD': {
      const l = L('lvSD');
      tone('triangle', 230, 205, 0.02, t, 0.1, 0.45 * l, out);
      tone('sine', 360, 340, 0.02, t, 0.07, 0.2 * l, out);
      noiseHit(t, 0.17, 0.6 * l, [V.filt('highpass', 1300), V.filt('lowpass', 8500)], out);
      break;
    }
    case 'LT': tone('sine', 150, 118, 0.06, t, 0.38, 0.85 * L('lvTM'), out); break;
    case 'HT': tone('sine', 215, 172, 0.05, t, 0.32, 0.8 * L('lvTM'), out); break;
    case 'CY': {
      const dur = 1.4, l = L('lvCY'), s = metal(t, t + dur + 0.1, M808.map(f => f * 1.12)), g = V.gain(0);
      V.env(g, t, 0.55 * l, dur, 0.001);
      V.chain(s, V.filt('highpass', 5500), g, out);
      noiseHit(t, dur * 0.6, 0.15 * l, [V.filt('highpass', 7000)], out);
      break;
    }
    case 'OH': case 'CH': {
      const open = tr === 'OH', dur = open ? 0.38 : 0.06, l = L('lvHH');
      if (!open) chokeOH(m, t);
      const dest = open ? chokeNode(m) : out;
      if (open) m.ohChoke.connect(out);
      const s = metal(t, t + dur + 0.1, M808.map(f => f * 1.12), 0.1), g = V.gain(0);
      V.env(g, t, 0.4 * l, dur, 0.0006);
      V.chain(s, V.filt('highpass', 7500), g, dest);
      noiseHit(t, dur, 0.45 * l, [V.filt('highpass', 7000), V.filt('peaking', 10000)], dest, 0.0006);
      break;
    }
  }
};
})();
