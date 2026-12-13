// 3D studio room: three.js WebGL for the room, CSS3D for the playable machine panels
import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createHands } from './hands.js';

const S = window.Studio;
// canvas textures below use the page fonts, so load them first (but never wait long)
await Promise.race([
  Promise.all(['400 20px Michroma', '400 20px "Archivo Black"', '700 20px Comfortaa', 'italic 800 20px Archivo', '500 20px Archivo'].map(f => document.fonts.load(f))),
  new Promise(r => setTimeout(r, 2500)),
]).catch(() => {});
const $ = s => document.querySelector(s);
const U = 1800;                                   // world units per metre (1 unit = 1 panel pixel)
const DESK = { y: 0.75 * U, w: 2.9 * U, d: 1.0 * U };
const R = { x0: -5.0 * U, x1: 5.0 * U, z0: -DESK.d / 2 - 0.1 * U, z1: 6.8 * U, h: 3.1 * U };
const EYE = 1.65 * U;
const RISER = { h: 180, z0: -DESK.d / 2 + 20, z1: -60, w: 3500 };
const SHELF_Y = DESK.y + 0.62 * U;
const CATALOG = {
  '808': { name: 'RX-808', sub: 'Rhythm Composer', body: 0x1d1d1d, metal: 0.2 },
  '909': { name: 'RX-909', sub: 'Rhythm Composer', body: 0xd6d3cc, metal: 0.1 },
  '606': { name: 'RX-606', sub: 'Drumbox', body: 0xb9b9b4, metal: 0.55 },
  '303': { name: 'BX-303', sub: 'Bass Line', body: 0xb8b8b5, metal: 0.55 },
};
CATALOG.tape = { name: 'TR-7 Bandmaschine', sub: 'Tonband', body: 0x2a2b2d, metal: 0.4 };
CATALOG.mix = { name: 'MX-2004 Mischpult', sub: '20 Kanäle', body: 0x2a2e33, metal: 0.4 };
CATALOG.ms1 = { name: 'MS-1 Monosynth', sub: 'Monophonic', body: 0x1b1a18 };
CATALOG.jx6 = { name: 'JX-6 Polysynth', sub: 'Polyphonic', body: 0x2c2d30 };
CATALOG.px5 = { name: 'PX-5 Polysynth', sub: 'Polyphonic', body: 0x121212 };
CATALOG.fm7 = { name: 'FM-7 FM-Synth', sub: 'Digital FM', body: 0x3a322c };
CATALOG.ob = { name: 'Outboard-Rack', sub: '19 Zoll', body: 0x161718 };
const MDESK = { x: -2.95 * U, z: 1.05 * U, yaw: 0.42 };       // device desk: on the left, turned towards the console
const MIXW = 2.6 * U;                                        // console desk in the middle
const TDESK = { x: MIXW / 2 + 300 + 0.8 * U, z: 0, yaw: 0, w: 1.6 * U };   // tape recorder table, straight, right next to the console

// ---------------------------------------------------------------- renderers
const stage = $('#stage');
const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true });
gl.setPixelRatio(Math.min(devicePixelRatio, 2));
gl.shadowMap.enabled = true;
gl.shadowMap.type = THREE.PCFSoftShadowMap;
gl.shadowMap.autoUpdate = false;
gl.toneMapping = THREE.ACESFilmicToneMapping;
gl.toneMappingExposure = 1.15;
gl.outputColorSpace = THREE.SRGBColorSpace;
const css = new CSS3DRenderer();
css.domElement.className = 'css3d';
stage.appendChild(css.domElement);
gl.domElement.className = 'glc';
stage.appendChild(gl.domElement);   // on top: panels show through holes, so room objects can cover them
const holeMat = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, blending: THREE.NoBlending, toneMapped: false });
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0908);
const camera = new THREE.PerspectiveCamera(55, 1, 20, 30000);
const hands = createHands({ scene, camera });

// ---------------------------------------------------------------- textures
function tex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = gl.capabilities.getMaxAnisotropy();
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  return t;
}
function grain(g, w, h, amt) {
  const id = g.getImageData(0, 0, w, h), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(id, 0, 0);
}
const rnd = (a, b) => a + Math.random() * (b - a);
const woodTex = tex(1024, 512, (g, w, h) => {
  g.fillStyle = '#6a4226'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 160; i++) {
    const y = rnd(0, h), a = rnd(0.04, 0.22), amp = rnd(2, 10), f = rnd(0.004, 0.012), ph = rnd(0, 6);
    g.strokeStyle = Math.random() < 0.7 ? `rgba(40,20,8,${a})` : `rgba(160,110,70,${a * 0.6})`;
    g.lineWidth = rnd(0.6, 3.5); g.beginPath();
    for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * f + ph) * amp);
    g.stroke();
  }
  grain(g, w, h, 12);
});
const floorTex = tex(1024, 1024, (g, w, h) => {
  const pw = 128;
  for (let c = 0; c < w / pw; c++) {
    let y = -rnd(0, 400);
    while (y < h) {
      const len = rnd(300, 700), l = rnd(17, 27);
      g.fillStyle = `hsl(24,${rnd(28, 38)}%,${l}%)`; g.fillRect(c * pw, y, pw, len);
      for (let i = 0; i < 14; i++) { g.strokeStyle = `rgba(20,10,4,${rnd(0.05, 0.2)})`; g.lineWidth = rnd(0.5, 2); const x = c * pw + rnd(4, pw - 4); g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd(-6, 6), y + len); g.stroke(); }
      g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(c * pw, y, pw, 3);
      y += len;
    }
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(c * pw, 0, 3, h);
  }
  grain(g, w, h, 10);
}, [3, 3]);
const wallTex = tex(512, 512, (g, w, h) => { g.fillStyle = '#4a3c34'; g.fillRect(0, 0, w, h); grain(g, w, h, 10); }, [6, 4]);
const foamTex = tex(512, 512, (g, w, h) => {
  const t = 128;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const vert = (i + j) % 2 === 0;
    for (let k = 0; k < 4; k++) {
      const gr = vert ? g.createLinearGradient(i * t + k * 32, 0, i * t + k * 32 + 32, 0) : g.createLinearGradient(0, j * t + k * 32, 0, j * t + k * 32 + 32);
      gr.addColorStop(0, '#3b414b'); gr.addColorStop(0.5, '#1d2026'); gr.addColorStop(1, '#0f1114');
      g.fillStyle = gr;
      if (vert) g.fillRect(i * t + k * 32, j * t, 32, t); else g.fillRect(i * t, j * t + k * 32, t, 32);
    }
  }
  grain(g, w, h, 16);
});
const rugTex = tex(1024, 640, (g, w, h) => {
  g.fillStyle = '#5e1c17'; g.fillRect(0, 0, w, h);
  [['#1a1412', 0], ['#d27a2c', 26], ['#5e1c17', 40], ['#e6c27a', 52], ['#5e1c17', 58]].forEach(([c, i]) => { g.strokeStyle = c; g.lineWidth = 12; g.strokeRect(i + 6, i + 6, w - 2 * i - 12, h - 2 * i - 12); });
  for (let x = 140; x < w - 100; x += 120) {
    g.fillStyle = x % 240 ? '#d27a2c' : '#e6c27a';
    g.beginPath(); g.moveTo(x, h / 2 - 130); g.lineTo(x + 50, h / 2); g.lineTo(x, h / 2 + 130); g.lineTo(x - 50, h / 2); g.fill();
    g.fillStyle = '#1a1412'; g.beginPath(); g.arc(x, h / 2, 14, 0, 7); g.fill();
  }
  grain(g, w, h, 26);
});
// the rug in front of the console: a big bong and the studio name woven in.
// The rug is a runner along the room, so the design is drawn upright for someone standing in front of the console:
// P space is 1280 wide (left -> right) x 2048 long (console end -> room end).
const heislTex = tex(2048, 1280, (g, W) => {
  g.setTransform(0, 1, -1, 0, W, 0);
  const w = 1280, h = 2048, ink = '#140e0c', gold = '#e6c27a', orange = '#d27a2c', deep = '#4a1512';
  g.fillStyle = deep; g.fillRect(0, 0, w, h);
  [['#140e0c', 0], ['#d27a2c', 44], ['#4a1512', 70], ['#e6c27a', 92], ['#4a1512', 104]].forEach(([c, i]) => { g.strokeStyle = c; g.lineWidth = 22; g.strokeRect(i + 11, i + 11, w - 2 * i - 22, h - 2 * i - 22); });
  for (let y = 600; y < h - 160; y += 64) { g.fillStyle = (y / 64) % 2 ? orange : gold; for (const x of [170, w - 170]) { g.beginPath(); g.moveTo(x, y - 18); g.lineTo(x + 18, y); g.lineTo(x, y + 18); g.lineTo(x - 18, y); g.fill(); } }
  // the bong, big and upright: beaker base, long tube, ice notches, mouthpiece, downstem with bowl, smoke
  const cx = w / 2, top = 700, base = h - 190, th = 92, bh = 255;
  const shape = () => {
    g.beginPath();
    g.moveTo(cx - th, top + 40); g.lineTo(cx - th, base - 470);
    g.quadraticCurveTo(cx - th, base - 380, cx - bh * 0.8, base - 210); g.quadraticCurveTo(cx - bh * 1.1, base - 60, cx - bh, base);
    g.lineTo(cx + bh, base); g.quadraticCurveTo(cx + bh * 1.1, base - 60, cx + bh * 0.8, base - 210); g.quadraticCurveTo(cx + th, base - 380, cx + th, base - 470);
    g.lineTo(cx + th, top + 40); g.quadraticCurveTo(cx + th + 32, top, cx + th + 32, top - 14); g.lineTo(cx - th - 32, top - 14); g.quadraticCurveTo(cx - th - 32, top, cx - th, top + 40);
    g.closePath();
  };
  g.lineJoin = 'round';
  shape(); g.lineWidth = 50; g.strokeStyle = ink; g.stroke();
  shape(); g.fillStyle = orange; g.fill();
  shape(); g.lineWidth = 18; g.strokeStyle = gold; g.stroke();
  g.save(); shape(); g.clip(); g.fillStyle = '#9c3b17'; g.beginPath(); g.moveTo(0, base - 150); g.quadraticCurveTo(cx, base - 200, w, base - 150); g.lineTo(w, h); g.lineTo(0, h); g.fill(); g.restore();   // water
  for (const [x, y, r] of [[cx - 90, base - 80, 22], [cx + 60, base - 110, 16], [cx - 10, base - 50, 12], [cx + 140, base - 60, 18], [cx - 160, base - 40, 14]]) { g.strokeStyle = gold; g.lineWidth = 7; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); }
  for (const y of [top + 300, top + 340]) { g.fillStyle = ink; g.fillRect(cx - th - 14, y, 30, 14); g.fillRect(cx + th - 16, y, 30, 14); }                 // ice notches
  g.save(); g.translate(cx + th + 6, 960); g.rotate(-0.72);                                                                                       // downstem + bowl
  g.fillStyle = ink; g.fillRect(-30, -40, 60, 290); g.fillStyle = gold; g.fillRect(-14, -30, 28, 270);
  g.fillStyle = ink; g.beginPath(); g.moveTo(-86, 270); g.lineTo(86, 270); g.lineTo(44, 356); g.lineTo(-44, 356); g.fill();
  g.fillStyle = gold; g.beginPath(); g.moveTo(-68, 280); g.lineTo(68, 280); g.lineTo(35, 342); g.lineTo(-35, 342); g.fill();
  g.restore();
  g.strokeStyle = gold; g.lineWidth = 14; g.lineCap = 'round';                                                                                           // smoke curls
  for (const [ox, k] of [[-40, 1], [50, -1]]) { g.beginPath(); g.moveTo(cx + ox, top - 50); for (let i = 1; i <= 4; i++) g.quadraticCurveTo(cx + ox + k * 70, top - 50 - i * 40 + 20, cx + ox, top - 50 - i * 40); g.stroke(); }
  // the name across the rug, over the bong like a logo
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const word = (t, y, size, spacing, max) => {
    g.font = `${size}px "Archivo Black", sans-serif`;
    if ('letterSpacing' in g) g.letterSpacing = spacing + 'px';
    const sc = Math.min(1, max / g.measureText(t).width);
    g.save(); g.translate(cx, y); g.scale(sc, 1);
    g.lineWidth = size * 0.2; g.strokeStyle = ink; g.strokeText(t, 0, 0);
    g.fillStyle = gold; g.fillText(t, 0, 0); g.restore();
  };
  g.fillStyle = ink; g.fillRect(150, 1305, w - 300, 330);
  g.strokeStyle = orange; g.lineWidth = 10; g.strokeRect(166, 1321, w - 332, 298);
  word('HEISL', 1420, 230, 22, w - 420);
  word('PRODUCTIONS', 1560, 96, 14, w - 420);
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  g.setTransform(1, 0, 0, 1, 0, 0);
  grain(g, W, 1280, 30);
});
const nightTex = tex(512, 440, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#060a1c'); gr.addColorStop(0.7, '#1d1740'); gr.addColorStop(1, '#3a2346');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${rnd(0.2, 0.9)})`; g.fillRect(rnd(0, w), rnd(0, h * 0.55), 1.5, 1.5); }
  g.fillStyle = '#f4ecd0'; g.beginPath(); g.arc(400, 80, 22, 0, 7); g.fill();
  let x = 0;
  while (x < w) {
    const bw = rnd(36, 80), bh = rnd(90, 260);
    g.fillStyle = '#07060c'; g.fillRect(x, h - bh, bw, bh);
    for (let wy = h - bh + 10; wy < h - 8; wy += 14) for (let wx = x + 6; wx < x + bw - 6; wx += 11) if (Math.random() < 0.3) { g.fillStyle = Math.random() < 0.8 ? '#ffcf6a' : '#8fd0ff'; g.fillRect(wx, wy, 5, 7); }
    x += bw + rnd(2, 10);
  }
});
function posterTex(kind) {
  return tex(400, 560, (g, w, h) => {
    if (kind === 0) {
      g.fillStyle = '#14213d'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff6a2a'; g.beginPath(); g.arc(w / 2, 230, 140, 0, 7); g.fill();
      g.fillStyle = '#14213d'; for (let i = 0; i < 7; i++) g.fillRect(40, 250 + i * 20, w - 80, 8);
      g.fillStyle = '#f4ecd0'; g.font = '700 54px Michroma, sans-serif'; g.textAlign = 'center'; g.fillText('ACID', w / 2, 480);
      g.font = '500 20px Archivo, sans-serif'; g.fillText('Warehouse · Friday', w / 2, 520);
    } else if (kind === 1) {
      g.fillStyle = '#f2e6cf'; g.fillRect(0, 0, w, h);
      const cols = ['#e8382b', '#f0752a', '#f2c230', '#2b2b2b'];
      for (let i = 0; i < 16; i++) { g.fillStyle = cols[Math.floor(i / 4)]; g.fillRect(40 + (i % 4) * 82, 60 + Math.floor(i / 4) * 82, 70, 70); }
      g.fillStyle = '#1a1a1a'; g.font = '700 46px "Archivo Black", sans-serif'; g.textAlign = 'center'; g.fillText('16 STEPS', w / 2, 470);
      g.font = '500 20px Archivo, sans-serif'; g.fillText('Electro Funk Session', w / 2, 510);
    } else {
      g.fillStyle = '#111'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 9; i++) { g.strokeStyle = `hsl(${330 - i * 18},90%,60%)`; g.lineWidth = 6; g.beginPath(); for (let x = 0; x <= w; x += 8) g.lineTo(x, 120 + i * 34 + Math.sin(x / 30 + i) * (12 + i * 3)); g.stroke(); }
      g.fillStyle = '#f4ecd0'; g.font = '700 42px Comfortaa, sans-serif'; g.textAlign = 'center'; g.fillText('Bass Line', w / 2, 480);
      g.font = '500 20px Archivo, sans-serif'; g.fillText('Resonance & Slide', w / 2, 515);
    }
  });
}

