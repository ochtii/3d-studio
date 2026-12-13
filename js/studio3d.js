// 3D studio room: three.js WebGL for the room, CSS3D for the playable machine panels
import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js';

const S = window.Studio;
// canvas textures below use the page fonts, so load them first (but never wait long)
await Promise.race([
  Promise.all(['400 20px Michroma', '400 20px "Archivo Black"', '700 20px Comfortaa', 'italic 800 20px Archivo', '500 20px Archivo'].map(f => document.fonts.load(f))),
  new Promise(r => setTimeout(r, 2500)),
]).catch(() => {});
const $ = s => document.querySelector(s);
const U = 1800;                                   // world units per metre (1 unit = 1 panel pixel)
const DESK = { y: 0.75 * U, w: 2.9 * U, d: 1.0 * U };
const R = { x0: -3.3 * U, x1: 3.3 * U, z0: -DESK.d / 2 - 0.1 * U, z1: 3.6 * U, h: 2.8 * U };
const EYE = 1.65 * U;
const MAX = 6;
const RISER = { h: 180, z0: -DESK.d / 2 + 20, z1: -60, w: 3500 };
const SHELF_Y = DESK.y + 0.62 * U;
const CATALOG = {
  '808': { name: 'RX-808', sub: 'Rhythm Composer', body: 0x1d1d1d, metal: 0.2 },
  '909': { name: 'RX-909', sub: 'Rhythm Composer', body: 0xd6d3cc, metal: 0.1 },
  '606': { name: 'RX-606', sub: 'Drumbox', body: 0xb9b9b4, metal: 0.55 },
  '303': { name: 'BX-303', sub: 'Bass Line', body: 0xb8b8b5, metal: 0.55 },
};
const ORDER = ['808', '909', '606', '303'];

