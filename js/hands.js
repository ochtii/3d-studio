// First-person hands: two procedural hands with jointed fingers that follow the pointer,
// press buttons, pinch knobs and faders, point at things in the room, hold the bong and a lighter.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// finger curls 0 (straight) .. 1.5 (fist); t: thumb curl, o: thumb opposition, s: spread
export const POSES = {
  relaxed: { c: [0.3, 0.38, 0.46, 0.56], t: 0.25, o: 0.25, s: 0.45, a: 0 },
  point: { c: [0.04, 1.45, 1.5, 1.5], t: 0.55, o: 0.75, s: 0.05, a: 0 },
  pinch: { c: [0.92, 1.0, 1.2, 1.32], t: 0.12, o: 0.95, s: 0.1, a: 1 },     // a: thumb aims at the index fingertip
  grip: { c: [1.05, 1.12, 1.18, 1.25], t: 0.4, o: 0.45, s: 0, a: 0 },
  fist: { c: [1.38, 1.42, 1.46, 1.5], t: 0.05, o: 0.35, s: 0, a: 0 },
};

export function createHands({ scene, camera }) {
  const skin = new THREE.MeshStandardMaterial({ color: 0xe2ad8a, roughness: 0.58 });
  const nailM = new THREE.MeshStandardMaterial({ color: 0xf1cbb8, roughness: 0.3 });
  const sleeveM = new THREE.MeshStandardMaterial({ color: 0x2c3442, roughness: 0.95 });
  const cuffM = new THREE.MeshStandardMaterial({ color: 0x232a35, roughness: 1 });
  const seg = (r, len) => { const g = new THREE.CapsuleGeometry(r, len, 6, 14); g.rotateX(Math.PI / 2); g.translate(0, 0, len / 2); return g; };

  function buildHand(left) {
    const outer = new THREE.Group(), rig = new THREE.Group();
    if (left) rig.scale.x = -1;                         // mirror image of the right hand
    outer.add(rig);
    // palm, a little wider at the knuckles, with a fleshy pad under the thumb
    const palm = new THREE.Mesh(new RoundedBoxGeometry(160, 54, 178, 5, 25), skin); palm.position.set(2, 0, 96); rig.add(palm);
    const knuck = new THREE.Mesh(new THREE.CapsuleGeometry(28, 118, 6, 16), skin); knuck.rotation.z = Math.PI / 2; knuck.position.set(2, 2, 176); knuck.scale.set(1, 1, 1); rig.add(knuck);
    const heel = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), skin); heel.scale.set(70, 32, 60); heel.position.set(0, -4, 22); rig.add(heel);
    const thenar = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), skin); thenar.scale.set(36, 30, 62); thenar.position.set(52, -12, 62); thenar.rotation.y = 0.4; rig.add(thenar);
    const fingers = [];
    const FD = [
      { x: 60, z: 180, len: [82, 50, 36], r: 17.5, sp: 0.07 },
      { x: 20, z: 190, len: [90, 56, 38], r: 18, sp: 0.0 },
      { x: -20, z: 184, len: [84, 52, 36], r: 17, sp: -0.06 },
      { x: -57, z: 166, len: [66, 40, 30], r: 14.5, sp: -0.14 },
    ];
    for (const d of FD) {
      const base = new THREE.Group(); base.position.set(d.x, 2, d.z); rig.add(base);
      let parent = base; const joints = [];
      d.len.forEach((len, i) => {
        const j = new THREE.Group(); parent.add(j); joints.push(j);
        const r = d.r * (1 - i * 0.07);
        j.add(new THREE.Mesh(seg(r, len), skin));
        if (i === 2) { const n = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), nailM); n.scale.set(r * 0.78, r * 0.28, r * 0.95); n.position.set(0, r * 0.72, len * 0.62 + r * 0.2); j.add(n); }
        const nx = new THREE.Group(); nx.position.z = len; j.add(nx); parent = nx;
      });
      const tipM = new THREE.Object3D(); tipM.position.z = d.r * 0.85; parent.add(tipM);
      fingers.push({ base, joints, tip: tipM, sp: d.sp });
    }
    // thumb: rooted at the side of the palm, rolled so it closes towards the index finger
    const tRoot = new THREE.Group(); tRoot.position.set(64, -18, 58); rig.add(tRoot);
    const tRoll = new THREE.Group(); tRoll.rotation.z = -0.9; tRoot.add(tRoll);
    let parent = tRoll; const tj = [];
    [62, 44, 34].forEach((len, i) => {
      const j = new THREE.Group(); parent.add(j); tj.push(j);
      const r = 20 - i * 1.6;
      j.add(new THREE.Mesh(seg(r, len), skin));
      if (i === 2) { const n = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), nailM); n.scale.set(r * 0.8, r * 0.28, r * 0.95); n.position.set(0, r * 0.72, len * 0.6 + r * 0.2); j.add(n); }
      const nx = new THREE.Group(); nx.position.z = len; j.add(nx); parent = nx;
    });
    const tTip = new THREE.Object3D(); tTip.position.z = 16; parent.add(tTip);
    const palmC = new THREE.Object3D(); palmC.position.set(4, -40, 110); rig.add(palmC);
    // forearm and sleeve live in the scene and are aimed at the shoulder every frame
    const arm = new THREE.Group();
    const fa = new THREE.Mesh(new THREE.CylinderGeometry(56, 44, 760, 20, 1, true), skin); fa.position.y = 380; arm.add(fa);
    const wrist = new THREE.Mesh(new THREE.SphereGeometry(46, 18, 12), skin); wrist.scale.set(1.15, 0.8, 1); arm.add(wrist);
    const sl = new THREE.Mesh(new THREE.CylinderGeometry(92, 80, 1400, 22, 1, true), sleeveM); sl.position.y = 260 + 700; arm.add(sl);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(78, 76, 70, 22), cuffM); cuff.position.y = 250; arm.add(cuff);
    const all = [outer, arm];
    for (const o of all) { o.visible = false; o.traverse(m => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false; } }); scene.add(o); }
    const pose = structuredClone(POSES.relaxed);
    return { left, outer, rig, arm, fingers, tj, tRoot, tRoll, tTip, palmC, pose, pos: V(), q: new THREE.Quaternion(), shown: false, wasActive: false };
  }

  function applyPose(h) {
    const p = h.pose;
    h.fingers.forEach((f, i) => {
      const c = p.c[i];
      f.joints[0].rotation.x = c * 0.95; f.joints[1].rotation.x = c * 1.15; f.joints[2].rotation.x = c * 0.78;
      f.base.rotation.y = f.sp * p.s * 2.2;
    });
    h.tRoot.rotation.set(0.25 + p.o * 0.35, 0.95 - p.o * 0.75, 0);
    h.tj[0].rotation.x = p.t * 0.4; h.tj[1].rotation.x = p.t * 0.9; h.tj[2].rotation.x = p.t * 1.1;
    if (p.a > 0.01) {                        // swing the thumb round so its tip meets the index fingertip
      h.fingers[0].base.updateMatrix(); h.fingers[0].joints.forEach(j => j.updateMatrix());
      let m = h.fingers[0].base.matrix.clone();
      for (const j of h.fingers[0].joints) { const nx = j.children[j.children.length - 1]; nx.updateMatrix(); m.multiply(j.matrix).multiply(nx.matrix); }
      const tip = V(0, -8, 14).applyMatrix4(m), dir = tip.sub(h.tRoot.position);
      const len = 156 * Math.cos(p.t * 0.9), d = dir.length();
      const target = dir.clone().normalize();
      h.tj[0].rotation.x += Math.max(0, Math.acos(Math.min(1, d / len))) * 0.9 * p.a;   // too close: bend at the base joint
      const q0 = h.tRoot.quaternion.clone(), qa = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), target);
      h.tRoot.quaternion.copy(qa);
      for (let it = 0; it < 3; it++) {        // the bent thumb's tip is off its root axis: correct until it points at the fingertip
        h.tRoot.updateMatrix(); h.tRoll.updateMatrix();
        let tm = h.tRoot.matrix.clone().multiply(h.tRoll.matrix);
        for (const j of h.tj) { j.updateMatrix(); const nx = j.children[j.children.length - 1]; nx.updateMatrix(); tm.multiply(j.matrix).multiply(nx.matrix); }
        const tt = V(0, -6, 10).applyMatrix4(tm).sub(h.tRoot.position).normalize();
        h.tRoot.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(tt, target));
      }
      h.tRoot.quaternion.copy(q0.slerp(h.tRoot.quaternion, p.a));
    }
  }
  function blendPose(h, target, k) {
    const p = h.pose; let d = 0;
    for (let i = 0; i < 4; i++) { const n = p.c[i] + (target.c[i] - p.c[i]) * k; d += Math.abs(n - p.c[i]); p.c[i] = n; }
    for (const key of ['t', 'o', 's', 'a']) { const n = p[key] + (target[key] - p[key]) * k; d += Math.abs(n - p[key]); p[key] = n; }
    return d;
  }

  const R = buildHand(false), L = buildHand(true);

  // lighter for the right hand (flame light is created now so the shader light count never changes)
  const lighter = new THREE.Group();
  const lb = new THREE.Mesh(new THREE.BoxGeometry(26, 96, 15), new THREE.MeshStandardMaterial({ color: 0xc8202a, roughness: 0.35 }));
  lighter.add(lb);
  const lhead = new THREE.Mesh(new THREE.BoxGeometry(27, 18, 16), new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 0.85, roughness: 0.3 })); lhead.position.y = 56; lighter.add(lhead);
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 12, 14), new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.8, roughness: 0.5 })); wheel.rotation.x = Math.PI / 2; wheel.position.set(-7, 68, 0); lighter.add(wheel);
  const fTex = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 84, 2, 32, 76, 56);
    gr.addColorStop(0, 'rgba(255,255,230,1)'); gr.addColorStop(0.25, 'rgba(255,200,80,0.95)'); gr.addColorStop(0.6, 'rgba(255,110,20,0.5)'); gr.addColorStop(1, 'rgba(255,80,0,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(32, 72, 22, 54, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(90,140,255,0.55)'; g.beginPath(); g.ellipse(32, 112, 9, 10, 0, 0, Math.PI * 2); g.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: fTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  flame.center.set(0.5, 0.1); flame.scale.set(26, 60, 1); flame.position.y = 66; flame.visible = false; lighter.add(flame);
  const flameTip = new THREE.Object3D(); flameTip.position.y = 100; lighter.add(flameTip);
  const fLight = new THREE.PointLight(0xff9a40, 0, 900, 1.6); fLight.position.y = 90; lighter.add(fLight);
  lighter.rotation.z = -Math.PI / 2;            // lighter runs along the hand's thumb axis (+x), flame end up
  lighter.position.set(44, -48, 118);
  lighter.visible = false;
  R.outer.add(lighter);

  // ------------------------------------------------------------------ pointer tracking (works over the CSS panels too)
  const ptr = { x: innerWidth / 2, y: innerHeight / 2, in: false, down: false, type: 'mouse', target: null, knob: null, fader: null, a0: 0, t: 0, up: 0 };
  const track = e => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.in = true; ptr.type = e.pointerType; ptr.target = e.target; ptr.t = performance.now(); need = true; };
  addEventListener('pointermove', track, { capture: true, passive: true });
  addEventListener('pointerdown', e => {
    track(e); ptr.down = true;
    const t = e.target;
    ptr.knob = t.closest?.('.knob') || null; ptr.fader = ptr.knob ? null : (t.closest?.('.fader, .sld') || null);
    if (ptr.knob) ptr.a0 = parseFloat(ptr.knob.style.getPropertyValue('--a')) || 0;
  }, { capture: true, passive: true });
  const up = e => { if (e) track(e); ptr.down = false; ptr.knob = ptr.fader = null; ptr.up = performance.now(); };
  addEventListener('pointerup', up, { capture: true, passive: true });
  addEventListener('pointercancel', up, { capture: true, passive: true });
  document.documentElement.addEventListener('pointerleave', () => { ptr.in = false; need = true; });
  addEventListener('blur', () => { ptr.in = false; ptr.down = false; });

  let need = true, enabled = true, reach = null;
  // keys played from the computer keyboard: the hands press them on the in-game keyboard
  const keysDown = new Map(), keyLast = { R: null, L: null };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane();
  const tmpM = new THREE.Matrix4();
  function rayAt(x, y) { ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera); return ray.ray; }
  function basis(x, y, z) { return new THREE.Quaternion().setFromRotationMatrix(tmpM.makeBasis(x, y, z)); }
  function frameFrom(z, yHint) {                // fingers along z, back of the hand towards yHint
    z = z.clone().normalize();
    const y = yHint.clone().addScaledVector(z, -yHint.dot(z)).normalize();
    return basis(V().crossVectors(y, z), y, z);
  }
  function cam() {
    const f = V(0, 0, -1).applyQuaternion(camera.quaternion), u = V(0, 1, 0).applyQuaternion(camera.quaternion), r = V(1, 0, 0).applyQuaternion(camera.quaternion);
    return { f, u, r, p: camera.position };
  }
  const shoulder = (h, c) => c.p.clone().addScaledVector(c.r, h.left ? -380 : 380).addScaledVector(c.u, -620).addScaledVector(c.f, -120);
  const restPos = (h, c) => c.p.clone().addScaledVector(c.r, h.left ? -420 : 420).addScaledVector(c.u, -900).addScaledVector(c.f, 260);

  // where the reference point (fingertip, pinch, palm or flame) sits in the hand's own space, for the current pose
  function refLocal(h, kind) {
    h.outer.updateMatrixWorld(true);
    let w;
    if (kind === 'pinch') w = h.fingers[0].tip.getWorldPosition(V()).add(h.tTip.getWorldPosition(V())).multiplyScalar(0.5);
    else if (kind === 'palm') w = h.palmC.getWorldPosition(V());
    else if (kind === 'flame') w = flameTip.getWorldPosition(V());
    else w = h.fingers[0].tip.getWorldPosition(V());
    return h.outer.worldToLocal(w).multiply(h.outer.scale);
  }

  // one hand towards a goal: { at: world point for the reference, q: orientation, pose, ref, scale } or null to put it away
  function drive(h, goal, c, dt) {
    const k = 1 - Math.exp(-dt * (goal?.fast ? 26 : 13)), kq = 1 - Math.exp(-dt * 11);
    let moved = blendPose(h, goal ? POSES[goal.pose] : POSES.relaxed, 1 - Math.exp(-dt * 12));
    applyPose(h);
    let tp, tq;
    if (goal) {
      const s = goal.scale || 1;
      h.outer.scale.setScalar(s);
      tq = goal.q;
      h.outer.quaternion.copy(tq);
      tp = goal.at.clone().sub(refLocal(h, goal.ref).applyQuaternion(tq));
      h.outer.quaternion.copy(h.q);
    } else {
      tp = restPos(h, c);
      tq = frameFrom(c.f.clone().addScaledVector(c.u, 0.6), c.u);
    }
    if (!h.shown) { if (!goal) return false; h.pos.copy(restPos(h, c)); h.q.copy(tq); h.shown = true; }
    const d = h.pos.distanceTo(tp);
    h.pos.lerp(tp, k); h.q.slerp(tq, kq);
    if (!goal && d < 40) { h.shown = false; h.outer.visible = h.arm.visible = false; return true; }
    h.outer.position.copy(h.pos); h.outer.quaternion.copy(h.q);
    h.outer.visible = h.arm.visible = true;
    // forearm towards the shoulder
    const sh = shoulder(h, c), dir = sh.sub(h.pos).normalize();
    h.arm.position.copy(h.pos); h.arm.quaternion.setFromUnitVectors(UP, dir); h.arm.scale.setScalar(h.outer.scale.x);
    return d > 0.6 || moved > 0.002 || h.q.angleTo(tq) > 0.002;
  }

  // ------------------------------------------------------------------ per frame
  function update(now, dt, st) {
    const c = cam();
    let gr = null, gl = null;
    const off = !enabled || st.modal || st.gesture;
    const sm = st.smoking;
    if (!off && sm && !sm.done && now > sm.t0 - 350) {
      // left hand round the tube, right hand with the lighter at the bowl
      const g = sm.g, u = g.userData;
      const fH = V(c.f.x, 0, c.f.z).normalize(), rH = V(c.r.x, 0, c.r.z).normalize();
      const side = rH.clone().multiplyScalar(-0.92).addScaledVector(fH, -0.38).normalize();
      const axis = g.position.clone().add(V(0, u.gripY, 0));
      const y = side.clone(), z = V().crossVectors(y, UP).normalize();
      gl = { at: axis.clone().addScaledVector(side, u.gripR + 12), q: basis(V().crossVectors(y, z), y, z), pose: 'grip', ref: 'palm', scale: 0.92 };
      const bowl = g.localToWorld(u.bowl.clone());
      const F = bowl.clone().addScaledVector(rH, 18).add(V(0, 26, 0)).addScaledVector(fH, -6);
      const ax = V(-0.45, 1, 0).applyAxisAngle(UP, Math.atan2(-fH.x, -fH.z)).normalize();       // lighter leaning in towards the bowl
      const zf = fH.clone().addScaledVector(rH, -0.45);
      const zz = zf.addScaledVector(ax, -zf.dot(ax)).normalize();
      gr = { at: F, q: basis(ax, V().crossVectors(zz, ax), zz), pose: 'fist', ref: 'flame', scale: 0.92 };
      const lit = now > sm.t0 - 80;
      lighter.visible = true; flame.visible = lit;
      if (lit) { const fl = 0.85 + Math.sin(now * 0.05) * 0.1 + Math.random() * 0.12; flame.scale.set(24 * fl, 58 * fl, 1); fLight.intensity = 2.2 * fl; }
      else fLight.intensity = 0;
      need = true;
    } else {
      if (lighter.visible) { lighter.visible = false; flame.visible = false; fLight.intensity = 0; }
      if (!off && reach && now < reach.until) {
        const at = reach.get(), q = frameFrom(at.clone().sub(shoulder(R, c)), c.u.clone().addScaledVector(c.r, 0.6));
        const sh = shoulder(R, c), d = at.distanceTo(sh), max = 1250;
        gr = { at: d > max ? sh.addScaledVector(at.clone().sub(sh).normalize(), max) : at, q, pose: d > max ? 'point' : 'grip', ref: d > max ? 'tip' : 'palm' };
        need = true;
      } else if (reach) reach = null;
      if (!off && st.focus && !st.anim && !ptr.down && (keysDown.size || keyLast.R || keyLast.L)) { [gr, gl] = keyGoals(now, c, st); need = true; }
      if (!off && !gr && !st.anim) gr = pointerGoal(now, c, st);
      if (!off && st.locked && !st.anim && !st.focus) {          // shooter mode: both hands in view, bobbing while you walk
        if (!gr) gr = idleGoal(R, c, st, now);
        gl = idleGoal(L, c, st, now);
      }
    }
    let busy = drive(R, gr, c, dt) | drive(L, gl, c, dt);
    busy = busy || need;
    need = false;
    return !!busy;
  }

  function idleGoal(h, c, st, now) {
    const sd = h.left ? -1 : 1, w = st.walk || 0;
    const bob = Math.sin(w * 9 + (h.left ? Math.PI : 0)) * 14 * Math.min(1, st.walking || 0), br = Math.sin(now * 0.0018 + sd) * 4;
    const at = c.p.clone().addScaledVector(c.f, 540).addScaledVector(c.u, -285 + bob + br).addScaledVector(c.r, sd * 250);
    const z = c.f.clone().addScaledVector(c.u, 0.3).addScaledVector(c.r, -sd * 0.35);
    return { at, q: frameFrom(z, c.u.clone().addScaledVector(c.r, sd * 0.55)), pose: 'relaxed', ref: 'palm' };
  }
  const above = (n, h, x, y) => rayAt(x, y).intersectPlane(new THREE.Plane(n, plane.constant - h), V());   // the point h above the panel exactly under the screen point
  function keyGoal(h, el, down, c, st) {
    const hole = st.panelOf(st.focus); if (!hole || !el.isConnected) return null;
    hole.updateMatrixWorld();
    const n = V(0, 0, 1).transformDirection(hole.matrixWorld);
    plane.setFromNormalAndCoplanarPoint(n, hole.getWorldPosition(V()));
    const s = 0.9 / Math.sqrt(st.zoom || 1), r = el.getBoundingClientRect();
    const hit = above(n, (down ? 9 : 48) * s, r.left + r.width / 2, r.top + r.height * (el.classList.contains('skb') ? 0.62 : 0.78));
    if (!hit) return null;
    const u = c.u.clone().addScaledVector(n, -c.u.dot(n)).normalize(), rp = V().crossVectors(u, n), sd = h.left ? 1 : -1;
    const z = n.clone().multiplyScalar(-0.62).addScaledVector(u, 0.7).addScaledVector(rp, 0.3 * sd);
    return { at: hit, q: frameFrom(z, n.clone().addScaledVector(u, 0.3)), pose: 'point', ref: 'tip', scale: s, fast: true };
  }
  // which key each hand plays: one key -> the hand on that side of the screen; several -> outermost left and right
  function keyGoals(now, c, st) {
    const list = [...keysDown.keys()].filter(el => el.isConnected).map(el => { const r = el.getBoundingClientRect(); return { el, x: r.left + r.width / 2 }; }).sort((a, b) => a.x - b.x);
    let gr = null, gl = null;
    if (list.length === 1) { if (list[0].x < innerWidth * 0.42) keyLast.L = { el: list[0].el, t: now }; else keyLast.R = { el: list[0].el, t: now }; }
    else if (list.length > 1) { keyLast.L = { el: list[0].el, t: now }; keyLast.R = { el: list[list.length - 1].el, t: now }; }
    for (const [h, side] of [[R, 'R'], [L, 'L']]) {
      const k = keyLast[side];
      if (!k || now - k.t > 900) { keyLast[side] = null; continue; }
      const g = keyGoal(h, k.el, keysDown.has(k.el), c, st);
      if (side === 'R') gr = g; else gl = g;
    }
    return [gr, gl];
  }
  function pointerGoal(now, c, st) {
    if (st.locked) {                       // the mouse is captured: aim through the crosshair
      if (st.focus || !st.hover) return null;
      const r = rayAt(innerWidth / 2, innerHeight / 2), at = r.origin.clone().addScaledVector(r.direction, 1050).addScaledVector(c.u, -90).addScaledVector(c.r, 30);
      const z = r.direction.clone().addScaledVector(c.u, 0.25).addScaledVector(c.r, -0.12);
      return { at, q: frameFrom(z, c.u.clone().addScaledVector(c.r, 0.35)), pose: 'point', ref: 'tip', scale: 0.85 };
    }
    const touch = ptr.type === 'touch' || ptr.type === 'pen';
    const live = touch ? (ptr.down || now - ptr.up < 700) : ptr.in;
    if (!live) return null;
    const focus = st.focus;
    if (focus) {
      const hole = st.panelOf(focus);
      if (!hole) return null;
      const overPanel = ptr.target?.closest?.('.m3d');
      if (!overPanel && !ptr.down) return null;
      hole.updateMatrixWorld();
      const n = V(0, 0, 1).transformDirection(hole.matrixWorld), o = hole.getWorldPosition(V());
      plane.setFromNormalAndCoplanarPoint(n, o);
      const u = c.u.clone().addScaledVector(n, -c.u.dot(n)).normalize(), rp = V().crossVectors(u, n);
      const s = 0.9 / Math.sqrt(st.zoom || 1);
      if (ptr.knob && ptr.down) {
        const r = ptr.knob.getBoundingClientRect(), hit = above(n, 20 * s, r.left + r.width / 2, r.top + r.height / 2);
        if (hit) {
          const a = (parseFloat(ptr.knob.style.getPropertyValue('--a')) || 0) - ptr.a0;
          const z = n.clone().multiplyScalar(-0.62).addScaledVector(u, 0.75).addScaledVector(rp, -0.12);
          const q = frameFrom(z, n.clone().addScaledVector(u, 0.4)).premultiply(new THREE.Quaternion().setFromAxisAngle(n, -a * Math.PI / 180));
          return { at: hit, q, pose: 'pinch', ref: 'pinch', scale: s, fast: true };
        }
      }
      const lift = (ptr.fader && ptr.down ? 26 : ptr.down ? 17 : 46) * s, hit = above(n, lift, ptr.x, ptr.y);
      if (!hit) return null;
      if (ptr.fader && ptr.down) {
        const z = n.clone().multiplyScalar(-0.62).addScaledVector(u, 0.75).addScaledVector(rp, -0.1);
        return { at: hit, q: frameFrom(z, n.clone().addScaledVector(u, 0.4)), pose: 'pinch', ref: 'pinch', scale: s, fast: true };
      }
      const z = n.clone().multiplyScalar(-0.62).addScaledVector(u, 0.7).addScaledVector(rp, -0.3);
      return { at: hit, q: frameFrom(z, n.clone().addScaledVector(u, 0.3)), pose: 'point', ref: 'tip', scale: s, fast: true };
    }
    // walking around: point at whatever is under the cursor (or was just tapped)
    if (touch || !st.hover) return null;   // (only reached with a free mouse)
    if (ptr.target?.closest?.('header, #dock, .focusbar, .hint, .dlg, .m3d')) return null;
    const r = rayAt(ptr.x, ptr.y), at = r.origin.clone().addScaledVector(r.direction, 1050).addScaledVector(c.u, -90).addScaledVector(c.r, 30);
    const z = r.direction.clone().addScaledVector(c.u, 0.25).addScaledVector(c.r, -0.12);
    return { at, q: frameFrom(z, c.u.clone().addScaledVector(c.r, 0.35)), pose: 'point', ref: 'tip', scale: 0.85 };
  }

  return {
    update,
    reach(get, ms = 650) { reach = { get, until: performance.now() + ms }; need = true; },
    press(el, on) { if (on) keysDown.set(el, performance.now()); else keysDown.delete(el); need = true; },
    set enabled(v) { enabled = !!v; need = true; },
    get enabled() { return enabled; },
    R, L, ptr,
    setPose(h, name) { Object.assign(h.pose, structuredClone(POSES[name])); applyPose(h); },
  };
}
