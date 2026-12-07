// The orchestrator: one stronger mind above the buds, once a day. It never decides what a bud does, and the buds never
// read anything it writes.
//
// During a run of the terrarium it has two jobs:
//   the record   each morning, before the new day begins, it tells the day that has just ended plainly: what
//                happened, in order, naming buds, with no praise, no blame and nothing that is not in the record; then
//                one line for each bud. This is the daily recap the island page shows. (It used to start "situations"
//                for the buds and write a warm chapter. It no longer does either: a situation is a nudge, and warmth
//                is a judgement.) The last day of a run is told the same way, and is not told that it was the last.
//   architect    buds can wish for things the island does not have (the wish action). When several want much the same
//                thing it designs ONE building: a name, a cost, a place that fits the town, an effect from a short fixed
//                menu, and a look made from a kit of parts. It does not say whose the building should be: the bud that
//                starts it decides that.
// A third job, advising on a bud's hard patch, is in lib/watch.js.
//
// Nothing it designs touches the island until a person approves it. Each proposal is posted to a private Discord
// channel (ISLAND_ADMIN_CHANNEL_ID in Vercel) with Approve and Reject buttons; approved ones are applied on the next
// turn. It cannot make or repeal laws, touch the bedrock, or give anything to one bud.
// Stored: guilds/{G}/orchestra/{id} (each proposal and what became of it), guilds/{G}/recaps/{run}-day{n} (every
// recap, kept), meta/agentRecaps (the last few, for the island page), meta/agentAsks (a flag that a decision was made).
import { db } from './firebase.js';
import { GUILD_ID, discordApi } from './discord.js';
import { callClaudeUsage, tidy } from './ai.js';