// ---------------------------------------------------------------- renderers
const stage = $('#stage');
const gl = new THREE.WebGLRenderer({ antialias: true });
gl.setPixelRatio(Math.min(devicePixelRatio, 2));
gl.shadowMap.enabled = true;
gl.shadowMap.type = THREE.PCFSoftShadowMap;
gl.shadowMap.autoUpdate = false;
gl.toneMapping = THREE.ACESFilmicToneMapping;
gl.toneMappingExposure = 1.15;
gl.outputColorSpace = THREE.SRGBColorSpace;
stage.appendChild(gl.domElement);
const css = new CSS3DRenderer();
css.domElement.className = 'css3d';
stage.appendChild(css.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0908);
const camera = new THREE.PerspectiveCamera(55, 1, 20, 30000);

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
// Face of each device box on the shelf: a small drawing of the panel
function deviceArt(type) {
  return tex(800, 480, (g, w, h) => {
    const knobs = (y, n, x0, x1, fill, r = 16) => { for (let i = 0; i < n; i++) { const x = x0 + (x1 - x0) * (i + 0.5) / n; g.fillStyle = '#111'; g.beginPath(); g.arc(x, y, r + 4, 0, 7); g.fill(); g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } };
    const steps = (y, cols, bh = 52) => { for (let i = 0; i < 16; i++) { g.fillStyle = cols[i]; g.fillRect(36 + i * 46.5, y, 38, bh); } };
    g.textBaseline = 'alphabetic';
    if (type === '808') {
      g.fillStyle = '#242424'; g.fillRect(0, 0, w, h);
      knobs(70, 12, 180, 780, '#e5401c'); knobs(140, 12, 180, 780, '#ddd');
      g.fillStyle = '#f07330'; g.font = 'italic 800 52px Archivo, sans-serif'; g.textAlign = 'right'; g.fillText('Rhythm Composer', 770, 250);
      g.font = '400 30px Michroma, sans-serif'; g.textAlign = 'left'; g.fillText('RX-808', 36, 120);
      steps(380, Array.from({ length: 16 }, (_, i) => ['#e8382b', '#f0752a', '#f2c230', '#ece6d2'][i >> 2]), 64);
    } else if (type === '909') {
      g.fillStyle = '#e6e3dd'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#8f8d87'; g.lineWidth = 3; g.strokeRect(20, 20, w - 40, 150);
      knobs(70, 14, 30, 790, '#222', 14); knobs(135, 14, 30, 790, '#222', 14);
      g.fillStyle = '#1e1e1e'; g.font = '400 76px "Archivo Black", sans-serif'; g.textAlign = 'left'; g.fillText('RX-909', 36, 290);
      g.fillStyle = '#e8622a'; g.font = '400 22px Michroma, sans-serif'; g.fillText('RETROLAB', 520, 270);
      steps(370, Array(16).fill('#c4c1b9'), 70);
      g.fillStyle = '#d42410'; for (let i = 0; i < 16; i++) { g.beginPath(); g.arc(55 + i * 46.5, 385, 5, 0, 7); g.fill(); }
    } else if (type === '606') {
      g.fillStyle = '#cfcfca'; g.fillRect(0, 0, w, h);
      knobs(70, 6, 220, 600, '#e8e8e4', 20);
      g.fillStyle = '#151515'; g.font = '700 44px Comfortaa, sans-serif'; g.textAlign = 'right'; g.fillText('Drumbox', 770, 90);
      g.font = '500 38px Archivo, sans-serif'; g.fillText('RX-606', 640, 220);
      g.fillStyle = '#1b1b1b'; g.fillRect(16, 280, w - 32, 184);
      steps(350, Array(16).fill('#b4b4af'), 70);
      g.fillStyle = '#ff3418'; for (let i = 0; i < 16; i += 4) { g.beginPath(); g.arc(55 + i * 46.5, 325, 6, 0, 7); g.fill(); }
    } else {
      g.fillStyle = '#cbcbc8'; g.fillRect(0, 0, w, h);
      knobs(70, 6, 160, 780, '#ececea', 24);
      g.fillStyle = '#161616'; g.font = '700 54px Comfortaa, sans-serif'; g.textAlign = 'right'; g.fillText('Bass Line', 770, 210);
      g.font = '500 34px Archivo, sans-serif'; g.fillText('BX-303', 770, 252);
      g.fillStyle = '#161616'; g.fillRect(150, 290, 440, 170);
      for (let i = 0; i < 8; i++) { g.fillStyle = '#ddd'; g.fillRect(166 + i * 53, 385, 40, 56); }
      [1, 2, 4, 5, 6].forEach(i => { g.fillStyle = '#444'; g.fillRect(166 + i * 53 - 22, 305, 32, 56); });
    }
    grain(g, w, h, 8);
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
const rug = plane(2.4 * U, 1.5 * U, std({ map: rugTex, roughness: 1 }), 0, 3, DESK.d / 2 + 0.55 * U, -Math.PI / 2);
rug.rotation.z = Math.PI / 2;
// window on the left wall
{
  const z = 0.9 * U, y = 1.55 * U, ww = 1.5 * U, wh = 1.25 * U, fr = std({ color: 0x0f0d0c, roughness: 0.5 });
  plane(ww, wh, new THREE.MeshBasicMaterial({ map: nightTex }), R.x0 + 4, y, z, 0, Math.PI / 2);
  box(60, wh + 80, 60, fr, R.x0 + 30, y, z - ww / 2, scene, false); box(60, wh + 80, 60, fr, R.x0 + 30, y, z + ww / 2, scene, false);
  box(60, 60, ww, fr, R.x0 + 30, y + wh / 2, z, scene, false); box(120, 60, ww + 120, fr, R.x0 + 60, y - wh / 2, z, scene, false);
  box(40, wh, 40, fr, R.x0 + 30, y, z, scene, false); box(40, 40, ww, fr, R.x0 + 30, y, z, scene, false);
  const moon = new THREE.DirectionalLight(0x7b8cff, 0.35);
  moon.position.set(R.x0, y + 400, z); moon.target.position.set(0, DESK.y, 0); scene.add(moon, moon.target);
}
// posters on the right wall
[0, 1, 2].forEach(i => {
  const z = -0.1 * U + i * 0.85 * U, y = 1.65 * U;
  box(30, 1050, 770, std({ color: 0x0c0c0c, roughness: 0.4 }), R.x1 - 15, y, z, scene, false);
  plane(720, 1000, std({ map: posterTex(i), roughness: 0.6 }), R.x1 - 32, y, z, 0, -Math.PI / 2);
});
// acoustic foam on the back wall
const foamMat = std({ map: foamTex, roughness: 1 });
for (const [x, y, w, h] of [[-2.35 * U, 1.75 * U, 1.1 * U, 1.3 * U], [2.35 * U, 1.75 * U, 1.1 * U, 1.3 * U], [0, 2.35 * U, 2.6 * U, 0.55 * U]]) {
  const m = box(w, h, 70, foamMat, x, y, R.z0 + 35, scene, false);
  m.material = foamMat; foamMat.map.repeat.set(1, 1);
}
// desk
const wood = std({ map: woodTex, roughness: 0.55, metalness: 0.05 });
const steel = std({ color: 0x1b1b1d, roughness: 0.4, metalness: 0.7 });
box(DESK.w, 80, DESK.d, wood, 0, DESK.y - 40, 0);
for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(90, DESK.y - 80, 90, steel, sx * (DESK.w / 2 - 140), (DESK.y - 80) / 2, sz * (DESK.d / 2 - 140));
box(DESK.w - 300, 500, 30, steel, 0, DESK.y - 330, -DESK.d / 2 + 160);
box(RISER.w, RISER.h, RISER.z1 - RISER.z0, wood, 0, DESK.y + RISER.h / 2, (RISER.z0 + RISER.z1) / 2);
for (const sx of [-1, 1]) box(60, RISER.h + 20, RISER.z1 - RISER.z0 + 20, steel, sx * (RISER.w / 2 + 30), DESK.y + RISER.h / 2, (RISER.z0 + RISER.z1) / 2);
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
}
monitor(-(DESK.w / 2 - 290), 0.32); monitor(DESK.w / 2 - 290, -0.32);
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
scene.add(new THREE.HemisphereLight(0xffeedd, 0x2a1c12, 0.95));
const fill = new THREE.PointLight(0xffd6a8, 0.9, 0, 0); fill.position.set(0, 2.3 * U, 3 * U); scene.add(fill);
// wall shelf ("Regal") with device boxes
const shelfStrip = std({ color: 0xff7a2a, emissive: 0xff6a1a, emissiveIntensity: 2.2 });
box(3.6 * U * 0.95, 50, 380, wood, 0, SHELF_Y - 25, R.z0 + 190);
box(3.6 * U * 0.95 - 40, 14, 14, shelfStrip, 0, SHELF_Y - 57, R.z0 + 360, scene, false);
for (const sx of [-1, 0, 1]) box(30, 220, 300, steel, sx * 1.3 * U, SHELF_Y - 160, R.z0 + 150, scene, false);
const glow = new THREE.PointLight(0xff8a3a, 2.4, 2.4 * U, 0); glow.position.set(0, SHELF_Y - 200, R.z0 + 380); scene.add(glow);
const shelfItems = [];
ORDER.forEach((type, i) => {
  const c = CATALOG[type], side = std({ color: c.body, roughness: 0.45, metalness: c.metal });
  const front = std({ map: deviceArt(type), roughness: 0.5, emissive: 0x000000 });
  const mats = [side, side, side, side, front, side];
  const m = new THREE.Mesh(new THREE.BoxGeometry(740, 444, 110), mats);
  m.position.set((i - 1.5) * 840, SHELF_Y + 222 + 4, R.z0 + 170);
  m.rotation.x = -0.1;
  m.castShadow = m.receiveShadow = true;
  m.userData = { shelf: type, front };
  scene.add(m); shelfItems.push(m);
});

// ---------------------------------------------------------------- machines on the desk
const measure = $('#measure');
function mount(m, dropIn) {
  const el = document.createElement('div');
  el.className = 'm3d';
  el.appendChild(m.render());
  measure.appendChild(el);
  const w = el.offsetWidth, h = el.offsetHeight;
  measure.removeChild(el);
  const group = new THREE.Group();
  const obj = new CSS3DObject(el); obj.position.z = 1; group.add(obj);
  const c = CATALOG[m.type], T = 70;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w + 10, h + 10, T), std({ color: c.body, roughness: 0.45, metalness: c.metal }));
  body.position.z = -T / 2; body.castShadow = body.receiveShadow = true; body.userData.machine = m;
  group.add(body);
  scene.add(group);
  m.g = { group, el, body, w, h, T, tilt: 0, target: new THREE.Vector3(), drop: dropIn };
  el.classList.toggle('muted', m.muted);
  // a first click on a machine you are not standing at walks you there instead of pressing something
  let swallow = false;
  el.addEventListener('pointerdown', e => { if (view.focus !== m) { swallow = true; e.stopPropagation(); e.preventDefault(); focusOn(m); } }, true);
  el.addEventListener('click', e => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  el.addEventListener('dblclick', e => { if (swallow) e.stopPropagation(); }, true);
}
function unmount(m) {
  scene.remove(m.g.group);
  m.g.el.remove();                       // CSS3DObject only cleans up when removed directly, not via its parent
  m.g.body.geometry.dispose(); m.g.body.material.dispose();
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
      m.g.group.rotation.set(-Math.PI / 2 + t, 0, 0);
      m.g.target.set(x + w / 2, r.baseY + (h / 2) * Math.sin(t) + T * Math.cos(t), r.frontZ - (h / 2) * Math.cos(t) + T * Math.sin(t));
      if (m.g.drop) { m.g.group.position.copy(m.g.target).add(new THREE.Vector3(0, 900, 300)); m.g.drop = false; }
      else if (m.g.group.position.lengthSq() === 0) m.g.group.position.copy(m.g.target);
      x += w + gap;
    }
  }
  dirty = true;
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
  const { w, h, tilt, target } = m.g;
  const n = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt));
  const up = new THREE.Vector3(0, Math.sin(tilt), -Math.cos(tilt));
  const c = target.clone().add(n.clone().multiplyScalar(1)).add(new THREE.Vector3(pan.x, 0, 0)).add(up.clone().multiplyScalar(pan.y));
  const vw = innerWidth, vh = innerHeight, fr = frame(m), vf = fr.vf, d = fr.d / zoom;
  void w; void h;
  // shift the view so the panel sits in the free band between the HUD bars
  const topH = vw > 820 ? 64 : 104, botH = vw > 820 ? 86 : 110;
  c.add(up.clone().multiplyScalar(((topH - botH) / 2) / vh * 2 * Math.tan(vf) * d));
  const pos = c.clone().add(n.multiplyScalar(d));
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, c, up));
  return { pos, q };
}

