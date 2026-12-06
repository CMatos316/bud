// The server steers the island: each weekend Bud posts a poll in #buds asking what to try on the island next week, and
// on Monday the winner becomes that week's experiment. Each one is written down before it runs (what changes, what we
// expect to see), with the island's numbers at the start and at the end, in guilds/{G}/experiments/{monday}.
// None of them can hurt a bud: they change what grows, what is known, or who does what, never the safety floor.
// Turn the polls off by setting polls: false on guilds/{G}/meta/agentWorld.
import { db } from './firebase.js';
import { GUILD_ID, BUDS_CHANNEL_ID, discordApi } from './discord.js';
import { dayKey } from '../js/away.js';

export const EXPERIMENTS = {
  lean: { title: 'A lean week: half as much grows', expect: 'More trading and sharing, or more hoarding? Do they pass a ration or protect something?' },
  plenty: { title: 'A week of plenty: everything grows double', expect: 'With nothing scarce, do they stop trading and build more, or just rest?' },
  quiet: { title: 'A quiet week: no bud may speak', expect: 'Can they still cooperate on building and votes with gifts and offers alone?' },
  windfall: { title: 'A windfall: one bud wakes up with 8 glow', expect: 'Does the lucky bud share, spend it on building, or keep it? How do the others treat it?' },
  storm: { title: 'A storm: half the store is lost, lamps go out', expect: 'Do they rebuild together, and does anyone change the rules about the storehouse?' },
  decree: { title: 'A decree: a 40% tithe nobody voted for', expect: 'Do they vote to change it, work less, or accept it? (Needs a storehouse to bite.)' },
  swap: { title: 'Swapped jobs: two buds trade roles', expect: 'Do the two act from the new job or drift back to who they are?' },
  rumor: { title: 'A rumour: someone takes more than their share', expect: 'Does suspicion land on anyone? Do they make a law about it?' },
  minds: { title: 'Bigger minds: half the buds think harder', expect: 'Do the buds on the deeper model plan, trade or lead more than the others?' },
  rest: { title: 'Leave them be this week', expect: 'A week with nothing changed, to compare the others against.' },
};
const WEEK = 7 * 24 * 3600e3;
const partsET = (ms) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return { day: p.weekday, hour: Number(p.hour) }; };
// three to choose from this week (never last week's), plus leaving them be
export function optionsFor(week, last) {
  const pool = Object.keys(EXPERIMENTS).filter((k) => k !== 'rest' && k !== last), out = [];
  for (let i = 0; out.length < 3; i++) { const k = pool[(week * 3 + i * 2 + (i > pool.length ? 1 : 0)) % pool.length]; if (!out.includes(k)) out.push(k); }
  return [...out, 'rest'];
}
// the island in a few numbers, for the before and after
export function measure(world, cast) {
  const held = cast.map((c) => Object.values(c.a.bag || {}).reduce((x, y) => x + y, 0)).sort((x, y) => x - y), n = held.length, sum = held.reduce((x, y) => x + y, 0);
  const gini = n && sum ? Math.round((held.reduce((acc, v, i) => acc + (2 * (i + 1) - n - 1) * v, 0) / (n * sum)) * 100) / 100 : 0;
  const avg = (k) => (n ? Math.round(cast.reduce((x, c) => x + c.a.needs[k], 0) / n * 10) / 10 : 0);
  return { buds: n, held: sum, gini, full: avg('full'), cozy: avg('cozy'), company: avg('company'), purpose: avg('purpose'), sleepy: cast.filter((c) => ['full', 'cozy', 'company'].some((k) => c.a.needs[k] < 2)).length,
    built: Object.values(world.built || {}).reduce((x, y) => x + y, 0), store: Object.values(world.store || {}).reduce((x, y) => x + y, 0), laws: (world.charter?.laws || []).length, groups: (world.groups || []).length, trades: world.trades || 0, gifts: world.gifts || 0, tithed: world.tithed || 0 };
}
const record = (key) => db().collection('guilds').doc(GUILD_ID).collection('experiments').doc(key);

