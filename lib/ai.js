// Talking to Claude (Haiku: fast and inexpensive) with a forced tool reply, so answers come back structured.
export const MODEL = 'claude-haiku-5-5';
const API = 'https://api.anthropic.com/v1/messages';

// Returns the tool input and how many tokens the call used (the agent engine keeps a running bill).
// A call that gets no answer is given up on after timeoutMs, so one slow answer cannot hold up everything waiting
// behind it; and a call the service turns away because it is busy is tried once more, after a moment or after as long
// as the service asks for (its retry-after), if that still fits: timeoutMs is for the call as a whole.
const BUSY = [429, 500, 502, 503, 529];
export async function callClaudeUsage({ system, messages, tool, maxTokens, model = MODEL, timeoutMs = 60e3 }) {
  const key = (process.env.ANTHROPIC_API_KEY || '').trim();
  if (!key) { const e = new Error('ANTHROPIC_API_KEY is not set'); e.code = 'no-key'; throw e; }
  const body = JSON.stringify({ model, max_tokens: maxTokens, system, messages, tools: [tool], tool_choice: { type: 'tool', name: tool.name } }), until = Date.now() + timeoutMs;
  for (let attempt = 0; ; attempt++) {
    let res, data;
    try {
      res = await fetch(API, { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(Math.max(500, until - Date.now())) });
      data = await res.json().catch(() => null);
    } catch (err) { throw new Error(err && (err.name === 'TimeoutError' || err.name === 'AbortError') ? `Claude API gave no answer in ${Math.round(timeoutMs / 1000)}s` : `Claude API could not be reached: ${String(err && err.message).slice(0, 200)}`); }
    if (!res.ok) {
      if (attempt === 0 && BUSY.includes(res.status)) {
        const asked = Number(res.headers && res.headers.get ? res.headers.get('retry-after') : 0) || 0, wait = Math.max(1200, Math.min(asked * 1000, 15e3));
        if (until - Date.now() - wait > 6000) { await new Promise((r) => setTimeout(r, wait)); continue; }   // (the second try needs time to answer too)
      }
      throw new Error(`Claude API ${res.status}: ${JSON.stringify(data)?.slice(0, 300)}`);
    }
    const use = data?.content?.find((c) => c.type === 'tool_use' && c.name === tool.name);
    if (!use) throw new Error('Claude did not call the tool');
    return { input: use.input, usage: { in: data.usage?.input_tokens || 0, out: data.usage?.output_tokens || 0 }, model };
  }
}
export async function callClaude(req) { return (await callClaudeUsage(req)).input; }

export const tidy = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
