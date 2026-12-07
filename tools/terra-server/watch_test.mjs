// Checks for the watch over a run (lib/watch.js) and the orchestrator's new job (lib/orchestrator.js): the buttons
// that start, pause and end a run, the passive wellbeing notices and what can be chosen from them, the plain alerts,
// and the daily record.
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
const t0 = T('2026-12-08T22:00:00Z'); let r;
// (first, a channel the bot cannot post in: it is said on the status page and tried again later, not every minute)
{ D.setPost(false); r = await A.runTurn({ now: t0 - 30 * 60e3 }); await A.runTurn({ now: t0 - 29 * 60e3 }); D.setPost(true);
  const st = await A.islandStatus(t0 - 28 * 60e3);
  ok(!r.ran && posts().length === 0 && world().control.failed === 'ready' && /discord said no/.test(world().control.error) && /could not be posted.*discord said no/.test(st.privateChannel.buttonsMessage) && st.privateChannel.endsWith === '5678', 'if the start buttons cannot be posted, the status page says so and why');
  r = await A.runTurn({ now: t0 - 25 * 60e3 }); ok(posts().length === 0, 'it is not tried again every minute'); }
r = await A.runTurn({ now: t0 });
ok(!r.ran && r.why === 'waiting to be started' && posts().length === 1 && /The terrarium is ready/.test(posts()[0].body.content) && ids(posts()[0]).join() === 'run:rehearsal,run:start' && world().control.for === 'ready' && !world().control.error && /^posted .*: the start buttons$/.test((await A.islandStatus(t0)).privateChannel.buttonsMessage), 'with nothing running, the private channel is told once, with a button for a rehearsal and one for the run');
r = await A.runTurn({ now: t0 + 60e3 }); ok(posts().length === 1, 'and not told again on the next call');
r = await W.runButton('start', { name: 'Cesar' }); ok(/Start the run\?.*puts away what is on the island now/s.test(r.content) && r.components[0].components.map((c) => c.custom_id).join() === 'run:confirm,run:cancel' && !world().run, 'starting the run asks once more before anything is put away');
r = await W.runButton('cancel', { name: 'Cesar' }); ok(/The terrarium is ready/.test(r.content) && r.components[0].components[0].custom_id === 'run:rehearsal' && !world().run, '"not yet" changes nothing');
const ready = world().control.messageId, quick = (n = 7) => { AI.queue.length = 0; AI.queue.push(...Array.from({ length: n }, () => ({ do: 'go', where: 'square', why: 'x', mood: 'calm', mood_why: 'x' }))); };
const btns = (r) => (r.components[0] ? r.components[0].components.map((c) => c.custom_id).join() : '');
r = await W.runButton('rehearsal', { name: 'Cesar' }, t0 + 120e3, ready);
ok(world().run.kind === 'rehearsal' && world().run.by === 'Cesar' && /A rehearsal is going.*started by Cesar.*kept under “before-terrarium”/s.test(r.content) && btns(r) === 'run:pause,run:end' && get('archive/before-terrarium').world.turn === 131 && world().control.messageId === ready && world().control.for.startsWith('live-rehearsal-2026-12-08-1'), 'a rehearsal starts at a press: the island as it was is kept, and the same message now carries Pause and End it now');
const n1 = posts().length; quick(); r = await A.runTurn({ now: t0 + 240e3 }); ok(r.ran && r.buds === 7 && posts().length === n1, 'and the island moves (with nothing more said in the channel)');