/* ---------- what it may choose from (the island page draws from the same lists: world.html) ---------- */
export const PLOTS = {   // where added buildings may go, how many each place can take, and what belongs there
  works: { room: 3, about: 'making and storing: workshops, kilns, sheds' },
  market: { room: 3, about: 'trading, eating and meeting: stalls, bakeries, cafes' },
  well: { room: 1, about: 'growing things' },
  pond: { room: 1, about: 'water and fishing' },
  tree: { room: 1, about: 'wood, glow and quiet' },
  dock: { room: 1, about: 'the shore and the sea of clouds' },
  board: { room: 1, about: 'news, learning, deciding' },
  square: { room: 1, about: 'the middle of town: something small' },
};
export const LOOK = {
  body: ['box', 'round', 'tall', 'open'],
  wall: ['cream', 'sand', 'rose', 'sky', 'mint', 'lilac', 'wood'],
  roof: ['gable', 'cone', 'flat', 'awning', 'dome'],
  roofColor: ['terracotta', 'slate', 'moss', 'plum', 'straw', 'teal'],
  props: ['chimney', 'sign', 'barrels', 'crates', 'lantern', 'flowers', 'flag', 'bench', 'oven', 'loom', 'anvil', 'books', 'telescope', 'net'],
};
const SLOW_KEYS = ['full', 'rest'], BASE = ['fish', 'berries', 'wood', 'glow', 'stone'];
const EFFECTS = ['rest', 'grow', 'gather', 'slow', 'recipe', 'none'];
const MAX_ADDED = 16, MAX_GOODS = 12, RECAPS_KEPT = 8;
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
  if (type === 'rest') effect = { type, need: 'rest', amount: int(e.amount, 1, 3) };
  if (type === 'grow') effect = { type, good: pickOf(e.good, BASE, 'berries'), amount: int(e.amount, 1, 4) };
  if (type === 'gather') effect = { type, good: pickOf(e.good, BASE, 'wood') };
  if (type === 'slow') effect = { type, need: pickOf(e.need, SLOW_KEYS, 'rest'), amount: Math.min(0.04, Math.max(0.01, Math.round((Number(e.amount) || 0.02) * 100) / 100)) };
  if (type === 'recipe') {
    const known = { ...Object.fromEntries(BASE.map((k) => [k, 1])), ...(world.goods || {}) }, r = raw?.recipe || {}, out = tidy(r.output?.name, 20), okey = slug(out);
    const inputs = Object.fromEntries(Object.entries(r.inputs || {}).filter(([k]) => known[k]).slice(0, 3).map(([k, n]) => [k, int(n, 1, 3)]));
    if (out && okey && !known[okey] && Object.keys(inputs).length && Object.keys(world.goods || {}).length < MAX_GOODS) {
      if (Object.values(inputs).reduce((x, y) => x + y, 0) < 2) inputs[Object.keys(inputs)[0]] = 2;     // making always costs at least two things
      good = { key: okey, name: out.toLowerCase(), icon: emoji(r.output?.icon), food: int(r.output?.food, 0, 8), rest: int(r.output?.rest, 0, 4) };
      recipe = { at: key, in: inputs, out: okey, n: int(r.makes, 1, 2) }; effect = { type };
    } else effect = { type: 'none' };
  }
  const l = raw?.look || {}, look = { body: pickOf(l.body, LOOK.body), wall: pickOf(l.wall, LOOK.wall), roof: pickOf(l.roof, LOOK.roof), roofColor: pickOf(l.roofColor, LOOK.roofColor), props: [...new Set((Array.isArray(l.props) ? l.props : []).filter((x) => LOOK.props.includes(x)))].slice(0, 3) };
  return { key, name, at, cost, about: tidy(raw?.about, 110) || 'something new for the island', effect, look, recipe, good, wishers: (Array.isArray(raw?.for) ? raw.for : []).map((x) => tidy(x, 24)).filter(Boolean).slice(0, 6), reason: tidy(raw?.reason, 200) };
}
// The recap: a title, a few plain sentences, a line for each bud, and which of yesterday's moments to play back.
export function checkRecap(raw, cast, moments, dayN) {
  const text = tidy(raw?.recap, 1000); if (!text) return null;
  const byName = new Map(cast.map((c) => [c.name.toLowerCase(), c])), seen = new Set(), buds = [];
  for (const b of Array.isArray(raw?.buds) ? raw.buds : []) { const c = byName.get(String(b?.name || '').trim().toLowerCase()), line = tidy(b?.line, 130); if (c && line && !seen.has(c.id)) { seen.add(c.id); buds.push({ id: c.id, name: c.name, line }); } }
  const picks = [...new Set((Array.isArray(raw?.moments) ? raw.moments : []).map((i) => Math.round(Number(i))).filter((i) => i >= 1 && i <= moments.length))].slice(0, 6).sort((a, b) => a - b).map((i) => moments[i - 1]);
  return { n: dayN, title: tidy(raw?.title, 60) || `Day ${dayN}`, text, buds, moments: picks };
}

