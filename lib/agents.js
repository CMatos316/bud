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
import { experimentsTick, measure, EXPERIMENTS } from './experiments.js';
import { weatherFor } from './life.js';
import { orchestrate, applyApproved, storyTick, takeTrouble, adminChannel } from './orchestrator.js';

// What the island looks like right now, in a line, so that what a bud says fits what anyone watching can see:
// the season, the weather the island page is showing, and the time of day.
export function sceneLine(now, hour) {
  const month = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'numeric' }).format(new Date(now)));
  const season = month === 12 || month <= 2 ? 'winter' : month <= 5 ? 'spring' : month <= 8 ? 'summer' : 'autumn', wx = weatherFor(now);
  const sky = { storm: 'a storm is passing over, with heavy rain', rain: 'it is raining', snow: 'snow is falling', ice: 'there is snow on the ground and ice on the pond (buds fish through a hole in it)', fog: 'it is foggy', rainbow: 'the rain has stopped and there is a rainbow' }[wx] || (season === 'winter' ? 'it is cold and clear' : 'the weather is fair');
  const time = hour < 11 ? 'morning' : hour < 17 ? 'afternoon' : hour < 20 ? 'evening, getting dark' : hour < 22 ? 'night, with the fire lit in the square' : 'late at night, and buds are heading home to bed';
  return `It is ${season}; ${sky}. It is ${time}.`;
}

export const FAST = 'claude-haiku-5-5', DEEP = 'claude-sonnet-5-5';
export const GRAND = 'claude-opus-5-5';   // the orchestrator (lib/orchestrator.js)
const PRICE = { [FAST]: [0.10, 0.50], [DEEP]: [2, 10], [GRAND]: [4, 20] };   // dollars per million tokens, in and out (checked 4 Dec 2026)
// The island's pace. Left alone it takes a turn every half hour. While somebody has the island page open it takes one
// every two minutes, up to FAST_PER_DAY of those a day. Everything that passes with time (feelings slipping, things
// growing back, offers and votes running out) goes by the island's clock in minutes, so a short turn is a small step.
// The slow things a bud does (gathering, working, resting, building) keep it busy for half an hour of that clock, so
// watching makes the island livelier (walking, talking, trading, voting) without making anyone richer faster.
export const TURN_MS = 30 * 60e3, FAST_MS = 2 * 60e3, WATCH_MS = 3 * 60e3, FAST_PER_DAY = 150;
const SLOW = ['gather', 'work', 'rest', 'build', 'craft'], SLOW_MIN = 30, LAPSE_MIN = 120;
export const budgetCap = () => Number(process.env.AGENT_BUDGET_USD) || 40;

