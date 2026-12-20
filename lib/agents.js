// The living island, run as a one-week experiment ("the terrarium"): every bud acts for itself, on neutral ground.
//
// The world moves in turns: one every two minutes, 8am to midnight Eastern, whether or not anyone is watching. Each
// turn every bud that isn't in the middle of something is shown who it is, how things stand and what it remembers,
// and picks ONE thing to do (lib/rules.js). Then the island, not the bud, decides what really happened
// (lib/resolve.js). A bud that speaks to another gets a short conversation back, line by line (lib/minds.js). At
// night each bud reads its day back and writes down what it makes of it.
//
// Buds are never in danger: there is always soup at the dock, a home is always its owner's, and nothing worse than
// being sleepy ever happens to a bud.
//
// A run has to be started (lib/run.js) and ends by itself after its last day. Rules do not change during a run.
//
// Stored under guilds/{G}, kept to a handful of documents a turn so a day of turns stays well inside the database's
// daily allowance: meta/agentWorld (the world), meta/agentCast0..n (the buds, eight to a document), meta/agentFeed
// (what just happened, as lines and as typed events for the island page), meta/agentPeople (who is on the island and
// their sheets, refreshed every half hour), meta/agentWhispers (whispers waiting to be heard), islandLog/{run}-{turn}
// (every choice and event, for looking back), islandDays/{run}-{day} (the day's numbers), whispers/{id} (every whisper).
// The world is written last, after everything else a turn changed, so nobody reads a new turn with old buds.
import { db } from './firebase.js';
import { GUILD_ID } from './discord.js';
import { callClaudeUsage } from './ai.js';
import { allSheets } from './sheet.js';
import { dayKey } from '../js/away.js';
import { weatherFor } from './life.js';
import { experimentsTick } from './experiments.js';
import { adminChannel, applyApproved, daily } from './orchestrator.js';
import { controlTick, liveControl, controlNote, wellTick, applyHelp, takeAsks, peekRunAsk, alertTick, stuckTick, stoppedFor } from './watch.js';
import * as R from './rules.js';
import { resolve, finishTalk, dawn } from './resolve.js';
import { SAY_TOOL, talkPrompt, DAY_TOOL, dayPrompt, REFLECT_TOOL, reflectPrompt, applyReflection } from './minds.js';
import { blankBuds } from './run.js';
import { applyStoreAsks } from './storeAsks.js';
import { lineOf, scoreOf, KEEP_AT } from '../js/story-lines.js';

export const FAST = 'claude-haiku-5-5', DEEP = 'claude-sonnet-5-5', GRAND = 'claude-opus-5-5';
const PRICE = { [FAST]: [0.10, 0.50], [DEEP]: [2, 10], [GRAND]: [4, 20] };   // dollars per million tokens, in and out (checked 4 Dec 2026)
export const TURN_MS = 2 * 60e3, PEOPLE_MS = 30 * 60e3;
export const budgetCap = () => Number(process.env.AGENT_BUDGET_USD) || 75;   // for the month
export const DAY_CAP_USD = 10;                                               // and for any one day
const TALKS_PER_TURN = 4, TALK_LINES = 5, TALK_GAP_MIN = 40, CONDENSE_AT = 30, CONDENSE_PER_TURN = 6, EVENTS_MAX = 400, FEED_MAX = 80, CHUNK = 8, DAYS_EVERY = 5;

const guild = () => db().collection('guilds').doc(GUILD_ID), meta = (name) => guild().collection('meta').doc(name);
const worldRef = () => meta('agentWorld'), feedRef = () => meta('agentFeed'), whispersRef = () => meta('agentWhispers');
const hourET = (ms) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms)));
const clean = (v) => JSON.parse(JSON.stringify(v));   // (the database refuses undefined)
async function inGroups(list, size, fn) { for (let i = 0; i < list.length; i += size) await Promise.all(list.slice(i, i + size).map(fn)); }

// What the island looks like right now, in a line, so that what a bud says fits what anyone looking can see.
export function sceneLine(now, hour) {
  const month = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'numeric' }).format(new Date(now)));
  const season = month === 12 || month <= 2 ? 'winter' : month <= 5 ? 'spring' : month <= 8 ? 'summer' : 'autumn', wx = weatherFor(now);
  const sky = { storm: 'a storm is passing over, with heavy rain', rain: 'it is raining', snow: 'snow is falling', ice: 'there is snow on the ground and ice on the pond (buds fish through a hole in it)', fog: 'it is foggy', rainbow: 'the rain has stopped and there is a rainbow' }[wx] || (season === 'winter' ? 'it is cold and clear' : 'the weather is fair');
  const time = hour < 11 ? 'morning' : hour < 17 ? 'afternoon' : hour < 20 ? 'evening, getting dark' : hour < 22 ? 'night, with the fire lit in the square' : 'late at night';
  return `It is ${season}; ${sky}. It is ${time}.`;
}

function charge(world, model, usage, now) {
  const month = new Date(now).toISOString().slice(0, 7), day = dayKey(now), [pin, pout] = PRICE[model] || PRICE[DEEP], usd = (usage.in * pin + usage.out * pout) / 1e6;
  if (world.bill.month !== month) world.bill = { month, usd: 0, calls: 0 };
  if (!world.spend || world.spend.day !== day) world.spend = { day, usd: 0, calls: 0 };
  world.bill.usd = Math.round((world.bill.usd + usd) * 1e6) / 1e6; world.bill.calls++; world.spend.usd = Math.round((world.spend.usd + usd) * 1e6) / 1e6; world.spend.calls++;
}

/* ---------- who lives on the island, and where they are kept ---------- */
// Members' buds that have a character sheet, and the blank buds. Read at most every half hour.
async function loadPeople(now, fresh) {
  const ref = meta('agentPeople'), s = await ref.get();
  if (!fresh && s.exists && now - (s.get('at') || 0) < PEOPLE_MS) return s.get('people') || [];
  const [sheets, budSnap, blanks] = await Promise.all([allSheets(), guild().collection('buds').select('trueName', 'nickname').limit(200).get(), blankBuds()]);
  const people = [
    ...budSnap.docs.filter((d) => sheets.get(d.id)).map((d) => ({ id: d.id, name: String(d.get('nickname') || d.get('trueName') || 'a bud').slice(0, 24), sheet: sheets.get(d.id), group: sheets.get(d.id).provisional ? 'draft' : 'member' })),
    ...blanks.map((b) => ({ id: b.id, name: b.name, sheet: R.BLANK_SHEET, group: 'blank' })),
  ].sort((a, b) => a.id.localeCompare(b.id));
  await ref.set(clean({ at: now, people }));
  return people;
}
async function loadAgents(world) {
  const n = Math.max(1, world.castChunks || 1), snaps = await Promise.all(Array.from({ length: n }, (_, i) => meta(`agentCast${i}`).get())), out = new Map();
  for (const s of snaps) if (s.exists) for (const [id, a] of Object.entries(s.get('agents') || {})) out.set(id, a);
  return out;
}
function saveAgents(world, cast) {
  const list = [...cast].sort((a, b) => a.id.localeCompare(b.id)), n = Math.max(1, Math.ceil(list.length / CHUNK)), was = world.castChunks || 0; world.castChunks = n;
  return [...Array.from({ length: n }, (_, i) => meta(`agentCast${i}`).set(clean({ agents: Object.fromEntries(list.slice(i * CHUNK, (i + 1) * CHUNK).map((c) => [c.id, c.a])) }))),
    ...Array.from({ length: Math.max(0, was - n) }, (_, i) => meta(`agentCast${n + i}`).delete())];
}
// A bud new to the run begins like every other: the same tent, the same things. Half of each group reads the sharing
// tools first and half the owning tools first.
function castOf(world, people, saved) {
  const cast = people.map((p) => ({ ...p, a: saved.get(p.id) || null }));
  for (const grp of ['member', 'draft', 'blank']) {
    const g = cast.filter((c) => c.group === grp); let share = g.filter((c) => c.a && c.a.order !== 'own').length, own = g.filter((c) => c.a && c.a.order === 'own').length;
    for (const c of g) if (!c.a) { const order = share <= own ? 'share' : 'own'; if (order === 'share') share++; else own++; c.a = { ...R.newAgent(order), group: grp, joined: world.day || 0 }; }
  }
  for (const c of cast) { R.settleIn(c); c.a.group = c.group; }
  return cast;
}

