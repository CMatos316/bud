// Checks for the wiring between a button pressed in Discord and the island: the real endpoint (api/discord.js) with
// the real signature check, given presses signed with a key made here. The island's own code runs against the pretend
// database and the pretend Discord; what the endpoint sends back to Discord itself is caught at the network.
// Run: FAKE_AI=1 node --import ./tools/royal-server/reg.mjs tools/terra-server/buttons_test.mjs
import { generateKeyPairSync, sign } from 'node:crypto';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
process.env.DISCORD_PUBLIC_KEY = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
process.env.DISCORD_BOT_TOKEN = 'not-a-real-token';   // (nothing here reaches Discord: the network is caught below)
process.env.ISLAND_ADMIN_CHANNEL_ID = 'https://discord.com/channels/1503574884117123134/123456789012345678';
const CH = '123456789012345678', G = 'guilds/G';
const F = await import('../royal-server/fakefire.mjs'), D = await import('../royal-server/fakediscord.mjs'), AI = await import('../royal-server/fakeai.mjs');
const A = await import('../../lib/agents.js'), api = await import('../../api/discord.js');

let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + m); };
const T = (iso) => Date.parse(iso), world = () => F.store.get(`${G}/meta/agentWorld`), asks = () => F.store.get(`${G}/meta/agentAsks`);
// what the endpoint itself sends to Discord (rewriting the message a button is on) is caught here
const sentBack = []; globalThis.fetch = async (url, o = {}) => { sentBack.push({ url: String(url), method: o.method, body: o.body ? JSON.parse(o.body) : null }); return { ok: true, status: 200, text: async () => '{}' }; };
const press = async (custom_id, { channel = CH, message = 'm1', user = { id: '9', username: 'cesar', global_name: 'Cesar' }, good = true } = {}) => {
  const body = JSON.stringify({ type: 3, token: 'tok', channel_id: channel, message: { id: message }, member: { user }, data: { custom_id } }), ts = String(Math.floor(Date.now() / 1000));
  const sig = sign(null, Buffer.from(ts + body), privateKey).toString('hex');
  const res = await api.POST(new Request('https://bud.oqw.one/api/discord', { method: 'POST', headers: { 'x-signature-ed25519': good ? sig : sig.replace(/^../, sig.startsWith('00') ? '11' : '00'), 'x-signature-timestamp': ts }, body }));
  return { status: res.status, json: res.status === 200 ? await res.json() : null };
};
const settle = async (n = sentBack.length + 1) => { for (let i = 0; i < 200 && sentBack.length < n; i++) await new Promise((r) => setTimeout(r, 10)); return sentBack.at(-1); };
const btns = (m) => ((m.components || [])[0] ? m.components[0].components.map((c) => c.custom_id).join() : '');

// three buds, and an island from before the terrarium
const sheet = { mode: 'both', identity: 'A bud.', values: ['mornings'], wants: '', avoids: '', role: 'baker', ties: [], provisional: false, source: 'chat' };
for (const [id, name] of [['101', 'Mochi'], ['102', 'Kyle'], ['103', 'Pip']]) { F.store.set(`${G}/buds/${id}`, { trueName: name }); F.store.set(`${G}/sheets/${id}`, sheet); }
F.store.set(`${G}/meta/agentWorld`, { turn: 40, bill: { month: '2026-12', usd: 0.5 } });

let r = await press('run:start', { good: false }); ok(r.status === 401 && !world().run, 'a press that is not signed by Discord is turned away');
r = await press('run:rehearsal', { channel: '999999999999999999' }); ok(r.status === 200 && r.json.type === 4 && r.json.data.flags === 64 && /only works in the island’s private channel/.test(r.json.data.content) && !world().run && sentBack.length === 0, 'a press from any other channel is refused, privately, and nothing happens');
r = await press('run:start'); ok(r.json.type === 7 && /Start the run\?/.test(r.json.data.content) && btns(r.json.data) === 'run:confirm,run:cancel' && JSON.stringify(r.json.data.allowed_mentions) === '{"parse":[]}' && !world().run, 'Start the run rewrites its own message with the question, straight away');
r = await press('run:cancel'); ok(r.json.type === 7 && btns(r.json.data) === 'run:rehearsal,run:start' && !world().run, '"not yet" puts the two buttons back');
r = await press('run:rehearsal'); let back = await settle();
ok(r.json.type === 6 && world().run && world().run.kind === 'rehearsal' && world().run.by === 'Cesar' && world().control.messageId === 'm1' && back.method === 'PATCH' && /\/webhooks\/\d+\/tok\/messages\/@original$/.test(back.url) && /A rehearsal is going.*started by Cesar/s.test(back.body.content) && btns(back.body) === 'run:pause,run:end' && F.store.get(`${G}/archive/before-terrarium`).world.turn === 40,
  'Start a rehearsal is acknowledged at once; then the island is put away and started, and the same message is rewritten with Pause and End it now');
AI.queue.push(...Array.from({ length: 7 }, () => ({ do: 'go', where: 'square', why: 'x', mood: 'calm', mood_why: 'x' })));
const t0 = T('2026-12-08T22:00:00Z'); let t = await A.runTurn({ now: t0, force: true }); ok(t.ran && t.buds === 7, '(the island moves)');
r = await press('run:pause'); back = await settle(); ok(r.json.type === 6 && asks().run.verb === 'pause' && asks().run.by === 'Cesar' && /Pause asked by Cesar/.test(back.body.content) && btns(back.body) === 'run:resume,run:end', 'Pause is written down for the island, and the message offers Resume');
t = await A.runTurn({ now: t0 + 130e3, force: true }); ok(!t.ran && t.why === 'paused' && world().paused.by === 'Cesar', '(and the island takes it up)');
r = await press('run:resume'); back = await settle(); ok(asks().run.verb === 'resume' && /Resumed by Cesar/.test(back.body.content) && btns(back.body) === 'run:pause,run:end', 'Resume the same way');
r = await press('run:end'); back = await settle(); ok(asks().run.verb === 'end' && /Ending, asked by Cesar/.test(back.body.content) && btns(back.body) === '', 'End it now on a rehearsal is written down, and the buttons go');
r = await press('run:nonsense'); back = await settle(); ok(r.json.type === 6 && /older message/.test(back.body.content), 'a button the island no longer knows says so');

// a wellbeing notice's button
F.store.set(`${G}/meta/agentAsks`, { orc: false, well: [], run: null }); const n0 = sentBack.length;
r = await press('well:low_101:gather', { message: 'm7' });
ok(r.status === 200 && (asks().well || []).some((x) => x.key === 'low_101' && x.option === 'gather' && x.by === 'Cesar'), 'a choice on a wellbeing notice is written down for the island’s next turn, with who chose it: ' + JSON.stringify(r.json).slice(0, 140));

r = await press('well:low_102:gather', { channel: '999999999999999999' }); ok(r.json.type === 4 && r.json.data.flags === 64 && !(asks().well || []).some((x) => x.key === 'low_102'), 'and that, too, only from the private channel');
r = await press('orc:ok:doc-day1', { channel: '999999999999999999' }); ok(r.json.type === 4 && r.json.data.flags === 64 && /private channel/.test(r.json.data.content), 'as does approving a building');

console.log(fails ? `${fails} FAILED` : 'all checks passed');
