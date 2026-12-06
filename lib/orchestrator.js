// The orchestrator: one stronger mind above the buds, once a day.
//
// It has three jobs, and none of them is deciding what a bud does:
//   architect    buds wish for things (the wish action). It turns what several of them want into a real building:
//                a name, a cost, a place that fits the town, an effect from a short fixed menu, and a look put together
//                from a kit of parts, so the island page can draw something nobody coded.
//   maker        a building may come with something to make there (a recipe): bread, a blanket, a kite.
//   storyteller  now and then it starts a situation: something for the buds to deal with, with an ending that depends
//                on what they do. And every day it writes a short chapter of what has been happening.
//
// Nothing it designs touches the island until a person approves it. Each proposal is posted to a private Discord
// channel (ISLAND_ADMIN_CHANNEL_ID in Vercel) with Approve and Reject buttons; approved ones are applied on the next
// turn. It cannot make or repeal laws, touch the bedrock, or give anything to one bud. Buds can still vote to change
// their own rules around whatever it adds. It rests while a weekly experiment is running, so the two don't blur.
// Stored: guilds/{G}/orchestra/{id} (each proposal and what became of it); the daily chapter lives on the world.
import { db } from './firebase.js';
import { GUILD_ID, discordApi } from './discord.js';
import { callClaudeUsage, tidy } from './ai.js';
import { dayKey } from '../js/away.js';

/* ---------- what it may choose from (the island page draws from the same lists: world.html) ---------- */
export const PLOTS = {   // where added buildings may go, how many each place can take, and what belongs there
  works: { room: 3, about: 'making and storing: workshops, kilns, sheds' },
  market: { room: 3, about: 'trading, eating and meeting: stalls, bakeries, cafes' },
  well: { room: 1, about: 'growing things' },
  pond: { room: 1, about: 'water and fishing' },
  tree: { room: 1, about: 'wood, glow and quiet' },
  dock: { room: 1, about: 'the shore and the sea of clouds' },
  board: { room: 1, about: 'news, learning, deciding' },
  square: { room: 1, about: 'the middle of town: something small and shared' },
};
export const LOOK = {
  body: ['box', 'round', 'tall', 'open'],
  wall: ['cream', 'sand', 'rose', 'sky', 'mint', 'lilac', 'wood'],
  roof: ['gable', 'cone', 'flat', 'awning', 'dome'],
  roofColor: ['terracotta', 'slate', 'moss', 'plum', 'straw', 'teal'],
  props: ['chimney', 'sign', 'barrels', 'crates', 'lantern', 'flowers', 'flag', 'bench', 'oven', 'loom', 'anvil', 'books', 'telescope', 'net'],
};
const NEED_KEYS = ['full', 'cozy', 'company', 'purpose'], BASE = ['fish', 'berries', 'wood', 'glow', 'stone'];
const EFFECTS = ['rest', 'grow', 'gather', 'slow', 'recipe', 'none'], STORY_KINDS = ['visitor', 'lost', 'festival', 'repair', 'mystery', 'gift', 'weather'], GOALS = ['collect', 'build', 'meet', 'none'];
const MAX_ADDED = 16, MAX_GOODS = 12;
const slug = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24);
const int = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));
const pickOf = (v, list, d = list[0]) => (list.includes(v) ? v : d);
const emoji = (v) => { const m = String(v ?? '').match(/\p{Extended_Pictographic}(️|‍\p{Extended_Pictographic})*/u); return m ? m[0] : '🎁'; };

