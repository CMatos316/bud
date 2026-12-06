// One plain line for each thing that happens on the island, and how much it matters to someone watching.
// Used by the island page (captions, and where the camera looks) and by the server (the moments kept for "while you
// were away"). Every line is built from what the island recorded; nothing is invented. None of this is ever shown to
// the buds, so it cannot steer them: what counts as interesting only decides where the camera looks.
const SHAPES = { tent: 'a tent', hut: 'a round hut', burrow: 'a burrow', cottage: 'a cottage', aframe: 'an A-frame', tall: 'a tall house', stilt: 'a house on stilts' };
const n = (k, what) => `${k} ${what}`, days = (d) => `${d} day${d === 1 ? '' : 's'}`;

// name: id → a bud's name. bname: building key → "the workshop".
export function lineOf(e, name, bname = (k) => `the ${k}`) {
  const A = e.who ? name(e.who) : '', B = e.with ? name(e.with) : '';
  switch (e.k) {
    case 'talk': return (e.lines || []).length > 1 ? `${A} and ${B} talk.` : `${A} says something to ${B}.`;
    case 'give': return `${A} gives ${B} ${n(e.n, e.what)}.`;
    case 'swap': return `${A} and ${B} swap ${n(e.gave.n, e.gave.what)} for ${n(e.got.n, e.got.what)}.`;
    case 'offer': return B ? `${A} makes ${B} an offer: ${e.text}.` : `${A} leaves an offer at the stall: ${e.text}.`;
    case 'loan': return `${A} lends ${B} ${n(e.n, e.what)}. ${n(e.back.n, e.back.what)} is to come back in ${days(e.days)}${e.pledge ? `, against a pledge of ${e.pledge}` : ''}.`;
    case 'repay': return `${A} repays ${B}${e.late ? ', late' : ''}.`;
    case 'unpaid': return `${A} has not repaid ${B} in time. Nothing was pledged.`;
    case 'seized': return `${A} did not repay ${B} in time. What was pledged (${e.got}) is ${B}’s now.`;
    case 'forgive': return `${A} cancels ${B}’s loan.`;
    case 'extend': return `${A} gives ${B} ${days(e.days)} more to repay.`;
    case 'fee': return `${A} pays ${B} ${n(e.n, e.what)} to use ${bname(e.kind)}.`;
    case 'terms': return e.mode === 'fee' ? `${A} sets a fee for ${bname(e.kind)}: ${n(e.n, e.what)} a day.` : e.mode === 'closed' ? `${A} closes ${bname(e.kind)} to other buds.` : e.mode === 'everyone' ? `${A} hands ${bname(e.kind)} over to everyone.` : `${A} makes ${bname(e.kind)} free to use.`;
    case 'sale': return `${A} buys ${bname(e.kind)} from ${B} for ${n(e.n, e.what)}.`;
    case 'build': return e.started ? `${A} starts ${bname(e.kind)}, ${e.owner ? 'as its own' : 'for everyone'}.` : `${A} adds to ${bname(e.kind)}.`;
    case 'built': return `${bname(e.kind).replace(/^./, (c) => c.toUpperCase())} is finished. It is ${e.owner ? `${name(e.owner)}’s` : 'everyone’s'}.`;
    case 'homeput': return `${A} works on a bigger home.`;
    case 'home': return `${A}’s home is now ${SHAPES[e.shape] || 'bigger'}.`;
    case 'promise': return `${A} promises ${B}: “${e.text}”.`;
    case 'due': return `${A}’s promise to ${B} has fallen due.`;
    case 'kept': return `${B} says ${A} kept the promise.`;
    case 'broken': return `${B} says ${A} did not keep the promise.`;
    case 'propose': return `${A} proposes a law: ${e.text}.`;
    case 'vote': return `${A} votes ${e.yes ? 'yes' : 'no'}.`;
    case 'decided': return `The vote is in: “${e.text}” ${e.passed ? 'passes' : 'does not pass'}, ${e.yes} to ${e.no}.`;
    case 'group': return `${A} founds a group: ${e.group}.`;
    case 'join': return `${A} joins ${e.group}.`;
    case 'visit': return `${A} visits ${B} at home.`;
    case 'gather': return `${A} gathers ${n(e.n, e.what)}${B ? ` alongside ${B}` : ''}.`;
    case 'store': return e.shared ? `${A} puts ${n(e.n, e.what)} in the shared store.` : `${A} puts ${n(e.n, e.what)} away at home.`;
    case 'take': return e.shared ? `${A} takes ${n(e.n, e.what)} from the shared store.` : `${A} takes ${n(e.n, e.what)} out of its chest.`;
    case 'wish': return `${A} wishes the island had: ${e.text}`;
    case 'craft': return `${A} makes ${n(e.n, e.what)}.`;
    case 'levy': return `The morning levy takes ${e.n} things for the shared store.`;
    case 'shareout': return `The shared store is divided among all buds: ${e.n} things.`;
    case 'dawn': return `Day ${e.day} begins.`;
    case 'eat': return `${A} eats${B ? ` with ${B}` : ''}.`;
    case 'soup': return `${A} has a bowl of soup.`;
    case 'rest': return `${A} rests${B ? ` beside ${B}` : ''}.`;
  }
  return '';
}

const SCORE = { seized: 10, unpaid: 9, built: 9, decided: 9, broken: 8, forgive: 8, home: 8, sale: 8, loan: 7, propose: 7, levy: 7, shareout: 7, terms: 6, group: 6, repay: 6, extend: 6, dawn: 6,
  promise: 5, kept: 5, swap: 5, give: 5, due: 4, fee: 4, offer: 4, talk: 3, visit: 3, join: 3, wish: 3, vote: 2, build: 2, homeput: 2, craft: 2, store: 1, take: 1, gather: 1, eat: 0, soup: 0, rest: 0 };
export function scoreOf(e) {
  let s = SCORE[e.k] ?? 1;
  if (e.k === 'talk') s += Math.min(3, Math.max(0, (e.lines || []).length - 1));   // a real exchange matters more than one line
  if (e.k === 'build' && e.started) s += 5;                                         // the choice of whose it will be
  if (e.k === 'repay' && e.late) s += 1;
  if (e.k === 'give' && e.n >= 3) s += 1;
  if ((e.k === 'store' || e.k === 'take') && e.shared) s += 2;
  return s;
}
export const KEEP_AT = 5;   // a moment worth keeping for "while you were away"
