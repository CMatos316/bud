// The living island: every bud with a character sheet (lib/sheet.js) acts for itself.
//
// The world moves in turns (one every half hour, 8am to midnight Eastern). Each turn every bud is shown who it is, how
// it feels, where it is, who is about and what it remembers, and picks ONE action. Then this file, not the bud, decides
// what actually happened and writes that into the bud's memory. A bud can't make something true by saying it.
// Once a day each bud reads its day back and writes down what it concluded and what it means to do tomorrow.
//
// Buds are never in danger. Needs that run low make a bud sleepy (it can do less) and the keeper's soup pot at the dock
// always has a plain bowl. What work buys is doing well: a comfortable bud gathers twice as much.
//
// Stored under guilds/{G}: meta/agentWorld (turn, stocks, bill), meta/agentFeed (what just happened),
// agents/{uid} (needs, bag, place, memory, plan), whispers/{id} (every whisper and what the bud then did).
import { db } from './firebase.js';
import { GUILD_ID } from './discord.js';
import { callClaudeUsage, tidy } from './ai.js';
import { allSheets } from './sheet.js';
import { dayKey } from '../js/away.js';

export const FAST = 'claude-haiku-5-5', DEEP = 'claude-sonnet-5-5';
const PRICE = { [FAST]: [0.10, 0.50], [DEEP]: [2, 10] };   // dollars per million tokens, in and out (checked 4 Dec 2026)
export const TURN_MS = 30 * 60e3;
export const budgetCap = () => Number(process.env.AGENT_BUDGET_USD) || 25;

/* ---------- the world's rules ---------- */
export const PLACES = {
  home: { name: 'your home', about: 'rest here to get cozy' },
  square: { name: 'the square, by the fire', about: 'warm, and where buds meet' },
  pond: { name: 'the pond', gives: 'fish', about: 'fish to catch' },
  well: { name: 'the garden by the well', gives: 'berries', about: 'berries to pick' },
  tree: { name: 'the big tree', gives: ['wood', 'glow'], about: 'wood to collect, and glow (starlight the tree keeps)' },
  dock: { name: 'the dock', gives: 'stone', about: 'pebbles on the shore, and the keeper’s soup pot (a plain bowl for anyone, always)' },
  board: { name: 'the notice board', about: 'where news gets pinned' },
};
export const GOODS = { fish: { max: 6, grow: 1, food: 3 }, berries: { max: 8, grow: 1, food: 2 }, wood: { max: 10, grow: 0.5 }, glow: { max: 4, grow: 0.34 }, stone: { max: 12, grow: 1 } };
export const NEEDS = { full: 0.35, cozy: 0.25, company: 0.3, purpose: 0.25 };   // how much each slips per turn (0 to 10)
const BAG_MAX = 12, MEMORY_MAX = 40, FEED_MAX = 60, SLEEPY = 2, WELL = 6, SOUP = 4;
const ACTIONS = ['go', 'gather', 'eat', 'rest', 'soup', 'give', 'talk', 'work'];
const clamp = (v, a = 0, b = 10) => Math.min(b, Math.max(a, v));
const r1 = (v) => Math.round(v * 10) / 10;
export const newAgent = () => ({ needs: { full: 7, cozy: 7, company: 6, purpose: 6 }, bag: {}, at: 'home', memory: [], beliefs: [], plan: '', doing: 'just woke up', say: '', why: '' });
export const newWorld = () => ({ turn: 0, stock: Object.fromEntries(Object.entries(GOODS).map(([k, g]) => [k, g.max])), lastTurnAt: 0, reflected: '', bill: { month: '', usd: 0, calls: 0 } });
export const sleepy = (a) => Object.values(a.needs).some((v) => v < SLEEPY);
const well = (a) => Object.values(a.needs).every((v) => v >= WELL);
const feel = (v) => (v < SLEEPY ? 'very low' : v < 4 ? 'low' : v < WELL ? 'okay' : v < 8.5 ? 'good' : 'great');
const remember = (a, turn, text) => { a.memory = [...a.memory, { t: turn, text: tidy(text, 200) }].slice(-MEMORY_MAX); };

