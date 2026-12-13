// Studio: equipment shelf, desk, transport, persistence
(() => {
'use strict';
const S = Studio;
const CATALOG = [
  { type: '808', name: 'RX-808', sub: 'Rhythm Composer', desc: 'Boomende Bass Drum, Cowbell, Claps und Congas. Klingt nach Electro, Hip-Hop und Trap.' },
  { type: '909', name: 'RX-909', sub: 'Rhythm Composer', desc: 'Harte Kick, Clap, Hi-Hats, Crash und Ride, dazu Akzent pro Step. House und Techno.' },
  { type: '606', name: 'RX-606', sub: 'Drumbox', desc: 'Kleine silberne Box mit knackigen Analog-Drums und Pattern-Gruppen I/II.' },
  { type: '303', name: 'BX-303', sub: 'Bass Line', desc: 'Resonanzfilter, Accent und Slide. Der Acid-Bass, der quietscht und blubbert.' },
];
const $ = s => document.querySelector(s);
const desk = $('#desk'), shelf = $('#shelf');

function renderShelf() {
  shelf.innerHTML = CATALOG.map(c => {
    const n = S.machines.filter(m => m.type === c.type).length;
    return `<article class="card c${c.type}">
      <div class="mini"><div class="mt"></div><div class="ms">${Array.from({ length: 16 }, () => '<i></i>').join('')}</div></div>
      <div class="ci"><h3>${c.name} <small>${c.sub}</small></h3><p>${c.desc}</p>
      <button class="add" data-add="${c.type}">Auf den Tisch${n ? ` <span class="cnt">${n} da</span>` : ''}</button></div>
    </article>`;
  }).join('');
  shelf.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const m = addMachine(b.dataset.add); m.slot.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
}

function addMachine(type, saved, at) {
  const m = S.types[type].create(saved);
  if (at == null) S.machines.push(m); else S.machines.splice(at, 0, m);
  mountMachine(m);
  renderShelf(); S.saveSoon(); updateEmpty();
  return m;
}

function mountMachine(m) {
  const slot = S.h(`<section class="slot">
    <div class="tag"><span class="nm">${CATALOG.find(c => c.type === m.type).name}</span>
      <button data-a="mute" title="Stummschalten">Mute</button>
      <button data-a="up" title="Nach oben">↑</button><button data-a="down" title="Nach unten">↓</button>
      <button data-a="del" title="Vom Tisch nehmen">Entfernen</button></div>
    <div class="mwrap"></div></section>`);
  slot.querySelector('.mwrap').appendChild(m.render());
  m.slot = slot;
  const mute = slot.querySelector('[data-a=mute]');
  const syncMute = () => { mute.classList.toggle('on', m.muted); slot.classList.toggle('muted', m.muted); };
  syncMute();
  mute.onclick = () => { m.muted = !m.muted; m.applyVol(); syncMute(); S.saveSoon(); };
  slot.querySelector('[data-a=up]').onclick = () => move(m, -1);
  slot.querySelector('[data-a=down]').onclick = () => move(m, 1);
  slot.querySelector('[data-a=del]').onclick = () => removeMachine(m);
  const i = S.machines.indexOf(m), next = S.machines[i + 1];
  desk.insertBefore(slot, next?.slot?.isConnected ? next.slot : $('#empty'));
}

function move(m, dir) {
  const i = S.machines.indexOf(m), j = i + dir;
  if (j < 0 || j >= S.machines.length) return;
  S.machines.splice(i, 1); S.machines.splice(j, 0, m);
  if (dir < 0) desk.insertBefore(m.slot, S.machines[j + 1].slot);
  else desk.insertBefore(m.slot, S.machines[j - 1].slot.nextSibling);
  S.saveSoon();
}

let undo = null;
function removeMachine(m) {
  const i = S.machines.indexOf(m);
  S.machines.splice(i, 1);
  m.destroy?.(); m.slot.remove();
  undo = { data: m.serialize(), i };
  toast(`${CATALOG.find(c => c.type === m.type).name} entfernt`, 'Rückgängig', () => { if (undo) { addMachine(undo.data.type, undo.data, undo.i); undo = null; } });
  renderShelf(); S.saveSoon(); updateEmpty();
}

let toastT;
function toast(msg, action, fn) {
  const t = $('#toast');
  t.innerHTML = `<span>${msg}</span>${action ? `<button>${action}</button>` : ''}`;
  t.classList.add('show');
  if (action) t.querySelector('button').onclick = () => { fn(); t.classList.remove('show'); };
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 6000);
}

function updateEmpty() { $('#empty').hidden = S.machines.length > 0; }

// scale the 1000px-wide machines to the desk
new ResizeObserver(() => {
  const w = desk.clientWidth - 24;
  desk.style.setProperty('--z', Math.min(1.15, w / 1000).toFixed(4));
}).observe(desk);

// ---------- Transport ----------
const play = $('#play'), bpmVal = $('#bpmVal');
play.onclick = () => S.toggle();
S.on('transport', on => { play.classList.toggle('on', on); play.setAttribute('aria-label', on ? 'Stop' : 'Play'); play.querySelector('.lbl').textContent = on ? 'Stop' : 'Play'; });
S.on('bpm', b => { bpmVal.textContent = b; });
$('#bpmDown').onclick = e => S.setBpm(S.state.bpm - (e.shiftKey ? 10 : 1));
$('#bpmUp').onclick = e => S.setBpm(S.state.bpm + (e.shiftKey ? 10 : 1));
{ // drag on the BPM display
  let sy = 0, sb = 0;
  bpmVal.addEventListener('pointerdown', e => { bpmVal.setPointerCapture(e.pointerId); sy = e.clientY; sb = S.state.bpm; });
  bpmVal.addEventListener('pointermove', e => { if (bpmVal.hasPointerCapture(e.pointerId)) S.setBpm(sb + (sy - e.clientY) / 3); });
}
let taps = [];
$('#tap').onclick = () => {
  const now = performance.now();
  taps = taps.filter(t => now - t < 2500); taps.push(now);
  if (taps.length > 1) { const avg = (taps[taps.length - 1] - taps[0]) / (taps.length - 1); S.setBpm(60000 / avg); }
};
const master = $('#master');
master.oninput = () => S.setMaster(+master.value);

document.addEventListener('keydown', e => {
  if (e.code !== 'Space' || e.target.matches('input,textarea,select')) return;
  e.preventDefault(); if (!e.repeat) S.toggle();
});
document.addEventListener('keyup', e => { if (e.code === 'Space') e.preventDefault(); });

// ---------- Boot ----------
const saved = S.load();
if (saved?.bpm) S.state.bpm = saved.bpm;
if (saved?.master != null) S.state.master = saved.master;
bpmVal.textContent = S.state.bpm;
master.value = S.state.master;
const list = saved?.machines?.length ? saved.machines : [{ type: '909' }, { type: '303' }];
for (const d of list) { if (S.types[d.type]) addMachine(d.type, d.id ? d : null); }
renderShelf(); updateEmpty();
$('#reset').onclick = () => {
  S.stop();
  [...S.machines].forEach(m => { m.destroy?.(); m.slot.remove(); });
  S.machines.length = 0;
  ['909', '303'].forEach(t => addMachine(t));
  S.setBpm(125);
  toast('Studio auf Werkseinstellung zurückgesetzt');
};
})();
