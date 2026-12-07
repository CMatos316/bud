// bud's Discord endpoint. Discord sends every slash command and button click here
// (Interactions Endpoint URL: https://bud.oqw.one/api/discord).
import { decide, adminChannel } from '../lib/orchestrator.js';
import { runButton, chooseHelp } from '../lib/watch.js';
import { waitUntil } from '@vercel/functions';
import {
  isValidRequest, discordApi, InteractionType, ResponseType, EPHEMERAL,
  SITE_URL, WELCOME_CHANNEL_ID, BUDS_CHANNEL_ID, APP_ID, linkButton, button, row,
} from '../lib/discord.js';
import { sendQuestions, handleQuestionInteraction } from '../lib/questions.js';
import { topWishes } from '../lib/interests.js';
import { publishIssue } from '../lib/newsletter.js';

const json = (data, status = 200) => Response.json(data, { status });

// A private reply only the person who clicked or typed can see.
const privately = (content, components) => json({
  type: ResponseType.CHANNEL_MESSAGE,
  data: { content, flags: EPHEMERAL, ...(components ? { components } : {}) },
});

// The island's own buttons (starting, pausing and ending a run; a building to approve; help for a bud having a hard
// patch) are only ever posted in the private channel. A press from anywhere else is not acted on.
const fromPrivate = (interaction) => !adminChannel() || !interaction.channel_id || interaction.channel_id === adminChannel();
const ELSEWHERE = 'That button only works in the island’s private channel.';

