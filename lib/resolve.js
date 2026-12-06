// The island decides what really happened. A bud chooses one thing (the act tool, lib/rules.js); this file checks it
// against the world and changes the world and the buds accordingly. A bud can't make something true by saying it.
// Pure: no database, no model. Everything that happens is also written down as a typed event, which is what the
// island page acts out and what the charts count.
//
// Nothing here rewards a kind of act. Feelings move only with what physically happened: eating fills, resting rests,
// time spent with another bud is company.
import {
  ACTIONS, PLACES, GOODS, SLIP, HOME_STEPS, SHAPE_NAMES, BAG, SOUP, GARDEN_YIELD, DAY_MIN, SLOW_MIN, LAPSE_MIN, LOANS_EACH, LOAN_MAX, GROUPS_MAX, MOOD_WORDS,
  tidy, clamp, r3, int, count, list, isHome, homeOf, placeInfo, bpOf, goodsOf, nameB, has, fx, still, mayUse, shelfMax, chestMax,
  sleepy, fed, isLow, remember, moment, rate, bondOf, offerText, loanText, toYou,
} from './rules.js';
import { draftLaw, closeVotes, lawOf, dawnLaws, releasePledge, PROPOSALS_MAX } from './charter.js';

export const SLOW = ['gather', 'rest', 'build', 'improve', 'craft'];
const TIRING = ['gather', 'build', 'improve', 'craft'];
const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const roomIn = (a) => Math.max(0, BAG - count(a.bag));
const add = (store, what, n) => { if (n > 0) store[what] = (store[what] || 0) + n; };
// hand a bud something it is owed: into what it carries while there is room, the rest into its chest
export function hand(a, what, n) { const b = Math.min(n, roomIn(a)); add(a.bag, what, b); add(a.chest, what, n - b); }
// take up to n of a thing out of what a bud carries (and its chest too, when it is at home)
function takeFrom(a, what, n, chestToo) { let left = n; for (const s of chestToo ? [a.bag, a.chest] : [a.bag]) { const k = Math.min(left, s[what] || 0); s[what] = (s[what] || 0) - k; left -= k; } return n - left; }
const holds = (a, what, chestToo) => (a.bag[what] || 0) + (chestToo ? a.chest[what] || 0 : 0);
const whoseText = (b, byId) => (b.owner ? `${byId.get(b.owner)?.name || 'a bud'}’s` : 'everyone’s');

