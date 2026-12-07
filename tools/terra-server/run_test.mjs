// Checks for the terrarium's turn runner (lib/agents.js) and for starting a run (lib/run.js), against a pretend
// database, a pretend Discord and a pretend Claude.
// Run: FAKE_AI=1 node --import ./tools/royal-server/reg.mjs tools/terra-server/run_test.mjs
const A = await import('../../lib/agents.js'), RUN = await import('../../lib/run.js'), R = await import('../../lib/rules.js'), AI = await import('../royal-server/fakeai.mjs'), F = await import('../royal-server/fakefire.mjs'), D = await import('../royal-server/fakediscord.mjs');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const G = 'guilds/G', get = (path) => F.store.get(`${G}/${path}`), world = () => get('meta/agentWorld'), keys = (prefix) => [...F.store.keys()].filter((k) => k.startsWith(`${G}/${prefix}`));
const agents = () => Object.assign({}, ...keys('meta/agentCast').map((k) => F.store.get(k).agents));
const T = (iso) => Date.parse(iso), act = (o) => ({ why: 'x', mood: 'calm', mood_why: 'x', ...o });
// (a bud given no answer rests, which keeps it busy for half an hour; so turns that need everyone awake give each a quick thing to do)
const quick = (n = 7, ...first) => { AI.queue.length = 0; AI.queue.push(...first, ...Array.from({ length: n - first.length }, () => act({ do: 'go', where: 'square' }))); };
const sheet = (role, provisional = false) => ({ mode: 'both', identity: 'A bud.', values: ['mornings'], wants: '', avoids: '', role, ties: [], provisional, source: provisional ? 'draft' : 'chat' });
for (const [id, name, role, prov] of [['101', 'Mochi', 'baker', false], ['102', 'Kyle', 'fisher', false], ['103', 'Pip', 'carver', true]]) { F.store.set(`${G}/buds/${id}`, { trueName: name }); F.store.set(`${G}/sheets/${id}`, sheet(role, prov)); }
F.store.set(`${G}/buds/104`, { trueName: 'NoSheet' });
// the island as it was before: a world with no run, and one document per bud
F.store.set(`${G}/meta/agentWorld`, { turn: 115, clock: 3000, bill: { month: '2026-12', usd: 0.57, calls: 1215 }, built: { storehouse: 1 }, poll: { posted: '2026-12-05', messageId: 'p1', options: ['lean', 'rest'], counted: false } });
F.store.set(`${G}/agents/101`, { needs: { full: 5, cozy: 5, company: 5, purpose: 9 }, bag: { fish: 9 }, memory: [{ t: 1, text: 'You worked (baker).' }], beliefs: ['sharing matters'] });
F.store.set(`${G}/agents/102`, { needs: { full: 5, cozy: 5, company: 5, purpose: 9 }, bag: {}, memory: [], beliefs: [] });

/* ---------- nothing moves until a run is started ---------- */
let r = await A.runTurn({ now: T('2026-12-08T15:00:00Z'), force: true });
ok(!r.ran && r.why === 'waiting to be started' && get('agents/101').bag.fish === 9, 'with the new rules in place the island waits: no turn is taken until a run is started');
ok(await A.agentsView('101') === null, 'and the island page is told there is no run yet');

/* ---------- a rehearsal: today's island is put away whole, and every bud starts from the same place ---------- */
const t0 = T('2026-12-08T22:00:00Z');   // 5pm Eastern, a Tuesday
r = await RUN.startRun({ kind: 'rehearsal', now: t0, by: 'cesar' });
const arch = get('archive/before-terrarium');
ok(r.ok && r.archive.archived && arch.world.turn === 115 && arch.buds === 2 && get('archive/before-terrarium/agents/101').beliefs[0] === 'sharing matters', 'the island as it was is kept whole under a label: its world and every bud, with their memories');
ok(!get('agents/101') && world().run.kind === 'rehearsal' && world().run.day0 === '2026-12-08' && world().turn === 0 && world().bill.usd === 0.57 && world().poll.messageId === 'p1' && !world().built.storehouse, 'then the island is clean: nothing built, nothing held; the month’s bill and the open poll carry over');
ok(keys('blanks/').length === 4 && get('blanks/blank-1').name === 'Pem', 'the four blank buds exist, in a list of their own');
ok(!keys('buds/').some((k) => /blank/.test(k)), 'and not among members’ buds, so they never show up in matching or games');

