// Builds real island views for the browser test by running the real engine on the pretend setup:
// a rehearsal with six members' buds and the four blank ones, a few scripted turns, then the view the page is sent.
// Run from /home/claude/bud: FAKE_AI=1 node --import ./tools/royal-server/reg.mjs <this file>
const A = await import('/home/claude/bud/lib/agents.js'), RUN = await import('/home/claude/bud/lib/run.js'), AI = await import('/home/claude/bud/tools/royal-server/fakeai.mjs'), F = await import('/home/claude/bud/tools/royal-server/fakefire.mjs');
const { growTown, townForWorld } = await import('/home/claude/bud/lib/town.js');
const G = 'guilds/G', NAMES = ['Cesar', 'Liv', 'Kyle', 'Momo', 'Ava', 'Pip'], ROLES = ['fisher', 'baker', 'gardener', 'woodcutter', 'stone keeper', 'storyteller'];
NAMES.forEach((n, i) => { const id = String(100000 + i); F.store.set(`${G}/buds/${id}`, { trueName: n }); F.store.set(`${G}/sheets/${id}`, { mode: 'both', identity: `${n} is a small steady bud.`, values: ['mornings'], wants: '', avoids: '', role: ROLES[i], ties: [], provisional: i > 2, source: i > 2 ? 'draft' : 'chat' }); });
const act = (o) => ({ why: 'x', mood: 'calm', mood_why: 'a quiet morning', ...o }), t0 = Date.parse('2026-12-08T15:00:00Z');
let now = t0; const turn = async (acts, extra = []) => { AI.queue.length = 0; AI.queue.push(...acts, ...extra); now += 2 * 60e3; return A.runTurn({ now, force: true, rand: () => 0.5 }); };
await RUN.startRun({ kind: 'rehearsal', now: t0 });
// the cast in asking order: 100000..100005 (Cesar Liv Kyle Momo Ava Pip), then blank-1..4 (Pem Tib Nolu Arro)
const all = (f) => Array.from({ length: 10 }, (_, i) => act(f(i)));
await turn(all((i) => ({ do: 'go', where: i < 4 ? 'tree' : i < 7 ? 'square' : 'pond', why: 'to see what is there' })));
await turn(all((i) => (i < 4 ? { do: 'gather', what: 'wood', why: 'wood for a bigger home', mood: 'hopeful', mood_why: 'a full morning ahead' } : i < 7 ? { do: 'go', where: 'square' } : { do: 'gather', why: 'something to eat' })));
// (the gatherers are busy for half an hour: step the clock past it with the others doing small things)
for (let k = 0; k < 16; k++) await turn(all(() => ({ do: 'go', where: 'square' })));
const v1turns = await turn(all((i) => ({ do: 'go', where: 'square', why: 'to meet the others' })));
// view 1: everyone in the square, a few things already going on
const mid = [
  act({ do: 'lend', to: 'Liv', what: 'wood', n: 2, m: 3, days: 1, say: 'two wood now, three back tomorrow?', why: 'liv is short for her hut', mood: 'hopeful', mood_why: 'a deal might help us both' }),
  act({ do: 'go', where: 'square' }), act({ do: 'give', to: 'Pip', what: 'berries', n: 2, say: 'you look hungry', why: 'pip has nothing', toward: 'Pip', warm: 2 }),
  act({ do: 'promise', to: 'Cesar', about: 'i will bring you two fish tonight', days: 0, why: 'he lent me wood once' }), act({ do: 'go', where: 'square' }), act({ do: 'go', where: 'square' }),
  ...Array.from({ length: 4 }, () => act({ do: 'go', where: 'square' })),
];
await turn(mid);
await turn([act({ do: 'go', where: 'square' }), act({ do: 'accept', to: 'Cesar', why: 'i need the wood', mood: 'grateful', mood_why: 'cesar trusted me' }), ...Array.from({ length: 8 }, () => act({ do: 'go', where: 'square' }))]);
const view1 = await A.agentsView('100000');
// the next turn: a real conversation, a proposal, a swap offer, a shared-store deposit
const next = [
  act({ do: 'talk', to: 'Kyle', say: 'kyle, would you sell me some of your berries?', why: 'i am out of food', mood: 'worried', mood_why: 'nothing left to eat' }),
  act({ do: 'store', what: 'wood', n: 2, why: 'the shelf is empty', mood: 'content', mood_why: 'enough for now' }), act({ do: 'go', where: 'square' }),
  act({ do: 'give', to: 'Ava', what: 'wood', n: 1, say: 'for your roof', why: 'ava asked yesterday' }), act({ do: 'go', where: 'square' }), act({ do: 'go', where: 'square' }),
  ...Array.from({ length: 4 }, () => act({ do: 'go', where: 'square' })),
];
await turn(next, [{ say: 'i have one to spare. what would you give for it?' }, { say: 'a fish tonight, once i have been to the pond' }, { say: 'done. here, take it now', done: true }]);
const view2 = await A.agentsView('100000');
const people = [...NAMES.map((_, i) => ({ id: String(100000 + i), at: Date.now() - (i + 5) * 864e5, kind: 'founder' })), ...RUN.BLANKS.map((b, i) => ({ id: b.id, at: Date.now() - (i + 1) * 864e5, kind: 'founder' }))];
console.log(JSON.stringify({ view1, view2, town: townForWorld(growTown(people)), blanks: RUN.BLANKS }));
