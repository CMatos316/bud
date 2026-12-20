// The town's chores, done by people walking their own bud on the island (world.html, "doing things as your bud"):
// a log for the woodpile, a fish or some berries for the soup pot, a stretch of path shoveled, a bit of hammering on
// a newcomer's house, a stir of the soup. One doc per island day (Eastern, like the rest of the island), so everyone
// sees the same woodpile and the same houses going up faster, and the notice board can say who helped today.
import { db, FieldValue } from './firebase.js';
import { GUILD_ID } from './discord.js';
import { dayKey } from '../js/away.js';

export const CHORES = ['log', 'fish', 'berries', 'snow', 'build', 'stir', 'snowbud'];
const SNOWBUDS = 16;         // the island keeps this many snow buds people made; a new one past that and the oldest melts
const PER_DAY = 60;          // each person, each kind: plenty for a long walk, not a counter you can spin
const ref = (day = dayKey()) => db().collection('guilds').doc(GUILD_ID).collection('chores').doc(day);
const cleanId = (s) => String(s || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);

export function choresShape(d, day = dayKey()) {
  d = d || {};
  const tally = Object.fromEntries(CHORES.map((k) => [k, Number(d.tally?.[k]) || 0]));
  const by = Object.entries(d.by || {}).map(([id, v]) => ({ id, name: String(v.name || 'someone').slice(0, 40), counts: Object.fromEntries(CHORES.map((k) => [k, Number(v[k]) || 0]).filter(([, n]) => n > 0)) }))
    .filter((p) => Object.keys(p.counts).length)
    .sort((a, b) => Object.values(b.counts).reduce((x, y) => x + y, 0) - Object.values(a.counts).reduce((x, y) => x + y, 0));
  const snowbuds = Object.entries(d.snowbuds || {}).map(([id, v]) => ({ id, x: Number(v.x) || 0, z: Number(v.z) || 0, ry: Number(v.ry) || 0, by: String(v.by || '').slice(0, 40), at: Number(v.at) || 0 })).sort((a, b) => a.at - b.at);
  return { day, tally, by, help: d.help || {}, snowbuds };
}

export async function choresView() {
  const day = dayKey(), snap = await ref(day).get();
  return choresShape(snap.exists ? snap.data() : null, day);
}

// one chore done; { kind, site? } where site is the id of the house going up that it was for
export async function choreDone(uid, name, body) {
  const kind = String(body?.kind || '');
  if (kind === 'unsnowbud') return knockOver(cleanId(body.id));
  if (!CHORES.includes(kind)) return { status: 400, error: 'bad chore' };
  const sb = kind === 'snowbud' ? { id: cleanId(body.id), x: Number(body.x), z: Number(body.z), ry: Number(body.ry) || 0 } : null;
  if (sb && (!sb.id || !Number.isFinite(sb.x) || !Number.isFinite(sb.z) || Math.abs(sb.x) > 80 || Math.abs(sb.z) > 80)) return { status: 400, error: 'bad snow bud' };
  const site = kind === 'build' || kind === 'log' ? cleanId(body.site) : '';
  const day = dayKey(), r = ref(day);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(r), d = snap.exists ? snap.data() : {};
    if ((Number(d.by?.[uid]?.[kind]) || 0) >= PER_DAY) return { ok: true, capped: true, chores: choresShape(d, day) };
    const up = { tally: { [kind]: FieldValue.increment(1) }, by: { [uid]: { name: String(name || 'someone').slice(0, 40), [kind]: FieldValue.increment(1) } } };
    if (site) up.help = { [site]: FieldValue.increment(kind === 'build' ? 1 : 2) };
    const melt = sb ? Object.entries(d.snowbuds || {}).sort((a, b) => (a[1].at || 0) - (b[1].at || 0)).slice(0, Math.max(0, Object.keys(d.snowbuds || {}).length + 1 - SNOWBUDS)).map(([id]) => id) : [];
    if (sb) up.snowbuds = { [sb.id]: { x: sb.x, z: sb.z, ry: sb.ry, by: String(name || 'someone').slice(0, 40), at: Date.now() }, ...Object.fromEntries(melt.map((id) => [id, FieldValue.delete()])) };
    tx.set(r, up, { merge: true });
    // what it will be once that lands, for the page to show right away
    const next = structuredClone(d);
    next.tally = { ...next.tally, [kind]: (Number(next.tally?.[kind]) || 0) + 1 };
    next.by = { ...next.by, [uid]: { ...(next.by?.[uid] || {}), name, [kind]: (Number(next.by?.[uid]?.[kind]) || 0) + 1 } };
    if (site) next.help = { ...next.help, [site]: (Number(next.help?.[site]) || 0) + (kind === 'build' ? 1 : 2) };
    if (sb) { next.snowbuds = { ...next.snowbuds, [sb.id]: { x: sb.x, z: sb.z, ry: sb.ry, by: name, at: Date.now() } }; for (const id of melt) delete next.snowbuds[id]; }
    return { ok: true, chores: choresShape(next, day) };
  });
}

// a snow bud knocked over: gone for everyone
async function knockOver(id) {
  if (!id) return { status: 400, error: 'bad snow bud' };
  const day = dayKey(), r = ref(day);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(r), d = snap.exists ? snap.data() : {};
    if (d.snowbuds?.[id]) { tx.set(r, { snowbuds: { [id]: FieldValue.delete() } }, { merge: true }); delete d.snowbuds[id]; }
    return { ok: true, chores: choresShape(d, day) };
  });
}