/* ---------- pausing, resuming, ending ---------- */
{ F.store.set(`${G}/meta/agentAsks`, { orc: true, well: [], run: null });   // (a building was approved a moment ago)
  r = await W.runButton('pause', { name: 'Cesar' }, t0 + 300e3); ok(/Pause asked by Cesar.*stops within two minutes/s.test(r.content) && btns(r) === 'run:resume,run:end' && get('meta/agentAsks').run.verb === 'pause' && !world().paused, 'Pause is written down at the press, and the message offers Resume');
  const turn = world().turn, e0 = edits().length; AI.calls.length = 0; r = await A.runTurn({ now: t0 + 420e3 });
  ok(!r.ran && r.why === 'paused' && world().paused.by === 'Cesar' && world().turn === turn && AI.calls.length === 0 && get('meta/agentAsks').orc === true && edits().length === e0 + 1 && /Paused\*\* by Cesar/.test(edits().at(-1).body.content) && ids(edits().at(-1)).join() === 'run:resume,run:end', 'the island takes it up before its next turn: no bud is asked anything, the message says it is paused, and whatever else was waiting stays waiting');
  r = await A.runTurn({ now: t0 + 600e3 }); ok(!r.ran && r.why === 'paused' && world().turn === turn && posts().length === n1, 'and it stays paused, saying nothing more');
  r = await W.runButton('resume', { name: 'Cesar' }, t0 + 660e3); ok(/Resumed by Cesar/.test(r.content) && btns(r) === 'run:pause,run:end', 'Resume is written down the same way');
  quick(); r = await A.runTurn({ now: t0 + 720e3 }); ok(r.ran && r.minutes === 2 && !world().paused && world().turn === turn + 1 && get('meta/agentAsks').orc === false && !posts().some((p) => /stood still/.test(p.body.content)), 'and the next turn runs: an ordinary two minutes, with no alarm about the time spent paused');
  // ending a rehearsal: no second question; it closes the way a day closes
  r = await W.runButton('end', { name: 'Cesar' }, t0 + 780e3); ok(/Ending, asked by Cesar.*each bud reads its day back/s.test(r.content) && r.components.length === 0 && get('meta/agentAsks').run.verb === 'end', 'End it now on a rehearsal needs no second press');
  AI.calls.length = 0; AI.forTool.daily = [{ title: 'An evening in the square', recap: 'Every bud walked to the square.', buds: [{ name: 'Mochi', line: 'Walked to the square.' }], moments: [] }];
  const e1 = edits().length; r = await A.runTurn({ now: t0 + 900e3 }); const dc = AI.calls.filter((x) => x.tool.name === 'daily');
  ok(!r.ran && r.ended && world().run.ended && world().run.endedBy === 'Cesar' && world().run.endedOn === 1 && !world().endAsked && dc.length === 1 && !dc[0].tool.input_schema.properties.blueprint && get('meta/agentRecaps').days[0].title === 'An evening in the square' && get('islandDays/rehearsal-2026-12-08-1-end').ended, 'the island closes it on its next turn: the day is written down (no building designed), and the rehearsal is over');
  ok(edits().length === e1 + 1 && /The rehearsal started by Cesar is over/.test(edits().at(-1).body.content) && (edits().at(-1).body.components || []).length === 0, 'the message under it loses its buttons');
  r = await W.runButton('pause', { name: 'Cesar' }, t0 + 930e3); ok(/That rehearsal is over/.test(r.content) && r.components.length === 0 && !get('meta/agentAsks').run, 'a press on a button from a run that is over does nothing'); }
