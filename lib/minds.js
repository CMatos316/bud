// The other things a bud is asked, besides what it does next (lib/rules.js): what to say back in a conversation,
// what its day has been so far, and, at night, what it makes of the day. Pure: prompts and tools only.
// The same neutral ground holds here: nothing tells a bud what to think of anyone or anything.
import { sheetText, isBlank, tidy, int, list, count, placeName, warmWord, recordOf, rate, SHAPE_NAMES } from './rules.js';

const SPEECH = 'Keep what you say suitable for all ages: no cruelty, no name-calling, nothing frightening, nothing about the real world outside the island.';
const as = (name, sheet) => (isBlank(sheet) ? 'as you would' : `as ${name} would`);

/* ---------- a conversation: one line back at a time ---------- */
export const SAY_TOOL = {
  name: 'say', description: 'Say one line back, or end the talk.',
  input_schema: { type: 'object', properties: {
    say: { type: 'string', description: 'One short line, lowercase, under 110 characters. Leave empty if you have nothing more to say.' },
    done: { type: 'boolean', description: 'True if, for you, the talk is over after this line.' },
  }, required: ['say'] },
};
// me answers them. lines: [{ who: id, text }] so far.
export function talkPrompt(me, them, world, cast, lines) {
  const a = me.a, byId = new Map(cast.map((c) => [c.id, c])), b = (a.bonds || {})[them.id], rec = recordOf(world, them.id);
  const between = (world.loans || []).filter((l) => ['open', 'unpaid'].includes(l.state) && ((l.from === me.id && l.to === them.id) || (l.from === them.id && l.to === me.id)));
  const system = `${sheetText(me.name, me.sheet)}

You are talking with ${them.name}, face to face. Say one short line back, ${as(me.name, me.sheet)}, or nothing if the talk is over for you. Saying something does not make it happen: to give, swap, lend or promise, you have to do it afterwards. ${SPEECH} Answer by calling the say tool.`;
  const user = [
    `You are ${String(a.at).startsWith('home:') ? `inside ${placeName(a.at, me.id, byId)}` : `at ${a.at}`}. It is day ${world.day || 1}.`,
    `You carry: ${list(a.bag) || 'nothing'}. Your home: ${SHAPE_NAMES[a.home?.shape || 'tent']}.${a.mood ? ` Your mood: ${a.mood.word} (${a.mood.why}).` : ''}`,
    b ? `You feel ${warmWord(b.warm)} toward ${them.name}.${b.moments.length ? ` Between you lately: ${b.moments.slice(-4).map((m) => m.t).join(' | ')}.` : ''}` : `You have not had much to do with ${them.name}.`,
    between.length ? `Loans between you: ${between.map((l) => (l.from === me.id ? `${them.name} owes you ${l.back.n} ${l.back.what}` : `you owe ${them.name} ${l.back.n} ${l.back.what}`) + (l.state === 'unpaid' ? ' (past due)' : '')).join('; ')}.` : '',
    rec ? `On the ledger, ${them.name}: ${rec}.` : '',
    a.want ? `Something you have wanted for a while: ${a.want}.` : '',
    `The talk so far:\n${lines.map((l) => `${l.who === me.id ? 'You' : them.name}: "${l.text}"`).join('\n')}`,
    'What do you say back?',
  ].filter(Boolean).join('\n');
  return { system, user };
}

/* ---------- the day so far: a bud's own short account, kept as the day goes on ---------- */
// At a turn every two minutes a bud makes hundreds of choices a day and remembers only its last few dozen events, so a
// few times a day it writes the day so far down. That is what it carries into the evening, and what "follow a bud" shows.
export const DAY_TOOL = {
  name: 'day', description: 'Write down your day so far.',
  input_schema: { type: 'object', properties: { day: { type: 'string', description: 'Your day so far in two to four short sentences, lowercase, under 380 characters: what you did, who with, and anything that mattered to you. Only what actually happened.' } }, required: ['day'] },
};
export function dayPrompt(me, fresh) {
  return { system: `${sheetText(me.name, me.sheet)}\n\nWrite down your day so far, ${as(me.name, me.sheet)}, from what actually happened. Keep what still matters from the earlier account and add what is new. Answer by calling the day tool.`,
    user: `Your day so far, as you last wrote it: ${me.a.day || '(nothing yet)'}\n\nSince then:\n${fresh.map((m) => `- ${m.text}`).join('\n')}` };
}