/* ---------- asking it ---------- */
const DAILY_TOOL = {
  name: 'daily', description: 'The day that has just ended on the island, told plainly; and, only if buds have wished for it, one new building.',
  input_schema: { type: 'object', properties: {
    title: { type: 'string', description: 'A few plain words for the day, under 50 characters, taken from what happened. No verdict in it.' },
    recap: { type: 'string', description: 'What happened that day, plainly and in order, in four to seven sentences, under 900 characters. Name buds. Only what is in the record. Report; do not judge: no praise, no blame, no moral, no guessing at what anything means.' },
    buds: { type: 'array', description: 'One plain line for each bud about its day, under 120 characters.', items: { type: 'object', properties: { name: { type: 'string' }, line: { type: 'string' } }, required: ['name', 'line'] } },
    moments: { type: 'array', items: { type: 'integer' }, description: 'The numbers of up to six of the listed moments that someone who missed the day should see played back, in order.' },
    blueprint: { type: 'object', description: 'A new building, only if several buds have wished for something like it.', properties: {
      name: { type: 'string', description: 'Its name, two or three words, under 28 characters. e.g. "Bakery", "Kite Loft".' },
      place: { type: 'string', enum: Object.keys(PLOTS) }, about: { type: 'string', description: 'What it is for, under 100 characters. Do not say whose it is or should be.' },
      cost: { type: 'object', properties: { wood: { type: 'integer' }, stone: { type: 'integer' }, glow: { type: 'integer' } }, description: 'What it takes to build. Between 6 and 26 things in all; glow at most 6. A bigger effect should cost more.' },
      effect: { type: 'object', properties: { type: { type: 'string', enum: EFFECTS, description: 'rest: a bud with the use of it can rest there (amount 1 to 3). grow: more of a gathered thing grows (good, amount 1 to 4). gather: a bud with the use of it gathers one more of a thing (good). slow: full or rest slips more slowly for every bud (need, amount 0.01 to 0.04). recipe: something can be made there (give recipe). none: it is simply there.' }, need: { type: 'string', enum: SLOW_KEYS }, good: { type: 'string', enum: BASE }, amount: { type: 'number' } }, required: ['type'] },
      recipe: { type: 'object', description: 'Only with effect recipe.', properties: { inputs: { type: 'object', description: 'One to three things that already exist, each 1 to 3. e.g. { "berries": 2, "wood": 1 }' }, output: { type: 'object', properties: { name: { type: 'string', description: 'One or two words, lowercase.' }, icon: { type: 'string', description: 'One emoji.' }, food: { type: 'integer', description: '0 to 8: how filling it is.' }, rest: { type: 'integer', description: '0 to 4: how restful using it is.' } }, required: ['name', 'icon'] }, makes: { type: 'integer', description: '1 or 2.' } }, required: ['inputs', 'output'] },
      look: { type: 'object', properties: { body: { type: 'string', enum: LOOK.body }, wall: { type: 'string', enum: LOOK.wall }, roof: { type: 'string', enum: LOOK.roof }, roofColor: { type: 'string', enum: LOOK.roofColor }, props: { type: 'array', items: { type: 'string', enum: LOOK.props }, description: 'Up to three.' } }, required: ['body', 'wall', 'roof', 'roofColor'] },
      for: { type: 'array', items: { type: 'string' }, description: 'The buds whose wishes this answers.' }, reason: { type: 'string', description: 'For the person who approves it: why this, why here, under 200 characters.' },
    }, required: ['name', 'place', 'about', 'cost', 'effect', 'look', 'reason'] },
  }, required: ['title', 'recap', 'buds'] },
};
// (when a run is ending there is nothing left to build: the same tool without the building)
const RECAP_TOOL = { ...DAILY_TOOL, description: 'The day that has just ended on the island, told plainly.', input_schema: { ...DAILY_TOOL.input_schema, properties: Object.fromEntries(Object.entries(DAILY_TOOL.input_schema.properties).filter(([k]) => k !== 'blueprint')) } };
const TELL = 'Say what happened, in order, naming buds: who had to do with whom, what was given, swapped, lent, repaid or left unpaid, what was put in the shared store or taken from it, what was built and whose it is, what was proposed and how the votes fell, who went cold on whom or warmed again. Report; do not judge. No praise, no blame, no moral, and no guessing at what anything means: the people watching will make up their own minds. Nothing that is not in the record. Then one plain line for each bud, and the numbers of the moments worth playing back.';
// It is asked before the new day begins, so the day being told is the island's current one (world.day).
// moments: that day's kept moments (lib/agents.js world.highlights). numbers: the day in counts, as a line of text.
// architect: false leaves the building out altogether.
export function dailyPrompt(world, cast, moments, numbers, rejected, { architect = true } = {}) {
  const y = world.day || 1, bp = world.bp || {}, free = Object.entries(PLOTS).map(([p, v]) => `${p} (${v.about}; room for ${v.room - Object.values(bp).filter((b) => b.at === p).length} more)`).join('; ');
  const nm = (id) => cast.find((c) => c.id === id)?.name || 'a bud';
  const who = 'You keep the record of a small floating island where little creatures called buds live their own lives. Each bud is run by its own mind and decides everything for itself. You never decide for them, and they never read what you write.';
  const system = architect ? `${who} Once a day, when a day has ended, you do two things for the people who watch the island.
1. The day, told plainly. ${TELL}
2. Architect. Buds can wish for things the island does not have. Only when several buds have wished for much the same thing, design ONE new building that answers it. It must fit the town: each place has a character and limited room. Choose its effect from the menu and keep it modest; choose its look from the kit so that it suits its place. Do not say whose it should be: the bud that starts building it decides that. Most days the right thing to add is nothing. If people have turned down an idea, do not offer it again.
Rules you cannot bend: buds are never in danger; you make no laws and undo none; you give nothing to any bud; you only use the choices offered. A person approves any building before it exists, so say plainly why.
Answer by calling the daily tool.` : `${who} Once a day, when a day has ended, you tell it plainly for the people who watch the island. ${TELL}
Answer by calling the daily tool.`;
  const user = [
    `Day ${y} on the island has just ended.`,
    `Each bud’s own account of the day:\n${cast.map((c) => { const d = (c.a.days || []).filter((x) => x.d === y).at(-1); return `- ${c.name}: ${d ? d.text : '(wrote nothing down)'}`; }).join('\n')}`,
    `The moments that were kept, in order:\n${moments.map((h, i) => `${i + 1}. ${h.line}${h.k === 'talk' && h.lines ? ` (${h.lines.slice(0, 3).map((l) => `${nm(l.who)}: “${l.text}”`).join(' ')})` : ''}`).join('\n') || '(none)'}`,
    numbers ? `The day in numbers: ${numbers}` : '',
    `Standing: ${Object.entries(world.built || {}).filter(([, b]) => b.n > 0).map(([k, b]) => `${k} (${b.owner ? `${nm(b.owner)}’s${b.mode === 'fee' ? `, charges ${b.fee.n} ${b.fee.what} a day` : b.mode === 'closed' ? ', closed to others' : ''}` : 'everyone’s'})`).join(', ') || 'nothing yet'}. Going up: ${Object.entries(world.projects || {}).map(([k, p]) => `${k} (${p.owner ? `${nm(p.owner)}’s` : 'everyone’s'})`).join(', ') || 'nothing'}.`,
    `Homes: ${cast.map((c) => `${c.name}: ${c.a.home?.shape || 'tent'}`).join(', ')}.`,
    `Laws: ${(world.charter?.laws || []).map((l) => l.text).join('; ') || 'none'}. Decided lately: ${(world.decided || []).filter((d) => d.day === y).map((d) => `“${d.text}” ${d.passed ? 'passed' : 'did not pass'} ${d.yes.length} to ${d.no.length}`).join('; ') || 'nothing'}.`,
    `Loans: ${(world.loans || []).filter((l) => ['open', 'unpaid'].includes(l.state)).map((l) => `${l.toName} owes ${l.fromName} ${l.back.n} ${l.back.what}${l.state === 'unpaid' ? ' (past due)' : ''}`).join('; ') || 'none open'}.`,
    ...(architect ? [
      `Buildings you have added before: ${Object.values(bp).map((b) => `${b.name} at ${b.at} (${b.about})${(world.built || {})[b.key]?.n ? ', built' : ', not built yet'}`).join('; ') || 'none'}. Things that exist: ${[...BASE, ...Object.keys(world.goods || {})].join(', ')}. Places: ${free}.`,
      `Wishes buds have made: ${(world.wishes || []).slice(-14).map((w) => `${w.name}: "${w.text}"`).join(' | ') || 'none yet'}.`,
      `Ideas people turned down: ${rejected.join('; ') || 'none'}.`] : []),
  ].filter(Boolean).join('\n\n');
  return { system, user };
}