const n0 = posts().length; r = await A.runTurn({ now: t0 + 960e3 }); r = await A.runTurn({ now: t0 + 1020e3 });
ok(!r.ran && posts().length === n0 + 1 && /The rehearsal is over\*\*, ended on day 1 by Cesar\. It took 2 turns; it cost \$0\.\d\d \(this month’s bill stands at \$0\.\d\d\).*written down on the island page.*“An evening in the square”/s.test(posts().at(-1).body.content) && world().bill.usd > 0.6 && world().run.bill0.usd === 0.6 && ids(posts().at(-1)).includes('run:start'), 'when the rehearsal is over the channel is told once, with where to read its day, and offered the run');
r = await W.runButton('confirm', { name: 'Cesar' }, T('2026-12-09T23:00:00Z'), world().control.messageId); ok(world().run.kind === 'run' && /The run is going.*started by Cesar.*Day 1 is 2026-12-10, from 8am Eastern.*stops by itself after day 7/s.test(r.content) && btns(r) === 'run:pause,run:end' && get('archive/rehearsal-2026-12-08-1').world.run.endedBy === 'Cesar' && world().run.id === 'run-2026-12-10-2' && world().runNo === 2, 'confirming starts the run: day 1 opens the next morning, and the rehearsal is put away');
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
  // (with little of the call's time left, a new notice waits for the next turn: it needs the orchestrator's advice first)
  { const pw = posts().length; AI.calls.length = 0; const ev0 = await W.wellTick(w, c, 0, { model: 'opus', room: () => 20e3 });
    ok(ev0.length === 0 && posts().length === pw && AI.calls.length === 0 && !w.notices.low_m, 'when a turn is short of time, a new notice waits for the next one'); }
  const p0 = posts().length, e0 = edits().length, used = []; AI.calls.length = 0; AI.queue.length = 0;
  AI.queue.push({ what: 'Mochi asked Kyle for wood on day 2 and was turned down, and has kept to her tent since.', options: [{ id: 'friend', why: 'Kyle is the one she is warm with' }, { id: 'whisper', why: 'her person knows her best' }, { id: 'evict', why: 'x' }], wait: 'Kyle has said he means to visit.' });
  let ev = await W.wellTick(w, c, 1, { model: 'opus', charge: (m, u) => used.push([m, u]), room: () => 60e3 }); const msg = posts().at(-1);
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
{ const c = mk(), w = R.newWorld(); w.day = 1; w.turn = 500; w.run = { id: 'run-2026-12-10-2' }; w.wishes = [{ name: 'Mochi', text: 'an oven', turn: 1 }, { name: 'Pip', text: 'somewhere to bake', turn: 2 }];
  w.highlights = [{ at: 1, i: 0, day: 1, k: 'loan', who: 'k', with: 'm', s: 7, line: 'Kyle lends Mochi 2 wood. 3 wood is to come back in 1 day.' }, { at: 2, i: 0, day: 1, k: 'home', who: 'm', s: 8, line: 'Mochi’s home is now a burrow.' }, { at: 3, i: 0, day: 2, k: 'give', who: 'p', with: 'k', s: 5, line: 'Pip gives Kyle 1 fish.' }];
  c[0].a.days = [{ d: 1, text: 'borrowed wood from kyle and finished my burrow.' }]; AI.calls.length = 0; AI.queue.length = 0; const p0 = posts().length;
  AI.queue.push({ title: 'A loan and a first burrow', recap: 'Kyle lent Mochi two wood, to be repaid with three. Mochi put it into her home, which is now a burrow.', buds: [{ name: 'mochi', line: 'Borrowed wood and finished her burrow.' }, { name: 'Nobody', line: 'x' }, { name: 'Kyle', line: 'Lent Mochi two wood.' }], moments: [2, 1, 9, 2],
    blueprint: { name: 'Bakery', place: 'market', about: 'bread from berries', cost: { wood: 8, stone: 4 }, effect: { type: 'recipe' }, recipe: { inputs: { berries: 2 }, output: { name: 'bread', icon: '🍞', food: 5 }, makes: 1 }, look: { body: 'box', wall: 'cream', roof: 'gable', roofColor: 'terracotta', props: ['oven'] }, for: ['Mochi', 'Pip'], reason: 'two buds wished for somewhere to bake' } });
  r = await O.daily(w, c, 9, { model: 'opus', numbers: '3 talks, 1 loans made' }); const call = AI.calls.find((x) => x.tool.name === 'daily'), rc = get('meta/agentRecaps');
  ok(r.recap === 'A loan and a first burrow' && r.proposed === 1 && rc.run === 'run-2026-12-10-2' && rc.days.length === 1 && rc.days[0].n === 1 && rc.days[0].buds.map((b) => b.id).join() === 'm,k' && rc.days[0].moments.map((m) => m.k).join() === 'loan,home' && get('recaps/run-2026-12-10-2-day01').text.startsWith('Kyle lent Mochi'), 'when a day has ended it is written down: a title, a few plain sentences, a line for each bud, and which moments to play back; kept for good');
  ok(/Report; do not judge\. No praise, no blame, no moral/.test(call.system) && /they never read what you write/.test(call.system) && !/warmly|should feel|ought to/.test(call.system) && /Day 1 on the island has just ended/.test(call.messages[0].content) && /Mochi: borrowed wood from kyle/.test(call.messages[0].content) && /1\. Kyle lends Mochi 2 wood/.test(call.messages[0].content) && !/Pip gives Kyle 1 fish/.test(call.messages[0].content) && /The day in numbers: 3 talks/.test(call.messages[0].content), 'it is asked to report and not to judge, from the buds’ own accounts and that day’s moments only');
  const prop = posts().at(-1); ok(posts().length === p0 + 1 && /New building proposed: Bakery/.test(prop.body.content) && /Whoever starts building it says whether it is theirs or everyone’s/.test(prop.body.content) && ids(prop)[0].startsWith('orc:ok:'), 'a building several buds wished for is put to a person, and says nothing about whose it should be');
  ok(await O.daily(w, c, 10, { model: 'opus' }) === null, 'once a day');
  const pid = ids(prop)[0].split(':')[2]; r = await O.decide(pid, true, { name: 'Cesar' }); const asks = await W.takeAsks(); ok(r.ok && asks.orc === true, 'approving it tells the island to look');
  const ev = await O.applyApproved(w, c, 11, R.remember); ok(w.bp.x_bakery && w.recipes[0].out === 'bread' && w.goods.bread.food === 5 && ev[0].k === 'added' && /Something new can be built: the bakery, at the market/.test(c[1].a.memory.at(-1).text) && R.bpOf(w).x_bakery.own === true, 'on the next turn it can be built, by one bud as its own or for everyone, and every bud hears of it');
  { const w0 = R.newWorld(); w0.run = { id: 'run-x' }; ok(await O.daily(w0, c, 12, { model: 'opus' }) === null, 'before the first day there is nothing to tell'); }
  // a call that fails is not counted, so the island can ask again
  w.day = 2; AI.calls.length = 0; AI.queue.length = 0; AI.queue.push(new Error('Claude API 529: overloaded')); let threw = null; try { await O.daily(w, c, 12, { model: 'opus' }); } catch (err) { threw = err; }
  ok(threw && /529/.test(threw.message) && w.orcDayN === 1 && get('meta/agentRecaps').days.length === 1, 'a call that fails is not marked as done');
  // a run that is ending: the day is told the same way, and nothing is designed
  AI.calls.length = 0; const p1 = posts().length;
  AI.queue.push({ title: 'A fish for Kyle', recap: 'Pip gave Kyle a fish.', buds: [{ name: 'Pip', line: 'Gave Kyle a fish.' }], moments: [1], blueprint: { name: 'Kite Loft', place: 'dock', about: 'kites', cost: { wood: 8 }, effect: { type: 'none' }, look: { body: 'tall', wall: 'sky', roof: 'cone', roofColor: 'teal' }, reason: 'x' } });
  r = await O.daily(w, c, 13, { model: 'opus', numbers: '1 gifts', architect: false }); const last = AI.calls.find((x) => x.tool.name === 'daily'), rc2 = get('meta/agentRecaps');
  ok(r.recap === 'A fish for Kyle' && r.proposed === 0 && posts().length === p1 && rc2.days.map((d) => d.n).join() === '1,2' && rc2.days[1].moments.map((m) => m.k).join() === 'give' && get('recaps/run-2026-12-10-2-day02').title === 'A fish for Kyle' && w.orcDayN === 2,
    'when a run is ending, its last day is written down too; a building is not designed even if one is offered');
  ok(!last.tool.input_schema.properties.blueprint && !/Architect|the run|last day/.test(last.system) && /Report; do not judge/.test(last.system) && /Day 2 on the island has just ended/.test(last.messages[0].content) && /1\. Pip gives Kyle 1 fish/.test(last.messages[0].content) && !/Kyle lends Mochi/.test(last.messages[0].content) && !/Wishes buds have made|Ideas people turned down/.test(last.messages[0].content),
    'it is asked the same way as on any day, about that day only, with nothing about building and nothing about an ending');
  ok(await O.daily(w, c, 14, { model: 'opus', architect: false }) === null, 'and once only'); }

