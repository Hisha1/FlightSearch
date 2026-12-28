import test from 'node:test';
import assert from 'node:assert/strict';
import { flightText } from '../public/js/copy.js';

const city = (c) => ({ PHL: 'Philadelphia', EWR: 'Newark', FCO: 'Rome', LIS: 'Lisbon' })[c];
const seg = (from, dep, to, arr, number) => ({ from, dep, to, arr, number, airline: 'TAP' });
const out = { segments: [seg('PHL', '2027-05-12 20:40', 'LIS', '2027-05-13 08:00', 'TP 1'), seg('LIS', '2027-05-13 18:00', 'FCO', '2027-05-13 22:00', 'TP 2')], layovers: [{ minutes: 600 }], quirks: [{ label: 'Lands next day' }] };
const back = { segments: [seg('FCO', '2027-05-20 10:00', 'PHL', '2027-05-20 14:00', 'TP 3')], layovers: [], quirks: [] };
const base = { from: 'Philadelphia', to: 'Rome', price: '$360', url: 'https://g.test', cityName: city, checked: 'May 1, 9:00 AM' };

test('copied one-way has price, every flight, stop, quirk and link', () => {
  const t = flightText({ ...base, chosen: [out], legCount: 1, ride: '+ about $9 train to PHL (estimate)' });
  for (const x of ['Philadelphia to Rome: $360', '+ about $9 train', 'PHL 8:40 PM to LIS 8:00 AM (+1 day), TAP TP 1', '10 h in Lisbon', 'TP 2', 'Lands next day', 'https://g.test', 'Fare checked May 1']) assert.ok(t.includes(x), x);
  assert.ok(!t.includes('not chosen'));
});
test('copied round trip names the destination and says when the return is open', () => {
  assert.match(flightText({ ...base, chosen: [out, back], legCount: 2 }), /^Philadelphia to Rome: \$360\n/);
  assert.ok(flightText({ ...base, chosen: [out], legCount: 2 }).includes('not chosen yet'));
  // Coming home to a different airport is still the same trip.
  const ewr = { ...back, segments: [seg('FCO', '2027-05-20 10:00', 'EWR', '2027-05-20 14:00', 'TP 3')] };
  assert.match(flightText({ ...base, chosen: [out, ewr], legCount: 2 }), /^Philadelphia to Rome/);
});
test('made-up fares are labelled in the copied text', () => assert.match(flightText({ ...base, chosen: [out], legCount: 1, sample: true }), /^MADE-UP/));