/* ---------- what a bud is shown, and how it answers ---------- */
const ACT_TOOL = {
  name: 'act', description: 'Choose the one thing you do this half hour.',
  input_schema: { type: 'object', properties: {
    do: { type: 'string', enum: ACTIONS, description: 'go: walk somewhere. gather: collect what this place gives. eat: eat food from your bag. rest: at home, or by the fire in the square. soup: at the dock, have a plain bowl. give: hand something from your bag to a bud who is here. talk: say something to a bud who is here. work: do your job.' },
    where: { type: 'string', enum: Object.keys(PLACES), description: 'For go: the place.' },
    what: { type: 'string', enum: Object.keys(GOODS), description: 'For gather, eat or give: which thing.' },
    to: { type: 'string', description: 'For give or talk: the name of a bud who is in the same place as you.' },
    say: { type: 'string', description: 'One short line you say out loud, lowercase, under 100 characters. Leave empty to stay quiet.' },
    why: { type: 'string', description: 'A few words on why, lowercase, under 80 characters. Others can read this.' },
  }, required: ['do', 'why'] },
};
const KIND = 'Buds are small, gentle creatures. Keep everything you say kind and suitable for all ages: no insults, nothing frightening, nothing about the real world outside the island.';
export function sheetText(name, s) {
  return `You are ${name}, a bud living on a small floating island with other buds. ${s.identity}
What you care about: ${s.values.join('; ') || 'you are still working that out'}.${s.wants ? ` What you want most: ${s.wants}.` : ''}${s.avoids ? ` What you would never do: ${s.avoids}.` : ''}
Your job on the island: ${s.role}.${s.ties.length ? `\nHow you stand with others: ${s.ties.map((t) => `${t.name}: ${t.how}`).join('; ')}.` : ''}`;
}
export function turnPrompt(me, ctx) {
  const { a, name, sheet } = me, { world, cast, hour } = ctx;
  const here = cast.filter((c) => c.id !== me.id && c.a.at === a.at), away = cast.filter((c) => c.id !== me.id && c.a.at !== a.at);
  const bag = Object.entries(a.bag).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing';
  const system = `${sheetText(name, sheet)}

How the island works:
- Each half hour you do ONE thing. The island decides what really happens and tells you; you cannot make something true just by saying it.
- You have four feelings from 0 to 10: full, cozy, company, purpose. They slip a little every half hour. Eating fills you (fish +3, berries +2). Resting at home makes you cozy. Time with other buds gives company. Doing your job, gathering and giving give purpose.
- You are always safe. If a feeling gets very low you just get sleepy and can only walk, eat, rest, talk or have soup until it is better. The soup pot at the dock is free but plain.
- When all four feelings are good you gather twice as much. Things run out and grow back slowly, so sharing matters.
- Places: ${Object.entries(PLACES).map(([k, p]) => `${k} (${p.about})`).join('; ')}.
- You can only gather what the place you are in gives, and only give to or talk with a bud in the same place.
${KIND}
Act the way ${name} would, from who you are. Answer by calling the act tool.`;
  const user = `It is ${hour}:00, turn ${world.turn}.
You are at: ${a.at} (${PLACES[a.at].name}).
You feel: ${Object.entries(a.needs).map(([k, v]) => `${k} ${r1(v)} (${feel(v)})`).join(', ')}.${sleepy(a) ? ' You are sleepy.' : well(a) ? ' You feel well: you gather double.' : ''}
Your bag: ${bag}.
Left to gather on the island: ${Object.entries(world.stock).map(([k, n]) => `${k} ${Math.floor(n)}`).join(', ')}.
Here with you: ${here.length ? here.map((c) => `${c.name} (${c.sheet.role}${sleepy(c.a) ? ', sleepy' : ''})`).join(', ') : 'nobody'}.
Elsewhere: ${away.length ? away.map((c) => `${c.name} (${c.sheet.role}) at ${c.a.at}`).join(', ') : 'nobody'}.
${a.plan ? `Your plan for today: ${a.plan}\n` : ''}${a.beliefs.length ? `What you have come to think: ${a.beliefs.join(' | ')}\n` : ''}What you remember lately:
${a.memory.slice(-8).map((m) => `- ${m.text}`).join('\n') || '- (this is your first day living this way)'}${a.whisper && !a.whisper.used ? `\nYour person whispered to you: "${a.whisper.text}". You may follow it or not, as ${name} would.` : ''}
What do you do?`;
  return { system, user };
}