// ---------------------------------------------------------------- room
const std = o => new THREE.MeshStandardMaterial(o);
function box(w, h, d, mat, x, y, z, parent = scene, cast = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true;
  parent.add(m); return m;
}
function plane(w, h, mat, x, y, z, rx = 0, ry = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, 0); m.receiveShadow = true;
  scene.add(m); return m;
}
const RW = R.x1 - R.x0, RD = R.z1 - R.z0, RCX = (R.x0 + R.x1) / 2, RCZ = (R.z0 + R.z1) / 2;
floorTex.repeat.set(RW / (2.2 * U), RD / (2.2 * U));
plane(RW, RD, std({ map: floorTex, roughness: 0.75 }), RCX, 0, RCZ, -Math.PI / 2);
plane(RW, RD, std({ color: 0x1b1715, roughness: 1 }), RCX, R.h, RCZ, Math.PI / 2);
const wallMat = std({ map: wallTex, roughness: 0.95 });
plane(RW, R.h, wallMat, RCX, R.h / 2, R.z0);
plane(RD, R.h, wallMat, R.x0, R.h / 2, RCZ, 0, Math.PI / 2);
plane(RD, R.h, wallMat, R.x1, R.h / 2, RCZ, 0, -Math.PI / 2);
plane(RW, R.h, wallMat, RCX, R.h / 2, R.z1, 0, Math.PI);
const skirt = std({ color: 0x15110e, roughness: 0.6 });
box(RW, 140, 30, skirt, RCX, 70, R.z0 + 15, scene, false);
box(30, 140, RD, skirt, R.x0 + 15, 70, RCZ, scene, false);
box(30, 140, RD, skirt, R.x1 - 15, 70, RCZ, scene, false);
// rug
const rug = plane(2.4 * U, 1.5 * U, std({ map: heislTex, roughness: 1 }), 0, 3, DESK.d / 2 + 0.55 * U, -Math.PI / 2);
rug.rotation.z = Math.PI / 2;
// window on the left wall
for (const z of [0.9 * U, 3.2 * U]) {
  const y = 1.55 * U, ww = 1.5 * U, wh = 1.25 * U, fr = std({ color: 0x0f0d0c, roughness: 0.5 });
  plane(ww, wh, new THREE.MeshBasicMaterial({ map: nightTex }), R.x0 + 4, y, z, 0, Math.PI / 2);
  box(60, wh + 80, 60, fr, R.x0 + 30, y, z - ww / 2, scene, false); box(60, wh + 80, 60, fr, R.x0 + 30, y, z + ww / 2, scene, false);
  box(60, 60, ww, fr, R.x0 + 30, y + wh / 2, z, scene, false); box(120, 60, ww + 120, fr, R.x0 + 60, y - wh / 2, z, scene, false);
  box(40, wh, 40, fr, R.x0 + 30, y, z, scene, false); box(40, 40, ww, fr, R.x0 + 30, y, z, scene, false);
  if (z > U) continue;
  const moon = new THREE.DirectionalLight(0x7b8cff, 0.35);
  moon.position.set(R.x0, y + 400, z); moon.target.position.set(0, DESK.y, 0); scene.add(moon, moon.target);
}
// posters on the right wall
[0, 1, 2].forEach(i => {
  const z = -0.1 * U + i * 0.85 * U, y = 2.22 * U;            // above the synth rack
  box(30, 1050, 770, std({ color: 0x0c0c0c, roughness: 0.4 }), R.x1 - 15, y, z, scene, false);
  plane(720, 1000, std({ map: posterTex(i), roughness: 0.6 }), R.x1 - 32, y, z, 0, -Math.PI / 2);
});
// acoustic foam on the back wall
const foamMat = std({ map: foamTex, roughness: 1 });
for (const [x, y, w, h] of [[-2.35 * U, 1.75 * U, 1.1 * U, 1.3 * U], [2.35 * U, 1.75 * U, 1.1 * U, 1.3 * U], [0, 2.35 * U, 2.6 * U, 0.55 * U]]) {
  const m = box(w, h, 70, foamMat, x, y, R.z0 + 35, scene, false);
  m.material = foamMat; foamMat.map.repeat.set(1, 1);
}
// desks
const wood = std({ map: woodTex, roughness: 0.55, metalness: 0.05 });
const steel = std({ color: 0x1b1b1d, roughness: 0.4, metalness: 0.7 });
function deskFrame(w, parent) {
  box(w, 80, DESK.d, wood, 0, DESK.y - 40, 0, parent);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(90, DESK.y - 80, 90, steel, sx * (w / 2 - 140), (DESK.y - 80) / 2, sz * (DESK.d / 2 - 140), parent);
  box(w - 300, 500, 30, steel, 0, DESK.y - 330, -DESK.d / 2 + 160, parent);
}
// the device desk with its riser, on the left and angled; machines are children of this group
const deskG = new THREE.Group(); deskG.position.set(MDESK.x, 0, MDESK.z); deskG.rotation.y = MDESK.yaw; scene.add(deskG);
deskFrame(DESK.w, deskG);
box(RISER.w, RISER.h, RISER.z1 - RISER.z0, wood, 0, DESK.y + RISER.h / 2, (RISER.z0 + RISER.z1) / 2, deskG);
for (const sx of [-1, 1]) box(60, RISER.h + 20, RISER.z1 - RISER.z0 + 20, steel, sx * (RISER.w / 2 + 30), DESK.y + RISER.h / 2, (RISER.z0 + RISER.z1) / 2, deskG);
deskG.updateMatrixWorld(true);
const dw = (x, y, z) => deskG.localToWorld(new THREE.Vector3(x, y, z));
// the console desk in the middle, where the old desk stood
deskFrame(MIXW, scene);
// the tape recorder table, in line with the console desk
const tapeG = new THREE.Group(); tapeG.position.set(TDESK.x, 0, TDESK.z); tapeG.rotation.y = TDESK.yaw; scene.add(tapeG);
deskFrame(TDESK.w, tapeG);
tapeG.updateMatrixWorld(true);
const tw = (x, y, z) => tapeG.localToWorld(new THREE.Vector3(x, y, z));
// studio monitors
function monitor(x, rot) {
  const g = new THREE.Group(), body = std({ color: 0x1a1a1b, roughness: 0.55 }), cone = std({ color: 0x0c0c0c, roughness: 0.9 }), ring = std({ color: 0xb8b8b8, roughness: 0.3, metalness: 0.9 });
  box(420, 60, 470, std({ color: 0x2c2c2c, roughness: 1 }), 0, 30, 0, g);
  box(380, 620, 440, body, 0, 60 + 310, 0, g);
  const woof = new THREE.Mesh(new THREE.CylinderGeometry(130, 70, 40, 40), cone); woof.rotation.x = Math.PI / 2; woof.position.set(0, 60 + 220, 214); g.add(woof);
  const t1 = new THREE.Mesh(new THREE.TorusGeometry(140, 12, 12, 48), ring); t1.position.set(0, 60 + 220, 222); g.add(t1);
  const tw = new THREE.Mesh(new THREE.SphereGeometry(32, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), ring); tw.rotation.x = Math.PI / 2; tw.position.set(0, 60 + 480, 220); g.add(tw);
  const t2 = new THREE.Mesh(new THREE.TorusGeometry(52, 8, 10, 36), cone); t2.position.set(0, 60 + 480, 222); g.add(t2);
  const led = new THREE.Mesh(new THREE.SphereGeometry(9, 10, 8), new THREE.MeshBasicMaterial({ color: 0x5dff7a })); led.position.set(150, 60 + 580, 222); g.add(led);
  g.position.set(x, DESK.y, -DESK.d / 2 + 330); g.rotation.y = rot;
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(g);
  return g;
}
const MONS = [monitor(-(MIXW / 2 - 290), 0.32), monitor(MIXW / 2 - 290, -0.32)];
// plant in the corner
{
  const g = new THREE.Group();
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(220, 170, 420, 28), std({ color: 0xc4552d, roughness: 0.8 })); pot.position.y = 210; g.add(pot);
  const leaf = std({ color: 0x2f6b34, roughness: 0.7 });
  for (let i = 0; i < 14; i++) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(90, 12, 8), leaf);
    l.scale.set(0.6, 4 + Math.random() * 2, 1.4);
    const a = i / 14 * Math.PI * 2;
    l.position.set(Math.cos(a) * 120, 650 + Math.random() * 200, Math.sin(a) * 120);
    l.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); g.add(l);
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  g.position.set(R.x1 - 450, 0, R.z0 + 450); scene.add(g);
}
// ---- the rest of the room: sofa corner, records, door, lamp, neon
// solids: floor footprints [x0, x1, z0, z1] the player cannot walk through
const solids = [
  [-MIXW / 2, MIXW / 2, -DESK.d / 2 - 200, DESK.d / 2],     // console desk
  [R.x1 - 700, R.x1, R.z0, R.z0 + 700],                       // plant
];
for (let x = -TDESK.w / 2 + 0.4 * U; x <= TDESK.w / 2 - 0.39 * U; x += 0.4 * U) { const c = tw(x, 0, -0.05 * U), r = 0.42 * U; solids.push([c.x - r, c.x + r, c.z - r, c.z + r]); }
// the angled device desk, approximated by squares along its length
for (let x = -DESK.w / 2 + 0.4 * U; x <= DESK.w / 2 - 0.39 * U; x += 0.35 * U) { const c = dw(x, 0, -0.05 * U), r = 0.42 * U; solids.push([c.x - r, c.x + r, c.z - r, c.z + r]); }
const FZ = R.z1;                                              // front wall
let sofaSeat = null;
const fabric = std({ color: 0x2c4a47, roughness: 0.95 }), fabric2 = std({ color: 0x35605b, roughness: 0.95 });
{ // sofa against the front wall, facing the desk
  const g = new THREE.Group(), w = 2.3 * U, d = 0.95 * U;
  box(w, 0.26 * U, d, fabric, 0, 0.13 * U + 60, 0, g);
  box(w, 0.5 * U, 0.24 * U, fabric, 0, 0.5 * U, d / 2 - 0.12 * U, g);
  for (const sx of [-1, 1]) box(0.2 * U, 0.38 * U, d, fabric, sx * (w / 2 - 0.1 * U), 0.32 * U, 0, g);
  for (let i = 0; i < 3; i++) box((w - 0.4 * U) / 3 - 20, 0.13 * U, d - 0.3 * U, fabric2, (i - 1) * (w - 0.4 * U) / 3, 0.33 * U, -0.1 * U, g);
  for (const [x, rz, c] of [[-0.72 * U, 0.25, 0xd27a2c], [0.75 * U, -0.2, 0xe6c27a]]) {
    const pl = box(0.36 * U, 0.34 * U, 0.12 * U, std({ color: c, roughness: 1 }), x, 0.55 * U, d / 2 - 0.3 * U, g); pl.rotation.set(-0.25, 0, rz);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(50, 60, 50, steel, sx * (w / 2 - 80), 30, sz * (d / 2 - 80), g);
  g.position.set(0, 0, FZ - d / 2 - 40); scene.add(g);
  solids.push([-w / 2, w / 2, FZ - d - 40, FZ]);
  sofaSeat = { g, pos: new THREE.Vector3(0, 1.0 * U, FZ - 0.6 * U), stand: new THREE.Vector3(0.9 * U, EYE, FZ - 1.6 * U) };
}
{ // coffee table with a turntable and records
  const g = new THREE.Group(), w = 1.2 * U, d = 0.6 * U, h = 0.42 * U;
  box(w, 50, d, wood, 0, h - 25, 0, g);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(40, h - 50, 40, steel, sx * (w / 2 - 60), (h - 50) / 2, sz * (d / 2 - 60), g);
  box(w - 100, 30, d - 100, wood, 0, 0.12 * U, 0, g);
  const tt = new THREE.Group();
  box(800, 110, 620, std({ color: 0x1b1b1c, roughness: 0.4, metalness: 0.5 }), 0, 55, 0, tt);
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(270, 270, 22, 48), std({ color: 0x0d0d0d, roughness: 0.3 })); plat.position.set(-90, 121, 0); tt.add(plat);
  const lbl = new THREE.Mesh(new THREE.CylinderGeometry(80, 80, 24, 32), std({ color: 0xff6a2a, roughness: 0.6 })); lbl.position.set(-90, 123, 0); tt.add(lbl);
  const arm = box(18, 18, 420, std({ color: 0xcfcfcf, metalness: 0.9, roughness: 0.25 }), 260, 150, -20, tt); arm.rotation.y = 0.45;
  tt.position.set(-0.22 * U, h, 0); tt.rotation.y = 0.15; g.add(tt);
  const sleeves = [0x14213d, 0xe8382b, 0xf2c230, 0x2b2b2b, 0xf4ecd0];
  sleeves.forEach((c, i) => { const r = box(560, 10, 560, std({ color: c, roughness: 0.7 }), 0.35 * U, h + 5 + i * 11, 0, g); r.rotation.y = (i - 2) * 0.12; });
  g.position.set(0, 0, FZ - 1.55 * U); scene.add(g);
  solids.push([-w / 2, w / 2, FZ - 1.55 * U - d / 2, FZ - 1.55 * U + d / 2]);
}
{ // record shelf on the right wall: 4x4 cubes full of records
  // ~330 sleeves: built as one merged mesh per sleeve colour (same look, a handful of draw calls instead of hundreds)
  const g = new THREE.Group(), n = 4, cell = 0.36 * U, t = 30, W = n * cell + t, dep = 0.4 * U;
  const shelfMat = std({ color: 0xe9e4da, roughness: 0.7 }), boards = [];
  const plank = (w, h, d, x, y) => { const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, 0); boards.push(b); };
  for (let i = 0; i <= n; i++) { plank(t, W, dep, -W / 2 + i * cell + t / 2, W / 2); plank(W, t, dep, 0, i * cell + t / 2); }
  const sm = new THREE.Mesh(mergeGeometries(boards), shelfMat); sm.castShadow = sm.receiveShadow = true; g.add(sm);
  const cols = [0xe8382b, 0xf0752a, 0xf2c230, 0xece6d2, 0x14213d, 0x2c4a47, 0x5e1c17, 0x111111, 0x8a6bb8, 0x3f7fbf], byCol = cols.map(() => []);
  for (let cx = 0; cx < n; cx++) for (let cy = 0; cy < n; cy++) {
    if ((cx * 7 + cy * 3) % 5 === 0) continue;
    let x = -W / 2 + cx * cell + t + 20; const end = x + cell - t - 40 - Math.random() * 120;
    while (x < end) {
      const r = new THREE.BoxGeometry(14, cell - t - 30, dep - 40);
      r.rotateZ((Math.random() - 0.5) * 0.06); r.translate(x, cy * cell + t + (cell - t - 30) / 2, 0);
      byCol[Math.floor(Math.random() * cols.length)].push(r); x += 16 + Math.random() * 6;
    }
  }
  byCol.forEach((list, i) => { if (!list.length) return; const m = new THREE.Mesh(mergeGeometries(list), std({ color: cols[i], roughness: 0.8 })); m.receiveShadow = true; g.add(m); list.forEach(x => x.dispose()); });
  boards.forEach(x => x.dispose());
  g.rotation.y = -Math.PI / 2; g.position.set(R.x1 - dep / 2 - 10, 0, 3.55 * U); scene.add(g);
  solids.push([R.x1 - dep, R.x1, 3.55 * U - W / 2, 3.55 * U + W / 2]);
}
{ // door on the left wall
  const z = 5.4 * U, dw = 0.9 * U, dh = 2.05 * U, frame = std({ color: 0x15110e, roughness: 0.5 });
  box(40, dh, dw, std({ color: 0x5a3a22, roughness: 0.6 }), R.x0 + 22, dh / 2, z, scene, false);
  for (let i = 0; i < 2; i++) box(10, dh * 0.38, dw * 0.7, std({ color: 0x4a2f1b, roughness: 0.6 }), R.x0 + 46, dh * (0.28 + i * 0.44), z, scene, false);
  box(70, dh + 60, 60, frame, R.x0 + 35, (dh + 60) / 2, z - dw / 2 - 30, scene, false);
  box(70, dh + 60, 60, frame, R.x0 + 35, (dh + 60) / 2, z + dw / 2 + 30, scene, false);
  box(70, 60, dw + 120, frame, R.x0 + 35, dh + 30, z, scene, false);
  const kn = new THREE.Mesh(new THREE.SphereGeometry(32, 16, 12), std({ color: 0xc9a227, metalness: 0.9, roughness: 0.3 })); kn.position.set(R.x0 + 80, 0.95 * U, z - dw / 2 + 120); scene.add(kn);
}
{ // floor lamp in the corner next to the sofa
  const x = R.x0 + 0.45 * U, z = FZ - 0.45 * U, h = 1.6 * U;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(190, 220, 40, 32), steel); base.position.set(x, 20, z); scene.add(base);
  box(28, h, 28, steel, x, h / 2, z, scene);
  const sh = new THREE.Mesh(new THREE.CylinderGeometry(220, 300, 380, 32, 1, true), std({ color: 0xf1e2c4, emissive: 0xffc27a, emissiveIntensity: 0.6, side: THREE.DoubleSide, roughness: 0.9 }));
  sh.position.set(x, h + 100, z); scene.add(sh);
  const l = new THREE.PointLight(0xffc27a, 1.6, 3.4 * U, 0); l.position.set(x, h + 60, z); scene.add(l);
  solids.push([x - 250, x + 250, z - 250, z + 250]);
}
{ // neon sign above the sofa
  const nt = tex(1024, 320, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.font = '700 170px Comfortaa, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [b, a] of [[40, 0.35], [18, 0.6], [6, 1]]) { g.shadowColor = '#ff3d8b'; g.shadowBlur = b; g.strokeStyle = `rgba(255,120,180,${a})`; g.lineWidth = 10; g.strokeText('Acid', w / 2, h / 2); }
    g.shadowBlur = 0; g.lineWidth = 4; g.strokeStyle = '#fff0f6'; g.strokeText('Acid', w / 2, h / 2);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5 * U, 0.47 * U), new THREE.MeshBasicMaterial({ map: nt, transparent: true, toneMapped: false }));
  sign.position.set(0, 1.75 * U, FZ - 8); sign.rotation.y = Math.PI; scene.add(sign);
  const pl = new THREE.PointLight(0xff3d8b, 0.9, 2.6 * U, 0); pl.position.set(0, 1.7 * U, FZ - 300); scene.add(pl);
}
{ // second pendant over the sofa corner
  const x = 0, z = FZ - 1.5 * U, y = R.h - 0.7 * U;
  box(8, R.h - y, 8, steel, x, (R.h + y) / 2, z, scene, false);
  const shade = new THREE.Mesh(new THREE.SphereGeometry(230, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), std({ color: 0xc4552d, roughness: 0.5, side: THREE.DoubleSide }));
  shade.position.set(x, y - 120, z); scene.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(60, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffe6bd })); bulb.position.set(x, y - 150, z); scene.add(bulb);
  const l = new THREE.PointLight(0xffd2a0, 1.4, 4 * U, 0); l.position.set(x, y - 220, z); scene.add(l);
}
{ // second rug in the sofa corner
  const r2 = plane(2.6 * U, 1.7 * U, std({ map: rugTex, roughness: 1 }), 0, 3, FZ - 1.45 * U, -Math.PI / 2);
  r2.material = std({ map: rugTex, roughness: 1, color: 0x9ab0c8 });
}
// ---- seats: desk chair, sofa, armchair
const seats = [];
const seatMeshes = [];
function addSeat(group, seat) {
  group.traverse(o => { if (o.isMesh) { o.userData.seat = seat; seatMeshes.push(o); o.castShadow = o.receiveShadow = true; } });
  seats.push(seat);
}
const CHAIR_Z = DESK.d / 2 + 0.5 * U;
function officeChair(x, z, rot, seat) {
  const g = new THREE.Group(), cloth = std({ color: 0x232527, roughness: 0.9 }), chrome = std({ color: 0x9a9a9a, metalness: 0.9, roughness: 0.3 });
  for (let i = 0; i < 5; i++) {
    const leg = box(330, 34, 60, chrome, 0, 70, 0, g); leg.geometry.translate(165, 0, 0); leg.rotation.y = i * Math.PI * 2 / 5;
    const c = new THREE.Mesh(new THREE.SphereGeometry(32, 10, 8), cloth); c.position.set(Math.cos(i * Math.PI * 2 / 5) * 320, 32, -Math.sin(i * Math.PI * 2 / 5) * 320); g.add(c);
  }
  const post = new THREE.Mesh(new THREE.CylinderGeometry(30, 36, 0.4 * U, 16), chrome); post.position.y = 70 + 0.2 * U; g.add(post);
  box(560, 90, 540, cloth, 0, 0.48 * U, 0, g);
  const back = box(520, 620, 80, cloth, 0, 0.48 * U + 380, 300, g); back.rotation.x = -0.12;
  box(40, 220, 40, chrome, 0, 0.48 * U + 100, 290, g);
  for (const sx of [-1, 1]) { box(40, 180, 40, chrome, sx * 300, 0.48 * U + 120, 40, g); box(80, 30, 300, cloth, sx * 300, 0.48 * U + 215, 40, g); }
  g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g);
  solids.push([x - 0.32 * U, x + 0.32 * U, z - 0.32 * U, z + 0.32 * U]);
  addSeat(g, seat);
}
officeChair(0, CHAIR_Z, 0.12, { id: 'chair', name: 'Stuhl am Mischpult', pos: new THREE.Vector3(0, 1.2 * U, CHAIR_Z + 0.06 * U), yaw: 0, pitch: -0.45, stand: new THREE.Vector3(0, EYE, CHAIR_Z + 0.85 * U) });
{
  const c = dw(0, 0, CHAIR_Z);
  officeChair(c.x, c.z, MDESK.yaw - 0.1, { id: 'chair2', name: 'Stuhl an den Geräten', pos: dw(0, 1.2 * U, CHAIR_Z + 0.06 * U), yaw: MDESK.yaw, pitch: -0.45, stand: dw(0, EYE, CHAIR_Z + 0.85 * U) });
}
{ // armchair by the record shelf, facing into the room
  const g = new THREE.Group(), leather = std({ color: 0x7a3b1e, roughness: 0.55 });
  box(1.0 * U, 0.24 * U, 0.9 * U, leather, 0, 0.12 * U + 80, 0, g);
  box(0.62 * U, 0.12 * U, 0.66 * U, leather, 0, 0.3 * U, -0.06 * U, g);
  const bk = box(1.0 * U, 0.62 * U, 0.2 * U, leather, 0, 0.55 * U, 0.36 * U, g); bk.rotation.x = -0.15;
  for (const sx of [-1, 1]) box(0.18 * U, 0.42 * U, 0.9 * U, leather, sx * 0.41 * U, 0.33 * U, 0, g);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(40, 80, 40, steel, sx * 0.42 * U, 40, sz * 0.38 * U, g);
  const x = R.x1 - 1.25 * U, z = 4.9 * U;
  g.position.set(x, 0, z); g.rotation.y = Math.PI / 2; scene.add(g);
  addSeat(g, { id: 'arm', name: 'Sessel', pos: new THREE.Vector3(x + 0.08 * U, 1.05 * U, z), yaw: Math.PI / 2, pitch: -0.08, stand: new THREE.Vector3(x - 1.0 * U, EYE, z) });
  solids.push([x - 0.45 * U, x + 0.45 * U, z - 0.5 * U, z + 0.5 * U]);
}
{ // second plant, back-left corner
  const g = new THREE.Group();
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(260, 200, 480, 28), std({ color: 0x2b2b2b, roughness: 0.6 })); pot.position.y = 240; g.add(pot);
  const leaf = std({ color: 0x3d7a3a, roughness: 0.7 });
  for (let i = 0; i < 18; i++) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(110, 12, 8), leaf);
    l.scale.set(0.5, 5 + Math.random() * 3, 1.2);
    const a = i / 18 * Math.PI * 2;
    l.position.set(Math.cos(a) * 140, 800 + Math.random() * 350, Math.sin(a) * 140);
    l.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45); g.add(l);
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  g.position.set(R.x0 + 500, 0, R.z0 + 500); scene.add(g);
  solids.push([R.x0, R.x0 + 800, R.z0, R.z0 + 800]);
}
// ceiling spots to light the bigger room
for (const [x, z] of [[-2.6 * U, 2.6 * U], [2.6 * U, 2.6 * U], [0, 3.6 * U]]) {
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(90, 90, 20, 24), new THREE.MeshBasicMaterial({ color: 0xfff1d6 }));
  disc.position.set(x, R.h - 10, z); scene.add(disc);
  const l = new THREE.PointLight(0xffe0b8, 0.55, 4.5 * U, 0); l.position.set(x, R.h - 200, z); scene.add(l);
}
addSeat(sofaSeat.g, { id: 'sofa', name: 'Sofa', pos: sofaSeat.pos, yaw: 0, pitch: -0.12, stand: sofaSeat.stand });
// pendant lamp + key light on the desk
{
  const y = R.h - 0.62 * U, z = 0.1 * U;
  box(8, R.h - y, 8, steel, 0, (R.h + y) / 2, z, scene, false);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(90, 330, 300, 40, 1, true), std({ color: 0x141414, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }));
  shade.position.set(0, y - 150, z); scene.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(70, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffe6bd })); bulb.position.set(0, y - 260, z); scene.add(bulb);
  const key = new THREE.SpotLight(0xffe2b8, 3.4, 0, 0.78, 0.6, 0);
  key.position.set(0, y - 260, z); key.target.position.set(0, DESK.y, -100);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.camera.near = 300; key.shadow.camera.far = 6000; key.shadow.bias = -0.0003; key.shadow.radius = 4;
  scene.add(key, key.target);
}
{ // pendant over the device desk
  const y = R.h - 0.62 * U, p = dw(0, y, 0.1 * U);
  box(8, R.h - y, 8, steel, p.x, (R.h + y) / 2, p.z, scene, false);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(90, 330, 300, 40, 1, true), std({ color: 0x141414, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }));
  shade.position.set(p.x, y - 150, p.z); scene.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(70, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffe6bd })); bulb.position.set(p.x, y - 260, p.z); scene.add(bulb);
  const key2 = new THREE.SpotLight(0xffe2b8, 3.2, 0, 0.78, 0.6, 0);
  key2.position.set(p.x, y - 260, p.z); key2.target.position.copy(dw(0, DESK.y, -100));
  key2.castShadow = true; key2.shadow.mapSize.set(1536, 1536); key2.shadow.camera.near = 300; key2.shadow.camera.far = 6000; key2.shadow.bias = -0.0003; key2.shadow.radius = 4;
  scene.add(key2, key2.target);
}
{ // pendant over the tape table
  const y = R.h - 0.7 * U, p = tw(0, y, 0.05 * U);
  box(8, R.h - y, 8, steel, p.x, (R.h + y) / 2, p.z, scene, false);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(80, 280, 260, 36, 1, true), std({ color: 0x8a1f14, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }));
  shade.position.set(p.x, y - 130, p.z); scene.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(60, 18, 12), new THREE.MeshBasicMaterial({ color: 0xffe6bd })); bulb.position.set(p.x, y - 230, p.z); scene.add(bulb);
  const key3 = new THREE.SpotLight(0xffe2b8, 3.0, 0, 0.8, 0.6, 0);
  key3.position.set(p.x, y - 230, p.z); key3.target.position.copy(tw(0, DESK.y, -150));
  key3.castShadow = true; key3.shadow.mapSize.set(1024, 1024); key3.shadow.camera.near = 300; key3.shadow.camera.far = 6000; key3.shadow.bias = -0.0003; key3.shadow.radius = 4;
  scene.add(key3, key3.target);
}
scene.add(new THREE.HemisphereLight(0xffeedd, 0x2a1c12, 0.95));
const fill = new THREE.PointLight(0xffd6a8, 0.9, 0, 0); fill.position.set(0, 2.3 * U, 3 * U); scene.add(fill);
// wall shelf ("Regal") with the bong collection
const shelfStrip = std({ color: 0xff7a2a, emissive: 0xff6a1a, emissiveIntensity: 2.2 });
box(3.6 * U * 0.95, 50, 380, wood, 0, SHELF_Y - 25, R.z0 + 190);
box(3.6 * U * 0.95 - 40, 14, 14, shelfStrip, 0, SHELF_Y - 57, R.z0 + 360, scene, false);
for (const sx of [-1, 0, 1]) box(30, 220, 300, steel, sx * 1.3 * U, SHELF_Y - 160, R.z0 + 150, scene, false);
const glow = new THREE.PointLight(0xff8a3a, 2.4, 2.4 * U, 0); glow.position.set(0, SHELF_Y - 200, R.z0 + 380); scene.add(glow);

