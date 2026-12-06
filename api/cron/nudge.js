// Daily: send bud's next question to everyone who's due one (see vercel.json "crons" and lib/questions.js),
// and on Sundays publish the Island Times newsletter (lib/newsletter.js).
// Safe if someone else calls it: each person still gets at most one question per 48 hours, and it runs
// at most once an hour. If CRON_SECRET is set in Vercel, only Vercel's scheduler can run it.
import { db, Timestamp } from '../../lib/firebase.js';
import { GUILD_ID } from '../../lib/discord.js';
import { sendQuestions } from '../../lib/questions.js';
import { publishIssue } from '../../lib/newsletter.js';
import { removeHangoutData } from '../../lib/upkeep.js';
import { retagProfiles } from '../../lib/interests.js';
import { refs } from '../../lib/firebase.js';
import { allSheets, draftSheet } from '../../lib/sheet.js';
import { budPersona } from '../../lib/interview.js';
import { runTurn } from '../../lib/agents.js';
import { turnFailed, turnWorked } from '../../lib/watch.js';

// Buds whose person hasn't said who they are yet get a first guess at a character sheet (marked provisional), a few a
// day, so nobody is left out when the island comes alive. A person's own chat or edit always replaces it.
async function draftMissing(limit = 6) {
  const [buds, sheets] = await Promise.all([db().collection('guilds').doc(GUILD_ID).collection('buds').select('trueName', 'nickname', 'eyeStyle').limit(200).get(), allSheets()]);
  const others = buds.docs.map((d) => ({ id: d.id, name: String(d.get('nickname') || d.get('trueName') || '') })).filter((o) => o.name);
  let n = 0;
  for (const d of buds.docs) {
    if (n >= limit) break; if (sheets.get(d.id)) continue;
    const prof = await refs.profile(d.id).get(), p = prof.exists && prof.get('shareInterests') !== false ? prof.data() : null;
    await draftSheet(d.id, budPersona(d.data(), d.id, { fresh: false }), { profile: p, others: others.filter((o) => o.id !== d.id) }); n++;
  }
  return n;
}

export const maxDuration = 150;   // a turn of the island waits on one model call per bud

export async function GET(request) {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('nope', { status: 401 });
  // every two minutes: one turn of the living island (lib/agents.js). It keeps its own clock, so extra calls do nothing.
  if (new URL(request.url).searchParams.get('turn') === '1') {
    try {
      // (this is called every minute; the island decides for itself whether a turn is due)
      const r = await runTurn(); turnWorked();
      const drafted = r.ran && r.turn % 15 === 0 ? await draftMissing(3).catch((err) => { console.error('sheet drafts failed:', err); return -1; }) : 0;   // newcomers join within the hour
      return Response.json({ ...r, drafted });
    } catch (err) { console.error('island turn failed:', err); await turnFailed(err).catch(() => {}); return Response.json({ ran: false, error: 'failed' }, { status: 500 }); }
  }
  try {
    const lock = db().collection('guilds').doc(GUILD_ID).collection('meta').doc('nudge');
    const free = await db().runTransaction(async (tx) => {
      const snap = await tx.get(lock), last = snap.exists ? snap.get('lastRun')?.toMillis() ?? 0 : 0;
      if (Date.now() - last < 3600e3) return false;
      tx.set(lock, { lastRun: Timestamp.now() }, { merge: true });
      return true;
    });
    if (!free) return Response.json({ ran: false, why: 'ran less than an hour ago' });
    const questions = await sendQuestions();
    const upkeep = {
      hangoutCleared: await removeHangoutData().catch((err) => { console.error('hangout cleanup failed:', err); return -1; }),
      retagged: await retagProfiles().catch((err) => { console.error('retagging failed:', err); return -1; }),
      sheetsDrafted: await draftMissing().catch((err) => { console.error('sheet drafts failed:', err); return -1; }),
    };
    // Sundays: this week's Island Times in #buds
    const news = new Date().getUTCDay() === 0 ? await publishIssue().catch((err) => { console.error('newsletter failed:', err); return { published: false }; }) : null;
    return Response.json({ ran: true, ...questions, news, upkeep });
  } catch (err) {
    console.error('question round failed:', err);
    return Response.json({ ran: false, error: 'failed' }, { status: 500 });
  }
}