/* ---------- in the run itself ---------- */
{ AI.calls.length = 0; AI.queue.length = 0; r = await A.runTurn({ now: T('2026-12-10T13:01:00Z') }); ok(r.ran && r.day === 1 && !AI.calls.some((x) => x.tool.name === 'daily'), 'day 1 of the run begins; there is nothing to record yet');
  // a run with no message under it (it was started some other way, or the channel was set up later) is given one, once
  { const w = world(); delete w.control; F.store.set(`${G}/meta/agentWorld`, w); const n = posts().length;
    quick(); r = await A.runTurn({ now: T('2026-12-10T13:05:00Z') }); ok(r.ran && posts().length === n + 1 && /The run is going/.test(posts().at(-1).body.content) && ids(posts().at(-1)).join() === 'run:pause,run:end' && world().control.for.startsWith('live-run-2026-12-10-2'), 'a run that is going always has a message in the channel with Pause and End it now under it');
    quick(); r = await A.runTurn({ now: T('2026-12-10T13:07:00Z') }); ok(r.ran && posts().length === n + 1, 'posted once'); }
  AI.calls.length = 0; AI.queue.length = 0; r = await A.runTurn({ now: T('2026-12-11T13:02:00Z') }); const dc = AI.calls.find((x) => x.tool.name === 'daily');
  ok(r.ran && r.day === 2 && dc && dc.model === A.GRAND && /Day 1 on the island has just ended/.test(dc.messages[0].content) && dc.tool.input_schema.properties.blueprint && world().orcDayN === 1 && world().told.d === 1 && world().told.done, 'on the morning of day 2 the orchestrator is asked for day 1’s record, once, before the new day begins');
  const v = await A.agentsView('101'); ok(Array.isArray(v.recaps) && v.run.day === 2 && v.run.paused === false, 'and the island page is given the recaps kept for this run'); }

