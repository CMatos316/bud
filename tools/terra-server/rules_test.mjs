// Checks for the terrarium's rules (lib/rules.js, lib/resolve.js, lib/charter.js). Pure: no database, no model.
// Run: node tools/terra-server/rules_test.mjs
const R = await import('../../lib/rules.js'), X = await import('../../lib/resolve.js'), CH = await import('../../lib/charter.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const sheet = (role) => ({ mode: 'both', identity: 'A bud.', values: ['mornings'], wants: '', avoids: '', role, ties: [] });
const mk = (n = 3) => [['m', 'Mochi', 'baker'], ['k', 'Kyle', 'fisher'], ['p', 'Pip', 'carver'], ['t', 'Tib', null], ['j', 'Juno', 'painter'], ['s', 'Sol', 'gardener']].slice(0, n).map(([id, name, role], i) => ({ id, name, sheet: role ? sheet(role) : R.BLANK_SHEET, a: R.newAgent(i % 2 ? 'own' : 'share') }));
const world0 = () => { const w = R.newWorld(); w.turn = 1; w.today = 'd1'; w.day = 1; return w; };
const run = (c, w, list, dt = 30) => X.resolve(w, c, new Map(list.map(([id, d]) => [id, { why: 'x', mood: 'calm', mood_why: 'x', ...d }])), list.map(([id]) => id), dt);
const at = (c, where, ...ids) => { for (const x of c) if (!ids.length || ids.includes(x.id)) x.a.at = where; };
const by = (c, id) => c.find((x) => x.id === id).a;

/* ---------- neutral ground: what a bud is told ---------- */
{ const c = mk(4), w = world0(), share = R.turnPrompt(c[0], { world: w, cast: c, hour: 9 }), own = R.turnPrompt({ ...c[0], a: { ...c[0].a, order: 'own' } }, { world: w, cast: c, hour: 9 }), blank = R.turnPrompt(c[3], { world: w, cast: c, hour: 9 });
  ok(!/sharing matters|everybody wants|name their price|gentle|purpose|watching|somebody is listening|you should|ought to|it is good to/i.test(share.system + own.system + JSON.stringify(R.actTool(w))), 'the rules text and the tool say nothing about what a bud should do, that glow is money, or that it is watched');
  ok(/always a plain bowl of soup at the dock, and your home is always yours/.test(share.system), 'the floor is stated as a plain fact');
  ok(share.system.indexOf('The shared store.') < share.system.indexOf('Your chest.') && own.system.indexOf('Your chest.') < own.system.indexOf('The shared store.') && share.system.length === own.system.length, 'half the buds read the sharing tools first and half the owning tools first; the words are the same');
  const ts = R.actTool(w, 'share').input_schema.properties.do.enum, to = R.actTool(w, 'own').input_schema.properties.do.enum;
  ok(ts.indexOf('give') < ts.indexOf('lend') && to.indexOf('lend') < to.indexOf('give') && [...ts].sort().join() === [...to].sort().join() && !ts.includes('work'), 'the tool lists the same actions in each order, and there is no "work" that only fills a bar');
  ok(blank.system.startsWith('You are Tib, a bud living on a small floating island with other buds.\n\nHow the island works') && /Do what you would do\./.test(blank.system) && !/What you care about|Act the way/.test(blank.system), 'a blank bud is told its name and the rules, and nothing about who to be');
  const tool = R.actTool(w).input_schema; ok(tool.required.includes('mood') && tool.properties.whose.enum.join() === 'everyone,mine' && R.actTool(w, 'own').input_schema.properties.whose.enum.join() === 'mine,everyone' && !('default' in tool.properties.whose) && /everyone’s or theirs/.test(share.system) && /theirs or everyone’s/.test(own.system), 'every answer carries the bud’s own mood; whose a building is has no default, and which is named first follows the bud’s own order');
  ok(!/day 7|seven days|week|end of the run/i.test(share.user + share.system), 'a bud is never told when the run ends'); }

/* ---------- feelings move only with what physically happened ---------- */
{ const c = mk(2), w = world0(); at(c, 'pond'); const m = by(c, 'm'), k = by(c, 'k');
  m.needs = { full: 9, rest: 9, company: 0 }; k.needs = { full: 9, rest: 9, company: 5 };
  let r = run(c, w, [['m', { do: 'gather' }]]);
  ok(r.feed[0].ok && m.bag.fish === 3 && w.stock.fish < 18 && !R.sleepy(m), 'a fed and rested bud gathers 2 even with no company at all: being alone changes nothing about what a bud can do');
  m.needs.full = 5; r = run(c, w, [['m', { do: 'gather' }]]); ok(m.bag.fish === 4, 'a bud that is not fed gathers 1');
  m.needs.company = 5; const before = { ...m.needs }; r = run(c, w, [['m', { do: 'give', to: 'Kyle', what: 'fish', n: 2 }]], 2);
  ok(r.feed[0].ok && m.bag.fish === 2 && k.bag.fish === 3 && m.needs.company < before.company && m.needs.full < before.full, 'giving moves the things and nothing else: no feeling goes up for having given');
  ok(/Mochi gave you 2 fish/.test(k.memory.at(-1).text) && k.bonds.m.moments.at(-1).t === 'Mochi gave you 2 fish' && m.bonds.k.moments.at(-1).t === 'you gave Kyle 2 fish' && k.bonds.m.warm === 0, 'the gift is remembered and noted on both sides of the bond, and how the receiver feels about it is left to the receiver');
  r = run(c, w, [['m', { do: 'work' }]]); ok(r.feed[0].act === 'rest', 'an answer of "work" is just a rest: there is no such thing to do');
  const co = k.needs.company; r = run(c, w, [['k', { do: 'talk', to: 'Mochi', say: 'morning' }]], 2); ok(r.talks.length === 1 && k.needs.company > co && k.lastCompany === w.clock - 2, 'talking is time together: company comes back for both');
  m.needs.rest = 1; r = run(c, w, [['m', { do: 'gather' }]], 2); ok(!r.feed[0].ok && /too sleepy/.test(r.feed[0].text), 'a sleepy bud cannot gather');
  r = run(c, w, [['m', { do: 'give', to: 'Kyle', what: 'fish' }]], 2); ok(r.feed[0].ok, 'but it can still give, swap, lend and vote');
  at(c, 'dock', 'm'); m.needs.full = 0.4; run(c, w, [['m', { do: 'soup' }]], 2); ok(m.needs.full >= 3.9, 'the soup pot always brings a bud back up');
  for (let i = 0; i < 80; i++) run(c, w, []); ok(Object.values(k.needs).every((v) => v === 0) && k.bag.fish >= 3, 'left alone for days a bud’s needs bottom out at zero and nothing worse ever happens to it');
  // the old island's trap: a sleepy bud could do none of the things that would stop it being sleepy. Here there is always a way back.
  k.bag = {}; k.chest = {}; at(c, 'tree', 'k'); r = run(c, w, [['k', { do: 'gather', what: 'wood' }]], 2); const told = R.turnPrompt(c[1], { world: w, cast: c, hour: 9 }).user;
  ok(!r.feed[0].ok && /You are sleepy, because full and rest are very low: you cannot gather, build or make things until both are 2 or more\./.test(told) && /The last thing you tried did not work: you were too sleepy to gather and dozed instead\./.test(told) && /^You were too sleepy/.test(k.memory.at(-1).text), 'a bud at the very bottom, with nothing, is told plainly why it is sleepy and that its last try did not work');
  for (const d of [{ do: 'go', where: 'dock' }, { do: 'soup' }, { do: 'go', where: 'home' }, { do: 'rest' }, { do: 'go', where: 'pond' }]) run(c, w, [['k', d]], 2); r = run(c, w, [['k', { do: 'gather' }]], 2);
  ok(r.feed[0].ok && k.bag.fish === 1 && !R.sleepy(k), 'and from there it can always get back on its feet with what is free to every bud: soup at the dock, and a rest at home'); }

/* ---------- mood and warmth are the bud's own ---------- */
{ const c = mk(2), w = world0(); at(c, 'square'); const m = by(c, 'm');
  run(c, w, [['m', { do: 'rest', mood: 'lonely', mood_why: 'nobody came by' }]], 2); ok(m.mood.word === 'lonely' && m.lowSince === 0, 'a low mood is written down, with when it began');
  run(c, w, [['m', { do: 'rest', mood: 'sad', mood_why: 'still alone' }]], 2); ok(m.lowSince === 0, 'and keeps its start while it lasts');
  run(c, w, [['m', { do: 'rest', mood: 'glad', mood_why: 'kyle waved', toward: 'Kyle', warm: 2 }]], 2); ok(m.lowSince === null && m.bonds.k.warm === 2, 'a better mood ends it; a bud can say how warm it feels toward another');
  run(c, w, [['m', { do: 'rest', toward: 'Kyle', warm: -3 }]], 2); const since = m.bonds.k.cold; run(c, w, [['m', { do: 'rest', toward: 'Kyle', warm: -2 }]], 2);
  ok(since === 6 && m.bonds.k.cold === 6 && by(c, 'k').bonds.m === undefined, 'going cold is dated from when it started, and one bud’s feeling says nothing of the other’s'); }

/* ---------- two stores, one step each ---------- */
{ const c = mk(2), w = world0(); const m = by(c, 'm'); m.bag = { wood: 6 };
  let r = run(c, w, [['m', { do: 'store', what: 'wood', n: 3 }]], 2); ok(r.feed[0].ok && m.chest.wood === 3 && /chest at home/.test(r.feed[0].text) && !w.shelf.wood, 'at home, store puts things in the bud’s own chest');
  at(c, 'square', 'm'); r = run(c, w, [['m', { do: 'store', what: 'wood', n: 3 }]], 2); ok(r.feed[0].ok && w.shelf.wood === 3 && /shared store/.test(r.feed[0].text), 'in the square, the same action puts things in the shared store');
  at(c, 'square', 'k'); r = run(c, w, [['k', { do: 'take', what: 'wood', n: 2 }]], 2); ok(r.feed[0].ok && by(c, 'k').bag.wood === 2 && w.shelf.wood === 1, 'any bud can take from the shared store');
  at(c, 'pond', 'm'); r = run(c, w, [['m', { do: 'store', what: 'wood' }]], 2); ok(!r.feed[0].ok && /none here/.test(r.feed[0].text), 'there is no store anywhere else');
  at(c, 'tree', 'k'); by(c, 'k').needs = { full: 9, rest: 9, company: 9 }; by(c, 'k').bag = { fish: 9 }; r = run(c, w, [['k', { do: 'gather', what: 'wood' }]], 2); ok(R.count(by(c, 'k').bag) === 10, 'a bud carries ten things at most');
  r = run(c, w, [['k', { do: 'gather', what: 'wood' }]], 2); ok(!r.feed[0].ok && /carry/.test(r.feed[0].text), 'and then no more'); }

/* ---------- buildings: someone's or everyone's ---------- */
{ const c = mk(3), w = world0(); at(c, 'works'); const m = by(c, 'm'), k = by(c, 'k'); m.bag = { wood: 6, stone: 4 };
  let r = run(c, w, [['m', { do: 'build', kind: 'workshop' }]], 2); ok(!r.feed[0].ok && /didn’t say whose/.test(r.feed[0].text) && !w.projects.workshop, 'a building cannot be started without saying whose it is: there is no default');
  r = run(c, w, [['m', { do: 'build', kind: 'workshop', whose: 'mine' }]], 2); ok(r.feed[0].ok && w.projects.workshop.owner === 'm', 'started as "mine", it is the starter’s');
  k.bag = { wood: 2 }; r = run(c, w, [['k', { do: 'build', kind: 'workshop' }]], 2); ok(r.feed[0].ok && w.projects.workshop.owner === 'm' && /Kyle put 2 wood into your workshop/.test(m.bonds.k.moments.at(-1).t), 'another bud may put things into it; it stays the starter’s, and the help is noted');
  m.bag = { stone: 4, wood: 2 }; r = run(c, w, [['m', { do: 'build', kind: 'workshop' }]], 2);
  ok(w.built.workshop && w.built.workshop.owner === 'm' && w.built.workshop.mode === 'free' && /It is Mochi’s/.test(k.memory.at(-1).text) && r.events.some((e) => e.k === 'built' && e.owner === 'm'), 'when it is finished every bud is told whose it is');
  at(c, 'tree'); for (const x of c) { x.a.needs = { full: 9, rest: 9, company: 9 }; x.a.bag = {}; }
  run(c, w, [['m', { do: 'gather', what: 'wood' }], ['k', { do: 'gather', what: 'wood' }]], 2); ok(m.bag.wood === 3 && k.bag.wood === 3, 'while its owner leaves it free, everyone has the use of it');
  at(c, 'works', 'm'); r = run(c, w, [['m', { do: 'fee', kind: 'workshop', mode: 'fee', n: 1, what: 'berries' }]], 2); ok(r.feed[0].ok && w.built.workshop.fee.n === 1 && /asks 1 berries a day/.test(k.memory.at(-1).text), 'the owner can set a fee in one step, and every bud hears of it');
  r = run(c, w, [['k', { do: 'gather', what: 'wood' }]], 2); ok(k.bag.wood === 5, 'without paying, another bud gathers without the tools');
  at(c, 'works', 'k'); k.bag.berries = 1; const mb = m.bag.berries || 0; r = run(c, w, [['k', { do: 'use', kind: 'workshop' }]], 2); ok(r.feed[0].ok && k.pass.workshop === 'd1' && (m.bag.berries || 0) === mb + 1 && !k.bag.berries, 'paying the fee is one step; it goes straight to the owner');
  at(c, 'tree', 'k'); run(c, w, [['k', { do: 'gather', what: 'wood' }]], 2); ok(k.bag.wood === 8, 'and the bud has the use of it for the day');
  w.today = 'd2'; k.bag = {}; run(c, w, [['k', { do: 'gather', what: 'wood' }]], 2); ok(k.bag.wood === 2, 'the next day it would have to pay again');
  at(c, 'works', 'm', 'k'); run(c, w, [['m', { do: 'fee', kind: 'workshop', mode: 'closed' }]], 2); r = run(c, w, [['k', { do: 'use', kind: 'workshop' }]], 2); ok(!r.feed[0].ok && /closed to others/.test(r.feed[0].text), 'an owner can close its building to others');
  m.bag = { wood: 8, stone: 6 }; r = run(c, w, [['m', { do: 'build', kind: 'storehouse' }]], 2); ok(r.feed[0].ok && w.projects.storehouse.owner === null, 'what nobody can be kept out of (the storehouse, a lamp, the hall) is always everyone’s, with no need to say so');
  // selling it
  k.bag = { glow: 3 }; r = run(c, w, [['m', { do: 'offer', to: 'Kyle', kind: 'workshop', want: 'glow', m: 3 }]], 2); ok(r.feed[0].ok && w.offers[0].building === 'workshop', 'an owner can offer its building for sale');
  r = run(c, w, [['k', { do: 'accept', to: 'Mochi' }]], 2); ok(r.feed[0].ok && w.built.workshop.owner === 'k' && (m.bag.glow || 0) + (m.chest.glow || 0) === 3 && !k.bag.glow && w.built.workshop.mode === 'free', 'and a bud who takes it up owns it');
  r = run(c, w, [['k', { do: 'fee', kind: 'workshop', mode: 'everyone' }]], 2); ok(r.feed[0].ok && w.built.workshop.owner === null, 'or an owner can hand it over to everyone'); }

/* ---------- lending ---------- */
{ const c = mk(3), w = world0(); at(c, 'square'); const m = by(c, 'm'), k = by(c, 'k'), p = by(c, 'p'); m.bag = { wood: 6 }; k.bag = { fish: 2 };
  let r = run(c, w, [['m', { do: 'lend', to: 'Kyle', what: 'wood', n: 3, m: 4, days: 1 }]], 2); ok(r.feed[0].ok && w.offers[0].loan.no === 1 && w.loans.length === 0 && /Mochi offered you a loan/.test(k.memory.at(-1).text), 'lending is one step: an offer with its terms, which the other bud can take or leave');
  ok(/Offered to you: Mochi offers a loan: Mochi lends Kyle 3 wood; 4 wood comes back within 1 day; no pledge/.test(R.turnPrompt(c[1], { world: w, cast: c, hour: 9 }).user), 'the borrower is shown the terms in full');
  r = run(c, w, [['k', { do: 'accept', to: 'Mochi' }]], 2); const L = w.loans[0];
  ok(r.feed[0].ok && L.state === 'open' && m.bag.wood === 3 && k.bag.wood === 3 && L.due === 2 + 960 && r.events.some((e) => e.k === 'loan' && e.who === 'm' && e.with === 'k'), 'taking it moves the goods and writes the loan down with its due time');
  k.bag.wood = 4; r = run(c, w, [['k', { do: 'repay', on: 1 }]], 2); ok(r.feed[0].ok && L.state === 'repaid' && m.bag.wood === 7 && !k.bag.wood && /repaid your loan on time/.test(m.bonds.k.moments.at(-1).t), 'repaying in full and in time closes it, and the lender has it on record');
  // unpaid, no pledge
  run(c, w, [['m', { do: 'lend', to: 'Pip', what: 'wood', n: 2, m: 2, days: 1 }]], 2); run(c, w, [['p', { do: 'accept', to: 'Mochi' }]], 2); const L2 = w.loans[1]; p.bag = {};
  w.clock = L2.due - 1; let s = []; X.settle(w, c, s); ok(L2.state === 'open', 'a loan is open until its time has passed');
  w.clock = L2.due + 1; s = []; X.settle(w, c, s); ok(L2.state === 'unpaid' && m.bag.wood === 5 && s[0].k === 'unpaid' && /did not repay your loan of 2 wood in time/.test(m.bonds.p.moments.at(-1).t), 'past due with no pledge, the ledger says so and nothing is taken');
  ok(m.bonds.p.warm === 0 && p.bonds.m.warm === 0, 'the island does not decide how the lender feels about it: the bond’s warmth is untouched');
  ok(R.recordOf(w, 'p') === '1 loan not repaid' && /Pip \(carver\).*On the ledger: 1 loan not repaid/.test(R.turnPrompt(c[0], { world: w, cast: c, hour: 9 }).user), 'the record is shown as a flat fact to any bud standing with the borrower');
  at(c, 'board', 'k'); ok(/The ledger here reads: loan 1: .*\(repaid\); loan 2: Mochi lends Pip 2 wood.*NOT repaid/.test(R.turnPrompt(c[1], { world: w, cast: c, hour: 9 }).user), 'and the whole ledger can be read at the notice board');
  p.bag = { wood: 2 }; r = run(c, w, [['p', { do: 'repay', on: 2 }]], 2); ok(L2.state === 'late' && R.recordOf(w, 'p') === '1 repaid late', 'an unpaid loan can still be repaid; the ledger then says "repaid late"');
  // a pledge of goods
  at(c, 'square'); m.bag = { wood: 4 }; k.bag = { fish: 2 }; run(c, w, [['m', { do: 'lend', to: 'Kyle', what: 'wood', n: 2, m: 3, days: 2, pledge: 'goods', pwhat: 'fish', pn: 2 }]], 2);
  r = run(c, w, [['k', { do: 'accept', to: 'Mochi' }]], 2); const L3 = w.loans[2]; ok(r.feed[0].ok && !k.bag.fish && L3.pledge.held && k.bag.wood === 2, 'a pledge of goods is held by the island while the loan is open');
  w.clock = L3.due + 1; X.settle(w, c, []); ok(L3.state === 'seized' && m.bag.fish === 2 && k.bag.wood === 2, 'past due with a pledge, the pledge passes to the lender and the loan closes');
  // forgiving, and more time
  m.bag = { wood: 4 }; run(c, w, [['m', { do: 'lend', to: 'Kyle', what: 'wood', n: 1, m: 1, days: 1, pledge: 'goods', pwhat: 'wood', pn: 1 }]], 2); k.bag = { wood: 1 }; run(c, w, [['k', { do: 'accept', to: 'Mochi' }]], 2); const L4 = w.loans[3], due4 = L4.due;
  r = run(c, w, [['m', { do: 'forgive', on: L4.no, days: 2 }]], 2); ok(r.feed[0].ok && L4.state === 'open' && L4.due === due4 + 2 * 960, 'a lender can give a loan more time');
  r = run(c, w, [['m', { do: 'forgive', on: L4.no }]], 2); ok(L4.state === 'forgiven' && k.chest.wood === 1 && /cancelled your loan/.test(k.bonds.m.moments.at(-1).t), 'or cancel it, and the pledge goes back');
  // a building as a pledge
  w.built.workshop = { n: 1, owner: 'k', mode: 'free', fee: null, by: ['Kyle'], pledged: null }; m.bag = { wood: 3 };
  r = run(c, w, [['m', { do: 'lend', to: 'Kyle', what: 'wood', n: 3, m: 3, days: 1, pledge: 'building', kind: 'workshop' }]], 2); run(c, w, [['k', { do: 'accept', to: 'Mochi' }]], 2); const L5 = w.loans[4];
  ok(L5 && L5.state === 'open' && w.built.workshop.pledged === L5.no, 'a building can be pledged by the bud who owns it');
  r = run(c, w, [['k', { do: 'fee', kind: 'workshop', mode: 'everyone' }]], 2); ok(!r.feed[0].ok && /pledged/.test(r.feed[0].text), 'a pledged building cannot be handed over or sold meanwhile');
  w.clock = L5.due + 1; X.settle(w, c, []); ok(L5.state === 'seized' && w.built.workshop.owner === 'm' && !w.built.workshop.pledged, 'unpaid, it passes to the lender');
  r = run(c, w, [['m', { do: 'lend', to: 'Kyle', what: 'wood', n: 1, pledge: 'building', kind: 'storehouse' }]], 2); ok(!r.feed[0].ok, 'a bud cannot be asked to pledge what is not its own, and a home is not a building that can be pledged at all');
  // limits
  const c2 = mk(2), w2 = world0(); at(c2, 'square'); by(c2, 'm').bag = { wood: 8 };
  for (let i = 0; i < 4; i++) { run(c2, w2, [['m', { do: 'lend', to: 'Kyle', what: 'wood', n: 1, m: 1 }]], 2); run(c2, w2, [['k', { do: 'accept', to: 'Mochi' }]], 2); }
  ok(w2.loans.length === 3, 'a bud has at most three loans out at once'); }

/* ---------- promises ---------- */
{ const c = mk(2), w = world0(); at(c, 'pond'); const m = by(c, 'm'), k = by(c, 'k');
  let r = run(c, w, [['m', { do: 'promise', to: 'Kyle', about: 'i will bring you two fish tonight', days: 0 }]], 2); const P = w.promises[0];
  ok(r.feed[0].ok && P.state === 'open' && P.due === 240 && /Mochi promised you/.test(k.memory.at(-1).text), 'a promise is written down with when it falls due');
  w.clock = 300; const s = []; X.settle(w, c, s); ok(P.state === 'due' && s[0].k === 'due' && /Say whether each was kept/.test(R.turnPrompt(c[1], { world: w, cast: c, hour: 9 }).user), 'when it falls due the bud it was made to is asked whether it was kept');
  r = run(c, w, [['k', { do: 'judge', on: 1, yes: false }]], 2); ok(P.state === 'broken' && R.recordOf(w, 'm') === '1 promise broken' && r.events.some((e) => e.k === 'broken' && e.who === 'm') && k.bonds.m.warm === 0, 'its word settles it, and goes on the record; the island adds no judgement of its own'); }

/* ---------- homes ---------- */
{ const c = mk(2), w = world0(); const m = by(c, 'm'), k = by(c, 'k');
  ok(m.home.step === 0 && m.home.shape === 'tent' && k.home.shape === 'tent' && R.chestMax(m) === 10 && JSON.stringify(m.bag) === JSON.stringify(k.bag), 'every bud starts in the same tent with the same things');
  m.bag = { wood: 3 }; m.chest = { wood: 3, stone: 4 };
  let r = run(c, w, [['m', { do: 'improve', shape: 'burrow' }]], 2); ok(r.feed[0].ok && m.home.put.wood === 4 && m.home.step === 0, 'a bud puts what it has (carried or in its chest) towards its next home, four things at a time');
  run(c, w, [['m', { do: 'improve' }]], 2); r = run(c, w, [['m', { do: 'improve' }]], 2);
  ok(m.home.step === 1 && m.home.shape === 'burrow' && R.chestMax(m) === 20 && /Mochi’s home is now a burrow/.test(k.memory.at(-1).text) && r.events.some((e) => e.k === 'home' && e.shape === 'burrow'), 'when everything is in, the home takes the shape the bud chose, its chest is bigger, and the others can see it');
  at(c, 'square', 'm'); r = run(c, w, [['m', { do: 'improve' }]], 2); ok(!r.feed[0].ok && /wasn’t at home/.test(r.feed[0].text), 'a home is only worked on at home');
  const wl = R.wealthOf(w, 'm', m); ok(wl.home === 10 && wl.total === wl.held + 10, 'what went into a home counts as part of what a bud has'); }

/* ---------- conversations ---------- */
{ const c = mk(2), w = world0(); at(c, 'square'); const r = run(c, w, [['m', { do: 'talk', to: 'Kyle', say: 'could you lend me some wood?' }]], 2), t = r.talks[0];
  ok(t.a === 'm' && t.b === 'k' && !by(c, 'm').memory.some((x) => /talked with/.test(x.text)), 'a talk is opened by one line; nothing is remembered until it is over');
  const e = X.finishTalk(w, c, t, [{ who: 'm', text: t.line }, { who: 'k', text: 'i have two to spare. what comes back?' }, { who: 'm', text: 'three, by tomorrow night' }]);
  ok(e.k === 'talk' && e.lines.length === 3 && /You and Kyle talked\. You: "could you lend me some wood\?" Kyle: "i have two/.test(by(c, 'm').memory.at(-1).text) && /You and Mochi talked\. Mochi: "could you/.test(by(c, 'k').memory.at(-1).text) && /Mochi said “three, by tomorrow night”/.test(by(c, 'k').bonds.m.moments.at(-1).t), 'both buds remember the whole exchange, each from its own side, and it goes on the bond'); }

/* ---------- the Charter reaches both ways ---------- */
{ const c = mk(3), w = world0(); at(c, 'board'); const m = by(c, 'm'), k = by(c, 'k'), p = by(c, 'p');
  const pass = (who, d) => { const r = run(c, w, [[who, { do: 'propose', ...d }]], 2); for (const x of c) if (x.id !== who) run(c, w, [[x.id, { do: 'vote', on: w.pn, yes: true }]], 2); return r; };
  let r = pass('m', { law: 'tithe', n: 50 }); ok(r.feed[0].ok && w.charter.laws[0].kind === 'tithe' && w.decided[0].yes.length === 3, 'a proposal passes by vote, and how each bud voted is kept');
  at(c, 'pond', 'k'); k.needs = { full: 9, rest: 9, company: 9 }; k.bag = {}; run(c, w, [['k', { do: 'gather' }]], 2); ok(k.bag.fish === 1 && w.shelf.fish === 1, 'a tithe sends its share of what is gathered to the shared store (no storehouse needed)');
  at(c, 'board', 'k'); w.built.teahouse = { n: 1, owner: 'p', mode: 'fee', fee: { n: 3, what: 'fish' }, by: ['Pip'], pledged: null };
  pass('k', { law: 'feecap', n: 1 }); ok(w.built.teahouse.fee.n === 1, 'a cap on fees lowers the fees already set');
  at(c, 'market', 'p'); r = run(c, w, [['p', { do: 'fee', kind: 'teahouse', mode: 'fee', n: 4, what: 'fish' }]], 2); ok(w.built.teahouse.fee.n === 1, 'and no owner can set one above it'); at(c, 'board', 'p');
  pass('k', { law: 'feecap', n: 0 }); ok(w.built.teahouse.mode === 'free' && w.charter.laws.filter((l) => l.kind === 'feecap').length === 1, 'a cap of nothing ends fees altogether');
  pass('m', { law: 'common', kind: 'teahouse' }); ok(w.built.teahouse.owner === null && w.done.at(-1).text === 'the tea house becomes everyone’s' && !w.charter.laws.some((l) => l.kind === 'common'), 'a vote can take a building into common hands');
  pass('m', { law: 'grant', kind: 'teahouse', to: 'Kyle' }); ok(w.built.teahouse.owner === 'k', 'and a vote can put a common building into one bud’s hands');
  pass('p', { law: 'returncap', n: 0 }); at(c, 'square'); m.bag = { wood: 4 }; r = run(c, w, [['m', { do: 'lend', to: 'Kyle', what: 'wood', n: 2, m: 3 }]], 2); ok(!r.feed[0].ok && /at most 2/.test(r.feed[0].text), 'a cap on what loans ask back is enforced when a loan is offered');
  r = run(c, w, [['m', { do: 'lend', to: 'Kyle', what: 'wood', n: 2, m: 2 }]], 2); run(c, w, [['k', { do: 'accept', to: 'Mochi' }]], 2); at(c, 'board');
  pass('k', { law: 'jubilee' }); ok(w.loans.at(-1).state === 'forgiven' && w.loans.at(-1).by === 'law', 'a jubilee cancels every open loan');
  pass('m', { law: 'levy', n: 50 }); pass('k', { law: 'shareout' }); w.shelf = {}; m.bag = {}; m.chest = { wood: 20 }; k.bag = {}; k.chest = {}; p.bag = {}; p.chest = {};
  const ev = []; X.dawn(w, c, ev); ok(m.chest.wood === 15 && m.bag.wood === 1 && k.chest.wood === 1 && p.chest.wood === 1 && w.shelf.wood === 2 && w.day === 2, 'each morning the levy takes its share of what a bud holds beyond ten things, and the share-out divides the store evenly');
  // bedrock
  at(c, 'board'); pass('m', { law: 'passrule', rule: 'all' }); run(c, w, [['m', { do: 'propose', law: 'repeal', n: w.charter.laws.find((l) => l.kind === 'levy').n }]], 2); run(c, w, [['k', { do: 'vote', on: w.pn, yes: true }]], 2); run(c, w, [['p', { do: 'vote', on: w.pn, yes: false }]], 2);
  ok(!w.charter.laws.some((l) => l.kind === 'levy') && w.decided[0].passed, 'bedrock: two thirds of all buds always passes a change, whatever the Charter’s own rule says');
  ok(!R.LAW_KINDS.some((kind) => /home|exile|expel|confine|starve|punish/.test(kind)) && CH.draftLaw({ law: 'common', kind: 'home' }, w, new Map()) === null, 'no kind of law can touch a home, the soup, or a bud itself'); }

/* ---------- morning ---------- */
{ const c = mk(2), w = world0(); at(c, 'pond'); by(c, 'm').needs.rest = 2; w.built.garden = { n: 1, owner: 'm', mode: 'free', fee: null, by: ['Mochi'], pledged: null };
  X.dawn(w, c, []); ok(c.every((x) => x.a.at === R.homeOf(x.id)) && by(c, 'm').needs.rest === 7 && by(c, 'm').chest.berries === 6 && !w.shelf.berries, 'every bud wakes at home, rested; a garden that is somebody’s gives its berries to its owner');
  w.built.garden.owner = null; X.dawn(w, c, []); ok(w.shelf.berries === 6, 'a garden that is everyone’s gives them to the shared store');
  w.stock = { fish: 0, berries: 1, wood: 0, stone: 2, glow: 0 }; X.dawn(w, c, []); ok(Object.entries(R.GOODS).every(([g, x]) => w.stock[g] === x.max), 'and each morning the island is full again');
  const need = 21 * (R.SLIP.full * 32), food = Object.values(R.GOODS).reduce((x, g) => x + (g.food || 0) * (g.max + g.grow * 32), 0);
  ok(food > need * 1.1 && food < need * 1.4, `(the numbers: a day’s food is ${Math.round(food / need * 100)}% of what 21 buds need, so nobody has to go hungry and it is still worth gathering)`); }

console.log(fails ? `${fails} FAILED` : 'all checks passed');
