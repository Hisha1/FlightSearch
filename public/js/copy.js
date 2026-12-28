import { clockOf, dateOf, dayDiff, duration, niceDate } from './time.js';
import { depart } from './quirks.js';

/** One flight option as plain text, ready to paste into notes or a message. */
export function flightText({ from, to, chosen, legCount, price, priceNote, ride, city, cityName, url, checked, sample }) {
  const day = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
  const out = [];
  if (sample) out.push('MADE-UP PREVIEW FARE, NOT A REAL FLIGHT');
  out.push(`${from} to ${to}: ${price}${priceNote ? ` (${priceNote})` : ''}`);
  if (ride) out.push(ride);
  for (const it of chosen) {
    out.push('', niceDate(dateOf(depart(it).dep), day));
    it.segments.forEach((s, i) => {
      if (i && it.layovers[i - 1]) out.push(`  ${duration(it.layovers[i - 1].minutes)} in ${cityName(s.from)}`);
      const plus = dayDiff(s.dep, s.arr);
      out.push(`${s.from} ${clockOf(s.dep)} to ${s.to} ${clockOf(s.arr)}${plus > 0 ? ` (+${plus} day${plus > 1 ? 's' : ''})` : ''}, ${s.airline} ${s.number}`.trim());
    });
    if (it.quirks.length) out.push(`Worth knowing: ${it.quirks.map((q) => q.label).join(', ')}`);
  }
  if (city) out.push('', city);
  if (chosen.length < legCount) out.push('', 'The rest of the trip is not chosen yet.');
  out.push('', `${sample ? 'Search this route' : 'Google Flights'}: ${url}`);
  if (checked) out.push(`Fare checked ${checked}. It can change.`);
  return out.join('\n');
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* blocked or unsupported: try the older way */ }
  const t = document.createElement('textarea');
  t.value = text;
  t.className = 'offscreen';
  document.body.append(t);
  t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* not available */ }
  t.remove();
  return ok;
}