/* ---------- the private channel ---------- */
const guild = () => db().collection('guilds').doc(GUILD_ID), col = () => guild().collection('orchestra');
// The setting may hold the bare channel ID or a pasted channel link (https://discord.com/channels/<server>/<channel>):
// either way the channel is the last long number in it.
export const channelFrom = (v) => { const ids = String(v || '').match(/\d{17,20}/g); return ids ? ids[ids.length - 1] : ''; };
const channel = () => channelFrom(process.env.ISLAND_ADMIN_CHANNEL_ID);
export const adminChannel = () => channel();
const costText = (c) => Object.entries(c).map(([k, n]) => `${n} ${k}`).join(', ');
export function proposalText(p) {
  const b = p.data, e = b.effect;
  const does = e.type === 'rest' ? `a bud with the use of it can rest there (rest +${e.amount})` : e.type === 'grow' ? `${e.good} grows more (+${e.amount})` : e.type === 'gather' ? `a bud with the use of it gathers one more ${e.good}` : e.type === 'slow' ? `${e.need} slips more slowly for every bud` : e.type === 'recipe' ? `makes ${b.recipe.n} ${b.good.icon} ${b.good.name} from ${costText(b.recipe.in)}${b.good.food ? `, food +${b.good.food}` : ''}${b.good.rest ? `, rest +${b.good.rest}` : ''}` : 'nothing but being there';
  return `**New building proposed: ${b.name}** (at the ${b.at})\n${b.about}\nCosts ${costText(b.cost)}. Effect: ${does}.\nLooks: ${b.look.body}, ${b.look.wall} walls, ${b.look.roofColor} ${b.look.roof} roof${b.look.props.length ? `, with ${b.look.props.join(', ')}` : ''}.${b.wishers.length ? `\nWished for by: ${b.wishers.join(', ')}.` : ''}\nWhy: ${b.reason || 'no reason given'}\nWhoever starts building it says whether it is theirs or everyone’s. Approving it changes what is possible part-way through the run; it is marked on the charts.`;
}
// the last thing that went wrong talking to Discord, for the status page (lib/agents.js islandStatus)
let trouble = null;
export const takeTrouble = () => { const t = trouble; trouble = null; return t; };
// put a proposal in front of a person: the private channel, with the two buttons
async function post(ref, p) {
  if (!channel()) return false;
  try {
    const msg = await discordApi(`/channels/${channel()}/messages`, { method: 'POST', body: { content: proposalText(p).slice(0, 1900), allowed_mentions: { parse: [] },
      components: [{ type: 1, components: [{ type: 2, style: 3, label: 'Approve', custom_id: `orc:ok:${ref.id}` }, { type: 2, style: 4, label: 'Reject', custom_id: `orc:no:${ref.id}` }] }] } });
    await ref.set({ ...p, messageId: msg.id }); return true;
  } catch (err) { console.error('could not post the proposal:', err.message); trouble = { at: Date.now(), text: `posting a proposal: ${err.message}`.slice(0, 400) }; return false; }
}

