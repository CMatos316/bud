// A pretend Claude for tests: records what it was asked and answers from a queue (or a default per tool).
// forTool: answers kept for one tool by name (forTool.daily = [{...}]), used before the queue, for a call that comes
// somewhere among many others. An answer that is an Error is thrown, as a call that failed would be.
export const MODEL = 'fake';
export const tidy = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const calls = [], queue = [], forTool = {};
const give = (v) => { if (v instanceof Error) throw v; return v; };
export async function callClaude(req) { calls.push(req); const mine = forTool[req.tool.name]; if (mine && mine.length) return give(mine.shift()); if (queue.length) return give(queue.shift()); return req.tool.name === 'reply' ? { say: 'hi! who was i before?', chips: ['a sailor', 'a baker'], mood: 'curious' } : {}; }

export async function callClaudeUsage(req) { return { input: await callClaude(req), usage: { in: 2000, out: 200 }, model: req.model || MODEL }; }
