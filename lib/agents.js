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
  works: { name: 'the works (the west plot)', about: 'a plot kept for building: a storehouse, a workshop, a meeting hall' },
  market: { name: 'the market (the east plot)', about: 'a plot kept for building: a market stall, a tea house' },
};
// What buds can build together. Anyone at the right place starts one or chips in; it stands once everything is in.
export const BLUEPRINTS = {
  garden: { at: 'well', cost: { wood: 4, stone: 2 }, about: 'more berries grow, and faster' },
  workshop: { at: 'works', cost: { wood: 6, stone: 4 }, about: 'tools: everyone gathers one more wood or stone each time' },
  storehouse: { at: 'works', cost: { wood: 8, stone: 6 }, about: 'a shared store anyone can put things in or take from' },
  stall: { at: 'market', cost: { wood: 5, glow: 2 }, about: 'a market stall: leave an offer there for anyone to take up' },
  teahouse: { at: 'market', cost: { wood: 6, stone: 3, glow: 2 }, about: 'resting there is cozy and good company' },
  lamp: { at: 'square', cost: { wood: 2, glow: 3 }, max: 3, about: 'a glow lamp: everyone stays cozy a little longer' },
  hall: { at: 'works', cost: { wood: 10, stone: 8, glow: 2 }, about: 'a meeting hall, for deciding things together' },
};
const NAMES_OF = { garden: 'the garden', workshop: 'the workshop', storehouse: 'the storehouse', stall: 'the market stall', teahouse: 'the tea house', lamp: 'a glow lamp', hall: 'the meeting hall' };
const OFFER_TURNS = 4, GROUPS_MAX = 6, STORE_MAX = 60;
export const GOODS = { fish: { max: 6, grow: 1, food: 3 }, berries: { max: 8, grow: 1, food: 2 }, wood: { max: 10, grow: 0.5 }, glow: { max: 4, grow: 0.34 }, stone: { max: 12, grow: 1 } };
export const NEEDS = { full: 0.35, cozy: 0.25, company: 0.3, purpose: 0.25 };   // how much each slips per turn (0 to 10)
const BAG_MAX = 12, MEMORY_MAX = 40, FEED_MAX = 60, SLEEPY = 2, WELL = 6, SOUP = 4;
const ACTIONS = ['go', 'gather', 'eat', 'rest', 'soup', 'give', 'talk', 'work', 'build', 'offer', 'accept', 'store', 'take', 'found', 'join'];
const clamp = (v, a = 0, b = 10) => Math.min(b, Math.max(a, v));
const r1 = (v) => Math.round(v * 10) / 10;
export const newAgent = () => ({ needs: { full: 7, cozy: 7, company: 6, purpose: 6 }, bag: {}, at: 'home', memory: [], beliefs: [], plan: '', doing: 'just woke up', say: '', why: '' });
export const newWorld = () => ({ turn: 0, stock: Object.fromEntries(Object.entries(GOODS).map(([k, g]) => [k, g.max])), lastTurnAt: 0, reflected: '', bill: { month: '', usd: 0, calls: 0 }, built: {}, builders: {}, projects: {}, store: {}, offers: [], groups: [] });
export const has = (world, kind) => (world.built[kind] || 0) > 0;
const limitOf = (world, k) => GOODS[k].max + (k === 'berries' && has(world, 'garden') ? 4 : 0), growOf = (world, k) => GOODS[k].grow + (k === 'berries' && has(world, 'garden') ? 0.5 : 0);
const still = (world, kind) => Object.fromEntries(Object.entries(BLUEPRINTS[kind].cost).map(([k, n]) => [k, n - ((world.projects[kind]?.got || {})[k] || 0)]).filter(([, n]) => n > 0));
const list = (o) => Object.entries(o).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ');
const offerText = (o) => `${o.n} ${o.what} for ${o.m} ${o.want}`;
export const sleepy = (a) => Object.values(a.needs).some((v) => v < SLEEPY);
const well = (a) => Object.values(a.needs).every((v) => v >= WELL);
const feel = (v) => (v < SLEEPY ? 'very low' : v < 4 ? 'low' : v < WELL ? 'okay' : v < 8.5 ? 'good' : 'great');
const remember = (a, turn, text) => { a.memory = [...a.memory, { t: turn, text: tidy(text, 200) }].slice(-MEMORY_MAX); };

