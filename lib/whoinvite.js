// Each bud asks its own person for the five-question "Who am I?" chat, once, before the island's week-long run:
// a direct message from Bud in the bud's own name, with a button to /whoami. It only goes to members whose bud's
// character sheet is still the island's own guess (or missing); a member who has done the chat is left alone.
// Asked for by Cesar on 6 Dec 2026, when the record showed only 3 of 17 sheets had been written with their member.
//
// A signed-in member opens /api/world?invite=whoami to see who would be written to and the exact words. Adding
// &send=1 sends them, once: a marker in the database means a second visit (by anyone) sends nothing more.
// People can turn off direct messages from a server; those are listed as not reached, and nothing fails.
import { db } from './firebase.js';
import { GUILD_ID, SITE_URL, sendDm, row, linkButton } from './discord.js';

export const INVITE_BUTTON = 'Answer five questions';
export const inviteText = (name) => `hi, it’s ${name}, your bud.

the island is about to start over for a week. every bud gets the same little tent and the same start, and then we each live our own life while you watch.

who i am there comes from you. right now the island is only guessing at me. could you answer five quick questions, so i can be myself? it takes about two minutes.`;
const guild = () => db().collection('guilds').doc(GUILD_ID), ref = () => guild().collection('meta').doc('whoInvite');

export async function whoInvite(uid, { send = false, now = Date.now() } = {}) {
  const [buds, sheets, mark] = await Promise.all([guild().collection('buds').select('trueName', 'nickname').limit(200).get(), guild().collection('sheets').get(), ref().get()]);
  const answered = new Set(sheets.docs.filter((d) => !d.get('provisional')).map((d) => d.id));
  const list = buds.docs.filter((d) => !answered.has(d.id)).map((d) => ({ id: d.id, name: String(d.get('nickname') || d.get('trueName') || 'your bud').slice(0, 24) }));
  const was = mark.exists ? { at: new Date(mark.get('at')).toISOString(), reached: mark.get('reached') || [], notReached: mark.get('notReached') || [] } : null;
  if (!send) return { sent: false, alreadyWentOut: was || false, wouldWriteTo: list.map((x) => x.name), leftAlone: `${answered.size} who have already done the chat`, theWords: inviteText('(its bud’s name)'), theButton: `${INVITE_BUTTON} → ${SITE_URL}/whoami`, toSend: was ? 'nothing more will be sent' : 'open this same address with &send=1 on the end' };
  const first = await db().runTransaction(async (tx) => { const d = await tx.get(ref()); if (d.exists) return false; tx.set(ref(), { by: uid, at: now, reached: [], notReached: [], sending: true }); return true; });
  if (!first) return { sent: false, already: true, note: 'The invitations have already gone out; nothing more was sent.', ...(was || {}) };
  const reached = [], notReached = [];
  for (const x of list) { const ok = await sendDm(x.id, { content: inviteText(x.name), components: [row(linkButton(INVITE_BUTTON, `${SITE_URL}/whoami`))] }); (ok ? reached : notReached).push(x.name); }
  await ref().set({ by: uid, at: now, reached, notReached });
  return { sent: true, reached, notReached, note: notReached.length ? 'Those not reached have direct messages from this server turned off.' : 'Everyone was reached.' };
}