/* ---------- once each island day, when it has ended ---------- */
// Returns what the call used so the island can add it to its bill; null when there is nothing to do. It is marked
// done only once an answer has come, so the island can ask again if the call fails (lib/agents.js).
// { architect: false }: the run is ending, so no building is designed.
export async function daily(world, cast, now, { model, numbers = '', architect = true, timeoutMs = 100e3 }) {
  const y = world.day || 0;
  if (world.orc === false || world.orcDayN === y || y < 1 || cast.length < 2) return null;
  const snap = architect ? await col().get() : null, all = snap ? snap.docs.map((d) => d.data()) : [], rejected = all.filter((p) => p.status === 'rejected').slice(-8).map((p) => p.data.name), waiting = all.filter((p) => p.status === 'pending');
  const moments = (world.highlights || []).filter((h) => h.day === y && h.k !== 'dawn').slice(-40);
  const p = dailyPrompt(world, cast, moments, numbers, rejected, { architect }), r = await callClaudeUsage({ model, system: p.system, messages: [{ role: 'user', content: p.user }], tool: architect ? DAILY_TOOL : RECAP_TOOL, maxTokens: architect ? 1800 : 1400, timeoutMs });
  world.orcDayN = y;
  const out = r.input || {}, recap = checkRecap(out, cast, moments, y); let proposed = 0;
  if (recap) {
    const run = world.run ? world.run.id : 'island', kept = guild().collection('meta').doc('agentRecaps'), s = await kept.get(), days = ((s.exists && s.get('run') === run && s.get('days')) || []).filter((d) => d.n !== recap.n);
    await Promise.all([kept.set({ run, days: [...days, recap].slice(-RECAPS_KEPT) }), guild().collection('recaps').doc(`${run}-day${String(recap.n).padStart(2, '0')}`).set({ run, at: now, ...recap })]);
  }
  const bp = architect && out.blueprint && !waiting.length ? checkBlueprint(out.blueprint, world) : null;
  if (bp) { const ref = col().doc(`${world.run ? world.run.id : 'island'}-day${y}`), prop = { kind: 'blueprint', data: bp, status: 'pending', at: now }; await ref.set(prop); await post(ref, prop); proposed = 1; }
  return { usage: r.usage, recap: recap ? recap.title : null, proposed };
}