/* ---------- what a bud is shown, and how it answers ---------- */
const ACT_TOOL = {
  name: 'act', description: 'Choose the one thing you do this half hour.',
  input_schema: { type: 'object', properties: {
    do: { type: 'string', enum: ACTIONS, description: 'go: walk somewhere. gather: collect what this place gives. eat: eat food from your bag. rest: at home, by the fire in the square, or at the tea house. soup: at the dock, have a plain bowl. give: hand something from your bag to a bud who is here. talk: say something to a bud who is here. work: do your job. build: start a building here or put what you carry towards one (kind). offer: offer a swap, n of what for m of want, to a bud who is here (to), or to anyone if you are at the market stall. accept: take up an offer made to you (to = who offered). store / take: put things in, or take one thing from, the storehouse. found: start a group (group = its name, about = what it is for). join: join a group (group).' },
    kind: { type: 'string', enum: Object.keys(BLUEPRINTS), description: 'For build: which building.' },
    n: { type: 'integer', description: 'For offer or store: how many of what you give (1 to 4).' },
    want: { type: 'string', enum: Object.keys(GOODS), description: 'For offer: what you want back.' },
    m: { type: 'integer', description: 'For offer: how many you want back (1 to 4).' },
    group: { type: 'string', description: 'For found or join: the group’s name, under 30 characters.' },
    about: { type: 'string', description: 'For found: what the group is for, under 90 characters.' },
    where: { type: 'string', enum: Object.keys(PLACES), description: 'For go: the place.' },
    what: { type: 'string', enum: Object.keys(GOODS), description: 'For gather, eat, give, offer, store or take: which thing.' },
    to: { type: 'string', description: 'For give, talk or offer: the name of a bud who is in the same place as you. For accept: the name of the bud who made the offer.' },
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
- You can only gather what the place you are in gives, and only give to, talk with or make an offer to a bud in the same place.
- Buds build things together. A building goes up at its own place once enough wood, stone and glow have been put in, by one bud or by many. What can be built: ${Object.entries(BLUEPRINTS).map(([k, b]) => `${k} (at ${b.at}; needs ${list(b.cost)}; ${b.about})`).join('; ')}.
- Buds trade. An offer is a swap of some of one thing for some of another. Glow is scarce and everybody wants it, so buds often name their price in glow.
- Buds can found groups (a co-op, a club, a council: whatever you think the island needs) and join them.
${KIND}
Act the way ${name} would, from who you are. Answer by calling the act tool.`;
  const user = `It is ${hour}:00, turn ${world.turn}.
You are at: ${a.at} (${PLACES[a.at].name}).
You feel: ${Object.entries(a.needs).map(([k, v]) => `${k} ${r1(v)} (${feel(v)})`).join(', ')}.${sleepy(a) ? ' You are sleepy.' : well(a) ? ' You feel well: you gather double.' : ''}
Your bag: ${bag}.
Left to gather on the island: ${Object.entries(world.stock).map(([k, n]) => `${k} ${Math.floor(n)}`).join(', ')}.
${Object.keys(world.built).length ? `Standing on the island: ${Object.entries(world.built).map(([k, n]) => `${NAMES_OF[k]}${n > 1 ? ` ×${n}` : ''}`).join(', ')}.\n` : ''}${Object.keys(world.projects).length ? `Being built: ${Object.keys(world.projects).map((k) => `${k} at ${BLUEPRINTS[k].at} (still needs ${list(still(world, k))})`).join('; ')}.\n` : ''}${has(world, 'storehouse') ? `In the storehouse: ${list(world.store) || 'nothing'}.\n` : ''}${world.offers.filter((o) => o.to === me.id).length ? `Offers made to you: ${world.offers.filter((o) => o.to === me.id).map((o) => `${o.fromName} offers ${offerText(o)}`).join('; ')}.\n` : ''}${world.offers.filter((o) => !o.to && o.from !== me.id).length ? `Offers at the market stall: ${world.offers.filter((o) => !o.to && o.from !== me.id).map((o) => `${o.fromName} offers ${offerText(o)}`).join('; ')}.\n` : ''}${world.groups.length ? `Groups: ${world.groups.map((g) => `${g.name} (${g.about}; members: ${g.members.map((x) => x.name).join(', ')})`).join('; ')}.\n` : ''}Here with you: ${here.length ? here.map((c) => `${c.name} (${c.sheet.role}${sleepy(c.a) ? ', sleepy' : ''})`).join(', ') : 'nobody'}.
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
    if (tired && ['gather', 'give', 'work', 'build', 'offer', 'store', 'found'].includes(act)) fail(`was too sleepy to ${act} and dozed instead`);
    else if (act === 'go') { const to = PLACES[d.where] ? d.where : null; if (!to) fail('set off but wasn’t sure where to'); else if (to === a.at) did = `stayed at ${PLACES[to].name}`; else { a.at = to; did = `walked to ${PLACES[to].name}`; } }
    else if (act === 'gather') {
      const gives = [].concat(PLACES[a.at].gives || []), kind = what && gives.includes(what) ? what : gives.length === 1 ? gives[0] : null;
      if (!gives.length) fail(`looked for something to gather at ${PLACES[a.at].name}, but nothing grows there`);
      else if (!kind) fail(`wasn’t sure what to gather at ${PLACES[a.at].name}`);
      else if (world.stock[kind] < 1) fail(`went to gather ${kind}, but there was none left`);
      else if ((a.bag[kind] || 0) >= BAG_MAX) fail(`couldn’t carry any more ${kind}`);
      else { const n = Math.min((well(a) ? 2 : 1) + (has(world, 'workshop') && (kind === 'wood' || kind === 'stone') ? 1 : 0), Math.floor(world.stock[kind]), BAG_MAX - (a.bag[kind] || 0)); world.stock[kind] -= n; a.bag[kind] = (a.bag[kind] || 0) + n; a.needs.purpose = clamp(a.needs.purpose + 0.5); did = `gathered ${n} ${kind}`; }
    }
    else if (act === 'eat') { const kind = what && GOODS[what].food && a.bag[what] > 0 ? what : Object.keys(GOODS).find((k) => GOODS[k].food && a.bag[k] > 0); if (!kind) fail('wanted to eat, but had no food in the bag'); else { a.bag[kind]--; a.needs.full = clamp(a.needs.full + GOODS[kind].food); did = `ate ${kind === 'fish' ? 'a fish' : 'some berries'}`; } }
    else if (act === 'rest' && a.at === 'market' && has(world, 'teahouse')) { a.needs.cozy = clamp(a.needs.cozy + 2.5); a.needs.company = clamp(a.needs.company + 2); did = 'had tea at the tea house'; }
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
    else if (act === 'build') {
      const kind = BLUEPRINTS[d.kind] ? d.kind : null, bp = kind && BLUEPRINTS[kind];
      if (!kind) fail('wanted to build something, but wasn’t sure what');
      else if ((world.built[kind] || 0) >= (bp.max || 1)) fail(`thought about building ${NAMES_OF[kind]}, but it is already there`);
      else if (a.at !== bp.at) fail(`wanted to work on ${NAMES_OF[kind]}, but that goes up at ${PLACES[bp.at].name}`);
      else {
        const need = still(world, kind), put = {}; let left = 4;
        for (const k of Object.keys(need)) { const n = Math.min(need[k], a.bag[k] || 0, left); if (n > 0) { put[k] = n; left -= n; } }
        if (!Object.keys(put).length) fail(`wanted to work on ${NAMES_OF[kind]}, but carried nothing it needs (${list(need)})`);
        else {
          const pr = world.projects[kind] || (world.projects[kind] = { got: {}, by: [] });
          for (const [k, n] of Object.entries(put)) { a.bag[k] -= n; pr.got[k] = (pr.got[k] || 0) + n; }
          if (!pr.by.includes(me.name)) pr.by.push(me.name);
          a.needs.purpose = clamp(a.needs.purpose + 2);
          if (!Object.keys(still(world, kind)).length) { world.built[kind] = (world.built[kind] || 0) + 1; world.builders[kind] = [...new Set([...(world.builders[kind] || []), ...pr.by])]; delete world.projects[kind]; did = `put ${list(put)} into ${NAMES_OF[kind]} and finished it`; for (const o of agents) if (o.id !== id) remember(o.a, turn, `${NAMES_OF[kind]} was finished at ${PLACES[bp.at].name}, built by ${world.builders[kind].join(', ')}. Now: ${bp.about}.`); }
          else did = `put ${list(put)} towards ${NAMES_OF[kind]} (still needs ${list(still(world, kind))})`;
        }
      }
    }
    else if (act === 'offer') {
      const n = Math.min(4, Math.max(1, Math.round(Number(d.n) || 1))), m = Math.min(4, Math.max(1, Math.round(Number(d.m) || 1))), want = GOODS[d.want] ? d.want : null, open = !other && a.at === 'market' && has(world, 'stall');
      if (!what || !want || what === want) fail('wanted to offer a swap, but didn’t say what for what');
      else if ((a.bag[what] || 0) < n) fail(`wanted to offer ${n} ${what}, but didn’t have that many`);
      else if (!other && !open) fail('wanted to make an offer, but there was nobody to make it to (an offer to everyone needs the market stall)');
      else if (other && (other.id === id || other.a.at !== a.at)) fail(`wanted to make ${other.name} an offer, but ${other.name} wasn’t there`);
      else { world.offers = [...world.offers.filter((o) => o.from !== id), { from: id, fromName: me.name, to: open ? null : other.id, what, n, want, m, turn }]; did = open ? `left an offer at the market stall: ${n} ${what} for ${m} ${want}` : `offered ${other.name} ${n} ${what} for ${m} ${want}`; if (!open) remember(other.a, turn, `${me.name} offered you ${n} ${what} for ${m} ${want}.${say ? ` ${me.name} said: "${say}"` : ''} You can accept it.`); }
    }
    else if (act === 'accept') {
      const o = other && world.offers.find((x) => x.from === other.id && (x.to === id || (!x.to && x.from !== id)));
      if (!o) fail(other ? `went to take up ${other.name}’s offer, but there wasn’t one` : 'wanted to accept an offer, but wasn’t sure whose');
      else if (o.to ? other.a.at !== a.at : a.at !== 'market') fail(o.to ? `went to take up ${other.name}’s offer, but ${other.name} wasn’t there` : 'wanted to take up an offer from the stall, but wasn’t at the market');
      else if ((a.bag[o.want] || 0) < o.m) fail(`wanted to take up ${other.name}’s offer, but didn’t have ${o.m} ${o.want}`);
      else if ((other.a.bag[o.what] || 0) < o.n) { world.offers = world.offers.filter((x) => x !== o); fail(`went to take up ${other.name}’s offer, but ${other.name} no longer had the ${o.what}`); }
      else {
        a.bag[o.want] -= o.m; other.a.bag[o.want] = Math.min(BAG_MAX, (other.a.bag[o.want] || 0) + o.m); other.a.bag[o.what] -= o.n; a.bag[o.what] = Math.min(BAG_MAX, (a.bag[o.what] || 0) + o.n);
        world.offers = world.offers.filter((x) => x !== o); world.trades = (world.trades || 0) + 1;
        for (const x of [a, other.a]) { x.needs.company = clamp(x.needs.company + 1); x.needs.purpose = clamp(x.needs.purpose + 1); }
        did = `traded with ${other.name}: gave ${o.m} ${o.want}, got ${o.n} ${o.what}`; remember(other.a, turn, `${me.name} took up your offer: you gave ${o.n} ${o.what} and got ${o.m} ${o.want}.`);
      }
    }
    else if (act === 'store' || act === 'take') {
      if (!has(world, 'storehouse')) fail('looked for a storehouse, but nobody has built one yet');
      else if (a.at !== 'works') fail('wanted to use the storehouse, but it is at the works');
      else if (act === 'store') { const n = Math.min(4, Math.max(1, Math.round(Number(d.n) || 1)), a.bag[what] || 0); const room = STORE_MAX - Object.values(world.store).reduce((x, y) => x + y, 0); if (!what || n < 1) fail('wanted to put something in the storehouse, but had nothing to put'); else if (room < n) fail('found the storehouse full'); else { a.bag[what] -= n; world.store[what] = (world.store[what] || 0) + n; a.needs.purpose = clamp(a.needs.purpose + 1.5); did = `put ${n} ${what} in the storehouse`; } }
      else { const kind = what && world.store[what] > 0 ? what : null; if (!kind) fail(`looked in the storehouse for ${what || 'something'}, but there was none`); else if ((a.bag[kind] || 0) >= BAG_MAX) fail(`couldn’t carry any more ${kind}`); else { world.store[kind]--; a.bag[kind] = (a.bag[kind] || 0) + 1; did = `took 1 ${kind} from the storehouse`; } }
    }
    else if (act === 'found' || act === 'join') {
      const gname = tidy(d.group, 30), g = world.groups.find((x) => x.name.toLowerCase() === gname.toLowerCase()), mine = world.groups.filter((x) => x.members.some((y) => y.id === id)).length;
      if (!gname) fail(`wanted to ${act} a group, but didn’t name it`);
      else if (mine >= 3) fail('is already in three groups, which is plenty');
      else if (act === 'found') { if (g) fail(`wanted to found ${gname}, but it already exists`); else if (world.groups.length >= GROUPS_MAX) fail('wanted to found a group, but the island has as many as it can keep track of'); else { world.groups.push({ name: gname, about: tidy(d.about, 100) || 'no purpose given yet', founder: id, turn, members: [{ id, name: me.name }] }); a.needs.purpose = clamp(a.needs.purpose + 2); did = `founded a group: ${gname}`; for (const o of agents) if (o.id !== id) remember(o.a, turn, `${me.name} founded a group called ${gname}: ${tidy(d.about, 100) || 'no purpose given yet'}. Anyone can join.`); } }
      else if (!g) fail(`wanted to join ${gname}, but there is no such group`);
      else if (g.members.some((y) => y.id === id)) fail(`is already in ${g.name}`);
      else { g.members.push({ id, name: me.name }); a.needs.company = clamp(a.needs.company + 1.5); did = `joined ${g.name}`; for (const y of g.members) if (y.id !== id && byId.get(y.id)) remember(byId.get(y.id).a, turn, `${me.name} joined ${g.name}.`); }
    }
    else if (act === 'work') { a.needs.purpose = clamp(a.needs.purpose + 2.5); did = `worked (${tidy(me.sheet.role, 40)})`; }
    Object.assign(a, { doing: did, say: ok || act === 'talk' ? say : '', why, lastOk: ok });
    remember(a, turn, `You ${did}.${a.say ? ` You said: "${a.say}"` : ''}`);
    feed.push({ t: turn, who: id, name: me.name, text: did, say: a.say, why, ok });
    if (a.whisper && !a.whisper.used) { a.whisper.used = true; a.whisper.did = did; }
  }
  // the half hour passes: feelings slip, and what was taken grows back a little
  const lamps = Math.min(3, world.built.lamp || 0);
  for (const { a } of agents) for (const [k, slip] of Object.entries(NEEDS)) a.needs[k] = r1(clamp(a.needs[k] - (k === 'cozy' ? slip - lamps * 0.04 : slip)));
  for (const k of Object.keys(GOODS)) world.stock[k] = Math.min(limitOf(world, k), r1(world.stock[k] + growOf(world, k)));
  world.offers = world.offers.filter((o) => turn - o.turn < OFFER_TURNS && byId.has(o.from));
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
  const groupsOf = (id) => (world.groups || []).filter((g) => g.members.some((m) => m.id === id)).map((g) => g.name);
  for (const id of Object.keys(agents)) agents[id].groups = groupsOf(id);
  return { turn: world.turn, at: world.lastTurnAt, stock: world.stock, built: world.built || {}, builders: world.builders || {}, projects: Object.fromEntries(Object.keys(world.projects || {}).map((k) => [k, { needs: still({ projects: world.projects }, k), by: world.projects[k].by }])), store: world.store || {}, hasStore: has({ built: world.built || {} }, 'storehouse'), offers: (world.offers || []).map((o) => ({ from: o.fromName, to: o.to ? (agents[o.to] ? o.to : null) : null, open: !o.to, text: offerText(o) })), groups: world.groups || [], trades: world.trades || 0, agents, feed: ((f.exists && f.get('items')) || []).slice(0, 24) };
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