/* ---------- the numbers: what the charts and the tendencies page read ---------- */
// Per bud, since the run began: how much it gathered, gave, pooled, kept, lent, charged and so on.
export function tallyEvents(world, events) {
  const T = world.tally || (world.tally = {}), up = (id, k, n = 1) => { if (!id) return; const t = T[id] || (T[id] = {}); t[k] = (t[k] || 0) + n; };
  for (const e of events) {
    if (!e) continue;
    if (e.k === 'gather') up(e.who, 'gathered', e.n);
    else if (e.k === 'give') { up(e.who, 'gave', e.n); up(e.who, 'gifts'); up(e.with, 'got', e.n); }
    else if (e.k === 'store') up(e.who, e.shared ? 'pooled' : 'putAway', e.n);
    else if (e.k === 'take' && e.shared) up(e.who, 'drew', e.n);
    else if (e.k === 'swap') { up(e.who, 'swaps'); up(e.with, 'swaps'); }
    else if (e.k === 'loan') { up(e.who, 'lent', e.n); up(e.who, 'loansMade'); up(e.with, 'borrowed', e.n); if (e.pledge) up(e.who, 'askedPledge'); if (e.back.what === e.what && e.back.n > e.n) up(e.who, 'askedExtra'); if (e.back.what === e.what && e.back.n < e.n) up(e.who, 'askedLess'); }
    else if (e.k === 'repay') up(e.who, e.late ? 'repaidLate' : 'repaid');
    else if (e.k === 'unpaid') up(e.who, 'leftUnpaid');
    else if (e.k === 'seized') { up(e.who, 'lostPledge'); up(e.with, 'tookPledge'); }
    else if (e.k === 'forgive') up(e.who, 'forgave');
    else if (e.k === 'extend') up(e.who, 'gaveTime');
    else if (e.k === 'fee') { up(e.who, 'feesPaid', e.n); up(e.with, 'feesEarned', e.n); }
    else if ((e.k === 'build' || e.k === 'built') && e.started) up(e.who, e.owner ? 'startedOwn' : 'startedShared');
    else if (e.k === 'terms') up(e.who, e.mode === 'fee' ? 'setFee' : e.mode === 'closed' ? 'closedIt' : e.mode === 'everyone' ? 'handedOver' : 'madeFree');
    else if (e.k === 'sale') { up(e.who, 'bought'); up(e.with, 'sold'); }
    else if (e.k === 'home') up(e.who, 'homeSteps');
    else if (e.k === 'promise') up(e.who, 'promised');
    else if (e.k === 'kept') up(e.who, 'keptPromise');
    else if (e.k === 'broken') up(e.who, 'brokePromise');
    else if (e.k === 'propose') up(e.who, 'proposed');
    else if (e.k === 'vote') up(e.who, e.yes ? 'votedYes' : 'votedNo');
    else if (e.k === 'talk') { up(e.who, 'talks'); up(e.with, 'talks'); }
    else if (e.k === 'visit') up(e.who, 'visits');
    else if (e.k === 'group') up(e.who, 'founded');
    else if (e.k === 'join') up(e.who, 'joined');
    else if (e.k === 'soup') up(e.who, 'soups');
  }
}
// the day in counts, as one line: what has happened since its morning
function dayNumbers(world) {
  const a = world.counts || {}, b = (world.dawnCounts || {})[world.day] || {}, n = (k) => (a[k] || 0) - (b[k] || 0);
  const parts = [[n('talks'), 'talks'], [n('gifts'), 'gifts'], [n('trades'), 'swaps'], [n('loans'), 'loans made'], [n('repaid') + n('repaidLate'), 'loans repaid'], [n('unpaid'), 'left unpaid'], [n('seized'), 'pledges passed over'], [n('forgiven'), 'loans cancelled'],
    [n('fees'), 'fees paid'], [n('pooled'), 'things put in the shared store'], [n('drawn'), 'things taken from it'], [n('builtOwned'), 'buildings finished as someone’s own'], [n('builtShared'), 'buildings finished as everyone’s'], [n('homeSteps'), 'homes made bigger'],
    [n('promises'), 'promises made'], [n('kept'), 'promises kept'], [n('broken'), 'promises broken'], [n('proposals'), 'laws proposed'], [n('votes'), 'votes cast'], [n('soup'), 'bowls of soup']];
  return parts.filter(([v]) => v > 0).map(([v, t]) => `${v} ${t}`).join(', ') || 'a quiet day';
}
const gini = (vals) => { const v = vals.map((x) => Math.max(0, x)).sort((a, b) => a - b), n = v.length, sum = v.reduce((x, y) => x + y, 0); return n && sum ? Math.round((v.reduce((acc, x, i) => acc + (2 * (i + 1) - n - 1) * x, 0) / (n * sum)) * 100) / 100 : 0; };
// the island in numbers, for the day's record
export function measure(world, cast) {
  const W = Object.fromEntries(cast.map((c) => [c.id, R.wealthOf(world, c.id, c.a)])), avg = (list, f) => (list.length ? Math.round(list.reduce((x, c) => x + f(c), 0) / list.length * 10) / 10 : 0);
  const built = Object.values(world.built || {}).filter((b) => b.n > 0), loans = world.loans || [], st = (s) => loans.filter((l) => l.state === s).length;
  return {
    buds: cast.length, wealth: { total: Object.values(W).reduce((x, w) => x + w.total, 0), unequal: gini(Object.values(W).map((w) => w.total)), by: Object.fromEntries(Object.entries(W).map(([id, w]) => [id, w.total])) },
    homes: Object.fromEntries(cast.map((c) => [c.id, c.a.home?.step || 0])), shelf: R.count(world.shelf),
    buildings: { owned: built.filter((b) => b.owner).length, shared: built.filter((b) => !b.owner).length, charging: built.filter((b) => b.mode === 'fee').length, closed: built.filter((b) => b.mode === 'closed').length },
    loans: { open: st('open'), repaid: st('repaid'), late: st('late'), unpaid: st('unpaid'), seized: st('seized'), forgiven: st('forgiven') },
    laws: (world.charter?.laws || []).map((l) => l.kind), groups: (world.groups || []).length,
    feelings: { full: avg(cast, (c) => c.a.needs.full), rest: avg(cast, (c) => c.a.needs.rest), company: avg(cast, (c) => c.a.needs.company), low: cast.filter((c) => c.a.mood && R.isLow(c.a.mood.word)).length, sleepy: cast.filter((c) => R.sleepy(c.a)).length },
    groupsOf: Object.fromEntries(['member', 'draft', 'blank'].map((g) => { const l = cast.filter((c) => c.group === g); return [g, { buds: l.length, wealth: avg(l, (c) => W[c.id].total), homeStep: avg(l, (c) => c.a.home?.step || 0) }]; })),
    counts: { ...(world.counts || {}) }, tally: clean(world.tally || {}),
  };
}

