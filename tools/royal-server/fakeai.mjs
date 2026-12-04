// A pretend Claude for tests: records what it was asked and answers from a queue (or a default per tool).
export const MODEL = 'fake';
export const tidy = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const calls = [], queue = [];
export async function callClaude(req) { calls.push(req); if (queue.length) return queue.shift(); return req.tool.name === 'reply' ? { say: 'hi! who was i before?', chips: ['a sailor', 'a baker'], mood: 'curious' } : {}; }
