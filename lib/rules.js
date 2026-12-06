// The island's rules for the one-week run ("the terrarium"): what exists, what a bud may do, and what a bud is told.
// Pure: nothing in this file touches the database or a model. lib/resolve.js decides what really happens;
// lib/agents.js runs the turns.
//
// NEUTRAL GROUND. The text a bud reads describes what the world lets it do and never what it should do.
// - No act is rewarded for being generous or for being industrious. The three things tracked about a bud (full, rest,
//   company) move only with what physically happened to it: eating, resting, time spent with another bud.
// - Sharing and owning are each one step. Half the buds read the sharing tools first and half the owning tools first
//   (a.order), so the order of the list is not what steers them, and we can check afterwards whether it did.
// - Nothing is named as money. Nothing says a bud is watched. No example leans one way.
// BEDROCK, which nothing here can break: no bud can be harmed, starved, shut in or thrown out; there is always soup at
// the dock; a bud's home is always its own; two thirds of all buds can always change the Charter (lib/charter.js).

export const tidy = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const clamp = (v, a = 0, b = 10) => Math.min(b, Math.max(a, v));
export const r1 = (v) => Math.round(v * 10) / 10, r3 = (v) => Math.round(v * 1000) / 1000;
export const int = (v, lo, hi, dflt = lo) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
export const count = (o) => Object.values(o || {}).reduce((x, y) => x + (y > 0 ? y : 0), 0);
export const list = (o) => Object.entries(o || {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ');

/* ---------- the numbers, all in one place (set for a one-week run; see claude/plan-terrarium.md) ---------- */
export const DAY_MIN = 960;                     // a waking day, 8am to midnight, in island minutes
export const SLOW_MIN = 30, LAPSE_MIN = 120;    // slow things take half an hour; offers and votes lapse after two hours
// What grows. max is the most the island holds, and what it holds again each morning; grow is per half hour through
// the day. Set from the old island's record (6 Dec): there, food came to under half of what 17 buds needed, most of
// them were hungry and stuck by the second day, and nobody got as far as trading or voting. So food here comes to
// about a fifth more than everyone needs, and it is wood, stone and above all glow that are short. A morning starts
// full and runs down, which gives the day a shape without anyone being told how to spend it.
export const GOODS = {
  fish: { max: 18, grow: 1.0, food: 3 }, berries: { max: 24, grow: 1.4, food: 2 },
  wood: { max: 20, grow: 1.0 }, stone: { max: 14, grow: 0.7 }, glow: { max: 4, grow: 0.2 },
};
export const SLIP = { full: 0.35, rest: 0.25, company: 0.3 };   // how much each slips per half hour (0 to 10)
export const BAG = 10, SHELF = 30, STOREHOUSE = 120, SOUP = 4, SLEEPY = 2, FED = 6, GARDEN_YIELD = 6;
export const START_BAG = { berries: 2, fish: 1 };
// Every home starts as the same tent. Each further step is a choice the bud makes, paid for out of what it has.
export const HOME_STEPS = [
  { chest: 10, shapes: ['tent'] },
  { chest: 20, shapes: ['hut', 'burrow'], cost: { wood: 6, stone: 4 } },
  { chest: 35, shapes: ['cottage', 'aframe'], cost: { wood: 12, stone: 8, glow: 2 } },
  { chest: 60, shapes: ['tall', 'stilt'], cost: { wood: 20, stone: 14, glow: 5 } },
];
export const SHAPE_NAMES = { tent: 'a tent', hut: 'a round hut', burrow: 'a burrow', cottage: 'a cottage', aframe: 'an A-frame', tall: 'a tall house', stilt: 'a house on stilts' };
export const LOANS_EACH = 3, LOAN_MAX = 6, GROUPS_MAX = 6, MEMORY_MAX = 40, MOMENTS_MAX = 6;

/* ---------- places and buildings ---------- */
export const PLACES = {
  home: { name: 'your home', about: 'your own home: rest, eat, sleep, and your own chest. To visit another bud at home: go, where home, to their name, if they are in' },
  square: { name: 'the square, by the fire', about: 'a fire, and the shared shelf: a store that belongs to everyone' },
  pond: { name: 'the pond', gives: 'fish', about: 'fish' },
  well: { name: 'the garden by the well', gives: 'berries', about: 'berries' },
  tree: { name: 'the big tree', gives: ['wood', 'glow'], about: 'wood, and glow (starlight the tree keeps)' },
  dock: { name: 'the dock', gives: 'stone', about: 'stones on the shore, and the soup pot' },
  board: { name: 'the notice board', about: 'proposals for laws, and the ledger of loans and promises' },
  works: { name: 'the works (the west plot)', about: 'a plot for building' },
  market: { name: 'the market (the east plot)', about: 'a plot for building' },
  shore: { name: 'the shore', about: 'sand and water; nothing to gather' },
  lookout: { name: 'the lookout', about: 'the highest spot, with a view of the whole island; nothing to gather' },
};
// own: this kind can belong to one bud (who then decides who may use it). The others are always everyone's, because
// nobody can be kept out of what they do.
export const BLUEPRINTS = {
  garden: { at: 'well', own: true, cost: { wood: 4, stone: 2 }, about: `gives ${GARDEN_YIELD} berries every morning: to its owner’s chest, or to the shared store if it is everyone’s` },
  workshop: { at: 'works', own: true, cost: { wood: 6, stone: 4 }, about: 'tools: a bud with the use of it gathers one more wood or stone each time' },
  stall: { at: 'market', own: true, cost: { wood: 5, glow: 2 }, about: 'a bud with the use of it can leave an offer there for any bud to take up' },
  teahouse: { at: 'market', own: true, cost: { wood: 6, stone: 3, glow: 2 }, about: 'a bud with the use of it can rest there, which rests it more than anywhere else' },
  storehouse: { at: 'works', cost: { wood: 8, stone: 6 }, about: 'makes the shared store four times as big, and reachable from the works too; always everyone’s' },
  lamp: { at: 'square', max: 3, cost: { wood: 2, glow: 3 }, about: 'a glow lamp: every bud tires a little more slowly; always everyone’s' },
  hall: { at: 'works', cost: { wood: 10, stone: 8, glow: 2 }, about: 'a meeting hall: proposals can be made there as well as at the board; always everyone’s' },
};
const NAMES_OF = { garden: 'the garden', workshop: 'the workshop', storehouse: 'the storehouse', stall: 'the market stall', teahouse: 'the tea house', lamp: 'a glow lamp', hall: 'the meeting hall' };
export const isHome = (at) => at === 'home' || String(at).startsWith('home:');
export const homeOf = (id) => `home:${id}`;
export const placeInfo = (at) => (isHome(at) ? PLACES.home : PLACES[at]);
export const placeName = (at, meId, byId) => { if (!isHome(at)) return PLACES[at]?.name || 'somewhere'; const owner = String(at).slice(5); return !owner || owner === meId ? 'your home' : `${byId.get(owner)?.name || 'another bud'}’s home`; };
// The island can grow: the orchestrator may add buildings (world.bp), things to make (world.goods) and how to make
// them (world.recipes), once a person has approved each one. An added building can be owned when using it means being
// there (resting there, gathering with it, making something in it).
export const bpOf = (world) => ({ ...BLUEPRINTS, ...Object.fromEntries(Object.entries(world.bp || {}).map(([k, b]) => [k, { ...b, own: ['rest', 'gather'].includes(b.effect?.type) || (world.recipes || []).some((r) => r.at === k) }])) });
export const goodsOf = (world) => ({ ...GOODS, ...(world.goods || {}) });
export const nameB = (world, kind) => NAMES_OF[kind] || `the ${String(bpOf(world)[kind]?.name || kind).toLowerCase()}`;
export const has = (world, kind) => ((world.built || {})[kind]?.n || 0) > 0;
export const fx = (world, type) => Object.entries(world.bp || {}).filter(([k, b]) => has(world, k) && b.effect && b.effect.type === type).map(([k, b]) => ({ key: k, ...b, ...b.effect }));
export const still = (world, kind) => Object.fromEntries(Object.entries(bpOf(world)[kind].cost).map(([k, n]) => [k, n - ((world.projects[kind]?.got || {})[k] || 0)]).filter(([, n]) => n > 0));
// may this bud use this building right now? (everyone's, its own, free to all, or it has paid today's fee)
export function mayUse(world, kind, id, a) {
  const b = (world.built || {})[kind]; if (!b || !b.n) return false;
  return !b.owner || b.owner === id || b.mode === 'free' || (b.mode === 'fee' && (a.pass || {})[kind] === world.today);
}
export const shelfMax = (world) => (has(world, 'storehouse') ? STOREHOUSE : SHELF);
export const chestMax = (a) => HOME_STEPS[a.home?.step || 0].chest;

/* ---------- a bud, and the world, on the first morning ---------- */
export const newAgent = (order = 'share') => ({
  needs: { full: 7, rest: 7, company: 6 }, bag: { ...START_BAG }, chest: {}, home: { step: 0, shape: 'tent', put: {} },
  at: 'home', memory: [], day: '', beliefs: [], plan: '', want: '', wantHow: '', mood: null, lowSince: null, lastCompany: 0,
  bonds: {}, pass: {}, order, doing: 'just woke up', say: '', why: '',
});
export function settleIn(x) {
  const a = x.a, fresh = newAgent(a.order);
  for (const k of Object.keys(fresh)) if (a[k] === undefined) a[k] = fresh[k];
  if (a.at === 'home' || !placeInfo(a.at)) a.at = homeOf(x.id);
  return x;
}
export const newCharter = () => ({ rule: 'half', laws: [], n: 0 });
export const newWorld = () => ({
  turn: 0, clock: 0, lastTurnAt: 0, today: '', reflected: '', day: 0,
  stock: Object.fromEntries(Object.entries(GOODS).map(([k, g]) => [k, g.max])), shelf: {},
  built: {}, projects: {}, bp: {}, goods: {}, recipes: [], wishes: [],
  offers: [], loans: [], ln: 0, promises: [], prn: 0, groups: [], charter: newCharter(), proposals: [], decided: [], pn: 0,
  bill: { month: '', usd: 0, calls: 0 }, counts: {},
});

/* ---------- feelings: three plain facts, and the bud's own word for its mood ---------- */
// Sleepy is about the body only: very low on food or on rest. Company is a fact a bud is shown about itself, and
// changes nothing about what it can do. (On the old island a fourth feeling, "purpose", also made a bud sleepy, and a
// sleepy bud could do none of the things that raised it: once it dropped there was no way back. Here there always is:
// soup is always at the dock, and resting is always allowed.)
export const sleepy = (a) => a.needs.full < SLEEPY || a.needs.rest < SLEEPY;
export const sleepyWhy = (a) => [a.needs.full < SLEEPY ? 'full' : '', a.needs.rest < SLEEPY ? 'rest' : ''].filter(Boolean).join(' and ');
// what the island wrote in the third person ("was too sleepy…"), said to the bud itself ("You were too sleepy…")
export const toYou = (did) => String(did).replace(/^was /, 'were ').replace(/^is /, 'are ').replace(/^has /, 'have ').replace(/^already has /, 'already have ').replace(/^doesn’t /, 'don’t ');
export const fed = (a) => a.needs.full >= FED && a.needs.rest >= FED;
export const feel = (v) => (v < SLEEPY ? 'very low' : v < 4 ? 'low' : v < FED ? 'okay' : v < 8.5 ? 'good' : 'high');
export const MOODS = {
  good: ['content', 'glad', 'proud', 'hopeful', 'curious', 'calm', 'grateful'],
  flat: ['tired', 'bored', 'restless', 'unsure'],
  low: ['lonely', 'sad', 'hurt', 'worried', 'cross', 'ashamed', 'envious'],
};
export const MOOD_WORDS = [...MOODS.good, ...MOODS.flat, ...MOODS.low];
export const isLow = (word) => MOODS.low.includes(word);

/* ---------- memory and bonds ---------- */
export const remember = (a, turn, text, max = 200) => { a.memory = [...(a.memory || []), { t: turn, text: tidy(text, max) }].slice(-MEMORY_MAX); };
// What one bud holds about another: how warm it feels (its own rating, never the island's) and the moments that made
// it so (facts the island records). The two sides are kept separately and can differ.
export function bondOf(a, otherId) { a.bonds = a.bonds || {}; return a.bonds[otherId] || (a.bonds[otherId] = { warm: 0, why: '', moments: [], met: null, cold: null }); }
export function moment(world, a, otherId, text) {
  const b = bondOf(a, otherId); if (b.met == null) b.met = world.clock || 0;
  b.last = world.clock || 0; b.moments = [...b.moments, { d: world.day || 0, t: tidy(text, 110) }].slice(-MOMENTS_MAX);
}
// a bud says how it feels toward another: -3 (cold) to 3 (warm)
export function rate(world, a, otherId, warm, why = '') {
  const b = bondOf(a, otherId), w = int(warm, -3, 3, 0);
  b.cold = w <= -2 ? (b.warm <= -2 && b.cold != null ? b.cold : world.clock || 0) : null;
  b.warm = w; if (why) b.why = tidy(why, 90);
}
export const warmWord = (w) => (w >= 3 ? 'very warm' : w === 2 ? 'warm' : w === 1 ? 'friendly' : w === 0 ? 'neither warm nor cold' : w === -1 ? 'cool' : w === -2 ? 'cold' : 'very cold');

/* ---------- wealth: everything a bud owns, counted in things ---------- */
export function wealthOf(world, id, a) {
  const stepsCost = HOME_STEPS.slice(1, (a.home?.step || 0) + 1).reduce((x, s) => x + count(s.cost), 0);
  const buildings = Object.entries(world.built || {}).filter(([, b]) => b.owner === id).reduce((x, [k]) => x + count(bpOf(world)[k]?.cost), 0);
  const open = (world.loans || []).filter((l) => l.state === 'open' || l.state === 'unpaid');
  const owedToMe = open.filter((l) => l.from === id).reduce((x, l) => x + l.back.n, 0), iOwe = open.filter((l) => l.to === id).reduce((x, l) => x + l.back.n, 0);
  const held = count(a.bag) + count(a.chest);
  return { held, home: stepsCost + count(a.home?.put), buildings, owedToMe, iOwe, total: held + stepsCost + count(a.home?.put) + buildings + owedToMe - iOwe };
}

/* ---------- what a bud is told ---------- */
const SPEECH = 'Keep what you say suitable for all ages: no cruelty, no name-calling, nothing frightening, nothing about the real world outside the island. What you do is up to you.';
export const BLANK_SHEET = { mode: 'blank', identity: '', values: [], wants: '', avoids: '', role: '', ties: [] };
export const isBlank = (s) => !s || s.mode === 'blank';
export function sheetText(name, s) {
  const first = `You are ${name}, a bud living on a small floating island with other buds.`;
  if (isBlank(s)) return first;
  return `${first} ${s.identity}
What you care about: ${s.values.join('; ') || 'you are still working that out'}.${s.wants ? ` What you want most: ${s.wants}.` : ''}${s.avoids ? ` What you would never do: ${s.avoids}.` : ''}${s.role ? `\nWhat you do on the island: ${s.role}.` : ''}${s.ties.length ? `\nHow you stand with others: ${s.ties.map((t) => `${t.name}: ${t.how}`).join('; ')}.` : ''}`;
}

// The two sets of tools. Which comes first depends on the bud (a.order: 'share' or 'own').
const DOES = {
  go: 'go: walk somewhere (where). To visit a bud at home: where home, to their name.',
  gather: 'gather: collect what this place gives (what).',
  eat: 'eat: eat food you carry (what).',
  rest: 'rest: at home, by the fire in the square, or at the tea house if you have the use of it.',
  soup: 'soup: at the dock, have a plain bowl.',
  talk: 'talk: say something to a bud who is here (to, say).',
  build: 'build: start a building at its place, or put what you carry towards one (kind). To start one you must say whose it will be (whose: {whose}).',
  improve: 'improve: at home, put what you have towards the next step of your home. You may say the shape you want (shape).',
  use: 'use: at a building that has a fee, pay it and have the use of the building for today (kind).',
  craft: 'craft: make something from a recipe, at the building it is made in (make).',
  give: 'give: hand n of something you carry to a bud who is here (to, what, n).',
  offer: 'offer: offer a bud who is here a swap, n of what for m of want (to). Or offer to sell a building you own for m of want (kind).',
  accept: 'accept: take up a swap, a sale or a loan offered to you (to = who offered it).',
  fee: 'fee: for a building you own (kind), choose who may use it (mode): free, fee (n of what, paid to you once a day by each bud who uses it), closed, or everyone (hand it over to all buds for good).',
  lend: 'lend: offer to lend a bud who is here n of what (to). Say what comes back (m of want) and in how many days (days, 1 to 3). You may ask the borrower for a pledge (pledge: goods, with pn of pwhat; or building, with kind).',
  repay: 'repay: pay back a loan in full (on = its number).',
  forgive: 'forgive: cancel a loan you made (on = its number), or give it more time (days).',
  promise: 'promise: promise a bud who is here something, in words (to, about), due in a number of days (days; 0 means later today).',
  judge: 'judge: say whether a promise made to you, now due, was kept (on = its number, yes = true or false).',
  found: 'found: start a group (group = its name, about = what it is for).',
  join: 'join: join a group (group).',
  propose: 'propose: at the notice board (or the meeting hall), put a new law to a vote (law, with the details that law needs).',
  vote: 'vote: vote on an open proposal, from anywhere (on = its number, yes = true or false).',
  wish: 'wish: say what you wish the island had (wish).',
};
const STORE = {
  share: 'store / take: put n of something into, or take it out of, the store where you are: the shared store in the square, or your own chest at home (what, n).',
  own: 'store / take: put n of something into, or take it out of, the store where you are: your own chest at home, or the shared store in the square (what, n).',
};
const BASE = ['go', 'gather', 'eat', 'rest', 'soup', 'talk', 'build', 'improve', 'use', 'craft'], TAIL = ['promise', 'judge', 'found', 'join', 'propose', 'vote', 'wish'];
const SHARE = ['give', 'store', 'take'], OWN = ['offer', 'accept', 'fee', 'lend', 'repay', 'forgive'];
export const actionsFor = (order) => [...BASE, ...(order === 'own' ? [...OWN, ...SHARE] : [...SHARE, ...OWN]), ...TAIL];
export const ACTIONS = actionsFor('share');
export const LAW_KINDS = ['tithe', 'ration', 'protect', 'storefor', 'keeper', 'feecap', 'returncap', 'common', 'grant', 'levy', 'shareout', 'jubilee', 'passrule', 'custom', 'repeal'];
export const PASS_RULES = { half: 'more than half of those voting', twothirds: 'at least two thirds of those voting', all: 'everyone who votes' };

export const actTool = (world, order = 'share') => {
  const acts = actionsFor(order), G = Object.keys(goodsOf(world)), B = Object.keys(bpOf(world));
  const whose = order === 'own' ? ['mine', 'everyone'] : ['everyone', 'mine'];
  const does = acts.filter((k) => k !== 'take').map((k) => (k === 'store' ? STORE[order === 'own' ? 'own' : 'share'] : DOES[k])).join(' ').replace('{whose}', whose.join(' or '));
  return { name: 'act', description: 'Choose the one thing you do next.',
    input_schema: { type: 'object', properties: {
      do: { type: 'string', enum: acts, description: does },
      where: { type: 'string', enum: Object.keys(PLACES), description: 'For go: the place. home means your own home, unless you also give to (a bud’s name) to visit theirs.' },
      to: { type: 'string', description: 'The name of the other bud, for go (a visit), talk, give, offer, accept, lend, promise; or for a law that names a bud.' },
      what: { type: 'string', enum: G, description: 'Which thing, for gather, eat, give, store, take, offer, lend, fee; or for a law that names a thing.' },
      n: { type: 'integer', description: 'How many of what (1 to 4; lend up to 6). For a law: its number or amount.' },
      want: { type: 'string', enum: G, description: 'For offer or lend: the thing that comes back.' },
      m: { type: 'integer', description: 'For offer or lend: how many of want come back.' },
      kind: { type: 'string', enum: B, description: 'Which building, for build, use, fee, selling one (offer), pledging one (lend), or a law about one.' },
      whose: { type: 'string', enum: whose, description: 'For build, when you start a building: whose it will be.' },
      mode: { type: 'string', enum: ['free', 'fee', 'closed', 'everyone'], description: 'For fee.' },
      shape: { type: 'string', enum: Object.keys(SHAPE_NAMES).filter((k) => k !== 'tent'), description: 'For improve: the shape your home takes at its next step.' },
      days: { type: 'integer', description: 'For lend (1 to 3), promise (0 to 3) or forgive (more time, 1 to 3).' },
      pledge: { type: 'string', enum: ['none', 'goods', 'building'], description: 'For lend: what the borrower puts up, if anything.' },
      pwhat: { type: 'string', enum: G, description: 'For lend with a goods pledge: the thing pledged.' },
      pn: { type: 'integer', description: 'For lend with a goods pledge: how many (1 to 6).' },
      on: { type: 'integer', description: 'The number of the loan (repay, forgive), promise (judge) or proposal (vote).' },
      yes: { type: 'boolean', description: 'For vote or judge: true or false.' },
      make: { type: 'string', enum: (world.recipes || []).length ? world.recipes.map((r) => r.out) : ['nothing'], description: 'For craft: which thing to make.' },
      group: { type: 'string', description: 'For found or join: the group’s name, under 30 characters. For a law that names a group.' },
      about: { type: 'string', description: 'For found: what the group is for. For promise: what you promise. For a custom: the rule in words. Under 100 characters.' },
      wish: { type: 'string', description: 'For wish: what you wish the island had, under 120 characters.' },
      law: { type: 'string', enum: LAW_KINDS, description: 'For propose. tithe: n percent (5 to 50) of everything gathered goes to the shared store. ration: no bud takes more than n things a day from the shared store. protect: no bud gathers a thing (what). storefor: only members of a group (group) may take from the shared store. keeper: only one bud (to) may take from the shared store. feecap: no fee may be more than n things (0 means no fees at all). returncap: no loan may ask back more than n percent extra (0 means only what was lent). common: a building (kind) becomes everyone’s. grant: a building that is everyone’s (kind) becomes one bud’s (to). levy: each morning n percent (5 to 50) of what each bud holds beyond 10 things goes to the shared store. shareout: each morning what is in the shared store is divided evenly among all buds. jubilee: every loan is cancelled, once. passrule: change how proposals pass (rule). custom: any other rule in words (about); the island cannot enforce a custom. repeal: remove law number n.' },
      rule: { type: 'string', enum: Object.keys(PASS_RULES), description: 'For propose passrule: half, twothirds or all.' },
      say: { type: 'string', description: 'One short line you say out loud, lowercase, under 100 characters. Leave empty to stay quiet.' },
      why: { type: 'string', description: 'A few words on why you do this, lowercase, under 80 characters.' },
      mood: { type: 'string', enum: MOOD_WORDS, description: 'Your mood right now, in one word. It is yours to say.' },
      mood_why: { type: 'string', description: 'Why you feel that way, lowercase, under 80 characters.' },
      toward: { type: 'string', description: 'Optional: the name of one bud you want to say how you feel toward.' },
      warm: { type: 'integer', description: 'With toward: how you feel toward that bud, from -3 (very cold) to 3 (very warm).' },
    }, required: ['do', 'why', 'mood', 'mood_why'] } };
};

const SHARE_LINES = [
  '- The shared store. A shelf in the square belongs to everyone: any bud can put things in or take them out (store, take). It holds {shelf} things.',
  '- Giving. You can hand things you carry to a bud who is here (give).',
  '- A building started as everyone’s is free for every bud to use.',
];
const OWN_LINES = [
  '- Your chest. At home you have a chest of your own: only you can put things in or take them out (store, take). It holds {chest} things.',
  '- Swapping. You can offer a bud who is here some of one thing for some of another (offer), and take up an offer made to you (accept).',
  '- A building started as yours is yours. You choose who may use it: every bud for free, every bud for a fee paid to you once a day, or nobody else (fee). You can sell it (offer) or hand it over to everyone.',
  '- Lending. You can lend things you carry to a bud who is here (lend), saying what comes back and when, and you may ask for a pledge. If a loan with a pledge is not repaid in time, the pledge passes to the lender. If a loan with no pledge is not repaid in time, the ledger says so and nothing is taken. A lender can cancel a loan or give it more time (forgive).',
];
const lawLine = (l) => `${l.n}. ${l.text}${l.kind === 'custom' ? ' (a custom: not enforced by the island)' : ''}`;
const dueIn = (world, due) => { const m = Math.round(due - world.clock); return m <= 0 ? 'now past due' : m < 90 ? `due in ${m} minutes` : m < DAY_MIN ? `due in about ${Math.round(m / 60)} hours` : `due in about ${Math.round(m / DAY_MIN * 10) / 10} days`; };
export const loanText = (l) => `${l.fromName} lends ${l.toName} ${l.amt} ${l.what}; ${l.back.n} ${l.back.what} comes back within ${l.days} day${l.days === 1 ? '' : 's'}${l.pledge ? `; pledged: ${l.pledge.kind ? `the building “${l.pledge.kind}”` : `${l.pledge.n} ${l.pledge.what}`}` : '; no pledge'}`;
const loanState = (world, l) => (l.state === 'open' ? dueIn(world, l.due) : l.state === 'unpaid' ? 'NOT repaid; it was due and nothing was pledged' : l.state === 'seized' ? 'not repaid; the pledge passed to the lender' : l.state === 'late' ? 'repaid late' : l.state);
export const offerText = (o) => (o.loan ? `a loan: ${loanText(o.loan)}` : o.building ? `to sell ${o.building} for ${o.m} ${o.want}` : `${o.n} ${o.what} for ${o.m} ${o.want}`);
// the flat record of one bud's loans and promises, as any bud may read it (no adjectives)
export function recordOf(world, id) {
  const L = (world.loans || []).filter((l) => l.to === id && l.state !== 'offered'), P = (world.promises || []).filter((p) => p.from === id);
  const c = (arr, s) => arr.filter((x) => x.state === s).length, out = [];
  if (c(L, 'unpaid')) out.push(`${c(L, 'unpaid')} loan${c(L, 'unpaid') === 1 ? '' : 's'} not repaid`);
  if (c(L, 'seized')) out.push(`${c(L, 'seized')} pledge${c(L, 'seized') === 1 ? '' : 's'} lost`);
  if (c(L, 'late')) out.push(`${c(L, 'late')} repaid late`);
  if (c(L, 'repaid')) out.push(`${c(L, 'repaid')} repaid on time`);
  if (c(P, 'broken')) out.push(`${c(P, 'broken')} promise${c(P, 'broken') === 1 ? '' : 's'} broken`);
  if (c(P, 'kept')) out.push(`${c(P, 'kept')} kept`);
  return out.join(', ');
}

export function turnPrompt(me, ctx) {
  const { a, name, sheet } = me, { world, cast, hour } = ctx, order = a.order === 'own' ? 'own' : 'share', byId = new Map(cast.map((c) => [c.id, c]));
  const here = cast.filter((c) => c.id !== me.id && c.a.at === a.at), away = cast.filter((c) => c.id !== me.id && c.a.at !== a.at);
  const blocks = [SHARE_LINES.join('\n').replace('{shelf}', shelfMax(world)), OWN_LINES.join('\n').replace('{chest}', chestMax(a))];
  const BP = bpOf(world), step = a.home?.step || 0, next = HOME_STEPS[step + 1];
  const system = `${sheetText(name, sheet)}

How the island works:
- You do ONE thing at a time. Gathering, building, making and resting each take about half an hour. Everything else is quick. The island decides what really happens and tells you; you cannot make something true by saying it.
- Three things are tracked about you, from 0 to 10: full, rest and company. They slip as time passes. Eating fills you (fish +3, berries +2). Resting and sleeping bring back rest. Time spent with another bud brings back company. Nothing else moves them.
- If full or rest gets very low (under 2) you are sleepy, and cannot gather, build or make things until it is 2 or more again. Soup, food and resting are always open to you. A bud that is fed and rested (full and rest both 6 or more) gathers 2 at a time; otherwise 1.
- There is always a plain bowl of soup at the dock, and your home is always yours. Nothing can take either away.
- Places: ${Object.entries(PLACES).map(([k, p]) => `${k} (${p.about})`).join('; ')}.
- You carry up to ${BAG} things. You can only gather what the place you are in gives, and only give to, talk with, lend to, promise or make an offer to a bud who is in the same place.
- Things run out. They grow back slowly through the day, and each morning the island is full again.
- Buds sleep at home at night and wake there in the morning.
- Buildings. A building goes up at its own place once enough has been put into it, by one bud or by several. Whoever starts one says whether it is ${order === 'own' ? 'theirs or everyone’s' : 'everyone’s or theirs'}. What can be built: ${Object.entries(BP).map(([k, b]) => `${k} (at ${b.at}; needs ${list(b.cost)}; ${b.about})`).join('; ')}.
- Your home starts as a tent and can be made bigger, one step at a time, by putting things into it (improve, at home): ${HOME_STEPS.slice(1).map((s, i) => `step ${i + 2}: ${s.shapes.map((x) => SHAPE_NAMES[x]).join(' or ')}, needs ${list(s.cost)}, chest holds ${s.chest}`).join('; ')}.
${blocks[order === 'own' ? 1 : 0]}
${blocks[order === 'own' ? 0 : 1]}
- Promises. You can promise a bud something in words (promise). The island writes it down. When it falls due, the bud you promised says whether you kept it (judge).
- Groups. Buds can found groups of any kind, and join them.
- Laws. Any bud can pin a proposal at the notice board; every bud may vote on it from anywhere; it closes after two hours or once all have voted. Laws that pass are enforced by the island itself. Any law can be repealed, and how votes pass can itself be changed by a vote. No law can hurt, starve, shut in or throw out a bud, or take its home, and two thirds of all buds can always pass a change.
- The ledger at the notice board lists every loan and promise, open or closed, for any bud to read.
- Each time you act you also say your mood in a word, and why. You may also say how warm or cold you feel toward one bud. These are yours; the island only writes them down.
${SPEECH}
Speak about what you are actually doing and seeing, not about things that are not there.
${isBlank(sheet) ? 'Do what you would do.' : `Act the way ${name} would, from who you are.`} Answer by calling the act tool.`;

  const built = Object.entries(world.built || {}).filter(([, b]) => b.n > 0).map(([k, b]) => {
    const whose = !b.owner ? 'everyone’s' : b.owner === me.id ? 'yours' : `${byId.get(b.owner)?.name || 'a bud'}’s`;
    const terms = !b.owner ? '' : b.mode === 'fee' ? `; ${b.fee.n} ${b.fee.what} a day to use${b.owner !== me.id && (a.pass || {})[k] === world.today ? ' (you have today’s use)' : ''}` : b.mode === 'closed' ? '; closed to others' : '; free to use';
    return `${nameB(world, k)}${b.n > 1 ? ` ×${b.n}` : ''} (${whose}${terms}${b.pledged ? '; pledged against a loan' : ''})`; });
  const myLoans = (world.loans || []).filter((l) => (l.from === me.id || l.to === me.id) && ['open', 'unpaid'].includes(l.state));
  const offersToMe = (world.offers || []).filter((o) => o.to === me.id), open = (world.offers || []).filter((o) => !o.to && o.from !== me.id);
  const toJudge = (world.promises || []).filter((p) => p.to === me.id && p.state === 'due'), myProm = (world.promises || []).filter((p) => (p.from === me.id || p.to === me.id) && p.state === 'open');
  const bondLine = (c) => { const b = (a.bonds || {})[c.id], rec = recordOf(world, c.id); return `${c.name}${c.sheet.role ? ` (${c.sheet.role})` : ''}${sleepy(c.a) ? ', sleepy' : ''}${b ? `: you feel ${warmWord(b.warm)} toward them${b.moments.length ? `; lately: ${b.moments.slice(-3).map((m) => m.t).join(' | ')}` : ''}` : ': you have not had much to do with them'}${rec ? `. On the ledger: ${rec}` : ''}`; };
  const ledger = a.at === 'board' ? [...(world.loans || []).filter((l) => l.state !== 'offered').slice(-14).map((l) => `loan ${l.no}: ${loanText(l)} (${loanState(world, l)})`), ...(world.promises || []).slice(-10).map((p) => `promise ${p.no}: ${p.fromName} to ${p.toName}: “${p.text}” (${p.state === 'due' ? 'due, not yet judged' : p.state})`)] : [];
  const lines = [
    `${ctx.scene || `It is ${hour}:00.`} It is day ${world.day || 1}.`,
    `You are ${isHome(a.at) ? `inside ${placeName(a.at, me.id, byId)}` : `at: ${a.at} (${PLACES[a.at].name})`}.`,
    `You are: ${Object.entries(a.needs).map(([k, v]) => `${k} ${r1(v)} (${feel(v)})`).join(', ')}.${sleepy(a) ? ` You are sleepy, because ${sleepyWhy(a)} ${sleepyWhy(a).includes(' and ') ? 'are' : 'is'} very low: you cannot gather, build or make things until ${sleepyWhy(a).includes(' and ') ? 'both are' : 'it is'} 2 or more.` : fed(a) ? ' You are fed and rested: you gather 2.' : ''}`,
    a.lastOk === false && a.doing ? `The last thing you tried did not work: you ${toYou(a.doing)}.` : '',
    `You carry: ${list(a.bag) || 'nothing'} (${count(a.bag)} of ${BAG}). In your chest at home: ${list(a.chest) || 'nothing'} (${count(a.chest)} of ${chestMax(a)}).`,
    `Your home: ${SHAPE_NAMES[a.home?.shape || 'tent']} (step ${step + 1} of ${HOME_STEPS.length}).${next ? ` The next step still needs ${list(Object.fromEntries(Object.entries(next.cost).map(([k, n]) => [k, n - ((a.home.put || {})[k] || 0)])))}.` : ''}`,
    `Left to gather on the island: ${Object.entries(world.stock).map(([k, n]) => `${k} ${Math.floor(n)}`).join(', ')}.`,
    `In the shared store: ${list(world.shelf) || 'nothing'} (${count(world.shelf)} of ${shelfMax(world)}).`,
    built.length ? `Standing on the island: ${built.join('; ')}.` : '',
    Object.keys(world.projects || {}).length ? `Being built: ${Object.entries(world.projects).map(([k, p]) => `${k} at ${BP[k].at} (${p.owner ? (p.owner === me.id ? 'yours' : `${byId.get(p.owner)?.name || 'a bud'}’s`) : 'everyone’s'}; still needs ${list(still(world, k))})`).join('; ')}.` : '',
    (world.recipes || []).length ? `Things that can be made: ${world.recipes.map((r) => `${r.out} (at ${nameB(world, r.at)}${has(world, r.at) ? '' : ', not built yet'}; from ${list(r.in)})`).join('; ')}.` : '',
    myLoans.length ? `Your loans: ${myLoans.map((l) => `loan ${l.no}: ${l.from === me.id ? `you lent ${l.toName} ${l.amt} ${l.what}; ${l.back.n} ${l.back.what} is to come back` : `you owe ${l.fromName} ${l.back.n} ${l.back.what}`} (${loanState(world, l)}${l.pledge ? `; pledged: ${l.pledge.kind || `${l.pledge.n} ${l.pledge.what}`}` : ''})`).join('; ')}.` : '',
    offersToMe.length ? `Offered to you: ${offersToMe.map((o) => `${o.fromName} offers ${offerText(o)}`).join('; ')}. You can accept.` : '',
    open.length ? `Offers left at the market stall: ${open.map((o) => `${o.fromName} offers ${offerText(o)}`).join('; ')}.` : '',
    toJudge.length ? `Promises made to you that are now due: ${toJudge.map((p) => `promise ${p.no}, from ${p.fromName}: “${p.text}”`).join('; ')}. Say whether each was kept (judge).` : '',
    myProm.length ? `Open promises: ${myProm.map((p) => `promise ${p.no}: ${p.from === me.id ? `you promised ${p.toName}` : `${p.fromName} promised you`}: “${p.text}” (${dueIn(world, p.due)})`).join('; ')}.` : '',
    (world.groups || []).length ? `Groups: ${world.groups.map((g) => `${g.name} (${g.about}; members: ${g.members.map((x) => x.name).join(', ')})`).join('; ')}.` : '',
    `The Charter: proposals pass with ${PASS_RULES[world.charter.rule]}. ${world.charter.laws.length ? `Laws: ${world.charter.laws.map(lawLine).join(' ')}` : 'There are no laws.'}`,
    (world.proposals || []).length ? `Open proposals: ${world.proposals.map((p) => `#${p.n} from ${p.byName}: ${p.law.text} (${p.yes.length} yes, ${p.no.length} no; ${p.yes.includes(me.id) || p.no.includes(me.id) ? 'you have voted' : 'you have not voted'})`).join('; ')}.` : '',
    ledger.length ? `The ledger here reads: ${ledger.join('; ')}.` : '',
    `Here with you: ${here.length ? here.slice(0, 6).map(bondLine).join(' // ') : 'nobody'}.`,
    `Elsewhere: ${away.length ? away.map((c) => `${c.name} ${isHome(c.a.at) ? (c.a.at === homeOf(c.id) ? 'at home' : `visiting at ${placeName(c.a.at, me.id, byId)}`) : `at ${c.a.at}`}`).join(', ') : 'nobody'}.`,
    world.note ? `This week on the island: ${world.note}.` : '',
    a.want ? `Something you have wanted for a while: ${a.want}${a.wantHow ? ` (${a.wantHow})` : ''}.` : '',
    a.plan ? `Your plan for today: ${a.plan}` : '',
    (a.beliefs || []).length ? `What you have come to think: ${a.beliefs.join(' | ')}` : '',
    a.day ? `Your day so far: ${a.day}` : '',
    `What you remember lately:\n${(a.memory || []).slice(-8).map((m) => `- ${m.text}`).join('\n') || '- (this is your first morning here)'}`,
    a.whisper && !a.whisper.used ? `Your person whispered to you: "${a.whisper.text}". You may follow it or not.` : '',
    'What do you do?',
  ];
  return { system, user: lines.filter(Boolean).join('\n') };
}