/* ---------- turns that are tried and do not finish ---------- */
{ const w = world(), now = T('2026-12-11T15:00:00Z'), p0 = posts().length; w.doneAt = now - 31 * 60e3; w.turnError = { at: now, text: 'Claude API gave no answer in 25s' };
  ok(await W.stuckTick(w, now) === true && posts().length === p0 + 1 && /has not finished a turn for 31 minutes.*gave no answer in 25s.*Pause/s.test(posts().at(-1).body.content), 'when turns are being tried and none has finished for a while, the channel is told');
  ok(await W.stuckTick(w, now + 5 * 60e3) === false && posts().length === p0 + 1, 'at most once an hour');
  w.doneAt = now - 5 * 60e3; w.alerts = {}; ok(await W.stuckTick(w, now) === false, 'a few minutes is not a standstill');
  w.doneAt = T('2026-12-11T04:50:00Z'); ok(await W.stuckTick(w, T('2026-12-11T13:00:30Z')) === false, 'and neither is the night'); }

/* ---------- ending the run itself asks once more; one not yet begun is simply called off ---------- */
{ const t = T('2026-12-11T15:00:00Z'); F.store.set(`${G}/meta/agentAsks`, { orc: false, well: [], run: null });
  r = await W.runButton('end', { name: 'Cesar' }, t); ok(/End the run for good\?.*Everything so far is kept/s.test(r.content) && btns(r) === 'run:endyes,run:endno' && !get('meta/agentAsks').run, 'End it now on the run asks once more before anything happens');
  r = await W.runButton('endno', { name: 'Cesar' }, t); ok(btns(r) === 'run:pause,run:end' && !/End the run/.test(r.content) && !get('meta/agentAsks').run, '"not yet" changes nothing');
  r = await W.runButton('endyes', { name: 'Cesar' }, t); ok(/Ending, asked by Cesar/.test(r.content) && get('meta/agentAsks').run.verb === 'end', 'a yes is written down');
  AI.calls.length = 0; r = await A.runTurn({ now: t + 120e3 }); ok(r.ended && world().run.endedBy === 'Cesar' && world().run.endedOn === 2 && AI.calls.filter((x) => x.tool.name === 'daily').length === 1, 'and the island closes the run on its next turn, the day written down');
  const n = posts().length; r = await A.runTurn({ now: t + 180e3 }); ok(posts().length === n + 1 && /The run is over\*\*, ended on day 2 by Cesar.*Everything is kept/s.test(posts().at(-1).body.content) && ids(posts().at(-1)).join() === 'run:rehearsal,run:start', 'a run that a person ended leaves the start buttons, so it can be begun again');
  // a run started in the evening for tomorrow, and called off before it begins
  const t2 = T('2026-12-11T23:00:00Z'); r = await W.runButton('confirm', { name: 'Cesar' }, t2, world().control.messageId); ok(world().run.day0 === '2026-12-12' && !world().run.ended, '(a new run is started for tomorrow)');
  r = await W.runButton('pause', { name: 'Cesar' }, t2 + 60e3); ok(/will not begin on 2026-12-12 until Resume is pressed/.test(r.content), 'pausing a run that has not begun holds its first day');
  r = await W.runButton('endyes', { name: 'Cesar' }, t2 + 120e3); ok(/called off by Cesar\*\* before its first day/.test(r.content) && r.components.length === 0 && world().run.ended && world().run.calledOff && world().run.endedBy === 'Cesar' && world().turn === 0, 'calling it off before its first day ends it on the spot: nothing has happened that needs closing');
  const n2 = posts().length; r = await A.runTurn({ now: t2 + 180e3 }); ok(!r.ran && posts().length === n2 + 1 && /called off by Cesar before its first day/.test(posts().at(-1).body.content) && ids(posts().at(-1)).join() === 'run:rehearsal,run:start', 'and the channel is offered the start again'); }

console.log(fails ? `${fails} FAILED` : 'all checks passed');
