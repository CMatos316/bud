// Checks for the watch over a run (lib/watch.js) and the orchestrator's new job (lib/orchestrator.js): the start
// buttons, the passive wellbeing notices and what can be chosen from them, the plain alerts, and the daily record.
// Run: FAKE_AI=1 node --import ./tools/royal-server/reg.mjs tools/terra-server/watch_test.mjs
process.env.ISLAND_ADMIN_CHANNEL_ID = 'https://discord.com/channels/9/123456789012345678';
const W = await import('../../lib/watch.js'), O = await import('../../lib/orchestrator.js'), A = await import('../../lib/agents.js'), R = await import('../../lib/rules.js'), AI = await import('../royal-server/fakeai.mjs'), F = await import('../royal-server/fakefire.mjs'), D = await import('../royal-server/fakediscord.mjs');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const G = 'guilds/G', get = (path) => F.store.get(`${G}/${path}`), world = () => get('meta/agentWorld'), CH = '/channels/123456789012345678/messages', T = (iso) => Date.parse(iso);
const posts = () => D.posted.filter((p) => p.path === CH && p.method === 'POST'), edits = () => D.posted.filter((p) => p.method === 'PATCH' && p.path.startsWith(CH + '/')), ids = (m) => (m.body.components || []).flatMap((r) => r.components.map((c) => c.custom_id));
const sheet = (role) => ({ mode: 'both', identity: 'A bud.', values: ['mornings'], wants: '', avoids: '', role, ties: [], provisional: false, source: 'chat' });
for (const [id, name, role] of [['101', 'Mochi', 'baker'], ['102', 'Kyle', 'fisher'], ['103', 'Pip', 'carver']]) { F.store.set(`${G}/buds/${id}`, { trueName: name }); F.store.set(`${G}/sheets/${id}`, sheet(role)); }
F.store.set(`${G}/meta/agentWorld`, { turn: 131, bill: { month: '2026-12', usd: 0.6, calls: 1300 } });

/* ---------- starting ---------- */
const t0 = T('2026-12-08T22:00:00Z');
let r = await A.runTurn({ now: t0 });
ok(!r.ran && r.why === 'waiting to be started' && posts().length === 1 && /The terrarium is ready/.test(posts()[0].body.content) && ids(posts()[0]).join() === 'run:rehearsal,run:start' && world().control.for === 'ready', 'with nothing running, the private channel is told once, with a button for a rehearsal and one for the run');
r = await A.runTurn({ now: t0 + 60e3 }); ok(posts().length === 1, 'and not told again on the next call');
r = await W.runButton('start', { name: 'Cesar' }); ok(/Start the run\?.*puts away what is on the island now/s.test(r.content) && r.components[0].components.map((c) => c.custom_id).join() === 'run:confirm,run:cancel' && !world().run, 'starting the run asks once more before anything is put away');
r = await W.runButton('cancel', { name: 'Cesar' }); ok(/The terrarium is ready/.test(r.content) && r.components[0].components[0].custom_id === 'run:rehearsal' && !world().run, '"not yet" changes nothing');
r = await W.runButton('rehearsal', { name: 'Cesar' }, t0 + 120e3); ok(world().run.kind === 'rehearsal' && world().run.by === 'Cesar' && /A rehearsal was started by Cesar.*kept under “before-terrarium”/s.test(r.content) && r.components.length === 0 && get('archive/before-terrarium').world.turn === 131, 'a rehearsal starts at a press: the island as it was is kept, and the message says so');
AI.queue.push(...Array.from({ length: 7 }, () => ({ do: 'go', where: 'square', why: 'x', mood: 'calm', mood_why: 'x' }))); r = await A.runTurn({ now: t0 + 240e3 }); ok(r.ran && r.buds === 7, 'and the island moves');
const n0 = posts().length; r = await A.runTurn({ now: T('2026-12-09T13:05:00Z') }); r = await A.runTurn({ now: T('2026-12-09T13:06:00Z') }); r = await A.runTurn({ now: T('2026-12-09T13:07:00Z') });
ok(!r.ran && posts().length === n0 + 1 && /The rehearsal is over/.test(posts().at(-1).body.content) && ids(posts().at(-1)).includes('run:start'), 'when the rehearsal is over the channel is told once, and offered the run');
r = await W.runButton('confirm', { name: 'Cesar' }, T('2026-12-09T23:00:00Z')); ok(world().run.kind === 'run' && /The run was started by Cesar.*Day 1 begins at 8am Eastern on 2026-12-10.*stops by itself after day 7/s.test(r.content), 'confirming starts the run: day 1 opens the next morning');
r = await W.runButton('confirm', { name: 'Someone' }, T('2026-12-09T23:01:00Z')); ok(/Not started: the run is already going/.test(r.content) && world().run.by === 'Cesar', 'a second press does not start it over');

