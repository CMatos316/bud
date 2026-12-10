// A phone's own view of the kart race: the camera rides just behind your kart, on the same little planet the TV
// shows whole (js/party-3d.js draws both). The TV runs the race; ten times a second it says where everything is
// (Kart.pos in js/party-games.js), and this plays it back smoothly:
//   - other karts are drawn a little in the past, between two things the TV said, so they glide;
//   - your own kart is drawn where it must be by now (from its speed and turning), and eased toward each new word
//     from the TV, so it answers your thumb without waiting the round trip.
// The stick on a phone is turned by the camera's heading (heading), so pushing up means "ahead" and right means
// "to my right", whichever way the planet has you facing.
import { kartTrack, COLORS } from '/js/party-games.js';

const DELAY = 0.13;   // how far in the past other karts are drawn (seconds)
const lerpA = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const loadScript = (src) => new Promise((ok, no) => { if ([...document.scripts].some((s) => s.src.endsWith(src))) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(`couldn’t load ${src}`)); document.head.append(s); });

// host: the element to draw in (the canvas fills it). getState(): the TV's latest word on the race (state()).
// roomId: for asking the server for each bud's drawing. onFrame(): called every frame (the pad sends its stick).
export async function kartView(host, { me, room, roomId, getState, onFrame }) {
  for (const src of ['/js/vendor/three.r128.min.js', '/js/vendor/delaunator-5.0.1.min.js']) await loadScript(src);
  const { make3d } = await import('/js/party-3d.js');
  const canvas = document.createElement('canvas'); canvas.className = 'kart3d-canvas'; host.prepend(canvas);
  const who = () => getState()?.who || {};
  const buds = {}, asking = new Set();
  const three = make3d(canvas, {
    colorFor: (id) => { const c = who()[id]?.c; return typeof c === 'number' ? COLORS[c] : c || '#FF7A59'; },
    nameOf: (id) => who()[id]?.n || 'someone', budData: (id) => buds[id] || null,
    sizeOf: () => [canvas.clientWidth, canvas.clientHeight], maxDpr: 1.5,
  });
  async function fetchBuds(ids) {
    ids.forEach((id) => asking.add(id));
    try {
      const got = (await (await fetch(`/api/game?room=${encodeURIComponent(roomId)}&buds=${ids.join(',')}`, { credentials: 'same-origin', cache: 'no-store' })).json()).buds || {};
      for (const id of ids) { buds[id] = got[id] || null; three.refresh(id); }
    } catch (e) { ids.forEach((id) => asking.delete(id)); }
  }

  /* ---------- what the TV said, and when ---------- */
  const snaps = []; let off = null;   // off: our clock minus the TV's game clock, at its smallest (the least delayed word)
  room.watch('pos', (p) => {
    if (!p || typeof p.t !== 'number') return;
    const now = performance.now() / 1000;
    if (snaps.length && p.t < snaps.at(-1).t - 1) { snaps.length = 0; off = null; }   // (a new game: its clock started again)
    if (snaps.length && p.t <= snaps.at(-1).t) return;
    const o = now - p.t; off = off == null ? o : Math.min(off + 0.002, o);           // (creeping up a little, so a slower patch is followed)
    snaps.push({ t: p.t, k: p.k || {}, s: p.s || [], b: p.b || '' }); if (snaps.length > 30) snaps.shift();
  });

  /* ---------- the race as js/party-3d.js wants to see it ---------- */
  const KT = kartTrack(), karts = new Map(), shotObjs = new Map();
  const game = { phase: 'lobby', champs: null, karts, shots: [], bubbles: KT.bubbles.map(() => ({ wait: 0 })), racers: () => [...karts.values()] };
  const FIELDS = ['x', 'z', 'h', 'v', 'turn', 'drift', 'charge', 'hop', 'spinT', 'sinkT', 'floatT', 'boostT', 'shieldT'];
  const unpack = (a) => Object.fromEntries(FIELDS.map((f, i) => [f, a[i] || 0]));
  const mine = { ready: false };
  function update(dt) {
    const st = getState() || {}; game.phase = st.phase || 'lobby'; game.champs = st.champs || null;
    if (!snaps.length || off == null) return;
    const nowTV = performance.now() / 1000 - off, last = snaps.at(-1);
    // others: a little in the past, between two words from the TV
    const rt = nowTV - DELAY; let a = snaps[0], b = last;
    for (let i = snaps.length - 1; i > 0; i--) if (snaps[i - 1].t <= rt) { a = snaps[i - 1]; b = snaps[i]; break; }
    const f = b.t > a.t ? Math.max(0, Math.min(1.3, (rt - a.t) / (b.t - a.t))) : 1;
    const seen = new Set();
    for (const [id, nb] of Object.entries(last.k)) {
      seen.add(id);
      let k = karts.get(id); if (!k) { k = { id }; karts.set(id, k); }
      const na = a.k[id] || nb, A = unpack(na), B = unpack(b.k[id] || nb), N = unpack(nb);
      Object.assign(k, B, { x: A.x + (B.x - A.x) * f, z: A.z + (B.z - A.z) * f, h: lerpA(A.h, B.h, f) });
      if (Math.hypot(B.x - A.x, B.z - A.z) > 8) Object.assign(k, { x: B.x, z: B.z, h: B.h });   // (back from the lagoon: no sliding across it)
      if (id === me) {
        // yours: where it must be by now, from the newest word and how it was moving then
        const age = Math.max(0, Math.min(0.35, nowTV - last.t)), h = N.h + N.turn * age, mid = N.h + N.turn * age / 2;
        const px = N.x + Math.cos(mid) * N.v * age, pz = N.z + Math.sin(mid) * N.v * age;
        if (!mine.ready || Math.hypot(px - mine.x, pz - mine.z) > 6) Object.assign(mine, { x: px, z: pz, h, ready: true });
        else {
          // keep moving as it was, and ease onto where the TV says
          mine.h += N.turn * dt; mine.x += Math.cos(mine.h) * N.v * dt; mine.z += Math.sin(mine.h) * N.v * dt;
          const e = Math.min(1, dt * 7); mine.x += (px - mine.x) * e; mine.z += (pz - mine.z) * e; mine.h = lerpA(mine.h, h, e);
        }
        Object.assign(k, N, { x: mine.x, z: mine.z, h: mine.h });
      }
      const item = st.item?.[id] || ''; k.roll = item === 'roll' ? 1 : 0; k.item = item && item !== 'roll' ? item.split(':')[0] : null; k.fin = st.fin?.[id] ?? null;
    }
    for (const id of [...karts.keys()]) if (!seen.has(id)) karts.delete(id);
    game.shots = last.s.map(([id, kind, x, z, fp, s, target, fx, fz]) => { let o = shotObjs.get(id); if (!o) { o = { kind }; shotObjs.set(id, o); } return Object.assign(o, { x, z, f: fp, s, target, fx, fz }); });
    for (const id of [...shotObjs.keys()]) if (!last.s.some((x) => x[0] === id)) shotObjs.delete(id);
    game.bubbles.forEach((bb, i) => { bb.wait = last.b[i] === '0' ? 1 : 0; });
    // whose bud's drawings we still need
    const want = Object.keys(who()).filter((id) => !(id in buds) && !asking.has(id)); if (want.length) fetchBuds(want);
  }

  /* ---------- the loop ---------- */
  let on = true, lastT = performance.now(), T = 0;
  function frame(now) {
    if (!on) return;
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now; T += dt;
    update(dt);
    // the camera rides behind your kart; if you aren't racing this one, behind whoever is in front
    const st = getState() || {}, lead = Object.entries(st.place || {}).find(([, p]) => p === 1)?.[0];
    three.chase(karts.has(me) ? me : karts.has(lead) ? lead : [...karts.keys()][0] || null);
    three.render('kart', game, T, dt, 0, []);
    if (onFrame) onFrame();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return {
    get heading() { return karts.has(me) ? three.heading : null; },
    stop() { on = false; canvas.remove(); },
  };
}