// ---------------------------------------------------------------- bongs: one on the console desk, five on the shelf
const BONGS = {
  classic: { name: 'Klassiker', glass: 0x8fe0a8 },
  beaker: { name: 'Beaker', glass: 0x9cc8ff },
  bubble: { name: 'Kugel', glass: 0xc9a2ff },
  bamboo: { name: 'Bambus', wood: true },
  acryl: { name: 'Acryl', glass: 0xe8402c, opaque: true },
  double: { name: 'Doppelkammer', glass: 0xffc46a },
  ice: { name: 'Eis', glass: 0xa8f0ff },
  ceramic: { name: 'Keramik', ceramic: true },
  mini: { name: 'Mini', glass: 0xff8fc8, small: true },
  perc: { name: 'Perkolator', glass: 0x5fd0c0 },
};
const BONG_TYPES = Object.keys(BONGS);
const BONG_DEFAULT = { desk: 'classic', shelf: BONG_TYPES.slice(1) };
const smokeTex = tex(128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(235,235,230,0.9)'); gr.addColorStop(0.45, 'rgba(220,220,215,0.35)'); gr.addColorStop(1, 'rgba(210,210,205,0)');
  g.clearRect(0, 0, w, h); g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
function makeBong(type) {
  const c = BONGS[type], g = new THREE.Group(), parts = [];
  const glass = c.wood ? std({ color: 0xc9a45c, roughness: 0.7 })
    : c.ceramic ? new THREE.MeshPhysicalMaterial({ color: 0x18181c, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 })
    : new THREE.MeshPhysicalMaterial({ color: c.glass, transparent: true, opacity: c.opaque ? 0.82 : 0.34, roughness: 0.06, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });
  const V2 = (r, y) => new THREE.Vector2(r, y);
  // outer profile (radius, height) and the height of the chamber that fills with smoke
  const prof = {
    classic: [V2(0, 0), V2(78, 0), V2(82, 20), V2(80, 200), V2(44, 250), V2(40, 600), V2(50, 640), V2(46, 650)],
    beaker: [V2(0, 0), V2(135, 0), V2(138, 18), V2(46, 300), V2(42, 700), V2(54, 740), V2(50, 752)],
    bubble: [V2(0, 0), V2(60, 0), V2(112, 60), V2(124, 130), V2(104, 220), V2(40, 270), V2(36, 580), V2(46, 612), V2(42, 622)],
    bamboo: [V2(0, 0), V2(66, 0), V2(66, 560), V2(60, 570)],
    acryl: [V2(0, 0), V2(64, 0), V2(64, 20), V2(58, 380), V2(64, 400), V2(60, 406)],
    double: [V2(0, 0), V2(90, 0), V2(100, 90), V2(80, 190), V2(40, 230), V2(86, 300), V2(90, 380), V2(40, 440), V2(38, 690), V2(48, 720), V2(44, 728)],
    ice: [V2(0, 0), V2(112, 0), V2(116, 20), V2(72, 160), V2(52, 220), V2(50, 820), V2(60, 860), V2(56, 870)],
    ceramic: [V2(0, 0), V2(92, 0), V2(108, 60), V2(114, 160), V2(90, 260), V2(46, 330), V2(42, 520), V2(54, 550), V2(50, 560)],
    mini: [V2(0, 0), V2(62, 0), V2(66, 14), V2(72, 80), V2(58, 140), V2(30, 172), V2(28, 330), V2(36, 350), V2(33, 356)],
    perc: [V2(0, 0), V2(86, 0), V2(90, 20), V2(86, 200), V2(50, 250), V2(48, 800), V2(58, 840), V2(54, 850)],
  }[type];
  const top = prof[prof.length - 1].y, tubeR = prof[prof.length - 2].x - 6;
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), glass); g.add(body); parts.push(body);
  const gold = std({ color: 0xd8a640, metalness: 0.9, roughness: 0.28 });
  if (c.ceramic) for (const [y, r] of [[60, 108], [200, 110], [540, 52]]) { const t = new THREE.Mesh(new THREE.TorusGeometry(r, 6, 8, 40), gold); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t); parts.push(t); }
  if (type === 'ice') for (let i = 0; i < 3; i++) {          // ice pinches: three glass pins poking into the tube
    const a = i * Math.PI * 2 / 3, pin = new THREE.Mesh(new THREE.CylinderGeometry(9, 4, 40, 10), glass);
    pin.position.set(Math.cos(a) * 36, 480, Math.sin(a) * 36); pin.rotation.z = Math.PI / 2; pin.rotation.y = -a; g.add(pin); parts.push(pin);
  }
  if (type === 'perc') {                                    // showerhead perc halfway up the tube
    const disk = new THREE.Mesh(new THREE.CylinderGeometry(42, 42, 12, 28), glass); disk.position.y = 480; g.add(disk); parts.push(disk);
    const dt = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 170, 12), glass); dt.position.y = 400; g.add(dt); parts.push(dt);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, sl = new THREE.Mesh(new THREE.BoxGeometry(18, 4, 4), new THREE.MeshBasicMaterial({ color: 0x1f6a60 })); sl.position.set(Math.cos(a) * 30, 474, Math.sin(a) * 30); sl.rotation.y = -a; g.add(sl); }
  }
  if (c.wood) for (const y of [150, 330, 500]) { const r = new THREE.Mesh(new THREE.TorusGeometry(66, 7, 8, 32), std({ color: 0x8a6a30, roughness: 0.7 })); r.rotation.x = Math.PI / 2; r.position.y = y; g.add(r); parts.push(r); }
  // water in the base
  const wr = prof.slice(1, 3).reduce((a, v) => Math.max(a, v.x), 0) - 12;
  const water = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(wr, 120), Math.min(wr, 120), 110, 32), new THREE.MeshStandardMaterial({ color: 0x5aa0c8, transparent: true, opacity: c.wood || c.opaque ? 0 : 0.45, depthWrite: false }));
  water.position.y = 62; if (c.small) { water.scale.y = 0.6; water.position.y = 40; } water.visible = water.material.opacity > 0; g.add(water);
  // smoke column inside the tube (invisible until you pull)
  const smoke = new THREE.Mesh(new THREE.CylinderGeometry(tubeR, tubeR * 1.6, top - 140, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xeeeeea, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  smoke.position.y = 120 + (top - 140) / 2; smoke.visible = false; g.add(smoke);
  // downstem + bowl with an ember
  const metal = std({ color: 0xb9b9b9, metalness: 0.9, roughness: 0.3 });
  const sk = c.small ? 0.62 : 1;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 190, 12), c.wood ? metal : glass);
  stem.position.set(0, 150 * sk, 70 * sk); stem.rotation.x = 0.8; stem.scale.setScalar(sk); g.add(stem); parts.push(stem);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(34, 14, 50, 20, 1, true), metal);
  bowl.position.set(0, 222 * sk, 140 * sk); bowl.rotation.x = 0.8; bowl.scale.setScalar(sk); g.add(bowl); parts.push(bowl);
  const ember = new THREE.Mesh(new THREE.SphereGeometry(22, 16, 10), new THREE.MeshStandardMaterial({ color: 0x3a2a1a, emissive: 0xff5a10, emissiveIntensity: 0, roughness: 1 }));
  ember.position.set(0, 236 * sk, 150 * sk); ember.scale.set(sk, 0.5 * sk, sk); g.add(ember);
  const bubbles = [];
  for (let i = 0; i < 10; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(8 + Math.random() * 8, 8, 6), new THREE.MeshBasicMaterial({ color: 0xdff3ff, transparent: true, opacity: 0 })); b.position.set(rnd(-40, 40), 20, rnd(-40, 40)); b.visible = false; g.add(b); bubbles.push(b); }
  for (const o of parts) { o.castShadow = true; o.userData.bong = type; }
  // where a hand holds it: around the neck, a bit above the middle
  const gripY = top * (c.small ? 0.66 : 0.6);
  let gripR = prof[0].x;
  for (let i = 0; i < prof.length - 1; i++) if (prof[i].y <= gripY && prof[i + 1].y >= gripY) gripR = prof[i].x + (prof[i + 1].x - prof[i].x) * (gripY - prof[i].y) / Math.max(1, prof[i + 1].y - prof[i].y);
  g.userData = { type, top, water, smoke, ember, bubbles, parts, bowl: new THREE.Vector3(0, 236 * sk, 150 * sk), gripY, gripR };
  return g;
}
const DESK_BONG = new THREE.Vector3(MIXW / 2 - 700, DESK.y, DESK.d / 2 - 420);
const shelfSlot = i => new THREE.Vector3((i - 4) * 640, SHELF_Y, R.z0 + 175);
const bongs = {};                       // type -> group
const bongState = { desk: BONG_DEFAULT.desk, shelf: [...BONG_DEFAULT.shelf] };
const bongMeshes = [];
for (const t of BONG_TYPES) { const g = bongs[t] = makeBong(t); scene.add(g); bongMeshes.push(...g.userData.parts); }
function placeBongs(animate) {
  const set = (t, p) => { const g = bongs[t]; g.userData.target = p.clone(); if (!animate) g.position.copy(p); };
  set(bongState.desk, DESK_BONG);
  bongState.shelf.forEach((t, i) => set(t, shelfSlot(i)));
  gl.shadowMap.needsUpdate = true; dirty = true;
}
function swapBong(type) {
  const i = bongState.shelf.indexOf(type);
  if (i < 0 || smoking) return;
  const g = bongs[type], from = g.position.clone();
  hands.reach(() => (g.position.distanceTo(from) < 400 ? g.position : from).clone().add(new THREE.Vector3(0, g.userData.gripY, 0)), 600);
  bongState.shelf[i] = bongState.desk; bongState.desk = type;
  placeBongs(true); S.saveSoon();
  toast(`${BONGS[type].name} steht jetzt am Tisch`);
}
S.saveExtra = () => ({ bongs: bongState, handsOn: hands.enabled, synths: S.synths.map(sy => sy.serialize()), outboard: S.outboard.serialize() });

