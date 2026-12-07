// Checks for the relationship map's own reckoning (js/island-map.js): which pairs get a line, how each half is
// coloured, where each bud sits, and how a moment is told to someone watching. No browser needed.
// Run: node tools/terra-server/map_test.mjs
const M = await import('../../js/island-map.js');
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + m); };
const bond = (id, warm, n, why = '', moments = []) => ({ id, warm, why, last: moments.at(-1)?.t || '', n, moments });

/* ---------- which pairs get a line ---------- */
{ const agents = {
    m: { name: 'Mochi', bonds: [bond('k', 2, 3, 'gave me fish when i had none', [{ d: 1, t: 'Kyle gave you 2 fish' }]), bond('p', -2, 1, 'took the last berries'), bond('gone', 3, 9)] },
    k: { name: 'Kyle', bonds: [bond('m', 1, 3, 'pays back', [{ d: 1, t: 'you gave Mochi 2 fish' }])] },
    p: { name: 'Pip', bonds: [bond('m', 0, 1)] },
    t: { name: 'Tib', group: 'blank', bonds: [bond('k', 0, 0)] },   // (a record with nothing in it yet)
    a: { name: 'Arro', group: 'blank', bonds: [bond('a', 3, 2)] },  // (never toward itself)
  }, ps = M.pairsOf(agents), mk = ps.find((p) => p.a === 'k' && p.b === 'm'), mp = ps.find((p) => p.a === 'm' && p.b === 'p');
  ok(ps.length === 2 && ps[0] === mk && mk.n === 3 && mk.warm === 3 && mk.ab.warm === 1 && mk.ba.warm === 2 && mk.ba.why === 'gave me fish when i had none', 'a pair that have had to do with each other is one line, holding each one’s own side of it; the pair with most between them comes first');
  ok(mp && mp.ab.warm === -2 && mp.ba.warm === 0 && mp.warm === -2, 'the two sides can differ: one cold, the other neither');
  ok(!ps.some((p) => p.a === 'gone' || p.b === 'gone' || p.a === p.b) && !ps.some((p) => (p.a === 'k' && p.b === 't')), 'a bud that is no longer on the island, a bud’s feeling toward itself, and a record with nothing in it get no line');
  ok(M.pairsOf({}).length === 0 && M.pairsOf(null).length === 0 && M.pairsOf({ x: { name: 'X' } }).length === 0, 'an island where nobody has met has no lines, and nothing breaks'); }

/* ---------- colour and thickness ---------- */
{ const c = [-3, -2, -1, 0, 1, 2, 3].map(M.warmColor);
  ok(c[0] === c[1] && c[5] === c[6] && new Set(c).size === 5 && M.warmColor(undefined) === c[3] && M.warmColor(null) === c[3], 'five colours from cold to warm; no word yet reads as neither');
  const blue = (hex) => parseInt(hex.slice(5, 7), 16) - parseInt(hex.slice(1, 3), 16);   // (more blue than red, or the other way)
  ok(blue(c[0]) > 60 && blue(c[2]) > 40 && blue(c[6]) < -100 && blue(c[4]) < -80 && Math.abs(blue(c[3])) < 30, 'cold is blue and warm is orange, which stay apart for people who do not see red and green apart; neither is grey');
  ok(M.lineWidth(0) < M.lineWidth(1) && M.lineWidth(1) < M.lineWidth(4) && M.lineWidth(40) === M.lineWidth(400) && M.lineWidth(400) < 6 && M.lineWidth(undefined) === M.lineWidth(0), 'a line is thicker the more two buds have had to do with each other, up to a point');
  ok(M.WARM[3] === 'very warm' && M.WARM[0] === 'neither warm nor cold' && M.WARM['-2'] === 'cold', 'the words are the ones the buds themselves are shown'); }

/* ---------- where each bud sits ---------- */
{ const ids = ['1003', 'blank-2', '1001', 'blank-1', '1002'], s = M.ringSpots(ids), s2 = M.ringSpots([...ids].reverse());
  ok(JSON.stringify(s) === JSON.stringify(s2) && s['1001'].i === 0 && s['blank-1'].i === 3 && s['blank-2'].i === 4, 'a bud always sits in the same place whatever order they arrive in; the blank buds sit side by side');
  ok(Math.abs(s['1001'].x - 170) < 0.01 && s['1001'].y < 170 && Object.values(s).every((p) => p.x > 58 && p.x < 282 && p.y > 44 && p.y < 296), 'the first sits at the top, and all of them inside the picture with room for their names');
  const many = M.ringSpots(Array.from({ length: 21 }, (_, i) => String(1000 + i))), pts = Object.values(many), gaps = pts.map((p, i) => Math.hypot(p.x - pts[(i + 1) % 21].x, p.y - pts[(i + 1) % 21].y));
  ok(Math.min(...gaps) > 26, 'with 21 buds on it, no two dots touch: nearest ' + Math.min(...gaps).toFixed(1)); }

/* ---------- a moment, told to someone watching ---------- */
ok(M.toThird('Kyle gave you 2 fish', 'Mochi') === 'Kyle gave Mochi 2 fish' && M.toThird('you gave Kyle 2 fish', 'Mochi') === 'Mochi gave Kyle 2 fish', '"you" becomes the bud’s name');
ok(M.toThird('you did not repay Kyle in time; your pledge passed to them', 'Mochi') === 'Mochi did not repay Kyle in time; Mochi’s pledge passed to them' && M.toThird('Kyle repaid your loan on time', 'Mochi') === 'Kyle repaid Mochi’s loan on time', 'and "your" its');
ok(M.toThird('you talked; Kyle said “you can have two, if your word is good”', 'Mochi') === 'Mochi talked; Kyle said “you can have two, if your word is good”', 'what was said out loud is left exactly as it was said');
ok(M.toThird('', 'Mochi') === '' && M.toThird(undefined, 'Mochi') === '', 'nothing is nothing');

console.log(fails ? `${fails} FAILED` : 'all checks passed');