/* ---------- checking what it hands back: anything outside the limits is clamped, anything senseless is dropped ---------- */
export function checkBlueprint(raw, world) {
  const name = tidy(raw?.name, 28), key = 'x_' + slug(name), bp = world.bp || {}, taken = (place) => Object.values(bp).filter((b) => b.at === place).length;
  if (!name || key === 'x_' || bp[key] || Object.keys(bp).length >= MAX_ADDED) return null;
  const at = PLOTS[raw?.place] && taken(raw.place) < PLOTS[raw.place].room ? raw.place : Object.keys(PLOTS).find((p) => taken(p) < PLOTS[p].room);
  if (!at) return null;
  let cost = { wood: int(raw?.cost?.wood, 0, 14), stone: int(raw?.cost?.stone, 0, 12), glow: int(raw?.cost?.glow, 0, 6) };
  if (cost.wood + cost.stone + cost.glow < 6) cost.wood = 6 - cost.stone - cost.glow;       // nothing is free
  cost = Object.fromEntries(Object.entries(cost).filter(([, n]) => n > 0));
  const e = raw?.effect || {}, type = pickOf(e.type, EFFECTS, 'none'); let effect = { type: 'none' }, recipe = null, good = null;
  if (type === 'rest') effect = { type, need: pickOf(e.need, NEED_KEYS, 'cozy'), amount: int(e.amount, 1, 3) };
  if (type === 'grow') effect = { type, good: pickOf(e.good, BASE, 'berries'), amount: int(e.amount, 1, 4) };
  if (type === 'gather') effect = { type, good: pickOf(e.good, BASE, 'wood') };
  if (type === 'slow') effect = { type, need: pickOf(e.need, NEED_KEYS, 'cozy'), amount: Math.min(0.04, Math.max(0.01, Math.round((Number(e.amount) || 0.02) * 100) / 100)) };
  if (type === 'recipe') {
    const known = { ...Object.fromEntries(BASE.map((k) => [k, 1])), ...(world.goods || {}) }, r = raw?.recipe || {}, out = tidy(r.output?.name, 20), okey = slug(out);
    const inputs = Object.fromEntries(Object.entries(r.inputs || {}).filter(([k]) => known[k]).slice(0, 3).map(([k, n]) => [k, int(n, 1, 3)]));
    if (out && okey && !known[okey] && Object.keys(inputs).length && Object.keys(world.goods || {}).length < MAX_GOODS) {
      if (Object.values(inputs).reduce((x, y) => x + y, 0) < 2) inputs[Object.keys(inputs)[0]] = 2;     // making always costs at least two things
      good = { key: okey, name: out.toLowerCase(), icon: emoji(r.output?.icon), food: int(r.output?.food, 0, 8), cozy: int(r.output?.cozy, 0, 4) };
      recipe = { at: key, in: inputs, out: okey, n: int(r.makes, 1, 2) }; effect = { type };
    } else effect = { type: 'none' };
  }
  const l = raw?.look || {}, look = { body: pickOf(l.body, LOOK.body), wall: pickOf(l.wall, LOOK.wall), roof: pickOf(l.roof, LOOK.roof), roofColor: pickOf(l.roofColor, LOOK.roofColor), props: [...new Set((Array.isArray(l.props) ? l.props : []).filter((x) => LOOK.props.includes(x)))].slice(0, 3) };
  return { key, name, at, cost, about: tidy(raw?.about, 110) || 'something new for the island', effect, look, recipe, good, wishers: (Array.isArray(raw?.for) ? raw.for : []).map((x) => tidy(x, 24)).filter(Boolean).slice(0, 6), reason: tidy(raw?.reason, 200) };
}
export function checkSituation(raw, world, buds) {
  const title = tidy(raw?.title, 50), tell = tidy(raw?.tell, 220); if (!title || !tell) return null;
  const g = raw?.goal || {}, type = pickOf(g.type, GOALS, 'none'), goods = { ...Object.fromEntries(BASE.map((k) => [k, 1])), ...(world.goods || {}) }, bps = { garden: 1, workshop: 1, storehouse: 1, stall: 1, teahouse: 1, hall: 1, ...(world.bp || {}) };
  let goal = { type: 'none' };
  if (type === 'collect' && goods[g.good] && (world.built || {}).storehouse) goal = { type, good: g.good, n: int(g.n, 2, 20) };
  if (type === 'build' && bps[g.kind] && !(world.built || {})[g.kind]) goal = { type, kind: g.kind };
  if (type === 'meet' && PLOTS[g.place]) goal = { type, place: g.place, n: int(g.n, 2, Math.max(2, buds)) };
  const rw = raw?.reward || {};
  return { title, tell, kind: pickOf(raw?.kind, STORY_KINDS, 'mystery'), days: int(raw?.days, 1, 4), goal, reward: { need: pickOf(rw.need, NEED_KEYS, 'company'), amount: int(rw.amount, 1, 3) }, yes: tidy(raw?.ending_yes, 180) || 'It turned out well.', no: tidy(raw?.ending_no, 180) || 'It passed without much happening.', reason: tidy(raw?.reason, 200) };
}

