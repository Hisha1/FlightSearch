import { flights, calendar, account, FeedError } from './serpapi.js';
import { sampleFlights, sampleCalendar } from './sample.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});
const bad = (msg) => { throw new FeedError(msg, 400, 'bad_request'); };

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isCodes = (a) => Array.isArray(a) && a.length > 0 && a.length <= 7 && a.every((c) => /^[A-Z]{3}$/.test(c));
const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;

export function checkFlights(q) {
  if (!['oneway', 'round', 'multi'].includes(q.kind)) bad('Unknown trip type.');
  const count = Array.isArray(q.legs) ? q.legs.length : 0;
  if (!(q.kind === 'oneway' ? count === 1 : q.kind === 'round' ? count === 2 : count >= 2 && count <= 3)) bad('Wrong number of flights for that trip type.');
  for (const l of q.legs) if (!isCodes(l.from) || !isCodes(l.to) || !isDate(l.date)) bad('Check the airports and dates.');
  for (let i = 1; i < count; i++) if (q.legs[i].date < q.legs[i - 1].date) bad('The return date is before the departure date.');
  if (!isInt(q.adults, 1, 9)) bad('Choose 1 to 9 travelers.');
  if (q.layover && !(q.layover.length === 2 && q.layover.every((n) => isInt(n, 0, 2880)))) bad('Bad layover length.');
  if (q.token && (typeof q.token !== 'string' || q.token.length > 4000)) bad('Bad flight token.');
  return q;
}
export function checkCalendar(q) {
  if (!isCodes(q.from) || !isCodes(q.to) || !isDate(q.start) || !isDate(q.end) || q.end < q.start) bad('Check the airports and dates.');
  if (Date.parse(q.end) - Date.parse(q.start) > 62 * 864e5) bad('Choose a range of 60 days or less.');
  if (!isInt(q.adults, 1, 9)) bad('Choose 1 to 9 travelers.');
  if (q.nights && !isInt(q.nights, 1, 60)) bad('Choose 1 to 60 nights.');
  return q;
}

async function sameSecret(a, b) {
  const h = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0;
}

async function route(request, env) {
  const url = new URL(request.url);
  if (request.method !== 'GET') return json({ error: 'Not allowed.' }, 405);
  const sample = url.searchParams.get('sample') === '1';
  let q = {};
  if (url.searchParams.has('q')) {
    try { q = JSON.parse(url.searchParams.get('q')); } catch { bad('Unreadable request.'); }
    if (!q || typeof q !== 'object') bad('Unreadable request.');
  }
  if (!sample) {
    if (env.SITE_PASSCODE && !(await sameSecret(decodeURIComponent(request.headers.get('x-passcode') ?? ''), env.SITE_PASSCODE))) return json({ error: 'Enter the passcode to search.', code: 'passcode' }, 401);
    if (!env.SERPAPI_KEY) return json({ error: 'Live fares need a SerpApi key.', code: 'no_key' }, 503);
  }
  switch (url.pathname) {
    case '/api/flights': return json(sample ? sampleFlights(checkFlights(q)) : await flights(env, checkFlights(q)));
    case '/api/calendar': return json(sample ? sampleCalendar(checkCalendar(q)) : await calendar(env, checkCalendar(q)));
    case '/api/account': return json(sample ? { left: null } : await account(env));
    default: return json({ error: 'Not found.' }, 404);
  }
}

export default {
  async fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await route(request, env);
    } catch (e) {
      if (e instanceof FeedError) return json({ error: e.message, code: e.code }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong on our side. Try again.', code: 'server' }, 500);
    }
  },
};