// smoking: lean in, pull (ember, bubbles, smoke), exhale, then ~15 s high
let smoking = null, holdSmoke = null;
const high = { start: 0, until: 0 };
const HIGH_MS = 15000;
function highK(now) {
  if (now >= high.until) return 0;
  return Math.max(0, Math.min(1, (now - high.start) / 2500, (high.until - now) / 4500));
}
function smoke() {
  if (smoking) return;
  const g = bongs[bongState.desk], now = performance.now();
  const back = { pos: camera.position.clone(), q: camera.quaternion.clone(), focus: view.focus };
  view.focus = null; updateHud();
  if (g.userData.target) { g.position.copy(g.userData.target); g.updateMatrixWorld(); }   // still flying in from the shelf: land it first
  const mouth = g.position.clone().add(new THREE.Vector3(0, g.userData.top, 0));
  const eye = mouth.clone().add(new THREE.Vector3(-40, 110, 330));
  const look = g.localToWorld(g.userData.bowl.clone()).lerp(g.position.clone().setY(g.position.y + g.userData.gripY), 0.5);   // down the tube towards the bowl, where the hands are
  flyTo(eye, new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(eye, look, new THREE.Vector3(0, 1, 0))), 800);
  smoking = { g, t0: now + 800, back };
  bubbleSound(now / 1000);
}
function bubbleSound() {
  const ctx = S.ensureAudio(), t = ctx.currentTime + 0.8;
  for (let i = 0; i < 26; i++) {
    const at = t + i * 0.075 + Math.random() * 0.04, o = ctx.createOscillator(), gn = ctx.createGain();
    o.type = 'sine'; const f = 180 + Math.random() * 260;
    o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(f * 2.4, at + 0.05);
    gn.gain.setValueAtTime(0, at); gn.gain.linearRampToValueAtTime(0.09, at + 0.008); gn.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
    o.connect(gn); gn.connect(ctx.destination); o.start(at); o.stop(at + 0.08);
  }
  // the exhale: soft filtered noise
  const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), gn = ctx.createGain(), e = t + 2.4;
  n.buffer = S.noiseBuf; f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.6;
  gn.gain.setValueAtTime(0, e); gn.gain.linearRampToValueAtTime(0.12, e + 0.25); gn.gain.exponentialRampToValueAtTime(0.0001, e + 1.6);
  n.connect(f); f.connect(gn); gn.connect(ctx.destination); n.start(e); n.stop(e + 1.7);
}
const puffs = [];
function exhale() {
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  for (let i = 0; i < 22; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false }));
    sp.position.copy(camera.position).add(fwd.clone().multiplyScalar(260 + Math.random() * 120)).add(new THREE.Vector3(rnd(-60, 60), rnd(-90, -30), rnd(-60, 60)));
    sp.scale.setScalar(120);
    sp.userData = { v: fwd.clone().multiplyScalar(rnd(140, 320)).add(new THREE.Vector3(rnd(-80, 80), rnd(30, 120), rnd(-80, 80))), t0: performance.now() + i * 35, life: rnd(2600, 4200) };
    scene.add(sp); puffs.push(sp);
  }
}
function stepBongs(now, dt) {
  let busy = false;
  for (const t of BONG_TYPES) {           // swapping between shelf and desk: a little arc through the air
    const g = bongs[t], tg = g.userData.target; if (!tg) continue;
    const d = g.position.distanceTo(tg);
    if (d > 1) { const k = 1 - Math.exp(-dt * 5); g.position.lerp(tg, k); g.position.y += Math.min(d, 600) * 0.06 * Math.sin(Math.min(1, d / 2000) * Math.PI); busy = true; gl.shadowMap.needsUpdate = true; }
    else if (d > 0) g.position.copy(tg);
  }
  if (smoking && holdSmoke != null) smoking.t0 = now - holdSmoke * 1000;   // test hook: freeze the pull at a moment
  if (smoking) {
    const u = smoking.g.userData, t = (now - smoking.t0) / 1000;
    busy = true;
    if (t > 0) {
      const pull = Math.min(1, t / 2.0);
      u.ember.material.emissiveIntensity = t < 2.2 ? 1.5 + 1.5 * pull + Math.random() * 0.6 : Math.max(0, 3 - (t - 2.2) * 3);
      u.smoke.material.opacity = t < 2.0 ? 0.55 * pull : Math.max(0, 0.55 - (t - 2.0) * 2.2);
      u.smoke.visible = u.smoke.material.opacity > 0.002;
      u.bubbles.forEach((b, i) => {
        const ph = (t * 3 + i * 0.37) % 1;
        b.material.opacity = t < 2.1 && u.water.material.opacity > 0 ? 0.8 * (1 - ph) : 0;
        b.visible = b.material.opacity > 0.002;                 // fully transparent objects still cost a draw call
        b.position.y = 20 + ph * 100;
      });
    }
    if (t > 2.2 && !smoking.done) {
      smoking.done = true;
      const b = smoking.back;
      flyTo(b.pos, b.q, 1100);
      exhale();
      const n = performance.now();
      high.start = n > high.until ? n : Math.min(n, high.start);
      high.until = n + HIGH_MS;
      toast('Puuh … alles ganz schön langsam');
    }
    if (t > 3.6) { u.ember.material.emissiveIntensity = 0; u.bubbles.forEach(b => { b.material.opacity = 0; b.visible = false; }); u.smoke.visible = false; smoking = null; }
  }
  for (let i = puffs.length - 1; i >= 0; i--) {
    const sp = puffs[i], d = sp.userData, a = (now - d.t0) / d.life;
    if (a < 0) continue;
    busy = true;
    if (a >= 1) { scene.remove(sp); sp.material.dispose(); puffs.splice(i, 1); continue; }
    sp.position.addScaledVector(d.v, dt); d.v.multiplyScalar(1 - dt * 0.9); d.v.y += dt * 30;
    sp.scale.setScalar(120 + a * 900);
    sp.material.opacity = 0.55 * Math.sin(Math.min(1, a * 4) * Math.PI / 2) * (1 - a);
  }
  return busy;
}

