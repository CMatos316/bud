// Keeping an eye on the island during a run, for the person looking after it. Everything here goes to the private
// channel (ISLAND_ADMIN_CHANNEL_ID, the same one the orchestrator uses) and nowhere else.
//
// 1. Starting, pausing and ending. Nothing moves until a run is started: the channel gets one message with two
//    buttons, a rehearsal (a single day, put away afterwards) and the run itself (which asks once more before it puts
//    the island away). While one is going, the same message carries Pause and End it now. A press is only written
//    down here; the island takes it up on its next turn, so nothing a turn is in the middle of is lost.
// 2. Wellbeing. Buds are allowed hard days. When one has called its own mood low for a whole day, or has spent a whole
//    day without company, or two have been cold toward each other for two days, the channel gets a notice. A notice
//    is passive: it asks for nothing, nobody is pinged, and if nobody presses anything, nothing happens and it is not
//    sent again; the same message is quietly updated if the trouble carries on or passes. With it come one to three
//    mild things the orchestrator would try, as buttons, for when the person would rather step in. Whatever is
//    chosen reaches the island on the next turn and is written down as an intervention, so the charts can mark it.
// 3. Plain alerts: spending near a limit, turns stopped or not finishing, buds not answering.
//
// Nothing here is ever shown to the buds, apart from what an intervention itself says to them.
import { db } from './firebase.js';
import { GUILD_ID, SITE_URL, discordApi, sendDm, row, linkButton } from './discord.js';
import { callClaudeUsage } from './ai.js';
import { adminChannel } from './orchestrator.js';
import { startRun } from './run.js';
import { dayKey } from '../js/away.js';
import { DAY_MIN, remember, warmWord, tidy, isBlank, sheetText } from './rules.js';

export const WELL = { low: DAY_MIN, alone: DAY_MIN, feud: 2 * DAY_MIN };   // one day low, one day alone, two days of a feud
const NEW_PER_TURN = 2;
const guild = () => db().collection('guilds').doc(GUILD_ID), asksRef = () => guild().collection('meta').doc('agentAsks'), worldRef = () => guild().collection('meta').doc('agentWorld');
let sayError = '';   // why the last message could not be posted, for the status page
const say = async (body) => { const ch = adminChannel(); if (!ch) return null; try { const m = await discordApi(`/channels/${ch}/messages`, { method: 'POST', body: { allowed_mentions: { parse: [] }, ...body } }); sayError = ''; return m; } catch (err) { console.error('could not post to the private channel:', err.message); sayError = String(err.message).slice(0, 300); return null; } };
const edit = async (id, body) => { const ch = adminChannel(); if (!ch || !id) return null; try { return await discordApi(`/channels/${ch}/messages/${id}`, { method: 'PATCH', body: { allowed_mentions: { parse: [] }, ...body } }); } catch (err) { console.error('could not update a message in the private channel:', err.message); return null; } };
const btn = (label, id, style = 2) => ({ type: 2, style, label: String(label).slice(0, 78), custom_id: id });
const buttons = (...list) => (list.length ? [{ type: 1, components: list }] : []);
const span = (min) => { const d = min / DAY_MIN; return d >= 1.9 ? `${Math.round(d)} days` : d >= 0.95 ? 'a day' : `${Math.max(1, Math.round(min / 60))} hours`; };

