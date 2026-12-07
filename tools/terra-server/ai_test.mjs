// Checks for talking to the model (lib/ai.js) against a pretend network: a busy answer is tried once more, and a call
// that hangs is given up on. Run: node tools/terra-server/ai_test.mjs
process.env.ANTHROPIC_API_KEY = 'test-not-a-key';
const { callClaudeUsage } = await import('../../lib/ai.js');
const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m);
const tool = { name: 't', input_schema: { type: 'object', properties: {} } }, good = { content: [{ type: 'tool_use', name: 't', input: { a: 1 } }], usage: { input_tokens: 5, output_tokens: 2 } };
let calls = 0, plan = [];
globalThis.fetch = async (url, opts) => { calls++; const step = plan.shift() || { status: 200, body: good };
  // (a real request keeps the program alive while it waits; the pretend one needs a timer to do the same)
  if (step.hang) return new Promise((_, rej) => { const keep = setTimeout(() => {}, 5000); opts.signal.addEventListener('abort', () => { clearTimeout(keep); rej(opts.signal.reason); }); });
  return { ok: step.status === 200, status: step.status, headers: { get: (k) => (k === 'retry-after' ? step.retryAfter ?? null : null) }, json: async () => step.body }; };
plan = [{ status: 200, body: good }]; calls = 0; let r = await callClaudeUsage({ system: 's', messages: [], tool, maxTokens: 10 });
ok(r.input.a === 1 && r.usage.in === 5 && r.usage.out === 2 && calls === 1, 'an ordinary call comes back as before');
plan = [{ status: 529, body: { error: 'overloaded' } }, { status: 200, body: good }]; calls = 0; r = await callClaudeUsage({ system: 's', messages: [], tool, maxTokens: 10 });
ok(r.input.a === 1 && calls === 2, 'a call turned away as busy is tried once more');
plan = [{ status: 529, body: {} }, { status: 529, body: { error: 'overloaded' } }]; calls = 0; let e = null; try { await callClaudeUsage({ system: 's', messages: [], tool, maxTokens: 10 }); } catch (err) { e = err; }
ok(e && /Claude API 529/.test(e.message) && calls === 2, 'and only once: ' + (e && e.message.slice(0, 40)));
{ plan = [{ status: 429, body: { error: 'rate limit' }, retryAfter: '2' }, { status: 200, body: good }]; calls = 0; const t1 = Date.now(); r = await callClaudeUsage({ system: 's', messages: [], tool, maxTokens: 10 });
  ok(r.input.a === 1 && calls === 2 && Date.now() - t1 >= 1900 && Date.now() - t1 < 4000, 'when the service says how long to wait, it waits that long before the second try');
  plan = [{ status: 429, body: { error: 'rate limit' }, retryAfter: '9' }]; calls = 0; e = null; const t2 = Date.now(); try { await callClaudeUsage({ system: 's', messages: [], tool, maxTokens: 10, timeoutMs: 12000 }); } catch (err) { e = err; }
  ok(e && /Claude API 429/.test(e.message) && calls === 1 && Date.now() - t2 < 1000, 'and does not wait when the wait would not fit in the time the call has'); }
plan = [{ status: 400, body: { error: 'bad' } }]; calls = 0; e = null; try { await callClaudeUsage({ system: 's', messages: [], tool, maxTokens: 10 }); } catch (err) { e = err; }
ok(e && /Claude API 400/.test(e.message) && calls === 1, 'a call that is simply wrong is not tried again');
plan = [{ hang: true }]; calls = 0; e = null; const t0 = Date.now(); try { await callClaudeUsage({ system: 's', messages: [], tool, maxTokens: 10, timeoutMs: 300 }); } catch (err) { e = err; }
ok(e && /gave no answer in 0s/.test(e.message) && Date.now() - t0 < 2000 && calls === 1, 'a call that hangs is given up on after its time: ' + (e && e.message));
delete process.env.ANTHROPIC_API_KEY; e = null; try { await callClaudeUsage({ system: 's', messages: [], tool, maxTokens: 10 }); } catch (err) { e = err; }
ok(e && e.code === 'no-key', 'with no key it says so, as before');
console.log('all checks done');
