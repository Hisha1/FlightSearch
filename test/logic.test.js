import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalize, flightParams, calendar } from '../src/serpapi.js';
import { quirksOf, rank } from '../public/js/quirks.js';
import { freeTime, bestLayover, layoverRange } from '../public/js/layover.js';
import { buildPlaces } from '../public/js/places.js';
import { transitCost } from '../public/js/transit.js';
import worker, { checkFlights } from '../src/worker.js';

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const places = buildPlaces(load('../public/airports.json'));
const seg = (from, dep, to, arr, x = {}) => ({ from, dep, to, arr, minutes: 100, airline: 'X', number: 'XX 1', notes: [], ...x });
const trip = (segments, x = {}) => ({ segments, layovers: [], notes: [], minutes: 500, price: 100, ...x });
const ids = (it, ctx) => quirksOf(it, { country: places.country, fromPhilly: true, ...ctx }).map((q) => q.id);

test('reads a captured SerpApi response', () => {
  const r = normalize(load('./fixtures/serpapi-round.json'));
  assert.equal(r.flights.length, 3);
  assert.equal(r.flights[0].price, 188);
  assert.equal(r.flights[0].segments[0].number, 'JU 240');
  assert.ok(quirksOf(r.flights[0], { country: places.country }).some((q) => q.id === 'legroom'));
});
test('6 AM flight from JFK has no transit in time, and it comes first', () => {
  const q = ids(trip([seg('JFK', '2027-05-12 06:05', 'FCO', '2027-05-12 23:50')]));
  assert.equal(q[0], 'transit');
  for (const x of ['far', 'early', 'late']) assert.ok(q.includes(x), x);
});
test('evening flight from PHL is clean apart from landing next day', () => {
  assert.deepEqual(ids(trip([seg('PHL', '2027-05-12 18:30', 'FCO', '2027-05-13 08:55')])), ['nextday']);
});
test('midday and just-after-midnight departures are reachable by transit', () => {
  assert.ok(!ids(trip([seg('EWR', '2027-05-12 12:30', 'BOS', '2027-05-12 13:40')])).includes('transit'));
  assert.ok(!ids(trip([seg('JFK', '2027-05-12 00:30', 'FCO', '2027-05-12 14:40')])).includes('transit'));
});
test('connections: tight, airport change, overnight, long', () => {
  const two = (arr, dep, a = 'BOS', b = 'BOS') => trip([seg('PHL', '2027-05-12 12:00', a, arr), seg(b, dep, 'ORD', '2027-05-13 15:00')]);
  assert.ok(ids(two('2027-05-12 13:30', '2027-05-12 14:20')).includes('tight'));
  assert.ok(!ids(two('2027-05-12 13:30', '2027-05-12 14:40')).includes('tight'));
  assert.ok(ids(two('2027-05-12 13:30', '2027-05-12 18:00', 'JFK', 'LGA')).includes('change'));
  assert.ok(ids(two('2027-05-12 22:30', '2027-05-13 07:00')).includes('overnight'));
  const long = ids(two('2027-05-12 13:30', '2027-05-12 18:00'));
  assert.ok(long.includes('long') && !long.includes('overnight'));
});
test('returning to another airport is flagged', () => {
  assert.ok(ids(trip([seg('FCO', '2027-05-12 10:00', 'JFK', '2027-05-12 14:00')]), { fromPhilly: false, home: ['EWR'] }).includes('home'));
});
test('cheapest first, then fewer serious quirks, then shorter; unpriced last', () => {
  const f = (n, price, serious, minutes) => ({ n, price, minutes, quirks: Array(serious).fill({ serious: true }) });
  assert.deepEqual(rank([f('e', null, 0, 1), f('d', 200, 0, 10), f('c', 100, 1, 5), f('b', 100, 0, 90), f('a', 100, 0, 60)]).map((x) => x.n).join(''), 'abcde');
});
test('10-hour international layover leaves 5 hours in the city', () => {
  assert.equal(freeTime('2027-05-13 08:00', '2027-05-13 18:00', true).free, 300);
  assert.equal(freeTime('2027-05-13 08:00', '2027-05-13 18:00', true).dark, 0);
  const it = trip([seg('PHL', '2027-05-12 20:40', 'LIS', '2027-05-13 08:00'), seg('LIS', '2027-05-13 18:00', 'FCO', '2027-05-13 22:00')]);
  assert.equal(bestLayover(it, places.country, 'half').code, 'LIS');
  assert.equal(bestLayover(it, places.country, 'full'), null);
  assert.equal(bestLayover(it, places.country, 'half', ['DUB']), null);
  assert.ok(layoverRange('half')[0] <= 540);
});
test('transit cost counts travelers and both rides', () => {
  assert.deepEqual(transitCost(['EWR', 'EWR'], 2), { low: 100, high: 300 });
  assert.equal(transitCost(['LAX'], 1), null);
});
test('place search', () => {
  assert.deepEqual(places.find('rome')[0].codes, ['FCO', 'CIA']);
  assert.equal(places.find('lis')[0].codes[0], 'LIS');
  assert.deepEqual(places.find('sao paulo')[0].codes, ['GRU', 'CGH']);
  assert.ok(places.find('narita').some((p) => p.codes[0] === 'NRT'));
  assert.equal(places.city('NRT'), 'Tokyo');
  assert.equal(places.city('BWI'), 'Baltimore');
});
test('multi-city requests carry their legs, not top-level dates', () => {
  const p = flightParams({ kind: 'multi', adults: 1, legs: [{ from: ['PHL', 'EWR'], to: ['LIS'], date: '2027-05-10' }, { from: ['LIS'], to: ['FCO'], date: '2027-05-11' }] });
  assert.equal(p.type, 3);
  assert.equal(p.outbound_date, undefined);
  assert.deepEqual(JSON.parse(p.multi_city_json)[0], { departure_id: 'PHL,EWR', arrival_id: 'LIS', date: '2027-05-10' });
});
test('calendar falls back to one request per airport', async (t) => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (u) => {
    const from = u.searchParams.get('departure_id'); asked.push(from);
    if (from.includes(',')) return Response.json({ error: 'Unsupported departure_id' }, { status: 400 });
    return Response.json({ prices: [{ outbound_date: '2027-05-10', price: from === 'PHL' ? 300 : 250 }] });
  });
  const r = await calendar({ SERPAPI_KEY: 'k' }, { from: ['PHL', 'EWR'], to: ['FCO'], start: '2027-05-01', end: '2027-05-31', adults: 1 });
  assert.equal(r.prices['2027-05-10'], 250);
  assert.deepEqual(asked, ['PHL,EWR', 'PHL', 'EWR']);
});

