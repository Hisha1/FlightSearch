import { mins, clockOf, dateOf, DAY } from './time.js';

// How long you want in the city, in minutes of free time.
export const STAYS = {
  half: { label: 'Half a day (4+ hours)', free: 240 },
  full: { label: 'A full day (8+ hours)', free: 480 },
  night: { label: 'Overnight', free: 600 },
};

/** Time lost to leaving the airport, travelling both ways and getting back early. */
export function overhead(border) {
  const exit = border ? 60 : 30, travel = 90, back = border ? 150 : 90;
  return { exit, travel, back, total: exit + travel + back };
}

/** Free time in the city between landing and the next departure. */
export function freeTime(arr, dep, border) {
  const wait = mins(dep) - mins(arr);
  const o = overhead(border);
  const free = Math.max(0, wait - o.total);
  // How much of the usable window falls between 10 PM and 7 AM?
  const s = mins(arr) + o.exit + o.travel / 2, e = mins(dep) - o.back - o.travel / 2;
  let dark = 0;
  for (let d = (Math.floor(s / DAY) - 1) * DAY; d < e; d += DAY) {
    dark += Math.max(0, Math.min(e, d + DAY + 420) - Math.max(s, d + 1320));
  }
  return { wait, free, dark: Math.min(dark, free), ...o };
}

export function fitsStay(f, stay, arr, dep) {
  if (stay === 'night') return dateOf(arr) !== dateOf(dep) && f.free >= STAYS.night.free * 0.8;
  return f.free >= STAYS[stay].free;
}

/** Layover range, in minutes, to ask the flight feed for. Computed free time decides the rest. */
export const layoverRange = (stay) => [STAYS[stay].free + overhead(false).total - (stay === 'night' ? 120 : 0), stay === 'night' ? 2160 : 1440];

/** The best explorable layover inside one ticket, or null. */
export function bestLayover(it, country, stay, cityCodes) {
  let best = null;
  for (let i = 1; i < it.segments.length; i++) {
    const p = it.segments[i - 1], n = it.segments[i];
    if (cityCodes?.length && !cityCodes.includes(p.to)) continue;
    const border = new Set([p.from, p.to, n.from, n.to].map(country)).size > 1;
    const f = freeTime(p.arr, n.dep, border);
    if (!fitsStay(f, stay, p.arr, n.dep)) continue;
    if (!best || f.free > best.free) best = { ...f, code: p.to, arr: p.arr, dep: n.dep, border };
  }
  return best;
}
export const windowText = (l) => `${clockOf(l.arr)} to ${clockOf(l.dep)}`;