/* ---------- the world's rules ---------- */
export const PLACES = {
  home: { name: 'your home', about: 'your own home: go inside to rest, eat or sleep. You can also visit another bud at their home (go, where home, to their name) if they are in' },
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
// Every bud has its own home, and a home is a place of its own: 'home:<owner id>'. Two buds are only together at home
// when one is visiting the other. (Older saves say just 'home', meaning the bud's own.)
export const isHome = (at) => at === 'home' || String(at).startsWith('home:');
export const homeOf = (id) => `home:${id}`;
const placeInfo = (at) => (isHome(at) ? PLACES.home : PLACES[at]);
// how a place reads to one bud: its own home is "your home", another's is "Liv's home"
const placeName = (at, meId, byId) => { if (!isHome(at)) return PLACES[at].name; const owner = String(at).slice(5); return !owner || owner === meId ? 'your home' : `${byId.get(owner)?.name || 'another bud'}’s home`; };
// The island can grow: the orchestrator (lib/orchestrator.js) may add buildings (world.bp), things that can be made
// (world.goods) and how to make them (world.recipes), once a person has approved each one. Everything below reads the
// fixed lists and the added ones together. Added goods are only ever made, never gathered.
export const bpOf = (world) => (world.bp && Object.keys(world.bp).length ? { ...BLUEPRINTS, ...world.bp } : BLUEPRINTS);
export const goodsOf = (world) => (world.goods && Object.keys(world.goods).length ? { ...GOODS, ...world.goods } : GOODS);
const nameB = (world, kind) => NAMES_OF[kind] || `the ${String(bpOf(world)[kind]?.name || kind).toLowerCase()}`;
// what the added buildings that stand at a place do for a bud resting there, for gathering, for growing and for needs slipping
const fx = (world, type) => Object.entries(world.bp || {}).filter(([k, b]) => has(world, k) && b.effect && b.effect.type === type).map(([k, b]) => ({ key: k, ...b, ...b.effect }));
const NAMES_OF = { garden: 'the garden', workshop: 'the workshop', storehouse: 'the storehouse', stall: 'the market stall', teahouse: 'the tea house', lamp: 'a glow lamp', hall: 'the meeting hall' };
const OFFER_TURNS = 4, GROUPS_MAX = 6, STORE_MAX = 60;

/* ---------- the Charter: laws the buds make, that the island then enforces ----------
   Any bud can pin a proposal to the notice board (or put it to the meeting hall). Everyone can vote, from anywhere.
   A proposal closes after VOTE_TURNS turns or once everyone has voted, and passes by the Charter's own rule, which is
   itself something they can vote to change. Typed laws are enforced here, automatically; customs are only words, and
   it is up to the buds to mind them.
   Bedrock, which no vote can change: no law can hurt, starve, shut in or throw out a bud (none of the kinds below can,
   and the soup pot is outside the law); and two thirds of ALL buds saying yes always passes a proposal, whatever the
   Charter says, so there is always a way back. */
export const LAW_KINDS = ['tithe', 'ration', 'protect', 'storefor', 'keeper', 'passrule', 'custom', 'repeal'];
export const PASS_RULES = { half: 'more than half of those voting', twothirds: 'at least two thirds of those voting', all: 'everyone who votes' };
const VOTE_TURNS = 4, PROPOSALS_MAX = 3, CUSTOMS_MAX = 6;
export const newCharter = () => ({ rule: 'half', laws: [], n: 0 });
// what a proposal would do, checked and put into plain words; null if it makes no sense
function draftLaw(d, world, byName) {
  const kind = LAW_KINDS.includes(d.law) ? d.law : null, n = Math.round(Number(d.n) || 0), what = GOODS[d.what] ? d.what : null;
  if (kind === 'tithe') { const r = Math.min(50, Math.max(0, n)); return r >= 5 ? { kind, amt: r, text: `${r}% of everything gathered goes to the storehouse` } : null; }
  if (kind === 'ration') { const m = Math.min(10, Math.max(1, n)); return { kind, amt: m, text: `nobody takes more than ${m} thing${m === 1 ? '' : 's'} a day from the storehouse` }; }
  if (kind === 'protect') return what ? { kind, what, text: `nobody gathers ${what}, so it can grow back` } : null;
  if (kind === 'storefor') { const g = world.groups.find((x) => x.name.toLowerCase() === tidy(d.group, 30).toLowerCase()); return g ? { kind, group: g.name, text: `only members of ${g.name} may take from the storehouse` } : null; }
  if (kind === 'keeper') { const o = byName.get(String(d.to || '').trim().toLowerCase()); return o ? { kind, who: o.id, whoName: o.name, text: `only ${o.name}, as storekeeper, may take from the storehouse (to hand things out)` } : null; }
  if (kind === 'passrule') return PASS_RULES[d.rule] ? { kind, rule: d.rule, text: `from now on a proposal passes with ${PASS_RULES[d.rule]}` } : null;
  if (kind === 'custom') { const t = tidy(d.about, 120); return t ? { kind, text: t } : null; }
  if (kind === 'repeal') { const l = world.charter.laws.find((x) => x.n === n); return l ? { kind, target: n, text: `repeal law ${n} (“${l.text}”)` } : null; }
  return null;
}
const SINGLE = ['tithe', 'ration', 'storefor', 'keeper'];   // a new one of these replaces the old one
function enact(world, p) {
  const c = world.charter;
  if (p.law.kind === 'repeal') c.laws = c.laws.filter((l) => l.n !== p.law.target);
  else if (p.law.kind === 'passrule') c.rule = p.law.rule;
  else {
    c.laws = c.laws.filter((l) => !(SINGLE.includes(p.law.kind) && l.kind === p.law.kind) && !(p.law.kind === 'protect' && l.kind === 'protect' && l.what === p.law.what));
    if (p.law.kind === 'custom' && c.laws.filter((l) => l.kind === 'custom').length >= CUSTOMS_MAX) c.laws.splice(c.laws.findIndex((l) => l.kind === 'custom'), 1);
    c.laws.push({ ...p.law, n: ++c.n, by: p.byName, turn: world.turn });
  }
}
const lawOf = (world, kind, what) => world.charter.laws.find((l) => l.kind === kind && (what === undefined || l.what === what));
// close what is due: counts the votes by the Charter's rule, with the two-thirds-of-everyone bedrock on top
function closeVotes(world, agents, turn) {
  const N = agents.length, open = [];
  for (const p of world.proposals) {
    const yes = p.yes.length, no = p.no.length, votes = yes + no;
    if (p.clock === undefined) p.clock = world.clock;   // (pinned before the island kept a clock)
    if (world.clock - p.clock < LAPSE_MIN && votes < N) { open.push(p); continue; }
    const rule = world.charter.rule, byRule = votes >= Math.min(2, N) && (rule === 'all' ? no === 0 : rule === 'twothirds' ? yes * 3 >= votes * 2 : yes * 2 > votes), bedrock = yes * 3 >= N * 2;
    const passed = byRule || bedrock;
    if (passed) enact(world, p);
    world.decided = [{ n: p.n, text: p.law.text, by: p.byName, yes, no, passed, turn }, ...(world.decided || [])].slice(0, 12);
    for (const o of agents) remember(o.a, turn, `The vote on proposal ${p.n} (“${p.law.text}”, from ${p.byName}) closed: ${yes} yes, ${no} no. It ${passed ? 'passed and is now the law' : 'did not pass'}.`);
  }
  world.proposals = open;
}
// (food grows twice as fast as it first did, and there is more of it: the island was growing under half of what its buds needed)
export const GOODS = { fish: { max: 10, grow: 2, food: 3 }, berries: { max: 12, grow: 2, food: 2 }, wood: { max: 10, grow: 0.5 }, glow: { max: 4, grow: 0.34 }, stone: { max: 12, grow: 1 } };
export const NEEDS = { full: 0.35, cozy: 0.25, company: 0.3, purpose: 0.25 };   // how much each slips per turn (0 to 10)
const BAG_MAX = 12, MEMORY_MAX = 40, FEED_MAX = 60, SLEEPY = 2, WELL = 6, SOUP = 4;
const ACTIONS = ['go', 'gather', 'eat', 'rest', 'soup', 'give', 'talk', 'work', 'build', 'offer', 'accept', 'store', 'take', 'found', 'join', 'propose', 'vote', 'craft', 'wish'];
const clamp = (v, a = 0, b = 10) => Math.min(b, Math.max(a, v));
const r1 = (v) => Math.round(v * 10) / 10, r3 = (v) => Math.round(v * 1000) / 1000;
export const newAgent = () => ({ needs: { full: 7, cozy: 7, company: 6, purpose: 6 }, bag: {}, at: 'home', memory: [], beliefs: [], plan: '', doing: 'just woke up', say: '', why: '' });
export const newWorld = () => ({ turn: 0, stock: Object.fromEntries(Object.entries(GOODS).map(([k, g]) => [k, g.max])), lastTurnAt: 0, clock: 0, reflected: '', bill: { month: '', usd: 0, calls: 0 }, built: {}, builders: {}, projects: {}, bp: {}, goods: {}, recipes: [], wishes: [], story: null, chapters: [], store: {}, offers: [], groups: [], charter: newCharter(), proposals: [], decided: [], pn: 0, today: '' });
export const has = (world, kind) => (world.built[kind] || 0) > 0;
// this week's experiment (lib/experiments.js), if it has not run out
export const expOf = (world) => (world.exp && (!world.exp.until || (world.lastTurnAt || 0) < world.exp.until) ? world.exp.id : null);
const growMul = (world) => (expOf(world) === 'lean' ? 0.5 : expOf(world) === 'plenty' ? 2 : 1);
const limitOf = (world, k) => Math.max(1, Math.round((GOODS[k].max + (k === 'berries' && has(world, 'garden') ? 4 : 0) + fx(world, 'grow').filter((e) => e.good === k).reduce((x, e) => x + e.amount, 0)) * (expOf(world) === 'lean' ? 0.5 : 1))), growOf = (world, k) => (GOODS[k].grow + (k === 'berries' && has(world, 'garden') ? 0.5 : 0) + fx(world, 'grow').filter((e) => e.good === k).reduce((x, e) => x + e.amount / 8, 0)) * growMul(world);
const titheOf = (world) => (expOf(world) === 'decree' ? { amt: 40 } : world.charter.laws.find((l) => l.kind === 'tithe'));
const still = (world, kind) => Object.fromEntries(Object.entries(bpOf(world)[kind].cost).map(([k, n]) => [k, n - ((world.projects[kind]?.got || {})[k] || 0)]).filter(([, n]) => n > 0));
const list = (o) => Object.entries(o).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ');
const offerText = (o) => `${o.n} ${o.what} for ${o.m} ${o.want}`;
// Sleepy comes from being hungry, cold or lonely: things a sleepy bud can still mend (soup, a rest, a talk). Not from low
// purpose: a sleepy bud can do none of the things that raise purpose, so once it dropped there was no way back, and by
// the second day most of the island was stuck (the record, 6 Dec 2026).
export const sleepy = (a) => ['full', 'cozy', 'company'].some((k) => a.needs[k] < SLEEPY);
const well = (a) => Object.values(a.needs).every((v) => v >= WELL);
const feel = (v) => (v < SLEEPY ? 'very low' : v < 4 ? 'low' : v < WELL ? 'okay' : v < 8.5 ? 'good' : 'great');
const remember = (a, turn, text) => { a.memory = [...a.memory, { t: turn, text: tidy(text, 200) }].slice(-MEMORY_MAX); };

/* ---------- what a bud is shown, and how it answers ---------- */
export const actTool = (world) => ({
  name: 'act', description: 'Choose the one thing you do next.',
  input_schema: { type: 'object', properties: {
    do: { type: 'string', enum: ACTIONS, description: 'go: walk somewhere. gather: collect what this place gives. eat: eat food from your bag. rest: at home, by the fire in the square, or at the tea house. soup: at the dock, have a plain bowl. give: hand something from your bag to a bud who is here. talk: say something to a bud who is here. work: do your job. build: start a building here or put what you carry towards one (kind). offer: offer a swap, n of what for m of want, to a bud who is here (to), or to anyone if you are at the market stall. accept: take up an offer made to you (to = who offered). store / take: put things in, or take one thing from, the storehouse. found: start a group (group = its name, about = what it is for). join: join a group (group). craft: make something from a recipe, at the building it is made in (make). wish: say what you wish the island had that it does not (wish); somebody is listening, and things that several buds wish for tend to become possible. propose: at the notice board or the meeting hall, put a new law to a vote (law, with n / what / group / to / rule / about as that law needs). vote: vote on an open proposal (on = its number, yes = true or false).' },
    law: { type: 'string', enum: LAW_KINDS, description: 'For propose. tithe: n percent (5 to 50) of everything gathered goes to the storehouse. ration: nobody takes more than n things a day from the storehouse. protect: nobody gathers a thing (what). storefor: only members of a group (group) may take from the storehouse. keeper: only one bud (to) may take from the storehouse. passrule: change how proposals pass (rule). custom: any other rule in words (about); the island cannot enforce a custom, only buds can mind it. repeal: remove law number n.' },
    rule: { type: 'string', enum: Object.keys(PASS_RULES), description: 'For propose passrule: half, twothirds or all.' },
    on: { type: 'integer', description: 'For vote: the number of the proposal.' },
    yes: { type: 'boolean', description: 'For vote: true for yes, false for no.' },
    kind: { type: 'string', enum: Object.keys(bpOf(world)), description: 'For build: which building.' },
    make: { type: 'string', enum: world.recipes.length ? world.recipes.map((r) => r.out) : ['nothing'], description: 'For craft: which thing to make.' },
    wish: { type: 'string', description: 'For wish: what you wish the island had (a building, a thing to make, a place), and why, under 120 characters.' },
    n: { type: 'integer', description: 'For offer or store: how many of what you give (1 to 4).' },
    want: { type: 'string', enum: Object.keys(goodsOf(world)), description: 'For offer: what you want back.' },
    m: { type: 'integer', description: 'For offer: how many you want back (1 to 4).' },
    group: { type: 'string', description: 'For found or join: the group’s name, under 30 characters.' },
    about: { type: 'string', description: 'For found: what the group is for, under 90 characters.' },
    where: { type: 'string', enum: Object.keys(PLACES), description: 'For go: the place. home means your own home, unless you also give to (a bud’s name) to visit theirs.' },
    what: { type: 'string', enum: Object.keys(goodsOf(world)), description: 'For gather, eat, give, offer, store or take: which thing.' },
    to: { type: 'string', description: 'For give, talk or offer: the name of a bud who is in the same place as you. For accept: the name of the bud who made the offer.' },
    say: { type: 'string', description: 'One short line you say out loud, lowercase, under 100 characters. Leave empty to stay quiet.' },
    why: { type: 'string', description: 'A few words on why, lowercase, under 80 characters. Others can read this.' },
  }, required: ['do', 'why'] },
});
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
- You do ONE thing at a time. Gathering, working, resting and building each take about half an hour. Walking, talking, giving, trading, eating and voting are quick. The island decides what really happens and tells you; you cannot make something true just by saying it.
- You have four feelings from 0 to 10: full, cozy, company, purpose. They slip a little as time passes. Eating fills you (fish +3, berries +2). Resting at home makes you cozy. Time with other buds gives company. Doing your job, gathering and giving give purpose.
- You are always safe. If full, cozy or company gets very low you just get sleepy and can only walk, eat, rest, talk or have soup until it is better. The soup pot at the dock is free but plain.
- When all four feelings are good you gather twice as much. Things run out and grow back slowly, so sharing matters.
- Places: ${Object.entries(PLACES).map(([k, p]) => `${k} (${p.about})`).join('; ')}.
- Buds live like little people: they have homes they go into, they visit each other, and they go home to sleep at night and wake up there in the morning.
- You can only gather what the place you are in gives, and only give to, talk with or make an offer to a bud in the same place.
- Buds build things together. A building goes up at its own place once enough wood, stone and glow have been put in, by one bud or by many. What can be built: ${Object.entries(bpOf(world)).map(([k, b]) => `${k} (at ${b.at}; needs ${list(b.cost)}; ${b.about})`).join('; ')}.
- Buds trade. An offer is a swap of some of one thing for some of another. Glow is scarce and everybody wants it, so buds often name their price in glow.
- Buds can found groups (a co-op, a club, a council: whatever you think the island needs) and join them.
- Buds make their own laws. Any bud can pin a proposal at the notice board; every bud may vote on it from anywhere; it closes after two hours or once all have voted. Laws that pass are enforced by the island itself. Any law can be repealed, and how votes pass can itself be changed by a vote. No law can ever hurt, starve, shut in or throw out a bud, and two thirds of all buds can always pass a change.
${KIND}
Anyone watching the island sees you do what you choose, where you are, in the weather and light described. Let what you say fit that: speak about what you are actually doing and seeing, not about things that are not there.
Act the way ${name} would, from who you are. Answer by calling the act tool.`;
  const user = `${ctx.scene || `It is ${hour}:00.`} (Turn ${world.turn}.)
You are ${isHome(a.at) ? `inside ${placeName(a.at, me.id, new Map(cast.map((c) => [c.id, c])))}` : `at: ${a.at} (${PLACES[a.at].name})`}.
You feel: ${Object.entries(a.needs).map(([k, v]) => `${k} ${r1(v)} (${feel(v)})`).join(', ')}.${sleepy(a) ? ' You are sleepy.' : well(a) ? ' You feel well: you gather double.' : ''}
Your bag: ${bag}.
Left to gather on the island: ${Object.entries(world.stock).map(([k, n]) => `${k} ${Math.floor(n)}`).join(', ')}.
${Object.keys(world.built).length ? `Standing on the island: ${Object.entries(world.built).map(([k, n]) => `${nameB(world, k)}${n > 1 ? ` ×${n}` : ''}`).join(', ')}.\n` : ''}${world.recipes.length ? `Things that can be made: ${world.recipes.map((r) => `${r.out} (at ${nameB(world, r.at)}${has(world, r.at) ? '' : ', not built yet'}; from ${list(r.in)}; ${[goodsOf(world)[r.out]?.food ? `food +${goodsOf(world)[r.out].food}` : '', goodsOf(world)[r.out]?.cozy ? `cozy +${goodsOf(world)[r.out].cozy}` : ''].filter(Boolean).join(', ') || 'to give or trade'})`).join('; ')}.\n` : ''}${world.story ? `Happening on the island: ${world.story.title}. ${world.story.tell}\n` : ''}${Object.keys(world.projects).length ? `Being built: ${Object.keys(world.projects).map((k) => `${k} at ${bpOf(world)[k].at} (still needs ${list(still(world, k))})`).join('; ')}.\n` : ''}${has(world, 'storehouse') ? `In the storehouse: ${list(world.store) || 'nothing'}.\n` : ''}${world.offers.filter((o) => o.to === me.id).length ? `Offers made to you: ${world.offers.filter((o) => o.to === me.id).map((o) => `${o.fromName} offers ${offerText(o)}`).join('; ')}.\n` : ''}${world.offers.filter((o) => !o.to && o.from !== me.id).length ? `Offers at the market stall: ${world.offers.filter((o) => !o.to && o.from !== me.id).map((o) => `${o.fromName} offers ${offerText(o)}`).join('; ')}.\n` : ''}${world.groups.length ? `Groups: ${world.groups.map((g) => `${g.name} (${g.about}; members: ${g.members.map((x) => x.name).join(', ')})`).join('; ')}.\n` : ''}The Charter: proposals pass with ${PASS_RULES[world.charter.rule]}. ${world.charter.laws.length ? `Laws: ${world.charter.laws.map((l) => `${l.n}. ${l.text}${l.kind === 'custom' ? ' (a custom: not enforced by the island)' : ''}`).join(' ')}` : 'There are no laws yet.'}\n${world.proposals.length ? `Open proposals: ${world.proposals.map((p) => `#${p.n} from ${p.byName}: ${p.law.text} (${p.yes.length} yes, ${p.no.length} no; ${p.yes.includes(me.id) || p.no.includes(me.id) ? 'you have voted' : 'you have NOT voted yet'})`).join('; ')}.\n` : ''}Here with you: ${here.length ? here.map((c) => `${c.name} (${c.sheet.role}${sleepy(c.a) ? ', sleepy' : ''})`).join(', ') : 'nobody'}.
Elsewhere: ${away.length ? away.map((c) => `${c.name} (${c.sheet.role}) ${isHome(c.a.at) ? (c.a.at === homeOf(c.id) ? 'at home' : `visiting at ${placeName(c.a.at, me.id, new Map(cast.map((x) => [x.id, x])))}`) : `at ${c.a.at}`}`).join(', ') : 'nobody'}.
${expOf(world) ? `This week on the island: ${EXPERIMENTS[expOf(world)].title.toLowerCase()}.\n` : ''}${a.plan ? `Your plan for today: ${a.plan}\n` : ''}${a.beliefs.length ? `What you have come to think: ${a.beliefs.join(' | ')}\n` : ''}What you remember lately:
${a.memory.slice(-8).map((m) => `- ${m.text}`).join('\n') || '- (this is your first day living this way)'}${a.whisper && !a.whisper.used ? `\nYour person whispered to you: "${a.whisper.text}". You may follow it or not, as ${name} would.` : ''}
What do you do?`;
  return { system, user };
}

/* ---------- the island decides what really happened ---------- */
// agents: [{ id, name, sheet, a }]; decisions: Map(id → what the act tool returned). Changes world and agents in place;
// returns the feed lines. order is the order buds act in (shuffled by the caller).
// dt is how many minutes of island time this turn covers.
export function resolve(world, agents, decisions, order = agents.map((x) => x.id), dt = 30) {
  const clock = world.clock || 0, k = dt / 30;
  for (const x of agents) if (x.a.at === 'home' || !placeInfo(x.a.at)) x.a.at = homeOf(x.id);
  const byId = new Map(agents.map((x) => [x.id, x])), byName = new Map(agents.map((x) => [x.name.toLowerCase(), x])), feed = [], turn = world.turn;
  for (const id of order) {
    const me = byId.get(id), d = decisions.get(id); if (!me || !d) continue;
    const a = me.a, act = ACTIONS.includes(d.do) ? d.do : 'rest', what = goodsOf(world)[d.what] ? d.what : null, other = byName.get(String(d.to || '').trim().toLowerCase());
    const quiet = expOf(world) === 'quiet', say = quiet ? '' : tidy(d.say, 110), why = tidy(d.why, 90), tired = sleepy(a);
    let did = '', ok = true;
    const fail = (text) => { ok = false; did = text; };
    if (tired && ['gather', 'give', 'work', 'build', 'offer', 'store', 'found', 'propose'].includes(act)) fail(`was too sleepy to ${act} and dozed instead`);
    else if (act === 'go') {
      const where = PLACES[d.where] ? d.where : null, host = where === 'home' && other && other.id !== id ? other : null, to = where === 'home' ? homeOf(host ? host.id : id) : where;
      if (!where) fail('set off but wasn’t sure where to');
      else if (host && host.a.at !== homeOf(host.id)) fail(`went round to ${host.name}’s home and knocked, but nobody was in`);
      else if (to === a.at) did = isHome(to) ? 'stayed in' : `stayed at ${PLACES[to].name}`;
      else { a.at = to; if (host) { did = `went to visit ${host.name} at home`; host.a.needs.company = clamp(host.a.needs.company + 1); a.needs.company = clamp(a.needs.company + 1); remember(host.a, turn, `${me.name} came round to visit you at home.${say ? ` ${me.name} said: "${say}"` : ''}`); } else did = where === 'home' ? 'went home and went inside' : `walked to ${PLACES[to].name}`; }
    }
    else if (act === 'gather') {
      const gives = [].concat(placeInfo(a.at).gives || []), kind = what && gives.includes(what) ? what : gives.length === 1 ? gives[0] : null;
      if (!gives.length) fail(`looked for something to gather ${isHome(a.at) ? 'at home' : `at ${PLACES[a.at].name}`}, but nothing grows there`);
      else if (!kind) fail(`wasn’t sure what to gather at ${placeInfo(a.at).name}`);
      else if (lawOf(world, 'protect', kind)) fail(`went to gather ${kind}, but the law says nobody gathers ${kind} for now`);
      else if (world.stock[kind] < 1) fail(`went to gather ${kind}, but there was none left`);
      else if ((a.bag[kind] || 0) >= BAG_MAX) fail(`couldn’t carry any more ${kind}`);
      else { const n = Math.min((well(a) ? 2 : 1) + (has(world, 'workshop') && (kind === 'wood' || kind === 'stone') ? 1 : 0) + (fx(world, 'gather').some((e) => e.good === kind) ? 1 : 0), Math.floor(world.stock[kind]), BAG_MAX - (a.bag[kind] || 0)); world.stock[kind] -= n; a.bag[kind] = (a.bag[kind] || 0) + n; a.needs.purpose = clamp(a.needs.purpose + 0.5); did = `gathered ${n} ${kind}`;
        const tithe = has(world, 'storehouse') && titheOf(world);   // the tithe: a share of what is gathered goes straight to the storehouse
        if (tithe) { a.owed = (a.owed || 0) + n * tithe.amt / 100; const pay = Math.min(Math.floor(a.owed + 1e-9), a.bag[kind]); if (pay > 0) { a.owed -= pay; a.bag[kind] -= pay; world.store[kind] = (world.store[kind] || 0) + pay; world.tithed = (world.tithed || 0) + pay; did += `, and ${pay} of it went to the storehouse as the law says`; } } }
    }
    else if (act === 'eat') { const G = goodsOf(world), usable = (k) => (G[k].food || G[k].cozy) && a.bag[k] > 0, kind = what && usable(what) ? what : Object.keys(G).find((k) => G[k].food && a.bag[k] > 0); if (!kind) fail('wanted to eat, but had no food in the bag'); else { a.bag[kind]--; a.needs.full = clamp(a.needs.full + (G[kind].food || 0)); a.needs.cozy = clamp(a.needs.cozy + (G[kind].cozy || 0)); did = kind === 'fish' ? 'ate a fish' : kind === 'berries' ? 'ate some berries' : `${G[kind].food ? 'had' : 'used'} ${G[kind].name || kind}`; } }
    else if (act === 'rest' && fx(world, 'rest').some((e) => e.at === a.at)) { const e = fx(world, 'rest').filter((x) => x.at === a.at).sort((x, y) => y.amount - x.amount)[0]; a.needs[e.need] = clamp(a.needs[e.need] + e.amount); a.needs.cozy = clamp(a.needs.cozy + (e.need === 'cozy' ? 0 : 1)); did = `spent a while at the ${e.name.toLowerCase()}`; }
    else if (act === 'rest' && a.at === 'market' && has(world, 'teahouse')) { a.needs.cozy = clamp(a.needs.cozy + 2.5); a.needs.company = clamp(a.needs.company + 2); did = 'had tea at the tea house'; }
    else if (act === 'rest') { if (a.at === homeOf(id)) { a.needs.cozy = clamp(a.needs.cozy + 3); did = 'rested at home'; } else if (isHome(a.at)) { a.needs.cozy = clamp(a.needs.cozy + 1.5); a.needs.company = clamp(a.needs.company + 1.5); const host = byId.get(String(a.at).slice(5)); if (host && host.a.at === a.at) host.a.needs.company = clamp(host.a.needs.company + 1); did = `sat a while at ${host ? host.name : 'a friend'}’s home`; } else if (a.at === 'square') { a.needs.cozy = clamp(a.needs.cozy + 1.5); a.needs.company = clamp(a.needs.company + 0.5); did = 'warmed up by the fire'; } else { a.needs.cozy = clamp(a.needs.cozy + 0.5); did = `sat down for a bit at ${placeInfo(a.at).name}`; } }
    else if (act === 'soup') { if (a.at !== 'dock') fail('wanted soup, but the pot is at the dock'); else { a.needs.full = Math.max(a.needs.full, SOUP); did = 'had a plain bowl of the keeper’s soup'; } }
    else if (act === 'give') {
      if (!other || other.id === id) fail('wanted to give something, but wasn’t sure to whom');
      else if (other.a.at !== a.at) fail(`wanted to give ${other.name} something, but ${other.name} wasn’t there`);
      else if (!what || !(a.bag[what] > 0)) fail(`wanted to give ${other.name} ${what || 'something'}, but had none`);
      else if ((other.a.bag[what] || 0) >= BAG_MAX) fail(`offered ${other.name} ${what}, but ${other.name} couldn’t carry more`);
      else { a.bag[what]--; other.a.bag[what] = (other.a.bag[what] || 0) + 1; a.needs.company = clamp(a.needs.company + 1); a.needs.purpose = clamp(a.needs.purpose + 1); other.a.needs.company = clamp(other.a.needs.company + 1); world.gifts = (world.gifts || 0) + 1; did = `gave ${other.name} 1 ${what}`; remember(other.a, turn, `${me.name} gave you 1 ${what}.${say ? ` ${me.name} said: "${say}"` : ''}`); }
    }
    else if (act === 'talk') {
      if (!other || other.id === id) fail('wanted to talk, but wasn’t sure to whom');
      else if (other.a.at !== a.at) fail(`went to talk to ${other.name}, but ${other.name} wasn’t there`);
      else if (quiet) fail(`sat with ${other.name} a while, but nobody can speak this week`);
      else if (!say) fail(`stood near ${other.name} and couldn’t think what to say`);
      else { a.needs.company = clamp(a.needs.company + 2); other.a.needs.company = clamp(other.a.needs.company + 1); did = `talked with ${other.name}`; remember(other.a, turn, `${me.name} said to you: "${say}"`); }
    }
    else if (act === 'build') {
      const kind = bpOf(world)[d.kind] ? d.kind : null, bp = kind && bpOf(world)[kind];
      if (!kind) fail('wanted to build something, but wasn’t sure what');
      else if ((world.built[kind] || 0) >= (bp.max || 1)) fail(`thought about building ${nameB(world, kind)}, but it is already there`);
      else if (a.at !== bp.at) fail(`wanted to work on ${nameB(world, kind)}, but that goes up at ${PLACES[bp.at].name}`);
      else {
        const need = still(world, kind), put = {}; let left = 4;
        for (const k of Object.keys(need)) { const n = Math.min(need[k], a.bag[k] || 0, left); if (n > 0) { put[k] = n; left -= n; } }
        if (!Object.keys(put).length) fail(`wanted to work on ${nameB(world, kind)}, but carried nothing it needs (${list(need)})`);
        else {
          const pr = world.projects[kind] || (world.projects[kind] = { got: {}, by: [] });
          for (const [k, n] of Object.entries(put)) { a.bag[k] -= n; pr.got[k] = (pr.got[k] || 0) + n; }
          if (!pr.by.includes(me.name)) pr.by.push(me.name);
          a.needs.purpose = clamp(a.needs.purpose + 2);
          if (!Object.keys(still(world, kind)).length) { world.built[kind] = (world.built[kind] || 0) + 1; world.builders[kind] = [...new Set([...(world.builders[kind] || []), ...pr.by])]; delete world.projects[kind]; did = `put ${list(put)} into ${nameB(world, kind)} and finished it`; for (const o of agents) if (o.id !== id) remember(o.a, turn, `${nameB(world, kind)} was finished at ${PLACES[bp.at].name}, built by ${world.builders[kind].join(', ')}. Now: ${bp.about}.`); }
          else did = `put ${list(put)} towards ${nameB(world, kind)} (still needs ${list(still(world, kind))})`;
        }
      }
    }
    else if (act === 'offer') {
      const n = Math.min(4, Math.max(1, Math.round(Number(d.n) || 1))), m = Math.min(4, Math.max(1, Math.round(Number(d.m) || 1))), want = goodsOf(world)[d.want] ? d.want : null, open = !other && a.at === 'market' && has(world, 'stall');
      if (!what || !want || what === want) fail('wanted to offer a swap, but didn’t say what for what');
      else if ((a.bag[what] || 0) < n) fail(`wanted to offer ${n} ${what}, but didn’t have that many`);
      else if (!other && !open) fail('wanted to make an offer, but there was nobody to make it to (an offer to everyone needs the market stall)');
      else if (other && (other.id === id || other.a.at !== a.at)) fail(`wanted to make ${other.name} an offer, but ${other.name} wasn’t there`);
      else { world.offers = [...world.offers.filter((o) => o.from !== id), { from: id, fromName: me.name, to: open ? null : other.id, what, n, want, m, turn, clock }]; did = open ? `left an offer at the market stall: ${n} ${what} for ${m} ${want}` : `offered ${other.name} ${n} ${what} for ${m} ${want}`; if (!open) remember(other.a, turn, `${me.name} offered you ${n} ${what} for ${m} ${want}.${say ? ` ${me.name} said: "${say}"` : ''} You can accept it.`); }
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
      else if (lawOf(world, 'keeper') && lawOf(world, 'keeper').who !== id) fail(`went to take from the storehouse, but the law says only ${lawOf(world, 'keeper').whoName} may`);
      else if (lawOf(world, 'storefor') && !world.groups.some((g) => g.name === lawOf(world, 'storefor').group && g.members.some((y) => y.id === id))) fail(`went to take from the storehouse, but the law says only members of ${lawOf(world, 'storefor').group} may`);
      else if (lawOf(world, 'ration') && a.took && a.took.day === world.today && a.took.n >= lawOf(world, 'ration').amt) fail(`went to take from the storehouse, but had already taken today’s ${lawOf(world, 'ration').amt}`);
      else { const kind = what && world.store[what] > 0 ? what : null; if (!kind) fail(`looked in the storehouse for ${what || 'something'}, but there was none`); else if ((a.bag[kind] || 0) >= BAG_MAX) fail(`couldn’t carry any more ${kind}`); else { world.store[kind]--; a.bag[kind] = (a.bag[kind] || 0) + 1; a.took = { day: world.today, n: (a.took && a.took.day === world.today ? a.took.n : 0) + 1 }; did = `took 1 ${kind} from the storehouse`; } }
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
    else if (act === 'propose') {
      const law = draftLaw(d, world, byName);
      if (a.at !== 'board' && !(a.at === 'works' && has(world, 'hall'))) fail('wanted to propose a law, but proposals are pinned at the notice board');
      else if (!law) fail('wanted to propose a law, but it didn’t make sense as written');
      else if (world.proposals.some((p) => p.by === id)) fail('already has a proposal waiting on a vote');
      else if (world.proposals.length >= PROPOSALS_MAX) fail('went to pin a proposal, but the board was full');
      else { const p = { n: ++world.pn, law, by: id, byName: me.name, turn, clock, yes: [id], no: [] }; world.proposals.push(p); a.needs.purpose = clamp(a.needs.purpose + 2); did = `proposed a law (#${p.n}): ${law.text}`; for (const o of agents) if (o.id !== id) remember(o.a, turn, `${me.name} proposed a law (#${p.n}): ${law.text}.${say ? ` ${me.name} said: "${say}"` : ''} You can vote on it.`); }
    }
    else if (act === 'vote') {
      const p = world.proposals.find((x) => x.n === Math.round(Number(d.on))) || (world.proposals.length === 1 ? world.proposals[0] : null);
      if (!p) fail('wanted to vote, but wasn’t sure on what');
      else if (p.yes.includes(id) || p.no.includes(id)) fail(`had already voted on proposal ${p.n}`);
      else { (d.yes === false ? p.no : p.yes).push(id); a.needs.purpose = clamp(a.needs.purpose + 1); if (has(world, 'hall')) a.needs.company = clamp(a.needs.company + 1); did = `voted ${d.yes === false ? 'no' : 'yes'} on proposal ${p.n} (${p.law.text})`; }
    }
    else if (act === 'craft') {
      const r = world.recipes.find((x) => x.out === d.make) || (world.recipes.length === 1 ? world.recipes[0] : null), G = goodsOf(world);
      if (!r) fail('wanted to make something, but nobody knows how to make that');
      else if (!has(world, r.at)) fail(`wanted to make ${G[r.out].name}, but ${nameB(world, r.at)} has not been built yet`);
      else if (a.at !== bpOf(world)[r.at].at) fail(`wanted to make ${G[r.out].name}, but that is done at ${nameB(world, r.at)}`);
      else if (Object.entries(r.in).some(([k, n]) => (a.bag[k] || 0) < n)) fail(`wanted to make ${G[r.out].name}, but it takes ${list(r.in)}`);
      else if ((a.bag[r.out] || 0) + r.n > BAG_MAX) fail(`couldn’t carry any more ${G[r.out].name}`);
      else { for (const [k, n] of Object.entries(r.in)) a.bag[k] -= n; a.bag[r.out] = (a.bag[r.out] || 0) + r.n; a.needs.purpose = clamp(a.needs.purpose + 1.5); world.made = (world.made || 0) + r.n; did = `made ${r.n} ${G[r.out].name} at ${nameB(world, r.at)}`; }
    }
    else if (act === 'wish') {
      const text = tidy(d.wish, 130);
      if (!text) fail('made a wish, but couldn’t put it into words');
      else if (world.wishes.some((w) => w.by === id && turn - w.turn < 40)) fail('has already made a wish lately');
      else { world.wishes = [...world.wishes, { by: id, name: me.name, text, turn }].slice(-30); a.needs.purpose = clamp(a.needs.purpose + 0.5); did = `wished the island had: ${text}`; }
    }
    else if (act === 'work') { a.needs.purpose = clamp(a.needs.purpose + 2.5); did = `worked (${tidy(me.sheet.role, 40)})`; }
    Object.assign(a, { doing: did, say: ok || act === 'talk' ? say : '', why, lastOk: ok, act, with: other && other.id !== id ? other.id : null, item: act === 'build' ? (bpOf(world)[d.kind] ? d.kind : null) : act === 'craft' ? (d.make || null) : what, busyUntil: ok && SLOW.includes(act) ? clock + dt + SLOW_MIN : 0 });   // (the clock reaches clock + dt at the end of this turn, which is "now")
    remember(a, turn, `You ${did}.${a.say ? ` You said: "${a.say}"` : ''}`);
    feed.push({ t: turn, who: id, name: me.name, text: did, say: a.say, why, ok });
    if (a.whisper && !a.whisper.used) { a.whisper.used = true; a.whisper.did = did; }
  }
  // the half hour passes: feelings slip, and what was taken grows back a little
  for (const x of agents) if (isHome(x.a.at) && x.a.at !== homeOf(x.id)) { const host = byId.get(String(x.a.at).slice(5)); if (!host || host.a.at !== x.a.at) { x.a.at = 'square'; remember(x.a, turn, `${host ? host.name : 'Your host'} went out, so you left too and walked to the square.`); } }
  const lamps = Math.min(3, world.built.lamp || 0);
  const slow = Object.fromEntries(Object.keys(NEEDS).map((n) => [n, Math.min(0.08, fx(world, 'slow').filter((e) => e.need === n).reduce((x, e) => x + e.amount, 0))]));
  for (const { a } of agents) for (const [need, slip] of Object.entries(NEEDS)) a.needs[need] = r3(clamp(a.needs[need] - Math.max(0.05, (need === 'cozy' ? slip - lamps * 0.04 : slip) - slow[need]) * k));
  for (const g of Object.keys(GOODS)) world.stock[g] = Math.min(limitOf(world, g), r3(world.stock[g] + growOf(world, g) * k));
  world.clock = r3(clock + dt);
  world.offers = world.offers.filter((o) => world.clock - (o.clock ?? clock) < LAPSE_MIN && byId.has(o.from));
  closeVotes(world, agents, turn);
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
const agentsCol = () => guild().collection('agents'), watchRef = () => guild().collection('meta').doc('agentWatch');
// the island page says "someone is looking" (at most one write a minute)
export async function touchWatch(now = Date.now()) { const s = await watchRef().get(); if (!s.exists || now - (s.get('at') || 0) > 50e3) await watchRef().set({ at: now }); }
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
  // somebody watching? then a turn every two minutes (within the day's allowance); otherwise every half hour
  const today0 = dayKey(now), wsn = force ? null : await watchRef().get(), watched = !!wsn && wsn.exists && now - (wsn.get('at') || 0) < WATCH_MS;
  const fastLeft = FAST_PER_DAY - (world.fast && world.fast.day === today0 ? world.fast.n : 0), fast = watched && fastLeft > 0;
  const gap = fast ? FAST_MS - 15e3 : TURN_MS - 60e3, since = now - (world.lastTurnAt || 0);
  if (!force && since < gap) return { ran: false, why: 'too soon' };
  if (world.bill.month === new Date(now).toISOString().slice(0, 7) && world.bill.usd >= budgetCap()) return { ran: false, why: `this month’s budget ($${budgetCap()}) is spent` };
  // claim the turn before the slow part, so two calls at once don't both run it
  const claimed = await db().runTransaction(async (tx) => { const s = await tx.get(worldRef()), last = s.exists ? s.get('lastTurnAt') || 0 : 0; if (!force && now - last < gap) return false; tx.set(worldRef(), { lastTurnAt: now }, { merge: true }); return true; });
  if (!claimed) return { ran: false, why: 'too soon' };
  // how much island time this turn covers: the real gap, but never more than half an hour (nights and pauses don't count)
  const dt = world.lastTurnAt ? Math.min(30, Math.max(1, Math.round((now - world.lastTurnAt) / 60e3))) : 30;
  world.lastTurnAt = now; if (fast && dt < 20) world.fast = { day: today0, n: (world.fast && world.fast.day === today0 ? world.fast.n : 0) + 1 };

  const [sheets, budSnap, agentSnap] = await Promise.all([allSheets(), guild().collection('buds').select('trueName', 'nickname').limit(200).get(), agentsCol().get()]);
  const saved = new Map(agentSnap.docs.map((d) => [d.id, d.data()]));
  const cast = budSnap.docs.filter((d) => sheets.get(d.id)).map((d) => ({ id: d.id, name: String(d.get('nickname') || d.get('trueName') || 'a bud').slice(0, 24), sheet: sheets.get(d.id), a: { ...newAgent(), ...(saved.get(d.id) || {}) } }));
  if (!cast.length) { return { ran: false, why: 'no bud has a character sheet yet' }; }
  // the weekend poll and the week's experiment (lib/experiments.js)
  let steer = {}; try { steer = await experimentsTick(world, cast, now, { rand, remember }); } catch (err) { console.error('experiments failed:', err.message); }
  if (expOf(world) === 'swap' && world.exp.swap) { const [x, y] = world.exp.swap.map((id) => cast.find((c) => c.id === id)); if (x && y) { const rx = x.sheet.role; x.sheet = { ...x.sheet, role: y.sheet.role }; y.sheet = { ...y.sheet, role: rx }; } }
  // what a person has approved from the orchestrator reaches the island here, and its situation moves along (lib/orchestrator.js)
  try { const got = await applyApproved(world, cast, now, remember); if (got.length) steer.applied = got; const end = storyTick(world, cast, now, remember); if (end) steer.story = end; } catch (err) { console.error('orchestrator apply failed:', err.message); world.orcError = { at: now, text: `bringing in approved proposals: ${err.message}`.slice(0, 400) }; }
  { const t = takeTrouble(); if (t) world.orcError = t; }
  const mindOf = (c) => (expOf(world) === 'minds' && (world.exp.minds || []).includes(c.id) ? DEEP : FAST);

  // a new day: everyone reads yesterday back first (the deeper model), then the day starts
  const today = dayKey(now); let reflected = 0;
  if (world.reflected !== today) {
    if (world.reflected) await inGroups(cast.filter((c) => c.a.memory.length >= 2), 6, async (c) => {
      try { const p = reflectPrompt(c), r = await callClaudeUsage({ model: DEEP, system: p.system, messages: [{ role: 'user', content: p.user }], tool: REFLECT_TOOL, maxTokens: 500 }); charge(world, DEEP, r.usage, now); applyReflection(c.a, r.input, world.reflected); reflected++; }
      catch (err) { console.error('reflection failed for', c.id, err.message); }
    });
    // morning: everybody slept in their own bed and wakes up there, a bit more rested
    if (world.reflected) for (const c of cast) { c.a.at = homeOf(c.id); c.a.needs.cozy = Math.max(c.a.needs.cozy, 6); c.a.busyUntil = 0; Object.assign(c.a, { act: 'rest', doing: 'woke up at home', say: '', with: null, lastOk: true }); remember(c.a, world.turn, 'You went home to bed last night, slept, and have just woken up at home.'); }
    world.reflected = today;
  }

  world.turn++; world.today = today;
  const decisions = new Map(), ctx = { world, cast, hour, scene: sceneLine(now, hour) };
  const awake = cast.filter((c) => !((c.a.busyUntil || 0) > (world.clock || 0) + dt + 2));   // a bud in the middle of something isn't asked
  await inGroups(awake, 8, async (c) => {
    try { const model = mindOf(c), p = turnPrompt(c, ctx), r = await callClaudeUsage({ model, system: p.system, messages: [{ role: 'user', content: p.user }], tool: actTool(world), maxTokens: 240 }); charge(world, model, r.usage, now); decisions.set(c.id, { ...r.input, model }); }
    catch (err) { if (err.code === 'no-key') throw err; console.error('turn failed for', c.id, err.message); world.turnError = { at: now, text: String(err.message).slice(0, 300) }; }
  });
  world.lastRun = { at: now, asked: awake.length, answered: decisions.size, minutes: dt, watched: fast };
  const order = cast.map((c) => c.id); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const whispered = cast.filter((c) => c.a.whisper && !c.a.whisper.used);
  const feed = resolve(world, cast, decisions, order, dt);

  const fsnap = await feedRef().get(), old = (fsnap.exists && fsnap.get('items')) || [];
  // for looking back: every decision this turn (who, on which model, what it chose, what happened), and the day's numbers
  const log = guild().collection('islandLog').doc(String(world.turn).padStart(6, '0')), dayRef = guild().collection('islandDays').doc(today);
  await Promise.all([
    log.set({ turn: world.turn, at: now, minutes: dt, watched: fast, exp: expOf(world), acts: feed.map((f) => ({ who: f.who, name: f.name, model: decisions.get(f.who)?.model || FAST, do: decisions.get(f.who)?.do || '', ok: f.ok, text: f.text, say: f.say, why: f.why })) }),
    dayRef.set({ day: today, turn: world.turn, exp: expOf(world), ...measure(world, cast) }),
    worldRef().set(world),
    feedRef().set({ items: [...feed.map((f) => ({ ...f, at: now })).reverse(), ...old].slice(0, FEED_MAX) }),
    ...cast.map((c) => agentsCol().doc(c.id).set(c.a)),
    // the whisper log: what was whispered, and what the bud did next
    ...whispered.map((c) => guild().collection('whispers').doc(`${c.id}_${c.a.whisper.at}`).set({ uid: c.id, bud: c.name, text: c.a.whisper.text, at: c.a.whisper.at, turn: world.turn, did: c.a.whisper.did || '', said: c.a.say || '', why: c.a.why || '' }, { merge: true })),
  ]);
  // once a day, after the turn is safely saved: the orchestrator reads the island and may propose something (to a person, not to the island)
  try { const o = await orchestrate(world, cast, [...feed.slice().reverse(), ...old], now, { hour, model: GRAND, experiment: expOf(world) }); if (o) { charge(world, GRAND, o.usage, now); await worldRef().set(world); steer.orchestrator = { proposed: o.proposed.length, chapter: o.chapter }; const t = takeTrouble(); if (t) world.orcError = t; world.orcRan = { at: now, proposed: o.proposed.length, chapter: o.chapter }; await worldRef().set(world); } } catch (err) { console.error('orchestrator failed:', err.message); world.orcError = { at: now, text: `the daily look: ${err.message}`.slice(0, 400) }; if (world.orcDay === today) await worldRef().set(world).catch(() => {}); }
  return { ran: true, turn: world.turn, minutes: dt, fast, buds: cast.length, acted: decisions.size, reflected, bill: world.bill, ...steer };
}

