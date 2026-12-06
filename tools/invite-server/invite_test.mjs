// Checks for the one-time "who am I?" invitation (lib/whoinvite.js) against a pretend database and a pretend Discord.
// Run: node --import ./tools/royal-server/reg.mjs tools/invite-server/invite_test.mjs
const W = await import('../../lib/whoinvite.js'), F = await import('../royal-server/fakefire.mjs'), D = await import('../royal-server/fakediscord.mjs');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const G = 'guilds/G';
for (const [id, name, sheet] of [['101', 'toothy', { provisional: true }], ['102', 'Ghost', { provisional: false }], ['103', 'Pickle', { provisional: true }], ['104', 'newbie', null], ['105', 'Ron', { provisional: true }]]) { F.store.set(`${G}/buds/${id}`, id === '103' ? { trueName: 'P', nickname: name } : { trueName: name }); if (sheet) F.store.set(`${G}/sheets/${id}`, { identity: 'a bud', ...sheet }); }
D.noDm.add('105');

let r = await W.whoInvite('102');
ok(!r.sent && r.wouldWriteTo.join() === 'toothy,Pickle,newbie,Ron' && /^1 who/.test(r.leftAlone) && /five quick questions/.test(r.theWords) && /whoami$/.test(r.theButton) && D.dms.length === 0 && !F.store.has(`${G}/meta/whoInvite`), 'a look first: who would be written to and the exact words, and nothing is sent');
r = await W.whoInvite('102', { send: true, now: 1000 });
ok(r.sent && r.reached.join() === 'toothy,Pickle,newbie' && r.notReached.join() === 'Ron' && D.dms.length === 3, 'sending writes to each member whose bud is still a guess, and lists anyone with direct messages turned off');
ok(D.dms[0].to === '101' && D.dms[0].content.startsWith('hi, it’s toothy, your bud.') && D.dms[1].content.startsWith('hi, it’s Pickle, your bud.') && D.dms[0].components[0].components[0].url === 'https://bud.oqw.one/whoami' && !D.dms.some((m) => m.to === '102'), 'each message is in that member’s own bud’s name, with the button to the chat; a member who has done the chat is left alone');
r = await W.whoInvite('103', { send: true, now: 2000 });
ok(!r.sent && r.already && D.dms.length === 3 && F.store.get(`${G}/meta/whoInvite`).at === 1000, 'it goes out once: a second visit, by anyone, sends nothing more');
r = await W.whoInvite('103'); ok(r.alreadyWentOut && r.alreadyWentOut.reached.length === 3 && r.toSend === 'nothing more will be sent', 'and a later look says it has gone out, and to whom');
console.log(fails ? `${fails} FAILED` : 'all checks passed');
