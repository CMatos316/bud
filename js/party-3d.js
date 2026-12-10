// The TV's picture for Bumper Buds, Freeze, Island Grand Prix and Acorn Heist, in 3D: the same puffy buds as on the island and
// in Island Race (built by js/bud-core.js from each bud's outline and paint), on an island you can fall off, a
// beach with a crab at the end of it, and a kart track round a lagoon. It only draws: js/party-games.js decides what happens, js/party-tv.js runs the show.
// Needs THREE and Delaunator loaded as globals first (party.html does that on the TV only).
import { setExtents, buildMesh, drawEyeStyle, clamp } from '/js/bud-core.js';
import { BUMPER, FREEZE, KART, KART_ITEMS, kartTrack, HEIST, heistBaskets, heistPiles } from '/js/party-games.js';

const FACE_W = 256, FACE_H = 175, BUD_W = BUMPER.BUD * 2 * 1.08, SEA = -3.2;
const lerp = (a, b, k) => a + (b - a) * k;

// sizeOf: () => [w, h] for a canvas that isn't the whole window (a phone's own view of the race); maxDpr caps the
// sharpness there, to keep a phone cool.
export function make3d(canvas, { colorFor, nameOf, budData, sizeOf = null, maxDpr = 2 }) {
  const THREE = window.THREE;
  const toLinear = (hex) => new THREE.Color(hex).convertSRGBToLinear();
  const M = (hex, o = {}) => new THREE.MeshStandardMaterial({ color: toLinear(hex), roughness: 0.85, ...o });
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); }
  catch (e) { throw new Error('this browser can’t draw 3D here (WebGL is switched off). Try Chrome, or turn on hardware acceleration'); }
  renderer.outputEncoding = THREE.sRGBEncoding;   // no filmic tone mapping here: on a TV across the room the colors should stay bright
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 600);
  let W = 1, H = 1, skip = false;
  function resize() { [W, H] = sizeOf ? sizeOf() : [innerWidth, innerHeight]; W = Math.max(1, W); H = Math.max(1, H); renderer.setPixelRatio(Math.min(maxDpr, devicePixelRatio || 1)); renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); }
  // how far back the camera must be to fit something `half` wide and `halfTall` tall on screen
  const fitDist = (half, halfTall) => { const v = Math.tan(camera.fov * Math.PI / 360); return Math.max(half / (v * camera.aspect), halfTall / v); };
  const lens = (fov) => { if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); } };

  function sky(top, mid, bottom) {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, top); gr.addColorStop(0.6, mid); gr.addColorStop(1, bottom);
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  function newScene(bg) {
    const s = new THREE.Scene(); s.background = bg;
    s.add(new THREE.HemisphereLight(0xffffff, 0xB9D6C0, 0.74));
    const sun = new THREE.DirectionalLight(0xffffff, 0.52); sun.position.set(-8, 16, 10); s.add(sun);
    return s;
  }
  const flat = (geo, mat, y = 0) => { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.y = y; return m; };
  function cloud(scene, x, y, z, s) { const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }); for (const [dx, dy, r] of [[0, 0, 1.2], [1.2, 0.1, 0.9], [-1.1, 0.05, 0.8], [0.3, 0.5, 0.9]]) { const p = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), m); p.position.set(dx, dy, 0); p.scale.y = 0.6; g.add(p); } g.position.set(x, y, z); g.scale.setScalar(s); scene.add(g); return g; }

  /* ---------- buds ---------- */
  const pieces = new Map();
  const loadImage = (src) => new Promise((ok) => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  function eyeColorFor(img, b) {
    if (!img) return '#15161F';
    try {
      const c = document.createElement('canvas'); c.width = c.height = 8; const g = c.getContext('2d', { willReadFrequently: true });
      const Wd = img.width, Hd = img.height, er = b.eyeR;
      const sx = (b.eyeRel.x - er * 1.2 - b.minX) / b.w * Wd, sy = (b.eyeRel.y - er * 0.7 - b.minY) / b.h * Hd;
      g.drawImage(img, clamp(sx, 0, Wd - 1), clamp(sy, 0, Hd - 1), Math.max(1, er * 2.4 / b.w * Wd), Math.max(1, er * 1.4 / b.h * Hd), 0, 0, 8, 8);
      const d = g.getImageData(0, 0, 8, 8).data; let r = 0, gg = 0, bb = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; bb += d[i + 2]; }
      return (0.2126 * r + 0.7152 * gg + 0.0722 * bb) / (d.length / 4) / 255 < 0.42 ? '#F3F4F8' : '#15161F';
    } catch (e) { return '#15161F'; }
  }
  const fallbackShape = () => ({ r: Array.from({ length: 36 }, (_, i) => { const a = i / 36 * Math.PI * 2; return [Math.cos(a) * 60, Math.sin(a) * 54]; }), eyeRel: { x: 0, y: -6 }, eyeR: 15, eyes: 'classic', paint: null });
  function nameSprite(text, color) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), fs = 44; g.font = `600 ${fs}px Fredoka, Nunito, ui-rounded, system-ui, sans-serif`;
    const tw = Math.ceil(g.measureText(text).width) + fs * 1.1; c.width = tw; c.height = fs * 1.5;
    g.font = `600 ${fs}px Fredoka, Nunito, ui-rounded, system-ui, sans-serif`; g.fillStyle = color; g.beginPath(); g.roundRect(0, 0, tw, c.height, c.height / 2); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, tw / 2, c.height / 2 + 2);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false })); s.renderOrder = 10;
    const h = 0.52; s.scale.set(h * tw / c.height, h, 1); s.userData = { text, w: h * tw / c.height };
    return s;
  }
  // One bud: root (where it stands) > squash (bounces) > inner (the puffy body and its face).
  function makePiece(id) {
    const got = budData(id), data = got && got.r && got.r.length > 8 ? got : fallbackShape();
    const b = setExtents({ r: data.r.map(([x, y]) => ({ x, y })), eyeRel: data.eyeRel, eyeR: data.eyeR });
    const { geom, face } = buildMesh(b), s = BUD_W / Math.max(b.w, b.h), color = colorFor(id);
    const bodyMat = new THREE.MeshPhysicalMaterial({ color: toLinear(color), roughness: 0.58, clearcoat: 0.3 });   // its own color until its paint has loaded
    const body = new THREE.Mesh(geom, bodyMat);
    const fc = document.createElement('canvas'); fc.width = FACE_W; fc.height = FACE_H;
    const faceTex = new THREE.CanvasTexture(fc); faceTex.encoding = THREE.sRGBEncoding;
    const faceMesh = new THREE.Mesh(face, new THREE.MeshStandardMaterial({ map: faceTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    faceMesh.renderOrder = 2;
    const inner = new THREE.Group(); inner.add(body, faceMesh); inner.scale.setScalar(s);
    geom.computeBoundingBox(); const bb = geom.boundingBox, c = bb.getCenter(new THREE.Vector3()), h = (bb.max.y - bb.min.y) * s;
    inner.position.set(-c.x * s, -c.y * s + h / 2 + 0.06, -c.z * s);
    const squash = new THREE.Group(), root = new THREE.Group(), stand = new THREE.Group(); squash.add(inner); root.add(squash);
    // on the ground under it: a soft shadow, a ring in its color, and a dot showing which way a dash would go
    const shadow = flat(new THREE.CircleGeometry(0.62, 24), new THREE.MeshBasicMaterial({ color: 0x1E193C, transparent: true, opacity: 0.2, depthWrite: false }), 0.02); shadow.scale.y = 0.6;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(BUMPER.BUD * 0.86, 0.07, 8, 32), new THREE.MeshBasicMaterial({ color: toLinear(color) })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.09;
    const dot = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 12), new THREE.MeshBasicMaterial({ color: toLinear(color), transparent: true })); dot.rotation.x = Math.PI / 2; dot.position.y = 0.12;
    const aim = new THREE.Group(); aim.add(dot); dot.position.z = BUMPER.BUD + 0.45;
    stand.add(shadow, ring, aim);
    const tag = nameSprite(nameOf(id), color);
    const p = { id, data, b, root, stand, squash, inner, body, faceTex, g: fc.getContext('2d'), eyeCol: '#15161F', ring, aim, dot, shadow, tag, height: h + 0.06, happy: false, sleepy: false, blinkAt: 0, key: '', splashed: false, scene: null };
    if (data.paint) loadImage(data.paint).then((img) => { if (!img) return; const map = new THREE.Texture(img); map.encoding = THREE.sRGBEncoding; map.needsUpdate = true; bodyMat.map = map; bodyMat.color.set(0xffffff); bodyMat.needsUpdate = true; p.eyeCol = eyeColorFor(img, b); p.key = ''; });
    pieces.set(id, p);
    return p;
  }
  function piece(id, scene) {
    let p = pieces.get(id);
    if (!p) p = makePiece(id);
    if (p.tag.userData.text !== nameOf(id)) { const old = p.tag; p.tag = nameSprite(nameOf(id), colorFor(id)); old.parent?.remove(old); if (p.scene) p.scene.add(p.tag); }
    if (p.scene !== scene) { p.scene = scene; scene.add(p.root, p.stand, p.tag); }
    return p;
  }
  function drop(id) { const p = pieces.get(id); if (!p) return; for (const o of [p.root, p.stand, p.tag]) o.parent?.remove(o); pieces.delete(id); }
  function drawFace(p, t) {
    const r = p.b.eyeR, sc = FACE_W / (r * 4.4), g = p.g;
    const blink = p.sleepy ? 1 : (t > p.blinkAt && t < p.blinkAt + 0.15) ? Math.sin((t - p.blinkAt) / 0.15 * Math.PI) : 0;
    if (t > p.blinkAt + 0.15) p.blinkAt = t + 2 + Math.random() * 4;
    const key = [blink.toFixed(1), p.happy, p.eyeCol].join();
    if (key === p.key) return; p.key = key;
    g.clearRect(0, 0, FACE_W, FACE_H);
    drawEyeStyle(g, p.data.eyes || 'classic', FACE_W / 2, FACE_H / 2, r * sc, blink, p.happy, p.eyeCol, { x: 0, y: 0.15 });
    p.faceTex.needsUpdate = true;
  }
  // buds are puffy but not round: they always turn their face to the camera
  let camFlat = null;   // (in the kart race: where the camera is, on the flat map the race is played on)
  const faceCamera = (p, x, z) => { const c = camFlat || camera.position; p.root.rotation.y = Math.atan2(c.x - x, c.z - z); };
  function showOnly(scene, ids) { for (const [id, p] of pieces) if (!ids.has(id) && p.scene === scene) { p.root.visible = p.stand.visible = p.tag.visible = false; } }

  /* ---------- bits that fly and fade ---------- */
  const bits = [];
  const WHITE = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true });
  function bit(scene, mesh, { x, y, z, vx = 0, vy = 0, vz = 0, g = 0, life = 0.6, grow = 0, fade = true }) { mesh.position.set(x, y, z); scene.add(mesh); bits.push({ scene, mesh, vx, vy, vz, g, life, grow, fade, t: 0 }); }
  function bitsTick(dt) {
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i]; b.t += dt; const k = b.t / b.life;
      if (k >= 1) { b.scene.remove(b.mesh); b.mesh.geometry.dispose(); if (b.mesh.material !== WHITE) b.mesh.material.dispose(); bits.splice(i, 1); continue; }
      b.vy -= b.g * dt; b.mesh.position.x += b.vx * dt; b.mesh.position.y += b.vy * dt; b.mesh.position.z += b.vz * dt;
      if (b.grow) b.mesh.scale.setScalar(1 + b.grow * k);
      if (b.fade) b.mesh.material.opacity = 1 - k;
    }
  }
  const puffMat = () => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
  function splash(scene, x, z, y = SEA) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 28), puffMat()); ring.rotation.x = -Math.PI / 2; bit(scene, ring, { x, y: y + 0.05, z, life: 0.9, grow: 3.2 });
    for (let i = 0; i < 12; i++) { const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 2.5; bit(scene, new THREE.Mesh(new THREE.SphereGeometry(0.1 + Math.random() * 0.12, 6, 5), puffMat()), { x, y: y + 0.1, z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 4 + Math.random() * 4, g: 14, life: 0.8 }); }
  }
  function spark(x, z, power, scene = sB) {
    for (let i = 0; i < 5 + Math.round(power * 7); i++) { const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 5 * (0.4 + power); bit(scene, new THREE.Mesh(new THREE.OctahedronGeometry(0.1 + Math.random() * 0.1), puffMat()), { x, y: 0.9, z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 1 + Math.random() * 3, g: 8, life: 0.4 }); }
  }
  function puff(x, z) { bit(sB, new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), puffMat()), { x, y: 0.4, z, vy: 0.6, life: 0.45, grow: 1.2 }); }

  /* ============================== Bumper Buds: an island in the sea ============================== */
  const sB = newScene(sky('#8EC5FF', '#CFE9FF', '#EAF6FF'));
  const isle = new THREE.Group(), grassMat = M('#86CF86'), sandMat = M('#EBD9A8');
  {
    const sea = flat(new THREE.CircleGeometry(220, 48), M('#7FC8EA', { roughness: 0.35 }), SEA); sB.add(sea);
    // built one unit across, then stretched to whatever size the island is right now
    const sand = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.4, 64), sandMat); sand.position.y = -0.2;
    const cliff = new THREE.Mesh(new THREE.CylinderGeometry(0.985, 0.8, 3.4, 48, 1, true), M('#B98B5E', { flatShading: true })); cliff.position.y = -2.1;
    isle.add(sand, cliff); sB.add(isle);
    // a few rocks and a buoy out in the water
    const rock = M('#A9A7B8', { roughness: 1, flatShading: true });
    for (const [x, z, r] of [[-17, -6, 1.5], [-19.5, -4.6, 0.9], [18, 3, 1.3], [15.5, -11, 1], [-13, 10, 0.8]]) { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), rock); m.position.set(x, SEA + r * 0.2, z); m.rotation.set(x, z, r); m.scale.y = 0.7; sB.add(m); }
    const buoy = new THREE.Group(), red = M('#E8394B', { roughness: 0.5 });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.7, 16, 12), red); ball.scale.y = 0.8; buoy.add(ball);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.22, 16), M('#FFFFFF')); buoy.add(band);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.3, 6), M('#FFFFFF')); mast.position.y = 0.9; buoy.add(mast);
    buoy.position.set(16.5, SEA + 0.25, 9); sB.add(buoy); isle.userData.buoy = buoy;
  }
  const grass = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.12, 64), grassMat); grass.position.y = -0.02; sB.add(grass);
  const patch = flat(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.09, depthWrite: false }), 0.05); sB.add(patch);
  const ripples = [0, 1, 2].map(() => { const m = flat(new THREE.RingGeometry(0.985, 1, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }), SEA + 0.04); sB.add(m); return m; });
  const viewB = { r0: 9 };
  const dashOn = new Map();

  function drawBumper(game, T, dt, aside) {
    // the camera frames the island as it is now: it closes in as the island shrinks (but never right up to it)
    viewB.r0 += (Math.max(game.R, game.R0 * 0.55) - viewB.r0) * Math.min(1, dt * 2.5);
    const R0 = viewB.r0, R = game.R, shrinking = game.phase === 'play' && game.t > BUMPER.HOLD && R > BUMPER.RMIN + 0.01;
    isle.scale.set(R, 1, R); grass.scale.set(Math.max(0.01, R - 1.05), 1, Math.max(0.01, R - 1.05)); patch.scale.setScalar(Math.max(0.01, R - 3.6)); patch.position.set(-R * 0.12, 0.05, -R * 0.1);
    sandMat.color.copy(toLinear(shrinking && Math.sin(T * 10) > 0 ? '#FFF1C4' : '#EBD9A8'));       // the edge flickers while it's crumbling
    ripples.forEach((m, i) => { const k = (T * 0.14 + i / 3) % 1; m.scale.setScalar(R + 0.6 + k * 7); m.material.opacity = 0.5 * (1 - k); });
    const buoy = isle.userData.buoy; buoy.position.y = SEA + 0.25 + Math.sin(T * 1.4) * 0.12; buoy.rotation.z = Math.sin(T * 1.1) * 0.12;
    // the camera: the whole island, from the front and a bit above; pulled back and slid over while the panel is up
    lens(30);
    const pitch = 0.66, d = fitDist(R0 + 1.3, R0 * Math.sin(pitch) + 1.7) * (1 + aside * 0.2);
    camera.position.set(0, Math.sin(pitch) * d, Math.cos(pitch) * d); camera.lookAt(0, 0, 0);
    camera.setViewOffset(W, H, -W * 0.17 * aside, H * 0.015, W, H);
    const seen = new Set();
    for (const b of game.buds.values()) {
      const p = piece(b.id, sB); seen.add(b.id);
      const show = !b.gone; p.root.visible = show; p.tag.visible = show; p.stand.visible = show && !b.fall;
      if (!show) continue;
      const speed = Math.hypot(b.vx, b.vy);
      let y = 0.05;
      if (b.fall) {
        y -= 9 * b.fall * b.fall;                        // over the edge and down
        if (y < SEA && !p.splashed) { p.splashed = true; splash(sB, b.x, b.y); }
        if (y < SEA - 0.4) p.root.visible = false;
        p.tag.visible = false;
        p.root.rotation.z = b.fall * 5;
      } else {
        p.splashed = false;
        y += Math.abs(Math.sin(T * 9 + b.x)) * Math.min(0.22, speed * 0.03);          // a little scurry when it moves
        p.root.rotation.z = clamp(-b.vx * 0.035, -0.4, 0.4);
        const sq = 1 - b.hit * 0.22; p.squash.scale.set(2 - sq, sq, 1);
        p.stand.position.set(b.x, 0.04, b.y); p.aim.rotation.y = Math.atan2(b.fx, b.fy); p.dot.material.opacity = b.cool > 0 ? 0.25 : 1;
        if (b.dashT > 0 && Math.random() < 0.6) puff(b.x - b.vx * 0.05, b.y - b.vy * 0.05);
      }
      p.root.position.set(b.x, y, b.y); faceCamera(p, b.x, b.y);
      p.tag.position.set(b.x, y + p.height + 0.5, b.y);
      p.happy = game.phase === 'done' && !!game.champs?.includes(b.id); p.sleepy = false;
      drawFace(p, T);
    }
    showOnly(sB, seen);
    return sB;
  }

  /* ============================== Freeze: a beach, and a crab that naps ============================== */
  const sF = newScene(sky('#8EC5FF', '#D9ECFF', '#FBE9C8'));
  const LEN = 30, X0 = -LEN / 2, lanes = [], laneMatA = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, depthWrite: false }), laneMatB = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, depthWrite: false });
  const lines = [], castles = [], crab = {}, zzz = [], viewF = { sp: 2.6, n: 1 }, shown = new Map(), waves = new Map();
  let bang = null, fire = null, foam = null, finish = null;
  {
    sF.add(flat(new THREE.PlaneGeometry(260, 200), M('#F2DFA8', { roughness: 1 }), 0));
    const sea = flat(new THREE.PlaneGeometry(260, 120), M('#5DBDE6', { roughness: 0.35 }), 0.02); sea.position.z = -78; sF.add(sea);
    foam = flat(new THREE.PlaneGeometry(260, 1.4), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }), 0.03); sF.add(foam);
    // waves rolling in behind it
    foam.userData.rollers = [0, 1, 2, 3].map(() => { const m = flat(new THREE.PlaneGeometry(260, 0.5), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }), 0.035); sF.add(m); return m; });
    for (let i = 0; i < 12; i++) { const m = flat(new THREE.PlaneGeometry(LEN + 3.4, 1), i % 2 ? laneMatA : laneMatB, 0.012); m.position.x = 0.2; sF.add(m); lanes.push(m); }
    // the start line, and a dashed line at each sandcastle
    const start = flat(new THREE.PlaneGeometry(0.22, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), 0.02); start.position.x = X0 - 0.9; sF.add(start); lines.push(start);
    for (const c of FREEZE.CASTLES.slice(1)) {
      const x = X0 + c * LEN, line = flat(new THREE.PlaneGeometry(0.16, 1), new THREE.MeshBasicMaterial({ color: toLinear('#B98B5E'), transparent: true, opacity: 0.5 }), 0.02); line.position.x = x; sF.add(line); lines.push(line);
      const g = new THREE.Group(), sand = M('#D9B56C', { roughness: 1 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.9, 1.5), sand); base.position.y = 0.45; g.add(base);
      for (const [dx, dz] of [[-0.85, -0.65], [0.85, -0.65], [-0.85, 0.65], [0.85, 0.65]]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 1.35, 10), sand); t.position.set(dx, 0.68, dz); g.add(t); const top = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.45, 10), sand); top.position.set(dx, 1.55, dz); g.add(top); }
      const keep = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 1.7, 12), sand); keep.position.y = 0.85; g.add(keep);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 6), M('#8A5A3C')); pole.position.y = 2.2; g.add(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.36), new THREE.MeshBasicMaterial({ color: toLinear('#E8394B'), side: THREE.DoubleSide })); flag.position.set(0.3, 2.55, 0); g.add(flag);
      g.position.x = x; sF.add(g); castles.push(g);
    }
    // the finish: a checkered strip, and the campfire past it
    const fc = document.createElement('canvas'); fc.width = 16; fc.height = 256; const fg = fc.getContext('2d');
    for (let y = 0; y < 32; y++) for (let x = 0; x < 2; x++) { fg.fillStyle = (x + y) % 2 ? '#1D1C2B' : '#FFFFFF'; fg.fillRect(x * 8, y * 8, 8, 8); }
    const ft = new THREE.CanvasTexture(fc); ft.encoding = THREE.sRGBEncoding; ft.magFilter = THREE.NearestFilter; ft.wrapT = THREE.RepeatWrapping;
    finish = flat(new THREE.PlaneGeometry(1.3, 1), new THREE.MeshBasicMaterial({ map: ft }), 0.02); finish.position.x = X0 + LEN + 1.5; sF.add(finish);
    fire = new THREE.Group();
    for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 1.3, 7), M('#8A5A3C')); l.rotation.z = Math.PI / 2; l.rotation.y = i * Math.PI / 3; l.position.y = 0.14; fire.add(l); }
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 8), new THREE.MeshBasicMaterial({ color: 0xFF9A3E, transparent: true, opacity: 0.92 })); flame.position.y = 0.72; fire.add(flame); fire.userData.flame = flame;
    fire.position.set(X0 + LEN + 3.4, 0, 0); fire.scale.setScalar(1.7); sF.add(fire);
    cloud(sF, -26, 12, -70, 4); cloud(sF, 22, 15, -84, 5);

    // the crab, on its rock past the finish. Built facing +z.
    const shell = M('#F2664B', { roughness: 0.5 }), dark = M('#D9482F', { roughness: 0.6 }), g = new THREE.Group(), turn = new THREE.Group();
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(2.6, 1), M('#A9A7B8', { roughness: 1, flatShading: true })); rock.scale.set(1.25, 0.42, 1.1); rock.position.y = 0.35; g.add(rock);
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), shell); body.scale.set(1.55, 0.85, 1.12); body.position.y = 1.05; turn.add(body);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16 })); shine.scale.set(1.2, 0.4, 0.7); shine.position.set(-0.45, 1.72, 0.3); turn.add(shine);
    crab.claws = []; crab.eyes = [];
    for (const sd of [-1, 1]) {
      for (let l = 0; l < 3; l++) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.07, 1.5, 6), dark); leg.position.set(sd * 1.75, 0.55, -0.45 + l * 0.42); leg.rotation.z = sd * 0.95; leg.rotation.y = (l - 1) * 0.3 * sd; turn.add(leg); }
      const arm = new THREE.Group(); arm.position.set(sd * 1.25, 1.0, 0.65);
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.0, 7), dark); upper.position.y = 0.5; arm.add(upper);
      const claw = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12, 0.55, Math.PI * 2 - 1.1), shell); claw.position.y = 1.25; claw.rotation.z = Math.PI / 2; claw.rotation.y = -Math.PI / 2 + 0.55; arm.add(claw);
      turn.add(arm); crab.claws.push({ arm, sd });
      const eye = new THREE.Group(); eye.position.set(sd * 0.48, 1.7, 0.7);
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.75, 6), dark); stalk.position.y = 0.35; eye.add(stalk);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 })); ball.position.y = 0.85; eye.add(ball);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: 0x1D1C2B })); pupil.position.set(0, 0.85, 0.24); eye.add(pupil);
      // an eyelid: half a shell that swings down over the eye
      const lid = new THREE.Group(); lid.position.y = 0.85; const lidMesh = new THREE.Mesh(new THREE.SphereGeometry(0.325, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), shell); lid.add(lidMesh); eye.add(lid);
      turn.add(eye); crab.eyes.push({ eye, lid, sd });
    }
    turn.position.y = 0.55; g.add(turn); g.position.set(X0 + LEN + 8.4, 0, 0.5); g.scale.setScalar(1.75); sF.add(g);
    Object.assign(crab, { g, turn, body, yaw: 2.5, lid: 1.5, claw: 0 });
    const letter = (text, color, size) => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.font = `700 ${size}px Fredoka, Nunito, system-ui, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 12; x.strokeStyle = '#fff'; x.strokeText(text, 64, 68); x.fillStyle = color; x.fillText(text, 64, 68); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false })); s.renderOrder = 9; sF.add(s); return s; };
    for (let i = 0; i < 3; i++) zzz.push(letter('z', '#5E5D75', 96));
    bang = letter('!', '#E8394B', 120);
  }

  function drawFreeze(game, T, dt, aside, roster) {
    const playing = game.phase === 'play', looking = playing && game.light === 'red', stirring = playing && game.light === 'warn';
    const run = game.phase === 'lobby' ? roster.map((p) => ({ id: p.id, p: 0, lobby: true })) : [...game.runners.values()];
    const n = Math.max(1, run.length); viewF.n = n;
    viewF.sp += (clamp(26 / n, 2.15, 5) - viewF.sp) * Math.min(1, dt * 6);   // few runners: wide lanes and big buds
    const sp = viewF.sp, deep = n * sp, z0 = -deep / 2;
    lanes.forEach((m, i) => { m.visible = i < n; m.scale.y = sp; m.position.z = z0 + (i + 0.5) * sp; });
    for (const l of lines) l.scale.y = deep; finish.scale.y = deep; finish.material.map.repeat.set(1, deep / 20.8);
    castles.forEach((c) => { c.position.z = z0 - 1.9; }); fire.position.z = z0 - 1.2;
    fire.userData.flame.scale.set(1, 1 + Math.sin(T * 9) * 0.1, 1);
    foam.position.z = z0 - 5.2 + Math.sin(T * 1.3) * 0.8;
    foam.userData.rollers.forEach((m, i) => { const k = (T * 0.09 + i / 4) % 1; m.position.z = z0 - 30 + k * 24; m.material.opacity = 0.55 * Math.sin(k * Math.PI); });
    // the crab: back turned and eyes shut while it naps, a twitch when it stirs, then it spins round wide awake
    const yawTo = looking ? -0.75 : 2.45 + (stirring ? Math.sin(T * 26) * 0.18 : 0), lidTo = looking ? -0.9 : stirring ? 0.75 + Math.sin(T * 30) * 0.4 : 1.5, clawTo = looking ? 1 : 0;
    const snap = Math.min(1, dt * 14);
    crab.yaw += (yawTo - crab.yaw) * snap; crab.lid += (lidTo - crab.lid) * snap; crab.claw += (clawTo - crab.claw) * snap;
    crab.turn.rotation.y = crab.yaw; crab.turn.position.y = 0.55 + (looking ? 0.25 : Math.sin(T * 1.7) * 0.06);
    for (const e of crab.eyes) { e.lid.rotation.x = crab.lid; e.eye.rotation.z = stirring ? Math.sin(T * 28 + e.sd) * 0.14 : 0; }
    for (const c of crab.claws) { c.arm.rotation.z = -c.sd * lerp(1.15, 0.2, crab.claw); c.arm.rotation.x = lerp(0.5, -0.2, crab.claw); }
    const cx = crab.g.position.x, cz = crab.g.position.z;
    zzz.forEach((s, i) => { const k = (T * 0.45 + i / 3) % 1; s.visible = !looking && !stirring && game.phase !== 'done'; s.position.set(cx + 1.4 + k * 2, 5.6 + k * 3.2, cz); s.scale.setScalar(1.1 + k * 1.5); s.material.opacity = 1 - k; });
    bang.visible = looking; bang.position.set(cx, 8.6 + Math.abs(Math.sin(T * 12)) * 0.3, cz); bang.scale.setScalar(3.2);
    // the camera: the whole beach from the front; pulled back and lifted clear while the panel is up (the panel sits
    // bottom left, so the beach goes across the top)
    lens(24);
    const pitch = 0.62, mid = 5.6, d = fitDist(LEN / 2 + 12.6, (deep / 2 + 3.4) * Math.sin(pitch) + 2.2) * (1 + aside * 0.34);
    camera.position.set(mid, Math.sin(pitch) * d, Math.cos(pitch) * d - 1.6); camera.lookAt(mid, 0.6, -1.6);
    camera.setViewOffset(W, H, -W * 0.03 * aside, H * 0.25 * aside, W, H);
    const size = clamp(sp / 2.05, 0.95, 1.9), seen = new Set();
    run.forEach((r, i) => {
      const p = piece(r.id, sF); seen.add(r.id);
      const s = shown.get(r.id) || { p: r.p }; shown.set(r.id, s);
      const back = r.p < s.p - 0.004;                          // being washed back to its sandcastle
      s.p += (r.p - s.p) * Math.min(1, dt * (back ? 3.2 : 16));
      const x = X0 + s.p * LEN, z = z0 + (i + 0.5) * sp, mv = r.lobby ? (game.wiggle[r.id] || 0) : r.moving || 0;
      const hop = Math.abs(Math.sin(T * 15 + i * 1.7)) * 0.42 * mv;
      p.root.visible = p.tag.visible = true; p.stand.visible = true;
      p.root.scale.setScalar(size); p.root.position.set(x, 0.03 + hop + (back ? 0.5 : 0), z); faceCamera(p, x, z);
      const dizzy = !back && r.stun > 0;                       // washed up and seeing stars
      p.root.rotation.z = back ? T * 9 : dizzy ? Math.sin(T * 5 + i) * 0.35 : -0.2 * mv + Math.sin(T * 22 + i) * 0.07 * mv;
      // squashed as it touches down, a little stretched in the air (not squashed mid-air every other hop)
      const u = ((T * 15 + i * 1.7) % Math.PI + Math.PI) % Math.PI / Math.PI, dn = Math.min(u, 1 - u);
      const sq = 1 + (0.05 * Math.sin(u * Math.PI * 2) ** 2 - 0.1 * Math.exp(-((dn / 0.12) ** 2))) * mv; p.squash.scale.set(2 - sq, sq, 1);
      p.stand.position.set(x, 0.03, z); p.stand.scale.setScalar(size); p.ring.visible = false; p.aim.visible = false;
      const ts = lerp(1, 1.5, (size - 0.95) / 0.95); p.tag.scale.set(p.tag.userData.w * ts, 0.52 * ts, 1);
      p.tag.position.set(x - (BUD_W * 0.6 * size + p.tag.userData.w * ts / 2 + 0.3), 0.8 * size, z + 0.2);
      // the wave that carries it back
      let w = waves.get(r.id);
      if (back && !w) { w = new THREE.Group(); const blue = new THREE.Mesh(new THREE.SphereGeometry(1.25, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: toLinear('#6CC6EA'), transparent: true, opacity: 0.8, roughness: 0.2 })); blue.scale.set(1.3, 1.1, 0.9); const top = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); top.scale.set(1.8, 0.5, 1); top.position.set(-0.3, 1.25, 0); w.add(blue, top); sF.add(w); waves.set(r.id, w); splash(sF, x, z, 0); }
      if (w) { if (back) { w.position.set(x + 0.5, 0, z); w.scale.setScalar(size); } else { sF.remove(w); waves.delete(r.id); } }
      p.happy = game.phase === 'done' && game.winner === r.id; p.sleepy = dizzy;
      drawFace(p, T);
    });
    for (const id of [...shown.keys()]) if (!seen.has(id)) { shown.delete(id); const w = waves.get(id); if (w) { sF.remove(w); waves.delete(id); } }
    showOnly(sF, seen);
    return sF;
  }
  /* ============================== the globe ============================== */
  // The kart race is played on a flat map (js/party-games.js), but drawn wrapped round a little planet: every point
  // is carried onto a sphere, keeping its distance from the middle of the track as a distance over the surface, and
  // its height as height above it. It happens in the shaders, so everything in the race's scene (road, grass,
  // trees, karts, buds, name tags) bends the same way without being built differently. bendP does the same sum here.
  // (uGlobeView: three doesn't hand sprites the camera's view matrix, so they get it from here)
  const globeU = { uGlobeOn: { value: 0 }, uGlobeR: { value: 60 }, uGlobeC: { value: new THREE.Vector2() }, uGlobeView: { value: new THREE.Matrix4() } };
  const GLOBE_GLSL = `uniform float uGlobeOn; uniform float uGlobeR; uniform vec2 uGlobeC; uniform mat4 uGlobeView;
  vec3 globeBend(vec3 w) {
    if (uGlobeOn < 0.5) return w;
    vec2 p = w.xz - uGlobeC; float d = length(p), th = d / uGlobeR, r = uGlobeR + w.y; vec2 dir = d > 1e-4 ? p / d : vec2(0.0);
    return vec3(uGlobeC.x + dir.x * sin(th) * r, -uGlobeR + cos(th) * r, uGlobeC.y + dir.y * sin(th) * r);
  }
  vec3 globeTurn(vec3 v, vec3 w) {
    if (uGlobeOn < 0.5) return v;
    vec2 p = w.xz - uGlobeC; float d = length(p); if (d < 1e-4) return v;
    vec2 dir = p / d; float th = d / uGlobeR; vec3 a = vec3(dir.y, 0.0, -dir.x);
    return v * cos(th) + cross(a, v) * sin(th) + a * dot(a, v) * (1.0 - cos(th));
  }
  `;
  const bentMats = new WeakSet();
  function globeify(mat) {
    if (!mat || bentMats.has(mat) || mat.userData.noBend) return; bentMats.add(mat);
    const prev = mat.onBeforeCompile, lit = !mat.isMeshBasicMaterial && !mat.isSpriteMaterial;
    mat.onBeforeCompile = (sh, r) => {
      if (prev) prev.call(mat, sh, r);
      Object.assign(sh.uniforms, globeU);
      if (mat.isSpriteMaterial) {
        sh.vertexShader = GLOBE_GLSL + sh.vertexShader.replace('vec4 mvPosition = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );', 'vec4 mvPosition = uGlobeOn < 0.5 ? modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) : uGlobeView * vec4( globeBend( ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz ), 1.0 );');
        return;
      }
      sh.vertexShader = GLOBE_GLSL + sh.vertexShader.replace('#include <project_vertex>', `vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        vec3 gWorld = ( modelMatrix * mvPosition ).xyz;
        mvPosition = viewMatrix * vec4( globeBend( gWorld ), 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        ${lit ? `#ifndef FLAT_SHADED
          vNormal = normalize( ( viewMatrix * vec4( globeTurn( ( vec4( vNormal, 0.0 ) * viewMatrix ).xyz, gWorld ), 0.0 ) ).xyz );
        #endif` : ''}`);
    };
    const key = prev ? prev.toString() : '';
    mat.customProgramCacheKey = () => `globe|${mat.type}|${key}`;
    mat.needsUpdate = true;
  }
  // everything in a scene, the first time it's seen: bent, and never culled (it's drawn somewhere else than its box says)
  function globeScene(scene) {
    scene.traverse((o) => {
      if (o.userData.globed) return; o.userData.globed = true;
      if (o.material) { o.frustumCulled = false; (Array.isArray(o.material) ? o.material : [o.material]).forEach(globeify); }
    });
  }
  const _v = new THREE.Vector3();
  function bendP(x, y, z, out = new THREE.Vector3()) {
    const R = globeU.uGlobeR.value, c = globeU.uGlobeC.value, px = x - c.x, pz = z - c.y, d = Math.hypot(px, pz), th = d / R, r = R + y;
    const dx = d > 1e-4 ? px / d : 0, dz = d > 1e-4 ? pz / d : 0;
    return out.set(c.x + dx * Math.sin(th) * r, -R + Math.cos(th) * r, c.y + dz * Math.sin(th) * r);
  }
  // the other way: a point in the bent world, back on the flat map
  function unbendP(v, out = new THREE.Vector3()) {
    const R = globeU.uGlobeR.value, c = globeU.uGlobeC.value, wx = v.x - c.x, wy = v.y + R, wz = v.z - c.y, r = Math.hypot(wx, wy, wz) || 1;
    const th = Math.acos(clamp(wy / r, -1, 1)), h = Math.hypot(wx, wz), dx = h > 1e-6 ? wx / h : 0, dz = h > 1e-6 ? wz / h : 0;
    return out.set(c.x + dx * th * R, r - R, c.y + dz * th * R);
  }
  // a little frame standing on the globe at a point of the map: up, and the map's +x and +z directions, bent
  function frameAt(x, z) {
    const o = bendP(x, 0, z), up = bendP(x, 1, z).sub(o).normalize();
    const ex = bendP(x + 0.5, 0, z).sub(o).normalize(), ez = bendP(x, 0, z + 0.5).sub(o).normalize();
    return { o, up, ex, ez };
  }

  /* ============================== Island Grand Prix: a ring of land round a lagoon ============================== */
  // An autumn afternoon: a warm sky and sun, a lane of sandy bricks through thick grass, trees turning, leaves
  // drifting down, lamps along the way.
  const sK = newScene(sky('#9CC9F0', '#FCE6CC', '#FFD7B5'));
  for (const l of sK.children) {
    if (l.isHemisphereLight) { l.color.set(0xFFF1DC); l.groundColor.set(0x93B572); l.intensity = 0.82; }
    if (l.isDirectionalLight) { l.color.set(0xFFDDB2); l.intensity = 0.72; l.position.set(-14, 18, 8); }
  }
  const grassU = { uTime: { value: 0 } };   // (the wind in the grass and the trees)
  const KT = kartTrack(), kartModels = new Map(), shotModels = new Map(), bubbleModels = [], padMats = [];
  const tbox = KT.pts.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), x1: Math.max(b.x1, p.x), z0: Math.min(b.z0, p.z), z1: Math.max(b.z1, p.z) }), { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
  const viewK = { cx: 0, cz: 0, hw: 70, hd: 36, ready: false };
  {
    // the planet: centred on the track, just big enough that the whole island fits on its top two thirds
    const cx = (tbox.x0 + tbox.x1) / 2, cz = (tbox.z0 + tbox.z1) / 2, far = Math.max(...KT.pts.map((p) => Math.hypot(p.x - cx, p.z - cz))) + KT.HW + KT.SAND + 3;
    globeU.uGlobeC.value.set(cx, cz); globeU.uGlobeR.value = far / 1.55;
  }
  // the island in the lake: the spot inside the circuit furthest from the road
  const lake = (() => {
    const inside = (x, z) => { let c = false; for (let i = 0, j = KT.N - 1; i < KT.N; j = i++) { const a = KT.pts[i], b = KT.pts[j]; if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; };
    let best = { x: 0, z: 0, d: -1 };
    for (let x = tbox.x0; x <= tbox.x1; x += 2) for (let z = tbox.z0; z <= tbox.z1; z += 2) { if (!inside(x, z)) continue; const d = Math.abs(KT.locate(x, z).lat); if (d > best.d) best = { x, z, d }; }
    return best;
  })();
  const GR = () => globeU.uGlobeR.value, GC = () => new THREE.Vector3(globeU.uGlobeC.value.x, -GR(), globeU.uGlobeC.value.y);
  let chaseId = null, chase = { h: 0, ready: false, at: null };   // (a phone's own view: whose kart the camera rides behind)
  const SPARK = ['#FFFFFF', '#FFD23F', '#FF7A1A', '#FF4FD8'];
  function canvasTex(w, h, draw, repeat = true) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
    return t;
  }
  // a strip along the road from `a` to `b` metres right of the middle (negative: left), `every` metres per texture
  // (keep: where along the road it's laid; by default all the way round. The land stops at a bridge, for instance.)
  const land = (s) => !KT.onBridge(s);
  function ribbon(a, b, y, mat, every = 0, keep = null) {
    const pos = [], uv = [], idx = [], N = KT.N;
    for (let i = 0; i <= N; i++) {
      const p = KT.pts[i % N], v = every ? (i * KT.step) / every : 0;
      pos.push(p.x + p.nx * a, y, p.z + p.nz * a, p.x + p.nx * b, y, p.z + p.nz * b); uv.push(0, v, 1, v);
      if (i < N && (!keep || (keep(p.s) && keep(KT.pts[(i + 1) % N].s)))) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); sK.add(m); return m;
  }
  // something standing on the road s metres round and lat to the right, facing along it
  const onRoad = (obj, s, lat = 0, y = 0) => { const p = KT.at(s, lat); obj.position.set(p.x, y, p.z); obj.rotation.y = -Math.atan2(p.tz, p.tx); return obj; };
  function palm(x, z, s = 1) {
    const g = new THREE.Group(), trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 3.6, 7), M('#A47551')); trunk.position.y = 1.8; trunk.rotation.z = 0.12; g.add(trunk);
    for (let k = 0; k < 6; k++) { const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.4, 5), M('#5FB36A', { flatShading: true })); const a = k / 6 * Math.PI * 2; leaf.position.set(Math.cos(a) * 0.95 + 0.2, 3.7, Math.sin(a) * 0.95); leaf.rotation.set(Math.sin(a) * 1.25, 0, -Math.cos(a) * 1.25); g.add(leaf); }
    g.position.set(x, 0, z); g.scale.setScalar(s); sK.add(g); return g;
  }
  const LEAF = ['#E8742E', '#F2A33A', '#D9483B', '#F6C445', '#8DBB45', '#E05E6E', '#F08A3C'];
  const fallMats = new Map(), leafMat = (c) => { if (!fallMats.has(c)) fallMats.set(c, M(c, { roughness: 0.8 })); return fallMats.get(c); };
  const kBark = M('#7A5238', { roughness: 1 }), clouds = [], sways = [];
  // a round, fluffy tree: a trunk with a few branches and a crown of soft balls, one or two autumn colors
  function autumnTree(x, z, s = 1, k = 0) {
    const g = new THREE.Group(), main = LEAF[k % LEAF.length], other = LEAF[(k * 3 + 2) % LEAF.length];
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 2.2, 8), kBark); trunk.position.y = 1.1; g.add(trunk);
    for (const sd of [-1, 1]) { const br = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 1.1, 6), kBark); br.position.set(sd * 0.35, 1.9, 0); br.rotation.z = -sd * 0.7; g.add(br); }
    const crown = new THREE.Group(); crown.position.y = 2.7; g.add(crown);
    const balls = [[0, 0.4, 0, 1.15], [0.85, 0, 0.2, 0.85], [-0.8, 0.05, -0.15, 0.9], [0.2, -0.1, 0.8, 0.8], [-0.2, 0.05, -0.8, 0.8], [0.1, 1.15, 0.05, 0.75]];
    balls.forEach(([bx, by, bz, r], i) => { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), leafMat(i % 3 === 2 ? other : main)); b.position.set(bx, by, bz); crown.add(b); });
    const shadow = flat(new THREE.CircleGeometry(1.7, 20), new THREE.MeshBasicMaterial({ color: 0x3A4A20, transparent: true, opacity: 0.1, depthWrite: false }), 0.02); g.add(shadow);
    g.position.set(x, 0, z); g.rotation.y = k * 1.7; g.scale.setScalar(s); sK.add(g); sways.push({ crown, ph: x * 0.3 + z * 0.2 });
    return g;
  }
  function bush(x, z, k = 0) {
    const g = new THREE.Group(), green = leafMat('#6FA640'), flower = leafMat(['#FF9EC4', '#FFFFFF', '#F6C445', '#C9A8FF'][k % 4]);
    for (const [bx, bz, r] of [[0, 0, 0.55], [0.5, 0.15, 0.42], [-0.45, 0.1, 0.4]]) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), green); b.position.set(bx, r * 0.7, bz); g.add(b); }
    for (let i = 0; i < 9; i++) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 5), flower); const a = i * 2.4; f.position.set(Math.cos(a) * 0.5, 0.55 + (i % 3) * 0.15, Math.sin(a) * 0.35); g.add(f); }
    g.position.set(x, 0, z); sK.add(g); return g;
  }
  // a little street lamp: a dark post, a lantern with a warm glow, a pointed cap
  const kLampDark = M('#3B3446', { roughness: 0.7 }), kLampGlow = new THREE.MeshBasicMaterial({ color: toLinear('#FFE3A3') });
  function kLamp(x, z) {
    const g = new THREE.Group(), post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 2.8, 8), kLampDark); post.position.y = 1.4; g.add(post);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.34), kLampGlow); glow.position.y = 3.0; g.add(glow);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.36, 4), kLampDark); cap.position.y = 3.38; cap.rotation.y = Math.PI / 4; g.add(cap);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.2, 8), kLampDark); base.position.y = 0.1; g.add(base);
    g.position.set(x, 0, z); sK.add(g); return g;
  }
  // leaves: some lying on the lane, and some always drifting down through the picture
  const kLeafGeo = (() => { const sh = new THREE.Shape(); sh.moveTo(0, -0.22); sh.quadraticCurveTo(0.17, -0.02, 0, 0.22); sh.quadraticCurveTo(-0.17, -0.02, 0, -0.22); return new THREE.ShapeGeometry(sh, 4); })();
  const leafLook = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide });
  {
    const n = Math.round(KT.L * 0.9), lying = new THREE.InstancedMesh(kLeafGeo, leafLook, n), o = new THREE.Object3D(), col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const p = KT.at(Math.random() * KT.L, (Math.random() * 2 - 1) * (KT.HW + 0.3));
      o.position.set(p.x, 0.012 + (i % 5) * 0.002, p.z); o.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2); o.scale.setScalar(1.1 + Math.random() * 0.9); o.updateMatrix();
      lying.setMatrixAt(i, o.matrix); lying.setColorAt(i, col.set(LEAF[i % LEAF.length]).convertSRGBToLinear());
    }
    lying.frustumCulled = false; sK.add(lying);
  }
  const FALLING = 150, kFalling = new THREE.InstancedMesh(kLeafGeo, leafLook, FALLING), fallers = [];
  {
    const col = new THREE.Color();
    for (let i = 0; i < FALLING; i++) { fallers.push({ x: 0, y: -1, z: 0, vy: 0, spin: 0, ph: Math.random() * 7, s: 1 + Math.random() * 0.6 }); kFalling.setColorAt(i, col.set(LEAF[(i * 5) % LEAF.length]).convertSRGBToLinear()); }
    kFalling.frustumCulled = false; sK.add(kFalling);
  }
  const fo = new THREE.Object3D();
  function leavesTick(T, dt) {
    for (let i = 0; i < FALLING; i++) {
      const f = fallers[i];
      if (f.y <= 0.05) {   // (landed, or never started: off again from somewhere above the picture)
        Object.assign(f, { x: viewK.cx + (Math.random() * 2 - 1) * viewK.hw * 1.1, z: viewK.cz + (Math.random() * 2 - 1) * viewK.hd * 1.3, y: f.vy ? 10 + Math.random() * 4 : Math.random() * 14, vy: 0.9 + Math.random() * 0.8, spin: (Math.random() - 0.5) * 4 });
      }
      f.y -= f.vy * dt; f.x += (Math.sin(T * 1.3 + f.ph) * 0.6 + 0.5) * dt * 1.4; f.z += Math.cos(T * 1.1 + f.ph) * 0.5 * dt;
      fo.position.set(f.x, f.y, f.z); fo.rotation.set(Math.sin(T * 2 + f.ph) * 1.2, T * f.spin + f.ph, Math.cos(T * 1.7 + f.ph) * 0.9); fo.scale.setScalar(f.s * 1.5); fo.updateMatrix();
      kFalling.setMatrixAt(i, fo.matrix);
    }
    kFalling.instanceMatrix.needsUpdate = true;
    for (const t of sways) { t.crown.rotation.z = Math.sin(T * 1.1 + t.ph) * 0.025; t.crown.rotation.x = Math.cos(T * 0.9 + t.ph) * 0.02; }
    clouds.forEach((c, i) => { c.position.x += dt * (0.6 + i * 0.1); if (c.position.x > 130) c.position.x = -130; });
  }
  {
    // the sea: a ball, already round, so it isn't bent again
    const seaMat = M('#6CCBDB', { roughness: 0.3 }); seaMat.userData.noBend = true;
    const sea = new THREE.Mesh(new THREE.SphereGeometry(GR() - 0.7, 96, 64), seaMat); sea.position.copy(GC()); sK.add(sea);
    // and on the rest of the little planet, a few small islands with trees, so it's a world and not a puddle
    for (const [a, t, s] of [[0.4, 2.15, 1.3], [2.1, 2.3, 1], [3.6, 2.05, 1.2], [5.0, 2.4, 0.9], [1.2, 2.75, 1.1], [4.3, 2.8, 1.2]]) {
      const d = t * GR(), x = globeU.uGlobeC.value.x + Math.cos(a) * d, z = globeU.uGlobeC.value.y + Math.sin(a) * d;
      const isl = new THREE.Mesh(new THREE.CylinderGeometry(5 * s, 6 * s, 1, 20), M('#EFD8A6', { roughness: 1 })); isl.position.set(x, -0.6, z); sK.add(isl);
      const top = flat(new THREE.CircleGeometry(4.4 * s, 20), M('#7DB043', { roughness: 1 }), -0.08); top.position.set(x, -0.08, z); sK.add(top);
      autumnTree(x - 1.2 * s, z, 1.2 * s, Math.round(a * 3)); autumnTree(x + 1.6 * s, z + 1.2 * s, 0.9 * s, Math.round(a * 5) + 1);
    }
    const edge = KT.HW + KT.SAND, meadow = edge - 1.3;   // (grass most of the way out, then a strip of beach)
    ribbon(-edge - 1.6, edge + 1.6, -0.45, M('#D9C08C', { roughness: 1 }), 0, land);         // the wet sand at the water's edge
    ribbon(-edge, edge, -0.04, M('#EFD8A6', { roughness: 1 }), 0, land);                      // the beach
    // the grass: a painted lawn underneath, and thousands of blades on top of it
    const lawn = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#7DB043'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) {
        const x = Math.random() * w, y = Math.random() * h, l = 5 + Math.random() * 9, c = Math.random();
        g.strokeStyle = c < 0.45 ? 'rgba(66,112,34,.55)' : c < 0.8 ? 'rgba(150,196,78,.55)' : 'rgba(196,214,110,.5)'; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 3, y - l); g.stroke();
      }
    });
    lawn.repeat.set(3, 1);
    ribbon(-meadow, meadow, -0.03, new THREE.MeshStandardMaterial({ map: lawn, roughness: 1 }), 9, land);
    ribbon(-KT.HW - 0.45, KT.HW + 0.45, -0.012, M('#C9A06A', { roughness: 1 }), 0, land);    // the packed earth at the lane's edge
    // the lane: sandy bricks laid in staggered rows, with leaves fallen on them
    const road = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#CFAA7A'; g.fillRect(0, 0, w, h);                                        // (the grout)
      const cols = 5, rows = 7, bw = w / cols, bh = h / rows, tones = ['#F1D6AA', '#EBCD9C', '#F5DFB8', '#E7C794', '#EFD3A6'];
      for (let r = 0; r < rows; r++) for (let c = -1; c < cols; c++) {
        const x = (c + (r % 2) * 0.5) * bw, y = r * bh;
        g.fillStyle = tones[(r * 7 + c * 3 + 11) % tones.length]; g.beginPath(); g.roundRect(x + 2.4, y + 2.4, bw - 4.8, bh - 4.8, 5); g.fill();
        g.fillStyle = 'rgba(255,250,236,.45)'; g.fillRect(x + 5, y + 3.4, bw - 10, 3);           // (a light top edge)
        g.fillStyle = 'rgba(140,100,55,.14)'; g.fillRect(x + 5, y + bh - 6.4, bw - 10, 3);         // (and a soft shadow under)
      }
      for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,250,235' : '110,75,40'},${0.05 + Math.random() * 0.06})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    });
    ribbon(-KT.HW, KT.HW, 0, new THREE.MeshStandardMaterial({ map: road, roughness: 0.95 }), KT.HW * 2, land);
    // the bridges: wooden planks across the water, a rail either side, and posts down into the stream
    const planks = canvasTex(256, 64, (g, w, h) => {
      g.fillStyle = '#7A5238'; g.fillRect(0, 0, w, h);
      for (let x = 0, i = 0; x < w; x += 32, i++) { g.fillStyle = ['#B98456', '#C79464', '#AE7A4E', '#C08B5C'][i % 4]; g.fillRect(x + 1.5, 0, 29, h); g.fillStyle = 'rgba(80,50,30,.35)'; for (const y of [12, 52]) { g.beginPath(); g.arc(x + 16, y, 2.2, 0, 7); g.fill(); } }
      for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(90,55,30,${0.05 + Math.random() * 0.08})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 10, 1); }
    });
    planks.rotation = Math.PI / 2; planks.center.set(0.5, 0.5);
    const onB = (s) => KT.onBridge(s);
    ribbon(-KT.HW - 0.35, KT.HW + 0.35, 0.05, new THREE.MeshStandardMaterial({ map: planks, roughness: 0.9 }), 3, onB);
    ribbon(-KT.HW - 0.35, KT.HW + 0.35, -0.25, M('#5E3E2A', { roughness: 1 }), 0, onB);   // (its underside)
    const wood = M('#8A5C3C', { roughness: 0.9 }), railMat = M('#A06C45', { roughness: 0.8 }), bankRock = M('#A9A7B8', { roughness: 1, flatShading: true });
    for (const b of KT.bridges) for (const side of [-1, 1]) {
      let prev = null;
      for (let d = -b.half; d <= b.half + 0.01; d += b.half / 3) {
        const p = KT.at(b.s + d, side * (KT.HW + 0.2));
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.1, 0.22), wood); post.position.set(p.x, 0.55, p.z); sK.add(post);
        if (prev) { const len = Math.hypot(p.x - prev.x, p.z - prev.z), rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, 0.14), railMat); rail.position.set((p.x + prev.x) / 2, 1.0, (p.z + prev.z) / 2); rail.rotation.y = -Math.atan2(p.z - prev.z, p.x - prev.x); sK.add(rail); }
        prev = p;
      }
      for (const d of [-b.half * 0.4, b.half * 0.4]) { const p = KT.at(b.s + d, side * (KT.HW - 0.6)), leg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 1.4, 8), wood); leg.position.set(p.x, -0.75, p.z); sK.add(leg); }
      // rocks where the stream meets the banks
      for (const d of [-b.half - 0.6, b.half + 0.6]) for (const out of [KT.HW + 1.5, KT.HW + KT.SAND - 0.5]) { const p = KT.at(b.s + d, side * out), r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45 + Math.random() * 0.35, 0), bankRock); r.position.set(p.x, -0.2, p.z); r.scale.y = 0.7; r.rotation.set(d, out, side); sK.add(r); }
    }
    {
      // blades of grass, each a slim bent leaf, swaying in the wind: lighter at the tips, darker at the roots
      const bg = new THREE.BufferGeometry(), segs = 4, pos = [], nor = [], idx = [];
      for (let i = 0; i <= segs; i++) { const t = i / segs, hw = 0.07 * (1 - t) + 0.004, bend = t * t * 0.22; pos.push(-hw, t, bend, hw, t, bend); nor.push(0, 1, 0, 0, 1, 0); if (i < segs) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
      bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); bg.setIndex(idx);
      const bm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: THREE.DoubleSide });
      bm.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = grassU.uTime;
        sh.vertexShader = 'uniform float uTime;\nvarying float vH;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          vH = position.y;
          #ifdef USE_INSTANCING
            vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
          #else
            vec2 ip = vec2(0.0);
          #endif
          float sway = sin(uTime * 1.7 + ip.x * 0.31 + ip.y * 0.23) * 0.6 + sin(uTime * 3.1 + ip.x * 0.9 - ip.y * 0.7) * 0.25;
          transformed.z += sway * position.y * position.y * 0.16; transformed.x += sway * position.y * position.y * 0.06;`);
        sh.fragmentShader = 'varying float vH;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= mix(0.42, 1.12, vH);');
      };
      const spots = [], shades = ['#7FB33F', '#8DC04A', '#6FA437', '#9CC85A', '#A9C95C', '#78AE45'];
      for (let i = 0; i < KT.N; i++) for (const side of [-1, 1]) for (let k = 0; k < 15; k++) {
        const near = Math.random() < 0.45, lat = side * (near ? KT.HW + 0.1 + Math.random() * 0.9 : KT.HW + 0.6 + Math.random() * (meadow - KT.HW - 0.6)), s = (i + Math.random()) * KT.step;
        if (!KT.onBridge(s) && !KT.onBridge(s + 0.8) && !KT.onBridge(s - 0.8)) spots.push([KT.at(s, lat), near]);
      }
      // a meadow on the little island in the lagoon too
      for (let k = 0; k < 900; k++) { const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 3.4; spots.push([{ x: lake.x + Math.cos(a) * r, z: lake.z + Math.sin(a) * r }, false, -0.1]); }
      const grass = new THREE.InstancedMesh(bg, bm, spots.length), o = new THREE.Object3D(), col = new THREE.Color();
      spots.forEach(([p, near, y = 0], i) => {
        const hgt = (near ? 0.45 : 0.6) + Math.random() * 0.55;
        o.position.set(p.x, -0.03 + y, p.z); o.rotation.set(0, Math.random() * Math.PI * 2, 0); o.scale.set(1 + Math.random() * 0.6, hgt, 1); o.updateMatrix();
        grass.setMatrixAt(i, o.matrix); grass.setColorAt(i, col.set(shades[i % shades.length]).convertSRGBToLinear());
      });
      grass.instanceMatrix.needsUpdate = true; grass.frustumCulled = false; sK.add(grass);
    }
    // the start: a checkered line and an arch over the road
    const check = canvasTex(64, 16, (g, w, h) => { for (let y = 0; y < 2; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#1D1C2B' : '#FFFFFF'; g.fillRect(x * 8, y * 8, 8, 8); } }, false);
    check.magFilter = THREE.NearestFilter;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(1.4, KT.HW * 2), new THREE.MeshBasicMaterial({ map: check })); line.rotation.x = -Math.PI / 2; line.rotation.z = Math.PI / 2;
    const lineG = new THREE.Group(); lineG.add(line); line.position.y = 0.02; onRoad(lineG, 0); sK.add(lineG);
    const arch = new THREE.Group(), post = M('#FFFFFF', { roughness: 0.6 });
    for (const sd of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 4.6, 10), post); p.position.set(0, 2.3, sd * (KT.HW + 1.1)); arch.add(p); }
    const sign = canvasTex(512, 96, (g, w, h) => { g.fillStyle = '#FF7A59'; g.fillRect(0, 0, w, h); g.fillStyle = '#FFFFFF'; g.font = '700 54px Fredoka, Nunito, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ISLAND GRAND PRIX', w / 2, h / 2 + 3); }, false);
    const signMat = new THREE.MeshBasicMaterial({ map: sign });
    const banner = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.2, KT.HW * 2 + 2.6), [signMat, signMat, post, post, post, post]);
    banner.position.y = 4.6; arch.add(banner); onRoad(arch, -0.6); sK.add(arch);
    // boost pads: arrows that glow and run forward
    for (const p of KT.pads) {
      const tex = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#FFB22E'; g.fillRect(0, 0, w, h); g.strokeStyle = '#FFF4C2'; g.lineWidth = 9; g.lineJoin = 'round'; g.beginPath(); g.moveTo(10, 44); g.lineTo(32, 20); g.lineTo(54, 44); g.stroke(); });
      const mat = new THREE.MeshBasicMaterial({ map: tex }); tex.repeat.set(1, 2); padMats.push(tex);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.2), mat); m.rotation.x = -Math.PI / 2; m.rotation.z = -Math.PI / 2; m.position.y = 0.03;
      const g = new THREE.Group(); g.add(m); onRoad(g, p.s, p.lat); sK.add(g);
    }
    // gift bubbles
    for (const b of KT.bubbles) {
      const g = new THREE.Group(), p = KT.at(b.s, b.lat);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(1.05, 24, 16), new THREE.MeshStandardMaterial({ color: toLinear('#A8E4FF'), transparent: true, opacity: 0.38, roughness: 0.1, depthWrite: false }));
      const shine = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 })); shine.position.set(-0.4, 0.45, 0.55);
      const box = new THREE.Group(), gift = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.72, 0.85), M('#FF5FA2', { roughness: 0.5 }));
      const r1 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.76, 0.18), M('#FFE08A')), r2 = r1.clone(); r2.rotation.y = Math.PI / 2;
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.07, 6, 12), M('#FFE08A')); bow.position.y = 0.44;
      box.add(gift, r1, r2, bow); g.add(ball, shine, box); g.position.set(p.x, 1.05, p.z); sK.add(g);
      bubbleModels.push({ g, box, seed: Math.random() * 6 });
    }
    // trees turning for autumn along the lane, lamps beside it, bushes in flower
    const nearBridge = (s) => KT.bridges.some((b) => Math.abs(((s - b.s) % KT.L + KT.L * 1.5) % KT.L - KT.L / 2) < b.half + 6);
    for (let s = 6, k = 0; s < KT.L; s += 10, k++) {
      if (nearBridge(s + (k % 3) * 2)) continue;
      const side = k % 2 ? 1 : -1, p = KT.at(s + (k % 3) * 2, side * (KT.HW + 2.4 + (k % 4) * 0.7));
      autumnTree(p.x, p.z, 0.95 + (k % 3) * 0.2, k);
      if (k % 3 === 1) { const q = KT.at(s + 7, -side * (KT.HW + 1.1)); bush(q.x, q.z, k); }
    }
    for (let s = 3, k = 0; s < KT.L; s += 24, k++) { if (nearBridge(s)) continue; const p = KT.at(s, (k % 2 ? 1 : -1) * (KT.HW + 0.9)); kLamp(p.x, p.z); }
    const rock = M('#A9A7B8', { roughness: 1, flatShading: true }), open = (x, z, room) => Math.abs(KT.locate(x, z).lat) > KT.HW + KT.SAND + room;
    for (let i = 0; i < 14; i++) { const x = tbox.x0 - 10 + Math.random() * (tbox.x1 - tbox.x0 + 20), z = tbox.z0 - 10 + Math.random() * (tbox.z1 - tbox.z0 + 20), r = 0.9 + Math.random() * 1.1; if (!open(x, z, r + 2)) continue; const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), rock); m.position.set(x, -0.5, z); m.rotation.set(x, z, r); m.scale.y = 0.6; sK.add(m); }
    const isle = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 1, 24), M('#EBD9A8', { roughness: 1 })); isle.position.set(lake.x, -0.6, lake.z); sK.add(isle);
    const isleTop = flat(new THREE.CircleGeometry(3.7, 24), M('#7DB043', { roughness: 1 }), -0.09); isleTop.position.set(lake.x, -0.09, lake.z); sK.add(isleTop);
    autumnTree(lake.x - 0.5, lake.z - 0.4, 1.25, 2); autumnTree(lake.x + 1.4, lake.z + 1.2, 0.95, 4);
    // lily pads round the island
    for (let i = 0; i < 9; i++) { const a = i * 0.9 + 0.3, d = 6 + (i % 3) * 2.2, x = lake.x + Math.cos(a) * d, z = lake.z + Math.sin(a) * d; if (!open(x, z, 1)) continue; const pad = flat(new THREE.CircleGeometry(0.9, 16, 0.3, Math.PI * 2 - 0.6), M('#5FB36A'), -0.66); pad.position.set(x, -0.66, z); pad.rotation.z = a; sK.add(pad); }
    // a few clouds drifting over the water round the edge
    for (const [x, z, sc] of [[-92, -30, 3.2], [96, -26, 3.6], [-70, 46, 2.8], [80, 44, 3], [0, -70, 3.4], [-30, 70, 2.6]]) clouds.push(cloud(sK, x, 16, z, sc));
  }
  // A kart, built facing +x: a rounded tub in the driver's color, four fat wheels, a little spoiler.
  function makeKart(id) {
    const color = colorFor(id), paint = M(color, { roughness: 0.45, metalness: 0.05 }), dark = M('#2A2838', { roughness: 0.8 }), white = M('#FFFFFF', { roughness: 0.5 });
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const tub = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.42, 1.25), paint); tub.position.y = 0.48; body.add(tub);
    const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.42, 16, 1, false, 0, Math.PI), paint); nose.rotation.y = Math.PI / 2; nose.scale.set(1, 1, 0.75); nose.position.set(1.0, 0.48, 0); body.add(nose);
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 1.35), white); bumper.position.set(1.42, 0.36, 0); body.add(bumper);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.65, 0.9), dark); seat.position.set(-0.62, 0.86, 0); body.add(seat);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 1.45), paint); fin.position.set(-1.05, 1.12, 0); body.add(fin);
    for (const sd of [-1, 1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.4, 0.08), dark); st.position.set(-1.0, 0.9, sd * 0.5); body.add(st); }
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.1, 0.3), white); stripe.position.set(0, 0.7, 0); body.add(stripe);
    const wheels = [];
    for (const [x, z] of [[0.72, 0.72], [0.72, -0.72], [-0.7, 0.74], [-0.7, -0.74]]) {
      const w = new THREE.Group(), tyre = new THREE.Mesh(new THREE.CylinderGeometry(x > 0 ? 0.3 : 0.36, x > 0 ? 0.3 : 0.36, 0.34, 14), dark); tyre.rotation.x = Math.PI / 2;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.36, 10), white); hub.rotation.x = Math.PI / 2; w.add(tyre, hub);
      w.position.set(x, x > 0 ? 0.3 : 0.36, z); body.add(w); wheels.push(w);
    }
    const shadow = flat(new THREE.PlaneGeometry(2.6, 1.7), new THREE.MeshBasicMaterial({ color: 0x1E193C, transparent: true, opacity: 0.22, depthWrite: false }), 0.03); g.add(shadow);
    const shield = new THREE.Mesh(new THREE.SphereGeometry(1.75, 24, 16), new THREE.MeshStandardMaterial({ color: toLinear('#BDEBFF'), transparent: true, opacity: 0.32, roughness: 0.1, depthWrite: false })); shield.position.y = 1; shield.visible = false;
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.2, 10), new THREE.MeshBasicMaterial({ color: 0xFF9A3E, transparent: true, opacity: 0.85 })); flame.rotation.z = Math.PI / 2; flame.position.set(-1.65, 0.5, 0); flame.visible = false;
    const floatie = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.32, 10, 24), M('#FF7A59', { roughness: 0.5 })); floatie.rotation.x = Math.PI / 2; floatie.position.y = 0.55; floatie.visible = false;
    const balloon = new THREE.Group(), ball = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 12), M(color, { roughness: 0.3 })); ball.scale.y = 1.15; ball.position.y = 4.1;
    const str = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.6, 4), white); str.position.y = 2.6; balloon.add(ball, str); balloon.visible = false;
    body.add(shield, flame, floatie);
    g.add(balloon); sK.add(g);
    // the item it's holding (or rolling for), over its head
    const item = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false })); item.renderOrder = 11; item.visible = false; sK.add(item);
    const m = { g, body, wheels, shield, flame, floatie, balloon, item, itemKey: '', sparkT: 0, splashed: false };
    kartModels.set(id, m);
    return m;
  }
  const iconTex = new Map();
  function icon(ch) {
    if (!iconTex.has(ch)) iconTex.set(ch, canvasTex(96, 96, (g, w, h) => { g.fillStyle = 'rgba(255,255,255,.95)'; g.beginPath(); g.arc(w / 2, h / 2, 44, 0, 7); g.fill(); g.font = '56px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, w / 2, h / 2 + 3); }, false));
    return iconTex.get(ch);
  }
  function makeShot(sh) {
    let g;
    if (sh.kind === 'coconut') {
      g = new THREE.Group(); const nut = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 10), M('#7A4E2D', { roughness: 0.95 }));
      for (let i = 0; i < 3; i++) { const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), M('#3A2416')); const a = i * 2.1; eye.position.set(Math.cos(a) * 0.12, 0.42, Math.sin(a) * 0.12); nut.add(eye); }
      g.add(nut); g.userData.spin = nut;
    } else if (sh.kind === 'jelly') {
      g = new THREE.Group(); const blob = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: toLinear('#FF7EB6'), roughness: 0.15, clearcoat: 1, transparent: true, opacity: 0.88 }));
      blob.scale.y = 0.9; const cherry = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), M('#E8394B', { roughness: 0.3 })); cherry.position.y = 0.76;
      g.add(blob, cherry); g.userData.blob = blob;
    } else {
      g = new THREE.Group(); const white = M('#FFFFFF', { roughness: 0.6 }), grey = M('#A9A7B8');
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), white); body.scale.set(1.6, 0.8, 0.8); g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), white); head.position.set(0.6, 0.25, 0); g.add(head);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.36, 8), M('#FFB22E')); beak.rotation.z = -Math.PI / 2; beak.position.set(0.95, 0.22, 0); g.add(beak);
      const wings = [];
      for (const sd of [-1, 1]) { const w = new THREE.Group(), wing = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 1.1), grey); wing.position.z = sd * 0.55; w.add(wing); g.add(w); wings.push({ w, sd }); }
      g.userData.wings = wings;
    }
    sK.add(g);
    return g;
  }
  function kartSparks(m, k, T) {
    // drift sparks from the back wheels, in the color of how charged the boost is
    const tier = KART.CHARGE.filter((c) => k.charge >= c).length;
    m.sparkT -= 1;
    if (m.sparkT > 0) return; m.sparkT = 2;
    const c = Math.cos(k.h), s = Math.sin(k.h);
    for (const sd of [-1, 1]) {
      const x = k.x - c * 0.9 - s * sd * 0.75, z = k.z - s * 0.9 + c * sd * 0.75;
      bit(sK, new THREE.Mesh(new THREE.OctahedronGeometry(tier ? 0.16 : 0.1), new THREE.MeshBasicMaterial({ color: toLinear(SPARK[tier]), transparent: true, depthWrite: false })), { x, y: 0.2, z, vx: -c * 3 + (Math.random() - 0.5) * 3, vz: -s * 3 + (Math.random() - 0.5) * 3, vy: 1.5 + Math.random() * 2, g: 9, life: 0.35 });
    }
  }
  // karts and their buds are drawn a bit bigger than they bump (so they read across a room); name tags grow
  // with how far back the camera is
  const KSCALE = 1.3;
  function drawKart(game, T, dt, aside) {
    const tagKAll = clamp(camera.position.distanceTo(new THREE.Vector3(viewK.cx, 0, viewK.cz)) / 38, 1.2, 3.4);
    const K = KART, live = new Set();
    padMats.forEach((t) => { t.offset.y = -T * 1.6; });
    grassU.uTime.value = T; leavesTick(T, dt);
    bubbleModels.forEach((b, i) => {
      const st = game.bubbles[i], on = !st.wait, k = on ? 1 : Math.max(0, 1 - st.wait / 0.25) * 0;
      const target = on ? 1 : 0.001; b.g.scale.setScalar(lerp(b.g.scale.x, target, Math.min(1, dt * (on ? 6 : 30))));
      b.g.position.y = 1.05 + Math.sin(T * 2 + b.seed) * 0.15; b.box.rotation.y = T * 1.4 + b.seed; void k;
    });
    const ride = chaseId && game.karts?.get ? game.karts.get(chaseId) : null;
    for (const k of game.racers()) {
      live.add(k.id);
      const m = kartModels.get(k.id) || makeKart(k.id), p = piece(k.id, sK);
      // on a phone's own view: a kart just behind yours would fill the screen, so it isn't drawn; and name tags
      // are sized for how far away each kart is
      let tagK = tagKAll;
      if (ride && k !== ride) {
        const bx = k.x - ride.x, bz = k.z - ride.z, ahead = bx * Math.cos(chase.h) + bz * Math.sin(chase.h), d = Math.hypot(bx, bz);
        const hidden = ahead < 1.5 && d < 9; m.g.visible = !hidden; m.item.visible = false;
        if (hidden) { p.root.visible = p.stand.visible = p.tag.visible = false; continue; }
        tagK = clamp((d + 7) / 16, 0.55, 1.8);
      } else m.g.visible = true;
      let y = 0, yaw = -k.h, roll = 0;
      if (k.hop > 0) y += Math.sin((k.hop / 0.22) * Math.PI) * 0.35;
      if (k.drift) { yaw -= k.drift * 0.38; roll = k.drift * 0.08; }
      if (k.spinT > 0) yaw += (1 - k.spinT / K.SPIN) * Math.PI * 4;
      if (k.sinkT > 0) { const f = 1 - k.sinkT / K.SINK; y = -f * 1.6; roll = f * 0.6; if (!m.splashed) { m.splashed = true; splash(sK, k.x, k.z, -0.65); } } else m.splashed = false;
      const falling = k.floatT > 0;
      if (falling) { const f = k.floatT / K.FLOAT; y = f * f * 5 + Math.sin(T * 6) * 0.05; }
      m.g.position.set(k.x, y, k.z); m.body.rotation.set(roll, 0, k.boostT > 0 ? 0.05 : 0); m.g.rotation.y = yaw; m.g.scale.setScalar(KSCALE);
      m.wheels.forEach((w) => { w.children[0].rotation.y += k.v * dt * 2.6; });
      m.shield.visible = k.shieldT > 0; if (m.shield.visible) m.shield.scale.setScalar(1 + Math.sin(T * 8) * 0.03);
      m.flame.visible = k.boostT > 0 && k.sinkT <= 0; if (m.flame.visible) m.flame.scale.set(1, 0.8 + Math.random() * 0.5, 1);
      m.floatie.visible = falling; m.balloon.visible = falling; m.balloon.position.set(0, 0, 0);
      if (k.drift && k.sinkT <= 0) kartSparks(m, k, T);
      if (k.boostT > 0 && Math.random() < 0.5) puffK(k.x - Math.cos(k.h) * 1.5, k.z - Math.sin(k.h) * 1.5);
      // the bud in the seat, leaning into turns and facing the room
      p.root.visible = true; p.stand.visible = false; p.tag.visible = k.sinkT <= 0 && k.id !== chaseId;
      p.root.scale.setScalar(1.05 * KSCALE);
      const sx = k.x - Math.cos(k.h) * 0.26, sz = k.z - Math.sin(k.h) * 0.26, seatY = y + 0.62 * KSCALE;
      p.root.position.set(sx, seatY, sz); faceCamera(p, sx, sz);
      // a driver looks where it's going: straight ahead on a phone's own view (you see the backs of their heads, as
      // in any race), and turned halfway to the room on the TV, so faces still show
      { const fwd = Math.atan2(Math.cos(k.h), Math.sin(k.h)), toCam = p.root.rotation.y, d = Math.atan2(Math.sin(toCam - fwd), Math.cos(toCam - fwd));
        p.root.rotation.y = fwd + (ride ? 0 : d * 0.5); }
      p.root.rotation.z = clamp(-k.turn * 0.09, -0.3, 0.3) + (k.spinT > 0 ? Math.sin(T * 20) * 0.3 : 0);
      p.squash.scale.set(1, 1, 1);
      const tagY = seatY + p.height * 1.05 * KSCALE + 0.35 * tagK;
      p.tag.scale.set(p.tag.userData.w * tagK, 0.52 * tagK, 1); p.tag.position.set(sx, tagY, sz);
      p.happy = (game.phase === 'done' && game.champs?.includes(k.id)) || k.boostT > 0 || k.fin != null; p.sleepy = k.spinT > 0;
      drawFace(p, T);
      // the item over its head
      const show = k.roll ? 'roll' : k.item || '';
      m.item.visible = !!show && k.sinkT <= 0;
      if (show) {
        const ch = show === 'roll' ? ['☕', '🥥', '🍮', '🫧', '🐦'][Math.floor(T * 12) % 5] : KART_ITEMS[show]?.icon || '?';
        if (m.itemKey !== ch) { m.itemKey = ch; m.item.material.map = icon(ch); m.item.material.needsUpdate = true; }
        m.item.scale.setScalar(0.95 * tagK); m.item.position.set(sx + (p.tag.userData.w / 2 + 0.6) * tagK, tagY, sz);
      }
    }
    for (const [id, m] of kartModels) if (!live.has(id)) { sK.remove(m.g); sK.remove(m.item); kartModels.delete(id); }
    showOnly(sK, live);
    // things in flight
    const shots = new Set(game.shots);
    for (const sh of game.shots) {
      let g = shotModels.get(sh); if (!g) { g = makeShot(sh); shotModels.set(sh, g); }
      if (sh.kind === 'coconut') { g.position.set(sh.x, 0.45, sh.z); g.userData.spin.rotation.z -= dt * 14; const p = KT.at(sh.s); g.rotation.y = -Math.atan2(p.tz, p.tx); }
      else if (sh.kind === 'jelly') { g.position.set(sh.x, 0.02, sh.z); const w = 1 + Math.sin(T * 9 + sh.x) * 0.06; g.userData.blob.scale.set(w, 0.9 / w, w); }
      else { const f = sh.f || 0; g.position.set(sh.x, 3 + Math.sin(f * Math.PI) * 3 - f * 2, sh.z); g.userData.wings.forEach(({ w, sd }) => { w.rotation.x = sd * Math.sin(T * 18) * 0.6; }); const tk = game.karts.get(sh.target); if (tk) g.rotation.y = -Math.atan2(tk.z - sh.fz, tk.x - sh.fx); }
    }
    for (const [sh, g] of shotModels) if (!shots.has(sh)) { sK.remove(g); shotModels.delete(sh); }
    // the camera
    globeScene(sK);
    const me = chaseId && game.karts?.get ? game.karts.get(chaseId) : null;
    if (me) {
      // a phone: riding just behind its own kart, low, so the road runs ahead over the curve of the planet
      lens(58);
      chase.h = chase.ready ? chase.h + Math.atan2(Math.sin(me.h - chase.h), Math.cos(me.h - chase.h)) * Math.min(1, dt * 4.5) : me.h; chase.ready = true;
      const fx = Math.cos(chase.h), fz = Math.sin(chase.h), f = frameAt(me.x, me.z), ahead = bendP(me.x + fx * 1.5, 0, me.z + fz * 1.5).sub(f.o).normalize();
      const pos = f.o.clone().addScaledVector(ahead, -7.2).addScaledVector(f.up, 3.3), look = f.o.clone().addScaledVector(ahead, 5).addScaledVector(f.up, 1.1);
      camera.up.copy(f.up); camera.position.copy(chase.at ? chase.at.lerp(pos, Math.min(1, dt * 10)) : pos); chase.at = camera.position.clone(); camera.lookAt(look);
      camera.clearViewOffset();
      Object.assign(viewK, { cx: me.x + fx * 8, cz: me.z + fz * 8, hw: 18, hd: 18, ready: true });
    } else {
      // the TV: the whole little planet while waiting, turning slowly; in a race it leans in on the pack, the curve of
      // the world showing round it, and pulls back as the pack spreads out
      lens(32);
      const all = game.racers().filter((k) => k.sinkT <= 0), racing = game.phase === 'play' && all.length;
      let want;
      if (racing) {
        let bx0 = Math.min(...all.map((k) => k.x)) - 12, bx1 = Math.max(...all.map((k) => k.x)) + 12, bz0 = Math.min(...all.map((k) => k.z)) - 9, bz1 = Math.max(...all.map((k) => k.z)) + 9;
        const minW = 30, minD = 17, cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2;
        if (bx1 - bx0 < minW * 2) { bx0 = cx - minW; bx1 = cx + minW; }
        if (bz1 - bz0 < minD * 2) { bz0 = cz - minD; bz1 = cz + minD; }
        want = { cx: (bx0 + bx1) / 2, cz: (bz0 + bz1) / 2, hw: (bx1 - bx0) / 2, hd: (bz1 - bz0) / 2, globe: 0 };
      } else want = { cx: globeU.uGlobeC.value.x, cz: globeU.uGlobeC.value.y, hw: GR(), hd: GR(), globe: 1 };
      const ease = viewK.ready ? Math.min(1, dt * 1.2) : 1; viewK.ready = true; if (viewK.globe == null) viewK.globe = want.globe;
      for (const key of ['cx', 'cz', 'hw', 'hd', 'globe']) viewK[key] += (want[key] - viewK[key]) * ease;
      const pitch = 1.0, f = frameAt(viewK.cx, viewK.cz);
      // close in: over the pack, looking down at it, the planet's own up as the camera's up
      const d = fitDist(viewK.hw + 2, viewK.hd * Math.sin(pitch) + 2) * (1 + aside * 0.85);
      const near = f.o.clone().addScaledVector(f.up, Math.sin(pitch) * d).addScaledVector(f.ez, Math.cos(pitch) * d), nearUp = f.up.clone();
      // far out: the whole planet, turning, seen a little from above
      const spin = T * 0.06, el = 0.95, gd = fitDist(GR() * 1.32, GR() * 1.32) * (1 + aside * 0.85);
      const far = GC().add(new THREE.Vector3(Math.sin(spin) * Math.cos(el), Math.sin(el), Math.cos(spin) * Math.cos(el)).multiplyScalar(gd));
      const g = clamp(viewK.globe, 0, 1), k = g * g * (3 - 2 * g);
      camera.position.copy(near).lerp(far, k); camera.up.copy(nearUp).lerp(new THREE.Vector3(0, 1, 0), k).normalize();
      camera.lookAt(f.o.clone().lerp(GC(), k));
      camera.setViewOffset(W, H, -W * 0.18 * aside, H * 0.02 * aside, W, H);
    }
    camFlat = unbendP(camera.position, camFlat || new THREE.Vector3());
    camera.updateMatrixWorld(); globeU.uGlobeView.value.copy(camera.matrixWorldInverse);
    return sK;
  }
  function puffK(x, z) { bit(sK, new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), puffMat()), { x, y: 0.5, z, vy: 0.8, life: 0.4, grow: 1.4 }); }
  function popK(x, z, color = '#BDEBFF') { for (let i = 0; i < 10; i++) { const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 3; bit(sK, new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 5), new THREE.MeshBasicMaterial({ color: toLinear(color), transparent: true, depthWrite: false })), { x, y: 1, z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 2 + Math.random() * 3, g: 10, life: 0.5 }); } }

  /* ============================== Acorn Heist: an autumn meadow in the sky at sunset, one great tree, three baskets ============================== */
  const sH = newScene(sky('#5B4B9E', '#FF9A6E', '#FFD9A0'));
  const HR = HEIST.R, AUTUMN = ['#E4572E', '#F2A541', '#C8362B', '#F7C948', '#D9772B', '#A63D2F'];
  const hz = { landed: [], acorns: [], baskets: [], piles: [], cones: new Map(), roots: new Map(), stars: new Map(), held: new Map(), floaters: [], leaves: [], fall: [], shakeT: 0, camShake: 0, face: { mood: 'sleep', until: 0, look: { x: 0, y: 0 }, key: '' }, treeId: null, T: 0 };
  {
    // sunset light: low, warm, from the west, with a little violet filling in the shade
    for (const l of sH.children) { if (l.isHemisphereLight) { l.color.set(0xFFD9B0); l.groundColor.set(0xA8705E); l.intensity = 0.78; } else if (l.isDirectionalLight) { l.color.set(0xFFB56B); l.intensity = 0.7; l.position.set(-16, 9, 8); } }
    const fill = new THREE.DirectionalLight(0x9A86FF, 0.28); fill.position.set(14, 6, -6); sH.add(fill);
    // the meadow: dry gold grass, worn paths from the tree out to each basket, fallen leaves everywhere
    const SZ = 1024, span = (HR + 0.6) * 2;
    const tex = canvasTex(SZ, SZ, (g) => {
      const px = (x) => (x / span + 0.5) * SZ;
      g.fillStyle = '#E6C873'; g.fillRect(0, 0, SZ, SZ);
      let s = 3; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 300; i++) { const x = r() * SZ, y = r() * SZ, rr = 20 + r() * 80; const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, ['rgba(244,214,128,.55)', 'rgba(196,196,104,.4)', 'rgba(236,180,104,.35)'][i % 3]); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
      // long evening light across it
      const ev = g.createLinearGradient(0, 0, SZ, SZ * 0.4); ev.addColorStop(0, 'rgba(255,226,160,.3)'); ev.addColorStop(1, 'rgba(150,90,130,.14)'); g.fillStyle = ev; g.fillRect(0, 0, SZ, SZ);
      // the paths
      g.lineCap = 'round';
      for (const b of heistBaskets()) {
        for (const [w, c] of [[64, 'rgba(176,128,84,.4)'], [38, 'rgba(206,160,110,.75)']]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(px(0), px(0)); const mx = b.x * 0.5 + b.y * 0.08, my = b.y * 0.5 - b.x * 0.08; g.quadraticCurveTo(px(mx), px(my), px(b.x), px(b.y)); g.stroke(); }
      }
      // the bare earth under the crown, where the acorns lie
      const c = px(0), cr = HEIST.CANOPY / span * SZ * 1.15, gr = g.createRadialGradient(c, c, cr * 0.2, c, c, cr);
      gr.addColorStop(0, 'rgba(250,232,188,.9)'); gr.addColorStop(0.75, 'rgba(246,224,170,.6)'); gr.addColorStop(1, 'rgba(246,224,170,0)'); g.fillStyle = gr; g.beginPath(); g.arc(c, c, cr, 0, Math.PI * 2); g.fill();
      // fallen leaves, thicker near the tree
      for (let i = 0; i < 560; i++) {
        const a = r() * Math.PI * 2, d = (i < 120 ? 0.36 + r() * 0.3 : 0.36 + Math.sqrt(r()) * 0.64) * (HR + 0.3), x = px(Math.cos(a) * d), y = px(Math.sin(a) * d), w = 4 + r() * 5;
        g.save(); g.translate(x, y); g.rotate(r() * Math.PI); g.globalAlpha = 0.55 + r() * 0.3; g.fillStyle = AUTUMN[Math.floor(r() * AUTUMN.length)];
        g.beginPath(); g.ellipse(0, 0, w, w * 0.5, 0, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(90,40,20,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-w, 0); g.lineTo(w, 0); g.stroke(); g.restore();
      }
    }, false);
    const top = flat(new THREE.CircleGeometry(HR + 0.6, 96), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }), 0); sH.add(top);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(HR + 0.6, HR + 0.35, 0.9, 96, 1, true), M('#B58A4A')); rim.position.y = -0.45; sH.add(rim);
    const under = new THREE.Mesh(new THREE.ConeGeometry(HR + 0.35, 10, 24, 4), M('#8E5A48', { flatShading: true })); under.rotation.x = Math.PI; under.position.y = -5.9; sH.add(under);
    // a hedge in autumn colors round the edge, with pumpkins tucked in
    const bushes = [M('#D9642B'), M('#E8A33C'), M('#B8432F'), M('#F0C24A')], pumpkin = M('#F08A24', { roughness: 0.6 }), stalk = M('#5C7A3A');
    for (let i = 0; i < 64; i++) {
      const a = i / 64 * Math.PI * 2, b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62 + (i % 3) * 0.12, 1), bushes[(i * 7) % 4]);
      b.position.set(Math.cos(a) * (HR + 0.2), 0.35, Math.sin(a) * (HR + 0.2)); b.scale.y = 0.85; sH.add(b);
      if (i % 6 === 2) {
        const p = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 8), pumpkin); p.scale.set(1, 0.74, 1); p.position.set(Math.cos(a) * (HR - 0.75), 0.3, Math.sin(a) * (HR - 0.75)); sH.add(p);
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.2, 5), stalk); st.position.set(p.position.x, 0.66, p.position.z); sH.add(st);
      }
    }
    // a sea of clouds far below and a few up high, lit pink
    const pink = (c, hex) => c.traverse((o) => { if (o.material) { o.material.color.copy(toLinear(hex)); } });
    for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2 + 0.2, d = HR + 10 + (i % 4) * 6; pink(cloud(sH, Math.cos(a) * d, -9 - (i % 3) * 2, Math.sin(a) * d - 8, 4 + (i % 3) * 1.5), i % 2 ? '#FFC9B8' : '#FFB3A0'); }
    pink(cloud(sH, -24, 14, -50, 5), '#FFD0B8'); pink(cloud(sH, 26, 17, -60, 6), '#FFC2B0');
  }
  // shared bits for acorns (and golden ones)
  const nutGeo = new THREE.SphereGeometry(0.22, 14, 10), capGeo = new THREE.SphereGeometry(0.24, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), stemGeo = new THREE.CylinderGeometry(0.03, 0.035, 0.12, 5);
  const nutMat = new THREE.MeshPhysicalMaterial({ color: toLinear('#C98B45'), roughness: 0.4, clearcoat: 0.6 }), capMat = M('#6B4A2E', { roughness: 1 });
  const goldMat = new THREE.MeshStandardMaterial({ color: toLinear('#FFD23F'), emissive: toLinear('#FFA800'), emissiveIntensity: 0.85, roughness: 0.25, metalness: 0.3 }), goldCap = new THREE.MeshStandardMaterial({ color: toLinear('#F2A100'), emissive: toLinear('#C97800'), emissiveIntensity: 0.5, roughness: 0.4 });
  function acornMesh(s = 1.7, gold = false) {
    const g = new THREE.Group(), nut = new THREE.Mesh(nutGeo, gold ? goldMat : nutMat), cap = new THREE.Mesh(capGeo, gold ? goldCap : capMat), stem = new THREE.Mesh(stemGeo, gold ? goldCap : capMat);
    nut.scale.set(1, 1.22, 1); nut.position.y = 0.27; cap.position.y = 0.36; cap.scale.set(1, 0.62, 1); stem.position.y = 0.51; stem.rotation.z = 0.3;
    g.add(nut, cap, stem); g.scale.setScalar(gold ? s * 1.25 : s); return g;
  }
  // the tree, in its autumn colors
  const tree = new THREE.Group(); tree.scale.setScalar(1.12); sH.add(tree);
  const leafMats = [M('#E4572E', { transparent: true }), M('#F2A541', { transparent: true }), M('#C8362B', { transparent: true })];
  // little lanterns strung through the crown, lit in the tree player's color
  const blossomMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xFFE9B0, emissiveIntensity: 0.9, roughness: 0.4, transparent: true });
  const crown = new THREE.Group(), blossoms = [];
  let faceTex = null, faceG = null, trunkFace = null;
  {
    const barkTex = canvasTex(256, 256, (g) => {
      g.fillStyle = '#7A4E34'; g.fillRect(0, 0, 256, 256);
      let s = 9; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 40; i++) { const x = r() * 256, w = 3 + r() * 6; g.fillStyle = r() < 0.5 ? 'rgba(74,44,28,.55)' : 'rgba(190,120,76,.3)'; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + (r() - 0.5) * 30, 90, x + (r() - 0.5) * 30, 170, x + (r() - 0.5) * 12, 256); g.lineWidth = w; g.strokeStyle = g.fillStyle; g.stroke(); }
    });
    barkTex.repeat.set(3, 1);
    const bark = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 1 });
    hz.bark = bark;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 1.32, 7.4, 22, 6), bark); trunk.position.y = 3.7; tree.add(trunk);
    const up = new THREE.Vector3(0, 1, 0);
    const log = (a, b, r0, r1) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), 10), bark); o.position.copy(a).add(b).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize()); tree.add(o); };
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.35; log(new THREE.Vector3(Math.cos(a) * 1.0, 0.9, Math.sin(a) * 1.0), new THREE.Vector3(Math.cos(a) * 2.2, -0.15, Math.sin(a) * 2.2), 0.5, 0.14); }
    for (const [a, y] of [[0.6, 6.2], [2.6, 6.5], [4.4, 6.0], [1.6, 5.4]]) log(new THREE.Vector3(0, y, 0), new THREE.Vector3(Math.cos(a) * 2.4, y + 1.8, Math.sin(a) * 2.4), 0.4, 0.18);
    // the face: drawn on a strip of the trunk that faces the camera
    const fc = document.createElement('canvas'); fc.width = 512; fc.height = 320; faceG = fc.getContext('2d');
    faceTex = new THREE.CanvasTexture(fc); faceTex.encoding = THREE.sRGBEncoding;
    const y0 = 0.95, y1 = 4.25, rAt = (y) => 1.32 - (y / 7.4) * 0.5 + 0.025;
    trunkFace = new THREE.Mesh(new THREE.CylinderGeometry(rAt(y1), rAt(y0), y1 - y0, 24, 1, true, -1.15, 2.3), new THREE.MeshStandardMaterial({ map: faceTex, transparent: true, depthWrite: false, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
    trunkFace.position.y = (y0 + y1) / 2; tree.add(trunkFace);
    // the crown: big soft puffs, see-through while a round is on so you can see the acorns under it
    for (const [x, y, z, r, k] of [[0, 0.7, 0, 3.0, 0], [2.3, 0, 0.5, 2.3, 1], [-2.3, 0.1, 0.3, 2.4, 2], [0.4, 0.2, 2.1, 2.2, 1], [-0.5, 0.35, -2.2, 2.3, 0], [1.5, 1.3, -1.3, 2.0, 2], [-1.4, 1.5, 1.3, 1.9, 1], [0, 2.1, 0, 1.9, 0]]) {
      const p = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), leafMats[k]); p.position.set(x, y, z); p.scale.y = 0.82; crown.add(p);
    }
    let s = 21; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 40; i++) {
      const a = r() * Math.PI * 2, e = r() * 1.1, rr = 3.05 + r() * 0.45, b = new THREE.Mesh(new THREE.SphereGeometry(0.15 + r() * 0.05, 8, 6), blossomMat);
      b.position.set(Math.cos(a) * Math.cos(e) * rr, 0.7 + Math.sin(e) * rr * 0.82, Math.sin(a) * Math.cos(e) * rr); crown.add(b); blossoms.push(b);
    }
    // a few acorns still hanging in the crown
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.3, h = acornMesh(1.2); h.position.set(Math.cos(a) * 2.6, -2.05, Math.sin(a) * 2.6); crown.add(h); }
    crown.position.y = 8.9; tree.add(crown);
  }
  function drawTreeFace(face, eyes, T, look) {
    const g = faceG, W2 = 512, H2 = 320, cx = W2 / 2, cy = 120, m = face.mood;
    const blink = m === 'sleep' ? 1 : (T % 4.2 < 0.13 ? Math.sin(T % 4.2 / 0.13 * Math.PI) : 0);
    const key = [m, blink.toFixed(1), eyes, look.x.toFixed(1), look.y.toFixed(1)].join();
    if (key === face.key) return; face.key = key;
    g.clearRect(0, 0, W2, H2);
    const ink = '#2B1A10', laughing = m === 'laugh' || m === 'win' || m === 'tickle';
    // eyes: the tree player's own eye style, glaring while aiming, squeezed shut laughing
    const mood = m === 'aim' ? 'angry' : m === 'lose' ? 'dizzy' : null;
    drawEyeStyle(g, eyes || 'classic', cx, cy, 52, blink, laughing, ink, look, mood);
    if (m === 'aim') {   // brows down
      g.strokeStyle = ink; g.lineWidth = 12; g.lineCap = 'round';
      g.beginPath(); g.moveTo(cx - 105, cy - 62); g.lineTo(cx - 30, cy - 40); g.stroke(); g.beginPath(); g.moveTo(cx + 105, cy - 62); g.lineTo(cx + 30, cy - 40); g.stroke();
    }
    if (laughing) { g.fillStyle = 'rgba(255,120,150,.45)'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * 120, cy + 52, 34, 20, 0, 0, Math.PI * 2); g.fill(); } }
    if (m === 'tickle') { g.fillStyle = '#8FD3FF'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * 150, cy + 6, 10, 18, s * 0.5, 0, Math.PI * 2); g.fill(); } }   // tears of laughter
    // the mouth
    g.fillStyle = ink; g.strokeStyle = ink; g.lineWidth = 11; g.lineCap = 'round';
    const my = 238;
    if (laughing) { g.beginPath(); g.moveTo(cx - 70, my - 18); g.quadraticCurveTo(cx, my + 70, cx + 70, my - 18); g.closePath(); g.fill(); g.fillStyle = '#E86A6A'; g.beginPath(); g.ellipse(cx, my + 22, 30, 14, 0, 0, Math.PI * 2); g.fill(); }
    else if (m === 'shock' || m === 'lose') { g.beginPath(); g.ellipse(cx, my, 26, 36, 0, 0, Math.PI * 2); g.fill(); }
    else if (m === 'sleep') { g.beginPath(); g.ellipse(cx, my, 16, 12, 0, 0, Math.PI * 2); g.fill(); }
    else if (m === 'aim') { g.beginPath(); g.moveTo(cx - 52, my + 6); g.quadraticCurveTo(cx, my - 14, cx + 52, my + 6); g.stroke(); }
    else { g.beginPath(); g.moveTo(cx - 55, my - 10); g.quadraticCurveTo(cx, my + 32, cx + 55, my - 10); g.stroke(); }
    faceTex.needsUpdate = true;
  }
  // the baskets, each with a lantern on a crook beside it
  const weave = canvasTex(256, 64, (g) => {
    g.fillStyle = '#C8955A'; g.fillRect(0, 0, 256, 64);
    for (let y = 0; y < 64; y += 16) for (let x = 0; x < 256; x += 32) { g.fillStyle = ((x + y) / 16) % 2 ? '#B07A43' : '#DDAA6C'; g.beginPath(); g.roundRect(x + 2 + ((y / 16) % 2) * 16, y + 2, 26, 12, 6); g.fill(); }
  });
  weave.repeat.set(4, 1);
  const lampMat = new THREE.MeshStandardMaterial({ color: toLinear('#FFE9A8'), emissive: toLinear('#FFB94A'), emissiveIntensity: 1.2, roughness: 0.3 });
  for (const b of heistBaskets()) {
    const g = new THREE.Group(), wm = new THREE.MeshStandardMaterial({ map: weave, roughness: 0.95, side: THREE.DoubleSide });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.9, 1.0, 24, 1, true), wm); body.position.y = 0.5; g.add(body);
    const floor = flat(new THREE.CircleGeometry(0.9, 24), M('#9A6A3A'), 0.06); g.add(floor);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.09, 8, 32), M('#9A6A3A')); lip.rotation.x = Math.PI / 2; lip.position.y = 1.0; g.add(lip);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.07, 8, 24, Math.PI), M('#9A6A3A')); handle.position.y = 1.0; g.add(handle);
    const ribbon = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.06, 6, 32), M('#E8394B')); ribbon.rotation.x = Math.PI / 2; ribbon.position.y = 0.72; g.add(ribbon);
    const pile = new THREE.Group(); g.add(pile);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.6, 6), M('#5A3A28')); post.position.set(1.7, 1.3, 0); g.add(post);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 6), M('#5A3A28')); arm.rotation.z = Math.PI / 2; arm.position.set(1.42, 2.55, 0); g.add(arm);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), lampMat); lamp.position.set(1.16, 2.25, 0); g.add(lamp);
    const glow = new THREE.PointLight(0xFFB45A, 0.9, 7, 2); glow.position.set(1.16, 2.2, 0); g.add(glow);
    g.position.set(b.x, 0, b.y); g.rotation.y = Math.atan2(b.x, b.y); g.scale.setScalar(1.25); sH.add(g);
    hz.baskets.push({ g, pile, n: 0, jiggle: 0, glow });
  }
  // a basket's pile: acorns heaped up inside, more as it fills
  function fillPile(k, n) {
    const B = hz.baskets[k]; if (B.n === n) return;
    while (B.pile.children.length) B.pile.remove(B.pile.children[0]);
    const show = Math.min(n, 24);
    for (let i = 0; i < show; i++) { const layer = Math.floor(i / 8), a = i * 2.4 + layer, r = layer < 2 ? 0.55 - layer * 0.18 : 0.1, m = acornMesh(1.05); m.position.set(Math.cos(a) * r, 0.25 + layer * 0.26 + (n > 24 ? 0.1 : 0), Math.sin(a) * r); m.rotation.set(a, a * 2, a * 0.5); B.pile.add(m); }
    B.n = n;
  }
  // leaf piles to dive into
  const pileMats = AUTUMN.slice(0, 5).map((c) => M(c, { flatShading: true }));
  for (const pl of heistPiles()) {
    const g = new THREE.Group(); let s = 5 + hz.piles.length; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 11; i++) { const a = r() * Math.PI * 2, d = i === 0 ? 0 : 0.35 + r() * 0.85, m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62 + r() * 0.34, 0), pileMats[i % 5]); m.position.set(Math.cos(a) * d, 0.3 + (1 - d) * 0.5, Math.sin(a) * d); m.rotation.set(r() * 3, r() * 3, r() * 3); m.scale.y = 0.72; g.add(m); }
    g.position.set(pl.x, 0, pl.y); sH.add(g); hz.piles.push({ g, k: 1, jig: 0 });
  }
  // leaves drifting down all the time (more in the frenzy, sideways in a gust)
  const leafGeo = new THREE.PlaneGeometry(0.34, 0.2), leafFall = AUTUMN.map((c) => new THREE.MeshBasicMaterial({ color: toLinear(c), side: THREE.DoubleSide, transparent: true, depthWrite: false }));
  for (let i = 0; i < 90; i++) {
    const m = new THREE.Mesh(leafGeo, leafFall[i % leafFall.length]), a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * (HR + 3);
    m.position.set(Math.cos(a) * d, Math.random() * 14, Math.sin(a) * d); sH.add(m);
    hz.fall.push({ m, v: 0.9 + Math.random() * 1.1, sw: Math.random() * 6, spin: (Math.random() - 0.5) * 5, extra: i >= 34 });
  }
  // the tree's aim: a ring on the ground in its player's color, and the pinecones it drops
  const aimRing = new THREE.Group(), aimMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false });
  { const white = new THREE.MeshBasicMaterial({ color: 0xffffff, depthWrite: false }), dark = new THREE.MeshBasicMaterial({ color: 0x1D1C2B, transparent: true, opacity: 0.3, depthWrite: false });
    const shade = new THREE.Mesh(new THREE.CircleGeometry(1.3, 40), dark); shade.rotation.x = -Math.PI / 2; aimRing.add(shade);
    const outer = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.42, 48), white); outer.rotation.x = -Math.PI / 2; outer.position.y = 0.01; aimRing.add(outer);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.19, 1.38, 48), aimMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; aimRing.add(ring);
    for (let i = 0; i < 4; i++) { const t = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.6), white); t.rotation.x = -Math.PI / 2; t.rotation.z = i * Math.PI / 2; t.position.set(Math.cos(i * Math.PI / 2) * 0.7, 0.02, Math.sin(i * Math.PI / 2) * 0.7); aimRing.add(t); }
    aimRing.position.y = 0.06; sH.add(aimRing); }
  const coneMat = M('#7A4E2D', { flatShading: true, roughness: 1 });
  function pineconeMesh(big) { const g = new THREE.Group(); for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.42 - i * 0.08, 0.36, 8), coneMat); c.position.y = -0.2 + i * 0.2; c.rotation.x = Math.PI; g.add(c); } g.scale.setScalar(big ? 2.7 : 1.2); g.userData.s = big ? 2.7 : 1.2; return g; }
  // a ring of roots: a crack in the ground first, then up they come
  function rootMesh() {
    const g = new THREE.Group(), spikes = new THREE.Group(), R = HEIST.ROOT_R * 0.8;
    const crack = flat(new THREE.RingGeometry(R - 0.28, R + 0.28, 40), new THREE.MeshBasicMaterial({ color: toLinear('#3A2418'), transparent: true, depthWrite: false }), 0.05); g.add(crack);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2, h = 1.5 + (i % 3) * 0.45, sp = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.3, h, 6), hz.bark);
      sp.position.set(Math.cos(a) * R, h / 2 - 0.1, Math.sin(a) * R); sp.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35); spikes.add(sp);
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.22, 7, 6), hz.bark); knot.position.set(Math.cos(a + 0.35) * R, 0.12, Math.sin(a + 0.35) * R); spikes.add(knot);
    }
    spikes.scale.y = 0.01; g.add(spikes); return { g, spikes, crack };
  }
  // the squirrel
  const squirrel = new THREE.Group();
  { const fur = M('#B5652B', { roughness: 0.9 }), pale = M('#F2D2A8'), dark = new THREE.MeshBasicMaterial({ color: 0x1D1C2B });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), fur); body.scale.set(0.85, 0.9, 1.15); body.position.y = 0.45; squirrel.add(body);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), pale); belly.position.set(0, 0.4, 0.25); squirrel.add(belly);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), fur); head.position.set(0, 0.82, 0.42); squirrel.add(head);
    for (const s of [-1, 1]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.2, 6), fur); ear.position.set(s * 0.17, 1.1, 0.38); squirrel.add(ear); const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), dark); eye.position.set(s * 0.13, 0.88, 0.68); squirrel.add(eye); }
    const tail = new THREE.Group(); for (const [y, z, r] of [[0.35, -0.5, 0.26], [0.7, -0.72, 0.32], [1.1, -0.66, 0.34], [1.4, -0.45, 0.28]]) { const t = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), fur); t.position.set(0, y, z); tail.add(t); } squirrel.add(tail); squirrel.userData.tail = tail;
    const loot = acornMesh(1.1); loot.position.set(0, 0.5, 0.75); squirrel.add(loot); squirrel.userData.loot = loot;
    squirrel.scale.setScalar(1.75); squirrel.visible = false; sH.add(squirrel); }
  // a shaft of light over a golden acorn, so nobody misses it
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.2, 9, 14, 1, true), new THREE.MeshBasicMaterial({ color: toLinear('#FFE27A'), transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide })); beam.visible = false; sH.add(beam);
  // words that pop up and float away (BONK!, +1)
  function floater(text, x, y, z, color = '#FFE08A', size = 1) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), fs = 96;
    g.font = `700 ${fs}px Fredoka, Nunito, ui-rounded, system-ui, sans-serif`; const w = Math.ceil(g.measureText(text).width) + 40; c.width = w; c.height = fs * 1.4;
    g.font = `700 ${fs}px Fredoka, Nunito, ui-rounded, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = 16; g.strokeStyle = '#1D1C2B'; g.strokeText(text, w / 2, c.height / 2); g.fillStyle = color; g.fillText(text, w / 2, c.height / 2);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false })); s.renderOrder = 12;
    const h = 1.7 * size; s.scale.set(h * w / c.height, h, 1); s.position.set(x, y, z); sH.add(s);
    hz.floaters.push({ s, t: 0, life: 1.1, y0: y, base: s.scale.clone() });
  }
  function dust(x, z, n = 10, color = '#E9D9B0') {
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 2.5; bit(sH, new THREE.Mesh(new THREE.SphereGeometry(0.16 + Math.random() * 0.12, 6, 5), new THREE.MeshBasicMaterial({ color: toLinear(color), transparent: true, depthWrite: false })), { x, y: 0.2, z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 1 + Math.random() * 1.5, g: 5, life: 0.55, grow: 0.8 }); }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.85, 28), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false })); ring.rotation.x = -Math.PI / 2; bit(sH, ring, { x, y: 0.08, z, life: 0.5, grow: 2.5 });
  }
  // leaves thrown up from somewhere (the crown when it shakes, a pile when someone dives in or it bursts)
  function leafBurst(n = 34, x = 0, y = 8, z = 0, spread = 3, speed = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * spread, sp = (2 + Math.random() * 4) * speed, m = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.18), new THREE.MeshBasicMaterial({ color: toLinear(AUTUMN[i % AUTUMN.length]), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      bit(sH, m, { x: x + Math.cos(a) * r, y: y + Math.random() * (y > 4 ? 3.5 : 0.6), z: z + Math.sin(a) * r, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: (y > 4 ? 1 : 3.5) + Math.random() * 2.5, g: y > 4 ? 4 : 7, life: y > 4 ? 1.6 : 1.1 });
      hz.leaves.push({ m, spin: (Math.random() - 0.5) * 12 });
    }
  }
  function sparkle(x, y, z, n = 10, color = '#FFE08A') { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2; bit(sH, new THREE.Mesh(new THREE.OctahedronGeometry(0.13), new THREE.MeshBasicMaterial({ color: toLinear(color), transparent: true })), { x, y, z, vx: Math.cos(a) * 3, vz: Math.sin(a) * 3, vy: 3 + Math.random() * 2, g: 10, life: 0.65 }); } }
  function starsFor(id) {
    let s = hz.stars.get(id);
    if (!s) { s = new THREE.Group(); const mat = new THREE.MeshBasicMaterial({ color: toLinear('#FFD23F') }); for (let i = 0; i < 3; i++) { const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), mat); st.scale.set(1, 1, 0.45); s.add(st); } sH.add(s); hz.stars.set(id, s); }
    return s;
  }
  function heldFor(id) { let h = hz.held.get(id); if (!h) { h = { plain: acornMesh(1.25), gold: acornMesh(1.25, true) }; sH.add(h.plain, h.gold); hz.held.set(id, h); } return h; }
  const where = (id, game) => { const p = game.pickers.get(id); return p ? { x: p.x, y: p.y } : { x: 0, y: 0 }; };
  const viewH = { pitch: 0.86 };

  function drawHeist(game, T, dt, aside) {
    hz.T = T;
    const playing = game.phase === 'play', treeId = game.tree, A = game.aim, tickled = playing && A.tickle > 0;
    // who's the tree: its lanterns take their color, their bud rides on top, and the face wears their eyes
    if (treeId !== hz.treeId) { hz.treeId = treeId; const c = treeId ? toLinear(colorFor(treeId)) : toLinear('#FFE9B0'); blossomMat.color.copy(c); blossomMat.emissive.copy(c); hz.face.key = ''; }
    blossomMat.emissiveIntensity = 0.75 + Math.sin(T * 3) * 0.2;
    const fm = hz.face;
    if (tickled) fm.mood = 'tickle';
    else if (T > fm.until || fm.mood === 'tickle') fm.mood = !treeId ? 'sleep' : game.phase === 'round' ? (game.last === 'tree' ? 'win' : 'lose') : playing ? (game.cones.length || A.charge > 0.1 ? 'aim' : 'idle') : 'idle';
    const look = treeId ? { x: clamp(A.x / 7, -1, 1), y: clamp(A.y / 9, -1, 1) } : { x: 0, y: 0.2 };
    fm.look.x += (look.x - fm.look.x) * Math.min(1, dt * 8); fm.look.y += (look.y - fm.look.y) * Math.min(1, dt * 8);
    const eyes = treeId ? (budData(treeId)?.eyes || 'classic') : 'classic';
    drawTreeFace(fm, eyes, T, fm.look);
    // the crown sways, shakes hard on a shake, quivers when tickled or in the frenzy, and goes see-through during a round
    hz.shakeT = Math.max(0, hz.shakeT - dt);
    const sh = Math.max(hz.shakeT, tickled ? 0.35 : 0, game.frenzy && playing ? 0.12 : 0), wob = Math.sin(T * 0.9) * 0.025 + sh * Math.sin(T * 38) * 0.12;
    crown.rotation.z = wob; crown.rotation.x = Math.cos(T * 0.7) * 0.02 + sh * Math.cos(T * 33) * 0.1; crown.scale.setScalar(1 + sh * Math.sin(T * 30) * 0.05);
    tree.rotation.z = tickled ? Math.sin(T * 26) * 0.025 : 0;
    const op = playing || game.phase === 'count' ? 0.86 : 1;
    for (const m of leafMats) { m.opacity += (op - m.opacity) * Math.min(1, dt * 4); m.depthWrite = true; }
    blossomMat.opacity = Math.min(1, leafMats[0].opacity + 0.1);
    // the tree's own bud sits up top
    if (treeId) {
      const p = piece(treeId, sH), y = 13.2 + Math.abs(Math.sin(T * 2.2)) * 0.25 + sh * Math.abs(Math.sin(T * 30)) * 0.6;
      p.root.visible = p.tag.visible = true; p.stand.visible = false; p.root.scale.setScalar(1.15); p.root.position.set(0, y, 0); faceCamera(p, 0, 0);
      p.root.rotation.z = Math.sin(T * 1.6) * 0.08 + wob * 3; p.squash.scale.set(1, 1, 1);
      p.tag.position.set(0, y + p.height * 1.15 + 0.55, 0); p.tag.scale.set(p.tag.userData.w * 1.2, 0.52 * 1.2, 1);
      p.happy = fm.mood === 'laugh' || fm.mood === 'win' || fm.mood === 'tickle'; p.sleepy = false; drawFace(p, T);
    }
    // the aim (it swells while a giant pinecone is being held back), and the pinecones falling on it
    aimRing.visible = playing && !!treeId;
    if (aimRing.visible) {
      const ch = clamp(A.charge / HEIST.BIG_HOLD, 0, 1), full = ch >= 1;
      aimMat.color.copy(toLinear(full ? '#FF3B3B' : colorFor(treeId))); aimRing.position.set(A.x, 0.06, A.y); aimRing.rotation.y = T * (1.2 + ch * 5);
      aimRing.scale.setScalar((1 + ch * (HEIST.BIG_R / HEIST.BONK_R - 1)) * (1 + Math.sin(T * (full ? 18 : 6)) * 0.05));
    }
    const seenCones = new Set();
    for (const c of game.cones) {
      let v = hz.cones.get(c);
      if (!v) {
        v = { cone: pineconeMesh(c.big), shadow: flat(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: 0x1E193C, transparent: true, depthWrite: false }), 0.05), danger: flat(new THREE.RingGeometry(0.86, 1, 48), new THREE.MeshBasicMaterial({ color: toLinear('#FF3B3B'), transparent: true, depthWrite: false }), 0.07), fill: flat(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: toLinear('#FF3B3B'), transparent: true, opacity: 0.38, depthWrite: false }), 0.06) };
        sH.add(v.cone, v.shadow, v.danger, v.fill); hz.cones.set(c, v);
      }
      seenCones.add(c);
      const k = clamp(c.t / (c.big ? HEIST.BIG_FALL : HEIST.FALL), 0, 1), R = c.big ? HEIST.BIG_R : HEIST.BONK_R;
      v.cone.position.set(c.x, 0.4 + (c.big ? 0.6 : 0) + (1 - k * k) * 11, c.y); v.cone.rotation.set(k * 7, k * 4, 0);
      v.shadow.position.set(c.x, 0.05, c.y); v.shadow.scale.setScalar((0.35 + k * 0.7) * (c.big ? 1.9 : 1)); v.shadow.material.opacity = 0.15 + k * 0.3;
      v.danger.position.set(c.x, 0.07, c.y); v.danger.scale.setScalar(R); v.danger.material.opacity = 0.35 + k * 0.65;
      v.fill.position.set(c.x, 0.06, c.y); v.fill.scale.setScalar(R * k);
    }
    for (const [c, v] of hz.cones) if (!seenCones.has(c)) {
      // it landed: leave the pinecone a moment where it fell, then let it fade
      sH.remove(v.shadow, v.danger, v.fill);
      v.cone.rotation.set(0.4, Math.random() * 6, 0.9);
      hz.landed.push({ g: v.cone, t: 0, vy: 3.2, y: 0.45, s: v.cone.userData.s });
      hz.cones.delete(c);
    }
    // roots: a crack that widens, then up, then back down
    const seenRoots = new Set();
    for (const r of game.roots) {
      let v = hz.roots.get(r); if (!v) { v = rootMesh(); v.g.position.set(r.x, 0, r.y); v.g.rotation.y = Math.random() * 6; sH.add(v.g); hz.roots.set(r, v); }
      seenRoots.add(r);
      const w = clamp(r.t / HEIST.ROOT_WARN, 0, 1), upT = r.t - HEIST.ROOT_WARN, down = HEIST.ROOT_UP - upT;
      v.crack.material.opacity = 0.35 + w * 0.5; v.crack.scale.setScalar(0.6 + w * 0.4);
      const k = upT <= 0 ? 0.01 : down < 0.3 ? Math.max(0.01, down / 0.3) : Math.min(1, upT / 0.14) * (1 + Math.max(0, 0.3 - upT) * 0.8);
      v.spikes.scale.y = k; v.g.position.x = r.x + (upT <= 0 ? Math.sin(T * 60) * 0.04 : 0);
    }
    for (const [r, v] of hz.roots) if (!seenRoots.has(r)) { sH.remove(v.g); v.crack.material.dispose(); hz.roots.delete(r); }
    // leaf piles: they jiggle when someone's inside, and lie flat for a while after a giant pinecone
    game.piles.forEach((pl, i) => {
      const P = hz.piles[i], want = pl.gone > 0 ? 0.16 : 1; P.k += (want - P.k) * Math.min(1, dt * (want < P.k ? 14 : 3)); P.jig = Math.max(0, P.jig - dt * 2);
      const inside = [...game.pickers.values()].some((p) => p.pile === i && Math.hypot(p.vx, p.vy) > 1), j = Math.max(P.jig, inside ? 0.4 : 0);
      P.g.scale.set((1 + (1 - P.k) * 0.35) * (1 + j * 0.06 * Math.sin(T * 31)), P.k * (1 + j * 0.1 * Math.sin(T * 27)), (1 + (1 - P.k) * 0.35) * (1 + j * 0.06 * Math.cos(T * 29)));
      if (inside && Math.random() < dt * 9) leafBurst(1, pl.x, 0.9, pl.y, 1, 0.4);
    });
    // acorns on the ground, rolling home, falling out of the sky, sailing through the air, or in the squirrel's paws
    beam.visible = false;
    while (hz.acorns.length < game.acorns.length) hz.acorns.push({ m: null, gold: null, rot: 0, px: 0, py: 0 });
    hz.acorns.forEach((v, i) => {
      const a = game.acorns[i];
      if (a && v.gold !== !!a.gold) { if (v.m) sH.remove(v.m); v.m = acornMesh(1.7, !!a.gold); v.gold = !!a.gold; sH.add(v.m); }
      if (!v.m) return;
      const by = a ? String(a.by) : '', tug = by.endsWith(':tug');
      v.m.visible = !!a && a.banked < 0 && (a.by == null || tug || by === 'air' || by === 'sq') && !(by === 'sq');
      if (!v.m.visible) return;
      const moved = Math.hypot(a.x - v.px, a.y - v.py);
      if (a.roll && moved > 0) { v.rot += moved / 0.3; v.m.rotation.set(0, Math.atan2(a.x - v.px, a.y - v.py), 0); v.m.children.forEach((c) => { c.rotation.x = v.rot; }); } else v.m.children.forEach((c) => { c.rotation.x = 0; });
      v.px = a.x; v.py = a.y;
      let y = a.home ? 0 : Math.abs(Math.sin(T * 5 + i)) * 0.08;
      if (a.fall > 0) y = a.fall * a.fall * 40;
      else if (a.fly) { const k = clamp(a.fly.t / HEIST.TOSS_T, 0, 1); y = 1.4 + Math.sin(k * Math.PI) * 2.8 - k * 0.9; }
      v.m.position.set(a.x + (tug ? Math.sin(T * 40) * 0.08 : 0), y, a.y);
      if (a.fly || a.fall > 0) v.m.rotation.set(T * 14, T * 9, 0); else if (!a.roll) v.m.rotation.set(0, a.gold ? T * 2.5 : i * 1.7, tug ? Math.sin(T * 30) * 0.3 : 0);
      if (a.gold && a.by == null && !(a.fall > 0)) { beam.visible = true; beam.position.set(a.x, 4.5, a.y); beam.material.opacity = 0.24 + Math.sin(T * 5) * 0.08; if (Math.random() < dt * 8) sparkle(a.x, 0.8, a.y, 1); }
    });
    game.baskets.forEach((b, k) => { fillPile(k, b.n); const B = hz.baskets[k]; B.jiggle = Math.max(0, B.jiggle - dt * 2.5); const j = B.jiggle, s0 = 1.25; B.g.scale.set(s0 * (1 + j * 0.2 * Math.sin(T * 30)), s0 * (1 - j * 0.16 * Math.sin(T * 30)), s0 * (1 + j * 0.2 * Math.sin(T * 30))); B.glow.intensity = 0.8 + Math.sin(T * 7 + k * 2) * 0.12 + j; });
    // the squirrel
    const sq = game.sq; squirrel.visible = !!sq;
    if (sq) {
      const hop = Math.abs(Math.sin(T * 16)) * 0.35;
      squirrel.position.set(sq.x, hop, sq.y); squirrel.rotation.y = Math.atan2(sq.fx, sq.fy); squirrel.rotation.x = -0.15 + Math.sin(T * 16) * 0.12;
      squirrel.userData.tail.rotation.x = Math.sin(T * 12) * 0.25; squirrel.userData.loot.visible = sq.has != null;
      if (Math.random() < dt * 14) bit(sH, new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 5), puffMat()), { x: sq.x, y: 0.15, z: sq.y, vy: 0.5, life: 0.35, grow: 1 });
    }
    // the collectors
    const seen = new Set(treeId ? [treeId] : []);
    for (const p of game.pickers.values()) {
      const v = piece(p.id, sH); seen.add(p.id);
      v.root.visible = v.tag.visible = v.stand.visible = true; v.ring.visible = true; v.aim.visible = false;
      const sp = Math.hypot(p.vx, p.vy), stunned = p.stun > 0, tug = p.grab != null, hid = p.pile >= 0;
      const hop = stunned ? 0 : Math.abs(Math.sin(T * 13 + p.x)) * Math.min(0.28, sp * 0.05);
      v.root.scale.setScalar(0.92); v.stand.scale.setScalar(0.85); v.stand.visible = !hid;
      const sink = hid ? -0.62 : 0;
      v.root.position.set(p.x, 0.04 + hop + sink, p.y); faceCamera(v, p.x, p.y);
      v.root.rotation.z = stunned ? Math.sin(T * 6) * 0.25 : tug ? Math.sin(T * 22) * 0.12 : clamp(-p.vx * 0.035, -0.35, 0.35);
      const sq2 = tug ? 0.88 + Math.sin(T * 22) * 0.06 : 1 - p.hit * 0.25; v.squash.scale.set(2 - sq2, sq2, 1);
      v.stand.position.set(p.x, 0.04, p.y);
      v.tag.position.set(p.x, 0.04 + hop + sink + v.height * 0.92 + (p.carry != null ? 1.3 : 0.45), p.y);
      v.happy = (game.phase === 'round' && game.last === 'pickers') || (game.phase === 'done' && !!game.champs?.includes(p.id)); v.sleepy = stunned;
      drawFace(v, T);
      if (p.dashT > 0 && Math.random() < 0.6) bit(sH, new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), puffMat()), { x: p.x - p.vx * 0.05, y: 0.3, z: p.y - p.vy * 0.05, vy: 0.6, life: 0.4, grow: 1.2 });
      // what it's carrying, held up over its head
      const h = heldFor(p.id), gold = p.carry != null && !!game.acorns[p.carry]?.gold, m = gold ? h.gold : h.plain;
      h.plain.visible = p.carry != null && !gold; h.gold.visible = gold;
      if (p.carry != null) { m.position.set(p.x, 0.04 + hop + sink + v.height * 0.92 + 0.1 + Math.sin(T * 9) * 0.05, p.y); m.rotation.set(0, T * 2, Math.sin(T * 7) * 0.15); if (gold && Math.random() < dt * 10) sparkle(p.x, 1.6, p.y, 1); }
      // seeing stars
      const st = starsFor(p.id); st.visible = stunned;
      if (stunned) st.children.forEach((s, i) => { const a = T * 5 + i * Math.PI * 2 / 3; s.position.set(p.x + Math.cos(a) * 0.6, v.height * 0.92 + 0.25 + Math.sin(a * 2) * 0.06, p.y + Math.sin(a) * 0.3); s.rotation.y = T * 6; });
    }
    for (const [id, h] of hz.held) if (!game.pickers.has(id)) h.plain.visible = h.gold.visible = false;
    for (const [id, s] of hz.stars) if (!game.pickers.has(id)) s.visible = false;
    showOnly(sH, seen);
    // leaves coming down: gently all the time, thick in the frenzy, sideways in a gust
    const wind = game.wind, busy = game.frenzy && playing;
    for (const l of hz.fall) {
      l.m.visible = !l.extra || busy || !!wind;
      l.m.position.y -= l.v * (busy ? 2.4 : 1) * dt; l.m.position.x += (Math.sin(T * 1.3 + l.sw) * 0.5 + (wind ? wind.x * 9 : 0)) * dt; l.m.position.z += (Math.cos(T * 1.1 + l.sw) * 0.4 + (wind ? wind.y * 9 : 0)) * dt;
      l.m.rotation.x += l.spin * dt; l.m.rotation.z += l.spin * 0.6 * dt;
      if (l.m.position.y < 0.05 || Math.hypot(l.m.position.x, l.m.position.z) > HR + 5) { const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * (wind ? HR + 2 : HR * 0.75); l.m.position.set(Math.cos(a) * d - (wind ? wind.x * 6 : 0), 9 + Math.random() * 5, Math.sin(a) * d - (wind ? wind.y * 6 : 0)); }
    }
    // a gust: pale streaks racing across the meadow
    if (wind && Math.random() < dt * 26) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4 + Math.random() * 2, 0.07), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2; m.rotation.z = -Math.atan2(wind.y, wind.x);
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * HR;
      bit(sH, m, { x: Math.cos(a) * d - wind.x * 5, y: 0.5 + Math.random() * 2.5, z: Math.sin(a) * d - wind.y * 5, vx: wind.x * 20, vz: wind.y * 20, life: 0.55 });
    }
    // words floating up
    for (let i = hz.floaters.length - 1; i >= 0; i--) {
      const f = hz.floaters[i]; f.t += dt; const k = f.t / f.life;
      if (k >= 1) { sH.remove(f.s); f.s.material.map.dispose(); f.s.material.dispose(); hz.floaters.splice(i, 1); continue; }
      const pop = k < 0.15 ? 0.6 + k / 0.15 * 0.55 : 1.15 - (k - 0.15) * 0.18;
      f.s.position.y = f.y0 + k * 1.6; f.s.scale.set(f.base.x * pop, f.base.y * pop, 1); f.s.material.opacity = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
    }
    // pinecones that landed: a bounce, a moment on the grass, then they shrink away
    for (let i = hz.landed.length - 1; i >= 0; i--) {
      const l = hz.landed[i]; l.t += dt; l.vy -= 16 * dt; l.y = Math.max(0.3, l.y + l.vy * dt); l.g.position.y = l.y;
      if (l.t > 1.1) l.g.scale.setScalar(Math.max(0.01, l.s * (1 - (l.t - 1.1) / 0.4)));
      if (l.t > 1.5) { sH.remove(l.g); hz.landed.splice(i, 1); }
    }
    for (let i = hz.leaves.length - 1; i >= 0; i--) { const l = hz.leaves[i]; if (!l.m.parent) { hz.leaves.splice(i, 1); continue; } l.m.rotation.x += l.spin * dt; l.m.rotation.y += l.spin * 0.7 * dt; }
    // the camera: the whole meadow from the south, a little above; it shudders when a pinecone lands
    lens(30);
    hz.camShake = Math.max(0, hz.camShake - dt * 3);
    const pitch = viewH.pitch, d = fitDist(HR + 0.8, (HR + 0.8) * Math.sin(pitch) * 0.86 + 6.2) * (1 + aside * 0.2), jx = (Math.random() - 0.5) * hz.camShake * 0.5, jy = (Math.random() - 0.5) * hz.camShake * 0.5;
    camera.position.set(jx, Math.sin(pitch) * d + jy, Math.cos(pitch) * d + 0.6); camera.lookAt(jx * 0.5, 4.3, 0.6);
    camera.setViewOffset(W, H, -W * 0.17 * aside, H * 0.02, W, H);
    return sH;
  }
  // what happened, from js/party-tv.js: the bits that only the picture needs
  function heistFx(e, game) {
    const mood = (m, s) => { hz.face.mood = m; hz.face.until = hz.T + s; };
    if (e.k === 'bonk') { dust(e.x, e.y, e.big ? 26 : 14); floater(e.big ? (e.hit.length > 1 ? `${e.hit.length}× MEGA BONK!` : 'MEGA BONK!') : e.hit.length > 1 ? `${e.hit.length}× BONK!` : 'BONK!', e.x, 2.6, e.y, e.big ? '#FF9A5A' : '#FFE08A', e.big || e.hit.length > 1 ? 1.35 : 1); hz.camShake = Math.min(1.4, (e.big ? 0.9 : 0.5) + e.hit.length * 0.25); mood('laugh', 1.3); }
    else if (e.k === 'miss') { dust(e.x, e.y, e.big ? 16 : 7); if (e.big) hz.camShake = 0.7; }
    else if (e.k === 'bank') {
      const B = hz.baskets[e.basket]; B.jiggle = 1; const b = game.baskets[e.basket];
      floater(e.gold ? '+3 GOLD!' : e.toss ? 'SWISH! +1' : e.streak >= 3 ? `+1 ×${e.streak}` : '+1', b.x, 2.6, b.y, e.gold ? '#FFD23F' : e.toss ? '#9EE7FF' : '#B6F0A0', e.gold ? 1.4 : e.toss ? 1.1 : 0.9);
      sparkle(b.x, 1.2, b.y, e.gold ? 22 : 8, e.gold ? '#FFD23F' : '#FFE08A');
      if (game.phase === 'play') mood('shock', 0.9);
    }
    else if (e.k === 'shake') { hz.shakeT = 1; leafBurst(Math.round(34 * (e.power || 1) * 1.3)); hz.camShake = 0.4 * (e.power || 1); }
    else if (e.k === 'pick') { for (let i = 0; i < 5; i++) { const a = Math.random() * Math.PI * 2; bit(sH, new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), puffMat()), { x: e.x, y: 0.5, z: e.y, vx: Math.cos(a) * 2, vz: Math.sin(a) * 2, vy: 3, g: 9, life: 0.4 }); } if (e.gold) sparkle(e.x, 1, e.y, 14, '#FFD23F'); }
    else if (e.k === 'lose') dust(e.x, e.y, 5, '#C98B45');
    else if (e.k === 'trip') { dust(e.x, e.y, 16, '#8A5C3A'); hz.camShake = 0.5; if (e.hit.length) { floater(e.hit.length > 1 ? `${e.hit.length}× TRIPPED!` : 'TRIPPED!', e.x, 2.8, e.y, '#E0B07A', 1.1); mood('laugh', 1.1); } }
    else if (e.k === 'rootDown') dust(e.x, e.y, 6, '#8A5C3A');
    else if (e.k === 'catch') { const w = where(e.id, game); floater('CATCH!', w.x, 3, w.y, '#9EE7FF', 0.95); sparkle(w.x, 1.6, w.y, 6, '#9EE7FF'); }
    else if (e.k === 'plop') dust(e.x, e.y, 4, '#E9D9B0');
    else if (e.k === 'tickle') { const w = where(e.id, game); floater(game.tree ? 'TICKLE!' : 'hee hee!', w.x * 0.6, 4.6, w.y * 0.6 + 1.5, '#FFB3D1', 1.05); for (let i = 0; i < 7; i++) bit(sH, new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.12), new THREE.MeshBasicMaterial({ color: toLinear('#FFFFFF'), transparent: true, side: THREE.DoubleSide, depthWrite: false })), { x: w.x * 0.7, y: 1.2 + Math.random(), z: w.y * 0.7, vx: (Math.random() - 0.5) * 3, vz: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 2, g: 3, life: 0.9 }); }
    else if (e.k === 'gold') { floater('GOLDEN ACORN!', e.x, 4.2, e.y, '#FFD23F', 1.25); sparkle(e.x, 3, e.y, 20, '#FFD23F'); }
    else if (e.k === 'pinch') { const b = game.baskets[e.basket]; floater('−1', b.x, 2.6, b.y, '#FF8A8A', 1.1); hz.baskets[e.basket].jiggle = 0.7; }
    else if (e.k === 'shoo') { floater('SHOO!', e.x, 2.4, e.y, '#FFFFFF', 1); dust(e.x, e.y, 8); }
    else if (e.k === 'frenzy') { hz.shakeT = 1.2; leafBurst(70); }
    else if (e.k === 'burst') { const pl = game.piles[e.pile]; leafBurst(46, pl.x, 0.7, pl.y, 1.2, 1.3); }
    else if (e.k === 'rustle') { const pl = game.piles[e.pile]; hz.piles[e.pile].jig = 1; leafBurst(12, pl.x, 0.8, pl.y, 1, 0.6); }
    else if (e.k === 'wriggle') { const w = where(e.id, game); if (Math.random() < 0.5) sparkle(w.x, 1.8, w.y, 2, '#FFFFFF'); }
  }

  // back on the island after a round on the beach: stand up straight, full size, ring and all
  function reset(p) { p.root.scale.setScalar(1); p.stand.scale.setScalar(1); p.ring.visible = true; p.aim.visible = true; p.root.rotation.z = 0; p.squash.scale.set(1, 1, 1); p.tag.scale.set(p.tag.userData.w, 0.52, 1); }

  let lastKind = null;
  function render(kind, game, T, dt, aside, roster) {
    if (kind !== lastKind) { lastKind = kind; for (const p of pieces.values()) reset(p); for (const [id, w] of waves) { sF.remove(w); waves.delete(id); } shown.clear(); }
    if (sizeOf) { const [w, h] = sizeOf(); if (w !== W || h !== H) resize(); }
    globeU.uGlobeOn.value = kind === 'kart' ? 1 : 0; if (kind !== 'kart') { camFlat = null; camera.up.set(0, 1, 0); }
    const scene = kind === 'freeze' ? drawFreeze(game, T, dt, aside, roster) : kind === 'kart' ? drawKart(game, T, dt, aside) : kind === 'heist' ? drawHeist(game, T, dt, aside) : drawBumper(game, T, dt, aside);
    bitsTick(dt);
    if (!skip) renderer.render(scene, camera);
  }
  addEventListener('resize', resize); resize();
  return {
    render, resize, drop,
    spark: (x, z, power) => spark(x, z, power, lastKind === 'kart' ? sK : sB),
    // kart race effects: a popped bubble or shield, a jelly splat, a splash
    pop: (x, z, color) => popK(x, z, color), splashK: (x, z) => splash(sK, x, z, -0.65),
    heist: (e, game) => heistFx(e, game),
    forget(ids) { for (const id of [...pieces.keys()]) if (!ids.has(id)) drop(id); },     // people who've left
    refresh(id) { drop(id); },                                                            // their bud's drawing arrived: build it again
    set skip(v) { skip = !!v; },
    // a phone's own view of the race: ride behind this kart (null: the TV's view of the globe)
    chase(id) { if (id !== chaseId) { chaseId = id; chase = { h: 0, ready: false, at: null }; } },
    // which way the camera faces on the flat map (a phone turns its stick by this, so "up" means "ahead")
    get heading() { return chase.ready ? chase.h : null; },
    pieces, camera,
  };
}
