// The island as a story you can watch (the terrarium run).
//
// The server sends a typed event for everything that happens (lib/resolve.js), each with its time and place. This file
// plays them out on the island: a conversation appears as speech bubbles, one line at a time; a gift, a loan or a fee
// is a thing passing from one bud to the other; a finished building or home gets a flourish. A caption says what is
// happening in one plain line (js/story-lines.js), and in story mode the camera goes to the most interesting thing
// going on. A strip shows the threads that have started and not finished. Opening the page after a while away offers
// the biggest moments that were missed, played back on the island.
//
// All of this is for the people watching. None of it goes back to the buds, and nothing is invented: every caption is
// built from what the island recorded. What counts as interesting only decides where the camera looks.
import { lineOf, scoreOf } from '/js/story-lines.js';
import { createBondMap, MAP_CSS } from '/js/island-map.js';

const CUT_AT = 4;        // an event this weighty gets the camera (when nobody is steering it)
const CAPTION_AT = 3;    // and one this weighty gets a caption
const IDLE_S = 15;       // after someone moves the camera themselves, the director waits this long
const SPAN_S = 100;      // a turn's events are spread over about this long (a turn comes every two minutes)
const LINE_S = 3.4;      // one line of a conversation
const POPS = { repay: '↩️', unpaid: '⏳', seized: '📜', forgive: '🕊️', extend: '⏳', promise: '🤞', due: '⏳', kept: '🤝', broken: '💔', propose: '📌', vote: '🗳️', decided: '📣', group: '🚩', join: '🚩', terms: '🏷️', offer: '🤝', wish: '💭', build: '🔨', homeput: '🔨', visit: '🚪', store: '📦', take: '📦' };
const CSS = `
#story { position: fixed; inset: 0; z-index: 6; pointer-events: none; font: inherit; color: #2A2030; }
#story[hidden] { display: none; }
/* while a run is on, a bud's label is just its name: what it is doing is acted out, captioned, and on its card */
body.story-live .tag[data-doing]::after { display: none !important; }
#story button { font: inherit; cursor: pointer; }
.st-top { position: absolute; left: 50%; top: calc(env(safe-area-inset-top, 0px) + 58px); transform: translateX(-50%); display: flex; gap: 8px; align-items: center; pointer-events: auto; }
.st-day, .st-mode { padding: 7px 13px; border-radius: 999px; border: 0; background: rgba(255, 255, 255, .88); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); box-shadow: 0 2px 10px rgba(40, 30, 60, .14); font-size: 13px; font-weight: 600; white-space: nowrap; }
.st-mode { color: #6B6478; }
.st-mode[aria-pressed="true"] { background: #7B6CF6; color: #fff; }
.st-mode::before { content: '▶ '; font-size: 10px; vertical-align: 1px; }
.st-mode:focus-visible, .st-chip:focus-visible, .st-btn:focus-visible { outline: 3px solid #2A2030; outline-offset: 2px; }
.st-strip { position: absolute; left: 0; right: 58px; top: calc(env(safe-area-inset-top, 0px) + 100px); display: flex; gap: 7px; padding: 4px 12px 8px; overflow-x: auto; scrollbar-width: none; pointer-events: auto; -webkit-mask-image: linear-gradient(90deg, #000 88%, transparent); mask-image: linear-gradient(90deg, #000 88%, transparent); }
.st-strip::-webkit-scrollbar { display: none; }
.st-strip[hidden] { display: none; }
.st-chip { flex: none; max-width: min(74vw, 330px); padding: 6px 12px 6px 10px; border-radius: 999px; border: 0; background: rgba(255, 255, 255, .86); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); box-shadow: 0 2px 8px rgba(40, 30, 60, .12); font-size: 12.5px; color: #2A2030; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-chip::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 7px; background: #9A93A8; }
.st-chip.loan::before, .st-chip.promise::before { background: #E0A63A; } .st-chip.unpaid::before, .st-chip.cold::before { background: #D2553F; }
.st-chip.map { font-weight: 600; } .st-chip.map::before { background: none; width: auto; height: auto; margin-right: 6px; content: '◍'; color: #D9622B; font-size: 13px; vertical-align: -1px; }
.st-chip.build::before, .st-chip.home::before { background: #4FA36C; } .st-chip.vote::before { background: #4A86D8; } .st-chip.low::before { background: #7F8AA8; }
.st-thread { position: absolute; left: 50%; top: calc(env(safe-area-inset-top, 0px) + 146px); transform: translateX(-50%); width: min(92vw, 440px); padding: 11px 14px; border-radius: 14px; background: rgba(255, 255, 255, .95); box-shadow: 0 6px 22px rgba(40, 30, 60, .2); font-size: 14px; line-height: 1.4; pointer-events: auto; }
.st-thread[hidden] { display: none; }
.st-thread span { color: #5A5368; }
.st-cap { position: absolute; left: 50%; bottom: calc(env(safe-area-inset-bottom, 0px) + 104px); transform: translate(-50%, 8px); width: max-content; max-width: min(92vw, 540px); padding: 10px 16px; border-radius: 16px; background: rgba(34, 28, 46, .84); color: #fff; font-size: 15.5px; line-height: 1.35; text-align: center; opacity: 0; transition: opacity .35s ease, transform .35s ease; text-wrap: balance; }
.st-cap.show { opacity: 1; transform: translate(-50%, 0); }
.st-card { position: absolute; left: 50%; top: 38%; transform: translate(-50%, -50%) scale(.96); padding: 14px 30px; border-radius: 22px; background: rgba(34, 28, 46, .78); color: #fff; font-size: 30px; font-weight: 700; letter-spacing: .01em; opacity: 0; transition: opacity .6s ease, transform .6s ease; white-space: nowrap; }
.st-card.show { opacity: 1; transform: translate(-50%, -50%) scale(1); }
.st-away { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(92vw, 430px); max-height: 76vh; overflow: auto; padding: 18px 18px 14px; border-radius: 20px; background: #fff; box-shadow: 0 14px 44px rgba(40, 30, 60, .3); pointer-events: auto; }
.st-away[hidden] { display: none; }
.st-away h3 { margin: 0 0 10px; font-size: 18px; }
.st-away ul { margin: 0 0 14px; padding: 0; list-style: none; display: grid; gap: 9px; }
.st-away li { font-size: 14.5px; line-height: 1.4; }
.st-away li b { display: block; font-size: 12px; font-weight: 600; color: #7A7388; letter-spacing: .02em; }
.st-away .st-text { margin: 0 0 12px; font-size: 14.5px; line-height: 1.5; }
.st-away details { margin: 0 0 12px; font-size: 14px; } .st-away summary { cursor: pointer; font-weight: 600; padding: 3px 0; } .st-away details ul { margin-top: 8px; }
.st-days { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 12px; } .st-days .st-btn { padding: 6px 12px; font-size: 13px; } .st-days .st-btn[aria-current="true"] { background: #2A2030; color: #fff; }
.st-day { cursor: pointer; color: #2A2030; }
.st-row { display: flex; gap: 8px; justify-content: flex-end; }
.st-btn { padding: 9px 16px; border-radius: 999px; border: 0; background: #EEEAF6; color: #2A2030; font-size: 14px; font-weight: 600; }
.st-btn.primary { background: #7B6CF6; color: #fff; }
.st-fx { position: absolute; inset: 0; overflow: hidden; }
.st-fly { position: absolute; left: 0; top: 0; font-size: 22px; line-height: 1; will-change: transform, opacity; filter: drop-shadow(0 2px 3px rgba(0, 0, 0, .25)); }
@media (prefers-reduced-motion: reduce) { .st-cap, .st-card { transition: none; } }
`;