AI.queue.push(...Array.from({ length: 7 }, () => act({ do: 'go', where: 'square' })));
r = await A.runTurn({ now: t0 + 60e3, force: true });
let ag = agents(), ids = Object.keys(ag).sort();
ok(r.ran && r.buds === 7 && r.day === 1 && ids.join() === '101,102,103,blank-1,blank-2,blank-3,blank-4', 'the first turn brings every bud with a sheet, and the four blank buds, onto the island (a bud with no sheet stays off)');
ok(ids.every((id) => ag[id].home.step === 0 && ag[id].home.shape === 'tent' && R.count(ag[id].chest) === 0 && JSON.stringify(ag[id].bag) === JSON.stringify(R.START_BAG) && ag[id].beliefs.length === 0), 'every one of them starts in the same tent with the same things and no memory of the old island');
const ord = (g) => ids.filter((id) => ag[id].group === g).map((id) => ag[id].order).sort().join();
ok(ord('blank') === 'own,own,share,share' && ag['103'].group === 'draft' && ag['101'].group === 'member' && ord('member') === 'own,share', 'within each group half read the sharing tools first and half the owning tools first');
ok(ids.every((id) => ag[id].at === 'square') && keys('meta/agentCast').length === 1 && get('meta/agentPeople').people.length === 7, 'the buds are kept eight to a document, and who is on the island is read at most every half hour');
const sys = AI.calls.at(-1).system, blankCall = AI.calls.find((c) => c.system.startsWith('You are Pem, a bud living'));
ok(/How the island works/.test(sys) && blankCall && !/What you care about/.test(blankCall.system) && /What you care about/.test(AI.calls.find((c) => c.system.startsWith('You are Mochi')).system), 'each bud is asked with the neutral rules; a blank bud is told its name and nothing more about itself');
const log1 = get('islandLog/rehearsal-2026-12-08-1-000001');
ok(log1.run === 'rehearsal-2026-12-08-1' && log1.acts.length === 7 && log1.acts.every((x) => x.group && x.order && x.mood === 'calm') && log1.events.some((e) => e.k === 'dawn'), 'every choice is written down with the run, the bud’s group, its order and its own mood');