/* ---------- what the island page is shown ---------- */
export async function agentsView(me) {
  const [w, f, snap] = await Promise.all([worldRef().get(), feedRef().get(), agentsCol().get()]);
  if (!w.exists) return null;
  const world = w.data(), agents = {};
  for (const d of snap.docs) { const a = d.data(); if (a.at === 'home') a.at = homeOf(d.id); agents[d.id] = { at: a.at, act: a.act || '', ok: a.lastOk !== false, with: a.with || null, item: a.item || null, doing: a.doing, say: a.say || '', why: a.why || '', needs: a.needs, bag: a.bag || {}, sleepy: sleepy(a), busy: (a.busyUntil || 0) > (world.clock || 0) + 0.5, plan: a.plan || '', beliefs: a.beliefs || [], lately: (a.memory || []).slice(-5).map((m) => m.text), ...(d.id === me ? { whisper: a.whisper ? { text: a.whisper.text, day: a.whisper.day, used: !!a.whisper.used, did: a.whisper.did || '' } : null } : {}) }; }
  const groupsOf = (id) => (world.groups || []).filter((g) => g.members.some((m) => m.id === id)).map((g) => g.name);
  for (const id of Object.keys(agents)) agents[id].groups = groupsOf(id);
  return { turn: world.turn, at: world.lastTurnAt, asleep: hourET(Date.now()) < 8, fastLeft: FAST_PER_DAY - (world.fast && world.fast.day === dayKey() ? world.fast.n : 0), stock: world.stock, built: world.built || {}, builders: world.builders || {}, projects: Object.fromEntries(Object.keys(world.projects || {}).map((k) => [k, { needs: still({ projects: world.projects }, k), by: world.projects[k].by }])), store: world.store || {}, hasStore: has({ built: world.built || {} }, 'storehouse'), offers: (world.offers || []).map((o) => ({ from: o.fromName, to: o.to ? (agents[o.to] ? o.to : null) : null, open: !o.to, text: offerText(o) })), groups: world.groups || [], trades: world.trades || 0, charter: { rule: PASS_RULES[(world.charter || newCharter()).rule], laws: (world.charter || newCharter()).laws.map((l) => ({ n: l.n, text: l.text, custom: l.kind === 'custom', by: l.by })) }, proposals: (world.proposals || []).map((p) => ({ n: p.n, text: p.law.text, by: p.byName, yes: p.yes.length, no: p.no.length, mine: p.yes.includes(me) ? 'yes' : p.no.includes(me) ? 'no' : null })), decided: (world.decided || []).slice(0, 5), tithed: world.tithed || 0, added: Object.values(world.bp || {}).map((b) => ({ key: b.key, name: b.name, at: b.at, cost: b.cost, about: b.about, look: b.look, built: !!(world.built || {})[b.key] })), goods: world.goods || {}, recipes: (world.recipes || []).map((r) => ({ out: r.out, at: (world.bp || {})[r.at]?.name || r.at, in: r.in, n: r.n })), wishes: (world.wishes || []).slice(-8).map((w) => ({ name: w.name, text: w.text })), story: world.story ? { title: world.story.title, tell: world.story.tell, until: world.story.until } : null, chapters: (world.chapters || []).slice(-5), experiment: expOf(world) ? { title: EXPERIMENTS[expOf(world)].title, expect: EXPERIMENTS[expOf(world)].expect, until: world.exp.until, who: world.exp.who || null } : null, agents, feed: ((f.exists && f.get('items')) || []).slice(0, 24) };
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

// For a home's own page (/house): is its bud in, what is it doing, and who is round visiting.
export async function homeLife(owner) {
  const snap = await agentsCol().get(), mine = snap.docs.find((d) => d.id === owner); if (!mine) return null;
  const a = mine.data(), at = a.at === 'home' ? homeOf(owner) : a.at, asleep = hourET(Date.now()) < 8;
  return { in: asleep || at === homeOf(owner), asleep, at: isHome(at) ? 'home' : at, doing: a.doing || '', guests: asleep ? [] : snap.docs.filter((d) => d.id !== owner && d.data().at === homeOf(owner)).map((d) => d.id) };
}

// Is the island healthy? Everything a person needs to see where it is stuck, in plain facts (no secrets): for
// /api/world?island=status. I (Claude) can't see the live site, so this is how its state gets read back.
export async function islandStatus(now = Date.now()) {
  const g = guild(), [w, watch, sheets, buds, agents, orch] = await Promise.all([worldRef().get(), watchRef().get(), g.collection('sheets').get(), g.collection('buds').select('trueName').limit(200).get(), agentsCol().get(), g.collection('orchestra').get()]);
  const world = w.exists ? w.data() : null, ago = (t) => (t ? `${Math.round((now - t) / 60e3)} min ago` : 'never'), ch = adminChannel();
  const props = orch.docs.map((d) => d.data());
  return {
    now: new Date(now).toISOString(), hourEastern: hourET(now),
    turns: world ? { number: world.turn, last: ago(world.lastTurnAt), lastRun: world.lastRun ? { ...world.lastRun, at: ago(world.lastRun.at) } : null, paused: !!world.paused, asleepUntil8am: hourET(now) < 8, someoneWatching: watch.exists && now - (watch.get('at') || 0) < WATCH_MS, quickTurnsLeftToday: FAST_PER_DAY - (world.fast && world.fast.day === dayKey(now) ? world.fast.n : 0), lastBudError: world.turnError ? { ...world.turnError, at: ago(world.turnError.at) } : null } : 'the island has never taken a turn',
    buds: { made: buds.docs.length, withCharacterSheet: sheets.docs.length, livingOnIsland: agents.docs.length },
    bill: world ? { ...world.bill, capUsd: budgetCap(), spent: world.bill.month === new Date(now).toISOString().slice(0, 7) && world.bill.usd >= budgetCap() } : null,
    orchestrator: { channelVariableSeen: !!ch, channelEndsWith: ch ? ch.slice(-4) : null, channelLooksLikeAnId: /^\d{17,20}$/.test(ch), helloDelivered: !!world && world.orcChannel === ch && !!ch, switchedOff: !!world && world.orc === false, lastLook: world && world.orcRan ? { ...world.orcRan, at: ago(world.orcRan.at) } : null, lookedToday: !!world && world.orcDay === dayKey(now), restingForExperiment: !!world && !!expOf(world), lastError: world && world.orcError ? { ...world.orcError, at: ago(world.orcError.at) } : null,
      proposals: { waiting: props.filter((p) => p.status === 'pending').length, waitingAndPosted: props.filter((p) => p.status === 'pending' && p.messageId).length, approved: props.filter((p) => p.status === 'approved').length, applied: props.filter((p) => p.status === 'applied').length, rejected: props.filter((p) => p.status === 'rejected').length } },
    experiment: world && expOf(world) ? world.exp.title : null, poll: world ? world.poll || null : null,
  };
}

// What have the buds actually been doing? Read back from the turn-by-turn record (islandLog), the day's numbers
// (islandDays), the sheets and the whisper log: for /api/world?island=summary. It only reads; nothing is changed.
export async function islandSummary() {
  const g = guild(), [logs, sheets, buds, days, w, whispers] = await Promise.all([g.collection('islandLog').get(), g.collection('sheets').get(), g.collection('buds').select('trueName', 'nickname').limit(200).get(), g.collection('islandDays').get(), worldRef().get(), g.collection('whispers').get()]);
  const turns = logs.docs.map((d) => d.data()).filter((t) => Array.isArray(t.acts)).sort((a, b) => a.turn - b.turn);
  const names = buds.docs.map((d) => String(d.get('nickname') || d.get('trueName') || '').slice(0, 24)).filter(Boolean).sort((a, b) => b.length - a.length);
  const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; }, top = (o, n) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n));
  const pct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '0%'), pair = (a, b) => [a, b].sort().join(' & ');
  const blank = (text) => names.reduce((t, n) => t.split(n).join('X'), String(text || '')).replace(/\d+/g, 'N').slice(0, 80);
  const kinds = {}, failed = {}, reasons = {}, talkPairs = {}, giftPairs = {}, gathered = {}, givenWhat = {}, perBud = {}, perDay = {};
  let total = 0, lines = 0, missed = 0;
  const budOf = (n) => perBud[n] || (perBud[n] = { acts: 0, kinds: {}, lines: 0, failed: 0, talkedWith: {}, gaveTo: {}, gotFrom: {} });
  for (const t of turns) {
    const day = dayKey(t.at), pd = perDay[day] || (perDay[day] = { turns: 0, quickTurns: 0, acts: 0, talks: 0, gifts: 0, trades: 0 });
    pd.turns++; if (t.watched) pd.quickTurns++;
    for (const a of t.acts) {
      const kind = a.do || 'nothing', b = budOf(a.name);
      total++; pd.acts++; bump(kinds, kind); b.acts++; bump(b.kinds, kind);
      if (a.say) { lines++; b.lines++; }
      if (a.ok === false) { missed++; b.failed++; bump(failed, kind); bump(reasons, blank(a.text)); continue; }
      let m;
      if ((m = /^talked with (.+)$/.exec(a.text))) { pd.talks++; bump(talkPairs, pair(a.name, m[1])); bump(b.talkedWith, m[1]); bump(budOf(m[1]).talkedWith, a.name); }
      else if ((m = /^gave (.+) 1 (\w+)$/.exec(a.text))) { pd.gifts++; bump(giftPairs, `${a.name} → ${m[1]}`); bump(givenWhat, m[2]); bump(b.gaveTo, m[1]); bump(budOf(m[1]).gotFrom, a.name); }
      else if ((m = /^gathered (\d+) (\w+)/.exec(a.text))) bump(gathered, m[2], Number(m[1]));
      else if (/^traded with /.test(a.text)) pd.trades++;
    }
  }
  const world = w.exists ? w.data() : null, nDays = Object.keys(perDay).length || 1;
  const srcs = {}, modes = {}; for (const d of sheets.docs) { bump(srcs, d.get('source') || 'unknown'); bump(modes, d.get('mode') || 'unknown'); }
  return {
    record: { turns: turns.length, from: turns.length ? new Date(turns[0].at).toISOString() : null, to: turns.length ? new Date(turns.at(-1).at).toISOString() : null, days: nDays, choices: total },
    whatTheyChose: Object.fromEntries(Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, `${n} (${pct(n, total)})`])),
    didNotWork: { share: pct(missed, total), byKind: top(failed, 8), commonReasons: top(reasons, 10) },
    talking: { talks: Object.values(talkPairs).reduce((x, y) => x + y, 0), choicesWithALineSaid: `${lines} (${pct(lines, total)})`, pairsThatTalked: Object.keys(talkPairs).length, mostTalkative: top(talkPairs, 12), neverInATalk: Object.entries(perBud).filter(([, b]) => !Object.keys(b.talkedWith).length).map(([n]) => n) },
    giving: { gifts: Object.values(giftPairs).reduce((x, y) => x + y, 0), what: givenWhat, most: top(giftPairs, 12) },
    gatheredInAll: gathered, gatheredPerDay: Object.fromEntries(Object.entries(gathered).map(([k, n]) => [k, Math.round((n / nDays) * 10) / 10])),
    byDay: Object.fromEntries(Object.entries(perDay).map(([d, x]) => [d, `${x.turns} turns (${x.quickTurns} quick), ${x.acts} choices, ${x.talks} talks, ${x.gifts} gifts, ${x.trades} trades`])),
    byBud: Object.fromEntries(Object.entries(perBud).sort((a, b) => b[1].acts - a[1].acts).map(([n, b]) => [n, `${b.acts} choices: ${Object.entries(b.kinds).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([k, c]) => `${k} ${pct(c, b.acts)}`).join(', ')}; said a line ${b.lines} times; ${pct(b.failed, b.acts)} did not work; talked with ${Object.keys(b.talkedWith).length} buds; gave to ${Object.keys(b.gaveTo).length}, was given to by ${Object.keys(b.gotFrom).length}`])),
    sheets: { total: sheets.docs.length, writtenBy: srcs, kind: modes, stillAGuess: sheets.docs.filter((d) => d.get('provisional')).length },
    whispers: { sent: whispers.docs.length, followedByAnAct: whispers.docs.filter((d) => d.get('did')).length },
    dayNumbers: Object.fromEntries(days.docs.map((d) => d.data()).sort((a, b) => String(a.day).localeCompare(String(b.day))).slice(-10).map((d) => [d.day, `${d.exp ? `experiment ${d.exp}; ` : ''}held ${d.held}, unequal ${d.gini}, built ${d.built}, in store ${d.store}, laws ${d.laws}, groups ${d.groups}, trades ${d.trades}, gifts ${d.gifts}, tithed ${d.tithed}; feelings full ${d.full}, cozy ${d.cozy}, company ${d.company}, purpose ${d.purpose}; sleepy buds ${d.sleepy}`])),
    islandNow: world ? { turn: world.turn, built: world.built || {}, beingBuilt: Object.keys(world.projects || {}), store: world.store || {}, laws: ((world.charter || {}).laws || []).map((l) => l.text), howVotesPass: (world.charter || {}).rule || 'half', groups: (world.groups || []).map((g2) => `${g2.name} (${g2.members.length})`), added: Object.values(world.bp || {}).map((b) => b.name), recipes: (world.recipes || []).map((r) => r.out), wishes: (world.wishes || []).slice(-8).map((x) => `${x.name}: ${x.text}`), trades: world.trades || 0, gifts: world.gifts || 0, tithed: world.tithed || 0, made: world.made || 0 } : null,
  };
}
