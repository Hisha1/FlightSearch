import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { googleFlightsUrl, tripUrl } from '../public/js/links.js';

// Addresses Google Flights itself produced, captured from real SerpApi responses.
const real = JSON.parse(readFileSync(new URL('./fixtures/google-urls.json', import.meta.url)));
const out = { date: '2026-11-12', from: ['BEG'], to: ['CDG'] }, back = { date: '2026-11-19', from: ['CDG'], to: ['BEG'] };
const eu = { currency: 'EUR' };

test('round-trip search', () => assert.equal(googleFlightsUrl({ kind: 'round', legs: [out, back], ...eu }), real.search));
test('round trip with the outbound flight chosen', () => {
  const o = { ...out, segments: [{ from: 'BEG', to: 'CDG', date: '2026-11-12', number: 'JU 240' }] };
  assert.equal(googleFlightsUrl({ kind: 'round', legs: [o, back], ...eu }), real.return);
  const b = { ...back, segments: [{ from: 'CDG', to: 'BEG', date: '2026-11-19', number: 'JU 241' }] };
  assert.equal(googleFlightsUrl({ kind: 'round', legs: [o, b], ...eu }), real.booking);
});
test('one-way, several airports, one and three adults', () => {
  const legs = [{ date: '2027-02-10', from: ['ZAZ', 'BCN', 'MAD'], to: ['MUC', 'FMM'] }];
  assert.equal(googleFlightsUrl({ kind: 'oneway', legs, gl: 'es', ...eu }), real.oneway1);
  assert.equal(googleFlightsUrl({ kind: 'oneway', legs, adults: 3, gl: 'es', ...eu }), real.oneway3);
});
test('a flight with an unusable number falls back to the plain search', () => {
  const q = { kind: 'oneway', legs: [out], adults: 1 };
  assert.equal(tripUrl(q, [{ segments: [{ from: 'BEG', to: 'CDG', dep: '2026-11-12 06:30', number: '' }] }]), tripUrl(q));
});
