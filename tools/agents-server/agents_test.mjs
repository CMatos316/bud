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

// building together
c = cast(); w = A.newWorld(); w.turn = 5; c[0].a.bag = { wood: 3, stone: 2, glow: 3 }; c[1].a.bag = { wood: 4, stone: 1 };
feed = run(c, w, [['m', { do: 'build', kind: 'garden', why: 'x' }]]); ok(!feed[0].ok && /goes up at the garden by the well/.test(feed[0].text), 'a building only goes up at its own place');
c[0].a.at = c[1].a.at = 'well'; feed = run(c, w, [['m', { do: 'build', kind: 'garden', why: 'x' }]]);
ok(feed[0].ok && c[0].a.bag.wood === 0 && c[0].a.bag.stone === 1 && c[0].a.bag.glow === 3 && /still needs 1 wood, 1 stone/.test(feed[0].text) && w.projects.garden && !A.has(w, 'garden'), 'starting one takes only what it needs from your bag (four things a turn) and says what is left');
feed = run(c, w, [['k', { do: 'build', kind: 'garden', why: 'x' }]]);
ok(feed[0].ok && /finished it/.test(feed[0].text) && A.has(w, 'garden') && !w.projects.garden && w.builders.garden.join() === 'Mochi,Kyle' && c[1].a.bag.wood === 3 && /the garden was finished/.test(c[0].a.memory.at(-1).text), 'a second bud finishes it, both are named as builders, and the others hear');
for (let i = 0; i < 20; i++) run(c, w, []); ok(w.stock.berries === 12, 'with the garden, more berries grow (12 instead of 8)');
c[0].a.needs = { full: 8, cozy: 8, company: 8, purpose: 8 }; feed = run(c, w, [['m', { do: 'build', kind: 'garden', why: 'x' }]]); ok(!feed[0].ok && /already there/.test(feed[0].text), 'you cannot build a second one');
// trade
c = cast(); w = A.newWorld(); w.turn = 9; c[0].a.at = c[1].a.at = 'pond'; c[0].a.bag = { fish: 3 }; c[1].a.bag = { glow: 2 };
feed = run(c, w, [['m', { do: 'offer', to: 'Kyle', what: 'fish', n: 2, want: 'glow', m: 1, why: 'x' }]]); ok(feed[0].ok && w.offers.length === 1 && /Mochi offered you 2 fish for 1 glow/.test(c[1].a.memory.at(-1).text), 'an offer is remembered by the bud it was made to');
ok(/Offers made to you: Mochi offers 2 fish for 1 glow/.test(A.turnPrompt(c[1], { world: w, cast: c, hour: 9 }).user), 'and shown to it on its turn');
feed = run(c, w, [['k', { do: 'accept', to: 'Mochi', why: 'x' }]]); ok(feed[0].ok && c[0].a.bag.fish === 1 && c[0].a.bag.glow === 1 && c[1].a.bag.fish === 2 && c[1].a.bag.glow === 1 && !w.offers.length && w.trades === 1, 'accepting swaps the goods both ways and the offer is gone');
feed = run(c, w, [['m', { do: 'offer', what: 'fish', n: 1, want: 'glow', m: 1, why: 'x' }]]); ok(!feed[0].ok && /needs the market stall/.test(feed[0].text), 'an offer to everyone needs the market stall');
w.built.stall = 1; c[0].a.at = 'market'; feed = run(c, w, [['m', { do: 'offer', what: 'fish', n: 1, want: 'glow', m: 1, why: 'x' }]]); ok(feed[0].ok && w.offers[0].to === null, 'with a stall, an offer can be left for anyone');
feed = run(c, w, [['k', { do: 'accept', to: 'Mochi', why: 'x' }]]); ok(!feed[0].ok && /wasn’t at the market/.test(feed[0].text), 'which has to be taken up at the market');
c[1].a.at = 'market'; c[0].a.at = 'home'; feed = run(c, w, [['k', { do: 'accept', to: 'Mochi', why: 'x' }]]); ok(feed[0].ok && c[1].a.bag.fish === 3 && c[0].a.bag.glow === 2, 'and can be, even with the seller elsewhere');
c[0].a.at = 'market'; run(c, w, [['m', { do: 'offer', what: 'fish', n: 4, want: 'glow', m: 1, why: 'x' }]]); ok(w.offers.length === 0, 'you cannot offer more than you carry');
c[0].a.bag.fish = 1; run(c, w, [['m', { do: 'offer', what: 'fish', n: 1, want: 'wood', m: 4, why: 'x' }]]); for (let i = 0; i < 4; i++) { w.turn++; run(c, w, []); } ok(w.offers.length === 0, 'an offer nobody takes lapses after four turns');
// the storehouse
feed = run(c, w, [['m', { do: 'store', what: 'fish', n: 1, why: 'x' }]]); ok(!feed[0].ok && /nobody has built one/.test(feed[0].text), 'no storehouse until one is built');
w.built.storehouse = 1; c[0].a.at = c[1].a.at = 'works'; run(c, w, [['m', { do: 'store', what: 'fish', n: 3, why: 'x' }]]); ok(w.store.fish === 1 && !c[0].a.bag.fish, 'storing puts in what you actually have');
run(c, w, [['k', { do: 'take', what: 'fish', why: 'x' }]]); feed = run(c, w, [['k', { do: 'take', what: 'fish', why: 'x' }]]); ok(c[1].a.bag.fish === 4 && !feed[0].ok && w.store.fish === 0, 'anyone can take from it, one at a time, until it is empty');
// groups
for (const x of c) x.a.needs = { full: 9, cozy: 9, company: 9, purpose: 9 };
feed = run(c, w, [['m', { do: 'found', group: 'Fishing Co-op', about: 'share the catch', why: 'x' }], ['k', { do: 'join', group: 'fishing co-op', why: 'x' }]]);
ok(feed[0].ok && feed[1].ok && w.groups[0].members.map((x) => x.name).join() === 'Mochi,Kyle' && /Mochi founded a group called Fishing Co-op/.test(c[1].a.memory.at(-2).text), 'a bud founds a group, the others hear of it, and another joins');
ok(!run(c, w, [['k', { do: 'found', group: 'FISHING CO-OP', why: 'x' }]])[0].ok && !run(c, w, [['k', { do: 'join', group: 'Fishing Co-op', why: 'x' }]])[0].ok && !run(c, w, [['k', { do: 'join', group: 'Nope', why: 'x' }]])[0].ok, 'no second group of the same name, no joining twice, no joining what does not exist');
const p3 = A.turnPrompt(c[0], { world: w, cast: c, hour: 9 }); ok(/Standing on the island: the market stall, the storehouse/.test(p3.user) && /Groups: Fishing Co-op \(share the catch; members: Mochi, Kyle\)/.test(p3.user) && /In the storehouse:/.test(p3.user) && /name their price in glow/.test(p3.system) && /storehouse \(at works; needs 8 wood, 6 stone/.test(p3.system), 'a bud is shown what stands, what the store holds, the groups, what can be built, and that glow is what buds price in');

// the Charter
const three = () => [...cast(), { id: 'l', name: 'Liv', sheet: sheet('gardener'), a: A.newAgent() }];
const turnOn = (cc, ww, list) => { ww.turn++; for (const x of cc) x.a.needs = { full: 9, cozy: 9, company: 9, purpose: 9 }; return run(cc, ww, list); };   // (needs topped up: these checks are about the laws)
c = three(); w = A.newWorld(); w.turn = 20; w.today = 'd1'; w.built.storehouse = 1;
feed = turnOn(c, w, [['m', { do: 'propose', law: 'tithe', n: 20, why: 'x' }]]); ok(!feed[0].ok && /pinned at the notice board/.test(feed[0].text), 'a proposal has to be pinned at the notice board');
c[0].a.at = 'board'; feed = turnOn(c, w, [['m', { do: 'propose', law: 'tithe', n: 20, say: 'for the winter', why: 'x' }]]);
ok(feed[0].ok && w.proposals.length === 1 && w.proposals[0].yes.join() === 'm' && /Mochi proposed a law \(#1\): 20% of everything gathered/.test(c[1].a.memory.at(-1).text), 'a proposal is pinned, its proposer counts as a yes, and everyone hears');
ok(/Open proposals: #1 from Mochi: 20% of everything gathered goes to the storehouse \(1 yes, 0 no; you have NOT voted yet\)/.test(A.turnPrompt(c[1], { world: w, cast: c, hour: 9 }).user), 'every bud is shown the open proposal and whether it has voted');
turnOn(c, w, [['k', { do: 'vote', on: 1, yes: false, why: 'x' }]]); ok(w.proposals.length === 1 && w.charter.laws.length === 0, 'the vote stays open while someone has not voted');
feed = turnOn(c, w, [['k', { do: 'vote', on: 1, yes: true, why: 'x' }], ['l', { do: 'vote', on: 1, yes: true, why: 'x' }]]);
ok(!feed[0].ok && feed[1].ok && w.proposals.length === 0 && w.charter.laws.length === 1 && w.charter.laws[0].n === 1 && w.decided[0].passed && /passed and is now the law/.test(c[2].a.memory.at(-1).text), 'nobody votes twice; with two yes and one no it passes, and everyone is told');
// enforcement: the tithe
c[1].a.at = 'pond'; c[1].a.needs = { full: 9, cozy: 9, company: 9, purpose: 9 }; for (let i = 0; i < 3; i++) turnOn(c, w, [['k', { do: 'gather', why: 'x' }]]);
ok(w.store.fish === 1 && c[1].a.bag.fish === 5 && w.tithed === 1, 'the tithe is taken by the island itself: of six fish gathered at 20%, one went to the storehouse');
// ration, and keeper
c[0].a.at = 'board'; turnOn(c, w, [['m', { do: 'propose', law: 'ration', n: 1, why: 'x' }]]); turnOn(c, w, [['k', { do: 'vote', yes: true, why: 'x' }], ['l', { do: 'vote', yes: true, why: 'x' }]]);
c[2].a.at = 'works'; w.store.fish = 3; turnOn(c, w, [['l', { do: 'take', what: 'fish', why: 'x' }]]); feed = turnOn(c, w, [['l', { do: 'take', what: 'fish', why: 'x' }]]);
ok(c[2].a.bag.fish === 1 && !feed[0].ok && /already taken today/.test(feed[0].text), 'a ration is enforced: one a day and no more');
w.today = 'd2'; feed = turnOn(c, w, [['l', { do: 'take', what: 'fish', why: 'x' }]]); ok(feed[0].ok, 'and starts again the next day');
turnOn(c, w, [['m', { do: 'propose', law: 'keeper', to: 'Liv', why: 'x' }]]); turnOn(c, w, [['k', { do: 'vote', yes: true, why: 'x' }], ['l', { do: 'vote', yes: true, why: 'x' }]]);
c[1].a.at = 'works'; feed = turnOn(c, w, [['k', { do: 'take', what: 'fish', why: 'x' }]]); ok(!feed[0].ok && /only Liv may/.test(feed[0].text), 'with a storekeeper, nobody else can take');
// protect, a custom, and a failed vote
turnOn(c, w, [['m', { do: 'propose', law: 'protect', what: 'fish', why: 'x' }]]); turnOn(c, w, [['k', { do: 'vote', yes: false, why: 'x' }], ['l', { do: 'vote', yes: false, why: 'x' }]]);
ok(!w.decided[0].passed && !w.charter.laws.some((l) => l.kind === 'protect'), 'one yes and two no does not pass');
turnOn(c, w, [['m', { do: 'propose', law: 'protect', what: 'fish', why: 'x' }]]); turnOn(c, w, [['l', { do: 'vote', yes: true, why: 'x' }]]); for (let i = 0; i < 4; i++) turnOn(c, w, []);
ok(w.charter.laws.some((l) => l.kind === 'protect'), 'a vote closes after two hours even if someone never votes, and two of two voting passes');
c[1].a.at = 'pond'; c[1].a.needs = { full: 9, cozy: 9, company: 9, purpose: 9 }; feed = turnOn(c, w, [['k', { do: 'gather', what: 'fish', why: 'x' }]]); ok(!feed[0].ok && /the law says nobody gathers fish/.test(feed[0].text), 'a protected thing cannot be gathered');
c[0].a.needs = { full: 9, cozy: 9, company: 9, purpose: 9 }; turnOn(c, w, [['m', { do: 'propose', law: 'custom', about: 'nobody whistles before noon', why: 'x' }]]); turnOn(c, w, [['k', { do: 'vote', yes: true, why: 'x' }], ['l', { do: 'vote', yes: true, why: 'x' }]]);
ok(/nobody whistles before noon \(a custom: not enforced by the island\)/.test(A.turnPrompt(c[0], { world: w, cast: c, hour: 9 }).user), 'a custom is written into the Charter and marked as something only buds can mind');
// repeal, the pass rule, and bedrock
const fishLaw = w.charter.laws.find((l) => l.kind === 'protect').n;
turnOn(c, w, [['m', { do: 'propose', law: 'repeal', n: fishLaw, why: 'x' }]]); turnOn(c, w, [['k', { do: 'vote', yes: true, why: 'x' }], ['l', { do: 'vote', yes: true, why: 'x' }]]); ok(!w.charter.laws.some((l) => l.kind === 'protect'), 'a law can be repealed by a vote');
turnOn(c, w, [['m', { do: 'propose', law: 'passrule', rule: 'all', why: 'x' }]]); turnOn(c, w, [['k', { do: 'vote', yes: true, why: 'x' }], ['l', { do: 'vote', yes: true, why: 'x' }]]); ok(w.charter.rule === 'all', 'how votes pass can itself be changed by a vote');
c[0].a.needs = { full: 9, cozy: 9, company: 9, purpose: 9 }; turnOn(c, w, [['m', { do: 'propose', law: 'passrule', rule: 'half', why: 'x' }]]); turnOn(c, w, [['k', { do: 'vote', yes: true, why: 'x' }], ['l', { do: 'vote', yes: false, why: 'x' }]]);
ok(w.charter.rule === 'half' && w.decided[0].passed, 'bedrock: even under "everyone must agree", two thirds of all buds can still change the Charter');
ok(!turnOn(c, w, [['m', { do: 'propose', law: 'tithe', n: 90, why: 'x' }]])[0].ok === false && w.proposals[0].law.amt === 50, 'a tithe can never be set above half');

// what a bud is shown
c = cast(); c[1].a.at = 'pond'; c[0].a.whisper = { text: 'be nice', used: false }; c[0].a.beliefs = ['kyle shares']; c[0].a.plan = 'bake';
let p = A.turnPrompt(c[0], { world: w, cast: c, hour: 9 });
ok(/You are Mochi/.test(p.system) && /Your job on the island: baker/.test(p.system) && /always safe/.test(p.system) && /kind and suitable for all ages/.test(p.system), 'the bud is told who it is, the rules, that it is safe, and to stay kind');
ok(/Here with you: nobody/.test(p.user) && /Kyle \(fisher\) at pond/.test(p.user) && /Your person whispered to you: "be nice"/.test(p.user) && /kyle shares/.test(p.user) && /Your plan for today: bake/.test(p.user), 'and where everyone is, what they do, its plan, its beliefs and the whisper');

// what anyone watching sees: the scene the bud is told, and what the page is told the bud is doing
ok(/^It is winter; .+\. It is night, with the fire lit in the square\.$/.test(A.sceneLine(Date.parse('2026-12-04T17:00:00Z'), 21)) && /^It is summer; /.test(A.sceneLine(Date.parse('2026-07-04T17:00:00Z'), 9)) && /morning/.test(A.sceneLine(Date.parse('2026-07-04T17:00:00Z'), 9)), 'a bud is told the season, the weather the page is showing and the time of day');
p = A.turnPrompt(c[0], { world: w, cast: c, hour: 21, scene: 'It is winter; snow is falling. It is night, with the fire lit in the square.' }); ok(/^It is winter; snow is falling/.test(p.user) && /Let what you say fit that/.test(p.system), 'and to let what it says fit what is seen');
{ const cc = cast(), ww = A.newWorld(); cc[0].a.at = cc[1].a.at = 'pond'; cc[0].a.bag = { fish: 1 }; run(cc, ww, [['m', { do: 'give', to: 'Kyle', what: 'fish', why: 'x' }], ['k', { do: 'gather', why: 'x' }]]);
  ok(cc[0].a.act === 'give' && cc[0].a.with === 'k' && cc[0].a.item === 'fish' && cc[1].a.act === 'gather' && cc[1].a.item === null && cc[1].a.lastOk, 'each bud’s last action is kept in a form the page can act out: what, with whom, which thing'); }

// homes: each bud's own, going in, visiting, and not being "together" just because both are at home
{ const cc = three(), ww = A.newWorld(); ww.turn = 3; for (const x of cc) x.a.needs = { full: 8, cozy: 5, company: 5, purpose: 8 };
  let f = run(cc, ww, [['m', { do: 'talk', to: 'Kyle', say: 'hi', why: 'x' }]]); ok(!f[0].ok && cc[0].a.at === 'home:m' && cc[1].a.at === 'home:k', 'two buds each in their own home are not in the same place');
  cc[1].a.at = 'pond'; f = run(cc, ww, [['m', { do: 'go', where: 'home', to: 'Kyle', why: 'x' }]]); ok(!f[0].ok && /knocked, but nobody was in/.test(f[0].text) && cc[0].a.at === 'home:m', 'you cannot visit a bud who is out');
  f = run(cc, ww, [['k', { do: 'go', where: 'home', why: 'x' }]]); ok(f[0].ok && f[0].text === 'went home and went inside' && cc[1].a.at === 'home:k', 'going home means going inside your own');
  f = run(cc, ww, [['m', { do: 'go', where: 'home', to: 'Kyle', say: 'knock knock', why: 'x' }]]); ok(f[0].ok && cc[0].a.at === 'home:k' && /Mochi came round to visit you at home/.test(cc[1].a.memory.at(-1).text), 'visiting puts you in their home, and they remember you came');
  const pp = A.turnPrompt(cc[0], { world: ww, cast: cc, hour: 12 }); ok(/You are inside Kyle’s home\./.test(pp.user) && /Here with you: Kyle/.test(pp.user) && /Liv \(gardener\) at home/.test(pp.user), 'the visitor is told whose home it is in, who is there, and who is at their own home');
  f = run(cc, ww, [['m', { do: 'talk', to: 'Kyle', say: 'nice place', why: 'x' }], ['m2', {}]]); ok(f[0].ok, 'host and guest can talk');
  const cz = cc[0].a.needs.cozy; f = run(cc, ww, [['m', { do: 'rest', why: 'x' }]]); ok(/sat a while at Kyle’s home/.test(f[0].text) && cc[0].a.needs.cozy > cz + 1, 'resting at a friend’s home is cozy and good company');
  cc[0].a.busyUntil = 0; run(cc, ww, [['k', { do: 'go', where: 'pond', why: 'x' }]]); ok(cc[0].a.at === 'square' && /Kyle went out, so you left too/.test(cc[0].a.memory.at(-1).text), 'when the host goes out, the guest leaves too');
  cc[2].a.at = 'home:l'; const cz2 = cc[2].a.needs.cozy; run(cc, ww, [['l', { do: 'rest', why: 'x' }]]); ok(cc[2].a.needs.cozy > cz2 + 2.5, 'resting in your own home is the coziest'); }
ok(/late at night, and buds are heading home to bed/.test(A.sceneLine(Date.parse('2026-12-04T17:00:00Z'), 23)), 'late at night buds are told it is bedtime');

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
ok(/share your fish with kyle/.test(AI.calls.find((q) => /You are Mochi/.test(q.system) && /Turn 2\./.test(q.messages[0].content)).messages[0].content), 'the whisper reaches the bud on its next turn');
// a new day: reflection first, on the deeper model
AI.queue.push({ beliefs: ['kyle is at the pond a lot'], plan: 'bake for kyle', summary: 'i fished.' }, { beliefs: [], plan: 'fish', summary: 'i rested.' }, { do: 'work', why: 'x' }, { do: 'work', why: 'x' });
r = await A.runTurn({ now: noon + 24 * 3600e3 }); v = await A.agentsView('k');
ok((await A.homeLife('m')) && typeof (await A.homeLife('m')).in === 'boolean' && (await A.homeLife('zzz')) === null, 'a home’s page can ask whether its bud is in');
ok(r.reflected === 2 && AI.calls.some((q) => q.model === A.DEEP && q.tool.name === 'reflect') && Object.values(v.agents).some((a) => a.plan === 'bake for kyle' && a.beliefs[0] === 'kyle is at the pond a lot'), 'the first turn of a new day starts with every bud reflecting, on the deeper model');
// the budget
process.env.AGENT_BUDGET_USD = '0.000001'; r = await A.runTurn({ now: noon + 24 * 3600e3 + A.TURN_MS }); ok(!r.ran && /budget/.test(r.why), 'once the month’s budget is spent, turns stop: ' + r.why); delete process.env.AGENT_BUDGET_USD;

// the weekend poll and the week's experiment
const X = await import('../../lib/experiments.js'), D = await import('../royal-server/fakediscord.mjs');
const sat = Date.parse('2026-12-12T15:30:00Z'), mon = Date.parse('2026-12-14T13:30:00Z'), rem = (a, t, text) => a.memory.push({ t, text });
c = three(); w = A.newWorld(); w.turn = 50; w.store = { fish: 6 }; w.built = { storehouse: 1, lamp: 2 }; let n0 = D.posted.length;
r = await X.experimentsTick(w, c, sat - 3600e3, { remember: rem }); ok(!r.posted && D.posted.length === n0, 'no poll before 10am on Saturday');
r = await X.experimentsTick(w, c, sat, { remember: rem }); const pm = D.posted.at(-1);
ok(r.posted && pm.path === '/channels/C/messages' && pm.body.poll.answers.length === 4 && pm.body.poll.answers.every((x) => x.poll_media.text.length <= 55) && pm.body.poll.duration === 44 && pm.body.allowed_mentions.parse.length === 0 && w.poll.options.at(-1) === 'rest', 'on Saturday Bud posts a four-way poll in #buds, pinging nobody, with "leave them be" always an option');
await X.experimentsTick(w, c, sat + 3600e3, { remember: rem }); ok(D.posted.length === n0 + 1, 'only one poll a week');
ok(Object.values(X.EXPERIMENTS).every((e) => e.title.length <= 55 && e.expect), 'every experiment has a title short enough for a poll and something we expect to see');
w.poll.options = ['storm', 'lean', 'quiet', 'rest']; D.setPollCounts([{ id: 1, count: 3 }, { id: 2, count: 1 }]);
r = await X.experimentsTick(w, c, mon, { remember: rem, rand: () => 0 });
ok(r.started === 'storm' && w.exp.id === 'storm' && w.store.fish === 3 && !w.built.lamp && /Nobody was hurt/.test(c[0].a.memory.at(-1).text) && /A storm.*3 of 4 votes/.test(D.posted.at(-1).body.content) && w.poll.counted, 'on Monday the winner starts: the storm halves the store, puts the lamps out, every bud is told, and Bud announces it');
ok((await X.experimentsTick(w, c, mon + 3600e3, { remember: rem })).started === undefined, 'and it is only counted once');
const m0 = X.measure(w, c); ok(m0.buds === 3 && m0.store === 3 && m0.laws === 0 && m0.gini === 0, 'the island is measured in a few numbers for the before and after');
// what each ongoing experiment changes
const withExp = (id, extra = {}) => { const ww = A.newWorld(); ww.turn = 60; ww.lastTurnAt = mon; ww.exp = { id, until: mon + 7 * 864e5, ...extra }; return ww; };
c = three(); w = withExp('lean'); w.stock.fish = 0; turnOn(c, w, []); turnOn(c, w, []); ok(w.stock.fish === 1 && A.expOf(w) === 'lean', 'a lean week: things grow back half as fast');
w = withExp('plenty'); w.stock.fish = 0; turnOn(c, w, []); ok(w.stock.fish === 2, 'a week of plenty: twice as fast');
w = withExp('quiet'); c[0].a.at = c[1].a.at = 'pond'; feed = turnOn(c, w, [['m', { do: 'talk', to: 'Kyle', say: 'hello', why: 'x' }], ['k', { do: 'gather', say: 'fish!', why: 'x' }]]); ok(!feed[0].ok && /nobody can speak/.test(feed[0].text) && feed[1].say === '', 'a quiet week: nobody speaks, whatever they try');
w = withExp('decree'); w.built.storehouse = 1; for (let i = 0; i < 3; i++) turnOn(c, w, [['k', { do: 'gather', why: 'x' }]]); ok(w.store.fish === 2 && w.charter.laws.length === 0, 'a decree: 40% goes to the storehouse though no law says so');
w = withExp('lean'); w.exp.until = mon - 1; ok(A.expOf(w) === null, 'an experiment stops by itself after its week');
ok(/This week on the island: a quiet week/.test(A.turnPrompt(c[0], { world: withExp('quiet'), cast: c, hour: 9 }).user), 'buds are told what is different this week');
// a whole turn under an experiment: who thinks on which model, and what is written down for later
const wref = F.db().collection('guilds').doc('G').collection('meta').doc('agentWorld'), cur = (await wref.get()).data();
const tue = Date.parse('2026-12-15T17:00:00Z'); await wref.set({ ...cur, lastTurnAt: 0, reflected: '2026-12-15', exp: { id: 'minds', key: 'k', until: tue + 864e5, minds: ['m'] }, bill: { month: '', usd: 0, calls: 0 } });
AI.queue.push({ do: 'rest', why: 'x' }, { do: 'rest', why: 'x' }); const before = AI.calls.length; r = await A.runTurn({ now: tue });
const models = AI.calls.slice(before).map((q) => q.model).sort().join();
const logDoc = (await F.db().collection('guilds').doc('G').collection('islandLog').doc(String(r.turn).padStart(6, '0')).get()).data(), dayDoc = (await F.db().collection('guilds').doc('G').collection('islandDays').doc('2026-12-15').get()).data();
ok(r.ran && models === [A.DEEP, A.FAST].sort().join() && logDoc.acts.length === 2 && logDoc.exp === 'minds' && logDoc.acts.some((x) => x.model === A.DEEP) && dayDoc.buds === 2 && 'gini' in dayDoc, '“bigger minds”: the chosen bud thinks on the deeper model; every decision and the day’s numbers are logged');
// the island's clock: short turns while someone watches
c = cast(); w = A.newWorld(); w.turn = 1; c[0].a.at = 'pond'; c[0].a.needs = { full: 9, cozy: 9, company: 9, purpose: 9 }; w.stock.fish = 3;
feed = A.resolve(w, c, new Map([['m', { do: 'gather', why: 'x' }]]), ['m'], 2);
ok(c[0].a.bag.fish === 2 && c[0].a.busyUntil === 32 && w.clock === 2 && Math.abs(c[0].a.needs.full - (9 - 0.35 * 2 / 30)) < 0.002 && Math.abs(w.stock.fish - (1 + 2 / 30)) < 0.002, 'a two-minute turn is a small step: feelings slip and fish grow back a fifteenth as much, and gathering keeps the bud busy for half an hour');
const wref2 = F.db().collection('guilds').doc('G').collection('meta').doc('agentWorld'), cur2 = (await wref2.get()).data(), t0 = Date.parse('2026-12-16T17:00:00Z');
await wref2.set({ ...cur2, exp: null, lastTurnAt: t0 - 31 * 60e3, reflected: '2026-12-16', bill: { month: '', usd: 0, calls: 0 }, fast: null });
AI.queue.push({ do: 'rest', why: 'x' }, { do: 'go', where: 'square', why: 'x' }); r = await A.runTurn({ now: t0 }); ok(r.ran && !r.fast && r.minutes === 30, 'with nobody watching, a turn covers half an hour');
ok((await A.runTurn({ now: t0 + 2 * 60e3 })).why === 'too soon', 'and the next is not due two minutes later');
await A.touchWatch(t0 + 2 * 60e3); let n1 = AI.calls.length; AI.queue.push({ do: 'talk', to: 'Mochi', say: 'hi', why: 'x' }, { do: 'rest', why: 'x' });
r = await A.runTurn({ now: t0 + 2 * 60e3 + 5e3 }); const asked = AI.calls.length - n1;
ok(r.ran && r.fast && r.minutes === 2 && asked === 1 && r.acted === 1, 'once someone is watching, a two-minute turn runs, and the bud that is busy resting is not asked (so it costs less)');
AI.queue.length = 0; ok((await A.runTurn({ now: t0 + 3 * 60e3 })).why === 'too soon' && (await A.runTurn({ now: t0 + 9 * 60e3 })).why === 'too soon', 'not faster than every two minutes, and it drops back to half-hourly once the watcher has gone');
await wref2.set({ ...(await wref2.get()).data(), fast: { day: '2026-12-16', n: A.FAST_PER_DAY } }); await A.touchWatch(t0 + 12 * 60e3); ok((await A.runTurn({ now: t0 + 12 * 60e3 + 5e3 })).why === 'too soon', 'after the day’s allowance of fast turns, watching no longer speeds it up');
console.log(fails ? `${fails} FAILED` : 'all checks passed');