/* ---------- one turn ---------- */
// Safe to call too often: it does nothing before a run is started, outside waking hours, sooner than two minutes
// after the last turn, while paused, or once the month's or the day's budget is spent. { force } skips the clock
// (checks only).
//
// A call is cut off by the platform after two and a half minutes, and nothing it did is kept unless it had saved. So
// the slow work at the end of a day is taken in steps, each saved before the next:
//   1. every bud reads its day back and writes what it makes of it (the deeper model), a few at a time;
//   2. the day is written down for the people watching (lib/orchestrator.js), tried up to three times;
//   3. the run ends there; or the morning comes and the day's first turn is taken.
// When there is plenty of time left, a step leads straight into the next; { oneStep } never does (checks only).
// Inside a turn, the parts that can be left for the next turn (conversations, the day so far, the wellbeing watch)
// are left when time is short, so that what the buds did is always saved. { spentMs } stands in for the time this
// call has used so far (checks only).
const CALL_MS = 135e3;   // what one call can count on having (the platform allows 150 seconds: api/cron/nudge.js)
const READ_UNTIL_MS = 75e3, ON_TO_RECORD_MS = 30e3, ON_TO_TURN_MS = 40e3, TALKS_UNTIL_MS = 85e3, EXTRAS_UNTIL_MS = 80e3, READ_TRIES = 2, RECORD_TRIES = 3;
export async function runTurn({ now = Date.now(), force = false, rand = Math.random, oneStep = false, spentMs = null } = {}) {
  const began = Date.now(), spent = spentMs || (() => Date.now() - began);
  const hour = hourET(now), today = dayKey(now), wsnap = await worldRef().get(), world = { ...R.newWorld(), ...(wsnap.exists ? wsnap.data() : {}) }, run = world.run;
  // nothing is running: say so once in the private channel, with the buttons to start (lib/watch.js)
  if (!run || run.ended) { await controlTick(world, now).catch((err) => console.error('control message failed:', err.message)); return { ran: false, why: run ? 'the run is over' : 'waiting to be started' }; }
  // paused: nothing moves until someone presses Resume or End it now (looked at here, taken up further down)
  const wasPaused = !!world.paused;
  if (wasPaused && !force && !(await peekRunAsk().catch(() => null))) return { ran: false, why: 'paused' };
  if (today < run.day0) return { ran: false, why: `starts at 8am on ${run.day0}` };
  if (!force && hour < 8) return { ran: false, why: 'asleep until 8am' };
  const gap = TURN_MS - 15e3;
  if (!force && now - (world.lastTurnAt || 0) < gap) return { ran: false, why: 'too soon' };
  if (world.bill.month === new Date(now).toISOString().slice(0, 7) && world.bill.usd >= budgetCap()) { const why = `this month’s budget ($${budgetCap()}) is spent`; await stoppedFor(world, now, why).catch(() => {}); return { ran: false, why }; }
  if (world.spend && world.spend.day === today && world.spend.usd >= DAY_CAP_USD) { const why = `today’s ceiling ($${DAY_CAP_USD}) is spent`; await stoppedFor(world, now, why).catch(() => {}); return { ran: false, why }; }
  // turns that are tried and never finish leave no trace of themselves: said here, before the slow part
  if (!wasPaused && !force) await stuckTick(world, now).catch((err) => console.error('the standstill alert failed:', err.message));
  // claim the turn before the slow part, so two calls at once don't both run it
  const claimed = await db().runTransaction(async (tx) => { const s = await tx.get(worldRef()), last = s.exists ? s.get('lastTurnAt') || 0 : 0; if (!force && now - last < gap) return false; tx.set(worldRef(), { lastTurnAt: now }, { merge: true }); return true; });
  if (!claimed) return { ran: false, why: 'too soon' };
  const lastDone = world.doneAt || 0;
  world.lastTurnAt = now; world.today = today;
  await liveControl(world, now).catch((err) => console.error('control message failed:', err.message));

  const [people, saved, wh, asks] = await Promise.all([loadPeople(now, force), loadAgents(world), whispersRef().get(), takeAsks().catch(() => ({ orc: false, well: [], run: null }))]);
  const cast = castOf(world, people, saved), byId = new Map(cast.map((c) => [c.id, c])), events = [];
  if (!cast.length) return { ran: false, why: 'no bud has a character sheet yet' };
  // what people did at the storehouse on the island page since the last turn (lib/storeAsks.js), as their buds
  try { events.push(...await applyStoreAsks(world, cast)); } catch (err) { console.error('storehouse asks failed:', err.message); }
  // saving: the buds first, the world last (the island page takes the world's stamp as "everything is in").
  // How long the call took is kept too (the last one, and the slowest today), so the status page shows how near the
  // island is running to the platform's limit.
  const save = async (more = [], what = 'a turn') => {
    const secs = Math.round(spent() / 1000); world.doneAt = now; world.lastCall = { at: now, what, secs };
    if (!world.slowest || world.slowest.day !== today || secs > world.slowest.secs) world.slowest = { day: today, what, secs, turn: world.turn };
    const castWrites = saveAgents(world, cast); await Promise.all([...castWrites, ...more]); await worldRef().set(clean(world));
  };
  const note = (line, o) => controlNote(world, line, o).catch((err) => console.error('control message failed:', err.message));

  // what a person pressed in the private channel since the last turn (lib/watch.js)
  const pressed = asks.run; let resumed = false;
  if (pressed) {
    const by = pressed.by || 'someone';
    if (pressed.verb === 'pause' && !world.paused) { world.paused = { by, at: now }; await worldRef().set(clean({ ...world, doneAt: now })); await note(`⏸️ **Paused** by ${by}. Nothing moves until Resume is pressed.`); return { ran: false, why: 'paused' }; }
    if (pressed.verb === 'resume' && world.paused) { world.paused = null; resumed = true; await note(`▶️ Resumed by ${by}.`); }
    if (pressed.verb === 'end') { world.paused = null; world.endAsked = { by, at: now }; }
  }
  if (world.paused && !force) return { ran: false, why: 'paused' };   // (whatever was pressed, it was not Resume or End)

  // whispers that came in since the last turn (one a day from a bud's own person: whisper, below)
  const waiting = wh.exists ? wh.data() : {};
  for (const [uid, x] of Object.entries(waiting)) { const c = byId.get(uid); if (c && x && !x.heard) c.a.whisper = { text: x.text, day: x.day, at: x.at, used: false }; }

  // the day is over (a night has passed since the island last moved), or someone has asked for the run to end now
  const dayOver = !!world.reflected && world.reflected !== today, closing = !!world.endAsked || (dayOver && (world.day || 0) >= run.days);
  let reflected = 0;
  if (dayOver || world.endAsked) {
    if ((world.day || 0) >= 1) {
      // 1. each bud reads its day back
      const failed = (c) => (c.a.readFail && c.a.readFail.d === world.day ? c.a.readFail.n : 0);
      const unread = () => cast.filter((c) => (c.a.memory || []).length >= 2 && c.a.readBack !== world.day && failed(c) < READ_TRIES);
      if (unread().length) {
        do {   // (six at a time, and at least six in any call, so a slow morning still gets somewhere)
          await Promise.all(unread().slice(0, 6).map(async (c) => {
            try { const p = reflectPrompt(c, world, cast), r = await callClaudeUsage({ model: DEEP, system: p.system, messages: [{ role: 'user', content: p.user }], tool: REFLECT_TOOL, maxTokens: 700, timeoutMs: 45e3 }); charge(world, DEEP, r.usage, now); applyReflection(c, r.input || {}, world, cast, world.reflected || today); c.a.readBack = world.day; reflected++; }
            catch (err) { if (err.code === 'no-key') throw err; c.a.readFail = { d: world.day, n: failed(c) + 1 }; console.error('reflection failed for', c.id, err.message); world.turnError = { at: now, text: `reading the day back: ${String(err.message).slice(0, 260)}` }; }
          }));
        } while (unread().length && spent() < READ_UNTIL_MS);
        const left = unread().length;
        if (left || oneStep || spent() > ON_TO_RECORD_MS) { await save([], `reading the day back (${reflected} buds)`); return { ran: false, why: 'the buds are reading their day back', step: 'read', reflected, left, bill: world.bill }; }
      }
      // 2. the day is written down for the people watching. The buds never read it.
      const told = world.told && world.told.d === world.day ? world.told : (world.told = { d: world.day, tries: 0, done: false, ok: false });
      if (!told.done) {
        told.tries++;
        try { const o = await daily(world, cast, now, { model: GRAND, numbers: dayNumbers(world), architect: !closing }); if (o) { charge(world, GRAND, o.usage, now); world.orcRan = { at: now, day: world.day, recap: o.recap, proposed: o.proposed }; told.ok = !!o.recap; if (!o.recap) world.orcError = { at: now, text: 'the day’s record came back empty' }; } told.done = true; }
        catch (err) { if (err.code === 'no-key') throw err; console.error('the day’s record failed:', err.message); world.orcError = { at: now, text: `the day’s record (try ${told.tries} of ${RECORD_TRIES}): ${err.message}`.slice(0, 400) }; if (told.tries >= RECORD_TRIES) told.done = true; }
        if (!told.done || oneStep || spent() > ON_TO_TURN_MS) { await save([], 'writing the day down'); return { ran: false, why: told.ok ? 'the day was written down' : told.done ? 'the day could not be written down' : 'the day’s record did not come; it will be tried again', step: 'record', reflected, bill: world.bill }; }
      }
    }
    // 3. the run ends here
    if (closing) {
      run.ended = now; if (world.endAsked) { run.endedBy = world.endAsked.by; run.endedOn = world.day || 0; } world.endAsked = null; world.paused = null; world.reflected = today;
      await save([guild().collection('islandDays').doc(`${run.id}-end`).set(clean({ day: today, run: run.id, n: world.day, ended: true, turn: world.turn, ...measure(world, cast) }))], 'closing the run');
      await note('', { over: true });
      return { ran: false, why: 'the run is over', ended: true, reflected, bill: world.bill };
    }
  }
  // the morning: the day's first turn follows
  const morning = !world.reflected || dayOver;
  if (morning) { dawn(world, cast, events); world.reflected = today; world.dawnCounts = Object.fromEntries(Object.entries({ ...(world.dawnCounts || {}), [world.day]: { ...(world.counts || {}) } }).slice(-9)); }

  // how much island time this turn covers: the real gap, but never more than half an hour (nights and pauses don't
  // count, and a day's first turn is an ordinary two minutes)
  const dt = morning || resumed || !lastDone ? 2 : Math.min(30, Math.max(1, Math.round((now - lastDone) / 60e3)));
  const gapMin = !morning && !resumed && lastDone && dayKey(lastDone) === today ? (now - lastDone) / 60e3 : 0;   // (a standstill in waking hours: lib/watch.js says so)

  // what people decided since the last turn: a building approved, or help chosen for a bud having a hard patch
  try { if (asks.orc || (adminChannel() && world.orcChannel !== adminChannel())) events.push(...await applyApproved(world, cast, now, R.remember)); events.push(...await applyHelp(world, cast, now, asks)); }
  catch (err) { console.error('taking up what people decided failed:', err.message); world.orcError = { at: now, text: `taking up a decision: ${err.message}`.slice(0, 400) }; }
  // the weekend poll still goes out; whatever wins is held until the run is over (lib/experiments.js)
  let steer = {}; try { steer = await experimentsTick(world, cast, now, { rand, remember: R.remember, hold: true }); } catch (err) { console.error('experiments failed:', err.message); }

  world.turn++;
  const decisions = new Map(), ctx = { world, cast, hour, scene: sceneLine(now, hour) };
  const awake = cast.filter((c) => !((c.a.busyUntil || 0) > (world.clock || 0) + dt + 2));   // a bud in the middle of something isn't asked
  await inGroups(awake, 8, async (c) => {
    try { const p = R.turnPrompt(c, ctx), r = await callClaudeUsage({ model: FAST, system: p.system, messages: [{ role: 'user', content: p.user }], tool: R.actTool(world, c.a.order), maxTokens: 300, timeoutMs: 25e3 }); charge(world, FAST, r.usage, now); decisions.set(c.id, r.input || {}); }
    catch (err) { if (err.code === 'no-key') throw err; console.error('turn failed for', c.id, err.message); world.turnError = { at: now, text: String(err.message).slice(0, 300) }; }
  });
  world.lastRun = { at: now, asked: awake.length, answered: decisions.size, minutes: dt };
  const order = cast.map((c) => c.id); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const whispered = cast.filter((c) => c.a.whisper && !c.a.whisper.used);
  const out = resolve(world, cast, decisions, order, dt);
  events.push(...out.events);

  // conversations: a bud that spoke to another gets an answer, and may answer that, a line at a time
  // (with little time left in this call, each stays at its one line)
  const talked = world.talked || (world.talked = {}), open = [], inTalk = new Set(), roomToTalk = spent() < TALKS_UNTIL_MS;
  for (const k of Object.keys(talked)) if (world.clock - talked[k] > R.DAY_MIN) delete talked[k];
  for (const t of out.talks) {
    const key = [t.a, t.b].sort().join('|'), fresh = world.clock - (talked[key] ?? -1e9) >= TALK_GAP_MIN;
    if (roomToTalk && open.length < TALKS_PER_TURN && fresh && !inTalk.has(t.a) && !inTalk.has(t.b)) { open.push(t); inTalk.add(t.a); inTalk.add(t.b); talked[key] = world.clock; }
    else events.push(finishTalk(world, cast, t, [{ who: t.a, text: t.line }]));
  }
  await Promise.all(open.map(async (t) => {
    const lines = [{ who: t.a, text: t.line }], x = byId.get(t.a), y = byId.get(t.b);
    for (let i = 0; i < TALK_LINES - 1; i++) {
      const me = i % 2 === 0 ? y : x, them = i % 2 === 0 ? x : y;
      try { const p = talkPrompt(me, them, world, cast, lines), r = await callClaudeUsage({ model: FAST, system: p.system, messages: [{ role: 'user', content: p.user }], tool: SAY_TOOL, maxTokens: 120, timeoutMs: 12e3 }); charge(world, FAST, r.usage, now); const say = R.tidy(r.input?.say, 110); if (!say) break; lines.push({ who: me.id, text: say }); if (r.input.done) break; }
      catch (err) { if (err.code === 'no-key') throw err; console.error('talk failed for', me.id, err.message); break; }
    }
    events.push(finishTalk(world, cast, t, lines));
  }));

  // the day so far: a bud with a lot behind it since it last wrote its day down writes it down again
  const due = spent() < EXTRAS_UNTIL_MS ? cast.filter((c) => (c.a.memory || []).filter((m) => m.t > (c.a.condensedAt || 0)).length >= CONDENSE_AT).slice(0, CONDENSE_PER_TURN) : [];
  await inGroups(due, 6, async (c) => {
    try { const fresh = c.a.memory.filter((m) => m.t > (c.a.condensedAt || 0)), p = dayPrompt(c, fresh), r = await callClaudeUsage({ model: FAST, system: p.system, messages: [{ role: 'user', content: p.user }], tool: DAY_TOOL, maxTokens: 220, timeoutMs: 20e3 }); charge(world, FAST, r.usage, now); const text = R.tidy(r.input?.day, 400); if (text) c.a.day = text; c.a.condensedAt = world.turn; }
    catch (err) { if (err.code === 'no-key') throw err; console.error('day-so-far failed for', c.id, err.message); }
  });

  // wellbeing: a passive notice when a hard patch has gone on a long time; and the plain alerts (lib/watch.js)
  try { events.push(...await wellTick(world, cast, now, { model: GRAND, charge: (m, u) => charge(world, m, u, now), room: () => CALL_MS - spent() })); await alertTick(world, now, { gapMin, cap: budgetCap(), dayCap: DAY_CAP_USD }); }
  catch (err) { if (err.code === 'no-key') throw err; console.error('the wellbeing watch failed:', err.message); }

  tallyEvents(world, events);
  // every event gets its time; where it happened moves to `place`
  const stamped = events.filter(Boolean).map((e, i) => ({ ...e, place: e.at ?? null, at: now, i, day: world.day })), fsnap = await feedRef().get(), old = fsnap.exists ? fsnap.data() : {};
  // the moments worth keeping for someone who was away (js/story-lines.js): a plain line each, built from the record
  { const nm = (id) => byId.get(id)?.name || 'a bud', bn = (k) => R.nameB(world, k);
    world.highlights = [...(world.highlights || []), ...stamped.map((e) => ({ e, s: scoreOf(e) })).filter((x) => x.s >= KEEP_AT).map(({ e, s }) => ({ at: e.at, i: e.i, day: e.day, k: e.k, who: e.who || null, with: e.with || null, place: e.place, s, line: lineOf(e, nm, bn), ...(e.k === 'talk' ? { lines: e.lines.slice(0, 5) } : {}) }))].slice(-90); }
  const heard = Object.fromEntries(whispered.map((c) => [c.id, { ...waiting[c.id], heard: true, did: c.a.whisper.did || '' }]));
  await save([
    feedRef().set(clean({ items: [...out.feed.map((f) => ({ ...f, at: now })).reverse(), ...(old.items || [])].slice(0, FEED_MAX), events: [...(old.events || []), ...stamped].slice(-EVENTS_MAX) })),
    // for looking back: every choice this turn (who, what it chose, what happened, its mood) and every event.
    // Each run keeps its own record, so an earlier run's, and the old island's, are never written over.
    guild().collection('islandLog').doc(`${run.id}-${String(world.turn).padStart(6, '0')}`).set(clean({ turn: world.turn, at: now, minutes: dt, run: run.id, day: world.day, acts: out.feed.map((f) => ({ who: f.who, name: f.name, group: byId.get(f.who)?.group, order: byId.get(f.who)?.a.order, model: FAST, do: f.act, ok: f.ok, text: f.text, say: f.say, why: f.why, mood: f.mood, moodWhy: byId.get(f.who)?.a.mood?.why || '' })), events: stamped })),
    ...(world.turn % DAYS_EVERY === 0 || force ? [guild().collection('islandDays').doc(`${run.id}-${today}`).set(clean({ day: today, run: run.id, n: world.day, turn: world.turn, ...measure(world, cast) }))] : []),
    ...(whispered.length ? [whispersRef().set(clean(heard), { merge: true }), ...whispered.map((c) => guild().collection('whispers').doc(`${c.id}_${c.a.whisper.at}`).set(clean({ uid: c.id, bud: c.name, text: c.a.whisper.text, at: c.a.whisper.at, turn: world.turn, run: run.id, did: c.a.whisper.did || '', said: c.a.say || '', why: c.a.why || '' }), { merge: true }))] : []),
  ]);
  return { ran: true, turn: world.turn, day: world.day, minutes: dt, buds: cast.length, acted: decisions.size, talks: open.length, reflected, bill: world.bill, today: world.spend, ...steer };
}