// ---------------------------------------------------------------- camera / view state
const HOME = { pos: new THREE.Vector3(0, EYE + 0.05 * U, DESK.d / 2 + 1.05 * U), yaw: 0, pitch: -0.5 };
const SHELF = { pos: new THREE.Vector3(0, EYE, DESK.d / 2 + 1.0 * U), yaw: 0, pitch: -0.13 };
const qFrom = (yaw, pitch) => new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
const view = { yaw: HOME.yaw, pitch: HOME.pitch, focus: null, anim: null, zoom: 1, pan: { x: 0, y: 0 } };
camera.position.copy(HOME.pos); camera.quaternion.copy(qFrom(view.yaw, view.pitch));
let dirty = true;
function flyTo(pos, q, ms = 750) { view.anim = { p0: camera.position.clone(), q0: camera.quaternion.clone(), p1: pos, q1: q, t0: performance.now(), ms }; dirty = true; }
function focusOn(m) {
  if (!m?.g) return;
  view.focus = m; view.zoom = 1; view.pan = { x: 0, y: 0 };
  const { pos, q } = poseFor(m);
  flyTo(pos, q);
  updateHud();
}
function goHome() { view.focus = null; view.yaw = HOME.yaw; view.pitch = HOME.pitch; flyTo(HOME.pos.clone(), qFrom(HOME.yaw, HOME.pitch)); updateHud(); }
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
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), canvas = gl.domElement, tip = $('#tip');
let drag = null, hover = null;
function pick(e) {
  ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects([...shelfItems, ...S.machines.map(m => m.g?.body).filter(Boolean)], false);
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
  if (o?.userData.shelf) {
    const c = CATALOG[o.userData.shelf];
    tip.textContent = S.machines.length >= MAX ? `${c.name}: Der Tisch ist voll` : `${c.name} ${c.sub}: Klicken zum Aufstellen`;
    tip.style.transform = `translate(${e.clientX + 16}px,${e.clientY + 14}px)`; tip.hidden = false;
  } else tip.hidden = true;
}
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch, moved: false };
  canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', e => {
  if (!drag) { if (e.pointerType === 'mouse') setHover(pick(e), e); return; }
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
    const k = 1.6 / innerHeight * THREE.MathUtils.degToRad(camera.fov) * 1.2;
    view.yaw = THREE.MathUtils.clamp(drag.yaw + dx * k, -1.5, 1.5);
    view.pitch = THREE.MathUtils.clamp(drag.pitch + dy * k, -1.45, 0.9);
    applyLook();
  }
});
canvas.addEventListener('pointerup', e => {
  const d = drag; drag = null; canvas.style.cursor = hover ? 'pointer' : 'grab';
  if (!d || d.moved) return;
  const o = pick(e);
  if (o?.userData.shelf) addFromShelf(o.userData.shelf);
  else if (o?.userData.machine) focusOn(o.userData.machine);
});
canvas.addEventListener('pointerleave', () => { tip.hidden = true; });
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (view.focus) { zoomTo(view.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY); return; }
  if (view.anim) toFree();
  walk(0, -Math.sign(e.deltaY) * 180);
}, { passive: false });
// trackpad pinch / ctrl+wheel over a panel zooms too (plain wheel stays with the knobs)
css.domElement.addEventListener('wheel', e => {
  if (!view.focus || !e.ctrlKey) return;
  e.preventDefault(); zoomTo(view.zoom * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
}, { passive: false });

// two-finger pinch & pan, anywhere (also on top of a panel)
const pts = new Map();
let pinch = null;
S.gesture = false; S.gestureUntil = 0;
const ptsArr = () => [...pts.values()];
document.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch') return;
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
function walk(strafe, fwd) {
  const p = camera.position, s = Math.sin(view.yaw), c = Math.cos(view.yaw);
  p.x += -s * fwd + c * strafe; p.z += -c * fwd - s * strafe;
  p.x = THREE.MathUtils.clamp(p.x, R.x0 + 400, R.x1 - 400);
  p.z = THREE.MathUtils.clamp(p.z, DESK.d / 2 + 250, R.z1 - 400);
  p.y += (EYE - p.y) * 0.25;
  dirty = true;
}
const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const typing = e => e.target.matches('input,textarea,select,[role=slider],.knob');
addEventListener('keydown', e => {
  if (typing(e)) return;
  if (MOVE[e.code]) { e.preventDefault(); if (view.focus || view.anim) toFree(); keys.add(e.code); }
  else if (e.code === 'Escape') goHome();
  else if (/^Digit[1-6]$/.test(e.code)) { const m = S.machines[+e.code.slice(5) - 1]; if (m) focusOn(m); }
  else if (e.code === 'KeyR') goShelf();
  else if (view.focus && (e.key === '+' || e.key === '=')) zoomAnimated(view.zoom * 1.5);
  else if (view.focus && (e.key === '-' || e.key === '_')) zoomAnimated(view.zoom / 1.5);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// ---------------------------------------------------------------- loop
let last = performance.now(), firstFrame = true;
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (keys.size) {
    let sx = 0, fz = 0;
    for (const k of keys) { sx += MOVE[k][0]; fz += MOVE[k][1]; }
    walk(sx * 1.6 * U * dt, fz * 1.6 * U * dt);
  }
  const a = view.anim;
  if (a) {
    const t = Math.min(1, (now - a.t0) / a.ms), k = ease(t);
    camera.position.lerpVectors(a.p0, a.p1, k);
    camera.quaternion.slerpQuaternions(a.q0, a.q1, k);
    if (t >= 1) view.anim = null;
    dirty = true;
  }
  for (const m of leaving) {
    const g = m.g, k = 1 - Math.exp(-dt * 7);
    g.group.position.lerp(g.target, k);
    g.group.scale.multiplyScalar(1 - k * 0.55);
    g.group.rotation.x += (0 - g.group.rotation.x) * k;
    dirty = true; gl.shadowMap.needsUpdate = true;
    if (now - g.leaving > 900) { unmount(m); leaving.delete(m); }
  }
  for (const m of S.machines) {
    const g = m.g; if (!g) continue;
    const p = g.group.position;
    if (p.distanceToSquared(g.target) > 0.25) {
      p.lerp(g.target, 1 - Math.exp(-dt * 9));
      if (p.distanceToSquared(g.target) < 0.25) p.copy(g.target);
      dirty = true; gl.shadowMap.needsUpdate = true;
    }
  }
  if (dirty) {
    gl.render(scene, camera); css.render(scene, camera); dirty = false;
    if (firstFrame) { firstFrame = false; $('#loading').remove(); }
  }
  requestAnimationFrame(loop);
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
function addMachine(type, saved, at, drop = false) {
  const m = S.types[type].create(saved);
  if (at == null) S.machines.push(m); else S.machines.splice(at, 0, m);
  mount(m, drop);
  layout(); gl.shadowMap.needsUpdate = true;
  S.saveSoon(); updateHud();
  return m;
}
function addFromShelf(type) {
  if (S.machines.length >= MAX) { toast('Der Tisch ist voll. Nimm erst ein Gerät herunter.'); return; }
  const m = addMachine(type, null, null, true);
  toast(`${CATALOG[type].name} steht auf dem Tisch`);
  setTimeout(() => focusOn(m), 250);
}
const leaving = new Set();
let undo = null;
function removeMachine(m) {
  const i = S.machines.indexOf(m);
  S.machines.splice(i, 1);
  m.destroy?.();
  // fly back to its place on the shelf, shrinking, then disappear
  const box = shelfItems.find(o => o.userData.shelf === m.type);
  m.g.el.style.pointerEvents = 'none';
  m.g.target.copy(box.position).add(new THREE.Vector3(0, 0, 160));
  m.g.leaving = performance.now();
  leaving.add(m);
  undo = { data: m.serialize(), i };
  layout(); gl.shadowMap.needsUpdate = true;
  if (view.focus === m) goHome();
  toast(`${CATALOG[m.type].name} zurück ins Regal gestellt`, 'Rückgängig', () => { if (undo) { addMachine(undo.data.type, undo.data, undo.i, true); undo = null; } });
  S.saveSoon(); updateHud();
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
  dock.innerHTML = S.machines.map((m, i) => `<button data-f="${i}" class="${view.focus === m ? 'on' : ''}${m.muted ? ' muted' : ''}"><kbd>${i + 1}</kbd>${CATALOG[m.type].name}</button>`).join('')
    + `<button class="addb" data-addmenu aria-expanded="false">+ Gerät</button>`;
  dock.querySelectorAll('[data-f]').forEach(b => b.onclick = () => focusOn(S.machines[+b.dataset.f]));
  dock.querySelector('[data-addmenu]').onclick = e => { const mn = $('#addmenu'); mn.hidden = !mn.hidden; e.currentTarget.setAttribute('aria-expanded', !mn.hidden); };
  const m = view.focus;
  fbar.hidden = !m;
  if (m) {
    fbar.querySelector('.nm').textContent = CATALOG[m.type].name;
    updateZoomLabel();
    fbar.querySelector('[data-a=mute]').classList.toggle('on', m.muted);
    fbar.querySelector('[data-a=left]').disabled = S.machines.indexOf(m) === 0;
    fbar.querySelector('[data-a=right]').disabled = S.machines.indexOf(m) === S.machines.length - 1;
  }
  $('#home').classList.toggle('on', !m);
}
fbar.querySelector('[data-a=mute]').onclick = () => { const m = view.focus; if (!m) return; m.muted = !m.muted; m.applyVol(); m.g.el.classList.toggle('muted', m.muted); S.saveSoon(); updateHud(); };
fbar.querySelector('[data-a=left]').onclick = () => view.focus && moveMachine(view.focus, -1);
fbar.querySelector('[data-a=right]').onclick = () => view.focus && moveMachine(view.focus, 1);
fbar.querySelector('[data-a=del]').onclick = () => view.focus && removeMachine(view.focus);
fbar.querySelector('[data-a=back]').onclick = goHome;
fbar.querySelector('[data-a=zin]').onclick = () => zoomAnimated(view.zoom * 1.5);
fbar.querySelector('[data-a=zout]').onclick = () => zoomAnimated(view.zoom / 1.5);
function updateZoomLabel() {
  fbar.querySelector('.zl').textContent = Math.round(view.zoom * 100) + ' %';
  fbar.querySelector('[data-a=zout]').disabled = view.zoom <= 1.001;
  fbar.querySelector('[data-a=zin]').disabled = view.zoom >= ZMAX - 0.001;
}
$('#home').onclick = goHome;
$('#toShelf').onclick = goShelf;
$('#addmenu').innerHTML = ORDER.map(t => `<button data-add="${t}"><b>${CATALOG[t].name}</b> ${CATALOG[t].sub}</button>`).join('');
$('#addmenu').querySelectorAll('[data-add]').forEach(b => b.onclick = () => { $('#addmenu').hidden = true; addFromShelf(b.dataset.add); });

let toastT;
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
document.addEventListener('keydown', e => {
  if (e.code !== 'Space' || e.target.matches('input,textarea,select')) return;
  e.preventDefault(); if (!e.repeat) S.toggle();
});
document.addEventListener('keyup', e => { if (e.code === 'Space') e.preventDefault(); });
$('#reset').onclick = () => {
  S.stop();
  [...S.machines].forEach(m => { m.destroy?.(); unmount(m); });
  leaving.forEach(m => unmount(m)); leaving.clear();
  S.machines.length = 0;
  ['909', '303'].forEach(t => addMachine(t));
  S.setBpm(125); goHome();
  toast('Studio auf Werkseinstellung zurückgesetzt');
};

// ---------------------------------------------------------------- boot
const saved = S.load();
if (saved?.bpm) S.state.bpm = saved.bpm;
if (saved?.master != null) S.state.master = saved.master;
bpmVal.textContent = S.state.bpm;
master.value = S.state.master;
const list = saved?.machines?.length ? saved.machines.slice(0, MAX) : [{ type: '909' }, { type: '303' }];
for (const d of list) if (S.types[d.type]) addMachine(d.type, d.id ? d : null);
resize();
updateHud();
gl.shadowMap.needsUpdate = true;
requestAnimationFrame(loop);
window.__studio3d = { focusOn, goHome, goShelf, camera, view };