/* ---------- a person decides (the buttons in Discord: api/discord.js) ---------- */
export async function decide(id, yes, by) {
  const ref = col().doc(id);
  const res = await db().runTransaction(async (tx) => {
    const s = await tx.get(ref); if (!s.exists) return { error: 'that proposal is gone' };
    const p = s.data(); if (p.status !== 'pending') return { already: p.status, text: proposalText(p) };
    tx.set(ref, { ...p, status: yes ? 'approved' : 'rejected', by, decidedAt: Date.now() }); return { ok: true, status: yes ? 'approved' : 'rejected', text: proposalText(p) };
  });
  if (res.ok) await guild().collection('meta').doc('agentAsks').set({ orc: true }, { merge: true });   // (the island looks at proposals only when told one was decided)
  return res;
}

/* ---------- on a turn after a decision: bring in what was approved ---------- */
export async function applyApproved(world, cast, now, remember) {
  const snap = await col().get(), done = [];
  if (channel()) for (const d of snap.docs) { const p = d.data(); if (p.status === 'pending' && !p.messageId) await post(d.ref, p); }   // (the channel was set up after it was made)
  world.orcChannel = channel() || null;
  for (const d of snap.docs) {
    const p = d.data(); if (p.status !== 'approved' || p.kind !== 'blueprint') continue;
    const b = p.data; if ((world.bp || {})[b.key]) { await d.ref.set({ ...p, status: 'applied' }); continue; }
    world.bp = { ...(world.bp || {}), [b.key]: { key: b.key, name: b.name, at: b.at, cost: b.cost, about: b.about, effect: b.effect, look: b.look } };
    if (b.recipe && b.good) { world.goods = { ...(world.goods || {}), [b.good.key]: { name: b.good.name, icon: b.good.icon, food: b.good.food, rest: b.good.rest || 0 } }; world.recipes = [...(world.recipes || []), b.recipe]; }
    for (const c of cast) remember(c.a, world.turn, `Something new can be built: the ${b.name.toLowerCase()}, at ${b.at === 'works' ? 'the works' : b.at === 'market' ? 'the market' : `the ${b.at}`}. ${b.about}. It would take ${costText(b.cost)}.`);
    await d.ref.set({ ...p, status: 'applied', appliedAt: now }); done.push({ k: 'added', t: world.turn, kind: b.key, name: b.name, by: p.by && p.by.name ? p.by.name : null });
  }
  return done;
}