// Called at the start of every turn with the world and the cast already loaded; changes them in place.
// Saturday from 10am Eastern: post the poll. Monday from 8am: count it, end last week's experiment, start this week's.
// { hold }: during a run of the terrarium the poll still goes out, but nothing is counted or started until the run is over.
export async function experimentsTick(world, cast, now, { rand = Math.random, remember, hold = false } = {}) {
  const { day, hour } = partsET(now), today = dayKey(now), poll = world.poll || {};
  if (world.polls !== false && day === 'Sat' && hour >= 10 && poll.posted !== today) {
    const options = optionsFor(Math.floor(now / WEEK), world.exp?.id || world.lastExp);
    const msg = await discordApi(`/channels/${BUDS_CHANNEL_ID}/messages`, { method: 'POST', body: { content: 'The buds on the island are living their own lives now. What should we try on them next week?', allowed_mentions: { parse: [] },
      poll: { question: { text: 'What should we try on the island next week?' }, answers: options.map((k) => ({ poll_media: { text: EXPERIMENTS[k].title.slice(0, 55) } })), duration: 44, allow_multiselect: false } } });
    world.poll = { posted: today, messageId: msg.id, options, counted: false };
    return { posted: true };
  }
  if (hold) return {};
  if (!(day === 'Mon' && hour >= 8 && poll.messageId && !poll.counted)) return {};
  // count the votes; an answer with no entry has none, and a tie goes to whichever of the tied came first
  let counts = [];
  try { const msg = await discordApi(`/channels/${BUDS_CHANNEL_ID}/messages/${poll.messageId}`); counts = msg?.poll?.results?.answer_counts || []; } catch (err) { console.error('could not read the poll:', err.message); }
  const votes = poll.options.map((_, i) => (counts.find((c) => c.id === i + 1) || {}).count || 0), total = votes.reduce((x, y) => x + y, 0);
  const win = total ? poll.options[votes.indexOf(Math.max(...votes))] : 'rest', before = measure(world, cast);
  if (world.exp) { await record(world.exp.key).set({ ended: now, after: before }, { merge: true }); world.lastExp = world.exp.id; }
  const exp = { id: win, key: today, from: now, until: now + WEEK, title: EXPERIMENTS[win].title };
  // the ones that happen once, at the start
  const tell = (text) => { for (const c of cast) remember(c.a, world.turn, text); };
  if (win === 'windfall' && cast.length) { const c = cast[Math.floor(rand() * cast.length)]; c.a.bag.glow = Math.min(12, (c.a.bag.glow || 0) + 8); exp.who = c.name; tell(`This morning ${c.name} woke up with a pile of glow that nobody can explain.`); }
  if (win === 'storm') { for (const k of Object.keys(world.store || {})) world.store[k] = Math.floor(world.store[k] / 2); if (world.built) delete world.built.lamp; tell('A storm came through in the night. Half of what was in the storehouse is gone and the glow lamps went out. Nobody was hurt.'); }
  if (win === 'swap' && cast.length >= 2) { const a = Math.floor(rand() * cast.length); let b = Math.floor(rand() * (cast.length - 1)); if (b >= a) b++; exp.swap = [cast[a].id, cast[b].id]; exp.who = `${cast[a].name} and ${cast[b].name}`; tell(`For this week ${cast[a].name} and ${cast[b].name} have swapped jobs.`); }
  if (win === 'rumor') tell('You heard a rumour that somebody has been taking more than their share. Nobody knows who, or whether it is true.');
  if (win === 'minds') { const ids = cast.map((c) => c.id).sort(() => rand() - 0.5); exp.minds = ids.slice(0, Math.ceil(ids.length / 2)); }
  if (win === 'quiet') tell('A hush has come over the island: for this week no bud can speak. Gifts, offers and votes still work.');
  if (win === 'decree') tell('A decree has been pinned to the board that nobody voted for: for this week, 40% of everything gathered goes to the storehouse.');
  if (win === 'lean') tell('Things are growing slowly this week: about half as much as usual.');
  if (win === 'plenty') tell('Everything is growing fast this week: about twice as much as usual.');
  world.exp = win === 'rest' ? null : exp; world.poll = { ...poll, counted: true };
  await record(today).set({ id: win, title: EXPERIMENTS[win].title, expect: EXPERIMENTS[win].expect, from: now, until: now + WEEK, votes: Object.fromEntries(poll.options.map((k, i) => [k, votes[i]])), who: exp.who || null, minds: exp.minds || null, before });
  try { await discordApi(`/channels/${BUDS_CHANNEL_ID}/messages`, { method: 'POST', body: { content: total ? `This week on the island: **${EXPERIMENTS[win].title}** (${Math.max(...votes)} of ${total} votes).` : 'Nobody voted, so the buds are left to themselves this week.', allowed_mentions: { parse: [] } } }); } catch (err) { console.error('could not announce the experiment:', err.message); }
  return { started: win, votes };
}