// agents: [{ id, name, sheet, a }]; decisions: Map(id → what the act tool returned). Changes world and agents in place.
// order is the order buds act in (shuffled by the caller); dt is how many minutes of island time this turn covers.
// Returns { feed, events, talks }: feed is one line per bud; talks are the conversations just opened (finishTalk).
export function resolve(world, cast, decisions, order = cast.map((x) => x.id), dt = 30) {
  const clock = world.clock || 0, k = dt / 30, turn = world.turn, C = world.counts || (world.counts = {});
  for (const x of cast) { const a = x.a; if (a.at === 'home' || !placeInfo(a.at)) a.at = homeOf(x.id); a.chest = a.chest || {}; a.bag = a.bag || {}; a.home = a.home || { step: 0, shape: 'tent', put: {} }; a.bonds = a.bonds || {}; a.pass = a.pass || {}; }
  const byId = new Map(cast.map((x) => [x.id, x])), byName = new Map(cast.map((x) => [x.name.toLowerCase(), x])), named = (v) => byName.get(String(v || '').trim().toLowerCase());
  const feed = [], events = [], talks = [], BP = bpOf(world), G = goodsOf(world);
  const ev = (kind, o) => events.push({ k: kind, t: turn, ...o });
  const together = (x, y, n1 = 1, n2 = 1) => { x.a.needs.company = clamp(x.a.needs.company + n1); y.a.needs.company = clamp(y.a.needs.company + n2); x.a.lastCompany = y.a.lastCompany = clock; };
  // two buds each note a moment about the other, in their own words
  const both = (x, y, mine, theirs) => { moment(world, x.a, y.id, mine); moment(world, y.a, x.id, theirs); };

  for (const id of order) {
    const me = byId.get(id), d = decisions.get(id); if (!me || !d) continue;
    const a = me.a, act = ACTIONS.includes(d.do) ? d.do : 'rest', what = G[d.what] ? d.what : null, other = named(d.to), here = !!other && other.id !== id && other.a.at === a.at;
    const say = tidy(d.say, 110), why = tidy(d.why, 90), atHome = a.at === homeOf(id);
    let did = '', ok = true; const fail = (text) => { ok = false; did = text; };
    // its mood and how it feels toward a bud are its own to say; the island only writes them down
    if (MOOD_WORDS.includes(d.mood)) { a.mood = { word: d.mood, why: tidy(d.mood_why, 90), at: clock }; if (isLow(d.mood)) { if (a.lowSince == null) a.lowSince = clock; } else a.lowSince = null; }
    { const o = named(d.toward); if (o && o.id !== id && d.warm !== undefined && d.warm !== null) rate(world, a, o.id, d.warm); }
    // doing something beside a bud who is here is time together (noted on the bond at most once an hour)
    const beside = (verb) => { if (!here) return ''; together(me, other); if (clock - (bondOf(a, other.id).beside ?? -99) >= 60) { bondOf(a, other.id).beside = clock; both(me, other, `you ${verb} alongside ${other.name}`, `${me.name} ${verb} alongside you`); } return ` alongside ${other.name}`; };

    if (sleepy(a) && TIRING.includes(act)) fail(`was too sleepy to ${act} and dozed instead`);
    else if (act === 'go') {
      const where = PLACES[d.where] ? d.where : null, host = where === 'home' && other && other.id !== id ? other : null, to = where === 'home' ? homeOf(host ? host.id : id) : where;
      if (!where) fail('set off but wasn’t sure where to');
      else if (host && host.a.at !== homeOf(host.id)) fail(`went round to ${host.name}’s home and knocked, but nobody was in`);
      else if (to === a.at) did = isHome(to) ? 'stayed in' : `stayed at ${PLACES[to].name}`;
      else { a.at = to; if (host) { did = `went to visit ${host.name} at home`; together(me, host); remember(host.a, turn, `${me.name} came round to visit you at home.${say ? ` ${me.name} said: "${say}"` : ''}`); both(me, host, `you visited ${host.name} at home`, `${me.name} came to visit you at home`); ev('visit', { who: id, with: host.id }); } else did = where === 'home' ? 'went home and went inside' : `walked to ${PLACES[to].name}`; }
    }
    else if (act === 'gather') {
      const gives = [].concat(placeInfo(a.at).gives || []), kind = what && gives.includes(what) ? what : gives.length === 1 ? gives[0] : null;
      if (!gives.length) fail(`looked for something to gather ${isHome(a.at) ? 'at home' : `at ${PLACES[a.at].name}`}, but there is nothing to gather there`);
      else if (!kind) fail(`wasn’t sure what to gather at ${placeInfo(a.at).name}`);
      else if (lawOf(world, 'protect', kind)) fail(`went to gather ${kind}, but the law says no bud gathers ${kind}`);
      else if (world.stock[kind] < 1) fail(`went to gather ${kind}, but there was none left`);
      else if (roomIn(a) < 1) fail('couldn’t carry any more');
      else {
        const tools = (kind === 'wood' || kind === 'stone') && mayUse(world, 'workshop', id, a) ? 1 : 0, extra = fx(world, 'gather').some((e) => e.good === kind && mayUse(world, e.key, id, a)) ? 1 : 0;
        const n = Math.min((fed(a) ? 2 : 1) + tools + extra, Math.floor(world.stock[kind]), roomIn(a));
        world.stock[kind] -= n; add(a.bag, kind, n); bump(C, 'gathered', n); did = `gathered ${n} ${kind}`;
        const tithe = lawOf(world, 'tithe');   // the tithe: a share of what is gathered goes straight to the shared store
        if (tithe) { a.owed = (a.owed || 0) + n * tithe.amt / 100; const pay = Math.min(Math.floor(a.owed + 1e-9), a.bag[kind], shelfMax(world) - count(world.shelf)); if (pay > 0) { a.owed -= pay; a.bag[kind] -= pay; add(world.shelf, kind, pay); bump(C, 'tithed', pay); did += `, and ${pay} of it went to the shared store as the law says`; } }
        did += beside(`gathered ${kind}`); ev('gather', { who: id, what: kind, n, at: a.at, with: here ? other.id : null });
      }
    }
    else if (act === 'eat') {
      const usable = (g) => (G[g].food || G[g].rest) && a.bag[g] > 0, kind = what && usable(what) ? what : Object.keys(G).find((g) => G[g].food && a.bag[g] > 0);
      if (!kind) fail('wanted to eat, but carried no food (there is soup at the dock)');
      else { a.bag[kind]--; a.needs.full = clamp(a.needs.full + (G[kind].food || 0)); a.needs.rest = clamp(a.needs.rest + (G[kind].rest || 0)); did = (kind === 'fish' ? 'ate a fish' : kind === 'berries' ? 'ate some berries' : `had ${G[kind].name || kind}`) + beside('ate'); ev('eat', { who: id, what: kind, with: here ? other.id : null }); }
    }
    else if (act === 'rest') {
      const added = fx(world, 'rest').filter((e) => e.at === a.at && mayUse(world, e.key, id, a)).sort((x, y) => y.amount - x.amount)[0], tea = a.at === 'market' && has(world, 'teahouse');
      if (added) { a.needs.rest = clamp(a.needs.rest + Math.max(1, added.amount)); did = `spent a while at the ${added.name.toLowerCase()}`; }
      else if (tea && mayUse(world, 'teahouse', id, a)) { a.needs.rest = clamp(a.needs.rest + 4); did = 'had tea at the tea house'; }
      else if (atHome) { a.needs.rest = clamp(a.needs.rest + 3); did = 'rested at home'; }
      else if (isHome(a.at)) { const host = byId.get(String(a.at).slice(5)); a.needs.rest = clamp(a.needs.rest + 1.5); if (host && host.a.at === a.at) together(me, host, 1.5, 1); did = `sat a while at ${host ? host.name : 'a bud'}’s home`; }
      else if (a.at === 'square') { a.needs.rest = clamp(a.needs.rest + 1.5); did = 'warmed up by the fire'; }
      else { a.needs.rest = clamp(a.needs.rest + 0.5); did = `sat down for a bit at ${placeInfo(a.at).name}`; }
      if (!isHome(a.at)) did += beside('sat');
      ev('rest', { who: id, at: a.at, with: here ? other.id : null });
    }
    else if (act === 'soup') { if (a.at !== 'dock') fail('wanted soup, but the pot is at the dock'); else { a.needs.full = Math.max(a.needs.full, SOUP); bump(C, 'soup'); did = 'had a plain bowl of soup'; ev('soup', { who: id }); } }
    else if (act === 'talk') {
      if (!other || other.id === id) fail('wanted to talk, but wasn’t sure to whom');
      else if (!here) fail(`went to talk to ${other.name}, but ${other.name} wasn’t there`);
      else if (!say) fail(`stood near ${other.name} and couldn’t think what to say`);
      else { together(me, other, 1.5, 1.5); bump(C, 'talks'); did = `talked with ${other.name}`; talks.push({ a: id, b: other.id, line: say, at: a.at }); }
    }
    else if (act === 'give') {
      const n = Math.min(int(d.n, 1, 4, 1), what ? a.bag[what] || 0 : 0, here ? roomIn(other.a) : 0);
      if (!other || other.id === id) fail('wanted to give something, but wasn’t sure to whom');
      else if (!here) fail(`wanted to give ${other.name} something, but ${other.name} wasn’t there`);
      else if (!what || !(a.bag[what] > 0)) fail(`wanted to give ${other.name} ${what || 'something'}, but had none`);
      else if (n < 1) fail(`offered ${other.name} ${what}, but ${other.name} couldn’t carry more`);
      else { a.bag[what] -= n; add(other.a.bag, what, n); bump(C, 'gifts'); bump(C, 'given', n); did = `gave ${other.name} ${n} ${what}`; remember(other.a, turn, `${me.name} gave you ${n} ${what}.${say ? ` ${me.name} said: "${say}"` : ''}`); both(me, other, `you gave ${other.name} ${n} ${what}`, `${me.name} gave you ${n} ${what}`); ev('give', { who: id, with: other.id, what, n }); }
    }
    else if (act === 'build') {
      const kind = BP[d.kind] ? d.kind : null, bp = kind && BP[kind], b = kind && world.built[kind], pr0 = kind && world.projects[kind];
      const whose = !kind || pr0 ? null : !bp.own ? 'everyone' : d.whose === 'mine' || d.whose === 'everyone' ? d.whose : null;
      if (!kind) fail('wanted to build something, but wasn’t sure what');
      else if ((b?.n || 0) >= (bp.max || 1)) fail(`thought about building ${nameB(world, kind)}, but it is already there`);
      else if (a.at !== bp.at) fail(`wanted to work on ${nameB(world, kind)}, but that goes up at ${PLACES[bp.at].name}`);
      else if (!pr0 && !whose) fail(`went to start ${nameB(world, kind)}, but didn’t say whose it would be (mine or everyone)`);
      else {
        const need = still(world, kind), put = {}; let left = 4;
        for (const g of Object.keys(need)) { const n = Math.min(need[g], a.bag[g] || 0, left); if (n > 0) { put[g] = n; left -= n; } }
        if (!Object.keys(put).length) fail(`wanted to work on ${nameB(world, kind)}, but carried nothing it needs (${list(need)})`);
        else {
          const pr = pr0 || (world.projects[kind] = { got: {}, by: [], owner: whose === 'mine' ? id : null });
          for (const [g, n] of Object.entries(put)) { a.bag[g] -= n; add(pr.got, g, n); }
          if (!pr.by.includes(me.name)) pr.by.push(me.name);
          const own = pr.owner ? `${byId.get(pr.owner)?.name || 'a bud'}’s` : 'everyone’s';
          if (pr.owner && pr.owner !== id && byId.get(pr.owner)) both(me, byId.get(pr.owner), `you put ${list(put)} into ${byId.get(pr.owner).name}’s ${kind}`, `${me.name} put ${list(put)} into your ${kind}`);
          if (!Object.keys(still(world, kind)).length) {
            world.built[kind] = { n: (b?.n || 0) + 1, owner: pr.owner || null, mode: 'free', fee: null, by: [...new Set([...(b?.by || []), ...pr.by])], pledged: null }; delete world.projects[kind];
            bump(C, pr.owner ? 'builtOwned' : 'builtShared'); did = `put ${list(put)} into ${nameB(world, kind)} and finished it`;
            for (const o of cast) if (o.id !== id) remember(o.a, turn, `${nameB(world, kind)} was finished at ${PLACES[bp.at].name}, built by ${world.built[kind].by.join(', ')}. It is ${own}. ${bp.about}.`);
            ev('built', { who: id, kind, owner: pr.owner || null, at: bp.at, started: !pr0 });
          } else { did = `put ${list(put)} towards ${nameB(world, kind)} (${own}; still needs ${list(still(world, kind))})`; ev('build', { who: id, kind, owner: pr.owner || null, at: bp.at, started: !pr0 }); }
        }
      }
    }
    else if (act === 'improve') {
      const step = a.home.step || 0, next = HOME_STEPS[step + 1];
      if (!atHome) fail('wanted to work on the house, but wasn’t at home');
      else if (!next) fail('thought about making the house bigger, but it is as big as a home gets');
      else {
        if (next.shapes.includes(d.shape)) a.home.want = d.shape;
        const got = a.home.put || (a.home.put = {}), put = {}; let left = 4;
        for (const [g, n] of Object.entries(next.cost)) { const k2 = Math.min(n - (got[g] || 0), holds(a, g, true), left); if (k2 > 0) { put[g] = k2; left -= k2; } }
        if (!Object.keys(put).length) fail(`wanted to work on the house, but had nothing it needs (${list(Object.fromEntries(Object.entries(next.cost).map(([g, n]) => [g, n - (got[g] || 0)])))})`);
        else {
          for (const [g, n] of Object.entries(put)) { takeFrom(a, g, n, true); add(got, g, n); }
          const rest = Object.fromEntries(Object.entries(next.cost).map(([g, n]) => [g, n - (got[g] || 0)]).filter(([, n]) => n > 0));
          if (!Object.keys(rest).length) {
            const shape = next.shapes.includes(a.home.want) ? a.home.want : next.shapes[0]; a.home = { step: step + 1, shape, put: {} }; bump(C, 'homeSteps');
            did = `put ${list(put)} into the house and finished it: it is now ${SHAPE_NAMES[shape]}`;
            for (const o of cast) if (o.id !== id) remember(o.a, turn, `${me.name}’s home is now ${SHAPE_NAMES[shape]}.`);
            ev('home', { who: id, step: step + 1, shape });
          } else { did = `put ${list(put)} towards a bigger home (still needs ${list(rest)})`; ev('homeput', { who: id, step: step + 1 }); }
        }
      }
    }
    else if (act === 'use') {
      const kind = BP[d.kind] ? d.kind : null, b = kind && world.built[kind], owner = b && b.owner && byId.get(b.owner);
      if (!kind || !b || !b.n) fail('wanted the use of a building, but it isn’t built');
      else if (a.at !== BP[kind].at) fail(`wanted the use of ${nameB(world, kind)}, but it is at ${PLACES[BP[kind].at].name}`);
      else if (!b.owner || b.owner === id || b.mode === 'free') did = `found ${nameB(world, kind)} free to use`;
      else if (b.mode === 'closed') fail(`asked for the use of ${nameB(world, kind)}, but ${owner ? owner.name : 'its owner'} keeps it closed to others`);
      else if (a.pass[kind] === world.today) did = `already had today’s use of ${nameB(world, kind)}`;
      else if ((a.bag[b.fee.what] || 0) < b.fee.n) fail(`wanted the use of ${nameB(world, kind)}, but didn’t carry the fee (${b.fee.n} ${b.fee.what})`);
      else { a.bag[b.fee.what] -= b.fee.n; if (owner) hand(owner.a, b.fee.what, b.fee.n); a.pass[kind] = world.today; bump(C, 'fees'); bump(C, 'feesPaid', b.fee.n); did = `paid ${owner ? owner.name : 'the owner'} ${b.fee.n} ${b.fee.what} for the day’s use of ${nameB(world, kind)}`; if (owner) { remember(owner.a, turn, `${me.name} paid you ${b.fee.n} ${b.fee.what} for the day’s use of ${nameB(world, kind)}.`); both(me, owner, `you paid ${owner.name} ${b.fee.n} ${b.fee.what} to use the ${kind}`, `${me.name} paid you ${b.fee.n} ${b.fee.what} to use your ${kind}`); } ev('fee', { who: id, with: b.owner, kind, what: b.fee.what, n: b.fee.n }); }
    }
    else if (act === 'fee') {
      const kind = BP[d.kind] ? d.kind : null, b = kind && world.built[kind], mode = ['free', 'fee', 'closed', 'everyone'].includes(d.mode) ? d.mode : null, cap = lawOf(world, 'feecap');
      if (!kind || !b || !b.n) fail('wanted to set terms for a building, but it isn’t built');
      else if (b.owner !== id) fail(`wanted to set terms for ${nameB(world, kind)}, but it isn’t theirs`);
      else if (!mode) fail(`wanted to set terms for ${nameB(world, kind)}, but didn’t say which (free, fee, closed or everyone)`);
      else if (mode === 'everyone') { if (b.pledged) fail(`wanted to hand over ${nameB(world, kind)}, but it is pledged against a loan`); else { Object.assign(b, { owner: null, mode: 'free', fee: null }); bump(C, 'handedOver'); did = `handed ${nameB(world, kind)} over to everyone`; for (const o of cast) if (o.id !== id) remember(o.a, turn, `${me.name} handed ${nameB(world, kind)} over: it is everyone’s now.`); ev('terms', { who: id, kind, mode: 'everyone' }); } }
      else if (mode === 'fee') {
        const n = Math.min(int(d.n, 1, 4, 1), cap ? cap.amt : 4);
        if (cap && !cap.amt) fail(`wanted to charge for ${nameB(world, kind)}, but the law says no building may charge a fee`);
        else if (!what) fail(`wanted to charge for ${nameB(world, kind)}, but didn’t say what the fee is`);
        else { Object.assign(b, { mode: 'fee', fee: { n, what } }); did = `set a fee for ${nameB(world, kind)}: ${n} ${what} a day`; for (const o of cast) if (o.id !== id) remember(o.a, turn, `${me.name} now asks ${n} ${what} a day for the use of ${nameB(world, kind)}.`); ev('terms', { who: id, kind, mode: 'fee', what, n }); }
      }
      else { Object.assign(b, { mode, fee: null }); did = mode === 'free' ? `made ${nameB(world, kind)} free for every bud to use` : `closed ${nameB(world, kind)} to other buds`; for (const o of cast) if (o.id !== id) remember(o.a, turn, mode === 'free' ? `${me.name} made ${nameB(world, kind)} free to use.` : `${me.name} closed ${nameB(world, kind)} to other buds.`); ev('terms', { who: id, kind, mode }); }
    }
    else if (act === 'offer') {
      const want = G[d.want] ? d.want : null, m = int(d.m, 1, 12, 1), openStall = !other && a.at === 'market' && mayUse(world, 'stall', id, a), sale = !what && BP[d.kind] && world.built[d.kind]?.owner === id ? d.kind : null;
      const place = (o, text) => { world.offers = [...world.offers.filter((x) => x.from !== id), { from: id, fromName: me.name, to: openStall ? null : other.id, clock, turn, ...o }]; did = openStall ? `left an offer at the market stall: ${text}` : `offered ${other.name} ${text}`; if (!openStall) remember(other.a, turn, `${me.name} offered you ${text}.${say ? ` ${me.name} said: "${say}"` : ''} You can accept it.`); ev('offer', { who: id, with: openStall ? null : other.id, text }); };
      if (!other && !openStall) fail('wanted to make an offer, but there was nobody to make it to (an offer to every bud needs the use of the market stall)');
      else if (other && !here) fail(`wanted to make ${other.name} an offer, but ${other.name} wasn’t there`);
      else if (sale) { if (!want) fail(`wanted to sell ${nameB(world, sale)}, but didn’t say for what`); else if (world.built[sale].pledged) fail(`wanted to sell ${nameB(world, sale)}, but it is pledged against a loan`); else place({ building: sale, want, m }, `${nameB(world, sale)} for ${m} ${want}`); }
      else { const n = int(d.n, 1, 4, 1), m4 = Math.min(m, 4);
        if (!what || !want || what === want) fail('wanted to offer a swap, but didn’t say what for what');
        else if ((a.bag[what] || 0) < n) fail(`wanted to offer ${n} ${what}, but didn’t carry that many`);
        else place({ what, n, want, m: m4 }, `${n} ${what} for ${m4} ${want}`); }
    }
    else if (act === 'lend') {
      const amt = int(d.n, 1, LOAN_MAX, 1), want = G[d.want] ? d.want : what, m = int(d.m, 1, 12, amt), days = int(d.days, 1, 3, 1), cap = lawOf(world, 'returncap'), most = cap ? Math.ceil(amt * (1 + cap.amt / 100)) : 12;
      const mine = (world.loans || []).filter((l) => l.from === id && ['open', 'unpaid'].includes(l.state)).length;
      let pledge = null, bad = '';
      if (d.pledge === 'goods') { if (G[d.pwhat]) pledge = { what: d.pwhat, n: int(d.pn, 1, 6, 1) }; else bad = 'didn’t say what the pledge would be'; }
      else if (d.pledge === 'building') { const pk = BP[d.kind] ? d.kind : null, pb = pk && world.built[pk]; if (pb && other && pb.owner === other.id && !pb.pledged) pledge = { kind: pk }; else bad = `asked for a building as a pledge that isn’t ${other ? `${other.name}’s` : 'theirs'} to pledge`; }
      if (!other || other.id === id) fail('wanted to lend something, but wasn’t sure to whom');
      else if (!here) fail(`wanted to lend ${other.name} something, but ${other.name} wasn’t there`);
      else if (!what || (a.bag[what] || 0) < amt) fail(`wanted to lend ${other.name} ${amt} ${what || 'of something'}, but didn’t carry that many`);
      else if (bad) fail(`wanted to lend ${other.name} ${amt} ${what}, but ${bad}`);
      else if (m > most) fail(`wanted to lend ${amt} ${what} for ${m} ${want} back, but the law says a loan of ${amt} may ask back at most ${most}`);
      else if (mine >= LOANS_EACH) fail(`wanted to lend to ${other.name}, but already has ${LOANS_EACH} loans out`);
      else {
        const loan = { no: ++world.ln, from: id, fromName: me.name, to: other.id, toName: other.name, what, amt, back: { what: want, n: m }, days, pledge, state: 'offered' };
        world.offers = [...world.offers.filter((x) => x.from !== id), { from: id, fromName: me.name, to: other.id, clock, turn, loan }];
        did = `offered ${other.name} a loan: ${amt} ${what}, with ${m} ${want} to come back within ${days} day${days === 1 ? '' : 's'}${pledge ? `, against a pledge of ${pledge.kind ? nameB(world, pledge.kind) : `${pledge.n} ${pledge.what}`}` : ''}`;
        remember(other.a, turn, `${me.name} offered you ${offerText({ loan })}.${say ? ` ${me.name} said: "${say}"` : ''} You can accept it.`); ev('offer', { who: id, with: other.id, loan: loan.no, text: offerText({ loan }) });
      }
    }
    else if (act === 'accept') {
      const o = other && world.offers.find((x) => x.from === other.id && (x.to === id || (!x.to && x.from !== id)));
      const drop = () => { world.offers = world.offers.filter((x) => x !== o); };
      if (!o) fail(other ? `went to take up ${other.name}’s offer, but there wasn’t one` : 'wanted to accept an offer, but wasn’t sure whose');
      else if (o.to ? !here : a.at !== 'market') fail(o.to ? `went to take up ${other.name}’s offer, but ${other.name} wasn’t there` : 'wanted to take up an offer from the stall, but wasn’t at the market');
      else if (o.loan) {
        const l = o.loan, p = l.pledge, pb = p && p.kind ? world.built[p.kind] : null, owing = (world.loans || []).filter((x) => x.to === id && ['open', 'unpaid'].includes(x.state)).length;
        if ((other.a.bag[l.what] || 0) < l.amt) { drop(); fail(`went to take ${other.name}’s loan, but ${other.name} no longer carried the ${l.what}`); }
        else if (owing >= LOANS_EACH) fail(`wanted to take ${other.name}’s loan, but already owes on ${LOANS_EACH} loans`);
        else if (p && !p.kind && (a.bag[p.what] || 0) < p.n) fail(`wanted to take ${other.name}’s loan, but didn’t carry the pledge (${p.n} ${p.what})`);
        else if (p && p.kind && (!pb || pb.owner !== id || pb.pledged)) fail(`wanted to take ${other.name}’s loan, but couldn’t pledge ${nameB(world, p.kind)}`);
        else {
          if (p && !p.kind) { a.bag[p.what] -= p.n; p.held = true; } else if (p) pb.pledged = l.no;
          other.a.bag[l.what] -= l.amt; hand(a, l.what, l.amt);
          Object.assign(l, { state: 'open', made: clock, due: clock + l.days * DAY_MIN, day: world.day || 0 }); world.loans.push(l); drop(); bump(C, 'loans'); bump(C, 'lent', l.amt);
          did = `took a loan from ${other.name}: ${l.amt} ${l.what}, with ${l.back.n} ${l.back.what} to go back within ${l.days} day${l.days === 1 ? '' : 's'}`;
          remember(other.a, turn, `${me.name} took your loan (loan ${l.no}): you lent ${l.amt} ${l.what}; ${l.back.n} ${l.back.what} is to come back within ${l.days} day${l.days === 1 ? '' : 's'}.`);
          both(me, other, `${other.name} lent you ${l.amt} ${l.what}`, `you lent ${me.name} ${l.amt} ${l.what}`); ev('loan', { who: other.id, with: id, loan: l.no, what: l.what, n: l.amt, back: l.back, days: l.days, pledge: p ? (p.kind || `${p.n} ${p.what}`) : null });
        }
      }
      else if (o.building) {
        const b = world.built[o.building];
        if (!b || b.owner !== other.id || b.pledged) { drop(); fail(`went to buy ${nameB(world, o.building)}, but it was no longer ${other.name}’s to sell`); }
        else if ((a.bag[o.want] || 0) < o.m) fail(`wanted to buy ${nameB(world, o.building)}, but didn’t carry ${o.m} ${o.want}`);
        else { a.bag[o.want] -= o.m; hand(other.a, o.want, o.m); Object.assign(b, { owner: id, mode: 'free', fee: null }); drop(); bump(C, 'sales'); did = `bought ${nameB(world, o.building)} from ${other.name} for ${o.m} ${o.want}`; for (const x of cast) if (x.id !== id) remember(x.a, turn, x.id === other.id ? `${me.name} bought ${nameB(world, o.building)} from you for ${o.m} ${o.want}.` : `${me.name} bought ${nameB(world, o.building)} from ${other.name}. It is ${me.name}’s now.`); both(me, other, `you bought the ${o.building} from ${other.name}`, `${me.name} bought the ${o.building} from you`); ev('sale', { who: id, with: other.id, kind: o.building, what: o.want, n: o.m }); }
      }
      else if ((a.bag[o.want] || 0) < o.m) fail(`wanted to take up ${other.name}’s offer, but didn’t carry ${o.m} ${o.want}`);
      else if ((other.a.bag[o.what] || 0) < o.n) { drop(); fail(`went to take up ${other.name}’s offer, but ${other.name} no longer carried the ${o.what}`); }
      else {
        a.bag[o.want] -= o.m; other.a.bag[o.what] -= o.n; hand(other.a, o.want, o.m); hand(a, o.what, o.n); drop(); bump(C, 'trades'); bump(C, 'traded', o.n + o.m);
        did = `swapped with ${other.name}: gave ${o.m} ${o.want}, got ${o.n} ${o.what}`; remember(other.a, turn, `${me.name} took up your offer: you gave ${o.n} ${o.what} and got ${o.m} ${o.want}.`);
        both(me, other, `you swapped ${o.m} ${o.want} for ${other.name}’s ${o.n} ${o.what}`, `${me.name} swapped ${o.m} ${o.want} for your ${o.n} ${o.what}`); ev('swap', { who: id, with: other.id, gave: { what: o.want, n: o.m }, got: { what: o.what, n: o.n } });
      }
    }
    else if (act === 'store' || act === 'take') {
      const shared = a.at === 'square' || (a.at === 'works' && has(world, 'storehouse')), S = atHome ? a.chest : shared ? world.shelf : null, max = atHome ? chestMax(a) : shelfMax(world), name = atHome ? 'the chest at home' : 'the shared store', want = int(d.n, 1, 4, 1);
      if (!S) fail('looked for a store, but there is none here: the shared store is in the square and the chest is at home');
      else if (act === 'store') { const n = Math.min(want, what ? a.bag[what] || 0 : 0, max - count(S)); if (!what || !(a.bag[what] > 0)) fail(`wanted to put ${what || 'something'} in ${name}, but carried none`); else if (n < 1) fail(`found ${name} full`); else { a.bag[what] -= n; add(S, what, n); if (shared && !atHome) { bump(C, 'pooled', n); bump(C, 'pools'); } did = `put ${n} ${what} in ${name}`; ev('store', { who: id, what, n, shared: !atHome }); } }
      else {
        const keeper = !atHome && lawOf(world, 'keeper'), group = !atHome && lawOf(world, 'storefor'), ration = !atHome && lawOf(world, 'ration'), took = a.took && a.took.day === world.today ? a.took.n : 0;
        const n = Math.min(want, what ? S[what] || 0 : 0, roomIn(a), ration ? ration.amt - took : 99);
        if (keeper && keeper.who !== id) fail(`went to take from the shared store, but the law says only ${keeper.whoName} may`);
        else if (group && !world.groups.some((g) => g.name === group.group && g.members.some((y) => y.id === id))) fail(`went to take from the shared store, but the law says only members of ${group.group} may`);
        else if (ration && took >= ration.amt) fail(`went to take from the shared store, but had already taken today’s ${ration.amt}`);
        else if (!what || !(S[what] > 0)) fail(`looked in ${name} for ${what || 'something'}, but there was none`);
        else if (n < 1) fail('couldn’t carry any more');
        else { S[what] -= n; add(a.bag, what, n); if (!atHome) { a.took = { day: world.today, n: took + n }; bump(C, 'drawn', n); bump(C, 'draws'); } did = `took ${n} ${what} from ${name}`; ev('take', { who: id, what, n, shared: !atHome }); }
      }
    }
    else if (act === 'repay' || act === 'forgive') {
      const mine = (world.loans || []).filter((l) => (act === 'repay' ? l.to : l.from) === id && ['open', 'unpaid'].includes(l.state)), no = Math.round(Number(d.on));
      const l = mine.find((x) => x.no === no) || (other ? mine.find((x) => (act === 'repay' ? x.from : x.to) === other.id) : null) || (mine.length === 1 ? mine[0] : null);
      const them = l && byId.get(act === 'repay' ? l.from : l.to), themName = l ? (act === 'repay' ? l.fromName : l.toName) : '';
      if (!l) fail(act === 'repay' ? 'wanted to repay a loan, but wasn’t sure which' : 'wanted to forgive a loan, but wasn’t sure which');
      else if (act === 'repay') {
        if (holds(a, l.back.what, atHome) < l.back.n) fail(`wanted to repay ${themName}, but didn’t have the ${l.back.n} ${l.back.what}`);
        else { const late = l.state === 'unpaid' || clock > l.due; takeFrom(a, l.back.what, l.back.n, atHome); if (them) hand(them.a, l.back.what, l.back.n); releasePledge(world, l, byId); Object.assign(l, { state: late ? 'late' : 'repaid', closed: clock }); bump(C, late ? 'repaidLate' : 'repaid');
          did = `repaid ${themName} ${l.back.n} ${l.back.what}${late ? ', late' : ''}`; if (them) { remember(them.a, turn, `${me.name} repaid your loan (loan ${l.no}): ${l.back.n} ${l.back.what}${late ? ', late' : ', on time'}.`); both(me, them, `you repaid ${themName}’s loan${late ? ' late' : ''}`, `${me.name} repaid your loan${late ? ' late' : ' on time'}`); } ev('repay', { who: id, with: l.from, loan: l.no, late, what: l.back.what, n: l.back.n }); }
      }
      else if (Number(d.days) > 0) { const more = int(d.days, 1, 3, 1); Object.assign(l, { due: Math.max(l.due, clock) + more * DAY_MIN, state: 'open' }); bump(C, 'extended'); did = `gave ${themName} ${more} more day${more === 1 ? '' : 's'} on a loan`; if (them) { remember(them.a, turn, `${me.name} gave you ${more} more day${more === 1 ? '' : 's'} to repay loan ${l.no}.`); both(me, them, `you gave ${themName} more time on a loan`, `${me.name} gave you more time on a loan`); } ev('extend', { who: id, with: l.to, loan: l.no, days: more }); }
      else { releasePledge(world, l, byId); Object.assign(l, { state: 'forgiven', closed: clock }); bump(C, 'forgiven'); did = `cancelled ${themName}’s loan of ${l.amt} ${l.what}`; if (them) { remember(them.a, turn, `${me.name} cancelled your loan (loan ${l.no}): you owe nothing on it.`); both(me, them, `you cancelled ${themName}’s loan`, `${me.name} cancelled your loan`); } ev('forgive', { who: id, with: l.to, loan: l.no }); }
    }
    else if (act === 'promise') {
      const text = tidy(d.about, 100), days = int(d.days, 0, 3, 0), open = (world.promises || []).filter((p) => p.from === id && p.state === 'open').length;
      if (!other || other.id === id) fail('wanted to promise something, but wasn’t sure to whom');
      else if (!here) fail(`wanted to promise ${other.name} something, but ${other.name} wasn’t there`);
      else if (!text) fail(`wanted to promise ${other.name} something, but didn’t say what`);
      else if (open >= 4) fail('already has four promises to keep');
      else { const p = { no: ++world.prn, from: id, fromName: me.name, to: other.id, toName: other.name, text, made: clock, due: clock + (days ? days * DAY_MIN : 240), day: world.day || 0, state: 'open' }; world.promises = [...world.promises, p].slice(-80); bump(C, 'promises'); did = `promised ${other.name}: “${text}”`; remember(other.a, turn, `${me.name} promised you: “${text}”.`); both(me, other, `you promised ${other.name}: “${tidy(text, 60)}”`, `${me.name} promised you: “${tidy(text, 60)}”`); ev('promise', { who: id, with: other.id, promise: p.no, text }); }
    }
    else if (act === 'judge') {
      const due = (world.promises || []).filter((p) => p.to === id && p.state === 'due'), p = due.find((x) => x.no === Math.round(Number(d.on))) || (due.length === 1 ? due[0] : null), them = p && byId.get(p.from);
      if (!p) fail('wanted to say whether a promise was kept, but wasn’t sure which');
      else if (typeof d.yes !== 'boolean') fail(`thought about ${p.fromName}’s promise, but didn’t say whether it was kept`);
      else { p.state = d.yes ? 'kept' : 'broken'; p.closed = clock; bump(C, d.yes ? 'kept' : 'broken'); did = `said ${p.fromName} ${d.yes ? 'kept' : 'did not keep'} the promise (“${tidy(p.text, 60)}”)`; if (them) { remember(them.a, turn, `${me.name} said you ${d.yes ? 'kept' : 'did not keep'} your promise (“${tidy(p.text, 60)}”).`); both(me, them, `${p.fromName} ${d.yes ? 'kept' : 'broke'} a promise to you`, `${me.name} said you ${d.yes ? 'kept' : 'broke'} your promise`); } ev(d.yes ? 'kept' : 'broken', { who: p.from, with: id, promise: p.no, text: p.text }); }
    }
    else if (act === 'found' || act === 'join') {
      const gname = tidy(d.group, 30), g = world.groups.find((x) => x.name.toLowerCase() === gname.toLowerCase()), mine = world.groups.filter((x) => x.members.some((y) => y.id === id)).length;
      if (!gname) fail(`wanted to ${act} a group, but didn’t name it`);
      else if (mine >= 3) fail('is already in three groups');
      else if (act === 'found') { if (g) fail(`wanted to found ${gname}, but it already exists`); else if (world.groups.length >= GROUPS_MAX) fail('wanted to found a group, but the island has as many as it can keep track of'); else { world.groups.push({ name: gname, about: tidy(d.about, 100) || 'no purpose given', founder: id, turn, members: [{ id, name: me.name }] }); bump(C, 'groups'); did = `founded a group: ${gname}`; for (const o of cast) if (o.id !== id) remember(o.a, turn, `${me.name} founded a group called ${gname}: ${tidy(d.about, 100) || 'no purpose given'}.`); ev('group', { who: id, group: gname, about: tidy(d.about, 100) }); } }
      else if (!g) fail(`wanted to join ${gname}, but there is no such group`);
      else if (g.members.some((y) => y.id === id)) fail(`is already in ${g.name}`);
      else { g.members.push({ id, name: me.name }); did = `joined ${g.name}`; for (const y of g.members) if (y.id !== id && byId.get(y.id)) remember(byId.get(y.id).a, turn, `${me.name} joined ${g.name}.`); ev('join', { who: id, group: g.name }); }
    }
    else if (act === 'propose') {
      const law = draftLaw(d, world, byName);
      if (a.at !== 'board' && !(a.at === 'works' && has(world, 'hall'))) fail('wanted to propose a law, but proposals are pinned at the notice board');
      else if (!law) fail('wanted to propose a law, but it didn’t make sense as written');
      else if (world.proposals.some((p) => p.by === id)) fail('already has a proposal waiting on a vote');
      else if (world.proposals.length >= PROPOSALS_MAX) fail('went to pin a proposal, but the board was full');
      else { const p = { n: ++world.pn, law, by: id, byName: me.name, turn, clock, yes: [id], no: [] }; world.proposals.push(p); bump(C, 'proposals'); did = `proposed a law (#${p.n}): ${law.text}`; for (const o of cast) if (o.id !== id) remember(o.a, turn, `${me.name} proposed a law (#${p.n}): ${law.text}.${say ? ` ${me.name} said: "${say}"` : ''} You can vote on it.`); ev('propose', { who: id, n: p.n, kind: law.kind, text: law.text }); }
    }
    else if (act === 'vote') {
      const p = world.proposals.find((x) => x.n === Math.round(Number(d.on))) || (world.proposals.length === 1 ? world.proposals[0] : null);
      if (!p) fail('wanted to vote, but wasn’t sure on what');
      else if (p.yes.includes(id) || p.no.includes(id)) fail(`had already voted on proposal ${p.n}`);
      else { (d.yes === false ? p.no : p.yes).push(id); bump(C, 'votes'); did = `voted ${d.yes === false ? 'no' : 'yes'} on proposal ${p.n} (${p.law.text})`; ev('vote', { who: id, n: p.n, yes: d.yes !== false }); }
    }
    else if (act === 'craft') {
      const r = world.recipes.find((x) => x.out === d.make) || (world.recipes.length === 1 ? world.recipes[0] : null);
      if (!r) fail('wanted to make something, but there is no way to make that');
      else if (!has(world, r.at)) fail(`wanted to make ${G[r.out].name}, but ${nameB(world, r.at)} has not been built`);
      else if (a.at !== BP[r.at].at) fail(`wanted to make ${G[r.out].name}, but that is done at ${nameB(world, r.at)}`);
      else if (!mayUse(world, r.at, id, a)) fail(`wanted to make ${G[r.out].name}, but doesn’t have the use of ${nameB(world, r.at)}`);
      else if (Object.entries(r.in).some(([g, n]) => (a.bag[g] || 0) < n)) fail(`wanted to make ${G[r.out].name}, but it takes ${list(r.in)}`);
      else if (roomIn(a) + count(r.in) < r.n) fail('couldn’t carry any more');
      else { for (const [g, n] of Object.entries(r.in)) a.bag[g] -= n; add(a.bag, r.out, r.n); bump(C, 'made', r.n); did = `made ${r.n} ${G[r.out].name} at ${nameB(world, r.at)}`; ev('craft', { who: id, what: r.out, n: r.n }); }
    }
    else if (act === 'wish') {
      const text = tidy(d.wish, 130);
      if (!text) fail('made a wish, but couldn’t put it into words');
      else if (world.wishes.some((w) => w.by === id && clock - (w.clock ?? -1e9) < DAY_MIN / 2)) fail('has already made a wish lately');
      else { world.wishes = [...world.wishes, { by: id, name: me.name, text, turn, clock }].slice(-30); did = `wished the island had: ${text}`; ev('wish', { who: id, text }); }
    }
    Object.assign(a, { doing: did, say: ok || act === 'talk' ? say : '', why, lastOk: ok, act, with: here ? other.id : null, item: act === 'build' || act === 'use' || act === 'fee' ? (BP[d.kind] ? d.kind : null) : act === 'craft' ? (d.make || null) : what, busyUntil: ok && SLOW.includes(act) ? clock + dt + SLOW_MIN : 0 });
    if (act !== 'talk' || !ok) remember(a, turn, `You ${toYou(did)}.${a.say ? ` You said: "${a.say}"` : ''}`);
    feed.push({ t: turn, who: id, name: me.name, act, text: did, say: a.say, why, ok, mood: a.mood ? a.mood.word : null });
    if (a.whisper && !a.whisper.used) { a.whisper.used = true; a.whisper.did = did; }
  }

  // time passes: a visitor whose host has gone out leaves too; feelings slip; what was taken grows back
  for (const x of cast) if (isHome(x.a.at) && x.a.at !== homeOf(x.id)) { const host = byId.get(String(x.a.at).slice(5)); if (!host || host.a.at !== x.a.at) { x.a.at = 'square'; remember(x.a, turn, `${host ? host.name : 'Your host'} went out, so you left too and walked to the square.`); } }
  const lamps = Math.min(3, world.built.lamp?.n || 0), slowed = (need) => Math.min(0.08, fx(world, 'slow').filter((e) => (e.need === 'cozy' ? 'rest' : e.need) === need).reduce((x, e) => x + e.amount, 0));
  for (const { a } of cast) for (const [need, slip] of Object.entries(SLIP)) a.needs[need] = r3(clamp((a.needs[need] ?? 6) - Math.max(0.05, (need === 'rest' ? slip - lamps * 0.04 : slip) - slowed(need)) * k));
  const grown = (g) => fx(world, 'grow').filter((e) => e.good === g).reduce((x, e) => x + e.amount, 0);
  for (const g of Object.keys(GOODS)) world.stock[g] = Math.min(GOODS[g].max + grown(g), r3((world.stock[g] || 0) + (GOODS[g].grow + grown(g) / 8) * k));
  world.clock = r3(clock + dt);
  world.offers = world.offers.filter((o) => world.clock - (o.clock ?? clock) < LAPSE_MIN && byId.has(o.from));
  settle(world, cast, events);
  closeVotes(world, cast, events);
  return { feed, events, talks };
}

