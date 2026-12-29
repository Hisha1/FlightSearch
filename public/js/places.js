// City and airport lookup from the bundled list, so typing never uses a paid search.
const METROS = {
  'New York|US': 'JFK LGA EWR', 'Washington|US': 'DCA IAD BWI', 'Chicago|US': 'ORD MDW', 'Los Angeles|US': 'LAX BUR SNA ONT LGB',
  'San Francisco|US': 'SFO OAK SJC', 'Miami|US': 'MIA FLL PBI', 'Houston|US': 'IAH HOU', 'Dallas|US': 'DFW DAL', 'Boston|US': 'BOS PVD MHT',
  'London|GB': 'LHR LGW STN LTN LCY', 'Paris|FR': 'CDG ORY BVA', 'Rome|IT': 'FCO CIA', 'Milan|IT': 'MXP LIN BGY', 'Venice|IT': 'VCE TSF',
  'Tokyo|JP': 'HND NRT', 'Osaka|JP': 'KIX ITM', 'Seoul|KR': 'ICN GMP', 'Istanbul|TR': 'IST SAW', 'Toronto|CA': 'YYZ YTZ', 'Montreal|CA': 'YUL',
  'Bangkok|TH': 'BKK DMK', 'Shanghai|CN': 'PVG SHA', 'Beijing|CN': 'PEK PKX', 'São Paulo|BR': 'GRU CGH', 'Rio de Janeiro|BR': 'GIG SDU',
  'Buenos Aires|AR': 'EZE AEP', 'Delhi|IN': 'DEL', 'Stockholm|SE': 'ARN BMA', 'Oslo|NO': 'OSL TRF', 'Brussels|BE': 'BRU CRL', 'Barcelona|ES': 'BCN GRO',
};
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const regions = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (c) => { try { return regions.of(c); } catch { return c; } };

export function buildPlaces(rows) {
  const airports = new Map(rows.map(([code, city, name, country, size, state]) => [code, { code, city, name, country, size, state }]));
  const cities = new Map();
  for (const a of airports.values()) {
    const k = `${a.city}|${a.country}|${a.state ?? ''}`; // Portland OR is not Portland ME
    if (!cities.has(k)) cities.set(k, { city: a.city, country: a.country, state: a.state, codes: [], size: 0 });
    const c = cities.get(k);
    c.codes.push(a.code);
    c.size = Math.max(c.size, a.size);
  }
  for (const [k, codes] of Object.entries(METROS)) {
    const [city, country] = k.split('|');
    const list = codes.split(' ').filter((c) => airports.has(c));
    for (const [key, c] of cities) if (c.city === city && c.country === country && c.codes.every((x) => list.includes(x))) cities.delete(key);
    cities.set(k, { city, country, codes: list, size: 3, state: city === 'Washington' ? 'DC' : airports.get(list[0]).state });
    for (const c of codes.split(' ')) if (airports.has(c) && c !== 'BWI') airports.get(c).metro ??= city; // BWI is Baltimore's own
  }
  const where = (p) => (p.state ? `${p.state}, ${countryName(p.country)}` : countryName(p.country));
  const alone = new Set([...cities.values()].filter((c) => c.codes.length === 1).map((c) => c.codes[0]));
  const index = [];
  for (const c of cities.values()) {
    index.push({ label: `${c.city}, ${c.state ?? countryName(c.country)}`, city: c.city, codes: c.codes, size: c.size, hint: c.codes.length > 1 ? `All airports: ${c.codes.join(', ')}` : airports.get(c.codes[0]).name, key: fold(c.city), text: fold(`${c.city} ${where(c)}`) });
  }
  for (const a of airports.values()) {
    const city = a.metro ?? a.city;
    if (alone.has(a.code)) continue;
    index.push({ label: `${city} (${a.code})`, city, codes: [a.code], size: a.size - 0.5, hint: a.name, key: fold(a.name), text: fold(`${a.name} ${city} ${where(a)}`) });
  }

  function find(q, limit = 7) {
    const s = fold(q.trim());
    if (!s) return [];
    const score = (p) => {
      if (s.length === 3 && p.codes.length === 1 && p.codes[0].toLowerCase() === s) return 100;
      if (p.key === s) return 60 + p.size;
      if (p.key.startsWith(s)) return 40 + p.size * 3;
      if (p.text.split(/[\s,/–-]+/).some((w) => w.startsWith(s)) || (s.includes(' ') && p.text.replace(',', '').includes(s.replace(',', '')))) return 10 + p.size * 3;
      return 0;
    };
    return index.map((p) => [score(p), p]).filter(([n]) => n).sort((a, b) => b[0] - a[0] || a[1].label.length - b[1].label.length).slice(0, limit).map(([, p]) => p);
  }
  return {
    find,
    country: (code) => airports.get(code)?.country ?? code,
    city: (code) => airports.get(code)?.metro ?? airports.get(code)?.city ?? code,
    name: (code) => airports.get(code)?.name ?? code,
    byCodes: (codes) => index.find((p) => p.codes.join() === codes.join()),
  };
}
