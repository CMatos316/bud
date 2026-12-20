// Everyone's buds in this server, for the floating island, with the sticky notes on them. Members only.
import { readSession } from '../lib/session.js';
import { db, refs, Timestamp } from '../lib/firebase.js';
import { GUILD_ID } from '../lib/discord.js';
import { budForWorld } from '../lib/bud.js';
import { RETRY_AFTER_MS } from '../lib/notes.js';
import { latestIssue } from '../lib/newsletter.js';
import { sameOrigin } from '../lib/session.js';
import { lifeDiary, hobbyOf, HOBBY_LABEL } from '../lib/life.js';
import { games as gamesRef } from '../lib/peekaboo.js';
import { counts as doodleCounts } from '../lib/doodlemail.js';
import { myGames as myPults } from '../lib/bpgame.js';
import { wearing, grantOnVisit, wardrobeView } from '../lib/wardrobe.js';
import { inCommon, cleanTags, ensureTags } from '../lib/interests.js';
import { townFor } from '../lib/townStore.js';
import { awayView, awayAct, porchOf, gloamShelf, dinnerToast, dinnerToasts } from '../lib/away.js';
import { houseView, houseSet } from '../lib/house.js';
import { gloamTalk, gloamForget } from '../lib/gloam.js';
import { dayKey, dinnerOn } from '../js/away.js';
import { thanksgivingHello } from '../lib/greeting.js';
import { whoInvite } from '../lib/whoinvite.js';
import { allSheets } from '../lib/sheet.js';
import { agentsView, whisper, homeLife, islandStatus, islandSummary } from '../lib/agents.js';
import { blankBuds } from '../lib/run.js';
import { waitUntil } from '@vercel/functions';
import { choresView, choreDone } from '../lib/chores.js';
import { askStore, storeWaiting } from '../lib/storeAsks.js';

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const MAX_BUDS = 200;
// Everything the world needs except the full-size paint, which is fetched only for buds without a small copy.
const FIELDS = ['trueName', 'nickname', 'outline', 'eye', 'eyeStyle', 'paintSmallJpeg', 'owner', 'updatedAt', 'createdAt', 'voice'];
const DIARY_WINDOW_MS = 12 * 3600e3;   // the diary always covers at least the last 12 hours
const DIARY_MAX = 8;