/* ---------- 1. starting, pausing and ending a run ---------- */
const READY = `**The terrarium is ready.** Nothing moves on the island until it is started.
• **A rehearsal** starts straight away, on the real rules with the real models, to catch anything broken. End it with the button under it when you have seen enough; left alone, its turns stop at midnight Eastern and it is closed at 8 the next morning. Either way it closes the way a day of the run does: each bud reads its day back, and the day is written down for the island page. It is put away when the next thing is started.
• **The run** puts the island as it is away (kept whole, not deleted) and starts every bud from the same place: the same tent, the same things, nothing remembered. Day 1 begins at 8am Eastern (tomorrow’s, if today is already under way). It lasts seven days and then stops by itself.`;
const startButtons = () => buttons(btn('Start a rehearsal', 'run:rehearsal', 1), btn('Start the run', 'run:start', 3));
const liveButtons = () => buttons(btn('Pause', 'run:pause'), btn('End it now', 'run:end', 4));
const pausedButtons = () => buttons(btn('Resume', 'run:resume', 3), btn('End it now', 'run:end', 4));
const liveKey = (run) => `live-${run.id}-${run.startedAt}`;
const what = (run) => (run.kind === 'rehearsal' ? 'rehearsal' : 'run');
// what the message under a run that is going says, whoever pressed what
function liveHead(run) {
  const who = run.by || 'someone';
  return run.kind === 'rehearsal'
    ? `✅ **A rehearsal is going**, started by ${who}. Left alone, its turns stop at midnight Eastern and it is closed at 8 the next morning.\n**End it now** closes it straight away, the way a day of the run closes: each bud reads its day back, the day is written down for the island page, and the start buttons come back here. **Pause** stops every turn until Resume is pressed.`
    : `✅ **The run is going**, started by ${who}. Day 1 is ${run.day0}, from 8am Eastern, and it stops by itself after day ${run.days}.\n**Pause** stops every turn until Resume is pressed; days spent paused are not counted. **End it now** closes the run for good (it asks once more first).`;
}
const pausedLine = (p) => `⏸️ **Paused** by ${p.by || 'someone'}. Nothing moves until Resume is pressed.`;
// Called when a turn finds nothing running: says so once in the private channel, with the buttons.
export async function controlTick(world, now = Date.now()) {
  if (!adminChannel()) return null;
  const run = world.run, state = !run ? 'ready' : run.ended ? `over-${run.id}-${run.startedAt}` : null;
  if (!state || (world.control && world.control.for === state)) return null;
  if (world.control && world.control.failed === state && now - (world.control.at || 0) < 10 * 60e3) return null;   // (it could not be posted a moment ago: tried again every ten minutes, not every minute)
  const turns = `${world.turn || 0} turn${world.turn === 1 ? '' : 's'}`, by = run && run.endedBy ? `, ended on day ${run.endedOn || world.day || 0} by ${run.endedBy}` : '';
  // what it cost: how far the month's bill has moved since it started (if the month has not turned in between)
  const spent = run && run.bill0 && world.bill && run.bill0.month === world.bill.month ? Math.max(0, Number(world.bill.usd || 0) - Number(run.bill0.usd || 0)) : null;
  const cost = spent != null ? `it cost $${spent.toFixed(2)} (this month’s bill stands at $${Number(world.bill.usd || 0).toFixed(2)})` : `this month’s bill stands at $${Number(world.bill?.usd || 0).toFixed(2)}`;
  const told = run && world.orcRan && world.orcRan.day === world.day && world.orcRan.recap ? ` Its last day is written down on the island page (tap the day at the top): “${world.orcRan.recap}”.` : run && (world.day || 0) >= 1 && !run.calledOff ? ' Its last day could not be written down for the island page.' : '';
  let content, again = true;
  if (!run) content = READY;
  else if (run.calledOff) content = `**The run was called off by ${run.endedBy || 'someone'} before its first day.** What was put away when it was started stays put away.\n\n${READY}`;
  else if (run.kind === 'rehearsal') content = `**The rehearsal is over**${by}. It took ${turns}; ${cost}.${told} It is put away when the next one, or the run, is started.\n\n${READY}`;
  else if (run.endedBy) content = `**The run is over**${by}. It took ${turns}; ${cost}.${told} Everything is kept.\n\n${READY}`;
  else { again = false; content = `**The run is over.** ${world.day || run.days} days, ${turns}; ${cost}.${told} Everything is kept. The island is waiting, and nothing more happens until you decide what comes next.`; }
  const msg = await say({ content: content.slice(0, 1990), components: again ? startButtons() : [] });
  // (a merge keeps the fields of `control` it is not given, so each one is written every time)
  if (!msg) { await worldRef().set({ control: { for: world.control ? world.control.for || null : null, messageId: world.control ? world.control.messageId || null : null, failed: state, error: sayError || 'the message could not be posted', at: now } }, { merge: true }); return null; }
  await worldRef().set({ control: { for: state, messageId: msg.id, at: now, failed: null, error: null } }, { merge: true });
  return state;
}
// A run is going and the channel has no message for it with the buttons (it was started some other way, or the
// channel was set up later): post one. Changes world.control; the turn saves it.
export async function liveControl(world, now = Date.now()) {
  const run = world.run; if (!adminChannel() || !run || run.ended || (world.control && world.control.for === liveKey(run))) return false;
  const msg = await say({ content: world.paused ? `${liveHead(run)}\n\n${pausedLine(world.paused)}` : liveHead(run), components: world.paused ? pausedButtons() : liveButtons() }); if (!msg) return false;
  world.control = { for: liveKey(run), messageId: msg.id, at: now, failed: null, error: null }; await worldRef().set({ control: world.control }, { merge: true });
  return true;
}
// The island has taken up a press, or the run has ended: the message under the run says how things now stand.
export async function controlNote(world, line, { over = false } = {}) {
  const run = world.run, c = world.control; if (!run || !c || c.for !== liveKey(run) || !c.messageId) return null;
  return edit(c.messageId, { content: `${over ? `☑️ **The ${what(run)} started by ${run.by || 'someone'} is over.**` : liveHead(run)}${line ? `\n\n${line}` : ''}`.slice(0, 1990), components: over ? [] : world.paused ? pausedButtons() : liveButtons() });
}
const askRun = (verb, who, now) => asksRef().set({ run: { verb, by: who, at: now } }, { merge: true });
// A press on one of those buttons (api/discord.js). Returns what the message should now say. messageId: the message
// the button is on, which becomes the message under the run.
export async function runButton(verb, by, now = Date.now(), messageId = null) {
  const who = by && by.name ? by.name : 'someone';
  if (verb === 'start') return { content: `${READY}\n\n**Start the run?** This puts away what is on the island now and starts every bud from zero. It cannot be half done.`, components: buttons(btn('Yes, start the run', 'run:confirm', 4), btn('Not yet', 'run:cancel')) };
  if (verb === 'cancel') return { content: READY, components: startButtons() };
  if (verb === 'rehearsal' || verb === 'confirm') {
    const r = await startRun({ kind: verb === 'confirm' ? 'run' : 'rehearsal', now, by: who, messageId });
    if (r.error) return { content: `${READY}\n\n⚠️ Not started: ${r.error}.`, components: startButtons() };
    const kept = r.archive && r.archive.label ? `\nWhat was on the island before is kept under “${r.archive.label}”.` : '';
    return { content: `${liveHead(r.run)}${r.kind === 'rehearsal' ? '\nThe first turn comes within two minutes.' : ''}${kept}`, components: liveButtons() };
  }
  // the buttons under a run that is going
  const snap = await worldRef().get(), world = snap.exists ? snap.data() : null, run = world && world.run;
  if (!run || run.ended) return { content: `☑️ That ${run ? what(run) : 'run'} is over.`, components: [] };
  const head = liveHead(run), early = dayKey(now) < run.day0;
  if (verb === 'pause') { await askRun('pause', who, now); return { content: `${head}\n\n⏸️ **Pause asked by ${who}.** ${early ? `It will not begin on ${run.day0} until Resume is pressed.` : 'The island stops within two minutes (a turn already under way finishes first), and stays stopped until Resume is pressed.'}`, components: pausedButtons() }; }
  if (verb === 'resume') { await askRun('resume', who, now); return { content: `${head}\n\n▶️ **Resumed by ${who}.** ${early ? `It begins at 8am Eastern on ${run.day0}.` : 'The next turn comes within two minutes.'}`, components: liveButtons() }; }
  if (verb === 'endno') return { content: world.paused ? `${head}\n\n${pausedLine(world.paused)}` : head, components: world.paused ? pausedButtons() : liveButtons() };
  if (verb === 'end' && run.kind === 'run') return { content: `${head}\n\n**End the run for good?** It cannot be picked up again where it stopped. Everything so far is kept.`, components: buttons(btn('Yes, end the run', 'run:endyes', 4), btn('Not yet', 'run:endno')) };
  if (verb === 'end' || verb === 'endyes') {
    // a run that has not reached its first day has nothing to close, and no turn can be under way: it is called off here
    if (early) {
      const off = await db().runTransaction(async (tx) => { const s = await tx.get(worldRef()), w = s.exists ? s.data() : null; if (!w || !w.run || w.run.ended || w.run.startedAt !== run.startedAt) return false; tx.set(worldRef(), { run: { ...w.run, ended: now, endedBy: who, calledOff: true }, paused: null }, { merge: true }); return true; });
      return { content: off ? `☑️ **The run was called off by ${who}** before its first day. What was put away when it was started stays put away. A new message with the start buttons arrives here within two minutes.` : '☑️ That run is over.', components: [] };
    }
    await askRun('end', who, now);
    return { content: `${head}\n\n⏹️ **Ending, asked by ${who}.** Over the next few minutes each bud reads its day back and the day is written down for the island page; then it is over, and a new message arrives here.`, components: [] };
  }
  return { error: 'that button is from an older message' };
}

