// Google Flights addresses describe a trip in a base64 "tfs" value (a small
// protobuf). Building it here lets every result open with its exact flights
// already chosen. test/links.test.js checks this against addresses Google made.

const enc = new TextEncoder();
const varint = (n) => { const o = []; do { o.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return o; };
const num = (f, v) => [...varint(f << 3), ...varint(v)];
const bytes = (f, v) => { const b = typeof v === 'string' ? [...enc.encode(v)] : v; return [...varint((f << 3) | 2), ...varint(b.length), ...b]; };

/**
 * legs: [{ date, from: [codes], to: [codes], segments?: [{from, to, date, number: 'B6 123'}] }]
 * kind: 'round' | 'oneway' | 'multi'
 */
export function googleFlightsUrl({ legs, kind, adults = 1, currency = 'USD', gl = 'us' }) {
  const place = (f, code) => bytes(f, [...num(1, 1), ...bytes(2, code)]);
  const out = [...num(1, 28), ...num(2, 2)];
  for (const leg of legs) {
    const l = [...bytes(2, leg.date)];
    for (const s of leg.segments ?? []) {
      const [airline, number] = s.number.split(' ');
      l.push(...bytes(4, [...bytes(1, s.from), ...bytes(2, s.date), ...bytes(3, s.to), ...bytes(5, airline), ...bytes(6, number)]));
    }
    for (const c of leg.from) l.push(...place(13, c));
    for (const c of leg.to) l.push(...place(14, c));
    out.push(...bytes(3, l));
  }
  for (let i = 0; i < adults; i++) out.push(...num(8, 1));
  out.push(...num(9, 1), ...num(14, 1), ...num(19, { round: 1, oneway: 2, multi: 3 }[kind]));
  const tfs = btoa(String.fromCharCode(...out)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `https://www.google.com/travel/flights?hl=en&gl=${gl}&curr=${currency}&tfs=${tfs}&tfu=EgIIAQ`;
}

/** Link for a search whose first `chosen.length` legs have been picked. */
export function tripUrl(query, chosen = []) {
  const usable = chosen.every((it) => it.segments.every((s) => /^[A-Z0-9]{2} \d+$/.test(s.number)));
  const legs = query.legs.map((leg, i) => {
    const it = usable && chosen[i];
    if (!it) return leg;
    const segs = it.segments;
    return {
      date: leg.date, from: [segs[0].from], to: [segs[segs.length - 1].to],
      segments: segs.map((s) => ({ from: s.from, to: s.to, date: s.dep.slice(0, 10), number: s.number })),
    };
  });
  // A round trip chosen from EWR should come back to EWR unless a return is picked.
  if (query.kind === 'round' && usable && chosen.length === 1) legs[1] = { ...legs[1], from: legs[0].to, to: legs[0].from };
  return googleFlightsUrl({ legs, kind: query.kind, adults: query.adults });
}