// ---------------------------------------------------------------- machines on the desk
const measure = $('#measure');
function mount(m) {
  const el = document.createElement('div');
  el.className = 'm3d';
  el.appendChild(m.render());
  measure.appendChild(el);
  const w = el.offsetWidth, h = el.offsetHeight;
  measure.removeChild(el);
  const group = new THREE.Group();
  const obj = new CSS3DObject(el); obj.position.z = 1; group.add(obj);
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(w, h), holeMat); hole.position.z = 1; group.add(hole);
  const c = CATALOG[m.type], T = 70;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w + 10, h + 10, T), std({ color: c.body, roughness: 0.45, metalness: c.metal }));
  body.position.z = -T / 2; body.castShadow = body.receiveShadow = true; body.userData.machine = m;
  group.add(body);
  deskG.add(group);
  m.g = { group, el, obj, hole, body, w, h, T, tilt: 0, target: new THREE.Vector3() };
  el.classList.toggle('muted', m.muted);
  // a first click on a machine you are not standing at walks you there instead of pressing something
  let swallow = false;
  el.addEventListener('pointerdown', e => { if (view.focus !== m) { swallow = true; e.stopPropagation(); e.preventDefault(); focusOn(m); } }, true);
  el.addEventListener('click', e => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  el.addEventListener('dblclick', e => { if (swallow) e.stopPropagation(); }, true);
}
function unmount(m) {
  m.g.group.removeFromParent();
  m.g.el.remove();                       // CSS3DObject only cleans up when removed directly, not via its parent
  m.g.body.geometry.dispose(); m.g.body.material.dispose(); m.g.hole.geometry.dispose();
}
function layout() {
  const ms = S.machines;
  const rows = [
    { list: ms.slice(0, 3), frontZ: DESK.d / 2 - 120, baseY: DESK.y, tilt: 6 },
    { list: ms.slice(3, 6), frontZ: RISER.z1 - 30, baseY: DESK.y + RISER.h, tilt: 18 },
  ];
  for (const r of rows) {
    const gap = 70, total = r.list.reduce((s, m) => s + m.g.w, 0) + gap * Math.max(0, r.list.length - 1);
    let x = -total / 2;
    const t = r.tilt * Math.PI / 180;
    for (const m of r.list) {
      const { w, h, T } = m.g;
      m.g.tilt = t;
      m.g.rotX = -Math.PI / 2 + t;
      m.g.target.set(x + w / 2, r.baseY + (h / 2) * Math.sin(t) + T * Math.cos(t), r.frontZ - (h / 2) * Math.cos(t) + T * Math.sin(t));
      if (m.g.group.position.lengthSq() === 0) { m.g.group.position.copy(m.g.target); m.g.group.rotation.set(m.g.rotX, 0, 0); }
      x += w + gap;
    }
  }
  S.mixer.setConnected([...ms.map(m => m.type), ...S.synths.map(sy => sy.type)]);
  rebuildCables();
  dirty = true;
}
// ---------------------------------------------------------------- mixing console
const MIX = { type: 'mix', parts: [], g: null, jx: [] };
const MIX_TILT = 13 * Math.PI / 180;
const bridgeTex = tex(1024, 128, (g, w, h) => {
  g.fillStyle = '#2b2f34'; g.fillRect(0, 0, w, h); grain(g, w, h, 6);
  g.fillStyle = '#ff7a2a'; g.font = '30px Michroma, sans-serif'; g.textBaseline = 'middle'; g.fillText('RETROLAB', 40, h / 2);
  g.fillStyle = '#e9e5dc'; g.font = '22px Michroma, sans-serif'; g.fillText('MX-2004', 300, h / 2 + 2);
  // two analog VU meters on the bridge
  for (const [x, l] of [[w - 330, 'L'], [w - 170, 'R']]) {
    g.fillStyle = '#111'; g.fillRect(x - 4, 16, 148, 96);
    const gr = g.createLinearGradient(0, 20, 0, 108); gr.addColorStop(0, '#fbe7b0'); gr.addColorStop(1, '#e8c77a');
    g.fillStyle = gr; g.fillRect(x, 20, 140, 88);
    g.strokeStyle = '#222'; g.lineWidth = 2; g.beginPath(); g.arc(x + 70, 118, 70, Math.PI * 1.22, Math.PI * 1.78); g.stroke();
    g.strokeStyle = '#c02a1a'; g.lineWidth = 4; g.beginPath(); g.arc(x + 70, 118, 70, Math.PI * 1.62, Math.PI * 1.78); g.stroke();
    g.fillStyle = '#222'; g.font = '700 14px Archivo, sans-serif'; g.fillText('VU', x + 8, 98); g.fillText(l, x + 122, 98);
    g.strokeStyle = '#111'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 70, 112); g.lineTo(x + 40, 44); g.stroke();
  }
});
function mountMixer() {
  const el = document.createElement('div');
  el.className = 'm3d';
  el.appendChild(S.mixer.render());
  measure.appendChild(el);
  const SC = 1.3;                                // the console is drawn a bit larger than 1 px = 1 unit
  const w0 = el.offsetWidth, h0 = el.offsetHeight, r0 = el.getBoundingClientRect(), w = w0 * SC, h = h0 * SC;
  MIX.jx = [...el.querySelectorAll('.strip')].map(st => { const r = st.getBoundingClientRect(); return (r.left + r.width / 2 - r0.left - w0 / 2) * SC; });
  measure.removeChild(el);
  const group = new THREE.Group();
  const obj = new CSS3DObject(el); obj.position.z = 2; obj.scale.setScalar(SC); group.add(obj);
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(w, h), holeMat); hole.position.z = 2; group.add(hole);
  const t = MIX_TILT, frontZ = DESK.d / 2 - 260, frontH = 70;
  const target = new THREE.Vector3(0, DESK.y + frontH + (h / 2) * Math.sin(t), frontZ - (h / 2) * Math.cos(t));
  group.position.copy(target); group.rotation.set(-Math.PI / 2 + t, 0, 0); scene.add(group);
  // body: the side profile, extruded over the full width
  const backZ = frontZ - h * Math.cos(t), backH = frontH + h * Math.sin(t), W = w + 50;
  const sh = new THREE.Shape();
  sh.moveTo(frontZ + 14, 0); sh.lineTo(frontZ + 14, frontH - 10); sh.lineTo(frontZ, frontH); sh.lineTo(backZ, backH); sh.lineTo(backZ - 20, backH); sh.lineTo(backZ - 20, 0); sh.closePath();
  const metal = std({ color: 0x2a2e33, roughness: 0.45, metalness: 0.5 });
  const wedge = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: W, bevelEnabled: false }), metal);
  wedge.rotation.y = -Math.PI / 2; wedge.position.set(W / 2, DESK.y, 0);
  // side cheeks in wood, like a classic console
  const cheeks = [-1, 1].map(sx => {
    const c = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 40, bevelEnabled: false }), wood);
    c.rotation.y = -Math.PI / 2; c.position.set(sx < 0 ? -W / 2 : W / 2 + 40, DESK.y, 0); c.scale.set(1, 1.04, 1); return c;
  });
  // padded arm rest
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(62, 62, W + 80, 24), std({ color: 0x1c1a19, roughness: 0.8 }));
  pad.rotation.z = Math.PI / 2; pad.position.set(0, DESK.y + 62, frontZ + 90);
  // meter bridge behind the work surface
  const bh = backH + 230, bd = 110, side = std({ color: 0x23262a, roughness: 0.5, metalness: 0.4 });
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(W + 80, bh, bd), side);
  bridge.position.set(0, DESK.y + bh / 2, backZ - 20 - bd / 2);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(W + 60, 210), std({ map: bridgeTex, roughness: 0.5 }));
  plate.position.set(0, DESK.y + bh - 112, backZ - 20 + 1); scene.add(plate);
  for (const o of [wedge, ...cheeks, pad, bridge]) { o.castShadow = o.receiveShadow = true; o.userData.machine = MIX; scene.add(o); MIX.parts.push(o); }
  MIX.g = { group, el, obj, hole, body: wedge, w, h, T: 0, tilt: t, target, rotX: group.rotation.x, jackZ: bridge.position.z - bd / 2 - 2, bw: W + 80 };
  // a first click on the console when you are not at it walks you there
  let swallow = false;
  el.addEventListener('pointerdown', e => { if (view.focus !== MIX) { swallow = true; e.stopPropagation(); e.preventDefault(); focusOn(MIX); } }, true);
  el.addEventListener('click', e => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  el.addEventListener('dblclick', e => { if (swallow) e.stopPropagation(); }, true);
}
// ---------------------------------------------------------------- tape recorder on the right table
const TAPE = { type: 'tape', fixed: true, g: null };
MIX.fixed = true;
function catchFirstClick(el, obj) {         // a first click on a panel you are not standing at walks you there
  let swallow = false;
  el.addEventListener('pointerdown', e => { if (view.focus !== obj) { swallow = true; e.stopPropagation(); e.preventDefault(); focusOn(obj); } }, true);
  el.addEventListener('click', e => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  el.addEventListener('dblclick', e => { if (swallow) e.stopPropagation(); }, true);
}
function mountTape() {
  const el = document.createElement('div');
  el.className = 'm3d';
  el.appendChild(S.tape.render());
  measure.appendChild(el);
  const w = el.offsetWidth, h = el.offsetHeight;
  measure.removeChild(el);
  const group = new THREE.Group();
  const obj = new CSS3DObject(el); obj.position.z = 1; group.add(obj);
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(w, h), holeMat); hole.position.z = 1; group.add(hole);
  const Td = 300, body = new THREE.Mesh(new THREE.BoxGeometry(w + 16, h + 16, Td), std({ color: 0x2a2b2d, roughness: 0.5, metalness: 0.4 }));
  body.position.z = -Td / 2; body.castShadow = body.receiveShadow = true; body.userData.machine = TAPE; group.add(body);
  const t = 64 * Math.PI / 180, frontZ = DESK.d / 2 - 260;
  const target = new THREE.Vector3(0, DESK.y + (h / 2) * Math.sin(t) + Td * Math.cos(t), frontZ - (h / 2) * Math.cos(t) + Td * Math.sin(t));
  group.position.copy(target); group.rotation.set(-Math.PI / 2 + t, 0, 0); tapeG.add(group);
  // little feet
  for (const sx of [-1, 1]) box(80, 30, 80, steel, sx * (w / 2 - 60), DESK.y + 15, frontZ - 60, tapeG);
  TAPE.g = { group, el, obj, hole, body, w, h, T: Td, tilt: t, target, rotX: group.rotation.x };
  MIX.parts.push(body);
  catchFirstClick(el, TAPE);
}
// ---------------------------------------------------------------- outboard: a 19" rack on casters, under the tape table, its front leaning back a little
const OB = { type: 'ob', fixed: true, g: null };
const OBP = { x: TDESK.x - 520, z: DESK.d / 2 - 70, PY: 150, D: 740, lean: 13 * Math.PI / 180 };
const obG = new THREE.Group(); obG.position.set(OBP.x, 0, OBP.z); scene.add(obG);
function mountOutboard() {
  const el = document.createElement('div');
  el.className = 'm3d';
  el.appendChild(S.outboard.render());
  measure.appendChild(el);
  const w = el.offsetWidth, h = el.offsetHeight;
  measure.removeChild(el);
  const { PY, D, lean: a } = OBP, sa = Math.sin(a), ca = Math.cos(a), H = h + 40, topY = PY + H * ca;
  const group = new THREE.Group(), target = new THREE.Vector3(0, PY + (h / 2) * ca, -(h / 2) * sa);
  const obj = new CSS3DObject(el); obj.position.z = 1; group.add(obj);
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(w, h), holeMat); hole.position.z = 1; group.add(hole);
  group.position.copy(target); group.rotation.x = -a; obG.add(group);
  const dark = std({ color: 0x141516, roughness: 0.6, metalness: 0.5 }), parts = [];
  const add = m => { m.castShadow = m.receiveShadow = true; m.userData.machine = OB; parts.push(m); return m; };
  const prism = (pts, depth, mat, x) => {        // a side profile (z, y), extruded along x towards -x from x
    const sh = new THREE.Shape(); sh.moveTo(...pts[0]); for (const q of pts.slice(1)) sh.lineTo(...q); sh.closePath();
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false }), mat);
    m.rotation.y = -Math.PI / 2; m.position.x = x; obG.add(m); return add(m);
  };
  // the gear block behind the front panels, and the wooden cheeks following the lean
  prism([[-2, PY], [-2 - h * sa, PY + h * ca], [-D + 40, PY + h * ca], [-D + 40, PY]], w, dark, w / 2);
  const cheek = [[30, 110], [30, PY], [30 - H * sa, topY], [-D, topY], [-D, 110]];
  for (const sx of [-1, 1]) prism(cheek, 44, wood, sx < 0 ? -w / 2 : w / 2 + 44);
  add(box(w + 88, 30, D + 30 - H * sa, wood, 0, topY + 15, (30 - H * sa - D) / 2, obG));               // lid
  const strip = add(box(w, 40, 22, steel, 0, PY + (h + 20) * ca, -(h + 20) * sa + 8, obG)); strip.rotation.x = -a;   // blank strip above the gear
  add(box(w + 88, 40, D + 30, dark, 0, 90, (30 - D) / 2, obG));                                       // plinth
  add(box(w, PY - 110, 16, dark, 0, 110 + (PY - 110) / 2, 0, obG));                                   // kick strip
  for (const sx of [-1, 1]) for (const sz of [0, 1]) {                                               // casters
    const c = new THREE.Mesh(new THREE.CylinderGeometry(34, 34, 28, 16), std({ color: 0x1b1b1b, roughness: 0.7 }));
    c.rotation.z = Math.PI / 2; c.position.set(sx * (w / 2 - 10), 34, sz ? -D + 70 : -20); obG.add(c);
    box(40, 40, 40, steel, sx * (w / 2 - 10), 70, sz ? -D + 70 : -20, obG, false);
  }
  MIX.parts.push(...parts);
  obG.updateMatrixWorld(true);
  solids.push([OBP.x - w / 2 - 80, OBP.x + w / 2 + 80, OBP.z - D - 20, OBP.z + 80]);
  OB.g = { group, el, obj, hole, body: parts[0], w, h, T: 0, tilt: Math.PI / 2 - a, target, rotX: -a };
  catchFirstClick(el, OB);
  S.outboard.restore(saved?.outboard);
}
// ---------------------------------------------------------------- synth rack on the right wall: two tiers, two keyboards each
// rackG: local x runs along the wall (world +z), local z points from the wall into the room (world -x)
const RACK = { z: 1.55 * U, lowY: 1350, upY: 2060, lowFront: 1520, lowTilt: 8, upTilt: 24, SC: 1.25, T: 80, gap: 110 };
const rackG = new THREE.Group(); rackG.position.set(R.x1, 0, RACK.z); rackG.rotation.y = -Math.PI / 2; scene.add(rackG);
rackG.updateMatrixWorld(true);
const rw = (x, y, z) => rackG.localToWorld(new THREE.Vector3(x, y, z));
const SYN_LOOK = { ms1: { wood: true }, jx6: { wood: false }, px5: { wood: true }, fm7: { wood: false } };
const rackWood = std({ map: woodTex, color: 0x9a7a60, roughness: 0.55 });
function mountSynths() {
  const { SC, T, gap } = RACK;
  for (const sy of S.synths) {                     // measure each panel
    const el = document.createElement('div'); el.className = 'm3d'; el.appendChild(sy.render());
    measure.appendChild(el); sy.g = { el, w: el.offsetWidth * SC, h: el.offsetHeight * SC }; measure.removeChild(el);
  }
  const [ms1, jx6, px5, fm7] = S.synths;
  const rows = [{ list: [ms1, px5], tilt: RACK.lowTilt, baseY: RACK.lowY }, { list: [jx6, fm7], tilt: RACK.upTilt, baseY: RACK.upY }];
  const widest = Math.max(...rows.map(r => r.list.reduce((a, sy) => a + sy.g.w, 0) + gap));
  RACK.W = widest + 120;
  for (const r of rows) {
    const t = r.tilt * Math.PI / 180, hMax = Math.max(...r.list.map(sy => sy.g.h));
    // the lower tier stands at the front; the upper one sits back towards the wall, its back 400 off the wall (room for the plugs)
    r.frontZ = r === rows[0] ? RACK.lowFront : 400 + hMax * Math.cos(t) - T * Math.sin(t);
    r.z1 = r.frontZ + T * Math.sin(t) + 40; r.z0 = r.frontZ + T * Math.sin(t) - hMax * Math.cos(t) - 40;
    let x = -(r.list.reduce((a, sy) => a + sy.g.w, 0) + gap) / 2;
    for (const sy of r.list) {
      const { el, w, h } = sy.g, xc = x + w / 2; x += w + gap;
      const group = new THREE.Group();
      const obj = new CSS3DObject(el); obj.position.z = 1; obj.scale.setScalar(SC); group.add(obj);
      const hole = new THREE.Mesh(new THREE.PlaneGeometry(w, h), holeMat); hole.position.z = 1; group.add(hole);
      const target = new THREE.Vector3(xc, r.baseY + (h / 2) * Math.sin(t) + T * Math.cos(t), r.frontZ - (h / 2) * Math.cos(t) + T * Math.sin(t));
      group.position.copy(target); group.rotation.set(-Math.PI / 2 + t, 0, 0); rackG.add(group);
      // the case: a wedge under the panel, following its tilt down to the shelf
      const z1 = r.frontZ + T * Math.sin(t), y1 = r.baseY + T * Math.cos(t), z2 = z1 - h * Math.cos(t), y2 = y1 + h * Math.sin(t);
      const sh = new THREE.Shape(); sh.moveTo(z1, r.baseY); sh.lineTo(z1, y1); sh.lineTo(z2, y2); sh.lineTo(z2, r.baseY); sh.closePath();
      const W = w + 10, col = CATALOG[sy.type].body;
      const body = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: W, bevelEnabled: false }), std({ color: col, roughness: 0.5, metalness: 0.35 }));
      body.rotation.y = -Math.PI / 2; body.position.set(xc + W / 2, 0, 0);
      body.castShadow = body.receiveShadow = true; body.userData.machine = sy; rackG.add(body); MIX.parts.push(body);
      const cheekMat = SYN_LOOK[sy.type].wood ? wood : std({ color: 0x1a1a1b, roughness: 0.4, metalness: 0.6 }), cw = SYN_LOOK[sy.type].wood ? 46 : 18;
      for (const sx of [-1, 1]) {
        const c = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: cw, bevelEnabled: false }), cheekMat);
        c.rotation.y = -Math.PI / 2; c.position.set(sx < 0 ? xc - W / 2 : xc + W / 2 + cw, 0, 0);
        c.scale.set(1.012, 1.035, 1); c.position.y = -r.baseY * 0.035;       // a touch taller than the case, standing on the shelf
        c.castShadow = c.receiveShadow = true; c.userData.machine = sy; rackG.add(c); MIX.parts.push(c);
      }
      sy.fixed = true;
      sy.g = { group, el, obj, hole, body, w, h, T, tilt: t, target, rotX: group.rotation.x, xc, z2, y2 };
      catchFirstClick(el, sy);
    }
  }
  // the rack itself: two wooden shelves on a steel frame
  for (const r of rows) {
    box(RACK.W, 40, r.z1 - r.z0, rackWood, 0, r.baseY - 20, (r.z0 + r.z1) / 2, rackG);
    for (const sx of [-1, 1]) for (const z of [r.z0 + 35, r.z1 - 35]) box(50, r.baseY - 40, 50, steel, sx * (RACK.W / 2 - 40), (r.baseY - 40) / 2, z, rackG);
    box(RACK.W - 40, 46, 36, steel, 0, r.baseY - 63, r.z0 + 35, rackG);
  }
  const zA = rows[1].z0 + 35, zB = rows[0].z1 - 35;
  for (const sx of [-1, 1]) box(70, 36, zB - zA + 120, steel, sx * (RACK.W / 2 - 40), 18, (zA + zB) / 2, rackG);
  const a = rw(-RACK.W / 2 - 60, 0, 0), b = rw(RACK.W / 2 + 60, 0, rows[0].z1 + 40);
  solids.push([Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.z, b.z), Math.max(a.z, b.z)]);
  RACK.rows = rows;
  // a lamp over the rack
  const y = R.h - 0.72 * U, p = rw(0, y, 900);
  box(8, R.h - y, 8, steel, p.x, (R.h + y) / 2, p.z, scene, false);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(80, 300, 260, 36, 1, true), std({ color: 0x1f4a52, roughness: 0.5, metalness: 0.35, side: THREE.DoubleSide }));
  shade.position.set(p.x, y - 130, p.z); scene.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(60, 18, 12), new THREE.MeshBasicMaterial({ color: 0xffe6bd })); bulb.position.set(p.x, y - 230, p.z); scene.add(bulb);
  const key4 = new THREE.SpotLight(0xffe2b8, 3.0, 0, 0.85, 0.6, 0);
  key4.position.set(p.x, y - 230, p.z); key4.target.position.copy(rw(0, RACK.lowY, 950));
  key4.castShadow = true; key4.shadow.mapSize.set(1024, 1024); key4.shadow.camera.near = 300; key4.shadow.camera.far = 6000; key4.shadow.bias = -0.0003; key4.shadow.radius = 4;
  scene.add(key4, key4.target);
}
// cables: from every output of every device on the desk, over the back edge, bundled along the floor, up into the console.
// Real-looking: rubber jacket with a little sheen, chrome plugs with strain-relief boots, sag where they hang, velcro ties.
const cables = new THREE.Group(); scene.add(cables);
const CR = 9.5;                                                   // cable radius
const cableMats = {};
const cableMat = c => cableMats[c] ||= new THREE.MeshPhysicalMaterial({ color: new THREE.Color(c), roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.55 });
const plugParts = {
  chrome: std({ color: 0xd4d7db, metalness: 0.85, roughness: 0.26 }),
  rubber: std({ color: 0x151516, roughness: 0.75 }),
  velcro: std({ color: 0x18191b, roughness: 1 }),
  nut: new THREE.CylinderGeometry(15, 15, 8, 6),
  barrel: new THREE.CylinderGeometry(12.5, 12.5, 58, 20),
  knurl: new THREE.CylinderGeometry(13.4, 13.4, 22, 20),
  boot: new THREE.CylinderGeometry(CR + 1.5, 11.5, 70, 16),
  band: new THREE.CylinderGeometry(12.2, 12.2, 8, 16),
  xlr: new THREE.CylinderGeometry(17, 17, 72, 20),
  xlrBoot: new THREE.CylinderGeometry(CR + 2.5, 14, 64, 16),
};
const PLUG_L = 140;                                               // socket face to where the bare cable starts
const UPY = new THREE.Vector3(0, 1, 0);
function plug(at, dir, color, xlr) {                             // dir: pointing out of the socket, along the cable
  const g = new THREE.Group(), P = plugParts, add = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; g.add(m); return m; };
  add(P.nut, P.chrome, 4);
  if (xlr) { add(P.xlr, std({ color: 0x2a2b2e, metalness: 0.6, roughness: 0.35 }), 44); add(P.band, cableMat(color), 82); add(P.xlrBoot, P.rubber, 112); }
  else { add(P.barrel, P.chrome, 37); add(P.knurl, P.rubber, 30); add(P.band, cableMat(color), 70); add(P.boot, P.rubber, 106); }
  g.position.copy(at); g.quaternion.setFromUnitVectors(UPY, dir.clone().normalize());
  g.userData.shared = true;
  cables.add(g);
}
// a cable from socket A to socket B (both with the direction pointing out of the socket), through the given route
function cable(A, dA, B, dB, route, color, opt = {}) {
  dA = dA.clone().normalize(); dB = dB.clone().normalize();
  const pts = [A.clone().addScaledVector(dA, PLUG_L), A.clone().addScaledVector(dA, PLUG_L + 70), ...route, B.clone().addScaledVector(dB, PLUG_L + 70), B.clone().addScaledVector(dB, PLUG_L)];
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const n = Math.min(900, Math.max(60, Math.round(curve.getLength() / 14)));
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, n, opt.r || CR, 10, false), cableMat(color));
  tube.receiveShadow = true; tube.castShadow = !!opt.shadow;
  cables.add(tube);
  plug(A, dA, color, opt.xlr); plug(B, dB, color, opt.xlr);
}
// draping over a table edge and hanging down to the floor (J-shape), x/z given as world points top and floor
function drape(top, edgeOut, floor) {                            // top: point on the table edge; edgeOut: horizontal unit vector away from the table
  const h = top.y, o = edgeOut;
  return [
    top.clone().addScaledVector(o, CR + 6).add(new THREE.Vector3(0, -CR - 10, 0)),
    top.clone().addScaledVector(o, CR + 30).setY(h * 0.62),
    top.clone().addScaledVector(o, CR + 55).setY(h * 0.26),
    top.clone().lerp(floor, 0.62).setY(CR + 22),
    floor.clone().setY(CR),
  ];
}
// a polyline on the floor, sampled every `step` with an offset to the side (for bundles) and a gentle bulge between ties
function floorRun(C, s0, s1, side, lift, phase, tieEvery) {
  const segs = []; let L = 0;
  for (let i = 0; i < C.length - 1; i++) { const l = C[i].distanceTo(C[i + 1]); segs.push([C[i], C[i + 1], L, l]); L += l; }
  const at = s => {
    for (const [a, b, s0_, l] of segs) if (s <= s0_ + l || b === C[C.length - 1]) {
      const t = Math.max(0, Math.min(1, (s - s0_) / l)), p = a.clone().lerp(b, t), d = b.clone().sub(a).normalize();
      return { p, n: new THREE.Vector3(-d.z, 0, d.x) };
    }
  };
  const out = [];
  for (let s = s0; ; s = Math.min(s1, s + 180)) {
    const { p, n } = at(s), bulge = tieEvery ? Math.abs(Math.sin(Math.PI * s / tieEvery)) : 1;
    p.addScaledVector(n, side + Math.sign(side || 1) * bulge * 4 + Math.sin(s * 0.004 + phase) * 3 * bulge).setY(lift);
    out.push(p);
    if (s >= s1) break;
  }
  return { pts: out, at, L };
}
const projS = (C, q) => {                                         // arc length of the point on polyline C closest to q
  let best = Infinity, bs = 0, L = 0;
  for (let i = 0; i < C.length - 1; i++) {
    const a = C[i], b = C[i + 1], ab = b.clone().sub(a), l = ab.length(), t = Math.max(0, Math.min(1, q.clone().sub(a).dot(ab) / (l * l)));
    const d = a.clone().addScaledVector(ab, t).distanceToSquared(q);
    if (d < best) { best = d; bs = L + t * l; }
    L += l;
  }
  return bs;
};
function velcroTie(p, dir, w, h) {
  const sh = new THREE.Shape(), r = 8, rr = (sh_, x, y, W, H, R) => { sh_.moveTo(x + R, y); sh_.lineTo(x + W - R, y); sh_.quadraticCurveTo(x + W, y, x + W, y + R); sh_.lineTo(x + W, y + H - R); sh_.quadraticCurveTo(x + W, y + H, x + W - R, y + H); sh_.lineTo(x + R, y + H); sh_.quadraticCurveTo(x, y + H, x, y + H - R); sh_.lineTo(x, y + R); sh_.quadraticCurveTo(x, y, x + R, y); };
  rr(sh, -w / 2 - 5, 0, w + 10, h + 6, r);
  const hole = new THREE.Path(); rr(hole, -w / 2 - 1, 1, w + 2, h + 1, r - 3); sh.holes.push(hole);
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 26, bevelEnabled: false, curveSegments: 4 }), plugParts.velcro);
  m.position.copy(p).setY(-1); m.rotation.y = Math.atan2(dir.x, dir.z); m.translateZ(-13);
  cables.add(m);
}
function rebuildCables() {
  for (const c of [...cables.children]) { if (!c.userData.shared) c.geometry.dispose(); cables.remove(c); }
  if (!MIX.g) return;
  const back = -DESK.d / 2, mx = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  const dq = deskG.getWorldQuaternion(new THREE.Quaternion());
  const dOut = new THREE.Vector3(0, 0, -1).applyQuaternion(dq);   // away from the device desk, behind it
  const mixOut = new THREE.Vector3(0, 0, -1);
  // the floor route of the bundle: behind the device desk, round the corner, behind the console desk
  const BZ = back - 95;
  const C = [dw(-DESK.w / 2 + 100, 0, back - 230), dw(DESK.w / 2 - 60, 0, back - 230), new THREE.Vector3(-MIXW / 2 - 160, 0, BZ - 40), new THREE.Vector3(-MIXW / 2 + 120, 0, BZ), new THREE.Vector3(MIXW / 2, 0, BZ)];
  // collect every machine output
  const outs = [];
  for (const m of S.machines) {
    const g = m.g; if (!g) continue;
    mx.compose(g.target, q.setFromEuler(new THREE.Euler(g.rotX, 0, 0)), one);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q).applyQuaternion(dq);   // out of the panel's top edge
    S.mixer.channelsOf(m.type).forEach((ch, k) => {
      const loc = new THREE.Vector3(g.w / 2 - 90 - k * 46, g.h / 2 + 2, -g.T / 2).applyMatrix4(mx);
      outs.push({ ch, loc, A: deskG.localToWorld(loc.clone()), up, k });
    });
  }
  // slots in the bundle: two layers, ordered by where they leave it
  const byLeave = [...outs].sort((a, b) => MIX.jx[a.ch.i] - MIX.jx[b.ch.i]);
  const cols = Math.ceil(byLeave.length / 2), D = CR * 2.05;
  byLeave.forEach((o, j) => { o.side = ((j >> 1) - (cols - 1) / 2) * D + (j & 1) * D * 0.5; o.lift = (j & 1) ? CR * 2.7 : CR; });
  let sJoinMax = 0, sLeaveMin = Infinity, Ltot = 0;
  for (let i = 0; i < C.length - 1; i++) Ltot += C[i].distanceTo(C[i + 1]);
  outs.forEach((o, n) => {
    const { loc, A, up, ch } = o, jx = MIX.jx[ch.i], col = S.mixer.stemColor[ch.stem];
    // down the back of the machine onto the riser, over its back edge and down to the floor
    const sx = loc.x + (o.k - 1.5) * 30, riserY = DESK.y + RISER.h;
    const onRiser = dw(sx, riserY + CR, RISER.z0 + 60), edge = dw(sx, riserY, RISER.z0 - 20 + 0);
    const drop = drape(edge, dOut, dw(sx + 40, 0, back - 170));
    const touch = drop[drop.length - 1];
    const sJoin = projS(C, touch) + 120, sLeave = projS(C, new THREE.Vector3(jx, 0, BZ)) - 160;
    sJoinMax = Math.max(sJoinMax, sJoin); sLeaveMin = Math.min(sLeaveMin, sLeave);
    const run = floorRun(C, sJoin, sLeave, o.side, o.lift, n * 1.7, 700).pts;
    const top = new THREE.Vector3(jx, DESK.y, back);
    // up from the floor, over the console desk's back edge, along the top into the meter bridge
    const rise = drape(top, mixOut, new THREE.Vector3(jx + (o.side * 0.3), 0, BZ + o.side * 0.2)).reverse();
    const mid = A.clone().lerp(onRiser, 0.5); mid.y = Math.max(onRiser.y, A.y) - 40;
    const B = new THREE.Vector3(jx, DESK.y + 130, MIX.g.jackZ);
    cable(A, up, B, mixOut, [mid, onRiser, ...drop, ...run, ...rise, new THREE.Vector3(jx, DESK.y + CR, back + 50), new THREE.Vector3(jx, DESK.y + CR, MIX.g.jackZ - 330)], col);
  });
  // velcro ties along the stretch where all cables run together
  if (outs.length > 1) {
    const w = cols * D + D * 0.5, h = CR * 3.8;
    const f = floorRun(C, 0, Ltot, 0, 0, 0, 0);
    for (let s = Math.ceil((sJoinMax + 150) / 700) * 700; s < sLeaveMin - 100; s += 700) {
      const a = f.at(s), d = new THREE.Vector3(a.n.z, 0, -a.n.x);
      velcroTie(a.p, d, w, h);
    }
  }
  // main outs to the tape machine (red/white) and to the two monitors (XLR)
  const bx = MIX.g.bw / 2;
  if (TAPE.g) {
    TAPE.g.group.updateMatrixWorld(true);
    const tq = TAPE.g.group.getWorldQuaternion(new THREE.Quaternion()), tOut = new THREE.Vector3(0, 1, 0).applyQuaternion(tq);   // out of the top edge of the case
    const tBack = new THREE.Vector3(0, 0, -1).applyQuaternion(tapeG.quaternion);
    [[0xd8262b, -1], [0xf2f2ee, 1]].forEach(([col, s]) => {
      const A = new THREE.Vector3(bx - 150 + s * 40, DESK.y + 80, MIX.g.jackZ);
      const B = TAPE.g.group.localToWorld(new THREE.Vector3(-TAPE.g.w / 2 + 120 + s * 45, TAPE.g.h / 2 + 8, -TAPE.g.T * 0.55));
      const tx = -TAPE.g.w / 2 + 120 + s * 45, fz = BZ + 28 + s * 22;     // straight up behind the machine; on the floor just in front of the synth bundle
      const edge = tw(tx, DESK.y, back), floorT = tw(tx - 90, CR, 0).setZ(fz);
      const fl = [new THREE.Vector3(A.x + 30, CR, fz), new THREE.Vector3((A.x + floorT.x) / 2, CR, fz + 6), floorT];
      const onTop = tw(tx, DESK.y + CR, back + 70);
      cable(A, mixOut, B, tOut, [
        new THREE.Vector3(A.x, DESK.y + CR, MIX.g.jackZ - 280), new THREE.Vector3(A.x, DESK.y + CR, back + 50),
        ...drape(new THREE.Vector3(A.x, DESK.y, back), mixOut, fl[0]).slice(0, -1), ...fl,
        ...drape(edge, tBack, floorT).reverse().slice(1), onTop,
      ], col);
    });
  }
  // the synths in the rack: down behind the rack, along the right wall, round the plant, along the back wall
  // behind the tape table and up into their channels; a second bundle with its own velcro ties
  if (RACK.rows) {
    const SZ = BZ - 48;
    const C2 = [rw(RACK.W / 2 + 100, 0, 95), rw(-RACK.W / 2 - 300, 0, 95), new THREE.Vector3(R.x1 - 95, 0, -230), new THREE.Vector3(8150, 0, -320), new THREE.Vector3(7950, 0, SZ), new THREE.Vector3(MIXW / 2 + 200, 0, SZ), new THREE.Vector3(-MIXW / 2, 0, SZ)];
    const rq = rackG.getWorldQuaternion(new THREE.Quaternion()), rOut = new THREE.Vector3(0, 0, -1).applyQuaternion(rq);
    const souts = S.synths.filter(sy => sy.g?.z2 != null).map(sy => {
      const ch = S.mixer.channelsOf(sy.type)[0], g = sy.g;
      const loc = new THREE.Vector3(g.xc + g.w / 2 - 130, g.y2 - 48, g.z2 - 1);
      return { sy, ch, loc, A: rackG.localToWorld(loc.clone()) };
    });
    const ord = [...souts].sort((a, b) => MIX.jx[b.ch.i] - MIX.jx[a.ch.i]);
    const D = CR * 2.05;
    ord.forEach((o, j) => { o.side = ((j >> 1) - 0.5) * D + (j & 1) * D * 0.5; o.lift = (j & 1) ? CR * 2.7 : CR; });
    let j0 = 0, l0 = Infinity;
    souts.forEach((o, n) => {
      const { loc, A, ch } = o, jx = MIX.jx[ch.i], col = ch.color;
      // hang straight down behind the keyboard, then over the floor to the wall
      const zh = loc.z - PLUG_L - 90, x = loc.x;
      const hang = [rw(x, loc.y - 260, zh), rw(x + 10, loc.y * 0.5, zh - 15), rw(x + 30, CR + 26, zh - 30), rw(x + 60, CR, zh - 50)];
      const toWall = rw(x - 120, CR, 220);
      const sJoin = projS(C2, toWall) + 140, sLeave = projS(C2, new THREE.Vector3(jx, 0, SZ)) - 160;
      j0 = Math.max(j0, sJoin); l0 = Math.min(l0, sLeave);
      const run = floorRun(C2, sJoin, sLeave, o.side, o.lift, n * 2.3 + 1, 700).pts;
      const rise = drape(new THREE.Vector3(jx, DESK.y, back), mixOut, new THREE.Vector3(jx + o.side * 0.3, 0, SZ + o.side * 0.3)).reverse();
      const B = new THREE.Vector3(jx, DESK.y + 130, MIX.g.jackZ);
      cable(A, rOut, B, mixOut, [...hang, toWall, ...run, ...rise, new THREE.Vector3(jx, DESK.y + CR, back + 50), new THREE.Vector3(jx, DESK.y + CR, MIX.g.jackZ - 330)], col);
    });
    const f2 = floorRun(C2, 0, 1, 0, 0, 0, 0);
    for (let s2 = Math.ceil((j0 + 150) / 700) * 700; s2 < l0 - 100; s2 += 700) {
      const a = f2.at(s2), d = new THREE.Vector3(a.n.z, 0, -a.n.x);
      velcroTie(a.p, d, 2 * D + D * 0.5, CR * 3.8);
    }
  }
  MONS.forEach((mg, i) => {
    mg.updateMatrixWorld(true);
    const sgn = i ? 1 : -1, mq = mg.getWorldQuaternion(new THREE.Quaternion()), mOut = new THREE.Vector3(0, 0, -1).applyQuaternion(mq);
    const A = new THREE.Vector3(sgn * (bx - 60), DESK.y + 190, MIX.g.jackZ);
    const B = mg.localToWorld(new THREE.Vector3(-sgn * 90, 150, -222));
    const lay = B.clone().addScaledVector(mOut, PLUG_L + 150).setY(DESK.y + CR);
    cable(A, mixOut, B, mOut, [
      new THREE.Vector3(A.x, DESK.y + CR, MIX.g.jackZ - 300),
      new THREE.Vector3((A.x + lay.x) / 2, DESK.y + CR, (MIX.g.jackZ - 300 + lay.z) / 2 - 40),
      lay,
    ], 0x1c1c1e, { xlr: true, r: 11 });
  });
  // the outboard multicore: out of the back of the rack, along the floor through the gap between the tables,
  // behind the console and up into its insert connector on the meter bridge
  if (OB.g) {
    obG.updateMatrixWorld(true);
    const oq = obG.getWorldQuaternion(new THREE.Quaternion()), oBack = new THREE.Vector3(0, 0, -1).applyQuaternion(oq);
    const A = obG.localToWorld(new THREE.Vector3(-OB.g.w / 2 + 150, 300, -OBP.D + 36));
    const gapX = (MIXW / 2 + TDESK.x - TDESK.w / 2) / 2, MR = 20, fz = back - MR - 6, rx = bx - 420;
    const f0 = A.clone().addScaledVector(oBack, PLUG_L + 120).setY(MR);
    const B = new THREE.Vector3(rx, DESK.y + 120, MIX.g.jackZ);
    cable(A, oBack, B, mixOut, [
      A.clone().addScaledVector(oBack, PLUG_L + 60).setY(160), f0,
      new THREE.Vector3(gapX + 160, MR, f0.z - 40), new THREE.Vector3(gapX, MR, f0.z - 200), new THREE.Vector3(gapX, MR, back + 60), new THREE.Vector3(gapX - 120, MR, fz),
      new THREE.Vector3((gapX + rx) / 2, MR, fz),
      ...drape(new THREE.Vector3(rx, DESK.y, back), mixOut, new THREE.Vector3(rx + 120, MR, fz)).reverse().slice(1),
      new THREE.Vector3(rx, DESK.y + MR, back + 50), new THREE.Vector3(rx, DESK.y + MR, MIX.g.jackZ - 330),
    ], 0x111214, { xlr: true, r: MR });
  }
  bakeCables();
  gl.shadowMap.needsUpdate = true; dirty = true;
}
// hundreds of cable pieces, plugs and ties would be hundreds of draw calls: bake them into one mesh per material.
// Same triangles, same materials, so it looks exactly the same, just much cheaper to draw.
function bakeCables() {
  cables.updateMatrixWorld(true);
  const byMat = new Map();
  cables.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    g.clearGroups(); g.applyMatrix4(o.matrixWorld);
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(g);
  });
  for (const c of [...cables.children]) { if (c.isMesh) c.geometry.dispose(); cables.remove(c); }
  for (const [mat, list] of byMat) {
    const m = new THREE.Mesh(mergeGeometries(list, false), mat);
    list.forEach(g => g.dispose());
    m.receiveShadow = true; m.matrixAutoUpdate = false;
    cables.add(m);
  }
}
// camera pose that looks straight down onto a machine's panel and fits it on screen
function frame(m) {
  const { w, h } = m.g, vw = innerWidth, vh = innerHeight;
  const uh = Math.max(200, vh - (vw > 820 ? 150 : 230)) / vh, uw = vw > 900 ? (vw - 320) / vw : (vw - 16) / vw;
  const vf = THREE.MathUtils.degToRad(camera.fov) / 2, hf = Math.atan(Math.tan(vf) * camera.aspect);
  const d = Math.max((w / 2) / (Math.tan(hf) * uw), (h / 2) / (Math.tan(vf) * uh)) * 1.02;
  return { d, vf, upp: 2 * Math.tan(vf) * d / vh };           // upp: world units per screen pixel at zoom 1
}
const ZMAX = 5;
function clampPan(m, z, pan) {
  const { upp } = frame(m), u = upp / z;
  const mx = Math.max(0, m.g.w / 2 - innerWidth * u / 2 + 40), my = Math.max(0, m.g.h / 2 - innerHeight * u / 2 + 90);
  pan.x = THREE.MathUtils.clamp(pan.x, -mx, mx); pan.y = THREE.MathUtils.clamp(pan.y, -my, my);
  return pan;
}
function poseFor(m, zoom = 1, pan = { x: 0, y: 0 }) {
  const { tilt, target } = m.g, par = m.g.group.parent || scene;
  par.updateMatrixWorld();
  const pq = par.getWorldQuaternion(new THREE.Quaternion());
  const n = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt)).applyQuaternion(pq);
  const up = new THREE.Vector3(0, Math.sin(tilt), -Math.cos(tilt)).applyQuaternion(pq);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(pq);
  const c = par.localToWorld(target.clone()).add(n).add(right.multiplyScalar(pan.x)).add(up.clone().multiplyScalar(pan.y));
  const vw = innerWidth, vh = innerHeight, fr = frame(m), vf = fr.vf, d = fr.d / zoom;
  // shift the view so the panel sits in the free band between the HUD bars
  const topH = vw > 820 ? 64 : 104, botH = vw > 820 ? 86 : 110;
  c.add(up.clone().multiplyScalar(((topH - botH) / 2) / vh * 2 * Math.tan(vf) * d));
  const pos = c.clone().add(n.multiplyScalar(d));
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, c, up));
  return { pos, q };
}