const ask = (path, env = {}, headers = {}) => worker.fetch(new Request(`https://x.test${path}`, { headers }), env);
const q = encodeURIComponent(JSON.stringify({ kind: 'oneway', adults: 1, legs: [{ from: ['PHL'], to: ['FCO'], date: '2027-05-10' }] }));
test('worker: setup, passcode, errors and secrecy', async (t) => {
  assert.equal((await (await ask(`/api/flights?q=${q}`)).json()).code, 'no_key');
  const env = { SERPAPI_KEY: 'topsecret', SITE_PASSCODE: 'é1' };
  assert.equal((await ask(`/api/flights?q=${q}`, env)).status, 401);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: "Google Flights hasn't returned any results for this query." }));
  const ok = await ask(`/api/flights?q=${q}`, env, { 'x-passcode': encodeURIComponent('é1') });
  assert.equal(ok.status, 200);
  const body = await ok.text();
  assert.deepEqual(JSON.parse(body).flights, []);
  assert.ok(!body.includes('topsecret'));
  assert.equal((await ask('/api/flights?q=%7B%7D&sample=1')).status, 400);
  assert.throws(() => checkFlights({ kind: 'oneway', adults: 1, legs: [{ from: ['PHL&x=1'], to: ['FCO'], date: '2027-05-10' }] }));
});