/* ---------- the island decides what really happened ---------- */
// agents: [{ id, name, sheet, a }]; decisions: Map(id → what the act tool returned). Changes world and agents in place;
// returns the feed lines. order is the order buds act in (shuffled by the caller).
export function resolve(world, agents, decisions, order = agents.map((x) => x.id)) {
  const byId = new Map(agents.map((x) => [x.id, x])), byName = new Map(agents.map((x) => [x.name.toLowerCase(), x])), feed = [], turn = world.turn;
  for (const id of order) {
    const me = byId.get(id), d = decisions.get(id); if (!me || !d) continue;
    const a = me.a, act = ACTIONS.includes(d.do) ? d.do : 'rest', what = GOODS[d.what] ? d.what : null, other = byName.get(String(d.to || '').trim().toLowerCase());
    const say = tidy(d.say, 110), why = tidy(d.why, 90), tired = sleepy(a);
    let did = '', ok = true;
    const fail = (text) => { ok = false; did = text; };
    if (tired && ['gather', 'give', 'work'].includes(act)) fail(`was too sleepy to ${act} and dozed instead`);
    else if (act === 'go') { const to = PLACES[d.where] ? d.where : null; if (!to) fail('set off but wasn’t sure where to'); else if (to === a.at) did = `stayed at ${PLACES[to].name}`; else { a.at = to; did = `walked to ${PLACES[to].name}`; } }
    else if (act === 'gather') {
      const gives = [].concat(PLACES[a.at].gives || []), kind = what && gives.includes(what) ? what : gives.length === 1 ? gives[0] : null;
      if (!gives.length) fail(`looked for something to gather at ${PLACES[a.at].name}, but nothing grows there`);
      else if (!kind) fail(`wasn’t sure what to gather at ${PLACES[a.at].name}`);
      else if (world.stock[kind] < 1) fail(`went to gather ${kind}, but there was none left`);
      else if ((a.bag[kind] || 0) >= BAG_MAX) fail(`couldn’t carry any more ${kind}`);
      else { const n = Math.min(well(a) ? 2 : 1, Math.floor(world.stock[kind]), BAG_MAX - (a.bag[kind] || 0)); world.stock[kind] -= n; a.bag[kind] = (a.bag[kind] || 0) + n; a.needs.purpose = clamp(a.needs.purpose + 0.5); did = `gathered ${n} ${kind}`; }
    }
    else if (act === 'eat') { const kind = what && GOODS[what].food && a.bag[what] > 0 ? what : Object.keys(GOODS).find((k) => GOODS[k].food && a.bag[k] > 0); if (!kind) fail('wanted to eat, but had no food in the bag'); else { a.bag[kind]--; a.needs.full = clamp(a.needs.full + GOODS[kind].food); did = `ate ${kind === 'fish' ? 'a fish' : 'some berries'}`; } }
    else if (act === 'rest') { if (a.at === 'home') { a.needs.cozy = clamp(a.needs.cozy + 3); did = 'rested at home'; } else if (a.at === 'square') { a.needs.cozy = clamp(a.needs.cozy + 1.5); a.needs.company = clamp(a.needs.company + 0.5); did = 'warmed up by the fire'; } else { a.needs.cozy = clamp(a.needs.cozy + 0.5); did = `sat down for a bit at ${PLACES[a.at].name}`; } }
    else if (act === 'soup') { if (a.at !== 'dock') fail('wanted soup, but the pot is at the dock'); else { a.needs.full = Math.max(a.needs.full, SOUP); did = 'had a plain bowl of the keeper’s soup'; } }
    else if (act === 'give') {
      if (!other || other.id === id) fail('wanted to give something, but wasn’t sure to whom');
      else if (other.a.at !== a.at) fail(`wanted to give ${other.name} something, but ${other.name} wasn’t there`);
      else if (!what || !(a.bag[what] > 0)) fail(`wanted to give ${other.name} ${what || 'something'}, but had none`);
      else if ((other.a.bag[what] || 0) >= BAG_MAX) fail(`offered ${other.name} ${what}, but ${other.name} couldn’t carry more`);
      else { a.bag[what]--; other.a.bag[what] = (other.a.bag[what] || 0) + 1; a.needs.company = clamp(a.needs.company + 1); a.needs.purpose = clamp(a.needs.purpose + 1); other.a.needs.company = clamp(other.a.needs.company + 1); did = `gave ${other.name} 1 ${what}`; remember(other.a, turn, `${me.name} gave you 1 ${what}.${say ? ` ${me.name} said: "${say}"` : ''}`); }
    }
    else if (act === 'talk') {
      if (!other || other.id === id) fail('wanted to talk, but wasn’t sure to whom');
      else if (other.a.at !== a.at) fail(`went to talk to ${other.name}, but ${other.name} wasn’t there`);
      else if (!say) fail(`stood near ${other.name} and couldn’t think what to say`);
      else { a.needs.company = clamp(a.needs.company + 2); other.a.needs.company = clamp(other.a.needs.company + 1); did = `talked with ${other.name}`; remember(other.a, turn, `${me.name} said to you: "${say}"`); }
    }
    else if (act === 'work') { a.needs.purpose = clamp(a.needs.purpose + 2.5); did = `worked (${tidy(me.sheet.role, 40)})`; }
    Object.assign(a, { doing: did, say: ok || act === 'talk' ? say : '', why, lastOk: ok });
    remember(a, turn, `You ${did}.${a.say ? ` You said: "${a.say}"` : ''}`);
    feed.push({ t: turn, who: id, name: me.name, text: did, say: a.say, why, ok });
    if (a.whisper && !a.whisper.used) { a.whisper.used = true; a.whisper.did = did; }
  }
  // the half hour passes: feelings slip, and what was taken grows back a little
  for (const { a } of agents) for (const [k, slip] of Object.entries(NEEDS)) a.needs[k] = r1(clamp(a.needs[k] - slip));
  for (const [k, g] of Object.entries(GOODS)) world.stock[k] = Math.min(g.max, r1(world.stock[k] + g.grow));
  return feed;
}