// ---------------------------------------------------------------- camera / view state
const HOME = { pos: new THREE.Vector3(0, EYE + 0.3 * U, 4.8 * U), yaw: 0, pitch: -0.3 };
const SHELF = { pos: new THREE.Vector3(0, EYE, DESK.d / 2 + 1.0 * U), yaw: 0, pitch: -0.13 };
const qFrom = (yaw, pitch) => new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
const view = { yaw: HOME.yaw, pitch: HOME.pitch, focus: null, anim: null, zoom: 1, pan: { x: 0, y: 0 }, seat: null };
camera.position.copy(HOME.pos); camera.quaternion.copy(qFrom(view.yaw, view.pitch));
let dirty = true;
function flyTo(pos, q, ms = 750) { ms /= slow; view.anim = { p0: camera.position.clone(), q0: camera.quaternion.clone(), p1: pos, q1: q, t0: performance.now(), ms }; dirty = true; }
function focusOn(m) {
  if (!m?.g) return;
  view.focus = m; view.zoom = 1; view.pan = { x: 0, y: 0 };
  const { pos, q } = poseFor(m);
  flyTo(pos, q);
  updateHud();
  if (m === OB && !OB.hinted) { OB.hinted = true; if (!S.outboard.cables.length) toast('Patchbay: Kabel von SEND (Kanal) zum IN eines Geräts ziehen, vom OUT zurück in RETURN desselben Kanals – schon hängt das Gerät als Insert im Kanal'); }
}
function sit(seat) {
  view.focus = null; view.seat = seat; view.yaw = seat.yaw; view.pitch = seat.pitch;
  flyTo(seat.pos.clone(), qFrom(seat.yaw, seat.pitch), 900); updateHud();
}
function standUp() {
  const s = view.seat; if (!s) return;
  view.seat = null; view.focus = null; view.pitch = Math.max(-0.5, view.pitch * 0.5);
  flyTo(s.stand.clone(), qFrom(view.yaw, view.pitch), 700); updateHud();
}
function toggleSit() {
  if (view.seat) return standUp();
  const p = camera.position;
  let best = seats[0], bd = Infinity;
  for (const st of seats) { const d = Math.hypot(st.pos.x - p.x, st.pos.z - p.z); if (d < bd) { bd = d; best = st; } }
  sit(bd < 2.4 * U ? best : seats.find(st => st.id === 'chair'));
}
function goHome() { if (view.seat) { view.focus = null; view.yaw = view.seat.yaw; view.pitch = view.seat.pitch; flyTo(view.seat.pos.clone(), qFrom(view.yaw, view.pitch)); updateHud(); return; } view.focus = null; view.yaw = HOME.yaw; view.pitch = HOME.pitch; flyTo(HOME.pos.clone(), qFrom(HOME.yaw, HOME.pitch)); updateHud(); }
function goShelf() { view.focus = null; view.yaw = SHELF.yaw; view.pitch = SHELF.pitch; flyTo(SHELF.pos.clone(), qFrom(SHELF.yaw, SHELF.pitch)); updateHud(); }
function toFree() {
  if (view.anim) { camera.position.copy(view.anim.p1); camera.quaternion.copy(view.anim.q1); view.anim = null; }
  const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  view.yaw = e.y; view.pitch = e.x; view.focus = null; updateHud();
}
// zoom so that the panel point under screen point (sx0,sy0) at the start ends up under (sx,sy)
function zoomTo(z, sx, sy, start) {
  const m = view.focus; if (!m) return;
  const st = start || { z: view.zoom, pan: { ...view.pan }, sx, sy };
  z = THREE.MathUtils.clamp(z, 1, ZMAX);
  const { upp } = frame(m), cx = innerWidth / 2, cy = innerHeight / 2, u0 = upp / st.z, u1 = upp / z;
  const px = st.pan.x + (st.sx - cx) * u0, py = st.pan.y - (st.sy - cy) * u0;
  view.zoom = z;
  view.pan = clampPan(m, z, { x: px - (sx - cx) * u1, y: py + (sy - cy) * u1 });
  const { pos, q } = poseFor(m, view.zoom, view.pan);
  if (view.anim) view.anim = null;
  camera.position.copy(pos); camera.quaternion.copy(q); dirty = true;
  updateZoomLabel();
}
function zoomAnimated(z) {
  const m = view.focus; if (!m) return;
  view.zoom = THREE.MathUtils.clamp(z, 1, ZMAX);
  view.pan = clampPan(m, view.zoom, view.pan);
  const { pos, q } = poseFor(m, view.zoom, view.pan);
  flyTo(pos, q, 300); updateZoomLabel();
}
function applyLook() { camera.quaternion.copy(qFrom(view.yaw, view.pitch)); dirty = true; }

