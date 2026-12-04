// Checks for the character sheets (lib/sheet.js) against a pretend database and a pretend Claude.
// Run: FAKE_AI=1 node --import ./tools/royal-server/reg.mjs tools/sheet-server/sheet_test.mjs
const S = await import('../../lib/sheet.js'), AI = await import('../royal-server/fakeai.mjs');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const others = [{ id: 'k', name: 'Kyle' }, { id: 'l', name: 'Liv' }], persona = { name: 'Mochi', text: 'You are Mochi, a bud.' };
const you = (t) => ({ role: 'you', text: t }), bud = (t) => ({ role: 'bud', text: t });

// tidying
let c = S.cleanSheet({ mode: 'nope', identity: ' mochi   is a baker ' + 'x'.repeat(400), values: ['sharing', 'sharing', '', 'naps', 'pie', 'extra'], wants: 'a bigger oven', avoids: 'lying', role: 'baker', ties: [{ name: 'kyle', how: 'owes him berries' }, { name: 'Nobody', how: 'x' }, { id: 'l', how: '' }, { name: 'Kyle', how: 'again' }] }, others);
ok(c.mode === 'both' && c.identity.length === 200 && c.identity.startsWith('mochi is a baker') && c.values.join() === 'sharing,naps,pie', 'a sheet is tidied: unknown mode, long text and repeated values are fixed');
ok(c.ties.length === 1 && c.ties[0].id === 'k' && c.ties[0].name === 'Kyle', 'ties only point at real buds, once each, and need something said');

// the chat: one topic per question, then it stops asking
let r = await S.whoTurn(persona, [], { mode: 'fiction', others });
ok(!r.done && r.asked === 1 && r.of === 5 && r.chips.length === 2 && /made-up character/.test(AI.calls.at(-1).system) && /Kyle, Liv/.test(AI.calls.at(-1).system) && /your identity/.test(AI.calls.at(-1).system), 'the first question is about identity, in the mode they picked, and the bud knows who else lives here');
r = await S.whoTurn(persona, [bud('q1'), you('a1'), bud('q2'), you('a2')], { mode: 'mirror', others });
ok(r.asked === 3 && /little version of them/.test(AI.calls.at(-1).system) && /want more than anything/.test(AI.calls.at(-1).system), 'the third question is about what it wants');
const five = [1, 2, 3, 4, 5].flatMap((i) => [bud('q' + i), you('a' + i)]);
r = await S.whoTurn(persona, five, { mode: 'both', others });
ok(r.done && r.chips.length === 0 && /last question/.test(AI.calls.at(-1).system), 'after five answers it wraps up');
ok(AI.calls.every((q) => /never ask for their real name/.test(q.system) || q.tool.name !== 'reply'), 'every chat turn carries the privacy rules');

// writing it down
AI.queue.push({ identity: 'mochi is the island’s baker and a terrible liar.', values: ['sharing food', 'being on time'], wants: 'a bigger oven', avoids: 'telling a lie', role: 'baker', ties: [{ name: 'Liv', how: 'looks up to her' }] });
let sheet = await S.writeSheet('m', persona, five, { mode: 'fiction', others });
ok(sheet.identity.startsWith('mochi is') && sheet.role === 'baker' && sheet.ties[0].id === 'l' && sheet.provisional === false && sheet.mode === 'fiction', 'the chat becomes a sheet, saved as theirs');
ok(/Never include a real person/.test(AI.calls.at(-1).system), 'the write-up is told to keep real-life details out');
ok((await S.getSheet('m')).wants === 'a bigger oven' && (await S.allSheets()).get('m').role === 'baker', 'it can be read back, alone and with everyone else’s');
AI.queue.push({ identity: '', values: [], wants: '', avoids: '', role: '', ties: [] });
let threw = false; try { await S.writeSheet('m', persona, five, { mode: 'fiction', others }); } catch (e) { threw = true; }
ok(threw && (await S.getSheet('m')).role === 'baker', 'an empty write-up is refused and the old sheet stays');

// drafts
const draft = { identity: 'pip is a quiet collector of pebbles.', values: ['tidy shelves'], wants: 'the roundest pebble', avoids: 'loud places', role: 'keeps the pebble pile', ties: [{ name: 'Kyle', how: 'invented' }] };
AI.queue.push(draft); sheet = await S.draftSheet('p', { name: 'Pip', text: 'You are Pip.' }, { profile: { interests: ['chess', 'horror movies'], vibe: 'calm' }, others });
ok(sheet.provisional === true && sheet.ties.length === 0 && /chess, horror movies/.test(AI.calls.at(-1).system), 'a bud nobody has talked to gets a first guess, marked provisional, with no invented ties');
const before = AI.calls.length; sheet = await S.draftSheet('m', persona, { others });
ok(AI.calls.length === before && sheet.role === 'baker' && sheet.provisional === false, 'a draft never replaces a sheet that exists');
AI.queue.push(draft); await S.draftSheet('q', { name: 'Q', text: 'You are Q.' }, { others });
ok(/do not know much about your person/.test(AI.calls.at(-1).system), 'with nothing shared, the draft is told it knows nothing about the person');

// the person's own edit
r = await S.editSheet('p', { ...draft, role: 'pebble keeper', ties: [{ id: 'k', how: 'trades pebbles with him' }], mode: 'mirror' }, others);
ok(r.sheet.provisional === false && r.sheet.role === 'pebble keeper' && r.sheet.ties[0].name === 'Kyle' && r.sheet.mode === 'mirror', 'an edit saves what they typed and makes the sheet theirs');
ok((await S.editSheet('p', { identity: 'x', values: [], role: '' }, others)).status === 400 && (await S.getSheet('p')).role === 'pebble keeper', 'an edit missing the basics is turned down');
console.log(fails ? `${fails} FAILED` : 'all checks passed');