/* ---------- what counts as a hard patch (pure) ---------- */
const mk = () => [['m', 'Mochi', sheet('baker')], ['k', 'Kyle', sheet('fisher')], ['p', 'Pip', sheet('carver')], ['t', 'Tib', R.BLANK_SHEET]].map(([id, name, sh]) => R.settleIn({ id, name, sheet: sh, a: R.newAgent() }));
{ const c = mk(), w = R.newWorld(); w.clock = 2000; w.day = 3; for (const x of c) x.a.lastCompany = 1900;
  ok(W.troubles(w, c).length === 0, 'an ordinary day raises nothing');
  c[0].a.mood = { word: 'lonely', why: 'nobody came by' }; c[0].a.lowSince = 1200; ok(W.troubles(w, c).length === 0, 'a low mood for less than a day raises nothing: buds are allowed hard days');
  c[0].a.lowSince = 1000; let t = W.troubles(w, c); ok(t.length === 1 && t[0].key === 'low_m' && /Mochi has been low for a day/.test(t[0].title) && /lonely \(“nobody came by”\)/.test(t[0].text), 'a bud that has called its own mood low for a whole day is noticed, in its own words');
  c[3].a.lastCompany = 900; t = W.troubles(w, c); ok(t.some((x) => x.key === 'alone_t' && /Tib has been on its own for a day/.test(x.title)), 'so is a bud that has spent a whole day without company');
  R.rate({ clock: 60 }, c[1].a, 'p', -2, 'he never paid me back'); R.rate({ clock: 1000 }, c[2].a, 'k', -3); t = W.troubles(w, c); ok(!t.some((x) => x.kind === 'feud'), 'two buds cold toward each other for a day raise nothing yet');
  w.clock = 3000; for (const x of c) x.a.lastCompany = 2900; c[0].a.lowSince = null; t = W.troubles(w, c); ok(t.length === 1 && t[0].key === 'feud_k_p' && /Kyle and Pip have been cold toward each other for 2 days/.test(t[0].title) && /he never paid me back/.test(t[0].text), 'after two days of it, they are');
  ok(W.possible({ kind: 'alone', who: ['t'] }, c).join() === 'gather' && W.possible({ kind: 'low', who: ['m'] }, c).join() === 'gather,whisper', 'what can be offered depends on the bud: a blank bud has no person to whisper, and a bud warm with nobody has no friend to tell');
  R.rate(w, c[0].a, 'k', 2); ok(W.possible({ kind: 'low', who: ['m'] }, c).join() === 'friend,gather,whisper', 'a bud that is warm with another can have that friend told'); }