/* ---------- asking it ---------- */
const PLAN_TOOL = {
  name: 'plan', description: 'What you do for the island today. Leave out blueprint or situation when there is nothing worth adding; most days you add at most one of them.',
  input_schema: { type: 'object', properties: {
    chapter: { type: 'string', description: 'Today’s chapter of the island’s story: what has actually been happening, told warmly in two to four sentences, under 420 characters. Only things in the record. Name buds.' },
    blueprint: { type: 'object', description: 'A new building, only if buds have wished for something like it or plainly need it.', properties: {
      name: { type: 'string', description: 'Its name, two or three words, under 28 characters. e.g. "Bakery", "Kite Loft".' },
      place: { type: 'string', enum: Object.keys(PLOTS) }, about: { type: 'string', description: 'What it is for, under 100 characters.' },
      cost: { type: 'object', properties: { wood: { type: 'integer' }, stone: { type: 'integer' }, glow: { type: 'integer' } }, description: 'What it takes to build. Between 6 and 26 things in all; glow at most 6. A bigger effect should cost more.' },
      effect: { type: 'object', properties: { type: { type: 'string', enum: EFFECTS, description: 'rest: resting at its place raises a feeling (need, amount 1 to 3). grow: more of a gathered thing grows (good, amount 1 to 4). gather: one more of a thing each time it is gathered (good). slow: a feeling slips more slowly for everyone (need, amount 0.01 to 0.04). recipe: something can be made there (give recipe). none: it is simply there.' }, need: { type: 'string', enum: NEED_KEYS }, good: { type: 'string', enum: BASE }, amount: { type: 'number' } }, required: ['type'] },
      recipe: { type: 'object', description: 'Only with effect recipe.', properties: { inputs: { type: 'object', description: 'One to three things that already exist, each 1 to 3. e.g. { "berries": 2, "wood": 1 }' }, output: { type: 'object', properties: { name: { type: 'string', description: 'One or two words, lowercase.' }, icon: { type: 'string', description: 'One emoji.' }, food: { type: 'integer', description: '0 to 8: how filling it is.' }, cozy: { type: 'integer', description: '0 to 4: how cozy using it is.' } }, required: ['name', 'icon'] }, makes: { type: 'integer', description: '1 or 2.' } }, required: ['inputs', 'output'] },
      look: { type: 'object', properties: { body: { type: 'string', enum: LOOK.body }, wall: { type: 'string', enum: LOOK.wall }, roof: { type: 'string', enum: LOOK.roof }, roofColor: { type: 'string', enum: LOOK.roofColor }, props: { type: 'array', items: { type: 'string', enum: LOOK.props }, description: 'Up to three.' } }, required: ['body', 'wall', 'roof', 'roofColor'] },
      for: { type: 'array', items: { type: 'string' }, description: 'The buds whose wishes this answers.' }, reason: { type: 'string', description: 'For the person who approves it: why this, why here, under 200 characters.' },
    }, required: ['name', 'place', 'about', 'cost', 'effect', 'look', 'reason'] },
    situation: { type: 'object', description: 'Something for the buds to deal with, only when the island has gone quiet or something in the record invites it. Never while one is already running.', properties: {
      title: { type: 'string' }, kind: { type: 'string', enum: STORY_KINDS }, tell: { type: 'string', description: 'What every bud hears, under 220 characters. It must not say what any bud should do.' },
      goal: { type: 'object', properties: { type: { type: 'string', enum: GOALS, description: 'collect: n of a good in the storehouse. build: a building gets built (kind). meet: n buds in one place at the same time. none: it just runs its course.' }, good: { type: 'string' }, n: { type: 'integer' }, kind: { type: 'string' }, place: { type: 'string', enum: Object.keys(PLOTS) } }, required: ['type'] },
      days: { type: 'integer', description: '1 to 4.' }, reward: { type: 'object', properties: { need: { type: 'string', enum: NEED_KEYS }, amount: { type: 'integer', description: '1 to 3, for every bud, if they manage it.' } } },
      ending_yes: { type: 'string', description: 'What every bud hears if they manage it.' }, ending_no: { type: 'string', description: 'What they hear if the days run out.' }, reason: { type: 'string' },
    }, required: ['title', 'kind', 'tell', 'goal', 'days', 'ending_yes', 'ending_no', 'reason'] },
  }, required: ['chapter'] },
};
export function planPrompt(world, cast, feed, rejected) {
  const bp = world.bp || {}, free = Object.entries(PLOTS).map(([p, v]) => `${p} (${v.about}; room for ${v.room - Object.values(bp).filter((b) => b.at === p).length} more)`).join('; ');
  const system = `You are the orchestrator of Bud Island: a small floating island where little creatures called buds live their own lives. Each bud is run by its own mind and decides for itself. You never decide for them. You look after the island around them, once a day, in three ways:
1. Architect. Buds can wish for things the island does not have. When several buds want something, or the record shows they plainly need it, design ONE new building that answers it. It must fit the town: each place has a character and limited room. Choose its effect from the menu and keep it modest; choose its look from the kit so that it suits its place and what it is.
2. Maker. A building can come with one thing to make there, from things that already exist. Keep it simple and worth making.
3. Storyteller. When the island has gone quiet, or something in the record invites it, start ONE small situation the buds can respond to in their own way. Never say what any bud should do, never make one bud the villain, never anything frightening. And every day, write the chapter: a warm, true account of what has been happening.
Rules you cannot bend: buds are never in danger; you make no laws and undo none; you give nothing to any one bud; you only use the choices offered. A person approves everything you design before it exists, so say plainly why. Most days the right amount to add is nothing or one thing: an island that changes every day stops meaning anything. If people have turned down an idea, do not offer it again.
Answer by calling the plan tool.`;
  const user = `The buds: ${cast.map((c) => `${c.name} (${c.sheet.role}; wants ${c.sheet.wants || 'nothing in particular'})`).join('; ')}.
Standing: ${Object.keys(world.built || {}).join(', ') || 'nothing yet'}. Being built: ${Object.keys(world.projects || {}).join(', ') || 'nothing'}.
Buildings you have added before: ${Object.values(bp).map((b) => `${b.name} at ${b.at} (${b.about})${(world.built || {})[b.key] ? ', built' : ', not built yet'}`).join('; ') || 'none'}.
Things that can be made: ${(world.recipes || []).map((r) => `${r.out} from ${Object.entries(r.in).map(([k, n]) => `${n} ${k}`).join(' + ')}`).join('; ') || 'nothing yet'}. Things that exist: ${[...BASE, ...Object.keys(world.goods || {})].join(', ')}.
Places: ${free}.
The storehouse holds: ${Object.entries(world.store || {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing'}. Laws: ${(world.charter?.laws || []).map((l) => l.text).join('; ') || 'none'}. Groups: ${(world.groups || []).map((g) => g.name).join(', ') || 'none'}.
Wishes buds have made: ${(world.wishes || []).slice(-14).map((w) => `${w.name}: "${w.text}"`).join(' | ') || 'none yet'}.
A situation is ${world.story ? `running: ${world.story.title}` : 'not running'}.
Ideas people turned down recently: ${rejected.join('; ') || 'none'}.
The story so far: ${(world.chapters || []).slice(-3).map((c) => c.text).join(' ') || '(this is the first chapter)'}
What happened lately (newest first):
${feed.slice(0, 60).map((f) => `- ${f.name} ${f.text}${f.say ? ` (“${f.say}”)` : ''}`).join('\n') || '- nothing yet'}`;
  return { system, user };
}