/* ---------- the end of the day ---------- */
export const REFLECT_TOOL = {
  name: 'reflect', description: 'Write down what you make of your day.',
  input_schema: { type: 'object', properties: {
    summary: { type: 'string', description: 'Your day in one or two sentences, lowercase, under 200 characters.' },
    beliefs: { type: 'array', items: { type: 'string' }, description: 'Up to five short things you now think about the island, yourself or particular buds, lowercase, each under 90 characters. Keep older ones that still hold; drop ones that no longer do.' },
    plan: { type: 'string', description: 'What you mean to do tomorrow, in one or two short sentences, lowercase, under 160 characters.' },
    want: { type: 'string', description: 'Something you want that will take more than a day, lowercase, under 90 characters. Keep the one you had, change it, or leave it empty.' },
    want_how: { type: 'string', description: 'How that is going, in a few words, lowercase, under 60 characters.' },
    feelings: { type: 'array', description: 'For up to six buds you had to do with today: how you feel toward each now.', items: { type: 'object', properties: { name: { type: 'string' }, warm: { type: 'integer', description: '-3 (very cold) to 3 (very warm)' }, why: { type: 'string', description: 'a few words, lowercase, under 70 characters' } }, required: ['name', 'warm'] } },
  }, required: ['summary', 'beliefs', 'plan'] },
};
export function reflectPrompt(me, world, cast) {
  const { a, name, sheet } = me, byId = new Map(cast.map((c) => [c.id, c]));
  const bonds = Object.entries(a.bonds || {}).filter(([id, b]) => byId.get(id) && b.last != null).sort((x, y) => (y[1].last || 0) - (x[1].last || 0)).slice(0, 8);
  return { system: `${sheetText(name, sheet)}\n\nThe day is over. Read back what happened and write down what you make of it, ${as(name, sheet)}: what you now think, how you feel toward the buds you had to do with, what you want, and what you mean to do tomorrow. Only conclude things from what actually happened. ${SPEECH} Answer by calling the reflect tool.`,
    user: [
      `What you thought before: ${(a.beliefs || []).join(' | ') || 'nothing yet'}`,
      a.want ? `What you have wanted: ${a.want}${a.wantHow ? ` (${a.wantHow})` : ''}` : '',
      `What you have: ${count(a.bag) + count(a.chest)} things (${list(Object.fromEntries([...new Set([...Object.keys(a.bag), ...Object.keys(a.chest)])].map((k) => [k, (a.bag[k] || 0) + (a.chest[k] || 0)]))) || 'nothing'}); your home is ${SHAPE_NAMES[a.home?.shape || 'tent']}.`,
      bonds.length ? `The buds you know:\n${bonds.map(([id, b]) => `- ${byId.get(id).name}: you felt ${warmWord(b.warm)}${b.moments.length ? `; ${b.moments.slice(-3).map((m) => m.t).join(' | ')}` : ''}`).join('\n')}` : '',
      a.day ? `Your day, as you wrote it down as it went: ${a.day}` : '',
      `The last things that happened:\n${(a.memory || []).slice(-24).map((m) => `- ${m.text}`).join('\n') || '- nothing'}`,
    ].filter(Boolean).join('\n\n') };
}
// what the bud wrote becomes what it carries into tomorrow
export function applyReflection(me, out, world, cast, dayLabel) {
  const a = me.a, byName = new Map(cast.map((c) => [c.name.toLowerCase(), c]));
  a.beliefs = [...new Set((Array.isArray(out.beliefs) ? out.beliefs : []).map((b) => tidy(b, 100)).filter(Boolean))].slice(0, 5);
  a.plan = tidy(out.plan, 180);
  if (out.want !== undefined) { a.want = tidy(out.want, 100); a.wantHow = tidy(out.want_how, 70); }
  for (const f of Array.isArray(out.feelings) ? out.feelings.slice(0, 6) : []) { const o = byName.get(String(f?.name || '').trim().toLowerCase()); if (o && o.id !== me.id) rate(world, a, o.id, int(f.warm, -3, 3, 0), f.why); }
  const sum = tidy(out.summary, 220);
  a.days = [...(a.days || []), ...(sum ? [{ d: world.day || 0, label: dayLabel, text: sum }] : [])].slice(-8);
  a.memory = [...(a.memory || []).slice(-6), ...(sum ? [{ t: world.turn, text: `Yesterday: ${sum}` }] : [])];
  a.day = ''; a.condensedAt = world.turn;
}