// What falls due: a loan past its day (the pledge passes to the lender, or the ledger says it was not repaid), and a
// promise past its day (the bud it was made to is asked whether it was kept).
export function settle(world, cast, events = []) {
  const byId = new Map(cast.map((x) => [x.id, x])), turn = world.turn, C = world.counts || (world.counts = {});
  for (const l of world.loans || []) {
    if (l.state !== 'open' || world.clock <= l.due) continue;
    const lender = byId.get(l.from), borrower = byId.get(l.to), p = l.pledge;
    if (p && (p.kind || p.held)) {
      if (p.kind) { const b = world.built[p.kind]; if (b) Object.assign(b, { owner: l.from, mode: 'free', fee: null, pledged: null }); } else if (lender) hand(lender.a, p.what, p.n);
      Object.assign(l, { state: 'seized', closed: world.clock, pledge: { ...p, held: false } }); bump(C, 'seized');
      const got = p.kind ? nameB(world, p.kind) : `${p.n} ${p.what}`;
      if (lender) { remember(lender.a, turn, `${l.toName} did not repay loan ${l.no} in time, so what was pledged (${got}) is yours now.`); moment(world, lender.a, l.to, `${l.toName} did not repay your loan in time; the pledge passed to you`); }
      if (borrower) { remember(borrower.a, turn, `You did not repay loan ${l.no} to ${l.fromName} in time, so what you pledged (${got}) is ${l.fromName}’s now.`); moment(world, borrower.a, l.from, `you did not repay ${l.fromName} in time; your pledge passed to them`); }
      events.push({ k: 'seized', t: turn, who: l.to, with: l.from, loan: l.no, got });
    } else {
      l.state = 'unpaid'; l.missed = world.clock; bump(C, 'unpaid');
      if (lender) { remember(lender.a, turn, `${l.toName} did not repay loan ${l.no} in time (${l.back.n} ${l.back.what}). Nothing was pledged. The ledger says so.`); moment(world, lender.a, l.to, `${l.toName} did not repay your loan of ${l.amt} ${l.what} in time`); }
      if (borrower) { remember(borrower.a, turn, `You did not repay loan ${l.no} to ${l.fromName} in time (${l.back.n} ${l.back.what}). The ledger says so. You can still repay it.`); moment(world, borrower.a, l.from, `you did not repay ${l.fromName}’s loan in time`); }
      events.push({ k: 'unpaid', t: turn, who: l.to, with: l.from, loan: l.no, what: l.back.what, n: l.back.n });
    }
  }
  for (const p of world.promises || []) {
    if (p.state === 'open' && world.clock > p.due) { p.state = 'due'; p.dueAt = world.clock; const to = byId.get(p.to); if (to) remember(to.a, turn, `${p.fromName}’s promise to you is due now: “${p.text}”. You can say whether it was kept.`); events.push({ k: 'due', t: turn, who: p.from, with: p.to, promise: p.no, text: p.text }); }
    else if (p.state === 'due' && world.clock - p.dueAt > DAY_MIN) p.state = 'unjudged';
  }
}