/* ---------- the end of the day: what it made of it ---------- */
const REFLECT_TOOL = {
  name: 'reflect', description: 'Write down what you make of your day.',
  input_schema: { type: 'object', properties: {
    beliefs: { type: 'array', items: { type: 'string' }, description: 'Up to five short things you now think about the island, yourself or particular buds, lowercase, each under 90 characters. Keep older ones that still hold; drop ones that no longer do.' },
    plan: { type: 'string', description: 'What you mean to do tomorrow, in one or two short sentences, lowercase, under 160 characters.' },
    summary: { type: 'string', description: 'Your day in one sentence, lowercase, under 140 characters.' },
  }, required: ['beliefs', 'plan', 'summary'] },
};
export function reflectPrompt(me) {
  const { a, name, sheet } = me;
  return { system: `${sheetText(name, sheet)}\n\nThe day is over. Read back what happened and write down what you make of it, as ${name} would: what you now think of the island and of particular buds, and what you mean to do tomorrow. Only conclude things from what actually happened. ${KIND} Answer by calling the reflect tool.`,
    user: `What you thought before: ${a.beliefs.join(' | ') || 'nothing yet'}\n\nYour day:\n${a.memory.map((m) => `- ${m.text}`).join('\n')}` };
}
export function applyReflection(a, out, day) {
  a.beliefs = [...new Set((Array.isArray(out.beliefs) ? out.beliefs : []).map((b) => tidy(b, 100)).filter(Boolean))].slice(0, 5);
  a.plan = tidy(out.plan, 180);
  const sum = tidy(out.summary, 160); a.memory = [...a.memory.slice(-6), ...(sum ? [{ t: 0, text: `Yesterday (${day}): ${sum}` }] : [])];
}

