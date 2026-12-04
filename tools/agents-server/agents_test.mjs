// Checks for the living island (lib/agents.js) against a pretend database and a pretend Claude.
// Run: FAKE_AI=1 node --import ./tools/royal-server/reg.mjs tools/agents-server/agents_test.mjs
const A = await import('../../lib/agents.js'), S = await import('../../lib/sheet.js'), AI = await import('../royal-server/fakeai.mjs'), F = await import('../royal-server/fakefire.mjs');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const sheet = (role) => ({ mode: 'both', identity: 'a bud.', values: ['sharing'], wants: '', avoids: '', role, ties: [] });
const cast = () => [{ id: 'm', name: 'Mochi', sheet: sheet('baker'), a: A.newAgent() }, { id: 'k', name: 'Kyle', sheet: sheet('fisher'), a: A.newAgent() }];
const run = (c, w, list) => A.resolve(w, c, new Map(list), list.map(([id]) => id));

// the rules
let c = cast(), w = A.newWorld(); w.turn = 1;
let feed = run(c, w, [['m', { do: 'gather', what: 'fish', why: 'hungry' }]]);
ok(!feed[0].ok && /nothing grows there/.test(feed[0].text) && !c[0].a.bag.fish, 'you cannot gather where nothing grows (at home)');
c[0].a.at = 'pond'; c[0].a.needs = { full: 9, cozy: 9, company: 9, purpose: 9 }; feed = run(c, w, [['m', { do: 'gather', why: 'x', say: 'got one!' }]]);
ok(feed[0].ok && c[0].a.bag.fish === 2 && w.stock.fish === 5 && c[0].a.say === 'got one!', 'a bud who feels well gathers two, and the pond has that many fewer (then one grows back)');
c[0].a.needs.cozy = 5; feed = run(c, w, [['m', { do: 'gather', why: 'x' }]]); ok(c[0].a.bag.fish === 3, 'a bud who is only okay gathers one');
w.stock.fish = 0.4; feed = run(c, w, [['m', { do: 'gather', why: 'x' }]]); ok(!feed[0].ok && /none left/.test(feed[0].text) && c[0].a.bag.fish === 3, 'when the fish run out, gathering fails and says so');
c[0].a.needs.full = 4; let full = 4; run(c, w, [['m', { do: 'eat', what: 'fish', why: 'x' }]]); ok(c[0].a.bag.fish === 2 && c[0].a.needs.full > full + 2, 'eating uses a fish and fills you');
feed = run(c, w, [['m', { do: 'give', to: 'kyle', what: 'fish', why: 'x' }]]); ok(!feed[0].ok && /wasn’t there/.test(feed[0].text), 'you cannot give to a bud in another place');
c[1].a.at = 'pond'; feed = run(c, w, [['m', { do: 'give', to: 'Kyle', what: 'fish', say: 'for you', why: 'he looked hungry' }]]);
ok(feed[0].ok && c[0].a.bag.fish === 1 && c[1].a.bag.fish === 1 && /Mochi gave you 1 fish/.test(c[1].a.memory.at(-1).text), 'a gift moves the fish and the other bud remembers it');
feed = run(c, w, [['k', { do: 'talk', to: 'Mochi', say: 'thank you!', why: 'x' }]]); ok(feed[0].ok && /Kyle said to you: "thank you!"/.test(c[0].a.memory.at(-1).text), 'talk reaches the other bud’s memory');
feed = run(c, w, [['m', { do: 'give', to: 'Kyle', what: 'glow', why: 'x' }]]); ok(!feed[0].ok && /had none/.test(feed[0].text), 'you cannot give what you do not have, whatever you say');
feed = run(c, w, [['m', { do: 'soup', why: 'x' }]]); ok(!feed[0].ok, 'soup is only at the dock');
// sleepy, and the floor
c[0].a.needs.full = 0.5; feed = run(c, w, [['m', { do: 'work', why: 'x' }]]); ok(!feed[0].ok && /too sleepy/.test(feed[0].text) && A.sleepy(c[0].a), 'a bud with a very low need is sleepy and cannot work');
c[0].a.at = 'dock'; run(c, w, [['m', { do: 'soup', why: 'x' }]]); ok(c[0].a.needs.full >= 3.6 && !A.sleepy(c[0].a), 'the soup pot always brings a bud back from sleepy');
for (let i = 0; i < 60; i++) run(c, w, []); ok(Object.values(c[1].a.needs).every((v) => v === 0) && c[1].a.bag.fish === 1, 'left alone for a long time a bud’s needs bottom out at zero: nothing worse ever happens to it');
ok(w.stock.fish === 6 && w.stock.glow === 4, 'what was taken grows back to its limit and no further');
c[0].a.whisper = { text: 'share with kyle', day: 'd', at: 1, used: false }; run(c, w, [['m', { do: 'rest', why: 'x' }]]); ok(c[0].a.whisper.used && c[0].a.whisper.did, 'a whisper is marked used and what the bud did next is kept');