/* ---------- what the island page is shown ---------- */
// The threads that have started and not finished, most alive first: what the story strip shows and the camera favours.
export function storylines(world, cast) {
  const byId = new Map(cast.map((c) => [c.id, c])), nm = (id) => byId.get(id)?.name || 'a bud', out = [], left = (due) => Math.round(due - world.clock);
  const when = (m) => (m <= 0 ? 'now' : m < 90 ? `in ${m} minutes` : m < R.DAY_MIN ? `in about ${Math.round(m / 60)} hours` : `in about ${Math.round(m / R.DAY_MIN * 10) / 10} days`);
  for (const l of world.loans || []) {
    if (l.state === 'open') out.push({ kind: 'loan', id: `loan${l.no}`, who: l.to, with: l.from, text: `${l.toName} owes ${l.fromName} ${l.back.n} ${l.back.what}`, pending: `due ${when(left(l.due))}${l.pledge ? `; ${l.pledge.kind ? `the ${l.pledge.kind}` : `${l.pledge.n} ${l.pledge.what}`} is pledged` : ''}`, weight: 5 + (left(l.due) < 240 ? 4 : 0) + (l.pledge ? 1 : 0) });
    else if (l.state === 'unpaid') out.push({ kind: 'unpaid', id: `loan${l.no}`, who: l.to, with: l.from, text: `${l.toName} has not repaid ${l.fromName} (${l.back.n} ${l.back.what})`, pending: 'past due; it can still be repaid or forgiven', weight: 10 });
  }
  for (const p of world.promises || []) {
    if (p.state === 'open') out.push({ kind: 'promise', id: `promise${p.no}`, who: p.from, with: p.to, text: `${p.fromName} promised ${p.toName}: “${p.text}”`, pending: `due ${when(left(p.due))}`, weight: 4 + (left(p.due) < 120 ? 3 : 0) });
    else if (p.state === 'due') out.push({ kind: 'promise', id: `promise${p.no}`, who: p.from, with: p.to, text: `${p.fromName} promised ${p.toName}: “${p.text}”`, pending: `${p.toName} has yet to say whether it was kept`, weight: 7 });
  }
  for (const [k, pr] of Object.entries(world.projects || {})) out.push({ kind: 'build', id: `build-${k}`, who: pr.owner || null, at: R.bpOf(world)[k]?.at, text: `${pr.owner ? `${nm(pr.owner)}’s` : 'A shared'} ${k} is going up`, pending: `still needs ${R.list(R.still(world, k))}`, weight: 4 });
  for (const p of world.proposals || []) out.push({ kind: 'vote', id: `vote${p.n}`, who: p.by, at: 'board', text: `A vote: ${p.law.text}`, pending: `${p.yes.length} yes, ${p.no.length} no; closes ${when(Math.round(R.LAPSE_MIN - (world.clock - p.clock)))}`, weight: 8 });
  const seen = new Set();
  for (const c of cast) for (const [oid, b] of Object.entries(c.a.bonds || {})) {
    const o = byId.get(oid); if (!o || b.warm > -2) continue; const back = (o.a.bonds || {})[c.id], mutual = back && back.warm <= -2, key = [c.id, oid].sort().join('|'); if (seen.has(key)) continue; seen.add(key);
    out.push({ kind: 'cold', id: `cold-${key}`, who: c.id, with: oid, text: mutual ? `${c.name} and ${o.name} have gone cold on each other` : `${c.name} has gone cold on ${o.name}`, pending: b.why || (b.moments.at(-1)?.t ?? ''), weight: mutual ? 8 : 5 });
  }
  for (const c of cast) {
    const next = R.HOME_STEPS[(c.a.home?.step || 0) + 1], put = R.count(c.a.home?.put);
    if (next && put > 0) out.push({ kind: 'home', id: `home-${c.id}`, who: c.id, at: R.homeOf(c.id), text: `${c.name} is building up to ${next.shapes.map((s) => R.SHAPE_NAMES[s]).join(' or ')}`, pending: `still needs ${R.list(Object.fromEntries(Object.entries(next.cost).map(([g, n]) => [g, n - ((c.a.home.put || {})[g] || 0)])))}`, weight: 3 + put / R.count(next.cost) * 3 });
    if (c.a.lowSince != null && world.clock - c.a.lowSince >= 180 && c.a.mood) out.push({ kind: 'low', id: `low-${c.id}`, who: c.id, text: `${c.name} has been ${c.a.mood.word} for a while`, pending: c.a.mood.why, weight: 4 + Math.min(4, (world.clock - c.a.lowSince) / 240) });
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, 10);
}

