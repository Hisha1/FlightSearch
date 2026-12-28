// The only file that knows about SerpApi. To change flight data provider, replace
// this module and keep the shapes that normalize() and calendar() return.
const BASE = 'https://serpapi.com';

export class FeedError extends Error {
  constructor(message, status = 502, code = 'feed') { super(message); this.status = status; this.code = code; }
}

async function call(env, path, params) {
  const url = new URL(path, BASE);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  url.searchParams.set('api_key', env.SERPAPI_KEY);
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(75000) });
  } catch {
    throw new FeedError('The flight data service did not answer in time. Try again in a minute.', 504, 'timeout');
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 403) throw new FeedError('SerpApi rejected the API key. Check the SERPAPI_KEY secret in Cloudflare.', 502, 'bad_key');
  if (res.status === 429) throw new FeedError('Out of flight searches for now. SerpApi limits searches per hour and per month.', 429, 'quota');
  if (!data) throw new FeedError('The flight data service sent something unreadable.');
  if (data.error) {
    if (/hasn't returned any results|no results/i.test(data.error)) return { ...data, empty: true };
    throw new FeedError(`Flight data service: ${String(data.error).slice(0, 200)}`, res.status === 400 ? 400 : 502);
  }
  if (!res.ok) throw new FeedError(`The flight data service returned an error (${res.status}).`);
  return data;
}

export function flightParams(q) {
  const p = {
    engine: 'google_flights', hl: 'en', gl: 'us', currency: 'USD', adults: q.adults,
    type: { round: 1, oneway: 2, multi: 3 }[q.kind],
    sort_by: 2, show_hidden: true, deep_search: true,
    layover_duration: q.layover?.join(','), departure_token: q.token, no_cache: q.fresh ? true : undefined,
  };
  if (q.kind === 'multi') {
    p.multi_city_json = JSON.stringify(q.legs.map((l) => ({ departure_id: l.from.join(','), arrival_id: l.to.join(','), date: l.date })));
  } else {
    Object.assign(p, { departure_id: q.legs[0].from.join(','), arrival_id: q.legs[0].to.join(','), outbound_date: q.legs[0].date, return_date: q.legs[1]?.date });
  }
  return p;
}

export async function flights(env, q) {
  return normalize(await call(env, '/search.json', flightParams(q)));
}

/** Trim a Google Flights response to what the page uses. */
export function normalize(data) {
  const list = [...(data.best_flights ?? []), ...(data.other_flights ?? [])];
  return {
    checkedAt: (data.search_metadata?.processed_at ?? '').replace(' UTC', 'Z').replace(' ', 'T') || new Date().toISOString(),
    flights: list.filter((f) => f.flights?.length).map((f) => ({
      price: typeof f.price === 'number' ? f.price : null,
      minutes: f.total_duration ?? 0,
      notes: f.extensions ?? [],
      token: f.departure_token ?? null,
      segments: f.flights.map((s) => ({
        from: s.departure_airport.id, dep: s.departure_airport.time,
        to: s.arrival_airport.id, arr: s.arrival_airport.time,
        minutes: s.duration, airline: s.airline, logo: s.airline_logo, number: s.flight_number ?? '', plane: s.airplane,
        legroom: s.legroom, notes: s.extensions ?? [], operatedBy: s.plane_and_crew_by ?? null, oftenLate: !!s.often_delayed_by_over_30_min,
      })),
      layovers: (f.layovers ?? []).map((l) => ({ code: l.id, minutes: l.duration, overnight: !!l.overnight })),
    })),
  };
}

/** Cheapest fare per departure date. One search, or one per airport if a combined one is refused. */
export async function calendar(env, q) {
  const ask = (from, to) => call(env, '/search.json', {
    engine: 'google_flights_calendar', hl: 'en', gl: 'us', currency: 'USD', adults: q.adults,
    type: q.nights ? 1 : 2, round_trip_days: q.nights || undefined,
    departure_id: from, arrival_id: to, date_range_start: q.start, date_range_end: q.end,
  });
  let replies;
  try {
    replies = [await ask(q.from.join(','), q.to.join(','))];
  } catch (e) {
    if (e.code !== 'feed' || (q.from.length === 1 && q.to.length === 1)) throw e;
    const settled = await Promise.allSettled(q.from.map((f) => ask(f, q.to[0])));
    replies = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);
    if (!replies.length) throw settled[0].reason;
  }
  const best = {};
  for (const r of replies) for (const p of r.prices ?? []) {
    if (typeof p.price !== 'number' || p.outbound_date < q.start || p.outbound_date > q.end) continue;
    best[p.outbound_date] = Math.min(best[p.outbound_date] ?? Infinity, p.price);
  }
  return { prices: best };
}

export async function account(env) {
  const a = await call(env, '/account.json', {});
  return { left: a.total_searches_left ?? a.plan_searches_left ?? null, perMonth: a.searches_per_month ?? null };
}