/* ---------- a conversation ---------- */
AI.calls.length = 0;
AI.queue.push(act({ do: 'talk', to: 'Kyle', say: 'could you spare some wood?', toward: 'Kyle', warm: 1 }), ...Array.from({ length: 6 }, () => act({ do: 'go', where: 'square' })), { say: 'i have two. what comes back?' }, { say: 'three, by tomorrow night', done: true });
r = await A.runTurn({ now: t0 + 3 * 60e3, force: true }); ag = agents();
const talkEv = get('meta/agentFeed').events.find((e) => e.k === 'talk');
ok(r.talks === 1 && talkEv.lines.length === 3 && talkEv.lines[1].who === '102' && /You and Kyle talked\. You: "could you spare some wood\?" Kyle: "i have two/.test(ag['101'].memory.at(-1).text) && ag['101'].bonds['102'].warm === 1, 'a bud that speaks to another gets an answer and may answer that: the exchange is kept line by line, and remembered by both');
const sayCall = AI.calls.find((c) => c.tool.name === 'say');
ok(sayCall && /You are talking with Mochi, face to face/.test(sayCall.system) && /The talk so far:\nMochi: "could you spare some wood\?"/.test(sayCall.messages[0].content) && !/should|ought/.test(sayCall.system), 'the bud answering is shown who it is, how things stand between the two, and the talk so far, and nothing about what to say');
ok(world().tally['101'].talks === 1 && world().tally['102'].talks === 1 && world().counts.talks === 1, 'and it is counted for both');
quick(7, act({ do: 'talk', to: 'Kyle', say: 'thanks' }));
AI.calls.length = 0; r = await A.runTurn({ now: t0 + 5 * 60e3, force: true });
ok(r.talks === 0 && !AI.calls.some((c) => c.tool.name === 'say') && get('meta/agentFeed').events.filter((e) => e.k === 'talk').at(-1).lines.length === 1, 'two buds who have just talked don’t get another full exchange straight away: a line is just a line');

/* ---------- a whisper ---------- */
let wres = await A.whisper('101', 'go and see pip', t0 + 6 * 60e3);
ok(wres.ok && (await A.whisper('101', 'again', t0 + 7 * 60e3)).status === 429 && (await A.whisper('104', 'hi', t0)).status === 409, 'a member can whisper to their own bud once a day, if it lives on the island');
AI.calls.length = 0; quick(7, act({ do: 'go', where: 'pond' })); r = await A.runTurn({ now: t0 + 8 * 60e3, force: true });
ok(/Your person whispered to you: "go and see pip"/.test(AI.calls.find((c) => c.system.startsWith('You are Mochi')).messages[0].content) && get('meta/agentWhispers')['101'].heard && get('meta/agentWhispers')['101'].did === 'walked to the pond' && keys('whispers/').some((k) => get(k.slice(G.length + 1)).did === 'walked to the pond'), 'the bud hears it on its next turn, and what it did next is logged');
AI.calls.length = 0; quick(); r = await A.runTurn({ now: t0 + 10 * 60e3, force: true }); ok(!/whispered/.test(AI.calls.find((c) => c.system.startsWith('You are Mochi')).messages[0].content), 'a whisper is heard once');

/* ---------- the day so far ---------- */
{ const w = world(), cast0 = get('meta/agentCast0'); cast0.agents['102'].memory = Array.from({ length: 32 }, (_, i) => ({ t: w.turn, text: `You gathered 1 fish (${i}).` })); cast0.agents['102'].condensedAt = 0; F.store.set(`${G}/meta/agentCast0`, cast0);
  AI.calls.length = 0; quick(); AI.queue.push({ day: 'fished all morning at the pond, then sat by the fire with mochi.' });
  r = await A.runTurn({ now: t0 + 12 * 60e3, force: true });
  ok(AI.calls.some((c) => c.tool.name === 'day' && /Since then:\n- You gathered 1 fish \(0\)/.test(c.messages[0].content)) && agents()['102'].day.startsWith('fished all morning') && agents()['102'].condensedAt === world().turn, 'a bud with a lot behind it writes its day so far down, so the morning is not forgotten by evening'); }

/* ---------- the island page ---------- */
{ const v = await A.agentsView('101');
  ok(v.run.kind === 'rehearsal' && v.run.day === 1 && Object.keys(v.agents).length === 7 && v.agents['blank-1'].group === 'blank' && v.agents['101'].home.shape === 'tent' && v.agents['101'].wealth.total === 3 && v.agents['101'].mood.word === 'calm' && v.agents['101'].bonds[0].id === '102' && 'whisper' in v.agents['101'] && !('whisper' in v.agents['102']), 'the page is given each bud’s place, mood, home, what it has and who it is close to; a whisper only to the member who sent it');
  ok(v.events.some((e) => e.k === 'talk' && e.at > 1e12 && e.place === 'square' && e.lines) && Array.isArray(v.storylines) && v.feed.length > 0, 'and the typed events the story is acted out from, each with its time and its place');
  const hi = v.highlights.find((h) => h.k === 'talk');
  ok(hi && hi.line === 'Mochi and Kyle talk.' && hi.lines.length === 3 && hi.s >= 5 && v.highlights.some((h) => h.k === 'dawn' && h.line === 'Day 1 begins.') && !v.highlights.some((h) => h.k === 'rest' || h.k === 'gather'), 'the moments that matter are kept, each as one plain line, for someone who was away');
  const h = await A.homeLife('101', T('2026-12-08T22:30:00Z')), hn = await A.homeLife('101', T('2026-12-09T08:00:00Z'));   // (5:30 in the afternoon, and 3 at night, whatever the real clock says)
  ok(h && h.shape === 'tent' && h.step === 0 && h.at === 'square' && !h.in && !h.asleep && hn.in && hn.asleep, 'a home’s own page is told what the home has become and whether its bud is in (at night every bud is)'); }

/* ---------- more buds than fit in one document ---------- */
{ for (let i = 0; i < 9; i++) { F.store.set(`${G}/buds/2${i}0`, { trueName: `Late${i}` }); F.store.set(`${G}/sheets/2${i}0`, sheet('newcomer')); }
  quick(16); r = await A.runTurn({ now: t0 + 14 * 60e3, force: true });
  ok(r.buds === 16 && world().castChunks === 2 && keys('meta/agentCast').length === 2 && agents()['280'].joined === 1 && agents()['280'].home.shape === 'tent', 'a bud that joins part-way starts like every other, and the buds spread over as many documents as they need');
  const c1 = get('meta/agentCast1'), late = Object.keys(c1.agents)[0]; c1.agents[late].bag = { glow: 5 }; F.store.set(`${G}/meta/agentCast1`, c1);
  quick(16); r = await A.runTurn({ now: t0 + 16 * 60e3, force: true });
  ok(r.buds === 16 && agents()[late].bag.glow === 5 && Object.keys(agents()).length === 16 && agents()['101'].bonds['102'].warm === 1, 'and every bud, in whichever document, is the same bud on the next turn');
  // the island page is given every bond for the relationship map: the ten strongest in full, the rest as who and how warm
  { const c0 = get('meta/agentCast0'), others = Object.keys(agents()).filter((id) => id !== '101' && id !== '102').slice(0, 12);
    others.forEach((id, i) => { c0.agents['101'].bonds[id] = { warm: i < 3 ? -2 : 0, why: i < 3 ? 'took the last berries' : '', moments: [{ d: 1, t: `you gathered alongside bud ${i}` }], met: 1, cold: i < 3 ? 1 : null, last: 1 }; }); F.store.set(`${G}/meta/agentCast0`, c0);
    quick(16); await A.runTurn({ now: t0 + 18 * 60e3, force: true }); const bs = (await A.agentsView('101')).agents['101'].bonds;
    ok(bs.length === 13 && bs.slice(0, 10).every((b) => b.moments.length >= 1) && bs.slice(10).every((b) => b.moments.length === 0 && b.why === '' && b.n === 1 && typeof b.warm === 'number') && Math.abs(bs[0].warm) >= Math.abs(bs[9].warm), 'the island page gets every bond a bud has, strongest first: ten in full, and the rest as who and how warm'); }
  for (let i = 0; i < 9; i++) { F.store.delete(`${G}/buds/2${i}0`); F.store.delete(`${G}/sheets/2${i}0`); }
  quick(); r = await A.runTurn({ now: t0 + 18 * 60e3, force: true }); ok(r.buds === 7 && world().castChunks === 1 && keys('meta/agentCast').length === 1, '(and when buds leave, the spare document is removed)'); }

/* ---------- storylines ---------- */
{ const w = R.newWorld(); w.clock = 100; const c = [['a', 'Mochi'], ['b', 'Pip']].map(([id, name]) => R.settleIn({ id, name, sheet: R.BLANK_SHEET, a: R.newAgent() }));
  w.loans = [{ no: 1, from: 'a', fromName: 'Mochi', to: 'b', toName: 'Pip', what: 'wood', amt: 3, back: { what: 'wood', n: 3 }, days: 1, pledge: null, state: 'open', due: 200 }, { no: 2, from: 'a', fromName: 'Mochi', to: 'b', toName: 'Pip', what: 'fish', amt: 1, back: { what: 'fish', n: 1 }, days: 1, pledge: null, state: 'unpaid', due: 50 }];
  w.promises = [{ no: 1, from: 'b', fromName: 'Pip', to: 'a', toName: 'Mochi', text: 'fish tonight', due: 150, state: 'open' }]; w.projects = { workshop: { got: { wood: 2 }, by: ['Mochi'], owner: 'a' } };
  R.rate(w, c[0].a, 'b', -2, 'the fish never came'); c[1].a.home.put = { wood: 3 }; c[1].a.mood = { word: 'worried', why: 'i owe mochi' }; c[1].a.lowSince = -200;
  const s = A.storylines(w, c), texts = s.map((x) => `${x.text} / ${x.pending}`).join('\n');
  ok(s[0].kind === 'unpaid' && /Pip owes Mochi 3 wood \/ due in about 2 hours/.test(texts) && /Pip promised Mochi: “fish tonight” \/ due in 50 minutes/.test(texts) && /Mochi’s workshop is going up \/ still needs 4 wood, 4 stone/.test(texts) && /Mochi has gone cold on Pip \/ the fish never came/.test(texts) && /Pip is building up to a round hut or a burrow/.test(texts) && /Pip has been worried for a while \/ i owe mochi/.test(texts), 'the threads that have started and not finished are listed, most alive first: loans, promises, buildings, votes, buds gone cold, homes going up, a bud that has been low'); }

/* ---------- budget ---------- */
{ const w = world(); w.spend = { day: '2026-12-08', usd: 10, calls: 9 }; F.store.set(`${G}/meta/agentWorld`, w); r = await A.runTurn({ now: t0 + 20 * 60e3, force: true }); ok(!r.ran && /today’s ceiling/.test(r.why), 'a day cannot spend more than its ceiling');
  w.spend.usd = 1; w.bill.usd = 75; F.store.set(`${G}/meta/agentWorld`, w); r = await A.runTurn({ now: t0 + 20 * 60e3, force: true }); ok(!r.ran && /budget \(\$75\)/.test(r.why), 'nor the month more than its cap');
  w.bill.usd = 1; F.store.set(`${G}/meta/agentWorld`, w); quick(); r = await A.runTurn({ now: t0 + 20 * 60e3 }); ok(r.ran, 'otherwise a turn runs');
  r = await A.runTurn({ now: t0 + 21 * 60e3 }); ok(!r.ran && r.why === 'too soon', 'but not sooner than two minutes after the last'); r = await A.runTurn({ now: t0 + 22 * 60e3 }); ok(r.ran, 'a turn every two minutes, whether or not anyone is looking'); }

/* ---------- night, and the end of a rehearsal ---------- */
{ const before = world().turn; AI.calls.length = 0; AI.queue.length = 0;
  AI.queue.push({ summary: 'asked kyle for wood and walked to the pond.', beliefs: ['kyle answers plainly'], plan: 'gather wood early', want: 'a burrow of my own', want_how: 'not started', feelings: [{ name: 'Kyle', warm: 2, why: 'he was straight with me' }] });
  AI.forTool.daily = [{ title: 'Wood, and a walk to the pond', recap: 'Mochi asked Kyle for wood and walked to the pond.', buds: [{ name: 'Mochi', line: 'Asked Kyle for wood.' }], moments: [] }];
  r = await A.runTurn({ now: T('2026-12-09T13:05:00Z') });   // 8:05 the next morning
  ag = agents(); const refl = AI.calls.filter((c) => c.tool.name === 'reflect');
  ok(refl.length >= 6 && refl.every((c) => c.model === A.DEEP) && ag['101'].beliefs[0] === 'kyle answers plainly' && ag['101'].want === 'a burrow of my own' && ag['101'].bonds['102'].warm === 2 && ag['101'].bonds['102'].why === 'he was straight with me' && ag['101'].days.at(-1).text.startsWith('asked kyle') && ag['101'].day === '', 'at night each bud reads its day back and writes what it makes of it: what it thinks, wants and plans, and how it feels toward the buds it dealt with');
  ok(!r.ran && r.ended && world().run.ended && world().turn === before && get('islandDays/rehearsal-2026-12-08-1-end').ended, 'a rehearsal is one day: the next morning it is over, and the island waits');
  { const dc = AI.calls.filter((c) => c.tool.name === 'daily'), kept = get('meta/agentRecaps'), v = await A.agentsView('101');
    ok(dc.length === 1 && dc[0].model === A.GRAND && /Day 1 on the island has just ended/.test(dc[0].messages[0].content) && /Mochi: asked kyle for wood/.test(dc[0].messages[0].content) && !dc[0].tool.input_schema.properties.blueprint && !/Architect|the run|last day/.test(dc[0].system)
      && kept.run === 'rehearsal-2026-12-08-1' && kept.days.length === 1 && kept.days[0].n === 1 && get('recaps/rehearsal-2026-12-08-1-day01').title === 'Wood, and a walk to the pond' && world().orcRan.recap === 'Wood, and a walk to the pond',
    'its one day is written down that morning like any other day, from the buds’ own accounts; no building is designed, and the record is not told the run is over');
    ok(v && v.run.ended === true && v.recaps.length === 1 && v.recaps[0].text.startsWith('Mochi asked Kyle'), 'and the island page is given it, so a rehearsal shows the recap too'); }
  const calls0 = AI.calls.length; r = await A.runTurn({ now: T('2026-12-09T13:10:00Z'), force: true }); ok(!r.ran && r.why === 'the run is over' && AI.calls.length === calls0, 'nothing more happens after a run has ended'); }

/* ---------- the run itself ---------- */
{ const t1 = T('2026-12-09T23:00:00Z');   // 6pm Eastern on Wednesday
  r = await RUN.startRun({ kind: 'run', now: t1, by: 'cesar' });
  ok(r.ok && r.day0 === '2026-12-10' && r.archive.archived && r.archive.label.startsWith('rehearsal-2026-12-08-1') && get(`archive/${r.archive.label}/cast/0`).agents['101'].beliefs[0] === 'kyle answers plainly' && keys('meta/agentCast').length === 0 && world().run.days === 7, 'starting the run puts the rehearsal away too, and wipes it: day 1 is a clean start');
  r = await A.runTurn({ now: t1 + 60e3, force: true }); ok(!r.ran && /starts at 8am on 2026-12-10/.test(r.why), 'started in the evening, the run opens the next morning');
  ok((await RUN.startRun({ kind: 'run', now: t1 + 120e3 })).error && world().run.startedAt === t1, 'a second press does not wipe a run that is going');
  // paused before its first day: 8am comes and nothing begins until it is resumed
  F.store.set(`${G}/meta/agentAsks`, { orc: false, well: [], run: { verb: 'pause', by: 'cesar', at: t1 } });
  r = await A.runTurn({ now: T('2026-12-10T13:01:00Z') }); ok(!r.ran && r.why === 'paused' && world().paused.by === 'cesar' && world().turn === 0 && (world().day || 0) === 0 && !get(`${'meta/agentAsks'}`).run, 'a pause asked before the first day holds it: 8am comes and nothing begins');
  r = await A.runTurn({ now: T('2026-12-10T13:02:00Z') }); ok(!r.ran && r.why === 'paused' && world().turn === 0, '(and it stays held)');
  // Resume pressed in the night: nothing can move before 8, and the press must still be there when 8 comes
  { const w = world(); w.lastTurnAt = 0; F.store.set(`${G}/meta/agentWorld`, w); F.store.set(`${G}/meta/agentAsks`, { orc: false, well: [], run: { verb: 'resume', by: 'cesar', at: t1 } });
    r = await A.runTurn({ now: T('2026-12-10T09:00:00Z') }); const r2 = await A.runTurn({ now: T('2026-12-10T09:01:00Z') });
    ok(!r.ran && r.why === 'asleep until 8am' && !r2.ran && get('meta/agentAsks').run.verb === 'resume' && world().paused, 'a Resume pressed while the island is asleep is kept, not used up, until it can be acted on'); }
  r = await A.runTurn({ now: T('2026-12-10T13:03:00Z') }); ok(r.ran && r.day === 1 && r.minutes === 2 && !world().paused && !get('meta/agentAsks').run && Object.values(agents()).every((a) => a.beliefs.length === 0 && a.home.step === 0), 'resumed, it begins: day 1, everyone in a tent, nothing remembered');
  // the world is written last, after the buds and the record, and stamped
  { const order = [], set0 = F.store.set.bind(F.store), at = T('2026-12-10T13:05:00Z'); F.store.set = (k, v) => { order.push(k); return set0(k, v); };
    quick(); r = await A.runTurn({ now: at }); F.store.set = set0; const iw = order.lastIndexOf(`${G}/meta/agentWorld`);
    ok(r.ran && iw === order.length - 1 && order.indexOf(`${G}/meta/agentCast0`) < iw && order.indexOf(`${G}/meta/agentFeed`) < iw && order.some((k) => k.startsWith(`${G}/islandLog/`)) && world().doneAt === at, 'a turn saves the buds and the record first and the world last, stamped, so the page never reads a new turn with old buds'); }

  // the next morning, a step at a time (as it goes when the calls are slow), each step saved before the next
  { const c0 = get('meta/agentCast0'); for (const id of Object.keys(c0.agents)) c0.agents[id].memory = [{ t: 1, text: 'You walked to the pond.' }, { t: 2, text: 'You gathered 1 fish.' }]; F.store.set(`${G}/meta/agentCast0`, c0);
    const turn = world().turn, slow = () => 80e3, isR = (c) => c.tool.name === 'reflect', isD = (c) => c.tool.name === 'daily'; await A.agentsView('101');
    AI.calls.length = 0; AI.queue.length = 0; AI.forTool.reflect = [new Error('Claude API 529: overloaded'), { summary: 'fished at the pond.', beliefs: ['the pond is quiet early'], plan: 'fish again' }];
    r = await A.runTurn({ now: T('2026-12-11T13:01:00Z'), spentMs: slow });
    { const st = await A.islandStatus(T('2026-12-11T13:02:00Z')); ok(st.turns.lastCall === 'reading the day back (5 buds): 80s' && /^reading the day back \(5 buds\): 80s \(turn \d+\)$/.test(st.turns.slowestToday) && st.run.id === 'run-2026-12-10-2', 'the status page says how long the last call took and the slowest today, so it shows how near the island runs to the platform’s limit'); }
    ok(!r.ran && r.step === 'read' && r.reflected === 5 && r.left === 2 && AI.calls.filter(isR).length === 6 && !AI.calls.some(isD) && world().day === 1 && world().turn === turn && agents()['102'].days.at(-1).text === 'fished at the pond.' && agents()['102'].readBack === 1 && agents()['101'].readFail.n === 1 && !agents()['101'].readBack, 'first each bud reads its day back, six at a time; a call that fails is left for the next go, and the day has not turned yet');
    ok((await A.agentsView('101')).agents['102'].days.at(-1).text === 'fished at the pond.', '(and the island page sees what a step saved, though no turn was taken)');
    AI.calls.length = 0; r = await A.runTurn({ now: T('2026-12-11T13:03:00Z'), spentMs: slow });
    ok(!r.ran && r.step === 'read' && r.reflected === 2 && r.left === 0 && AI.calls.filter(isR).length === 2 && !AI.calls.some(isD) && agents()['101'].readBack === 1 && world().day === 1, 'the next call takes up where it stopped: the ones left over, and the one that failed again');
    AI.calls.length = 0; AI.forTool.daily = [new Error('Claude API gave no answer in 100s'), { title: 'A quiet first day', recap: 'Kyle fished at the pond.', buds: [{ name: 'Kyle', line: 'Fished at the pond.' }], moments: [] }];
    r = await A.runTurn({ now: T('2026-12-11T13:05:00Z'), spentMs: slow });
    ok(!r.ran && r.step === 'record' && /tried again/.test(r.why) && !AI.calls.some(isR) && AI.calls.filter(isD).length === 1 && world().told.tries === 1 && !world().told.done && /try 1 of 3.*no answer in 100s/.test(world().orcError.text) && world().day === 1 && !get('meta/agentRecaps'), 'then the day is written down; if that call fails, it is tried again on the next');
    AI.calls.length = 0; r = await A.runTurn({ now: T('2026-12-11T13:07:00Z'), spentMs: slow }); const dc = AI.calls.filter(isD);
    ok(!r.ran && r.why === 'the day was written down' && dc.length === 1 && /Day 1 on the island has just ended/.test(dc[0].messages[0].content) && /Kyle: fished at the pond/.test(dc[0].messages[0].content) && dc[0].tool.input_schema.properties.blueprint && world().told.done && world().told.ok && get('meta/agentRecaps').days[0].title === 'A quiet first day' && world().day === 1 && world().turn === turn, 'and it is, from the buds’ own accounts of the day, still before the new day begins');
    AI.calls.length = 0; quick(); r = await A.runTurn({ now: T('2026-12-11T13:09:00Z') }); const log = get(`islandLog/run-2026-12-10-2-${String(turn + 1).padStart(6, '0')}`);
    ok(r.ran && r.day === 2 && r.minutes === 2 && world().turn === turn + 1 && !AI.calls.some((c) => isR(c) || isD(c)) && log.events.some((e) => e.k === 'dawn') && log.day === 2 && world().reflected === '2026-12-11', 'then the morning comes and the day’s first turn is taken: an ordinary two minutes');
    // three failed tries and the island moves on without that day's record
    const w3 = world(); w3.reflected = '2026-12-10'; w3.day = 1; w3.told = { d: 1, tries: 2, done: false, ok: false }; w3.orcDayN = 0; w3.lastTurnAt = 0; F.store.set(`${G}/meta/agentWorld`, w3); AI.calls.length = 0; AI.forTool.daily = [new Error('Claude API 529: overloaded')];
    r = await A.runTurn({ now: T('2026-12-11T13:11:00Z'), oneStep: true }); ok(!r.ran && r.why === 'the day could not be written down' && world().told.done && !world().told.ok && /try 3 of 3/.test(world().orcError.text), 'after three tries the island stops asking and goes on with the day');
    AI.calls.length = 0; quick(); r = await A.runTurn({ now: T('2026-12-11T13:13:00Z') }); ok(r.ran && r.day === 2 && !AI.calls.some(isD), '(which it does)'); }
  // the weekend poll still goes out, and nothing it decides is started during the run
  const n0 = D.posted.length; r = await A.runTurn({ now: T('2026-12-12T15:30:00Z') }); ok(D.posted.length === n0 + 1 && D.posted.at(-1).body.poll && world().poll.posted === '2026-12-12', 'on Saturday the server’s poll still goes out');
  D.setPollCounts([{ id: 1, count: 5 }]); r = await A.runTurn({ now: T('2026-12-14T14:00:00Z') }); ok(r.ran && !world().exp && world().poll.counted === false && D.posted.length === n0 + 1, 'on Monday nothing is counted or started: the winner is held until the run is over');
  // seven days, then it stops by itself
  const w = world(); ok(w.day === 4, '(each morning a turn is taken counts one day)'); w.day = 7; w.reflected = '2026-12-16'; F.store.set(`${G}/meta/agentWorld`, w);
  r = await A.runTurn({ now: T('2026-12-16T20:00:00Z') }); ok(r.ran && world().day === 7, 'the seventh day runs to its end');
  AI.calls.length = 0; AI.forTool.daily = [{ title: 'The seventh day', recap: 'Kyle and Pip talked by the pond.', buds: [{ name: 'Kyle', line: 'Talked with Pip.' }], moments: [] }];
  r = await A.runTurn({ now: T('2026-12-17T13:02:00Z') }); ok(!r.ran && r.ended && world().run.ended && world().day === 7, 'on the morning after the seventh day the run ends by itself and the island waits');
  { const dc = AI.calls.filter((c) => c.tool.name === 'daily'), kept = get('meta/agentRecaps');
    ok(dc.length === 1 && /Day 7 on the island has just ended/.test(dc[0].messages[0].content) && kept.run === 'run-2026-12-10-2' && kept.days.at(-1).n === 7 && get('recaps/run-2026-12-10-2-day07').text.startsWith('Kyle and Pip'), 'and the seventh day is written down too'); } }

/* ---------- the status read-out ---------- */
{ const st = await A.islandStatus(T('2026-12-17T14:00:00Z'));
  ok(st.run.kind === 'run' && st.run.ofDays === 7 && st.run.ended !== false && st.buds.onTheIsland === 7 && st.buds.blank === 4 && st.buds.sheetsStillAGuess === 1 && st.bill.capUsd === 75 && st.bill.dayCeilingUsd === 10, 'the status read-out says where the run stands, who is on the island by group, and the bill against both limits'); }

/* ---------- the read-only summary ---------- */
{ const before = JSON.stringify([...F.store.entries()]), all = await A.islandSummary('all'), reh = await A.islandSummary('rehearsal-2026-12-08-1'), run = await A.islandSummary('run-2026-12-10-2'), now = await A.islandSummary(), d1 = await A.islandSummary('run-2026-12-10-2', 1), d2 = await A.islandSummary('run-2026-12-10-2', 2);
  ok(all.record.turns === reh.record.turns + run.record.turns && reh.record.turns > 5 && /^\d+ \(\d+%\)$/.test(reh.whatTheyChose.go) && reh.talking.talks >= 2 && reh.talking.mostTalkative['Kyle & Mochi'] >= 2 && /choices: /.test(reh.byBud.Mochi) && reh.sheets.total === 3 && reh.sheets.stillAGuess === 1 && reh.whispers.sent === 1, 'the summary counts every choice in the record, for one run or for all of it');
  ok(now.record.run === world().run.id && now.record.turns === run.record.turns && d1.record.day === 1 && d1.record.turns >= 1 && d2.record.turns >= 1 && d1.record.turns + d2.record.turns < run.record.turns + 1 && d1.record.turns < run.record.turns, 'asked for nothing in particular it reports the run that is going; and it can report one day of a run');
  ok(/^4 buds, \d+ choices: .*; \d+% did not work$/.test(reh.byGroup.blank) && /^\d+ buds, \d+ choices: /.test(reh.byGroup.member) && /^1 buds, \d+ choices: /.test(reh.byGroup.draft) && /^\d buds, /.test(reh.byToolsReadFirst.share) && /^\d buds, /.test(reh.byToolsReadFirst.own) && reh.whatHappened.talk >= 2 && reh.whatHappened.dawn === 1, 'it sets the three kinds of bud side by side (blank, sheet written with its member, sheet the AI guessed), and the two orders the tools are read in, and counts what the island recorded');
  ok(JSON.stringify([...F.store.entries()]) === before, 'and reading it changes nothing');
  ok(get('islandLog/rehearsal-2026-12-08-1-000001').acts.length === 7 && get('islandLog/run-2026-12-10-2-000001').run === 'run-2026-12-10-2', 'each run keeps its own turn-by-turn record: starting a new one never writes over an earlier one'); }

/* ---------- a turn that is short of time ---------- */
{ const day = T('2026-12-19T22:00:00Z'); await RUN.startRun({ kind: 'rehearsal', now: day, by: 'cesar' }); quick(); await A.runTurn({ now: day + 60e3 });
  const c0 = get('meta/agentCast0'); for (const id of ['101', '102']) { c0.agents[id].at = 'square'; c0.agents[id].busyUntil = 0; c0.agents[id].memory = Array.from({ length: 31 }, (_, i) => ({ t: 1, text: `thing ${i}` })); c0.agents[id].condensedAt = 0; } F.store.set(`${G}/meta/agentCast0`, c0);
  AI.calls.length = 0; quick(7, act({ do: 'talk', to: 'Kyle', say: 'kyle, have you any wood?' })); const turn = world().turn;
  r = await A.runTurn({ now: day + 180e3, spentMs: () => 100e3 }); const log = get(`islandLog/${world().run.id}-${String(turn + 1).padStart(6, '0')}`), talk = log.events.find((e) => e.k === 'talk');
  ok(r.ran && r.talks === 0 && talk && talk.lines.length === 1 && !AI.calls.some((c) => c.tool.name === 'say' || c.tool.name === 'day') && world().turn === turn + 1 && world().doneAt === day + 180e3 && agents()['101'].memory.length > 0, 'a turn that is short of time keeps a conversation to its first line and leaves the day-so-far for later, and what the buds did is still saved'); }

/* ---------- two rehearsals on one day ---------- */
{ const day = T('2026-12-20T22:00:00Z'); let s1 = await RUN.startRun({ kind: 'rehearsal', now: day, by: 'cesar' }); quick(); await A.runTurn({ now: day + 60e3 }); quick(); await A.runTurn({ now: day + 180e3 });
  const first = world().run.id, s2 = await RUN.startRun({ kind: 'rehearsal', now: day + 600e3, by: 'cesar' }); quick(); await A.runTurn({ now: day + 660e3 }); const second = world().run.id;
  ok(s1.ok && s2.ok && first !== second && first.startsWith('rehearsal-2026-12-20-') && second.startsWith('rehearsal-2026-12-20-') && world().runNo === world().run.no && world().run.no === s1.run.no + 1, 'every start has a number of its own, so two rehearsals on one day have different ids');
  ok(get(`islandLog/${first}-000002`).run === first && get(`islandLog/${second}-000001`).run === second && !get(`islandLog/${second}-000002`) && get(`archive/${first}`).world.turn === 2 && (await A.islandSummary(first)).record.turns === 2 && (await A.islandSummary(second)).record.turns === 1, 'and each keeps its own turn-by-turn record and is put away under its own name'); }

console.log(fails ? `${fails} FAILED` : 'all checks passed');