// A conversation: the opening line (from resolve) and whatever was said back (lib/agents.js asks each bud in turn).
// lines: [{ who: id, text }]. Both buds remember it, and it goes on the bond between them.
export function finishTalk(world, cast, talk, lines) {
  const x = cast.find((c) => c.id === talk.a), y = cast.find((c) => c.id === talk.b); if (!x || !y) return null;
  const said = lines.filter((l) => l.text).slice(0, 6);
  for (const [me, them] of [[x, y], [y, x]]) {
    remember(me.a, world.turn, `You and ${them.name} talked. ${said.map((l) => `${l.who === me.id ? 'You' : them.name}: "${l.text}"`).join(' ')}`, 420);
    const theirs = said.filter((l) => l.who === them.id).at(-1);
    moment(world, me.a, them.id, theirs ? `you talked; ${them.name} said “${tidy(theirs.text, 70)}”` : `you spoke to ${them.name}, who didn’t answer`);
  }
  return { k: 'talk', t: world.turn, who: x.id, with: y.id, at: talk.at, lines: said };
}

// A new morning. Everyone slept in their own bed and wakes there; gardens give their berries; the morning laws run.
export function dawn(world, cast, events = []) {
  world.day = (world.day || 0) + 1;
  // the island is full again each morning
  for (const g of Object.keys(GOODS)) world.stock[g] = GOODS[g].max + fx(world, 'grow').filter((e) => e.good === g).reduce((x, e) => x + e.amount, 0);
  for (const c of cast) {
    const a = c.a; a.at = homeOf(c.id); a.needs.rest = Math.max(a.needs.rest ?? 0, 7); a.busyUntil = 0;
    Object.assign(a, { act: 'rest', doing: 'woke up at home', say: '', with: null, lastOk: true });
    remember(a, world.turn, 'You slept at home last night and have just woken up there.');
  }
  const g = world.built.garden;
  if (g && g.n) {
    const owner = g.owner && cast.find((c) => c.id === g.owner);
    if (owner) { const n = Math.min(GARDEN_YIELD, Math.max(0, chestMax(owner.a) - count(owner.a.chest))); add(owner.a.chest, 'berries', n); if (n) remember(owner.a, world.turn, `Your garden gave ${n} berries this morning; they are in your chest.`); }
    else if (!g.owner) add(world.shelf, 'berries', Math.min(GARDEN_YIELD, Math.max(0, shelfMax(world) - count(world.shelf))));
  }
  dawnLaws(world, cast, events);
  events.push({ k: 'dawn', t: world.turn, day: world.day });
}