/* ---------- once a day ---------- */
const col = () => db().collection('guilds').doc(GUILD_ID).collection('orchestra');
// The setting may hold the bare channel ID or a pasted channel link (https://discord.com/channels/<server>/<channel>):
// either way the channel is the last long number in it.
export const channelFrom = (v) => { const ids = String(v || '').match(/\d{17,20}/g); return ids ? ids[ids.length - 1] : ''; };
const channel = () => channelFrom(process.env.ISLAND_ADMIN_CHANNEL_ID);
const costText = (c) => Object.entries(c).map(([k, n]) => `${n} ${k}`).join(', ');
export function proposalText(p) {
  if (p.kind === 'blueprint') { const b = p.data, e = b.effect;
    const does = e.type === 'rest' ? `resting there gives ${e.need} +${e.amount}` : e.type === 'grow' ? `${e.good} grows more (+${e.amount})` : e.type === 'gather' ? `one more ${e.good} each time it is gathered` : e.type === 'slow' ? `${e.need} slips more slowly for everyone` : e.type === 'recipe' ? `makes ${b.recipe.n} ${b.good.icon} ${b.good.name} from ${costText(b.recipe.in)}${b.good.food ? `, food +${b.good.food}` : ''}${b.good.cozy ? `, cozy +${b.good.cozy}` : ''}` : 'nothing but being there';
    return `**New building proposed: ${b.name}** (at the ${b.at})\n${b.about}\nCosts ${costText(b.cost)}. Effect: ${does}.\nLooks: ${b.look.body}, ${b.look.wall} walls, ${b.look.roofColor} ${b.look.roof} roof${b.look.props.length ? `, with ${b.look.props.join(', ')}` : ''}.${b.wishers.length ? `\nWished for by: ${b.wishers.join(', ')}.` : ''}\nWhy: ${b.reason || 'no reason given'}`; }
  const s = p.data, g = s.goal;
  const goal = g.type === 'collect' ? `get ${g.n} ${g.good} into the storehouse` : g.type === 'build' ? `build the ${g.kind}` : g.type === 'meet' ? `${g.n} buds at the ${g.place} at once` : 'none: it runs its course';
  return `**New situation proposed: ${s.title}** (${s.kind}, ${s.days} day${s.days === 1 ? '' : 's'})\nEvery bud hears: “${s.tell}”\nGoal: ${goal}. If they manage it: every bud gets ${s.reward.need} +${s.reward.amount}, and hears “${s.yes}”. Otherwise: “${s.no}”\nWhy: ${s.reason || 'no reason given'}`;
}
// put a proposal in front of a person: the private channel, with the two buttons
async function post(ref, p) {
  if (!channel()) return false;
  try {
    const msg = await discordApi(`/channels/${channel()}/messages`, { method: 'POST', body: { content: proposalText(p).slice(0, 1900), allowed_mentions: { parse: [] },
      components: [{ type: 1, components: [{ type: 2, style: 3, label: 'Approve', custom_id: `orc:ok:${ref.id}` }, { type: 2, style: 4, label: 'Reject', custom_id: `orc:no:${ref.id}` }] }] } });
    await ref.set({ ...p, messageId: msg.id }); return true;
  } catch (err) { console.error('could not post the proposal:', err.message); trouble = { at: Date.now(), text: `posting a proposal: ${err.message}`.slice(0, 400) }; return false; }
}
// the last thing that went wrong talking to Discord, for the status page (lib/agents.js islandStatus)
let trouble = null;
export const takeTrouble = () => { const t = trouble; trouble = null; return t; };
export const adminChannel = () => channel();
async function propose(kind, data, now) {
  const ref = col().doc(`${dayKey(now)}_${kind}`), p = { kind, data, status: 'pending', at: now };
  await ref.set(p); await post(ref, p);
  return ref.id;
}
// Runs inside a turn, at most once a day, from 9am Eastern, and not while an experiment is on.
// Returns what the call used so the island can add it to its bill.
export async function orchestrate(world, cast, feed, now, { hour, model, experiment }) {
  const today = dayKey(now);
  if (world.orc === false || world.orcDay === today || hour < 9 || experiment || cast.length < 2) return null;
  world.orcDay = today;
  const snap = await col().get(), rejected = snap.docs.map((d) => d.data()).filter((p) => p.status === 'rejected').slice(-8).map((p) => p.data.name || p.data.title);
  const waiting = snap.docs.map((d) => d.data()).filter((p) => p.status === 'pending');
  const p = planPrompt(world, cast, feed, rejected), r = await callClaudeUsage({ model, system: p.system, messages: [{ role: 'user', content: p.user }], tool: PLAN_TOOL, maxTokens: 1500 });
  const out = r.input, made = [];
  const chapter = tidy(out.chapter, 460); if (chapter) world.chapters = [...(world.chapters || []), { day: today, text: chapter }].slice(-14);
  // (nothing new is proposed while earlier proposals of that kind are still waiting on a person)
  const bp = out.blueprint && !waiting.some((w) => w.kind === 'blueprint') ? checkBlueprint(out.blueprint, world) : null;
  if (bp) made.push(await propose('blueprint', bp, now));
  const st = out.situation && !world.story && !waiting.some((w) => w.kind === 'situation') ? checkSituation(out.situation, world, cast.length) : null;
  if (st) made.push(await propose('situation', st, now));
  return { usage: r.usage, proposed: made, chapter: !!chapter };
}

