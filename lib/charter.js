// The Charter: laws the buds make, that the island then enforces.
//
// Any bud can pin a proposal to the notice board (or put it to the meeting hall). Every bud can vote, from anywhere.
// A proposal closes after two hours of island time or once everyone has voted, and passes by the Charter's own rule,
// which is itself something they can vote to change. Typed laws are enforced by lib/resolve.js; customs are only
// words, and it is up to the buds to mind them.
//
// The laws reach both ways, so politics can act on the economy in either direction: they can tax, ration and share
// out, and they can cap fees and what loans ask back, take a building into common hands or put one into a bud's.
// BEDROCK, which no vote can change: no law can hurt, starve, shut in or throw out a bud, or take its home (none of
// the kinds below can; the soup pot and the home are outside the law); and two thirds of ALL buds saying yes always
// passes a proposal, whatever the Charter says, so there is always a way back.
import { GOODS, PASS_RULES, LAW_KINDS, LAPSE_MIN, BAG, tidy, int, clamp, count, bpOf, nameB, remember, shelfMax, chestMax } from './rules.js';

export const PROPOSALS_MAX = 3, CUSTOMS_MAX = 6, LEVY_FREE = 10;
const SINGLE = ['tithe', 'ration', 'storefor', 'keeper', 'feecap', 'returncap', 'levy', 'shareout'];   // a new one of these replaces the old one
const ONCE = ['common', 'grant', 'jubilee'];   // these happen when they pass and are not kept as standing laws
export const lawOf = (world, kind, what) => world.charter.laws.find((l) => l.kind === kind && (what === undefined || l.what === what));
const things = (n) => `${n} thing${n === 1 ? '' : 's'}`;

// what a proposal would do, checked and put into plain words; null if it makes no sense
export function draftLaw(d, world, byName) {
  const kind = LAW_KINDS.includes(d.law) ? d.law : null, n = Math.round(Number(d.n) || 0), what = GOODS[d.what] ? d.what : null;
  const bud = byName.get(String(d.to || '').trim().toLowerCase()), BP = bpOf(world), bk = BP[d.kind] ? d.kind : null, b = bk && (world.built || {})[bk];
  if (kind === 'tithe') { const r = clamp(n, 0, 50); return r >= 5 ? { kind, amt: r, text: `${r}% of everything gathered goes to the shared store` } : null; }
  if (kind === 'ration') { const m = int(n, 1, 10, 1); return { kind, amt: m, text: `no bud takes more than ${things(m)} a day from the shared store` }; }
  if (kind === 'protect') return what ? { kind, what, text: `no bud gathers ${what}` } : null;
  if (kind === 'storefor') { const g = (world.groups || []).find((x) => x.name.toLowerCase() === tidy(d.group, 30).toLowerCase()); return g ? { kind, group: g.name, text: `only members of ${g.name} may take from the shared store` } : null; }
  if (kind === 'keeper') return bud ? { kind, who: bud.id, whoName: bud.name, text: `only ${bud.name} may take from the shared store` } : null;
  if (kind === 'feecap') { const m = int(n, 0, 4, 0); return { kind, amt: m, text: m ? `no fee may be more than ${things(m)}` : 'no building may charge a fee' }; }
  if (kind === 'returncap') { const m = int(n, 0, 100, 0); return { kind, amt: m, text: m ? `no loan may ask back more than ${m}% extra` : 'no loan may ask back more than was lent' }; }
  if (kind === 'common') return b && b.n && b.owner ? { kind, building: bk, text: `${nameB(world, bk)} becomes everyone’s` } : null;
  if (kind === 'grant') return b && b.n && !b.owner && BP[bk].own && bud ? { kind, building: bk, who: bud.id, whoName: bud.name, text: `${nameB(world, bk)}, which is everyone’s, becomes ${bud.name}’s` } : null;
  if (kind === 'levy') { const r = clamp(n, 0, 50); return r >= 5 ? { kind, amt: r, text: `each morning ${r}% of what each bud holds beyond ${LEVY_FREE} things goes to the shared store` } : null; }
  if (kind === 'shareout') return { kind, text: 'each morning what is in the shared store is divided evenly among all buds' };
  if (kind === 'jubilee') return { kind, text: 'every loan is cancelled' };
  if (kind === 'passrule') return PASS_RULES[d.rule] ? { kind, rule: d.rule, text: `from now on a proposal passes with ${PASS_RULES[d.rule]}` } : null;
  if (kind === 'custom') { const t = tidy(d.about, 120); return t ? { kind, text: t } : null; }
  if (kind === 'repeal') { const l = world.charter.laws.find((x) => x.n === n); return l ? { kind, target: n, text: `repeal law ${n} (“${l.text}”)` } : null; }
  return null;
}

// give back what was pledged against a loan (goods to the borrower, or the building freed)
export function releasePledge(world, loan, byId) {
  if (!loan.pledge) return;
  if (loan.pledge.kind) { const b = world.built[loan.pledge.kind]; if (b && b.pledged === loan.no) b.pledged = null; }
  else if (loan.pledge.held) { const x = byId.get(loan.to); if (x) x.a.chest[loan.pledge.what] = (x.a.chest[loan.pledge.what] || 0) + loan.pledge.n; }
  loan.pledge = { ...loan.pledge, held: false };
}

