import { mins, minuteOfDay, dateOf, dayDiff, clockOf, clock, duration, niceDate, DAY } from './time.js';
import { TRANSIT } from './transit.js';

const H = 60;
export const segsOf = (it) => it.segments;
export const depart = (it) => it.segments[0];
export const arrive = (it) => it.segments[it.segments.length - 1];

/** Does the wall-clock span [a, b] at one airport include any of 1:00-4:00 AM? */
export function throughNight(a, b) {
  const s = mins(a), e = mins(b);
  for (let d = Math.floor(s / DAY) * DAY; d <= e; d += DAY) {
    if (s < d + 4 * H && e > d + 1 * H) return true;
  }
  return false;
}

/**
 * Plain-language warnings for one itinerary leg, serious ones first.
 * ctx: { country(code), fromPhilly: bool, home: [codes] for a return leg }
 */
export function quirksOf(it, ctx = {}) {
  const country = ctx.country ?? (() => 'US');
  const out = [];
  const add = (id, label, why, serious = false) => out.push({ id, label, why, serious });
  const segs = it.segments, a = depart(it), b = arrive(it);
  const intl = new Set(segs.flatMap((s) => [country(s.from), country(s.to)])).size > 1;

  const t = ctx.fromPhilly && TRANSIT[a.from];
  if (t) {
    const checkIn = intl ? 120 : 60;
    const need = minuteOfDay(a.dep) - checkIn;
    // Just after midnight you check in the evening before, when trains still run.
    if (need > 0 && need < t.first) {
      add('transit', 'No transit in time', `Departs ${clockOf(a.dep)}, so you need to be at ${a.from} by about ${clock(need)}. We estimate the first train or bus gets you there around ${clock(t.first)}. Check the timetable, or plan on a ride or a hotel.`, true);
    }
    if (t.minutes > 120) add('far', 'Far airport', `${a.from} is about ${duration(t.minutes)} from 30th Street Station by transit.`);
  }

  for (let i = 1; i < segs.length; i++) {
    const p = segs[i - 1], n = segs[i];
    const wait = it.layovers[i - 1]?.minutes ?? mins(n.dep) - mins(p.arr);
    if (p.to !== n.from) add('change', 'Airport change', `You land at ${p.to} but leave from ${n.from}, and have to get between them yourself.`, true);
    const border = new Set([p.from, p.to, n.from, n.to].map(country)).size > 1;
    if (wait < (border ? 90 : 60)) add('tight', 'Tight connection', `Only ${duration(wait)} to change planes at ${n.from}.`, true);
    if (it.layovers[i - 1]?.overnight || throughNight(p.arr, n.dep)) add('overnight', 'Overnight layover', `You wait at ${n.from} from ${clockOf(p.arr)} to ${clockOf(n.dep)}, through the night.`, true);
    if (wait > 4 * H) add('long', 'Long layover', `${duration(wait)} between flights at ${n.from}.`);
  }

  if (ctx.home?.length && !ctx.home.includes(b.to)) add('home', 'Different return airport', `You come back to ${b.to}, not ${ctx.home.join(' or ')}.`);

  const dep = minuteOfDay(a.dep), arr = minuteOfDay(b.arr), days = dayDiff(a.dep, b.arr);
  if (dep < 7 * H && dep >= 3 * H) add('early', 'Early morning', `Departs at ${clockOf(a.dep)}.`);
  if (dep >= 21 * H && days === 1 && arr < 12 * H) add('redeye', 'Red-eye', `Leaves at ${clockOf(a.dep)} and lands at ${clockOf(b.arr)} the next morning.`);
  if (arr >= 23 * H || arr < 5 * H) add('late', 'Late arrival', `Lands at ${clockOf(b.arr)}, when transit may be limited.`);
  if (days >= 1) add('nextday', days === 1 ? 'Lands next day' : `Lands ${days} days later`, `Leaves ${niceDate(dateOf(a.dep))} and arrives ${niceDate(dateOf(b.arr))}, local time.`);

  const bag = it.notes.find((n) => /bag/i.test(n) && /fee|not included|extra/i.test(n));
  if (bag) add('bags', 'Bags cost extra', `${bag}.`);
  const cramped = segs.filter((s) => s.notes.some((n) => /below average legroom/i.test(n)));
  if (cramped.length) add('legroom', 'Tight legroom', `Below-average legroom${cramped[0].legroom ? ` (${cramped[0].legroom})` : ''} on ${cramped.map((s) => s.number).join(', ')}.`);
  const other = segs.filter((s) => s.operatedBy);
  if (other.length) add('operator', 'Different operator', other.map((s) => `${s.number} is flown by ${s.operatedBy}.`).join(' '));
  const delayed = segs.filter((s) => s.oftenLate);
  if (delayed.length) add('delays', 'Often delayed', `${delayed.map((s) => s.number).join(', ')} often runs over 30 minutes late.`);

  const seen = new Set();
  return out
    .filter((q) => !seen.has(q.id + q.why) && seen.add(q.id + q.why))
    .sort((x, y) => y.serious - x.serious);
}

/**
 * Cheapest first. Ties: fewer serious quirks, then shorter trip. Unpriced flights go last.
 * With `band`, higher bands come first and each band is ranked that way.
 */
export function rank(list, band = () => 0) {
  const serious = (x) => x.quirks.filter((q) => q.serious).length;
  return [...list].sort((a, b) =>
    band(b) - band(a) || (a.price ?? Infinity) - (b.price ?? Infinity) || serious(a) - serious(b) || a.minutes - b.minutes || 0);
}