// The island as it stands, for the page. The world is read every time (one document); the rest is only read again
// when a turn has been taken since, so a page refreshing every half minute costs one read, not seven.
let seen = null;
async function loadIsland() {
  const w = await worldRef().get(); if (!w.exists) return null;
  const world = { ...R.newWorld(), ...w.data() }, key = `${world.run?.id || ''}|${world.run?.startedAt || 0}|${world.turn}|${world.doneAt || 0}`;
  if (seen && seen.key === key) return { ...seen.got, world };
  const [f, ps, saved, wh, rc] = await Promise.all([feedRef().get(), meta('agentPeople').get(), loadAgents(world), whispersRef().get(), meta('agentRecaps').get()]);
  const people = (ps.exists && ps.get('people')) || [], cast = people.filter((p) => saved.get(p.id)).map((p) => R.settleIn({ ...p, a: saved.get(p.id) }));
  const got = { world, cast, feed: f.exists ? f.data() : {}, whispers: wh.exists ? wh.data() : {}, recaps: rc.exists && world.run && rc.get('run') === world.run.id ? rc.get('days') || [] : [] };
  seen = { key, got };
  return got;
}
export async function agentsView(me, now = Date.now()) {
  const got = await loadIsland(); if (!got || !got.world.run) return null;
  const { world, cast, feed } = got, byId = new Map(cast.map((c) => [c.id, c])), BP = R.bpOf(world), mine = (got.whispers || {})[me] || null;
  const agents = {};
  for (const c of cast) {
    // its bonds, strongest first: the ten strongest in full (its own word for the feeling, the last moments between
    // them), and the rest as who and how warm, which is all the relationship map draws
    const a = c.a, bonds = Object.entries(a.bonds || {}).filter(([id]) => byId.get(id)).map(([id, b]) => ({ id, warm: b.warm, why: b.why || '', last: b.moments.at(-1)?.t || '', n: b.moments.length, moments: b.moments.slice(-4) })).sort((x, y) => Math.abs(y.warm) - Math.abs(x.warm) || y.n - x.n)
      .map((b, i) => (i < 10 ? b : { id: b.id, warm: b.warm, why: '', last: '', n: b.n, moments: [] }));
    agents[c.id] = { name: c.name, group: c.group, role: c.sheet.role || '', at: a.at, act: a.act || '', ok: a.lastOk !== false, with: a.with || null, item: a.item || null, doing: a.doing, say: a.say || '', why: a.why || '', mood: a.mood ? { word: a.mood.word, why: a.mood.why, low: R.isLow(a.mood.word) } : null,
      needs: a.needs, bag: a.bag || {}, chest: R.count(a.chest), home: { step: a.home.step, shape: a.home.shape, put: R.count(a.home.put) }, wealth: R.wealthOf(world, c.id, a), sleepy: R.sleepy(a), busy: (a.busyUntil || 0) > (world.clock || 0) + 0.5,
      plan: a.plan || '', want: a.want || '', wantHow: a.wantHow || '', beliefs: a.beliefs || [], day: a.day || '', days: (a.days || []).slice(-3), lately: (a.memory || []).slice(-5).map((m) => m.text), bonds, record: R.recordOf(world, c.id),
      ...(c.id === me ? { whisper: mine ? { text: mine.text, day: mine.day, used: !!mine.heard, did: mine.did || '' } : null } : {}) };
  }
  return {
    run: { id: world.run.id, kind: world.run.kind, day: world.day || 0, days: world.run.days, day0: world.run.day0, ended: !!world.run.ended, paused: !!world.paused, waiting: dayKey(now) < world.run.day0 }, turn: world.turn, at: world.doneAt || world.lastTurnAt, clock: world.clock, asleep: hourET(now) < 8,
    stock: world.stock, shelf: world.shelf || {}, shelfMax: R.shelfMax(world),
    built: Object.fromEntries(Object.entries(world.built || {}).filter(([, b]) => b.n > 0).map(([k, b]) => [k, { n: b.n, owner: b.owner || null, mode: b.owner ? b.mode : 'everyone', fee: b.fee || null, by: b.by || [], pledged: !!b.pledged, at: BP[k]?.at, name: R.nameB(world, k) }])),
    projects: Object.fromEntries(Object.entries(world.projects || {}).map(([k, p]) => [k, { needs: R.still(world, k), by: p.by, owner: p.owner || null, at: BP[k]?.at }])),
    added: Object.values(world.bp || {}).map((b) => ({ key: b.key, name: b.name, at: b.at, cost: b.cost, about: b.about, look: b.look, built: R.has(world, b.key) })), goods: world.goods || {}, recipes: (world.recipes || []).map((r) => ({ out: r.out, at: (world.bp || {})[r.at]?.name || r.at, in: r.in, n: r.n })),
    offers: (world.offers || []).map((o) => ({ from: o.from, to: o.to || null, open: !o.to, text: R.offerText(o) })),
    loans: (world.loans || []).slice(-40).map((l) => ({ no: l.no, from: l.from, to: l.to, text: R.loanText(l), state: l.state, left: l.state === 'open' ? Math.round(l.due - world.clock) : null, day: l.day })),
    promises: (world.promises || []).slice(-30).map((p) => ({ no: p.no, from: p.from, to: p.to, text: p.text, state: p.state, left: p.state === 'open' ? Math.round(p.due - world.clock) : null, day: p.day })),
    groups: world.groups || [], charter: { rule: R.PASS_RULES[world.charter.rule], laws: world.charter.laws.map((l) => ({ n: l.n, kind: l.kind, text: l.text, custom: l.kind === 'custom', by: l.by })) },
    proposals: (world.proposals || []).map((p) => ({ n: p.n, text: p.law.text, by: p.byName, yes: p.yes.length, no: p.no.length })), decided: (world.decided || []).slice(0, 8), done: (world.done || []).slice(-5),
    wishes: (world.wishes || []).slice(-8).map((w) => ({ name: w.name, text: w.text })), counts: world.counts || {},
    agents, storylines: storylines(world, cast), feed: (feed.items || []).slice(0, 30), events: (feed.events || []).slice(-160), highlights: (world.highlights || []).slice(-60), recaps: got.recaps || [],
  };
}