/* ---------- a notice is passive ---------- */
{ const c = mk(), w = R.newWorld(); w.clock = 2000; w.day = 3; w.turn = 40; w.run = { id: 'run-x' }; for (const x of c) x.a.lastCompany = 1900;
  c[0].a.mood = { word: 'lonely', why: 'nobody came by' }; c[0].a.lowSince = 1000; R.rate(w, c[0].a, 'k', 2);
  const p0 = posts().length, e0 = edits().length, used = []; AI.calls.length = 0; AI.queue.length = 0;
  AI.queue.push({ what: 'Mochi asked Kyle for wood on day 2 and was turned down, and has kept to her tent since.', options: [{ id: 'friend', why: 'Kyle is the one she is warm with' }, { id: 'whisper', why: 'her person knows her best' }, { id: 'evict', why: 'x' }], wait: 'Kyle has said he means to visit.' });
  let ev = await W.wellTick(w, c, 1, { model: 'opus', charge: (m, u) => used.push([m, u]) }); const msg = posts().at(-1);
  ok(posts().length === p0 + 1 && /\*\*Heads up \(day 3\): Mochi has been low for a day\*\*/.test(msg.body.content) && /Nothing has been done, and nothing has to be/.test(msg.body.content) && /It will not be sent again/.test(msg.body.content) && /1\. \*\*Let a friend know\*\*: Kyle is the one/.test(msg.body.content) && /It may pass by itself: Kyle has said/.test(msg.body.content), 'the notice says what happened, that nothing has been done and nothing has to be, and what could be tried');
  ok(ids(msg).join() === 'well:low_m:friend,well:low_m:whisper' && JSON.stringify(msg.body.allowed_mentions) === '{"parse":[]}', 'the mild things on offer are buttons; anything not on the menu is dropped; nobody is pinged');
  const call = AI.calls.find((x) => x.tool.name === 'advise'); ok(call && call.model === 'opus' && used.length === 1 && /allowed hard days/.test(call.system) && /Never suggest changing the island’s rules, giving a bud anything, or telling a bud what to do/.test(call.system) && /Mood now, in its own word: lonely/.test(call.messages[0].content), 'the orchestrator is asked once, with the bud’s own words, and may not suggest changing rules or telling a bud what to do');
  ok(ev.length === 1 && ev[0].k === 'notice' && w.notices.low_m.state === 'open', 'and it goes on the record');
  ev = await W.wellTick(w, c, 2, { model: 'opus' }); ok(posts().length === p0 + 1 && edits().length === e0 && AI.calls.filter((x) => x.tool.name === 'advise').length === 1, 'the next turn nothing is sent and nobody is asked again');
  w.day = 4; w.clock = 2960; for (const x of c) x.a.lastCompany = 2900; await W.wellTick(w, c, 3, { model: 'opus' }); ok(posts().length === p0 + 1 && edits().length === e0 + 1 && /Still so on day 4/.test(edits().at(-1).body.content) && edits().at(-1).path === `${CH}/${msg.body ? w.notices.low_m.messageId : ''}`, 'if it carries on, the same message is quietly updated the next day: no new message');
  // somebody chooses to step in
  r = await W.chooseHelp('low_m', 'evict', { name: 'Cesar' }); ok(r.error, 'a button that is not on the menu does nothing');
  r = await W.chooseHelp('low_m', 'friend', { name: 'Cesar' }); ok(r.ok && /Let a friend know\*\*, chosen by Cesar/.test(r.line) && get('meta/agentAsks').well.length === 1, 'a choice is written down at once');
  const asks = await W.takeAsks(); ok(asks.well.length === 1 && get('meta/agentAsks').well.length === 0, 'and taken up by the island on its next turn, once');
  ev = await W.applyHelp(w, c, 5, asks);
  ok(/You heard that Mochi has seemed lonely lately\./.test(c[1].a.memory.at(-1).text) && !c[0].a.memory.some((x) => /heard that/.test(x.text)) && ev[0].k === 'intervention' && ev[0].option === 'friend' && ev[0].by === 'Cesar' && w.notices.low_m.did.label === 'Let a friend know', 'the friend is told, and only told; what it does about it is its own business');
  const saved = [...F.store.entries()].find(([k]) => k.startsWith(`${G}/interventions/`)); ok(saved && saved[1].option === 'friend' && saved[1].by === 'Cesar' && saved[1].day === 4 && /Kyle was told that Mochi has seemed low/.test(saved[1].what) && /Done on day 4: Kyle was told/.test(edits().at(-1).body.content) && edits().at(-1).body.components.length === 0, 'it is kept as an intervention, with who chose it and when, and the message says what was done');
  c[0].a.lowSince = null; c[0].a.mood = { word: 'glad', why: 'kyle came by' }; ev = await W.wellTick(w, c, 6, { model: 'opus' });
  ok(w.notices.low_m.state === 'passed' && /This has passed \(after: Let a friend know, chosen by Cesar\), on day 4/.test(edits().at(-1).body.content) && ev[0].k === 'noticeover' && ev[0].helped === true, 'when it passes, the message says so, and whether anyone had stepped in');
  // asking a bud's person
  const c2 = mk(), w2 = R.newWorld(); w2.clock = 2000; w2.day = 3; w2.run = { id: 'run-x' }; for (const x of c2) x.a.lastCompany = 1900; c2[2].a.mood = { word: 'sad', why: 'x' }; c2[2].a.lowSince = 900; c2[3].a.mood = { word: 'sad', why: 'x' }; c2[3].a.lowSince = 900;
  AI.queue.length = 0; await W.wellTick(w2, c2, 7, { model: 'opus' }); const d0 = D.dms.length;
  await W.applyHelp(w2, c2, 8, { well: [{ key: 'low_p', option: 'whisper', by: 'Cesar', at: 8 }, { key: 'low_t', option: 'whisper', by: 'Cesar', at: 8 }] });
  ok(D.dms.length === d0 + 1 && D.dms.at(-1).to === 'p' && /Pip has been having a hard patch/.test(D.dms.at(-1).content) && /may or may not listen/.test(D.dms.at(-1).content) && !w2.notices.low_t.did, 'asking a bud’s person writes to that one member; a blank bud has nobody to ask'); }