/* ---------- running it ---------- */
const guild = () => db().collection('guilds').doc(GUILD_ID);
const worldRef = () => guild().collection('meta').doc('agentWorld'), feedRef = () => guild().collection('meta').doc('agentFeed');
const agentsCol = () => guild().collection('agents');
const hourET = (ms) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms)));
function charge(world, model, usage, now) {
  const month = new Date(now).toISOString().slice(0, 7), [pin, pout] = PRICE[model] || PRICE[DEEP];
  if (world.bill.month !== month) world.bill = { month, usd: 0, calls: 0 };
  world.bill.usd = Math.round((world.bill.usd + (usage.in * pin + usage.out * pout) / 1e6) * 1e6) / 1e6; world.bill.calls++;
}
async function inGroups(list, size, fn) { for (let i = 0; i < list.length; i += size) await Promise.all(list.slice(i, i + size).map(fn)); }

// One turn of the whole island. Safe to call too often: it does nothing outside waking hours, sooner than 20 minutes
// after the last turn, or once the month's budget is spent. { force } skips the clock (tests, and a manual first turn).
export async function runTurn({ now = Date.now(), force = false, rand = Math.random } = {}) {
  const hour = hourET(now);
  const wsnap = await worldRef().get(), world = { ...newWorld(), ...(wsnap.exists ? wsnap.data() : {}) };
  if (world.paused && !force) return { ran: false, why: 'paused' };
  if (!force && (hour < 8)) return { ran: false, why: 'asleep until 8am' };
  if (!force && now - (world.lastTurnAt || 0) < 20 * 60e3) return { ran: false, why: 'too soon' };
  if (world.bill.month === new Date(now).toISOString().slice(0, 7) && world.bill.usd >= budgetCap()) return { ran: false, why: `this month’s budget ($${budgetCap()}) is spent` };
  // claim the turn before the slow part, so two calls at once don't both run it
  const claimed = await db().runTransaction(async (tx) => { const s = await tx.get(worldRef()), last = s.exists ? s.get('lastTurnAt') || 0 : 0; if (!force && now - last < 20 * 60e3) return false; tx.set(worldRef(), { lastTurnAt: now }, { merge: true }); return true; });
  if (!claimed) return { ran: false, why: 'too soon' };
  world.lastTurnAt = now;

  const [sheets, budSnap, agentSnap] = await Promise.all([allSheets(), guild().collection('buds').select('trueName', 'nickname').limit(200).get(), agentsCol().get()]);
  const saved = new Map(agentSnap.docs.map((d) => [d.id, d.data()]));
  const cast = budSnap.docs.filter((d) => sheets.get(d.id)).map((d) => ({ id: d.id, name: String(d.get('nickname') || d.get('trueName') || 'a bud').slice(0, 24), sheet: sheets.get(d.id), a: { ...newAgent(), ...(saved.get(d.id) || {}) } }));
  if (!cast.length) { return { ran: false, why: 'no bud has a character sheet yet' }; }

  // a new day: everyone reads yesterday back first (the deeper model), then the day starts
  const today = dayKey(now); let reflected = 0;
  if (world.reflected !== today) {
    if (world.reflected) await inGroups(cast.filter((c) => c.a.memory.length >= 2), 6, async (c) => {
      try { const p = reflectPrompt(c), r = await callClaudeUsage({ model: DEEP, system: p.system, messages: [{ role: 'user', content: p.user }], tool: REFLECT_TOOL, maxTokens: 500 }); charge(world, DEEP, r.usage, now); applyReflection(c.a, r.input, world.reflected); reflected++; }
      catch (err) { console.error('reflection failed for', c.id, err.message); }
    });
    world.reflected = today;
  }

  world.turn++;
  const decisions = new Map(), ctx = { world, cast, hour };
  await inGroups(cast, 8, async (c) => {
    try { const p = turnPrompt(c, ctx), r = await callClaudeUsage({ model: FAST, system: p.system, messages: [{ role: 'user', content: p.user }], tool: ACT_TOOL, maxTokens: 220 }); charge(world, FAST, r.usage, now); decisions.set(c.id, r.input); }
    catch (err) { if (err.code === 'no-key') throw err; console.error('turn failed for', c.id, err.message); }
  });
  const order = cast.map((c) => c.id); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const whispered = cast.filter((c) => c.a.whisper && !c.a.whisper.used);
  const feed = resolve(world, cast, decisions, order);

  const fsnap = await feedRef().get(), old = (fsnap.exists && fsnap.get('items')) || [];
  await Promise.all([
    worldRef().set(world),
    feedRef().set({ items: [...feed.map((f) => ({ ...f, at: now })).reverse(), ...old].slice(0, FEED_MAX) }),
    ...cast.map((c) => agentsCol().doc(c.id).set(c.a)),
    // the whisper log: what was whispered, and what the bud did next
    ...whispered.map((c) => guild().collection('whispers').doc(`${c.id}_${c.a.whisper.at}`).set({ uid: c.id, bud: c.name, text: c.a.whisper.text, at: c.a.whisper.at, turn: world.turn, did: c.a.whisper.did || '', said: c.a.say || '', why: c.a.why || '' }, { merge: true })),
  ]);
  return { ran: true, turn: world.turn, buds: cast.length, acted: decisions.size, reflected, bill: world.bill };
}