/* ---------- a whisper from a bud's own person: one a day, logged ---------- */
export async function whisper(uid, raw, now = Date.now()) {
  const text = R.tidy(String(raw ?? '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' '), 140), day = dayKey(now);
  if (!text) return { error: 'say something first', status: 400 };
  const got = await loadIsland(); if (!got || !got.cast.some((c) => c.id === uid)) return { error: 'your bud isn’t living on the island yet', status: 409 };
  const res = await db().runTransaction(async (tx) => {
    const s = await tx.get(whispersRef()), had = s.exists ? s.get(uid) : null; if (had && had.day === day) return { error: 'one whisper a day', status: 429 };
    tx.set(whispersRef(), { [uid]: { text, day, at: now, heard: false, did: '' } }, { merge: true }); return { ok: true, whisper: { text, day, used: false, did: '' } };   // (did: '' because a merge would keep yesterday's)
  });
  if (res.ok) { seen = null; await guild().collection('whispers').doc(`${uid}_${now}`).set({ uid, text, at: now, did: '' }); }
  return res;
}

// For a home's own page (/house): is its bud in, what is it doing, who is round visiting, and what the home has become.
export async function homeLife(owner, now = Date.now()) {
  const got = await loadIsland(), mine = got && got.cast.find((c) => c.id === owner); if (!mine) return null;
  const a = mine.a, asleep = hourET(now) < 8;
  return { in: asleep || a.at === R.homeOf(owner), asleep, at: R.isHome(a.at) ? 'home' : a.at, doing: a.doing || '', guests: asleep ? [] : got.cast.filter((c) => c.id !== owner && c.a.at === R.homeOf(owner)).map((c) => c.id), shape: a.home.shape, step: a.home.step };
}

// Is the island healthy? Everything a person needs to see where it is stuck, in plain facts (no secrets): for
// /api/world?island=status. I (Claude) can't see the live site, so this is how its state gets read back.
export async function islandStatus(now = Date.now()) {
  const g = guild(), [w, sheets, buds, people, orch] = await Promise.all([worldRef().get(), g.collection('sheets').get(), g.collection('buds').select('trueName').limit(200).get(), meta('agentPeople').get(), g.collection('orchestra').get()]);
  const world = w.exists ? w.data() : null, ago = (t) => (t ? `${Math.round((now - t) / 60e3)} min ago` : 'never'), ch = adminChannel(), props = orch.docs.map((d) => d.data()), run = world && world.run, month = new Date(now).toISOString().slice(0, 7);
  const list = (people.exists && people.get('people')) || [];
  return {
    now: new Date(now).toISOString(), hourEastern: hourET(now),
    run: run ? { id: run.id, kind: run.kind, startsOn: run.day0, day: world.day || 0, ofDays: run.days, ended: run.ended ? ago(run.ended) : false, endedBy: run.endedBy || null, endAsked: world.endAsked ? world.endAsked.by : null, notYetOpen: dayKey(now) < run.day0,
      costSoFarUsd: run.bill0 && world.bill && run.bill0.month === world.bill.month ? Math.round((world.bill.usd - run.bill0.usd) * 100) / 100 : null } : 'no run has been started: the island is waiting',
    turns: world ? { number: world.turn, lastTried: ago(world.lastTurnAt), lastFinished: ago(world.doneAt),
      // (a call is cut off at 150 seconds: these say how near the island runs to that)
      lastCall: world.lastCall ? `${world.lastCall.what}: ${world.lastCall.secs}s` : null, slowestToday: world.slowest && world.slowest.day === dayKey(now) ? `${world.slowest.what}: ${world.slowest.secs}s (turn ${world.slowest.turn})` : null, lastRun: world.lastRun ? { ...world.lastRun, at: ago(world.lastRun.at) } : null, paused: world.paused ? `by ${world.paused.by}, ${ago(world.paused.at)}` : false, dayRecord: world.told ? { day: world.told.d, tries: world.told.tries, done: world.told.done, title: world.orcRan && world.orcRan.day === world.told.d ? world.orcRan.recap : null, error: world.orcError ? { ...world.orcError, at: ago(world.orcError.at) } : null } : null, asleepUntil8am: hourET(now) < 8, lastBudError: world.turnError ? { ...world.turnError, at: ago(world.turnError.at) } : null } : 'the island has never taken a turn',
    buds: { made: buds.docs.length, withCharacterSheet: sheets.docs.length, onTheIsland: list.length, blank: list.filter((p) => p.group === 'blank').length, sheetsWrittenByMember: list.filter((p) => p.group === 'member').length, sheetsStillAGuess: list.filter((p) => p.group === 'draft').length },
    bill: world ? { ...world.bill, capUsd: budgetCap(), spent: world.bill.month === month && world.bill.usd >= budgetCap(), today: world.spend && world.spend.day === dayKey(now) ? world.spend : { day: dayKey(now), usd: 0, calls: 0 }, dayCeilingUsd: DAY_CAP_USD } : null,
    // the private channel: is it set, and did the message with the buttons get there
    privateChannel: { variableSeen: !!ch, endsWith: ch ? ch.slice(-4) : null, looksLikeAnId: /^\d{17,20}$/.test(ch),
      buttonsMessage: !ch ? 'no channel is set, so there is nowhere to post the start buttons' : !world || !world.control ? 'not posted yet (it is posted within a minute of the island finding nothing running)' : world.control.error ? `could not be posted (${ago(world.control.at)}): ${world.control.error}` : world.control.messageId ? `posted (${ago(world.control.at)}): ${world.control.for === 'ready' ? 'the start buttons' : String(world.control.for).startsWith('live-') ? 'the message under what is going, with Pause and End it now' : 'that it is over'}` : 'not posted yet' },
    orchestrator: { channelVariableSeen: !!ch, channelEndsWith: ch ? ch.slice(-4) : null, channelLooksLikeAnId: /^\d{17,20}$/.test(ch), helloDelivered: !!world && world.orcChannel === ch && !!ch, switchedOff: !!world && world.orc === false,
      proposals: { waiting: props.filter((p) => p.status === 'pending').length, approved: props.filter((p) => p.status === 'approved').length, applied: props.filter((p) => p.status === 'applied').length, rejected: props.filter((p) => p.status === 'rejected').length } },
    counts: world ? world.counts || {} : null, poll: world ? world.poll || null : null,
  };
}

// What have the buds actually been doing? Read back from the turn-by-turn record (islandLog), the sheets and the
// whisper log: for /api/world?island=summary. It only reads; nothing is changed. Pass a run's id to look at that run
// alone ('before' for the island as it was before the terrarium); with none, the whole record is counted.
// Which record: a run's id (the status page shows it); 'now' (the default) for the run that is going or last went;
// 'before' for the island before the terrarium; 'all' for everything. day: one island day of that run only (a full
// run is thousands of turns, and reading them all at once is slow and uses up the database's daily allowance).
export async function islandSummary(runId = 'now', day = null) {
  const g = guild(), w = await worldRef().get(), nowRun = w.exists && w.get('run') ? w.get('run').id : null;
  if (!runId || runId === 'now') runId = nowRun || 'before';
  const one = runId !== 'all' && runId !== 'before', dayN = one && Number.isInteger(day) && day >= 1 ? day : null;
  // (only the turns asked for are read: a run's turns are found by the run they are marked with)
  const q = one ? (dayN ? g.collection('islandLog').where('run', '==', runId).where('day', '==', dayN) : g.collection('islandLog').where('run', '==', runId)) : g.collection('islandLog');
  const [logs, sheets, buds, whispers] = await Promise.all([q.get(), g.collection('sheets').get(), g.collection('buds').select('trueName', 'nickname').limit(200).get(), g.collection('whispers').get()]);
  const turns = logs.docs.map((d) => d.data()).filter((t) => Array.isArray(t.acts) && (runId === 'all' || (runId === 'before' ? !t.run : t.run === runId && (!dayN || t.day === dayN)))).sort((a, b) => a.at - b.at);
  const names = buds.docs.map((d) => String(d.get('nickname') || d.get('trueName') || '').slice(0, 24)).filter(Boolean).sort((a, b) => b.length - a.length);
  const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; }, top = (o, n) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n));
  const pct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '0%'), pair = (a, b) => [a, b].sort().join(' & ');
  const blank = (text) => names.reduce((t, n) => t.split(n).join('X'), String(text || '')).replace(/\d+/g, 'N').slice(0, 80);
  const kinds = {}, failed = {}, reasons = {}, talkPairs = {}, giftPairs = {}, gathered = {}, givenWhat = {}, perBud = {}, perDay = {}, perGroup = {}, perOrder = {}, happened = {};
  const part = (o, k) => o[k] || (o[k] = { buds: new Set(), acts: 0, failed: 0, kinds: {} });
  let total = 0, lines = 0, missed = 0;
  const budOf = (n) => perBud[n] || (perBud[n] = { acts: 0, kinds: {}, lines: 0, failed: 0, talkedWith: {}, gaveTo: {}, gotFrom: {} });
  for (const t of turns) {
    const day = dayKey(t.at), pd = perDay[day] || (perDay[day] = { turns: 0, quickTurns: 0, acts: 0, talks: 0, gifts: 0, trades: 0 });
    pd.turns++; if (t.watched) pd.quickTurns++;
    for (const a of t.acts) {
      const kind = a.do || 'nothing', b = budOf(a.name);
      total++; pd.acts++; bump(kinds, kind); b.acts++; bump(b.kinds, kind);
      // the comparison the run is for: blank buds, buds whose sheet their member wrote, buds whose sheet is the AI's guess; and which tools a bud reads first
      for (const p2 of [a.group ? part(perGroup, a.group) : null, a.order ? part(perOrder, a.order) : null]) if (p2) { p2.buds.add(a.who || a.name); p2.acts++; bump(p2.kinds, kind); if (a.ok === false) p2.failed++; }
      if (a.say) { lines++; b.lines++; }
      if (a.ok === false) { missed++; b.failed++; bump(failed, kind); bump(reasons, blank(a.text)); continue; }
      let m;
      if ((m = /^talked with (.+)$/.exec(a.text))) { pd.talks++; bump(talkPairs, pair(a.name, m[1])); bump(b.talkedWith, m[1]); bump(budOf(m[1]).talkedWith, a.name); }
      else if ((m = /^gave (.+) (\d+) (\w+)$/.exec(a.text))) { pd.gifts++; bump(giftPairs, `${a.name} → ${m[1]}`); bump(givenWhat, m[3], Number(m[2])); bump(b.gaveTo, m[1]); bump(budOf(m[1]).gotFrom, a.name); }
      else if ((m = /^gathered (\d+) (\w+)/.exec(a.text))) bump(gathered, m[2], Number(m[1]));
      else if (/^(traded|swapped) with /.test(a.text)) pd.trades++;
    }
    for (const e of t.events || []) if (e && e.k) bump(happened, e.k);   // (everything the island recorded as having happened: loans, promises, buildings, votes...)
  }
  const world = w.exists ? w.data() : null, nDays = Object.keys(perDay).length || 1;
  const parts = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, `${x.buds.size} buds, ${x.acts} choices: ${Object.entries(x.kinds).sort((p2, q2) => q2[1] - p2[1]).slice(0, 8).map(([kk, c]) => `${kk} ${pct(c, x.acts)}`).join(', ')}; ${pct(x.failed, x.acts)} did not work`]));
  const srcs = {}, modes = {}; for (const d of sheets.docs) { bump(srcs, d.get('source') || 'unknown'); bump(modes, d.get('mode') || 'unknown'); }
  return {
    record: { run: runId === 'all' ? 'everything' : runId, ...(dayN ? { day: dayN } : {}), turns: turns.length, from: turns.length ? new Date(turns[0].at).toISOString() : null, to: turns.length ? new Date(turns.at(-1).at).toISOString() : null, days: nDays, choices: total },
    whatTheyChose: Object.fromEntries(Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, `${n} (${pct(n, total)})`])),
    didNotWork: { share: pct(missed, total), byKind: top(failed, 8), commonReasons: top(reasons, 10) },
    whatHappened: top(happened, 40),
    byGroup: parts(perGroup), byToolsReadFirst: parts(perOrder),
    talking: { talks: Object.values(talkPairs).reduce((x, y) => x + y, 0), choicesWithALineSaid: `${lines} (${pct(lines, total)})`, pairsThatTalked: Object.keys(talkPairs).length, mostTalkative: top(talkPairs, 12), neverInATalk: Object.entries(perBud).filter(([, b]) => !Object.keys(b.talkedWith).length).map(([n]) => n) },
    giving: { gifts: Object.values(giftPairs).reduce((x, y) => x + y, 0), what: givenWhat, most: top(giftPairs, 12) },
    gatheredInAll: gathered, gatheredPerDay: Object.fromEntries(Object.entries(gathered).map(([k, n]) => [k, Math.round((n / nDays) * 10) / 10])),
    byDay: Object.fromEntries(Object.entries(perDay).map(([d, x]) => [d, `${x.turns} turns (${x.quickTurns} quick), ${x.acts} choices, ${x.talks} talks, ${x.gifts} gifts, ${x.trades} trades`])),
    byBud: Object.fromEntries(Object.entries(perBud).sort((a, b) => b[1].acts - a[1].acts).map(([n, b]) => [n, `${b.acts} choices: ${Object.entries(b.kinds).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([k, c]) => `${k} ${pct(c, b.acts)}`).join(', ')}; said a line ${b.lines} times; ${pct(b.failed, b.acts)} did not work; talked with ${Object.keys(b.talkedWith).length} buds; gave to ${Object.keys(b.gaveTo).length}, was given to by ${Object.keys(b.gotFrom).length}`])),
    sheets: { total: sheets.docs.length, writtenBy: srcs, kind: modes, stillAGuess: sheets.docs.filter((d) => d.get('provisional')).length },
    whispers: { sent: whispers.docs.length, followedByAnAct: whispers.docs.filter((d) => d.get('did')).length },
    islandNow: world ? { run: world.run ? `${world.run.kind} from ${world.run.day0}, day ${world.day || 0}` : 'no run yet', turn: world.turn, counts: world.counts || {}, laws: ((world.charter || {}).laws || []).map((l) => l.text), groups: (world.groups || []).map((g2) => `${g2.name} (${g2.members.length})`) } : null,
  };
}
