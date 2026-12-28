// Made-up results for trying the page without a SerpApi key. The page always labels
// them as samples. They use SerpApi's response shape, so they run the same code path.
import { normalize } from './serpapi.js';

function random(seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822519) + 0x6d2b79f5 | 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
}
const AIRLINES = [['American', 'AA'], ['Delta', 'DL'], ['United', 'UA'], ['Lufthansa', 'LH'], ['TAP Air Portugal', 'TP'], ['Aer Lingus', 'EI']];
const HUBS = ['LIS', 'DUB', 'FRA', 'CDG', 'KEF', 'BOS', 'ORD'];
const stamp = (m) => new Date(m * 60000).toISOString().slice(0, 16).replace('T', ' ');
const start = (d) => Date.parse(d) / 60000;

const basePrice = (from, to, date) => Math.round(260 + random(`${to}${date}`)() * 190 + random(from)() * 60);

export function sampleFlights(q) {
  const step = q.token ? Number(q.token.split(':')[1]) : 0;
  const floor = q.token ? Number(q.token.split(':')[2]) : 0;
  const leg = q.legs[step], last = step === q.legs.length - 1;
  const r = random(JSON.stringify([leg, q.layover, step]));
  const pick = (a) => a[Math.floor(r() * a.length)];
  const factor = (q.kind === 'oneway' ? 1 : 1.7) * q.adults;
  const out = [];
  for (let i = 0; i < 12; i++) {
    const from = leg.from[i % leg.from.length], to = leg.to[Math.floor(r() * leg.to.length)];
    const [airline, code] = pick(AIRLINES);
    const dep = start(leg.date) + 300 + Math.floor(r() * 215) * 5;
    const direct = !q.layover && r() < 0.4;
    const seg = (a, b, s, len) => ({
      departure_airport: { id: a, name: a, time: stamp(s) }, arrival_airport: { id: b, name: b, time: stamp(s + len + 300) },
      duration: len, airline, airplane: 'Airbus A330', airline_logo: null, flight_number: `${code} ${100 + Math.floor(r() * 800)}`,
      legroom: '30 in', extensions: r() < 0.25 ? ['Below average legroom (29 in)'] : [], often_delayed_by_over_30_min: r() < 0.12,
      ...(r() < 0.15 ? { plane_and_crew_by: 'a partner airline' } : {}),
    });
    const segs = [], layovers = [];
    if (direct) segs.push(seg(from, to, dep, 480));
    else {
      const hub = pick(HUBS.filter((h) => h !== to && h !== from));
      const wait = q.layover ? q.layover[0] + Math.floor(r() * 300) : pick([45, 75, 110, 160, 290, 560]);
      segs.push(seg(from, hub, dep, 400));
      const land = dep + 700;
      segs.push(seg(hub, to, land + wait, 170));
      segs[1].arrival_airport.time = stamp(land + wait + 170);
      layovers.push({ id: hub, duration: wait });
    }
    const total = direct ? 480 : 570 + layovers[0].duration;
    const price = Math.max(floor, Math.round((basePrice(from, to, q.legs[0].date) + r() * 260 + (q.layover ? 40 : 0)) * factor));
    out.push({ flights: segs, layovers, total_duration: total, price: floor && i < 3 ? floor : price, extensions: r() < 0.4 ? ['Checked baggage for a fee'] : [], ...(last ? {} : { departure_token: `sample:${step + 1}:${price}` }) });
  }
  return { ...normalize({ other_flights: out }), sample: true };
}

export function sampleCalendar(q) {
  const prices = {};
  for (let t = Date.parse(q.start); t <= Date.parse(q.end); t += 864e5) {
    const d = new Date(t).toISOString().slice(0, 10);
    prices[d] = Math.round(Math.min(...q.from.map((f) => basePrice(f, q.to[0], d))) * (q.nights ? 1.7 : 1) * q.adults);
  }
  return { prices, sample: true };
}