/* ---------- 2. wellbeing ---------- */
// What is the matter right now, from what the buds themselves have said and done. Pure.
export function troubles(world, cast) {
  const out = [], clock = world.clock || 0;
  for (const c of cast) {
    const a = c.a;
    if (a.lowSince != null && a.mood && clock - a.lowSince >= WELL.low) out.push({ key: `low_${c.id}`, kind: 'low', who: [c.id], since: a.lowSince, title: `${c.name} has been low for ${span(clock - a.lowSince)}`, text: `${c.name} has called its own mood low for ${span(clock - a.lowSince)}. Just now: ${a.mood.word} (“${a.mood.why}”).` });
    if (clock >= WELL.alone && clock - (a.lastCompany || 0) >= WELL.alone) out.push({ key: `alone_${c.id}`, kind: 'alone', who: [c.id], since: a.lastCompany || 0, title: `${c.name} has been on its own for ${span(clock - (a.lastCompany || 0))}`, text: `${c.name} has not spent time with another bud for ${span(clock - (a.lastCompany || 0))}.${a.mood ? ` Its mood, in its own word: ${a.mood.word} (“${a.mood.why}”).` : ''}` });
  }
  for (let i = 0; i < cast.length; i++) for (let j = i + 1; j < cast.length; j++) {
    const x = cast[i], y = cast[j], bx = (x.a.bonds || {})[y.id], by = (y.a.bonds || {})[x.id];
    if (!bx || !by || bx.cold == null || by.cold == null) continue;
    const since = Math.max(bx.cold, by.cold); if (clock - since < WELL.feud) continue;
    out.push({ key: `feud_${x.id}_${y.id}`, kind: 'feud', who: [x.id, y.id], since, title: `${x.name} and ${y.name} have been cold toward each other for ${span(clock - since)}`, text: `${x.name} feels ${warmWord(bx.warm)} toward ${y.name}${bx.why ? ` (“${bx.why}”)` : ''}, and ${y.name} feels ${warmWord(by.warm)} toward ${x.name}${by.why ? ` (“${by.why}”)` : ''}. It has been so for ${span(clock - since)}.` });
  }
  return out;
}
// the bud this one is warmest with (counting both directions), if any: who would be told
function confidant(cast, id) {
  const me = cast.find((c) => c.id === id); if (!me) return null; let best = null, top = 0;
  for (const o of cast) { if (o.id === id) continue; const w = ((me.a.bonds || {})[o.id]?.warm || 0) + ((o.a.bonds || {})[id]?.warm || 0); if (w > top) { top = w; best = o; } }
  return best;
}
const MENU = { friend: 'Let a friend know', gather: 'A get-together in the square', whisper: 'Ask its person to whisper' };
// which of the mild things are possible for this trouble
export function possible(t, cast) {
  const mine = t.who.map((id) => cast.find((c) => c.id === id)).filter(Boolean), out = [];
  if (t.kind !== 'feud' && confidant(cast, t.who[0])) out.push('friend');
  out.push('gather');
  if (mine.some((c) => !isBlank(c.sheet))) out.push('whisper');
  return out;
}
const ADVISE_TOOL = {
  name: 'advise', description: 'For the person looking after the island: what happened, and what could be tried.',
  input_schema: { type: 'object', properties: {
    what: { type: 'string', description: 'What happened, plainly, in two or three sentences, under 320 characters. Only what is in the record. No blame, and no telling the person what they should feel.' },
    options: { type: 'array', description: 'One to three things from the menu that could be tried, mildest first.', items: { type: 'object', properties: { id: { type: 'string', enum: Object.keys(MENU) }, why: { type: 'string', description: 'Why this might help here, under 110 characters.' } }, required: ['id', 'why'] } },
    wait: { type: 'string', description: 'What might make this pass by itself, if anything in the record suggests it, under 140 characters.' },
  }, required: ['what', 'options'] },
};
export function advisePrompt(t, world, cast, menu) {
  const byId = new Map(cast.map((c) => [c.id, c])), tell = (c) => { const a = c.a;
    const bonds = Object.entries(a.bonds || {}).filter(([id]) => byId.get(id)).sort((p, q) => (q[1].last || 0) - (p[1].last || 0)).slice(0, 6).map(([id, b]) => `${byId.get(id).name}: feels ${warmWord(b.warm)}${b.why ? ` (“${b.why}”)` : ''}${b.moments.length ? `; lately: ${b.moments.slice(-2).map((m) => m.t).join(' | ')}` : ''}`);
    return [`${sheetText(c.name, c.sheet)}`, a.mood ? `Mood now, in its own word: ${a.mood.word} (“${a.mood.why}”).` : '', a.want ? `Has wanted: ${a.want}${a.wantHow ? ` (${a.wantHow})` : ''}.` : '', (a.days || []).length ? `Earlier days, in its own words: ${a.days.slice(-3).map((d) => `day ${d.d}: ${d.text}`).join(' / ')}` : '', a.day ? `Today so far, in its own words: ${a.day}` : '', bonds.length ? `With others:\n- ${bonds.join('\n- ')}` : 'It has had little to do with anyone.', `The last things that happened to it:\n${(a.memory || []).slice(-10).map((m) => `- ${m.text}`).join('\n') || '- nothing'}`].filter(Boolean).join('\n'); };
  const system = `You are helping the person who looks after a small island where little creatures called buds live their own lives. Each bud decides everything for itself. Buds are never in danger, and they are allowed hard days: a hard day is part of a life, and nothing has to be done about it. The person has asked to be told when a hard patch goes on for a long time, and to be offered a few mild things they could choose to do.
Say plainly what happened, from the record only. Then offer one to three things from this menu, mildest first:
${menu.map((k) => `- ${k}: ${k === 'friend' ? 'a bud it is warm with is told that it has seemed low. Told only: what that bud does about it is its own business.' : k === 'gather' ? 'every bud is told there will be a fire and music in the square this evening. Nobody is told to go.' : 'the bud’s own person is asked whether they want to whisper to it. A whisper is one line the bud may or may not follow.'}`).join('\n')}
Never suggest changing the island’s rules, giving a bud anything, or telling a bud what to do. Answer by calling the advise tool.`;
  const user = `Day ${world.day || 1} on the island.\n${t.text}\n\n${t.who.map((id) => byId.get(id)).filter(Boolean).map(tell).join('\n\n---\n\n')}`;
  return { system, user };
}
function noticeText(t, adv, world, menu) {
  const opts = (adv?.options || []).filter((o) => menu.includes(o.id));
  return [`**Heads up (day ${world.day || 1}): ${t.title}**`, tidy(adv?.what, 340) || t.text,
    'Nothing has been done, and nothing has to be: hard days are part of a life. This is only so you know. It will not be sent again; this message updates quietly if it carries on or passes.',
    opts.length ? `If you would rather step in, this is what the orchestrator would try, mildest first:\n${opts.map((o, i) => `${i + 1}. **${MENU[o.id]}**: ${tidy(o.why, 120)}`).join('\n')}` : '',
    adv?.wait ? `It may pass by itself: ${tidy(adv.wait, 150)}` : ''].filter(Boolean).join('\n\n').slice(0, 1900);
}
// Each turn: raise what is new (once), quietly update what carries on (once a day), and close what has passed.
// charge(model, usage) adds the orchestrator's calls to the island's bill. room(): how many milliseconds this call
// still has; a new notice needs the orchestrator's advice first, so with little time left it waits for the next turn.
// Returns events for the record.
const ADVISE_MS = 30e3;
export async function wellTick(world, cast, now, { model, charge, room = null } = {}) {
  const N = world.notices || (world.notices = {}), found = troubles(world, cast), live = new Set(found.map((t) => t.key)), events = []; let fresh = 0;
  for (const k of Object.keys(N)) if (N[k].state === 'passed' && (world.clock || 0) - (N[k].passedAt || 0) > DAY_MIN) delete N[k];   // (so it can be raised afresh if it comes back much later)
  for (const t of found) {
    const n = N[t.key];
    if (!n && fresh < NEW_PER_TURN && (!room || room() > ADVISE_MS + 10e3)) {
      fresh++; const menu = possible(t, cast); let adv = null;
      try { const p = advisePrompt(t, world, cast, menu), r = await callClaudeUsage({ model, system: p.system, messages: [{ role: 'user', content: p.user }], tool: ADVISE_TOOL, maxTokens: 500, timeoutMs: ADVISE_MS }); if (charge) charge(model, r.usage); adv = r.input || null; }
      catch (err) { if (err.code === 'no-key') throw err; console.error('wellbeing advice failed:', err.message); }
      const opts = [...new Set((adv?.options || []).map((o) => o.id).filter((id) => menu.includes(id)))].slice(0, 3), text = noticeText(t, adv, world, menu);
      const msg = await say({ content: text, components: buttons(...opts.map((id) => btn(MENU[id], `well:${t.key}:${id}`))) });
      N[t.key] = { key: t.key, kind: t.kind, who: t.who, since: t.since, raisedDay: world.day || 1, lastDay: world.day || 1, messageId: msg ? msg.id : null, options: opts, text, title: t.title, state: 'open' };
      events.push({ k: 'notice', t: world.turn, who: t.who[0], with: t.who[1] || null, kind: t.kind });
    } else if (n && n.state === 'passed') { n.state = 'open'; n.lastDay = world.day || 1; await edit(n.messageId, { content: `${n.text}\n\n*It has come back (day ${world.day || 1}).*` }); }
    else if (n && n.state === 'open' && n.lastDay !== (world.day || 1)) { n.lastDay = world.day || 1; await edit(n.messageId, { content: `${n.text}\n\n*Still so on day ${world.day || 1}: ${t.title.replace(/^./, (c) => c.toLowerCase())}.*${n.did ? ` *(${n.did.label}, chosen by ${n.did.by} on day ${n.did.day}.)*` : ''}` }); }
  }
  for (const n of Object.values(N)) if (n.state === 'open' && !live.has(n.key)) {
    n.state = 'passed'; n.passedAt = world.clock || 0;
    await edit(n.messageId, { content: `${n.text}\n\n*This has passed${n.did ? ` (after: ${n.did.label}, chosen by ${n.did.by})` : ' by itself'}, on day ${world.day || 1}.*`, components: [] });
    events.push({ k: 'noticeover', t: world.turn, who: n.who[0], with: n.who[1] || null, kind: n.kind, helped: !!n.did });
  }
  return events;
}

