export const GUILD_ID = 'G', SITE_URL = 'https://bud.oqw.one';
export const sent = [];
export let dmWorks = true; export const setDm = (v) => { dmWorks = v; };
export async function sendDmImage(to, payload) { if (!dmWorks) return false; sent.push({ to, ...payload, bytes: payload.bytes.length }); return { id: 'msg' }; }
export const dms = []; export const noDm = new Set();   // noDm: people with direct messages turned off
export async function sendDm(to, payload) { if (!dmWorks || noDm.has(to)) return false; dms.push({ to, ...payload }); return { id: 'dm' + dms.length }; }
export const row = (...c) => ({ type: 1, components: c }), linkButton = (label, url) => ({ label, url });
export const APP_ID = 'APP', button = (label, customId, style = 1) => ({ type: 2, style, label, custom_id: customId });   // (for the modules the real endpoint pulls in)

export const BUDS_CHANNEL_ID = 'C'; export const posted = []; export let postWorks = true; export const setPost = (v) => { postWorks = v; };
export let pollCounts = []; export const setPollCounts = (v) => { pollCounts = v; };
export async function discordApi(path, opts = {}) { if (!postWorks) throw new Error('discord said no'); posted.push({ path, ...opts }); return opts.method === 'POST' ? { id: 'm' + posted.length, mention_everyone: true } : { id: 'm', poll: { results: { is_finalized: true, answer_counts: pollCounts } } }; }