export function createStory(api) {
  const $ = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const style = $('style'); style.textContent = CSS + MAP_CSS; document.head.append(style);
  const root = $('div'), top = $('div', 'st-top'), day = $('button', 'st-day'), mode = $('button', 'st-mode', 'Story'), strip = $('div', 'st-strip'), thread = $('div', 'st-thread'), cap = $('div', 'st-cap'), card = $('div', 'st-card'), away = $('div', 'st-away'), fx = $('div', 'st-fx');
  root.id = 'story'; root.hidden = true; mode.type = 'button'; day.type = 'button'; day.title = 'The days so far';
  day.addEventListener('click', () => { const all = (island && island.recaps) || []; if (all.length) showRecap(all.at(-1)); else { away.textContent = ''; away.append($('h3', null, 'The days so far'), $('p', 'st-text', 'No day has finished yet. Each morning, the day before is written down here: what happened, plainly, and a line for each bud.')); const row = $('div', 'st-row'), close = $('button', 'st-btn', 'Close'); close.type = 'button'; close.addEventListener('click', () => { away.hidden = true; }); row.append(close); away.append(row); away.hidden = false; } }); thread.hidden = true; away.hidden = true; strip.hidden = true;
  cap.setAttribute('aria-live', 'polite'); fx.setAttribute('aria-hidden', 'true'); away.setAttribute('role', 'dialog'); away.setAttribute('aria-label', 'What happened on the island');
  strip.setAttribute('aria-label', 'What is going on');
  top.append(day, mode); root.append(fx, top, strip, thread, card, cap, away); document.body.append(root);

  let island = null, first = true, on = true, lastCut = -99, holdUntil = 0, lastUser = -1e9, capUntil = 0, capScore = 0, replaying = false, threadTimer = 0;
  const queue = [], timers = [], flying = [], seen = new Set();
  try { on = localStorage.getItem('budStoryMode') !== 'off'; } catch (e) { /* private window */ }
  mode.setAttribute('aria-pressed', String(on));
  mode.title = 'Story mode: the camera goes to what is happening. Move the camera yourself and it waits.';
  mode.addEventListener('click', () => { on = !on; mode.setAttribute('aria-pressed', String(on)); lastUser = -1e9; try { localStorage.setItem('budStoryMode', on ? 'on' : 'off'); } catch (e) { /* fine */ } });
  // somebody steering the camera themselves: the director stands back for a while
  const touched = () => { lastUser = performance.now(); };
  queueMicrotask(() => { const c = api.canvas(); if (c) for (const ev of ['pointerdown', 'wheel', 'touchstart']) c.addEventListener(ev, touched, { passive: true }); });

  const now = () => api.T(), key = (e) => `${e.at}:${e.i}:${e.k}`;
  const directing = () => on && away.hidden && !api.busy() && performance.now() - lastUser > IDLE_S * 1000;
  const later = (secs, fn) => timers.push({ at: now() + secs, fn });

  function caption(text, secs, score = 5) {
    if (!text) return; const t = now();
    if (t < capUntil - 0.4 && score < capScore) return;   // something weightier is on screen
    if (api.busy() || !away.hidden) return;               // a card or a panel has the screen
    cap.textContent = text; cap.classList.add('show'); capUntil = t + secs; capScore = score;
  }
  function chapter(text) { card.textContent = text; card.classList.add('show'); later(3.2, () => card.classList.remove('show')); }
  // (the camera follows a thing with a height: a place on the ground is given one, or the picture is lost)
  function cut(thing, secs) { if (!thing || !Number.isFinite(thing.x) || !Number.isFinite(thing.z)) return; api.focusOn(Number.isFinite(thing.y) ? thing : { x: thing.x, y: 0, z: thing.z }, secs); lastCut = now(); holdUntil = now() + secs; }

  /* ---------- things that move: a gift crossing between two buds, a mark rising over one, a flourish at a place ---------- */
  function fly(a, b, icon, n = 1) { if (!a || !b || !icon || !api.seen(a) || !api.seen(b)) return; for (let i = 0; i < Math.min(3, n || 1); i++) { const el = $('span', 'st-fly', icon); fx.append(el); flying.push({ el, a, b, t: -i * 0.2, dur: 1.15 }); } }
  function pop(bud, icon) { if (!bud || !icon || !api.seen(bud)) return; const el = $('span', 'st-fly', icon); fx.append(el); flying.push({ el, a: bud, b: bud, t: 0, dur: 1.9, rise: true }); }
  function burst(spot, icon) { if (!spot) return; for (let i = 0; i < 6; i++) { const el = $('span', 'st-fly', icon), ang = (i / 6) * Math.PI * 2; fx.append(el); flying.push({ el, p: { x: spot.x + Math.cos(ang) * 1.3, z: spot.z + Math.sin(ang) * 1.3 }, t: -i * 0.09, dur: 1.7, rise: true }); } }
  function moveFx(dt) {
    for (const f of flying) {
      f.t += dt; const k = Math.max(0, Math.min(1, f.t / f.dur)); let x, y, z;
      if (f.p) { x = f.p.x; z = f.p.z; y = 1.2 + k * 1.8; }
      else { x = f.a.x + (f.b.x - f.a.x) * k; z = f.a.z + (f.b.z - f.a.z) * k; y = api.heightOf(f.a) + (f.rise ? 0.2 + k * 1.3 : Math.sin(k * Math.PI) * 1.5); }
      const s = api.toScreen(x, y, z);
      f.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -50%)`;
      f.el.style.opacity = f.t < 0 || !s.on ? '0' : f.rise ? String(1 - k * k) : k > 0.9 ? String((1 - k) * 10) : '1';
    }
    for (let i = flying.length - 1; i >= 0; i--) if (flying[i].t >= flying[i].dur) { flying[i].el.remove(); flying.splice(i, 1); }
  }

  /* ---------- playing one event out ---------- */
  // where to look for an event: a bud that can be seen, else the place, else the home of the bud it is about
  // (two buds out in the open together: the spot between them, so both are in the picture)
  const thingFor = (e) => { const a = e.who && api.byId(e.who), b = e.with && api.byId(e.with), sa = a && api.seen(a), sb = b && api.seen(b); return sa && sb ? { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 } : sa ? a : sb ? b : e.place ? api.spotOf(e.place) : e.who ? api.homeSpot(e.who) : null; };
  function play(e, replay) {
    const s = e.s ?? scoreOf(e), a = e.who && api.byId(e.who), b = e.with && api.byId(e.with), lines = e.lines || [];
    const line = e.line || lineOf(e, api.nameOf, api.bname), hold = e.k === 'talk' ? Math.max(6, lines.length * LINE_S + 1.5) : s >= 8 ? 8 : 6;
    const camera = replay || (s >= CUT_AT && directing() && now() >= holdUntil - 0.5);
    if (e.k === 'dawn') { chapter(`Day ${e.day}`); return; }
    if (camera) cut(thingFor(e), hold + 1);
    if (e.k === 'talk') {
      const shown = !!a && !!b && api.seen(a) && api.seen(b);   // out in the open: the lines appear over the two of them
      lines.forEach((l, j) => later(j * LINE_S, () => { const sp = api.byId(l.who); if (shown && sp) api.say(sp, l.text, LINE_S * 1000 - 200); else if (camera || s >= CUT_AT) caption(`${api.nameOf(l.who)}: “${l.text}”`, LINE_S - 0.1, s + 1); }));
      if (shown && (camera || s >= CAPTION_AT)) caption(line, Math.min(hold, 5), s);
      return;
    }
    if ((e.k === 'give' || e.k === 'fee' || e.k === 'sale' || e.k === 'repay') && e.what) fly(a, b, api.icon(e.what), e.n);
    else if (e.k === 'loan' && e.what) { fly(a, b, api.icon(e.what), e.n); later(1.1, () => pop(b || a, '📜')); }
    else if (e.k === 'swap' && e.gave) { fly(a, b, api.icon(e.gave.what), e.gave.n); fly(b, a, api.icon(e.got.what), e.got.n); }
    else if (e.k === 'gather' && e.what) pop(a, api.icon(e.what));
    else if (e.k === 'built') burst(api.spotOf(e.place), '✨');
    else if (e.k === 'home') burst(api.homeSpot(e.who), '✨');
    else if (POPS[e.k]) pop(a, POPS[e.k]);
    if (s >= CAPTION_AT || replay) caption(line, hold - 1, s);
  }
  // a turn's events, in the order they happened, spread over the time until the next turn
  function schedule(list) {
    const n = list.length; if (!n) return;
    const span = Math.min(SPAN_S, Math.max(10, n * 5)), t0 = now() + 1.5;
    list.forEach((e, i) => queue.push({ e, at: t0 + (i / n) * span }));
    queue.sort((x, y) => x.at - y.at);
  }
  // nothing weighty going on: look in on a bud that is out and about
  function idle() {
    const out = [...Object.keys(island.agents)].map((id) => api.byId(id)).filter((b) => b && api.seen(b));
    if (!out.length) return; const b = out[Math.floor(Math.random() * out.length)], did = api.doing(b);
    cut(b, 9); if (did) caption(`${api.nameOf(b.data.id)} ${did}.`, 6, 1);
  }

  /* ---------- the threads that have started and not finished ---------- */
  function drawStrip(list) {
    strip.textContent = ''; strip.hidden = false;
    { const c = $('button', 'st-chip map', 'Who’s close'); c.type = 'button'; c.title = 'The relationship map: every bud a dot, a line for each pair that have had to do with each other'; c.addEventListener('click', showBonds); strip.append(c); }
    for (const s of list.slice(0, 5)) { const c = $('button', `st-chip ${s.kind}`, s.text); c.type = 'button'; c.setAttribute('role', 'listitem'); c.addEventListener('click', () => openThread(s)); strip.append(c); }
  }
  function openThread(s) {
    thread.textContent = ''; thread.append($('b', null, s.text + '. '), $('span', null, s.pending ? s.pending.replace(/^./, (c) => c.toUpperCase()) + '.' : '')); thread.hidden = false;
    clearTimeout(threadTimer); threadTimer = setTimeout(() => { thread.hidden = true; }, 8000);
    const a = s.who && api.byId(s.who), b = s.with && api.byId(s.with), thing = a && api.seen(a) ? a : b && api.seen(b) ? b : s.at ? api.spotOf(s.at) : s.who ? api.homeSpot(s.who) : null;
    if (thing) cut(thing, 9);
  }

  /* ---------- the relationship map (js/island-map.js): who is close to whom, in the buds' own words ---------- */
  const bonds = createBondMap({ nameOf: api.nameOf, close: () => { away.hidden = true; }, follow: (id) => { away.hidden = true; const b = api.byId(id); if (b) api.open(b); } });
  function showBonds() { thread.hidden = true; away.textContent = ''; away.append(bonds.el); bonds.show(island); away.hidden = false; away.scrollTop = 0; }

  /* ---------- the daily recap: yesterday told plainly (lib/orchestrator.js), with its moments to play back ---------- */
  function playBack(list, after) {
    away.hidden = true; replaying = true; let t = 0.4;
    capUntil = 0; capScore = 0; cap.classList.remove('show');   // (asked for: it takes the screen from whatever caption was up)
    for (const h of list) { const secs = h.k === 'talk' ? Math.max(6, (h.lines || []).length * LINE_S + 2) : 7; later(t, () => { chapterless(when(h)); play(h, true); }); t += secs + 1; }
    later(t, () => { replaying = false; caption(after, 4, 9); });
  }
  function showRecap(rc) {
    const all = (island && island.recaps) || [];
    away.textContent = ''; away.append($('h3', null, `Day ${rc.n}: ${rc.title}`));
    if (all.length > 1) { const days = $('div', 'st-days'); for (const d of all) { const b = $('button', 'st-btn', `Day ${d.n}`); b.type = 'button'; b.setAttribute('aria-current', String(d.n === rc.n)); b.addEventListener('click', () => showRecap(d)); days.append(b); } away.append(days); }
    away.append($('p', 'st-text', rc.text));
    if ((rc.buds || []).length) { const det = $('details'), ul = $('ul'); det.append($('summary', null, 'Each bud’s day')); for (const b of rc.buds) { const li = $('li'); li.append($('b', null, b.name), document.createTextNode(b.line)); ul.append(li); } det.append(ul); away.append(det); }
    const row = $('div', 'st-row'), close = $('button', 'st-btn', 'Close'); close.type = 'button'; close.addEventListener('click', () => { away.hidden = true; }); row.append(close);
    if ((rc.moments || []).length) { const go = $('button', 'st-btn primary', 'Play it back'); go.type = 'button'; go.addEventListener('click', () => playBack(rc.moments, 'And now, the island as it is.')); row.append(go); }
    away.append(row); away.hidden = false;
  }

  /* ---------- "while you were away": the biggest moments missed, played back on the island ---------- */
  const when = (h) => `Day ${h.day}, ${new Date(h.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  function welcome(is) {
    let since = 0, read = ''; try { since = Number(localStorage.getItem('budIslandSeen')) || 0; read = localStorage.getItem('budRecapSeen') || ''; } catch (e) { /* private window */ }
    // a day has been written down that this person has not been shown: it comes first
    const last = (is.recaps || []).at(-1), stamp = last ? `${is.run.id || `${is.run.kind}-${is.run.day0}`}:${last.n}` : '';
    if (last && stamp !== read) { try { localStorage.setItem('budRecapSeen', stamp); } catch (e) { /* fine */ } showRecap(last); return; }
    const missed = (is.highlights || []).filter((h) => h.at > since && h.k !== 'dawn').sort((x, y) => y.s - x.s).slice(0, 5).sort((x, y) => x.at - y.at);
    if (!missed.length || (since && Date.now() - since < 10 * 60e3)) return;
    away.textContent = ''; away.append($('h3', null, since ? 'While you were away' : 'So far on the island'));
    const ul = $('ul'); for (const h of missed) { const li = $('li'); li.append($('b', null, when(h)), document.createTextNode(h.line)); ul.append(li); } away.append(ul);
    const row = $('div', 'st-row'), close = $('button', 'st-btn', 'Close'), go = $('button', 'st-btn primary', 'Play it back'); close.type = go.type = 'button';
    close.addEventListener('click', () => { away.hidden = true; });
    go.addEventListener('click', () => playBack(missed, 'And now, the island as it is.'));
    row.append(close, go); away.append(row); away.hidden = false;
  }
  const chapterless = (text) => { day.dataset.live = day.dataset.live || day.textContent; day.textContent = text; later(6.5, () => { if (day.dataset.live) { day.textContent = day.dataset.live; delete day.dataset.live; } }); };

  /* ---------- what world.html calls ---------- */
  function onIsland(is) {
    island = is; const live = !!(is && is.run && is.run.kind); root.hidden = !live; document.body.classList.toggle('story-live', live); if (!live) return;
    const r = is.run, label = r.ended ? `The ${r.kind === 'rehearsal' ? 'rehearsal' : 'run'} is over` : r.waiting ? `Starts at 8am on ${r.day0}` : `Day ${r.day || 1}${r.kind === 'rehearsal' ? ' · rehearsal' : ''}${r.paused ? ' · paused' : is.asleep ? ' · asleep until 8' : ''}`;
    if (day.dataset.live) day.dataset.live = label; else day.textContent = label;
    drawStrip(is.storylines || []);
    if (!away.hidden && bonds.el.isConnected) bonds.show(is);   // (the map, if it is open, keeps up)
    const fresh = (is.events || []).filter((e) => !seen.has(key(e))); for (const e of fresh) seen.add(key(e));
    if (first) { first = false; welcome(is); }   // (what was already there when the page opened is not replayed as if it were new)
    else schedule(fresh);
    try { localStorage.setItem('budIslandSeen', String(Date.now())); } catch (e) { /* private window */ }
  }
  function tick(dt) {
    if (!island || root.hidden) return; const t = now();
    for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= t) { const f = timers[i].fn; timers.splice(i, 1); f(); }
    if (!replaying) while (queue.length && queue[0].at <= t) play(queue.shift().e, false);
    moveFx(dt);
    if ((t > capUntil || api.busy() || !away.hidden) && cap.classList.contains('show')) { cap.classList.remove('show'); capScore = 0; }   // (a card or a panel that is open has the screen)
    if (!replaying && directing() && t > holdUntil + 2 && t - lastCut > 7 && (!queue.length || queue[0].at - t > 5)) idle();
  }
  return { onIsland, tick, play: (e) => play(e, true), isOn: () => on };
}