/* ---------- interventions: a person chose to step in ---------- */
// A press on a notice's button (api/discord.js). It is only written down here; the island takes it up on its next turn.
export async function chooseHelp(key, option, by, now = Date.now()) {
  if (!MENU[option]) return { error: 'that button is from an older message' };
  const who = by && by.name ? by.name : 'someone';
  await db().runTransaction(async (tx) => { const s = await tx.get(asksRef()), well = (s.exists && s.get('well')) || []; tx.set(asksRef(), { well: [...well.filter((x) => x.key !== key), { key, option, by: who, at: now }].slice(-20) }, { merge: true }); });
  return { ok: true, line: `➡️ **${MENU[option]}**, chosen by ${who}. It reaches the island on its next turn, and is written down as an intervention.` };
}
// Each turn: what people chose since the last one. Changes cast and world; returns events for the record.
export async function applyHelp(world, cast, now, asks) {
  const well = (asks && asks.well) || [], events = []; if (!well.length) return events;
  const byId = new Map(cast.map((c) => [c.id, c])), N = world.notices || {};
  for (const x of well) {
    const n = N[x.key]; if (!n || n.state !== 'open' || n.did) continue;
    const buds = n.who.map((id) => byId.get(id)).filter(Boolean); let said = '';
    if (x.option === 'friend') { const b = buds[0], f = b && confidant(cast, b.id); if (!f) continue; remember(f.a, world.turn, `You heard that ${b.name} has seemed ${b.a.mood && b.a.mood.word ? b.a.mood.word : 'low'} lately.`); said = `${f.name} was told that ${b.name} has seemed low`; }
    else if (x.option === 'gather') { for (const c of cast) remember(c.a, world.turn, 'There is to be a fire and music in the square this evening.'); said = 'every bud was told there will be a fire and music in the square this evening'; }
    else if (x.option === 'whisper') { const told = []; for (const b of buds) { if (isBlank(b.sheet)) continue; const ok = await sendDm(b.id, { content: `hi, it’s Bud. ${b.name} has been having a hard patch on the island${b.a.mood ? ` (it says it feels ${b.a.mood.word})` : ''}. if you’d like to, you can whisper one line to it from its card. it may or may not listen.`, components: [row(linkButton(`See ${b.name}`, `${SITE_URL}/world`))] }); if (ok) told.push(b.name); } if (!told.length) continue; said = `${told.join(' and ')}’s ${told.length > 1 ? 'people were' : 'person was'} asked whether they want to whisper`; }
    else continue;
    n.did = { option: x.option, label: MENU[x.option], by: x.by, day: world.day || 1, at: now };
    events.push({ k: 'intervention', t: world.turn, who: n.who[0], with: n.who[1] || null, option: x.option, by: x.by, text: said });
    await guild().collection('interventions').doc(`${world.run ? world.run.id : 'island'}-${now}-${n.key}`).set({ run: world.run ? world.run.id : null, day: world.day || 1, turn: world.turn, at: now, notice: n.key, kind: n.kind, who: n.who, option: x.option, by: x.by, what: said });
    await edit(n.messageId, { content: `${n.text}\n\n*Done on day ${world.day || 1}: ${said} (chosen by ${x.by}).*`, components: [] });
  }
  return events;
}
// What the island reads once a turn: whether a proposal was approved or rejected, what help was chosen, and whether
// someone pressed Pause, Resume or End it now ({ verb, by, at }). A pause is taken by itself: whatever else is waiting
// stays where it is until the island moves again.
export async function takeAsks() {
  return db().runTransaction(async (tx) => {
    const s = await tx.get(asksRef()); if (!s.exists) return { orc: false, well: [], run: null };
    const d = s.data(), run = d.run || null;
    if (run && run.verb === 'pause') { tx.set(asksRef(), { run: null }, { merge: true }); return { orc: false, well: [], run }; }
    if (d.orc || (d.well || []).length || run) tx.set(asksRef(), { orc: false, well: [], run: null });
    return { orc: !!d.orc, well: d.well || [], run };
  });
}
// While the island is paused the only thing looked for is a press of Resume or End it now. It is looked at and
// left where it is: the island takes it (takeAsks) only once it is sure to act on it, so a press made at night, or
// before a run's first day, is still there in the morning.
export async function peekRunAsk() {
  const s = await asksRef().get(), run = s.exists ? s.get('run') || null : null;
  return run && (run.verb === 'resume' || run.verb === 'end') ? run : null;
}
export const flagOrc = () => asksRef().set({ orc: true }, { merge: true });

