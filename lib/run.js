// Starting a run of the terrarium: putting the island as it is away, and beginning again from the same place for
// every bud. Nothing is deleted from the record: the world, the feed and every bud are copied under a label first
// (guilds/{G}/archive/{label}), and the turn-by-turn logs are never touched.
//
// A run is one week at most. A rehearsal is a single day on the same rules, to catch what is broken before the week.
// The comparison group: a few buds with blank sheets (a name and nothing else) live in their own list,
// guilds/{G}/blanks, apart from members' buds, so they never show up in matching, games or the newsletter.
import { db } from './firebase.js';
import { GUILD_ID } from './discord.js';
import { dayKey } from '../js/away.js';
import { newWorld } from './rules.js';

export const BLANKS = [{ id: 'blank-1', name: 'Pem' }, { id: 'blank-2', name: 'Tib' }, { id: 'blank-3', name: 'Nolu' }, { id: 'blank-4', name: 'Arro' }];
export const RUN_DAYS = 7;
const guild = () => db().collection('guilds').doc(GUILD_ID);
const hourET = (ms) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms)));
const clean = (v) => JSON.parse(JSON.stringify(v));   // (the database refuses undefined)

export async function blankBuds() {
  const snap = await guild().collection('blanks').get();
  return snap.docs.map((d) => ({ id: d.id, name: String(d.get('name') || 'a bud').slice(0, 24) })).sort((a, b) => a.id.localeCompare(b.id));
}

// Put the island away whole, under a label.
export async function archiveIsland(label, now = Date.now()) {
  const g = guild(), [w, f, agents] = await Promise.all([g.collection('meta').doc('agentWorld').get(), g.collection('meta').doc('agentFeed').get(), g.collection('agents').get()]);
  if (!w.exists) return { archived: false, label };
  // (the island before the terrarium kept one document per bud; a run keeps them eight to a document)
  const chunks = await Promise.all(Array.from({ length: w.get('castChunks') || 0 }, (_, i) => g.collection('meta').doc(`agentCast${i}`).get())), ref = g.collection('archive').doc(label);
  const inChunks = chunks.reduce((x, c) => x + (c.exists ? Object.keys(c.get('agents') || {}).length : 0), 0);
  await ref.set({ label, at: now, world: w.data(), feed: f.exists ? f.data() : null, buds: agents.docs.length + inChunks });
  await Promise.all([...agents.docs.map((d) => ref.collection('agents').doc(d.id).set(d.data())), ...chunks.filter((c) => c.exists).map((c, i) => ref.collection('cast').doc(String(i)).set(c.data()))]);
  return { archived: true, label, buds: agents.docs.length + inChunks };
}

// Begin: a rehearsal (today, straight away) or the run itself (from 8am; tomorrow's if today is already under way).
export async function startRun({ kind = 'run', now = Date.now(), by = null } = {}) {
  if (!['run', 'rehearsal'].includes(kind)) return { error: 'start what?' };
  const g = guild(), wref = g.collection('meta').doc('agentWorld'), w = await wref.get(), old = w.exists ? w.data() : null;
  if (old && old.run && old.run.kind === 'run' && !old.run.ended) return { error: 'the run is already going; it is not wiped by a second press' };
  // 1. put away what is there (once)
  const label = !old ? null : !old.run ? 'before-terrarium' : `${old.run.kind}-${old.run.day0}-${old.run.startedAt}`;
  let archive = null;
  if (label) { const had = await g.collection('archive').doc(label).get(); archive = had.exists ? { archived: false, already: true, label } : await archiveIsland(label, now); }
  // 2. the blank buds exist
  for (const b of BLANKS) { const ref = g.collection('blanks').doc(b.id), s = await ref.get(); if (!s.exists) await ref.set({ name: b.name, createdAt: now }); }
  // 3. a clean island: every bud begins again on its first turn, with the same tent and the same things
  const day0 = kind === 'run' && hourET(now) >= 9 ? dayKey(now + 24 * 3600e3) : dayKey(now), fresh = newWorld();
  const world = { ...fresh, run: { id: `${kind}-${day0}`, kind, startedAt: now, day0, days: kind === 'run' ? RUN_DAYS : 1, by, ended: null },
    bill: old?.bill || fresh.bill, poll: old?.poll || null, polls: old?.polls ?? null, lastExp: old?.exp?.id || old?.lastExp || null, orcChannel: old?.orcChannel || null };
  const agents = await g.collection('agents').get(), m = (name) => g.collection('meta').doc(name);
  await Promise.all([...agents.docs.map((d) => d.ref.delete()), ...Array.from({ length: old?.castChunks || 0 }, (_, i) => m(`agentCast${i}`).delete()), m('agentPeople').delete(), m('agentWhispers').delete(), m('agentRecaps').delete(), m('agentAsks').delete(),
    wref.set(clean(world)), m('agentFeed').set({ items: [], events: [] })]);
  return { ok: true, kind, day0, archive, wiped: agents.docs.length };
}