/* ---------- a person decides (the buttons in Discord: api/discord.js) ---------- */
export async function decide(id, yes, by) {
  const ref = col().doc(id);
  return db().runTransaction(async (tx) => {
    const s = await tx.get(ref); if (!s.exists) return { error: 'that proposal is gone' };
    const p = s.data(); if (p.status !== 'pending') return { already: p.status, text: proposalText(p) };
    tx.set(ref, { ...p, status: yes ? 'approved' : 'rejected', by, decidedAt: Date.now() }); return { ok: true, status: yes ? 'approved' : 'rejected', text: proposalText(p) };
  });
}

/* ---------- each turn: bring in what was approved, and move the story along ---------- */
export async function applyApproved(world, cast, now, remember) {
  const snap = await col().get(), done = [];
  // The channel may be set up after proposals were made (or a post may have failed): anything still waiting that
  // nobody has been shown is posted now. The first time a channel is used it gets one line saying what will arrive.
  if (channel()) {
    if (world.orcChannel !== channel()) { try { await discordApi(`/channels/${channel()}/messages`, { method: 'POST', body: { content: 'This is where the island’s orchestrator will ask before it changes anything. Each new building or situation it designs arrives here with **Approve** and **Reject**; nothing reaches the island until someone approves it. It looks at the island once a day, from 9am Eastern.', allowed_mentions: { parse: [] } } }); world.orcChannel = channel(); world.orcError = null; } catch (err) { console.error('could not say hello in the admin channel:', err.message); trouble = { at: Date.now(), text: `saying hello in the channel: ${err.message}`.slice(0, 400) }; } }
    for (const d of snap.docs) { const p = d.data(); if (p.status === 'pending' && !p.messageId) await post(d.ref, p); }
  }
  for (const d of snap.docs) {
    const p = d.data(); if (p.status !== 'approved') continue;
    const tell = (text) => { for (const c of cast) remember(c.a, world.turn, text); };
    if (p.kind === 'blueprint') {
      const b = p.data; if ((world.bp || {})[b.key]) { await d.ref.set({ ...p, status: 'applied' }); continue; }
      world.bp = { ...(world.bp || {}), [b.key]: { key: b.key, name: b.name, at: b.at, cost: b.cost, about: b.about, effect: b.effect, look: b.look } };
      if (b.recipe && b.good) { world.goods = { ...(world.goods || {}), [b.good.key]: { name: b.good.name, icon: b.good.icon, food: b.good.food, cozy: b.good.cozy } }; world.recipes = [...(world.recipes || []), b.recipe]; }
      tell(`Word has gone round that something new could be built: the ${b.name.toLowerCase()}, at ${b.at === 'works' ? 'the works' : b.at === 'market' ? 'the market' : `the ${b.at}`}. ${b.about}. It would take ${costText(b.cost)}.${b.wishers.length ? ` (${b.wishers.join(' and ')} wished for something like it.)` : ''}`);
    } else if (!world.story) {
      const s = p.data; world.story = { id: d.id, title: s.title, tell: s.tell, kind: s.kind, goal: s.goal, reward: s.reward, yes: s.yes, no: s.no, from: now, until: now + s.days * 864e5 };
      tell(`${s.title}: ${s.tell}`);
    } else continue;   // (a situation waits its turn while another is running)
    await d.ref.set({ ...p, status: 'applied', appliedAt: now }); done.push(p.kind);
  }
  return done;
}
export function storyTick(world, cast, now, remember) {
  const s = world.story; if (!s) return null;
  const g = s.goal, met = g.type === 'collect' ? ((world.store || {})[g.good] || 0) >= g.n : g.type === 'build' ? ((world.built || {})[g.kind] || 0) > 0 : g.type === 'meet' ? cast.filter((c) => c.a.at === g.place).length >= g.n : false;
  if (!met && now < s.until) return null;
  const won = met || (g.type === 'none');
  for (const c of cast) { if (won) c.a.needs[s.reward.need] = Math.min(10, c.a.needs[s.reward.need] + s.reward.amount); remember(c.a, world.turn, `${s.title}: ${won ? s.yes : s.no}`); }
  world.chapters = [...(world.chapters || []), { day: dayKey(now), text: `${s.title}: ${won ? s.yes : s.no}` }].slice(-14);
  world.told = [{ title: s.title, won, at: now }, ...(world.told || [])].slice(0, 10); world.story = null;
  return { ended: s.title, won };
}