/* ---------- 3. plain alerts ---------- */
// Turns are being tried and are not finishing. A call that is cut off before it can save leaves no trace of itself,
// so this is looked at before the slow part of every turn. Said at most once an hour.
export async function stuckTick(world, now) {
  if (!adminChannel() || !world.doneAt || dayKey(world.doneAt) !== dayKey(now)) return false;
  const mins = (now - world.doneAt) / 60e3, hour = `${dayKey(now)}-${Math.floor(now / 3600e3)}`; if (mins < 20 || (world.alerts && world.alerts.stuck === hour)) return false;
  const msg = await say({ content: `**The island has not finished a turn for ${Math.round(mins)} minutes.** Turns are being tried and are not completing.${world.turnError ? ` The last error from a bud’s call: ${world.turnError.text}` : ''} Pause (under the message for this ${world.run ? what(world.run) : 'run'}) stops the attempts.` }); if (!msg) return false;
  world.alerts = { ...(world.alerts || {}), stuck: hour }; await worldRef().set({ alerts: world.alerts }, { merge: true });
  return true;
}
// Once each: spending at 80% of a limit, a long standstill in waking hours, buds not answering.
export async function alertTick(world, now, { gapMin = 0, cap, dayCap }) {
  if (!adminChannel()) return;
  const A = world.alerts || (world.alerts = {}), today = dayKey(now), once = (k, per = today) => { if (A[k] === per) return false; A[k] = per; return true; };
  const month = Number(world.bill?.usd || 0), day = world.spend && world.spend.day === today ? Number(world.spend.usd || 0) : 0;
  if (cap && month >= cap * 0.8 && once('month80', world.bill.month)) await say({ content: `**Budget:** this month’s spending has reached $${month.toFixed(2)} of the $${cap} cap. Turns stop when the cap is reached.` });
  if (dayCap && day >= dayCap * 0.8 && once('day80')) await say({ content: `**Budget:** today’s spending has reached $${day.toFixed(2)} of the $${dayCap} a day ceiling. Turns stop for the day when it is reached.` });
  if (gapMin > 15 && once('gap', `${today}-${Math.floor(now / 3600e3)}`)) await say({ content: `**The island stood still for ${Math.round(gapMin)} minutes** during the day, and has started again.` });
  const lr = world.lastRun; world.thin = lr && lr.asked >= 4 && lr.answered < lr.asked * 0.7 ? (world.thin || 0) + 1 : 0;
  if (world.thin >= 3 && once('thin', `${today}-${Math.floor(now / 7200e3)}`)) await say({ content: `**Buds are not answering:** on the last three turns fewer than 7 in 10 of the buds that were asked gave an answer.${world.turnError ? ` The last error: ${world.turnError.text}` : ''}` });
}
// the budget has stopped the turns: said once a day
export async function stoppedFor(world, now, why) {
  if (!adminChannel()) return;
  const today = dayKey(now); if (world.alerts && world.alerts.stopped === today) return;
  const msg = await say({ content: `**Turns have stopped:** ${why}.` }); if (msg) await worldRef().set({ alerts: { ...(world.alerts || {}), stopped: today } }, { merge: true });
}
// The turn itself keeps failing (called by api/cron/nudge.js): after five in a row, say so, at most once an hour.
let fails = 0, saidAt = 0;
export async function turnFailed(err, now = Date.now()) { fails++; if (fails >= 5 && now - saidAt > 3600e3) { saidAt = now; await say({ content: `**The island’s turns are failing:** five in a row. The last error: ${String(err && err.message ? err.message : err).slice(0, 300)}` }); } }
export const turnWorked = () => { fails = 0; };