/* ---------- what the island page is shown ---------- */
export async function agentsView(me) {
  const [w, f, snap] = await Promise.all([worldRef().get(), feedRef().get(), agentsCol().get()]);
  if (!w.exists) return null;
  const world = w.data(), agents = {};
  for (const d of snap.docs) { const a = d.data(); agents[d.id] = { at: a.at, doing: a.doing, say: a.say || '', why: a.why || '', needs: a.needs, bag: a.bag || {}, sleepy: sleepy(a), plan: a.plan || '', beliefs: a.beliefs || [], lately: (a.memory || []).slice(-5).map((m) => m.text), ...(d.id === me ? { whisper: a.whisper ? { text: a.whisper.text, day: a.whisper.day, used: !!a.whisper.used, did: a.whisper.did || '' } : null } : {}) }; }
  return { turn: world.turn, at: world.lastTurnAt, stock: world.stock, agents, feed: ((f.exists && f.get('items')) || []).slice(0, 24) };
}

/* ---------- a whisper from a bud's own person: one a day, logged ---------- */
export async function whisper(uid, raw, now = Date.now()) {
  const text = tidy(String(raw ?? '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' '), 140), day = dayKey(now);
  if (!text) return { error: 'say something first', status: 400 };
  const ref = agentsCol().doc(uid);
  const res = await db().runTransaction(async (tx) => {
    const s = await tx.get(ref); if (!s.exists) return { error: 'your bud isn’t living on the island yet', status: 409 };
    const a = s.data(); if (a.whisper && a.whisper.day === day) return { error: 'one whisper a day', status: 429 };
    tx.set(ref, { ...a, whisper: { text, day, at: now, used: false } }); return { ok: true, whisper: { text, day, used: false, did: '' } };
  });
  if (res.ok) await guild().collection('whispers').doc(`${uid}_${now}`).set({ uid, text, at: now, did: '' });
  return res;
}