const HELLOS = [
  'hi! I’m bud.',
  'oh hey! I’m bud.',
  'hello hello. I’m bud.',
];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export async function POST(request) {
  const raw = await request.text();
  const ok = isValidRequest(raw, request.headers.get('x-signature-ed25519'), request.headers.get('x-signature-timestamp'));
  if (!ok) return new Response('invalid request signature', { status: 401 });

  const interaction = JSON.parse(raw);

  // Discord checks the endpoint with a PING when you save the URL, and now and then after.
  if (interaction.type === InteractionType.PING) return json({ type: ResponseType.PONG });

  if (interaction.type === InteractionType.APPLICATION_COMMAND) {
    const name = interaction.data?.name;

    if (name === 'bud') {
      return privately(
        `${pick(HELLOS)} Let’s make you a buddy of your own: shape it, paint it, and it’ll pick its own name.`,
        [row(linkButton('Make your bud', SITE_URL))],
      );
    }

    if (name === 'bud-news') {
      waitUntil((async () => {
        let content;
        try {
          const r = await publishIssue({ force: true });
          content = r.published ? `The Island Times is out in <#${BUDS_CHANNEL_ID}>!` : 'Couldn’t publish just now.';
        } catch (err) { console.error(err); content = 'Something went wrong putting the paper together. Check the Vercel logs.'; }
        await discordApi(`/webhooks/${APP_ID}/${interaction.token}/messages/@original`, { method: 'PATCH', body: { content } }).catch(console.error);
      })());
      return json({ type: ResponseType.DEFERRED_CHANNEL_MESSAGE, data: { flags: EPHEMERAL } });
    }

    if (name === 'bud-nudge') {
      // DMs take a moment each, so answer "thinking…" now and fill in the result when it's done.
      waitUntil((async () => {
        let content;
        try {
          const r = await sendQuestions({ force: true });
          content = r.due === 0
            ? 'Nobody’s due a question right now (brand-new buds, questions turned off, or a few ignored in a row).'
            : `Sent ${r.sent} ${r.sent === 1 ? 'question' : 'questions'}. `
              + (r.skipped ? `Skipped ${r.skipped} (DMs off or not in the server anymore).` : '');
        } catch (err) {
          console.error(err);
          content = 'Something went wrong sending the nudges. Check the Vercel logs.';
        }
        await discordApi(`/webhooks/${APP_ID}/${interaction.token}/messages/@original`, { method: 'PATCH', body: { content } }).catch(console.error);
      })());
      return json({ type: ResponseType.DEFERRED_CHANNEL_MESSAGE, data: { flags: EPHEMERAL } });
    }

    if (name === 'bud-props') {
      try {
        const wishes = await topWishes(15);
        if (!wishes.length) return privately('No wishes yet: every interest so far has a prop.');
        const lines = wishes.map((w, i) => `${i + 1}. **${w.label}** (${w.cat}) · ${w.count} ${w.count === 1 ? 'person' : 'people'}`);
        return privately(`**Interests without a prop yet**, most wanted first:\n${lines.join('\n')}`);
      } catch (err) {
        console.error(err);
        return privately('Couldn’t load the prop wishlist. Check the Vercel logs.');
      }
    }

    if (name === 'bud-setup') {
      try {
        await discordApi(`/channels/${WELCOME_CHANNEL_ID}/messages`, {
          method: 'POST',
          body: {
            content: '**Meet bud.**\nMake your own little buddy: draw its shape, pick its eyes, paint it, and it’ll name itself. '
              + 'Then it’ll help you find people here who are into the same things you are.',
            components: [row(button('Make your bud', 'make_bud'))],
          },
        });
        return privately(`Posted the button in <#${WELCOME_CHANNEL_ID}>.`);
      } catch (err) {
        console.error(err);
        return privately('I couldn’t post in #welcome. Check that I can send messages there.');
      }
    }
  }

  // bud's DM questions: quick answers, "own words" text box, stop asking
  const cid = interaction.data?.custom_id || '';
  if ((interaction.type === InteractionType.MESSAGE_COMPONENT || interaction.type === InteractionType.MODAL_SUBMIT) && cid.startsWith('q:')) {
    try { return json(await handleQuestionInteraction(interaction, waitUntil)); }
    catch (err) { console.error(err); return privately('hm, something went wrong. try again in a bit?'); }
  }

  // the orchestrator's proposals (lib/orchestrator.js): Approve or Reject, in the private channel they were posted to.
  // Whoever can see that channel can decide; the message is rewritten to say who did.
  if (interaction.type === InteractionType.MESSAGE_COMPONENT && cid.startsWith('orc:')) {
    if (!fromPrivate(interaction)) return privately(ELSEWHERE);
    try {
      const [, verb, id] = cid.split(':'), who = interaction.member?.user || interaction.user || {}, name = who.global_name || who.username || 'someone';
      const r = await decide(id, verb === 'ok', { id: who.id || '', name });
      if (r.error) return privately(r.error);
      const line = r.already ? `Already ${r.already}.` : r.status === 'approved' ? `✅ Approved by ${name}. It reaches the island on the next turn.` : `❌ Rejected by ${name}. The orchestrator won’t offer it again.`;
      return json({ type: ResponseType.UPDATE_MESSAGE, data: { content: `${r.text}\n\n${line}`.slice(0, 1990), components: [], allowed_mentions: { parse: [] } } });
    } catch (err) { console.error('orchestrator decision failed:', err); return privately('hm, that didn’t save. try again in a bit?'); }
  }

  // starting, pausing and ending a run of the terrarium (lib/watch.js). Starting puts the island away and wipes it,
  // and the others read and write the database, which can take a moment: the press is acknowledged at once and the
  // message is rewritten when it is done. (Asking "are you sure?" needs nothing looked up, so it answers directly.)
  if (interaction.type === InteractionType.MESSAGE_COMPONENT && cid.startsWith('run:')) {
    const verb = cid.split(':')[1], who = interaction.member?.user || interaction.user || {}, by = { id: who.id || '', name: who.global_name || who.username || 'someone' }, mid = interaction.message?.id || null;
    if (!fromPrivate(interaction)) return privately(ELSEWHERE);
    if (verb === 'start' || verb === 'cancel') { try { const r = await runButton(verb, by); return json({ type: ResponseType.UPDATE_MESSAGE, data: { content: r.content, components: r.components, allowed_mentions: { parse: [] } } }); } catch (err) { console.error('run button failed:', err); return privately('hm, that didn’t work. try again in a bit?'); } }
    waitUntil((async () => {
      let r; try { r = await runButton(verb, by, Date.now(), mid); } catch (err) { console.error('run button failed:', verb, err); r = verb === 'rehearsal' || verb === 'confirm' ? { content: `⚠️ Starting did not work: ${String(err.message).slice(0, 200)}. Nothing was changed if the island still shows as before; try again in a bit.`, components: [] } : null; }
      if (!r) return;   // (a press that could not be written down leaves the message, and its buttons, as they were)
      if (r.error) r = { content: r.error, components: [] };
      await discordApi(`/webhooks/${APP_ID}/${interaction.token}/messages/@original`, { method: 'PATCH', body: { content: r.content, components: r.components, allowed_mentions: { parse: [] } } }).catch(console.error);
    })());
    return json({ type: ResponseType.DEFERRED_UPDATE_MESSAGE });
  }
  // help chosen for a bud having a hard patch (lib/watch.js): written down now, taken up by the island on its next turn
  if (interaction.type === InteractionType.MESSAGE_COMPONENT && cid.startsWith('well:')) {
    if (!fromPrivate(interaction)) return privately(ELSEWHERE);
    try {
      const [, key, option] = cid.split(':'), who = interaction.member?.user || interaction.user || {}, r = await chooseHelp(key, option, { id: who.id || '', name: who.global_name || who.username || 'someone' });
      if (r.error) return privately(r.error);
      return json({ type: ResponseType.UPDATE_MESSAGE, data: { content: `${interaction.message?.content || ''}\n\n${r.line}`.slice(0, 1990), components: [], allowed_mentions: { parse: [] } } });
    } catch (err) { console.error('choosing help failed:', err); return privately('hm, that didn’t save. try again in a bit?'); }
  }

  if (interaction.type === InteractionType.MESSAGE_COMPONENT && interaction.data?.custom_id === 'make_bud') {
    // Later this becomes a one-time personal link that signs them in. For now it opens the maker.
    return privately(
      `${pick(HELLOS)} Here’s your way in. Only you can see this.`,
      [row(linkButton('Open bud', SITE_URL))],
    );
  }

  return privately('I don’t know that one yet.');
}

export function GET() {
  return new Response('bud is listening. (Discord sends POST requests here.)', { headers: { 'content-type': 'text/plain' } });
}