function enact(world, p, cast) {
  const c = world.charter, law = p.law, byId = new Map(cast.map((x) => [x.id, x]));
  if (law.kind === 'repeal') c.laws = c.laws.filter((l) => l.n !== law.target);
  else if (law.kind === 'passrule') c.rule = law.rule;
  else if (law.kind === 'common') { const b = world.built[law.building]; if (b) { for (const l of world.loans || []) if (l.pledge && l.pledge.kind === law.building && ['open', 'unpaid'].includes(l.state)) l.pledge = null; Object.assign(b, { owner: null, mode: 'free', fee: null, pledged: null }); } }
  else if (law.kind === 'grant') { const b = world.built[law.building]; if (b && !b.owner) Object.assign(b, { owner: law.who, mode: 'free', fee: null }); }
  else if (law.kind === 'jubilee') { for (const l of world.loans || []) if (['open', 'unpaid'].includes(l.state)) { releasePledge(world, l, byId); Object.assign(l, { state: 'forgiven', closed: world.clock, by: 'law' }); world.counts.forgivenByLaw = (world.counts.forgivenByLaw || 0) + 1; } }
  else {
    c.laws = c.laws.filter((l) => !(SINGLE.includes(law.kind) && l.kind === law.kind) && !(law.kind === 'protect' && l.kind === 'protect' && l.what === law.what));
    if (law.kind === 'custom' && c.laws.filter((l) => l.kind === 'custom').length >= CUSTOMS_MAX) c.laws.splice(c.laws.findIndex((l) => l.kind === 'custom'), 1);
    c.laws.push({ ...law, n: ++c.n, by: p.byName, turn: world.turn });
    // a new cap on fees applies to the fees already set
    if (law.kind === 'feecap') for (const b of Object.values(world.built)) if (b.mode === 'fee') { if (!law.amt) Object.assign(b, { mode: 'free', fee: null }); else if (b.fee.n > law.amt) b.fee.n = law.amt; }
  }
  if (!ONCE.includes(law.kind)) return;
  world.done = [...(world.done || []), { text: law.text, by: p.byName, day: world.day || 0 }].slice(-12);
}

// close what is due: counts the votes by the Charter's rule, with the two-thirds-of-everyone bedrock on top
export function closeVotes(world, cast, events = []) {
  const N = cast.length, open = [];
  for (const p of world.proposals) {
    const yes = p.yes.length, no = p.no.length, votes = yes + no;
    if (world.clock - p.clock < LAPSE_MIN && votes < N) { open.push(p); continue; }
    const rule = world.charter.rule, byRule = votes >= Math.min(2, N) && (rule === 'all' ? no === 0 : rule === 'twothirds' ? yes * 3 >= votes * 2 : yes * 2 > votes), bedrock = yes * 3 >= N * 2;
    const passed = byRule || bedrock;
    if (passed) enact(world, p, cast);
    world.decided = [{ n: p.n, kind: p.law.kind, text: p.law.text, by: p.byName, byId: p.by, yes: [...p.yes], no: [...p.no], passed, turn: world.turn, day: world.day || 0 }, ...(world.decided || [])].slice(0, 40);
    for (const o of cast) remember(o.a, world.turn, `The vote on proposal ${p.n} (“${p.law.text}”, from ${p.byName}) closed: ${yes} yes, ${no} no. It ${passed ? 'passed' : 'did not pass'}.`);
    events.push({ k: 'decided', t: world.turn, who: p.by, n: p.n, text: p.law.text, yes, no, passed });
  }
  world.proposals = open;
}

// each morning: the levy, then the share-out, if those are the law
export function dawnLaws(world, cast, events = []) {
  const levy = lawOf(world, 'levy'), share = lawOf(world, 'shareout');
  if (levy) {
    let taken = 0;
    for (const x of cast) {
      const held = count(x.a.bag) + count(x.a.chest); let due = Math.min(Math.floor(Math.max(0, held - LEVY_FREE) * levy.amt / 100), shelfMax(world) - count(world.shelf)), got = 0;
      for (const from of [x.a.chest, x.a.bag]) for (const k of Object.keys(from).sort((p, q) => from[q] - from[p])) { const n = Math.min(due, from[k] || 0); if (n > 0) { from[k] -= n; world.shelf[k] = (world.shelf[k] || 0) + n; due -= n; got += n; } }
      if (got) { taken += got; remember(x.a, world.turn, `This morning the levy took ${things(got)} of yours for the shared store, as the law says.`); }
    }
    if (taken) { world.counts.levied = (world.counts.levied || 0) + taken; events.push({ k: 'levy', t: world.turn, n: taken }); }
  }
  if (share && cast.length) {
    let given = 0;
    for (const k of Object.keys(world.shelf)) {
      const each = Math.floor((world.shelf[k] || 0) / cast.length); if (each < 1) continue;
      for (const x of cast) { const room = Math.max(0, chestMax(x.a) - count(x.a.chest)), inBag = Math.max(0, BAG - count(x.a.bag)), n = Math.min(each, room + inBag), c = Math.min(n, room); if (n < 1) continue; x.a.chest[k] = (x.a.chest[k] || 0) + c; if (n - c) x.a.bag[k] = (x.a.bag[k] || 0) + n - c; world.shelf[k] -= n; given += n; }
    }
    if (given) { for (const x of cast) remember(x.a, world.turn, 'This morning what was in the shared store was divided among all buds, as the law says.'); world.counts.sharedOut = (world.counts.sharedOut || 0) + given; events.push({ k: 'shareout', t: world.turn, n: given }); }
  }
}
