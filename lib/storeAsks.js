// The storehouse, from the island page (world.html): a person walking their bud can put things in the shared store
// (what they carry: a log, a fish, berries; or what's in their bud's bag) and take things out into their bud's bag.
// The living island (lib/agents.js) holds the store and the bags, and a turn reads the world at its start and writes it
// whole at its end, so nothing writes to them directly from here: each ask waits in meta/storeAsks and the next turn
// takes them all up first thing (applyStoreAsks), as the bud doing it, with a line in its memory and in the record.
import { db, FieldValue } from './firebase.js';
import { GUILD_ID } from './discord.js';
import * as R from './rules.js';

const ref = () => db().collection('guilds').doc(GUILD_ID).collection('meta').doc('storeAsks');
const KINDS = Object.keys(R.GOODS);               // fish, berries, wood, stone, glow
const CARRY = { log: 'wood', fish: 'fish', berries: 'berries' };   // what you can be carrying on the island, as the store counts it
const MAX_WAITING = 12;                            // each person, between two turns

export const storeKinds = () => KINDS;

// { dir: 'put' | 'take', kind, from: 'carry' | 'bag' } -> what's waiting for you now
export async function askStore(uid, name, body) {
  const dir = body?.dir === 'take' ? 'take' : body?.dir === 'put' ? 'put' : null;
  const from = dir === 'put' && body?.from === 'carry' ? 'carry' : 'bag';
  const kind = from === 'carry' ? CARRY[body?.kind] || (Object.values(CARRY).includes(body?.kind) ? body.kind : null) : String(body?.kind || '');
  if (!dir || !KINDS.includes(kind)) return { status: 400, error: 'bad store ask' };
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref()), list = (snap.exists && snap.get('list')) || [];
    const mine = list.filter((a) => a.by === uid);
    if (mine.length >= MAX_WAITING) return { status: 429, error: 'that’s a lot at once: wait for the island’s next turn', waiting: mine };
    const ask = { by: uid, name: String(name || 'someone').slice(0, 40), dir, kind, from, at: Date.now() };
    tx.set(ref(), { list: FieldValue.arrayUnion(ask) }, { merge: true });
    return { ok: true, waiting: [...mine, ask] };
  });
}

export async function storeWaiting(uid) {
  const snap = await ref().get();
  return ((snap.exists && snap.get('list')) || []).filter((a) => a.by === uid);
}

// At the start of a turn: everything asked since the last one, in order. A put from the bag needs it still in the bag;
// a take needs it still on the shelf and room in the bag; the shelf holds no more than it holds. Returns the events.
export async function applyStoreAsks(world, cast) {
  const list = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref()), l = (snap.exists && snap.get('list')) || [];
    if (l.length) tx.set(ref(), { list: [] });
    return l;
  });
  return list.length ? applyList(world, cast, list) : [];
}
export function applyList(world, cast, list) {
  const byId = new Map(cast.map((c) => [c.id, c])), shelf = world.shelf || (world.shelf = {}), events = [], said = new Map();
  for (const a of list.sort((x, y) => x.at - y.at)) {
    const c = byId.get(a.by), bag = c ? c.a.bag || (c.a.bag = {}) : null;
    if (a.dir === 'put') {
      if (R.count(shelf) >= R.shelfMax(world)) continue;
      if (a.from === 'bag') { if (!bag || !(bag[a.kind] > 0)) continue; bag[a.kind]--; }
      shelf[a.kind] = (shelf[a.kind] || 0) + 1;
    } else {
      if (!c || !(shelf[a.kind] > 0) || R.count(bag) >= R.BAG) continue;
      shelf[a.kind]--; bag[a.kind] = (bag[a.kind] || 0) + 1;
    }
    const k = `${a.by}|${a.dir}|${a.kind}|${a.from}`, s = said.get(k) || said.set(k, { ...a, n: 0 }).get(k); s.n++;
  }
  for (const s of said.values()) {
    const c = byId.get(s.by), what = R.GOODS[s.kind] ? s.kind : 'things';
    if (!c) continue;   // (a person whose bud isn't on the island: the things go in all the same, with nobody to say so)
    events.push({ k: s.dir === 'put' ? 'store' : 'take', t: world.turn, who: c.id, what, n: s.n, shared: true, byPerson: true });
    R.remember(c.a, world.turn, s.dir === 'take' ? `Your person took ${s.n} ${what} from the shared store and put it in your bag.`
      : s.from === 'carry' ? `Your person brought ${s.n} ${what} to the shared store, gathered by hand on the island.` : `Your person put ${s.n} ${what} from your bag into the shared store.`);
  }
  return events;
}