// pointer: drag to look, click shelf boxes or machine bodies
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), canvas = stage, tip = $('#tip');
const onPanel = e => !!e.target.closest?.('.m3d');
let drag = null, hover = null;
function pick(e) {
  ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects([...bongMeshes, ...seatMeshes, ...MIX.parts, ...S.machines.map(m => m.g?.body).filter(Boolean)], false);
  return hits[0]?.object || null;
}
function setHover(o, e) {
  if (hover !== o) {
    if (hover?.userData.front) hover.userData.front.emissive.setHex(0x000000);
    hover = o;
    if (o?.userData.front) o.userData.front.emissive.setHex(0x3a2410);
    canvas.style.cursor = o ? 'pointer' : 'grab';
    dirty = true;
  }
  if (o?.userData.seat) {
    tip.textContent = view.seat === o.userData.seat ? `${o.userData.seat.name}: Du sitzt hier` : `${o.userData.seat.name}: Klicken zum Hinsetzen`;
    tip.style.transform = `translate(${e.clientX + 16}px,${e.clientY + 14}px)`; tip.hidden = false;
  } else if (o?.userData.bong) {
    const t = o.userData.bong;
    tip.textContent = t === bongState.desk ? `Bong (${BONGS[t].name}): Klicken zum Rauchen` : `${BONGS[t].name}: Klicken zum Tauschen mit der Bong am Tisch`;
    tip.style.transform = `translate(${e.clientX + 16}px,${e.clientY + 14}px)`; tip.hidden = false;
  } else tip.hidden = true;
}
// shooter mode (desktop with hands on): the mouse is captured, moves the view, clicks act on what is in the crosshair
const FINE = matchMedia('(hover: hover) and (pointer: fine)');
const fpsWanted = () => hands.enabled && FINE.matches;
const locked = () => document.pointerLockElement === canvas;
const CENTER = { get clientX() { return innerWidth / 2; }, get clientY() { return innerHeight / 2; } };
let lockClick = false, lockRetry = 0, walkT = 0;
function requestLock() {
  if (locked() || performance.now() < lockRetry) return;
  lockRetry = performance.now() + 1200;
  try { const r = canvas.requestPointerLock(); r?.catch?.(() => {}); } catch (_) {}
}
document.addEventListener('pointerlockchange', () => {
  const on = locked();
  document.body.classList.toggle('fps', on);
  if (on) { drag = null; setHover(pick(CENTER), CENTER); } else { setHover(null); tip.hidden = true; document.body.classList.remove('aimhit'); lockRetry = performance.now() + 1200; }
  updateFpsHud(); dirty = true;
});
document.addEventListener('pointerlockerror', () => { lockRetry = performance.now() + 1500; });
function updateFpsHud() {
  const b = document.body;
  b.classList.toggle('handcursor', hands.enabled && FINE.matches);
  b.classList.toggle('fpsidle', fpsWanted() && !locked() && !view.focus);
}
document.addEventListener('mousemove', e => {
  if (!locked()) return;
  if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;   // some browsers report a jump right after locking
  if (!view.anim && !smoking && !view.focus) {
    const k = 0.0022 * (0.45 + 0.55 * slow);
    view.yaw -= e.movementX * k;
    view.pitch = THREE.MathUtils.clamp(view.pitch - e.movementY * k, -1.45, 0.9);
    applyLook();
  }
  setHover(pick(CENTER), CENTER);
});
// while the hand turns a knob or pushes a fader (desktop), show its value so you can see what you are setting
const kval = document.createElement('div'); kval.id = 'kval'; kval.hidden = true; document.body.appendChild(kval);
let kTarget = null;
document.addEventListener('pointerdown', e => {
  // a finger on the phone covers the knob just like the hand on the PC
  if (!view.focus || (e.pointerType === 'mouse' && !hands.enabled)) return;
  kTarget = e.target.closest?.('.knob, .fader, .sld') || null;
}, true);
const kEnd = () => { kTarget = null; kval.hidden = true; };
document.addEventListener('pointerup', kEnd, true); document.addEventListener('pointercancel', kEnd, true);
function stepKval() {
  if (!kTarget) return;
  if (!kTarget.isConnected) return kEnd();
  if (S.gesture) { kval.hidden = true; return; }
  const v = kTarget.getAttribute('aria-valuenow'), lab = kTarget.getAttribute('aria-label') || '';
  const txt = `${lab ? `<span>${lab}</span>` : ''}<b>${v}%</b>`;
  if (kval.innerHTML !== txt) kval.innerHTML = txt;
  const r = kTarget.getBoundingClientRect();
  kval.hidden = false;
  const w = kval.offsetWidth, h = kval.offsetHeight;
  const x = Math.max(8, Math.min(innerWidth - w - 8, r.left - w - 14)), y = Math.max(8, r.top - h - 10);
  kval.style.transform = `translate(${x}px,${y}px)`;
}
function act(o) {
  if (o?.userData.bong) { if (o.userData.bong === bongState.desk) smoke(); else swapBong(o.userData.bong); }
  else if (o?.userData.machine) focusOn(o.userData.machine);
  else if (o?.userData.seat && view.seat !== o.userData.seat) sit(o.userData.seat);
}
canvas.addEventListener('pointerdown', e => {
  if (locked()) { if (e.button === 0) lockClick = true; return; }
  if (e.pointerType === 'mouse' && fpsWanted() && !view.focus && !onPanel(e)) { requestLock(); return; }
  if (onPanel(e) || drag) return;
  canvas.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch, moved: false };
  canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', e => {
  if (locked()) return;
  if (!drag) { if (e.pointerType === 'mouse') setHover(onPanel(e) ? null : pick(e), e); return; }
  if (e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (pinch) return;
  if (view.focus && view.zoom > 1.01 && !view.anim) {
    if (!drag.moved && Math.hypot(dx, dy) > 5) { drag.moved = true; drag.start = { z: view.zoom, pan: { ...view.pan }, sx: drag.x, sy: drag.y }; }
    if (drag.moved && drag.start) zoomTo(view.zoom, e.clientX, e.clientY, drag.start);
    return;
  }
  if (!drag.moved && Math.hypot(dx, dy) > 5) {
    drag.moved = true; tip.hidden = true;
    if (view.focus || view.anim) { toFree(); drag.yaw = view.yaw; drag.pitch = view.pitch; }
  }
  if (drag.moved) {
    const k = 1.6 / innerHeight * THREE.MathUtils.degToRad(camera.fov) * 1.2 * (0.4 + 0.6 * slow);
    view.yaw = drag.yaw + dx * k;
    view.pitch = THREE.MathUtils.clamp(drag.pitch + dy * k, -1.45, 0.9);
    applyLook();
  }
});
canvas.addEventListener('pointerup', e => {
  if (locked()) { if (lockClick && !view.anim) act(pick(CENTER)); lockClick = false; return; }
  if (drag && e.pointerId !== drag.id) return;
  const d = drag; drag = null; canvas.style.cursor = hover ? 'pointer' : 'grab';
  if (!d || d.moved) return;
  act(pick(e));
});
canvas.addEventListener('pointerleave', () => { tip.hidden = true; });
canvas.addEventListener('wheel', e => {
  if (onPanel(e)) {   // over a panel: plain wheel belongs to the knobs, pinch/ctrl+wheel zooms
    if (!view.focus || !e.ctrlKey) return;
    e.preventDefault(); zoomTo(view.zoom * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); return;
  }
  e.preventDefault();
  if (view.focus) { zoomTo(view.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY); return; }
  if (view.anim) toFree();
  walk(0, -Math.sign(e.deltaY) * 180 * slow);
}, { passive: false });

// two-finger pinch & pan, anywhere (also on top of a panel)
const pts = new Map();
let pinch = null;
S.gesture = false; S.gestureUntil = 0;
const ptsArr = () => [...pts.values()];
document.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch' || e.target.closest?.('.dlg')) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.target });
  if (pts.size === 2 && view.focus) {
    const [a, b] = ptsArr();
    S.gesture = true; drag = null;
    for (const p of [a, b]) { const k = p.t.closest?.('.knob') || p.t; k.restore?.(); try { for (const id of pts.keys()) k.releasePointerCapture?.(id); } catch (_) {} }
    if (view.anim) { camera.position.copy(view.anim.p1); camera.quaternion.copy(view.anim.q1); view.anim = null; }
    pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, start: { z: view.zoom, pan: { ...view.pan }, sx: (a.x + b.x) / 2, sy: (a.y + b.y) / 2 } };
  }
}, true);
document.addEventListener('pointermove', e => {
  const p = pts.get(e.pointerId); if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (pinch && pts.size >= 2) {
    e.preventDefault();
    const [a, b] = ptsArr();
    zoomTo(pinch.start.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d0, (a.x + b.x) / 2, (a.y + b.y) / 2, pinch.start);
  }
}, { capture: true, passive: false });
const ptEnd = e => {
  if (!pts.delete(e.pointerId)) return;
  if (pinch && pts.size < 2) { pinch = null; S.gestureUntil = performance.now() + 400; }
  if (!pts.size) S.gesture = false;
};
document.addEventListener('pointerup', ptEnd, true);
document.addEventListener('pointercancel', ptEnd, true);
document.addEventListener('click', e => { if (performance.now() < S.gestureUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
// stop the browser's own page zoom inside the studio
document.addEventListener('gesturestart', e => e.preventDefault());

// walking
const keys = new Set();
const BODY = 230;
const blocked = (x, z) => x < R.x0 + BODY || x > R.x1 - BODY || z < R.z0 + BODY || z > R.z1 - BODY ||
  solids.some(b => x > b[0] - BODY && x < b[1] + BODY && z > b[2] - BODY && z < b[3] + BODY);
function walk(strafe, fwd) {
  if (view.seat) { view.seat = null; updateHud(); }
  const p = camera.position, s = Math.sin(view.yaw), c = Math.cos(view.yaw);
  const dx = -s * fwd + c * strafe, dz = -c * fwd - s * strafe, stuck = blocked(p.x, p.z);
  if (stuck || !blocked(p.x + dx, p.z)) p.x += dx;   // slide along walls and furniture
  if (stuck || !blocked(p.x, p.z + dz)) p.z += dz;
  p.x = THREE.MathUtils.clamp(p.x, R.x0 + BODY, R.x1 - BODY);
  p.z = THREE.MathUtils.clamp(p.z, R.z0 + BODY, R.z1 - BODY);
  p.y += (EYE - p.y) * 0.2;
  dirty = true;
}
const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] };
const TURN = { ArrowLeft: 1, KeyQ: 1, ArrowRight: -1, KeyE: -1 };
let joyV = null;
{ // touch joystick
  const joy = $('#joy'), kn = joy.querySelector('i');
  const upd = e => {
    const r = joy.getBoundingClientRect(), R0 = r.width / 2 - 18;
    let dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
    const l = Math.hypot(dx, dy); if (l > R0) { dx *= R0 / l; dy *= R0 / l; }
    kn.style.transform = `translate(${dx}px,${dy}px)`;
    joyV = { x: dx / R0, y: -dy / R0 };
  };
  joy.addEventListener('pointerdown', e => { e.stopPropagation(); joy.setPointerCapture(e.pointerId); if (view.focus || view.anim) toFree(); upd(e); });
  joy.addEventListener('pointermove', e => { if (joy.hasPointerCapture(e.pointerId)) upd(e); });
  const end = () => { joyV = null; kn.style.transform = ''; };
  joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end);
}
const typing = e => e.target.matches('input,textarea,select,[role=slider],.knob');
addEventListener('keydown', e => {
  if (typing(e) || document.body.classList.contains('modal')) return;
  if (MOVE[e.code] || TURN[e.code]) { e.preventDefault(); if (view.focus || view.anim) toFree(); keys.add(e.code); }
  else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.add('Shift');
  else if (e.code === 'Escape') goHome();
  else if (/^Digit[1-4]$/.test(e.code)) { const m = S.machines[+e.code.slice(5) - 1]; if (m) focusOn(m); }
  else if (/^Digit[5-8]$/.test(e.code)) focusOn(S.synths[+e.code.slice(5) - 5]);
  else if (e.code === 'KeyR') goShelf();
  else if (e.code === 'KeyM') focusOn(MIX);
  else if (e.code === 'KeyT') focusOn(TAPE);
  else if (e.code === 'KeyO') focusOn(OB);
  else if (e.code === 'KeyC') toggleSit();
  else if (e.code === 'KeyH') toggleHands();
  else if (view.focus && (e.key === '+' || e.key === '=')) zoomAnimated(view.zoom * 1.5);
  else if (view.focus && (e.key === '-' || e.key === '_')) zoomAnimated(view.zoom / 1.5);
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.key === 'Shift') keys.delete('Shift'); });
addEventListener('blur', () => keys.clear());