export async function GET(request) {
  const session = readSession(request);
  if (!session) return json({ error: 'sign in first' }, 401);
  try {
    const me = session.id;
    // just the living island's latest (the page asks every half minute while it is open)
    if (new URL(request.url).searchParams.get('island') === 'status') return new Response(JSON.stringify(await islandStatus(), null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
    // what the buds have been doing so far, read back from the record (read-only)
    // (?run= a run's id, 'before' or 'all'; with none, the run that is going or last went. &day= one island day of it.)
    if (new URL(request.url).searchParams.get('island') === 'summary') { const sp = new URL(request.url).searchParams; return new Response(JSON.stringify(await islandSummary(String(sp.get('run') || '').slice(0, 40) || 'now', /^\d{1,2}$/.test(sp.get('day') || '') ? Number(sp.get('day')) : null), null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }); }
    if (new URL(request.url).searchParams.get('island') === '1') { const [island, chores, storeAsks] = await Promise.all([agentsView(me), choresView().catch(() => null), storeWaiting(me).catch(() => [])]); return json({ island, chores, storeAsks }); }
    // each bud asks its own person for the "who am I?" chat, once (lib/whoinvite.js): a look first, then &send=1
    if (new URL(request.url).searchParams.get('invite') === 'whoami') { const r = await whoInvite(me, { send: new URL(request.url).searchParams.get('send') === '1' }); return new Response(JSON.stringify(r, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }); }
    // a one-off hello from Bud to the server (lib/greeting.js)
    if (new URL(request.url).searchParams.get('greet') === 'thanksgiving') { const r = await thanksgivingHello(me); return json(r, r.status || 200); }
    // Lighthouse Rock (/far) only needs your own bud and what you've done there
    if (new URL(request.url).searchParams.get('away') === '1') {
      const [budDoc, userDoc] = await Promise.all([refs.bud(me).get(), refs.user(me).get()]);
      const d = budDoc.exists ? budDoc.data() : null, bud = d ? budForWorld(me, d, session.name, true) : null;
      // the one evening everybody is over for dinner (js/away.js dinnerOn): send the other buds too, so they can be at the table
      let guests, toasts;
      if (dinnerOn()) {
        toasts = await dinnerToasts();
        const all = await db().collection('guilds').doc(GUILD_ID).collection('buds').select(...FIELDS).limit(MAX_BUDS).get();
        guests = all.docs.filter((x) => x.id !== me).map((x) => budForWorld(x.id, x.data(), null, false)).filter((b) => b.r.length === 64);
      }
      return json({ me: { id: me, name: session.name }, bud: bud && bud.r.length === 64 ? bud : null, day: dayKey(), away: awayView(userDoc.exists ? userDoc.get('away') : null), shelf: await gloamShelf(), ...(guests ? { guests, toasts } : {}) });
    }
    // inside someone's home (/house): what's on the walls and shelves
    const house = new URL(request.url).searchParams.get('house');
    if (house) { try {
      // with the living island: is its bud in, what is it up to, and who is round visiting (lib/agents.js)
      const view = await houseView(house, me), life = await homeLife(house).catch(() => null);
      if (life) { const names = await Promise.all(life.guests.slice(0, 6).map(async (id) => { const b = await refs.bud(id).get(); return b.exists ? String(b.get('nickname') || b.get('trueName') || '') : ''; })); view.life = { ...life, guests: names.filter(Boolean) }; }
      return json(view); } catch (err) { if (err.expose) return json({ error: err.message }, err.status); throw err; } }
    const buds = db().collection('guilds').doc(GUILD_ID).collection('buds');
    const [snap, pending, sent, friendships, meDoc, photos, profileDoc, news, gameSnap, profileSnap, allFriends] = await Promise.all([
      buds.select(...FIELDS).limit(MAX_BUDS).get(),
      // every unanswered note on the island: anyone can see that a bud has notes on it, not what they say
      refs.notes().where('status', '==', 'pending').select('from', 'to', 'color', 'text', 'createdAt').limit(2000).get(),
      refs.notes().where('from', '==', me).select('to', 'color', 'text', 'status', 'answeredAt').get(),
      refs.friends().where('members', 'array-contains', me).get(),
      refs.user(me).get(),
      // photos your bud was in (filtered by time below, so no extra index is needed)
      refs.photos().where('buds', 'array-contains', me).limit(30).get(),
      refs.profile(me).get(),
      latestIssue().catch(() => null),
      gamesRef().where('players', 'array-contains', me).get().catch(() => ({ docs: [] })),
      // everyone's tagged interests: for the props buds wear and what you have in common (never sent as-is)
      db().collection('guilds').doc(GUILD_ID).collection('profiles').select('tags', 'shareInterests').get(),
      // every friendship on the island: the friendship tree grows a heart for each
      refs.friends().select('members', 'since').limit(400).get().catch(() => ({ docs: [] })),
    ]);
    const tagsOf = new Map(profileSnap.docs.map((d) => [d.id, cleanTags(d.get('tags'))]));
    const sharing = new Set(profileSnap.docs.filter((d) => d.get('shareInterests') !== false).map((d) => d.id));
    // your own interests from before tagging existed get tagged in the background
    if (profileDoc.exists && (profileDoc.get('interests') || []).length > (profileDoc.get('tags') || []).length) {
      waitUntil(ensureTags(me).catch((err) => console.error('tagging failed:', err)));
    }
    // seasonal gear and the crown turn up in your wardrobe when you visit
    const granted = await grantOnVisit(me, meDoc.exists ? meDoc.data() : null).catch((err) => { console.error('wardrobe grant failed:', err); return null; });
    // When you were last here, so your bud can greet you to match ("oh hi again!" vs "it's been forever!").
    const lastVisit = meDoc.exists ? meDoc.get('lastIslandVisit')?.toMillis() ?? null : null;
    await refs.user(me).set({ lastIslandVisit: Timestamp.now() }, { merge: true });
    const stickies = new Map();   // bud owner -> colors of the notes stuck on it
    const inbox = [];             // notes stuck on my bud, which only I can read
    for (const n of pending.docs) {
      const { from, to, color, text, createdAt } = n.data();
      if (!stickies.has(to)) stickies.set(to, []);
      stickies.get(to).push(color);
      if (to === me) inbox.push({ from, color, text, at: createdAt?.toMillis() ?? 0 });
    }
    const mySent = new Map(sent.docs.map((n) => [n.get('to'), {
      text: n.get('text'), color: n.get('color'), status: n.get('status'),
      retryAt: n.get('status') === 'declined' ? (n.get('answeredAt')?.toMillis() ?? 0) + RETRY_AFTER_MS : null,
    }]));
    const friendIds = new Set(friendships.docs.flatMap((f) => f.get('members')).filter((id) => id !== me));

    // Older buds saved before the small copy existed: fall back to their full paint.
    const missing = snap.docs.filter((d) => !d.get('paintSmallJpeg'));
    const full = missing.length ? await db().getAll(...missing.map((d) => d.ref), { fieldMask: ['paintJpeg'] }) : [];
    const fullPaint = new Map(full.map((d) => [d.id, d.get('paintJpeg')]));

    // Owner display names, so a bud can say whose it is.
    const people = [...new Set([...snap.docs.map((d) => d.id), ...inbox.map((n) => n.from)])];
    const owners = people.length ? await db().getAll(...people.map((id) => refs.user(id)), { fieldMask: ['displayName', 'wardrobe', 'away'] }) : [];
    const names = new Map(owners.map((d) => [d.id, d.exists ? d.get('displayName') : null]));
    const wardrobes = new Map(owners.map((d) => [d.id, d.exists ? d.get('wardrobe') || null : null]));
    const porches = new Map(owners.map((d) => [d.id, d.exists ? porchOf(d.get('away')) : []]));
    if (granted) wardrobes.set(me, { ...(wardrobes.get(me) || {}), items: granted.items });
    const myTags = tagsOf.get(me) || [], iShare = sharing.has(me);

    const sheets = await allSheets().catch((err) => { console.error('sheets failed:', err); return new Map(); });
    const list = snap.docs.map((d) => {
      const data = d.data();
      if (!data.paintSmallJpeg && fullPaint.has(d.id)) data.paintJpeg = fullPaint.get(d.id);
      return {
        ...budForWorld(d.id, data, names.get(d.id), d.id === me),
        stickies: (stickies.get(d.id) || []).slice(0, 8),
        myNote: mySent.get(d.id) || null,
        friend: friendIds.has(d.id),
        wear: wearing(tagsOf.get(d.id) || [], wardrobes.get(d.id)),
        // only the things you share, and only if you both said yes to showing them
        common: d.id !== me && iShare && sharing.has(d.id) ? inCommon(myTags, tagsOf.get(d.id) || []) : null,
        hobby: hobbyOf(d.id), hobbyLabel: HOBBY_LABEL[hobbyOf(d.id)],
        sheet: sheets.get(d.id) || null,   // who it is (lib/sheet.js): identity, values, role, ties
        // what it brought back from Lighthouse Rock, set out on its porch
        porch: porches.get(d.id) || [],
      };
    }).filter((b) => b.r.length === 64);
    // The living island (lib/agents.js). During a run of the terrarium the blank buds live on it too (lib/run.js): they
    // have a name, a plain round look, and nothing a member's bud has (no notes, friends, wardrobe or doodles).
    const islandNow = await agentsView(me).catch((err) => { console.error('agents view failed:', err); return null; });
    if (islandNow) {
      const round = Array.from({ length: 64 }, (_, i) => { const a = (i / 64) * Math.PI * 2; return [Math.round(Math.cos(a) * 580) / 10, Math.round(Math.sin(a) * 560) / 10]; });
      for (const b of await blankBuds().catch(() => [])) if (islandNow.agents[b.id]) list.push({ id: b.id, isMe: false, ownerName: null, r: round, eyeRel: { x: 0, y: -8 }, eyeR: 16, eyes: 'classic', trueName: b.name, nickname: '', voice: 0, paint: null,
        stickies: [], myNote: null, friend: false, wear: wearing([], undefined), common: null, hobby: hobbyOf(b.id), hobbyLabel: HOBBY_LABEL[hobbyOf(b.id)], sheet: null, porch: [], blank: true });
    }
    const budNames = new Map(list.map((b) => [b.id, b.nickname || b.trueName]));
    // The town: every bud's home and the lanes between them (lib/town.js), saved so homes never move.
    // If it can't be worked out the island simply shows without it. TOWN=off turns it off for everyone;
    // /world?town=0 hides it for one visit.
    let town = null;
    if (process.env.TOWN !== 'off' && new URL(request.url).searchParams.get('town') !== '0') {
      try {
        const born = new Map(snap.docs.map((d) => [d.id, d.get('createdAt')?.toMillis() ?? 0]));
        town = await townFor(list.map((b) => ({ id: b.id, at: born.get(b.id) || 0 })));
      } catch (err) { console.error('town failed:', err); }
    }
    inbox.sort((a, b) => a.at - b.at);

    // doodles friends sent you: how many are in your bud's inventory, and how many you haven't looked at
    const mailInfo = await doodleCounts(me).catch(() => ({ count: 0, fresh: 0, recent: [] }));
    // Your bud's diary: what it got up to on its own, plus what other people did with it.
    const now = Date.now(), since = Math.min(lastVisit ?? now, now - DIARY_WINDOW_MS);
    let diary = [];
    if (budNames.has(me)) {
      const lives = snap.docs.map((d) => ({ id: d.id, name: budNames.get(d.id) || 'someone', createdAt: d.get('createdAt')?.toMillis() ?? 0 }));
      diary = lifeDiary(me, lives, since, now);
      for (const n of inbox) if (n.at > since) diary.push({ at: n.at, kind: 'note', text: `${names.get(n.from) || 'someone'} stuck a note on me!` });
      for (const f of friendships.docs) {
        const at = f.get('since')?.toMillis() ?? 0, other = f.get('members').find((id) => id !== me);
        if (at > since) diary.push({ at, kind: 'friend', with: other, text: `${budNames.get(other) || 'someone'} and I are friends now!` });
      }
      for (const p of photos.docs) {
        const at = p.get('createdAt')?.toMillis() ?? 0, by = p.get('by');
        if (at <= since || by === me) continue;
        const others = p.get('buds').filter((id) => id !== me).map((id) => budNames.get(id)).filter(Boolean);
        diary.push({ at, kind: 'photo', text: `${names.get(by) || 'someone'} took a photo of me${others.length ? ` with ${others.slice(0, 3).join(', ')}` : ''}!` });
      }
      for (const m of mailInfo.recent) if (m.at > since) diary.push({ at: m.at, kind: 'doodle', with: m.from, text: `${names.get(m.from) || 'a friend'} drew me a doodle!` });
      for (const g of gameSnap.docs) {
        const at = g.get('finishedAt')?.toMillis() ?? 0, them = g.get('players').find((id) => id !== me);
        if (at <= since || !['done', 'resigned'].includes(g.get('status'))) continue;
        const theirBud = budNames.get(them) || 'someone';
        diary.push({ at, kind: 'game', with: them, text: g.get('winner') === me
          ? `we won Peekaboo against ${theirBud}! found every single hider 👑`
          : `${theirBud} won Peekaboo. i was hiding SO well though` });
      }
      diary = diary.sort((a, b) => b.at - a.at).slice(0, DIARY_MAX).map((e) => ({ ...e, fresh: !!lastVisit && e.at > lastVisit }));
    }

    const avatarUrl = session.avatar
      ? `https://cdn.discordapp.com/avatars/${session.id}/${session.avatar}.png?size=64`
      : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(session.id) >> 22n) % 6}.png`;
    return json({
      me: {
        id: me, name: session.name, avatarUrl, lastVisit, hasProfile: profileDoc.exists, dms: meDoc.get?.('questionsOn') === true && !meDoc.get?.('questionsOff'),
        // what your bud knows about you (only you see this), for your bud's card
        profile: profileDoc.exists ? {
          interests: profileDoc.get('interests') || [],
          answered: profileDoc.get('answered') ?? ((profileDoc.get('interests') || []).length ? 3 : 0),
          shareInterests: profileDoc.get('shareInterests') !== false,
        } : null,
        wardrobe: wardrobeView(myTags, wardrobes.get(me)),
        found: granted?.found || [],
      },
      buds: list,
      // the living island (lib/agents.js): where each bud is, what it just did and said, and what just happened
      island: islandNow,
      town,
      // the town's chores done today by people walking their buds (lib/chores.js): the woodpile, the pot, who helped
      chores: await choresView().catch(() => null),
      storeAsks: await storeWaiting(me).catch(() => []),
      // the friendship tree: which buds are friends (as bud ids; the island shows bud names), newest last
      friendships: allFriends.docs.map((f) => ({ a: f.get('members')[0], b: f.get('members')[1], since: f.get('since')?.toMillis() ?? 0 }))
        .filter((f) => budNames.has(f.a) && budNames.has(f.b)).sort((x, y) => x.since - y.since),
      diary,
      // Bud-a-pult games still going
      catapults: await myPults(me).catch(() => []),
      // doodle mail in your bud's inventory (the pictures load when you open it)
      doodleMail: { count: mailInfo.count, fresh: mailInfo.fresh },
      games: gameSnap.docs.map((d) => d.data()).filter((g) => ['setup', 'playing'].includes(g.status)).map((g) => {
        const them = g.players.find((id) => id !== me);
        return { id: g.id, them, myTurn: g.status === 'playing' ? g.turn === me : !g.ready?.[me], status: g.status };
      }),
      news: news ? { ...news, seen: meDoc.exists && meDoc.get('newsSeen') === news.id } : null,
      inbox: inbox.map((n) => ({ from: n.from, fromName: names.get(n.from) || 'someone', fromBud: budNames.get(n.from) || null, text: n.text, color: n.color })),
    });
  } catch (err) {
    console.error('loading world failed:', err);
    return json({ error: 'could not load the world' }, 500);
  }
}

// The island remembers which Island Times issue you've read, so it only opens by itself once.
// (Lighthouse Rock saves through here too: every serverless function is in use.)
export async function POST(request) {
  if (!sameOrigin(request)) return json({ error: 'wrong origin' }, 403);
  const session = readSession(request);
  if (!session) return json({ error: 'sign in first' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  // rearranging your own home: what's hung and what's on the shelves
  if (body?.house) {
    try { return json(await houseSet(session.id, body.house)); }
    catch (err) { if (err.expose) return json({ error: err.message }, err.status); console.error('house failed:', err); return json({ error: 'could not save that' }, 500); }
  }
  // something done on Lighthouse Rock: a find picked up, a hello to the keeper
  // a whisper to your own bud: one a day, and every one is logged (lib/agents.js)
  if (body?.whisper !== undefined) {
    try { const r = await whisper(session.id, body.whisper); return json(r, r.status || 200); }
    catch (err) { console.error('whisper failed:', err); return json({ error: 'could not save that' }, 500); }
  }
  if (body?.away) {
    try {
      const r = body.away.do === 'say' ? await gloamTalk(session.id, body.away) : body.away.do === 'forget' ? await gloamForget(session.id) : body.away.do === 'toast' ? await dinnerToast(session.id, body.away.text) : await awayAct(session.id, body.away);
      return json(r, r.status || 200);
    } catch (err) { console.error('away failed:', err); return json({ error: 'could not save that' }, 500); }
  }
  // the storehouse: put something in the shared store, or take something out into your bud's bag (lib/storeAsks.js)
  if (body?.store) {
    try { const r = await askStore(session.id, session.name, body.store); return json(r, r.status || 200); }
    catch (err) { console.error('store failed:', err); return json({ error: 'could not save that' }, 500); }
  }
  // a chore done while walking your own bud on the island (lib/chores.js)
  if (body?.chore) {
    try { const r = await choreDone(session.id, session.name, body.chore); return json(r, r.status || 200); }
    catch (err) { console.error('chore failed:', err); return json({ error: 'could not save that' }, 500); }
  }
  // your bud's voice: how high or low its blub-blub is, -2 to 2
  if (body && 'voice' in body) {
    if (!Number.isInteger(body.voice) || Math.abs(body.voice) > 2) return json({ error: 'bad voice' }, 400);
    const ref = refs.bud(session.id);
    if (!(await ref.get()).exists) return json({ error: 'make your bud first' }, 404);
    await ref.update({ voice: body.voice });
    return json({ saved: true, voice: body.voice });
  }
  if (typeof body?.newsSeen !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.newsSeen)) return json({ error: 'bad issue' }, 400);
  await refs.user(session.id).set({ newsSeen: body.newsSeen }, { merge: true });
  return json({ saved: true });
}
