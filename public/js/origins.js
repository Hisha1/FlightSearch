// Leaving from more than one place.
export const MAX_ORIGINS = 3;
const MAX_CODES = 7; // Google Flights takes up to 7 departure airports at once

/** Every departure airport once, in order. */
export const codesOf = (origins) => [...new Set(origins.flatMap((o) => o.codes))];

/**
 * Split departure airports into the searches they need. A round trip is searched
 * place by place, so a trip from Seattle is never priced as returning to Philadelphia.
 */
export function originGroups(origins, off, round) {
  const used = new Set(), groups = [];
  for (const o of origins) {
    const codes = o.codes.filter((c) => !off.has(c) && !used.has(c) && used.add(c));
    if (!codes.length) continue;
    const last = groups.at(-1);
    if (!round && last && last.length + codes.length <= MAX_CODES) last.push(...codes);
    else groups.push(codes);
  }
  return groups;
}
