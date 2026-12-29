import { mins, clockOf, DAY } from './time.js';

// Daytime hours in the city that make a layover worth leaving the airport for.
export const HALF_DAY = 240, FULL_DAY = 480;

/** Time lost to leaving the airport, travelling both ways and getting back early. */
export function overhead(border) {
  const exit = border ? 60 : 30, travel = 90, back = border ? 150 : 90;
  return { exit, travel, back, total: exit + travel + back };
}

/** Free time in the city between landing and the next departure. `dark` is the part from 10 PM to 7 AM. */
export function freeTime(arr, dep, border) {
  const wait = mins(dep) - mins(arr);
  const o = overhead(border);
  const free = Math.max(0, wait - o.total);
  const s = mins(arr) + o.exit + o.travel / 2, e = mins(dep) - o.back - o.travel / 2;
  let dark = 0;
  for (let d = (Math.floor(s / DAY) - 1) * DAY; d < e; d += DAY) {
    dark += Math.max(0, Math.min(e, d + DAY + 420) - Math.max(s, d + 1320));
  }
  dark = Math.min(dark, free);
  return { wait, free, dark, daytime: free - dark, ...o };
}

/** Layover range, in minutes, to ask the flight feed for. Computed daytime decides the rest. */
export const LAYOVER_RANGE = [HALF_DAY + overhead(false).total, 1440];

/** The layover with the most daytime in a city, or null when none is worth it. */
export function bestLayover(it, country) {
  let best = null;
  for (let i = 1; i < it.segments.length; i++) {
    const p = it.segments[i - 1], n = it.segments[i];
    const border = new Set([p.from, p.to, n.from, n.to].map(country)).size > 1;
    const f = freeTime(p.arr, n.dep, border);
    if (f.daytime < HALF_DAY) continue;
    if (!best || f.daytime > best.daytime) best = { ...f, code: p.to, arr: p.arr, dep: n.dep, border };
  }
  return best;
}

/** 2 = a full day to explore, 1 = half a day, 0 = no real chance. */
export const exploreBand = (it) => (!it.city ? 0 : it.city.daytime >= FULL_DAY ? 2 : 1);
export const windowText = (l) => `${clockOf(l.arr)} to ${clockOf(l.dep)}`;