/* ---------- plain alerts ---------- */
{ const w = { bill: { month: '2026-12', usd: 61, calls: 1 }, spend: { day: '2026-12-10', usd: 2, calls: 1 }, lastRun: { asked: 10, answered: 10 } }, now = T('2026-12-10T18:00:00Z'), p0 = posts().length;
  await W.alertTick(w, now, { cap: 75, dayCap: 10 }); await W.alertTick(w, now + 120e3, { cap: 75, dayCap: 10 }); ok(posts().length === p0 + 1 && /this month’s spending has reached \$61\.00 of the \$75 cap/.test(posts().at(-1).body.content), 'the channel is told once when spending reaches four fifths of the month’s cap');
  w.spend.usd = 8.4; await W.alertTick(w, now + 240e3, { cap: 75, dayCap: 10 }); ok(posts().length === p0 + 2 && /\$8\.40 of the \$10 a day ceiling/.test(posts().at(-1).body.content), 'and of the day’s ceiling');
  await W.alertTick(w, now + 360e3, { gapMin: 22, cap: 75, dayCap: 10 }); ok(posts().length === p0 + 3 && /stood still for 22 minutes/.test(posts().at(-1).body.content), 'a standstill during the day is reported when the island starts again');
  w.lastRun = { asked: 10, answered: 3 }; w.turnError = { text: 'overloaded' }; for (let i = 0; i < 3; i++) await W.alertTick(w, now + 480e3 + i * 120e3, { cap: 75, dayCap: 10 }); ok(posts().length === p0 + 4 && /Buds are not answering.*overloaded/s.test(posts().at(-1).body.content), 'and so is three turns in a row of buds not answering'); }

