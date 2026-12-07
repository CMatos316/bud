// The relationship map: every bud a dot, and a line for each pair that have had to do with each other.
//
// Each bud keeps its own view of every bud it has met (lib/rules.js bondOf): how warm it feels, in its own word, and
// the handful of moments between them that the island recorded. The two views of one pair can differ, so a line is
// drawn as two halves: the half nearest a bud is coloured by how THAT bud feels toward the other. A line is thicker
// the more the two have had to do with each other.
//
// Everything here comes from the island's record. Nothing is worked out for the buds, and none of it is shown to them.
export const WARM = { 3: 'very warm', 2: 'warm', 1: 'friendly', 0: 'neither warm nor cold', '-1': 'cool', '-2': 'cold', '-3': 'very cold' };
// warm is orange and cold is blue: the pair of colours that stays apart for people who don't see red and green apart
export const warmColor = (w) => (w >= 2 ? '#D9622B' : w === 1 ? '#EFA36F' : w === -1 ? '#8FB0DE' : w <= -2 ? '#3B6DB8' : '#BDB7C9');
const KEY = [[2, 'warm'], [1, 'friendly'], [0, 'neither'], [-1, 'cool'], [-2, 'cold']];

// Every pair that have had to do with each other, with each one's side of it. agents: the island view's agents.
// { a, b, ab, ba, n, warm }: ab is how a stands toward b ({ warm, why, n, moments } or null), ba the other way.
export function pairsOf(agents) {
  const out = new Map();
  for (const [id, x] of Object.entries(agents || {})) for (const b of (x && x.bonds) || []) {
    if (!b || b.id === id || !agents[b.id]) continue;
    const [p, q] = id < b.id ? [id, b.id] : [b.id, id], key = `${p}|${q}`, pair = out.get(key) || { a: p, b: q, ab: null, ba: null };
    if (id === p) pair.ab = b; else pair.ba = b;
    out.set(key, pair);
  }
  const side = (s) => (s ? s.warm || 0 : 0), had = (s) => (s ? s.n || 0 : 0);
  return [...out.values()].map((p) => ({ ...p, n: Math.max(had(p.ab), had(p.ba)), warm: side(p.ab) + side(p.ba) }))
    .filter((p) => p.n > 0 || side(p.ab) !== 0 || side(p.ba) !== 0).sort((p, q) => q.n - p.n || Math.abs(q.warm) - Math.abs(p.warm));
}
// Where each bud sits: evenly round an oval, always in the same order (so the picture can be learned from one day to
// the next; the blank buds, whose ids sort last, sit side by side).
export function ringSpots(ids, { cx = 170, cy = 170, rx = 106, ry = 120 } = {}) {
  const order = [...ids].sort((a, b) => String(a).localeCompare(String(b))), n = order.length || 1, out = {};
  order.forEach((id, i) => { const t = -Math.PI / 2 + (i / n) * Math.PI * 2; out[id] = { i, t, x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry }; });
  return out;
}
// A moment is kept in the words it was told to the bud ("Kyle gave you 2 fish"). For someone watching, "you" becomes
// the bud's name. What was said inside quotation marks is left as it was said.
export function toThird(text, name) {
  const s = String(text || '').split(/(“[^”]*”)/).map((part, i) => (i % 2 ? part : part.replace(/\byour\b/gi, `${name}’s`).replace(/\byou\b/gi, name))).join('');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const short = (name) => (name.length > 8 ? `${name.slice(0, 7)}…` : name);
export const lineWidth = (n) => 1.3 + Math.min(4.2, (n || 0) * 0.55);

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export const MAP_CSS = `
.bm .bm-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin: 0 0 6px; }
.bm h3 { margin: 0; font-size: 18px; }
.bm .bm-x { flex: none; width: 32px; height: 32px; margin: -5px -6px 0 0; border: 0; border-radius: 50%; background: #F1EEF6; color: #2A2030; font-size: 18px; line-height: 1; }
.bm .bm-how { margin: 0 0 8px; font-size: 13px; line-height: 1.4; color: #5A5368; }
.bm .bm-key { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0 0 4px; padding: 0; list-style: none; font-size: 12px; color: #5A5368; }
.bm .bm-key i { display: inline-block; width: 18px; height: 5px; border-radius: 3px; margin-right: 5px; vertical-align: 2px; }
.bm svg { display: block; width: 100%; height: auto; margin: 2px 0 6px; touch-action: manipulation; }
.bm svg text { font-size: 11px; fill: #2A2030; pointer-events: none; }
.bm svg .dim { opacity: .28; }
.bm svg [role="button"] { cursor: pointer; outline: none; }
.bm svg [role="button"]:focus-visible circle.dot { stroke: #7B6CF6; stroke-width: 4; }
.bm .bm-who { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0 0 8px; }
.bm .bm-who b { font-size: 16px; }
.bm .bm-none { margin: 0 0 12px; font-size: 14px; color: #5A5368; }
.bm ul.bm-list { margin: 0 0 12px; padding: 0; list-style: none; display: grid; gap: 10px; }
.bm ul.bm-list li { font-size: 14px; line-height: 1.4; }
.bm ul.bm-list li button.linkish { padding: 0; border: 0; background: none; font: inherit; font-weight: 600; color: #4B3FD0; text-decoration: underline; text-underline-offset: 2px; }
.bm ul.bm-list li small { display: block; margin-top: 2px; font-size: 12.5px; color: #6B6478; }
`;

// api: { nameOf(id), follow(id), close() }. Returns { el, show(island), pick(id) }.
export function createBondMap(api) {
  const el = h('div', 'bm'); let island = null, sel = null, pairSel = null;
  const name = (id) => api.nameOf(id), feels = (from, to, s) => (s ? `${name(from)} feels ${WARM[s.warm] ?? 'neither warm nor cold'} toward ${name(to)}${s.why ? ` (“${s.why}”)` : ''}` : `${name(from)} has said nothing of ${name(to)}`);
  // the last thing between two buds, told from whichever side has kept more of it
  const lately = (p) => { const s = (p.ab ? p.ab.moments || [] : []).length >= (p.ba ? p.ba.moments || [] : []).length ? [p.a, p.ab] : [p.b, p.ba]; return ((s[1] && s[1].moments) || []).slice(-3).map((m) => `day ${m.d}: ${toThird(m.t, name(s[0]))}`); };
  const pairRow = (p, lead) => {
    const li = h('li'), other = lead === p.a ? p.b : lead === p.b ? p.a : null, mine = other === p.b ? p.ab : p.ba, theirs = other === p.b ? p.ba : p.ab;
    if (other) { const link = h('button', 'linkish', name(other)); link.type = 'button'; link.addEventListener('click', () => pick(other)); li.append(link, document.createTextNode(`: ${feels(lead, other, mine)}. ${feels(other, lead, theirs)}.`)); }
    else li.append(document.createTextNode(`${feels(p.a, p.b, p.ab)}. ${feels(p.b, p.a, p.ba)}.`));
    const last = lately(p); if (last.length) li.append(h('small', null, last.join(' · ')));
    return li;
  };
  function draw() {
    el.textContent = ''; if (!island) return;
    const agents = island.agents || {}, ids = Object.keys(agents), spots = ringSpots(ids), pairs = pairsOf(agents);
    { const top = h('div', 'bm-top'), x = h('button', 'bm-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.addEventListener('click', () => api.close()); top.append(h('h3', null, 'Who is close to whom'), x); el.append(top); }
    el.append(h('p', 'bm-how', 'A line joins two buds that have had to do with each other, thicker the more they have. Each half is coloured by how the bud at that end feels toward the other, in its own word; a faint half means it has not said.'));
    const key = h('ul', 'bm-key'); for (const [w, word] of KEY) { const li = h('li'), sw = h('i'); sw.style.background = warmColor(w); li.append(sw, document.createTextNode(word)); key.append(li); } el.append(key);
    const svg = sv('svg', { viewBox: '0 0 340 340', role: 'group', 'aria-label': `A map of ${ids.length} buds and the ${pairs.length} pairs among them that have had to do with each other` });
    const same = (p, q) => !!p && !!q && p.a === q.a && p.b === q.b;
    const near = (p) => (!sel && !pairSel ? true : pairSel ? same(p, pairSel) : p.a === sel || p.b === sel), lit = new Set();
    for (const p of pairs) if (near(p)) { lit.add(p.a); lit.add(p.b); }
    const gl = sv('g', { 'stroke-linecap': 'round', fill: 'none' }), all = !sel && !pairSel;
    // With everyone on the map at once, the pairs where somebody feels something are what there is to see: a pair
    // where neither has said how it feels is drawn thin and faint, and the strongest feelings are drawn last, on top.
    const felt = (p) => Math.abs(p.ab ? p.ab.warm || 0 : 0) + Math.abs(p.ba ? p.ba.warm || 0 : 0), busy = pairs.length > 30;
    for (const p of [...pairs].sort((x, y) => felt(x) - felt(y))) {
      const A = spots[p.a], B = spots[p.b], mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, on = near(p), plain = all && !felt(p);
      const w = lineWidth(p.n) * (plain ? (busy ? 0.45 : 0.75) : all && busy ? 0.7 : 1), g = sv('g', { opacity: !on ? 0.07 : plain ? (busy ? 0.3 : 0.75) : all ? 0.9 : 0.98 });
      // (a half where that bud has said nothing either way is drawn quietly when everyone is on the map)
      const wa = p.ab ? p.ab.warm || 0 : 0, wb = p.ba ? p.ba.warm || 0 : 0, quiet = (x) => (all && !plain && !x ? { opacity: 0.32 } : {});
      g.append(sv('line', { x1: A.x, y1: A.y, x2: mx, y2: my, stroke: warmColor(wa), 'stroke-width': w, ...quiet(wa) }), sv('line', { x1: mx, y1: my, x2: B.x, y2: B.y, stroke: warmColor(wb), 'stroke-width': w, ...quiet(wb) }));
      // (a wide, unseen line over the top, so a finger can find it)
      const hit = sv('line', { x1: A.x, y1: A.y, x2: B.x, y2: B.y, stroke: 'transparent', 'stroke-width': 15, 'pointer-events': 'stroke' });
      hit.addEventListener('click', (e) => { e.stopPropagation(); pairSel = same(p, pairSel) ? null : p; sel = null; draw(); });
      g.append(hit); gl.append(g);
    }
    svg.append(gl);
    for (const id of ids) {
      const s = spots[id], a = agents[id], cx = Math.cos(s.t), sy = Math.sin(s.t), mid = Math.abs(cx) <= 0.42, out = 15 + (mid && s.i % 2 ? 11 : 0);
      const g = sv('g', { role: 'button', tabindex: 0, 'aria-label': `${name(id)}${a.group === 'blank' ? ', a blank bud' : ''}`, 'aria-pressed': String(sel === id), class: (!sel && !pairSel) || lit.has(id) || sel === id ? '' : 'dim' });
      if (sel === id) g.append(sv('circle', { cx: s.x, cy: s.y, r: 13.5, fill: 'none', stroke: '#7B6CF6', 'stroke-width': 3 }));
      g.append(sv('circle', { class: 'dot', cx: s.x, cy: s.y, r: 8.5, fill: a.group === 'blank' ? '#fff' : '#2A2030', stroke: '#2A2030', 'stroke-width': 2 }), sv('circle', { cx: s.x, cy: s.y, r: 17, fill: 'transparent' }));
      g.append(sv('text', { x: s.x + cx * out, y: s.y + sy * out + 4, 'text-anchor': mid ? 'middle' : cx > 0 ? 'start' : 'end', 'font-weight': sel === id ? 700 : 500 }, short(name(id))));
      const go = (e) => { e.stopPropagation(); pick(sel === id ? null : id); };
      g.addEventListener('click', go); g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } });
      svg.append(g);
    }
    svg.addEventListener('click', () => { if (sel || pairSel) { sel = null; pairSel = null; draw(); } });
    el.append(svg);
    // under the picture: the bud or the pair that was tapped, in words
    if (sel && agents[sel]) {
      const who = h('div', 'bm-who'), follow = h('button', 'st-btn primary', `Follow ${name(sel)}`); follow.type = 'button'; follow.addEventListener('click', () => api.follow(sel));
      who.append(h('b', null, `${name(sel)}${agents[sel].group === 'blank' ? ' (a blank bud)' : ''}`), follow); el.append(who);
      const mine = pairs.filter((p) => p.a === sel || p.b === sel);
      if (mine.length) { const ul = h('ul', 'bm-list'); for (const p of mine) ul.append(pairRow(p, sel)); el.append(ul); } else el.append(h('p', 'bm-none', `${name(sel)} has not had to do with anyone yet.`));
    } else if (pairSel) { const who = h('div', 'bm-who'), ul = h('ul', 'bm-list'); who.append(h('b', null, `${name(pairSel.a)} and ${name(pairSel.b)}`)); ul.append(pairRow(pairSel, null)); el.append(who, ul); }
    else if (!pairs.length) el.append(h('p', 'bm-none', 'No two buds have had to do with each other yet.'));
    else {
      const warmest = pairs.filter((p) => p.warm > 0).sort((p, q) => q.warm - p.warm || q.n - p.n).slice(0, 3), coldest = pairs.filter((p) => p.warm < 0).sort((p, q) => p.warm - q.warm || q.n - p.n).slice(0, 3);
      const both = (p) => `${name(p.a)} and ${name(p.b)}`;
      el.append(h('p', 'bm-none', `Tap a bud, or a line, to read how things stand.${warmest.length ? ` Warmest: ${warmest.map(both).join('; ')}.` : ''}${coldest.length ? ` Coldest: ${coldest.map(both).join('; ')}.` : ''}`));
    }
    const row = h('div', 'st-row'), close = h('button', 'st-btn', 'Close'); close.type = 'button'; close.addEventListener('click', () => api.close()); row.append(close); el.append(row);
  }
  function pick(id) { sel = id && island && island.agents[id] ? id : null; pairSel = null; draw(); }
  // (a new view of the island while the map is open: the same bud or pair stays picked)
  function show(is) { island = is; if (sel && !(is && is.agents[sel])) sel = null; if (pairSel) { const k = pairSel; pairSel = pairsOf((is && is.agents) || {}).find((p) => p.a === k.a && p.b === k.b) || null; } draw(); }
  return { el, show, pick };
}