// ---------------------------------------------------------------- playing the synths with the computer keyboard
// Like a piano: the home row are the white keys, the row above the black ones (by key position, so it works on
// QWERTZ and QWERTY alike). Z / X (on German keyboards Y / X) shift the octave. The in-game keys show the letters.
const KEYMAP = { KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17 };
const kbHeld = new Map();                                  // key code -> { sy, n }
let layoutMap = null;
const DE_KEYS = { KeyY: 'Z', KeyZ: 'Y', Semicolon: 'Ö', Quote: 'Ä' }, US_KEYS = { Semicolon: ';', Quote: "'" };
const german = () => /^de\b/i.test(navigator.language || '');
const keyName = code => (layoutMap?.get(code) || (german() ? DE_KEYS[code] : US_KEYS[code]) || code.replace(/^Key/, '')).toUpperCase();
navigator.keyboard?.getLayoutMap?.().then(m => { layoutMap = m; S.synths.forEach(labelKeys); }).catch(() => {});
function labelKeys(sy) {
  const map = new Map();
  for (const [code, off] of Object.entries(KEYMAP)) map.set(sy.kbBase + off, keyName(code));
  sy.kbd?.label(map);
}
const synthFocus = () => (S.synths.includes(view.focus) ? view.focus : null);
// the octave switch on the panel and Y/X both end up here
S.onSynthBase = (sy, quiet) => { labelKeys(sy); if (!quiet) toast(`${sy.def.name}: Computertastatur ab ${S.noteName(sy.kbBase)} (${keyName('KeyA')} = ${S.noteName(sy.kbBase)})`); };
function shiftOctave(sy, d) {
  if (!sy.setBase(sy.kbBase + d)) toast(`${sy.def.name}: Ende der Klaviatur erreicht`);
}
function keyPress(sy, n, on) { const k = sy.kbd?.key(n); if (k) hands.press(k, on); }
function releaseKeys() { for (const { sy, n } of kbHeld.values()) { sy.noteOff(n); keyPress(sy, n, false); } kbHeld.clear(); }
const hinted = new Set();
function synthFocusChanged() {
  const f = synthFocus();
  for (const sy of S.synths) sy.el?.classList.toggle('kbmap', sy === f && FINE.matches);   // letters only where there is a keyboard
  if (!f) { if (kbHeld.size) releaseKeys(); return; }
  if (!hinted.has(f) && FINE.matches) {
    hinted.add(f);
    toast(`${f.def.name}: spielen mit ${keyName('KeyA')} ${keyName('KeyS')} ${keyName('KeyD')} … (schwarze Tasten ${keyName('KeyW')} ${keyName('KeyE')} …) · ${keyName('KeyZ')}/${keyName('KeyX')} Oktave · Esc zurück`);
  }
}
addEventListener('keydown', e => {
  const sy = synthFocus();
  if (!sy || e.ctrlKey || e.metaKey || e.altKey || typing(e) || document.body.classList.contains('modal')) return;
  const code = e.code;
  if (code in KEYMAP) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat || kbHeld.has(code)) return;
    const n = sy.kbBase + KEYMAP[code];
    kbHeld.set(code, { sy, n });
    S.ensureAudio(); if (S.ctx.state !== 'running') S.ctx.resume();
    sy.noteOn(n, 0.85); keyPress(sy, n, true);
  } else if (code === 'KeyZ' || code === 'KeyX') {
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) shiftOctave(sy, code === 'KeyX' ? 12 : -12);
  } else if (/^Key[A-Z]$/.test(code)) { e.preventDefault(); e.stopImmediatePropagation(); }   // no walking off by accident while playing
}, true);
addEventListener('keyup', e => {
  const h = kbHeld.get(e.code); if (!h) return;
  kbHeld.delete(e.code); h.sy.noteOff(h.n); keyPress(h.sy, h.n, false);
}, true);
addEventListener('blur', releaseKeys);
document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseKeys(); S.synths.forEach(sy => sy.allOff()); } });

// ---------------------------------------------------------------- loop
let last = performance.now(), firstFrame = true;
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
let hk = 0, slow = 1, lastFilter = '';
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  hk = highK(now); slow = 1 - 0.7 * hk;
  if (stepBongs(now, dt)) dirty = true;
  const filt = hk > 0.01 ? `blur(${(hk * 5).toFixed(1)}px) saturate(${(1 + 0.6 * hk).toFixed(2)}) brightness(${(1 + 0.08 * hk).toFixed(2)})` : '';
  if (filt !== lastFilter) { stage.style.filter = filt; lastFilter = filt; }
  if (S.haze) S.haze.frequency.setTargetAtTime(20000 * Math.pow(0.14, hk), S.ctx.currentTime, 0.1);
  if (hk > 0) dirty = true;
  if (keys.size) {
    let sx = 0, fz = 0, tr = 0;
    for (const k of keys) { if (MOVE[k]) { sx += MOVE[k][0]; fz += MOVE[k][1]; } if (TURN[k]) tr += TURN[k]; }
    const sp = (keys.has('Shift') ? 3 : 1.5) * U * dt * slow;
    if (tr) { view.yaw += tr * 1.9 * dt * slow; applyLook(); }
    if (sx || fz) walk(sx * sp, fz * sp);
  }
  if (joyV) { const sp = 1.7 * U * dt * slow * Math.min(1, Math.hypot(joyV.x, joyV.y) * 1.2); walk(joyV.x * sp * 0.8, joyV.y * sp); }
  const a = view.anim;
  if (a) {
    const t = Math.min(1, (now - a.t0) / a.ms), k = ease(t);
    camera.position.lerpVectors(a.p0, a.p1, k);
    camera.quaternion.slerpQuaternions(a.q0, a.q1, k);
    if (t >= 1) view.anim = null;
    dirty = true;
  }
  for (const m of S.machines) {
    const g = m.g; if (!g) continue;
    const p = g.group.position, k = 1 - Math.exp(-dt * 6);
    if (p.distanceToSquared(g.target) > 0.25 || Math.abs(g.group.rotation.x - g.rotX) > 1e-4 || g.group.scale.x < 0.9999) {
      p.lerp(g.target, k);
      g.group.rotation.x += (g.rotX - g.group.rotation.x) * k;
      g.group.scale.setScalar(g.group.scale.x + (1 - g.group.scale.x) * k);
      if (p.distanceToSquared(g.target) < 0.25 && Math.abs(g.group.rotation.x - g.rotX) < 1e-3) { p.copy(g.target); g.group.rotation.x = g.rotX; g.group.scale.setScalar(1); }
      dirty = true; gl.shadowMap.needsUpdate = true;
    }
  }
  if (locked()) {
    if (view.focus || !fpsWanted() || document.body.classList.contains('modal')) document.exitPointerLock();
    else if (dirty) { setHover(pick(CENTER), CENTER); document.body.classList.toggle('aimhit', !!hover); }
  } else if (fpsWanted() && !view.focus && !view.anim && !document.body.classList.contains('modal') && navigator.userActivation?.isActive) requestLock();
  const fi = fpsWanted() && !locked() && !view.focus;
  if (fi !== document.body.classList.contains('fpsidle')) updateFpsHud();
  walkT += (keys.size || joyV ? dt : 0);
  handState.walk = walkT; handState.walking = keys.size || joyV ? 1 : 0;
  if (hands.update(now, dt, handState)) dirty = true;
  stepKval();
  if (dirty) {
    cullPanels();
    let q0 = null;
    if (hk > 0) {                       // a slow, heavy sway while high
      q0 = camera.quaternion.clone();
      const s = now / 1000;
      camera.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(s * 0.9) * 0.025 * hk, Math.sin(s * 0.6) * 0.035 * hk, Math.sin(s * 0.7) * 0.05 * hk)));
    }
    gl.render(scene, camera); css.render(scene, camera); dirty = false;
    if (q0) camera.quaternion.copy(q0);
    if (firstFrame) { firstFrame = false; $('#loading').remove(); }
  }
  requestAnimationFrame(loop);
}
const handState = {
  get modal() { return document.body.classList.contains('modal'); },
  get gesture() { return S.gesture; },
  get smoking() { return smoking; },
  get anim() { return !!view.anim; },
  get focus() { return view.focus; },
  get zoom() { return view.zoom; },
  get hover() { return hover; },
  get locked() { return locked(); },
  walk: 0, walking: 0,
  panelOf: m => m?.g?.hole || null,
};
const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), sph = new THREE.Sphere();
function cullPanels() {
  camera.updateMatrixWorld();
  pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(pm);
  for (const m of [...S.machines, MIX, TAPE, OB, ...S.synths]) {
    const g = m.g; if (!g?.group) continue;
    g.group.getWorldPosition(sph.center); sph.radius = Math.max(g.w, g.h) * 0.75 * g.group.scale.x;
    g.obj.visible = frustum.intersectsSphere(sph);
  }
  S.mixer.culled = !MIX.g?.obj.visible;           // no meter updates for a console nobody can see
  S.outboard.culled = !OB.g?.obj.visible;
}
function resize() {
  const w = innerWidth, h = innerHeight;
  gl.setSize(w, h); css.setSize(w, h);
  camera.aspect = w / h; camera.fov = w < h ? 68 : 55; camera.updateProjectionMatrix();
  if (view.focus) { view.pan = clampPan(view.focus, view.zoom, view.pan); const { pos, q } = poseFor(view.focus, view.zoom, view.pan); camera.position.copy(pos); camera.quaternion.copy(q); view.anim = null; }
  dirty = true;
}
addEventListener('resize', resize);

// ---------------------------------------------------------------- machines: add / remove / reorder
function addMachine(type, saved) {
  const m = S.types[type].create(saved);
  S.machines.push(m);
  mount(m);
  layout();
  S.saveSoon(); updateHud();
  return m;
}
// all four devices are always on the desk, each exactly once
const FRESH = ['909', '303', '808', '606'];
function setupMachines(savedList) {
  const seen = new Set(), list = [];
  for (const d of savedList || []) if (S.types[d.type] && !seen.has(d.type)) { seen.add(d.type); list.push(d); }
  for (const t of FRESH) if (!seen.has(t)) list.push({ type: t });
  for (const d of list) addMachine(d.type, d.id ? d : null);
}
function moveMachine(m, dir) {
  const i = S.machines.indexOf(m), j = i + dir;
  if (j < 0 || j >= S.machines.length) return;
  S.machines.splice(i, 1); S.machines.splice(j, 0, m);
  layout(); gl.shadowMap.needsUpdate = true;
  focusOn(m); S.saveSoon(); updateHud();
}

// ---------------------------------------------------------------- HUD
const dock = $('#dock'), fbar = $('#focusbar');
function updateHud() {
  dock.innerHTML = `<button data-mix class="mixb${view.focus === MIX ? ' on' : ''}"><kbd>M</kbd>Mischpult</button><button data-tape class="${view.focus === TAPE ? 'on' : ''}"><kbd>T</kbd>Bandmaschine</button><button data-ob class="${view.focus === OB ? 'on' : ''}"><kbd>O</kbd>Outboard</button>` + S.machines.map((m, i) => `<button data-f="${i}" class="${view.focus === m ? 'on' : ''}${m.muted ? ' muted' : ''}"><kbd>${i + 1}</kbd>${CATALOG[m.type].name}</button>`).join('')
    + S.synths.map((sy, i) => `<button data-sy="${i}" class="syb${view.focus === sy ? ' on' : ''}"><kbd>${i + 5}</kbd>${sy.def.name}</button>`).join('');
  dock.querySelectorAll('[data-sy]').forEach(b => b.onclick = () => focusOn(S.synths[+b.dataset.sy]));
  synthFocusChanged();
  dock.querySelectorAll('[data-f]').forEach(b => b.onclick = () => focusOn(S.machines[+b.dataset.f]));
  dock.querySelector('[data-mix]').onclick = () => focusOn(MIX);
  dock.querySelector('[data-tape]').onclick = () => focusOn(TAPE);
  dock.querySelector('[data-ob]').onclick = () => focusOn(OB);
  const m = view.focus;
  fbar.hidden = !m;
  if (m) {
    fbar.querySelector('.nm').textContent = CATALOG[m.type].name;
    updateZoomLabel();
    for (const a of ['mute', 'left', 'right']) fbar.querySelector(`[data-a=${a}]`).hidden = !!m.fixed;
    if (!m.fixed) {
      fbar.querySelector('[data-a=mute]').classList.toggle('on', m.muted);
      fbar.querySelector('[data-a=left]').disabled = S.machines.indexOf(m) === 0;
      fbar.querySelector('[data-a=right]').disabled = S.machines.indexOf(m) === S.machines.length - 1;
    }
  }
  document.body.classList.toggle('focused', !!m);
  const sb = $('#sit'); sb.textContent = view.seat ? 'Aufstehen' : 'Hinsetzen'; sb.classList.toggle('on', !!view.seat);
}
fbar.querySelector('[data-a=mute]').onclick = () => { const m = view.focus; if (!m || m.fixed) return; m.muted = !m.muted; m.applyVol(); m.g.el.classList.toggle('muted', m.muted); S.saveSoon(); updateHud(); };
fbar.querySelector('[data-a=left]').onclick = () => view.focus && !view.focus.fixed && moveMachine(view.focus, -1);
fbar.querySelector('[data-a=right]').onclick = () => view.focus && !view.focus.fixed && moveMachine(view.focus, 1);
fbar.querySelector('[data-a=back]').onclick = goHome;
fbar.querySelector('[data-a=zin]').onclick = () => zoomAnimated(view.zoom * 1.5);
fbar.querySelector('[data-a=zout]').onclick = () => zoomAnimated(view.zoom / 1.5);
function updateZoomLabel() {
  fbar.querySelector('.zl').textContent = Math.round(view.zoom * 100) + ' %';
  fbar.querySelector('[data-a=zout]').disabled = view.zoom <= 1.001;
  fbar.querySelector('[data-a=zin]').disabled = view.zoom >= ZMAX - 0.001;
}
$('#toShelf').onclick = () => { if (view.seat) view.seat = null; goShelf(); };
$('#sit').onclick = toggleSit;
function toggleHands(v = !hands.enabled, quiet) {
  hands.enabled = v; dirty = true;
  const b = $('#handsBtn'); b.classList.toggle('on', v); b.setAttribute('aria-pressed', v);
  if (!v && locked()) document.exitPointerLock();
  updateFpsHud();
  if (!quiet) { toast(v ? (FINE.matches ? 'Hände an: Klick fängt die Maus, steuern wie im Shooter · Esc gibt sie frei' : 'Hände an') : 'Hände aus'); S.saveSoon(); }
}
$('#handsBtn').onclick = () => toggleHands();


let toastT;
S.toast = (...a) => toast(...a);
function toast(msg, action, fn) {
  const t = $('#toast');
  t.innerHTML = '';
  const s = document.createElement('span'); s.textContent = msg; t.appendChild(s);
  if (action) { const b = document.createElement('button'); b.textContent = action; b.onclick = () => { fn(); t.classList.remove('show'); }; t.appendChild(b); }
  t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 6000);
}

// transport
const play = $('#play'), bpmVal = $('#bpmVal');
play.onclick = () => S.toggle();
S.on('transport', on => { play.classList.toggle('on', on); play.setAttribute('aria-label', on ? 'Stop' : 'Play'); play.querySelector('.lbl').textContent = on ? 'Stop' : 'Play'; });
S.on('bpm', b => { bpmVal.textContent = b; });
$('#bpmDown').onclick = e => S.setBpm(S.state.bpm - (e.shiftKey ? 10 : 1));
$('#bpmUp').onclick = e => S.setBpm(S.state.bpm + (e.shiftKey ? 10 : 1));
{
  let sy = 0, sb = 0;
  bpmVal.addEventListener('pointerdown', e => { bpmVal.setPointerCapture(e.pointerId); sy = e.clientY; sb = S.state.bpm; });
  bpmVal.addEventListener('pointermove', e => { if (bpmVal.hasPointerCapture(e.pointerId)) S.setBpm(sb + (sy - e.clientY) / 3); });
}
let taps = [];
$('#tap').onclick = () => {
  const now = performance.now();
  taps = taps.filter(t => now - t < 2500); taps.push(now);
  if (taps.length > 1) S.setBpm(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)));
};
const master = $('#master');
master.oninput = () => S.setMaster(+master.value);
S.on('master', v => { if (+master.value !== v) master.value = v; });
document.addEventListener('keydown', e => {
  if (e.code !== 'Space' || e.target.matches('input,textarea,select') || document.body.classList.contains('modal')) return;
  e.preventDefault(); if (!e.repeat) S.toggle();
});
document.addEventListener('keyup', e => { if (e.code === 'Space') e.preventDefault(); });
$('#reset').onclick = async () => {
  if (!(await S.confirm('Studio auf Werkseinstellung zurücksetzen? Alle Patterns, Regler und Mischpult-Einstellungen gehen verloren. Die Aufnahme auf dem Band bleibt erhalten.', 'Zurücksetzen'))) return;
  S.stop();
  [...S.machines].forEach(m => { m.destroy?.(); unmount(m); });
  S.machines.length = 0;
  S.mixer.reset();
  S.synths.forEach(sy => sy.reset());
  S.outboard.reset();
  setupMachines();
  bongState.desk = BONG_DEFAULT.desk; bongState.shelf = [...BONG_DEFAULT.shelf]; placeBongs(true);
  S.setBpm(125); goHome();
  toast('Studio auf Werkseinstellung zurückgesetzt');
};

// ---------------------------------------------------------------- boot
const saved = S.load();
if (saved?.bpm) S.state.bpm = saved.bpm;
if (saved?.master != null) S.state.master = saved.master;
bpmVal.textContent = S.state.bpm;
master.value = S.state.master;
S.mixer.restore(saved?.mixer);
mountMixer();
mountTape();
mountOutboard();
S.setupSynths(saved?.synths);
mountSynths();
S.synths.forEach(labelKeys);
setupMachines(saved?.machines);
{ // restore the bong arrangement if it is a valid permutation
  const b = saved?.bongs, all = b && [b.desk, ...(b.shelf || [])];
  // older saves know fewer bongs: keep their order and put the new ones at the end of the shelf
  if (all && new Set(all).size === all.length && all.every(t => BONGS[t])) { bongState.desk = b.desk; bongState.shelf = [...b.shelf, ...BONG_TYPES.filter(t => !all.includes(t))]; }
}
placeBongs(false);
toggleHands(saved?.handsOn !== false, true);
resize();
updateHud();
gl.shadowMap.needsUpdate = true;
requestAnimationFrame(loop);
window.__studio3d = { OB, obG, hands, rackG, RACK, gl, kbHeld: () => kbHeld, holdSmoke: t => { holdSmoke = t; }, smokingNow: () => smoking && { t: performance.now() - smoking.t0, done: !!smoking.done }, MIX, TAPE, deskG, bongs, bongState, smoke, swapBong, high, focusOn, goHome, goShelf, sit, standUp, seats, camera, view, peek: (x, y, z, tx, ty, tz) => { view.focus = null; view.anim = null; camera.position.set(x, y, z); camera.lookAt(tx, ty, tz); dirty = true; }, look: (y, p, x, z) => { view.focus = null; view.anim = null; view.yaw = y; view.pitch = p; if (x != null) camera.position.set(x, EYE, z); applyLook(); updateHud(); } };