/* ---------- the daily record ---------- */
{ const c = mk(), w = R.newWorld(); w.day = 2; w.turn = 500; w.run = { id: 'run-2026-12-10' }; w.wishes = [{ name: 'Mochi', text: 'an oven', turn: 1 }, { name: 'Pip', text: 'somewhere to bake', turn: 2 }];
  w.highlights = [{ at: 1, i: 0, day: 1, k: 'loan', who: 'k', with: 'm', s: 7, line: 'Kyle lends Mochi 2 wood. 3 wood is to come back in 1 day.' }, { at: 2, i: 0, day: 1, k: 'home', who: 'm', s: 8, line: 'Mochi’s home is now a burrow.' }, { at: 3, i: 0, day: 2, k: 'give', who: 'p', with: 'k', s: 5, line: 'Pip gives Kyle 1 fish.' }];
  c[0].a.days = [{ d: 1, text: 'borrowed wood from kyle and finished my burrow.' }]; AI.calls.length = 0; AI.queue.length = 0; const p0 = posts().length;
  AI.queue.push({ title: 'A loan and a first burrow', recap: 'Kyle lent Mochi two wood, to be repaid with three. Mochi put it into her home, which is now a burrow.', buds: [{ name: 'mochi', line: 'Borrowed wood and finished her burrow.' }, { name: 'Nobody', line: 'x' }, { name: 'Kyle', line: 'Lent Mochi two wood.' }], moments: [2, 1, 9, 2],
    blueprint: { name: 'Bakery', place: 'market', about: 'bread from berries', cost: { wood: 8, stone: 4 }, effect: { type: 'recipe' }, recipe: { inputs: { berries: 2 }, output: { name: 'bread', icon: '🍞', food: 5 }, makes: 1 }, look: { body: 'box', wall: 'cream', roof: 'gable', roofColor: 'terracotta', props: ['oven'] }, for: ['Mochi', 'Pip'], reason: 'two buds wished for somewhere to bake' } });
  r = await O.daily(w, c, 9, { model: 'opus', numbers: '3 talks, 1 loans made' }); const call = AI.calls.find((x) => x.tool.name === 'daily'), rc = get('meta/agentRecaps');
  ok(r.recap === 'A loan and a first burrow' && r.proposed === 1 && rc.run === 'run-2026-12-10' && rc.days.length === 1 && rc.days[0].n === 1 && rc.days[0].buds.map((b) => b.id).join() === 'm,k' && rc.days[0].moments.map((m) => m.k).join() === 'loan,home' && get('recaps/run-2026-12-10-day01').text.startsWith('Kyle lent Mochi'), 'each morning yesterday is written down: a title, a few plain sentences, a line for each bud, and which moments to play back; kept for good');
  ok(/Report; do not judge\. No praise, no blame, no moral/.test(call.system) && /they never read what you write/.test(call.system) && !/warmly|should feel|ought to/.test(call.system) && /Mochi: borrowed wood from kyle/.test(call.messages[0].content) && /1\. Kyle lends Mochi 2 wood/.test(call.messages[0].content) && !/Pip gives Kyle 1 fish/.test(call.messages[0].content) && /Yesterday in numbers: 3 talks/.test(call.messages[0].content), 'it is asked to report and not to judge, from the buds’ own accounts and yesterday’s moments only');
  const prop = posts().at(-1); ok(posts().length === p0 + 1 && /New building proposed: Bakery/.test(prop.body.content) && /Whoever starts building it says whether it is theirs or everyone’s/.test(prop.body.content) && ids(prop)[0].startsWith('orc:ok:'), 'a building several buds wished for is put to a person, and says nothing about whose it should be');
  ok(await O.daily(w, c, 10, { model: 'opus' }) === null, 'once a day');
  const pid = ids(prop)[0].split(':')[2]; r = await O.decide(pid, true, { name: 'Cesar' }); const asks = await W.takeAsks(); ok(r.ok && asks.orc === true, 'approving it tells the island to look');
  const ev = await O.applyApproved(w, c, 11, R.remember); ok(w.bp.x_bakery && w.recipes[0].out === 'bread' && w.goods.bread.food === 5 && ev[0].k === 'added' && /Something new can be built: the bakery, at the market/.test(c[1].a.memory.at(-1).text) && R.bpOf(w).x_bakery.own === true, 'on the next turn it can be built, by one bud as its own or for everyone, and every bud hears of it');
  w.day = 1; w.orcDayN = 0; ok(await O.daily(w, c, 12, { model: 'opus' }) === null, 'on day 1 there is no yesterday to tell'); }

/* ---------- in the run itself ---------- */
{ AI.calls.length = 0; AI.queue.length = 0; r = await A.runTurn({ now: T('2026-12-10T13:01:00Z') }); ok(r.ran && r.day === 1 && !AI.calls.some((x) => x.tool.name === 'daily'), 'day 1 of the run begins; there is nothing to record yet');
  AI.calls.length = 0; r = await A.runTurn({ now: T('2026-12-11T13:02:00Z') }); const dc = AI.calls.find((x) => x.tool.name === 'daily');
  ok(r.ran && r.day === 2 && dc && dc.model === A.GRAND && /Yesterday was day 1 on the island/.test(dc.messages[0].content) && world().orcDayN === 2, 'on the morning of day 2 the orchestrator is asked for yesterday’s record, once');
  const v = await A.agentsView('101'); ok(Array.isArray(v.recaps) && v.run.day === 2, 'and the island page is given the recaps kept for this run'); }

console.log(fails ? `${fails} FAILED` : 'all checks passed');