// what a bud is shown
c = cast(); c[1].a.at = 'pond'; c[0].a.whisper = { text: 'be nice', used: false }; c[0].a.beliefs = ['kyle shares']; c[0].a.plan = 'bake';
let p = A.turnPrompt(c[0], { world: w, cast: c, hour: 9 });
ok(/You are Mochi/.test(p.system) && /Your job on the island: baker/.test(p.system) && /always safe/.test(p.system) && /kind and suitable for all ages/.test(p.system), 'the bud is told who it is, the rules, that it is safe, and to stay kind');
ok(/Here with you: nobody/.test(p.user) && /Kyle \(fisher\) at pond/.test(p.user) && /Your person whispered to you: "be nice"/.test(p.user) && /kyle shares/.test(p.user) && /Your plan for today: bake/.test(p.user), 'and where everyone is, what they do, its plan, its beliefs and the whisper');

// a whole turn, with the pretend model
for (const [id, name, role] of [['m', 'Mochi', 'baker'], ['k', 'Kyle', 'fisher'], ['x', 'NoSheet', '']]) { await F.refs.bud(id).set({ trueName: name }); if (role) await S.editSheet(id, sheet(role), []); }
const noon = Date.parse('2026-12-04T17:00:00Z');   // noon Eastern
ok((await A.runTurn({ now: Date.parse('2026-12-04T10:00:00Z') })).why === 'asleep until 8am', 'no turns before 8am Eastern');
AI.queue.push({ do: 'go', where: 'pond', why: 'fish', say: 'off to the pond' }, { do: 'go', where: 'pond', why: 'fish' });
let r = await A.runTurn({ now: noon }); ok(r.ran && r.turn === 1 && r.buds === 2 && r.acted === 2 && r.reflected === 0 && r.bill.usd > 0 && r.bill.calls === 2, 'a turn runs for every bud with a sheet, and the bill is kept: ' + JSON.stringify(r.bill));
ok((await A.runTurn({ now: noon + 5 * 60e3 })).why === 'too soon', 'a second call five minutes later does nothing');
let v = await A.agentsView('m'); ok(v.turn === 1 && v.agents.m.at === 'pond' && v.agents.m.say === 'off to the pond' && v.feed.length === 2 && !v.agents.x && 'whisper' in v.agents.m && !('whisper' in v.agents.k), 'the island page is shown where each bud is and what just happened; only your own whisper');
// whispers
r = await A.whisper('m', '  share your fish with kyle  ', noon); ok(r.ok, 'a person can whisper to their bud'); ok((await A.whisper('m', 'again', noon + 1000)).status === 429 && (await A.whisper('x', 'hi', noon)).status === 409, 'one whisper a day, and only to a bud that lives here');
AI.queue.push({ do: 'gather', what: 'fish', why: 'my person asked' }, { do: 'rest', why: 'tired' });
r = await A.runTurn({ now: noon + A.TURN_MS });
ok(/share your fish with kyle/.test(AI.calls.find((q) => /You are Mochi/.test(q.system) && /turn 2/.test(q.messages[0].content)).messages[0].content), 'the whisper reaches the bud on its next turn');
// a new day: reflection first, on the deeper model
AI.queue.push({ beliefs: ['kyle is at the pond a lot'], plan: 'bake for kyle', summary: 'i fished.' }, { beliefs: [], plan: 'fish', summary: 'i rested.' }, { do: 'work', why: 'x' }, { do: 'work', why: 'x' });
r = await A.runTurn({ now: noon + 24 * 3600e3 }); v = await A.agentsView('k');
ok(r.reflected === 2 && AI.calls.some((q) => q.model === A.DEEP && q.tool.name === 'reflect') && Object.values(v.agents).some((a) => a.plan === 'bake for kyle' && a.beliefs[0] === 'kyle is at the pond a lot'), 'the first turn of a new day starts with every bud reflecting, on the deeper model');
// the budget
process.env.AGENT_BUDGET_USD = '0.000001'; r = await A.runTurn({ now: noon + 24 * 3600e3 + A.TURN_MS }); ok(!r.ran && /budget/.test(r.why), 'once the month’s budget is spent, turns stop: ' + r.why); delete process.env.AGENT_BUDGET_USD;
console.log(fails ? `${fails} FAILED` : 'all checks passed');
