import { api, pool, isSaved, passcode } from './api.js';
import { addDays, clockOf, dateOf, dateRange, dayDiff, duration, niceDate, today } from './time.js';
import { TRANSIT, PHILLY, CHECKED, transitCost, costText } from './transit.js';
import { quirksOf, rank, depart, arrive } from './quirks.js';
import { STAYS, bestLayover, freeTime, fitsStay, layoverRange, windowText } from './layover.js';
import { buildPlaces } from './places.js';
import { tripUrl } from './links.js';
import { flightText, copyText } from './copy.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : /(s|ch)$/.test(w) ? 'es' : 's'}`;
const SHORT = { month: 'short', day: 'numeric' };
const LONGEST = 60, EVERY_DAY = 7, PAGE = 15;

const PHILADELPHIA = { label: 'Philadelphia', city: 'Philadelphia', codes: PHILLY, philly: true };
let places;
let searchesLeft = null;
const form = { from: PHILADELPHIA, to: null, via: null, off: new Set(), layover: false };
let run = null; // the search on screen
let runId = 0;

/* ---------- form ---------- */

const val = (id) => $(`#${id}`).value;
const radio = (n) => document.querySelector(`input[name=${n}]:checked`).value;
const airportsOn = () => form.from.codes.filter((c) => !form.off.has(c));

function readForm() {
  const round = radio('trip') === 'round', range = radio('when') === 'range';
  return {
    from: airportsOn(), philly: !!form.from.philly, origin: form.from.city, to: form.to, round, range,
    start: val('start'), end: range ? val('end') : val('start'), ret: round && !range ? val('ret') : null,
    nights: round && range ? Number(val('nights')) : 0, adults: Number(val('adults')),
    layover: form.layover ? { stay: val('stay'), via: form.via } : null,
  };
}

function problem(s) {
  if (!form.from.codes.length) return ['from', 'Choose where you leave from.'];
  if (!s.to) return ['to', 'Choose a destination from the list.'];
  if (!s.from.length) return [null, 'Keep at least one departure airport.'];
  if (s.from.some((c) => s.to.codes.includes(c))) return ['to', 'The destination is one of your departure airports.'];
  if (!s.start || s.start < today()) return ['start', 'Choose a departure date from today on.'];
  if (s.range && (!s.end || s.end < s.start)) return ['end', 'The latest departure must be on or after the first one.'];
  if (s.range && dayDiff(s.start, s.end) > LONGEST) return ['end', `Choose a range of ${LONGEST} days or less.`];
  if (s.ret !== null && (!s.ret || s.ret < s.start)) return ['ret', 'The return must be on or after the departure.'];
  if (s.round && s.range && !(s.nights >= 1 && s.nights <= 60)) return ['nights', 'Choose 1 to 60 nights.'];
  if (!(Number.isInteger(s.adults) && s.adults >= 1 && s.adults <= 9)) return ['adults', 'Choose 1 to 9 travelers.'];
  if (form.layover && val('via').trim() && !form.via) return ['via', 'Choose a layover city from the list, or clear the box for anywhere.'];
  return null;
}

const usesCalendar = (s) => s.range && (s.round || dayDiff(s.start, s.end) + 1 > EVERY_DAY);

function searchCount(s) {
  const days = s.range ? dayDiff(s.start, s.end) + 1 : 1;
  const base = usesCalendar(s) ? 1 + Math.min(3, days) : days;
  return base + (s.layover ? Math.min(3, days) + (s.layover.via ? 1 : 0) : 0);
}

function refreshForm() {
  const round = radio('trip') === 'round', range = radio('when') === 'range';
  const show = { range, return: round && !range, nights: round && range };
  for (const el of document.querySelectorAll('[data-show]')) el.hidden = !show[el.dataset.show];
  $('#start-label').textContent = range ? 'Earliest departure' : 'Depart';
  $('#end').min = $('#ret').min = val('start') || today();
  $('#layover').setAttribute('aria-pressed', form.layover);
  $('#layover-panel').hidden = !form.layover;
  $('#go').textContent = form.layover ? 'Search layovers' : 'Search flights';
  $('#chips').innerHTML = (form.from?.codes ?? []).map((c) => {
    const t = form.from.philly && TRANSIT[c];
    return `<button type="button" class="chip" data-airport="${c}" aria-pressed="${!form.off.has(c)}"${t ? ` title="${esc(t.route)}"` : ''}><b>${c}</b>${t ? `<small>${duration(t.minutes)}</small>` : ''}</button>`;
  }).join('');
  const s = readForm();
  let text = '';
  if (!problem(s)) {
    const n = searchCount(s);
    text = `Uses up to ${plural(n, 'search')}`;
    if (searchesLeft !== null) text += n > searchesLeft ? `, but only ${searchesLeft} left this month` : ` of ${searchesLeft} left this month`;
  } else if (searchesLeft !== null) text = `${plural(searchesLeft, 'search')} left this month`;
  $('#cost').textContent = text;
}

function combo(id, onPick) {
  const input = $(`#${id}`), list = $(`#${id}-list`);
  let found = [], at = -1;
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const mark = (n) => {
    at = n;
    [...list.children].forEach((li, i) => li.setAttribute('aria-selected', i === n));
    if (n >= 0) input.setAttribute('aria-activedescendant', `${id}-${n}`);
  };
  const pick = (p) => { input.value = p.label; input.removeAttribute('aria-invalid'); close(); onPick(p); };
  const open = () => {
    found = places?.find(input.value) ?? [];
    if (id === 'from' && 'philadelphia'.startsWith(input.value.trim().toLowerCase())) found = [{ ...PHILADELPHIA, hint: `Car-free airports: ${PHILLY.join(', ')}` }, ...found.filter((p) => p.city !== 'Philadelphia')];
    if (!found.length) return close();
    list.innerHTML = found.map((p, i) => `<li role="option" id="${id}-${i}" data-i="${i}">${esc(p.label)}<small>${esc(p.hint)}</small></li>`).join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark(0);
  };
  input.addEventListener('input', () => { onPick(null); open(); });
  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', (e) => {
    if (list.hidden) { if (e.key === 'ArrowDown') open(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark((at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(found[at]); }
    else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => {
    if (!list.hidden && input.value.trim()) pick(found[Math.max(at, 0)]); else close();
  });
  list.addEventListener('mousedown', (e) => { e.preventDefault(); const li = e.target.closest('li'); if (li) pick(found[li.dataset.i]); });
}

/* The address bar holds the search, so it can be bookmarked or sent. Opening one never spends a search by itself. */
function saveToUrl(s) {
  const p = new URLSearchParams({ to: s.to.codes.join(','), start: s.start, n: s.adults });
  if (!s.philly) p.set('from', form.from.codes.join(','));
  if (form.off.size) p.set('skip', [...form.off].join(','));
  if (s.range) p.set('end', s.end);
  if (s.ret) p.set('ret', s.ret);
  if (s.nights) p.set('nights', s.nights);
  if (s.layover) { p.set('stay', s.layover.stay); if (s.layover.via) p.set('via', s.layover.via.codes.join(',')); }
  history.replaceState(null, '', `#${p}`);
}
function loadFromUrl() {
  const p = new URLSearchParams(location.hash.slice(1));
  const at = (k) => p.get(k) && places.byCodes(p.get(k).split(','));
  const date = (k) => (/^\d{4}-\d\d-\d\d$/.test(p.get(k) ?? '') ? p.get(k) : null);
  $('#start').value = date('start') ?? addDays(today(), 30);
  $('#end').value = date('end') ?? addDays(val('start'), 6);
  $('#ret').value = date('ret') ?? addDays(val('start'), 7);
  if (at('to')) { form.to = at('to'); $('#to').value = form.to.label; }
  if (at('from')) { form.from = at('from'); $('#from').value = form.from.label; }
  if (at('via')) { form.via = at('via'); $('#via').value = form.via.label; }
  form.off = new Set((p.get('skip') ?? '').split(',').filter((c) => form.from.codes.includes(c)));
  if (p.get('n')) $('#adults').value = p.get('n');
  if (p.get('nights')) $('#nights').value = p.get('nights');
  if (p.get('ret') || p.get('nights')) $('input[value=round]').checked = true;
  if (p.get('end')) $('input[value=range]').checked = true;
  if (STAYS[p.get('stay')]) { form.layover = true; $('#stay').value = p.get('stay'); }
}

/* ---------- searching ---------- */

const flightQuery = (s, date, extra = {}) => {
  const legs = [{ from: s.from, to: s.to.codes, date }];
  if (s.round) legs.push({ from: s.to.codes, to: s.from, date: s.nights ? addDays(date, s.nights) : s.ret });
  return { kind: s.round ? 'round' : 'oneway', legs, adults: s.adults, ...extra };
};

/** Philadelphia to the layover city, then onward the next day it makes sense, as one ticket. */
function stopoverQuery(s, date) {
  const near = new Set(['US', 'CA', 'MX', 'BS', 'BM', 'JM', 'DO', 'PR', 'CU', 'KY', 'AW', 'PA', 'CR', 'GT']);
  const wait = (near.has(places.country(s.layover.via.codes[0])) ? 0 : 1) + (s.layover.stay === 'night' ? 1 : 0);
  const via = s.layover.via.codes, onward = addDays(date, wait);
  const legs = [{ from: s.from, to: via, date }, { from: via, to: s.to.codes, date: onward }];
  if (s.round) legs.push({ from: s.to.codes, to: s.from, date: s.nights ? addDays(date, s.nights) : s.ret });
  return legs.at(-1).date < onward ? null : { kind: 'multi', legs, adults: s.adults };
}

let nextId = 0;
/** Give each raw flight its labels and its place in the trip. */
function dress(r, raw, query, parent = null) {
  const s = r.s, step = parent ? parent.step + 1 : 0;
  const chosen = parent ? [...parent.chosen] : [];
  const it = { ...raw, id: ++nextId, query, step, parent, date: query.legs[0].date };
  it.chosen = [...chosen, it];
  const back = query.kind === 'round' ? step === 1 : query.kind === 'multi' && step === 2;
  it.quirks = quirksOf(it, { country: places.country, fromPhilly: s.philly && step === 0, home: back ? [depart(chosen[0]).from] : null });
  if (s.layover) {
    if (query.kind === 'multi' && step === 1) {
      const land = arrive(parent), go = depart(it);
      const border = new Set([depart(parent).from, land.to, arrive(it).to].map(places.country)).size > 1;
      it.city = { ...freeTime(land.arr, go.dep, border), code: land.to, arr: land.arr, dep: go.dep, border };
      it.fits = fitsStay(it.city, s.layover.stay, land.arr, go.dep);
    } else if (step === 0 && query.kind !== 'multi') it.city = bestLayover(it, places.country, s.layover.stay, s.layover.via?.codes);
    if (it.city) it.quirks = it.quirks.filter((q) => !(['long', 'overnight'].includes(q.id) && q.why.includes(it.city.code)));
  }
  return it;
}

async function search({ sample = false, fresh = false } = {}) {
  const s = readForm(), err = problem(s);
  for (const el of document.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
  $('#form-error').textContent = err?.[1] ?? '';
  if (err) { if (err[0]) { const el = $(`#${err[0]}`); el.setAttribute('aria-invalid', 'true'); el.focus(); } return; }
  saveToUrl(s);

  const id = ++runId;
  const r = run = { s, sample, items: [], layovers: [], calendar: null, loaded: new Set(), failed: [], day: null, filter: { nonstop: false, airline: '', hours: '' }, open: new Set(), shown: PAGE, busy: true, checkedAt: null };
  const live = () => id === runId;
  const opts = { sample, fresh };
  const say = (t) => { if (live()) $('#status').innerHTML = `<p class="loading">${esc(t)}</p>`; };
  $('#results').innerHTML = '';
  $('#go').disabled = true;

  try {
    let dates = dateRange(s.start, s.end);
    if (usesCalendar(s)) {
      say('Finding the cheapest days');
      try {
        r.calendar = (await api('calendar', { from: s.from, to: s.to.codes, start: s.start, end: s.end, adults: s.adults, nights: s.nights }, opts)).prices;
      } catch (e) { if (['passcode', 'no_key', 'quota', 'bad_key', 'network'].includes(e.code)) throw e; }
      if (!live()) return;
      const priced = Object.entries(r.calendar ?? {}).sort((a, b) => a[1] - b[1]);
      if (priced.length) dates = priced.slice(0, 3).map(([d]) => d);
      else {
        r.calendar = null;
        const gap = (dates.length - 1) / 2;
        dates = [...new Set([0, 1, 2].map((i) => dates[Math.round(i * gap)]))];
        r.sampled = true;
      }
    }
    say(dates.length > 1 ? `Checking ${plural(dates.length, 'date')} from ${plural(s.from.length, 'airport')}` : `Checking ${plural(s.from.length, 'airport')}`);
    await loadDates(r, dates, opts);
    if (!live()) return;

    if (s.layover) {
      say('Looking for layovers worth leaving the airport for');
      const best = [...r.loaded].sort((a, b) => dayLow(r, a) - dayLow(r, b)).slice(0, 3);
      const queries = best.map((d) => flightQuery(s, d, { layover: layoverRange(s.layover.stay) }));
      const stop = s.layover.via && best.length && stopoverQuery(s, best[0]);
      if (stop) queries.push(stop);
      const got = await pool(queries.map((q) => async () => ({ q, data: await api('flights', q, opts) })));
      if (!live()) return;
      for (const g of got) {
        if (!g.ok) { r.failed.push(g.error); continue; }
        for (const f of g.value.data.flights) {
          const it = dress(r, f, g.value.q);
          if (it.city || it.query.kind === 'multi') r.layovers.push(it);
        }
      }
      for (const it of r.items) if (it.city) r.layovers.push(it);
      const seen = new Set();
      r.layovers = r.layovers.filter((it) => { const k = `${it.query.kind}|${it.segments.map((x) => x.number + x.dep).join()}|${it.price}`; return !seen.has(k) && seen.add(k); });
    }
    if (!r.items.length && r.failed.length) throw r.failed[0];
    r.busy = false;
    render();
  } catch (e) {
    if (live()) showError(e);
  } finally {
    if (live()) $('#go').disabled = false;
    refreshAccount();
  }
}

const dayLow = (r, d) => Math.min(Infinity, ...r.items.filter((i) => i.date === d && i.price !== null).map((i) => i.price));

async function loadDates(r, dates, opts) {
  const got = await pool(dates.map((d) => async () => ({ d, q: flightQuery(r.s, d), data: await api('flights', flightQuery(r.s, d), opts) })));
  for (const g of got) {
    if (!g.ok) { r.failed.push(g.error); continue; }
    const { d, q, data } = g.value;
    r.loaded.add(d);
    r.checkedAt = r.checkedAt && r.checkedAt < data.checkedAt ? r.checkedAt : data.checkedAt;
    r.items.push(...data.flights.map((f) => dress(r, f, q)));
  }
}

async function refreshAccount() {
  try { searchesLeft = (await api('account')).left; } catch { searchesLeft = null; }
  refreshForm();
}

/* ---------- drawing ---------- */

function showError(e) {
  $('#results').innerHTML = '';
  if (e.code === 'no_key') {
    $('#status').innerHTML = `<div class="note"><h2>Add a SerpApi key to see live fares</h2><p>This site reads Google Flights through SerpApi. In Cloudflare, add a secret named <b>SERPAPI_KEY</b> to this Worker, then search again. The free plan covers 250 searches a month.</p><p><button type="button" class="plain" data-do="sample">Preview with made-up fares</button></p></div>`;
  } else if (e.code === 'passcode') {
    $('#status').innerHTML = `<div class="note"><h2>Enter the passcode</h2><p>${passcode.get() ? 'That passcode did not work.' : 'It keeps strangers from using up your monthly searches.'}</p><form id="pass"><input type="password" id="code" aria-label="Passcode" autocomplete="current-password" required><button class="primary">Continue</button></form></div>`;
    $('#code').focus();
  } else {
    $('#status').innerHTML = `<div class="note"><h2>The search did not finish</h2><p>${esc(e.message)}</p><button type="button" class="plain" data-do="retry">Try again</button></div>`;
  }
}

function dayStrip(r) {
  if (!r.s.range) return '';
  const days = dateRange(r.s.start, r.s.end);
  const price = (d) => (r.loaded.has(d) ? dayLow(r, d) : r.calendar?.[d] ?? Infinity);
  const low = Math.min(...days.map(price));
  return `<div class="days" role="group" aria-label="Lowest fare by departure date">${days.map((d) => {
    const p = price(d), text = Number.isFinite(p) ? money(p) : r.loaded.has(d) ? 'None' : 'Check';
    return `<button type="button" class="day${p === low && Number.isFinite(p) ? ' low' : ''}" data-day="${d}" aria-pressed="${r.day === d}"><small>${niceDate(d, { weekday: 'short' })} ${niceDate(d, SHORT)}</small><b>${r.loading === d ? 'Loading' : text}</b></button>`;
  }).join('')}</div>`;
}

const HOURS = { am: [0, 720], pm: [720, 1080], eve: [1080, 1440] };
function visible(r) {
  const on = airportsOn(), f = r.filter;
  return rank((r.s.layover ? r.layovers : r.items).filter((it) => {
    const a = depart(it), [h, m] = a.dep.slice(11).split(':').map(Number), t = h * 60 + m;
    return on.includes(a.from) && (!r.day || it.date === r.day) && (!f.nonstop || it.segments.length === 1)
      && (!f.airline || it.segments.some((x) => x.airline === f.airline)) && (!f.hours || (t >= HOURS[f.hours][0] && t < HOURS[f.hours][1]));
  }));
}

function render() {
  const r = run;
  if (!r || r.busy) return;
  const s = r.s, list = visible(r), pool_ = s.layover ? r.layovers : r.items;
  const cheapest = Math.min(Infinity, ...r.items.filter((i) => i.price !== null).map((i) => i.price));
  r.cheapest = cheapest;
  const notes = [];
  if (r.sample) notes.push('<div class="note sample"><b>Made-up fares.</b> These flights are not real. They only show how the page works.</div>');
  if (r.failed.length) notes.push(`<div class="note"><p>${plural(r.failed.length, 'search')} did not finish, so some flights may be missing. ${esc(r.failed[0].message)}</p></div>`);
  if (r.sampled) notes.push('<div class="note"><p>Daily prices were not available, so we checked three dates across your range. Pick any other day to check it.</p></div>');
  const [day, fare] = Object.entries(r.calendar ?? {}).filter(([d]) => !r.loaded.has(d)).sort((a, b) => a[1] - b[1])[0] ?? [];
  if (fare < cheapest) notes.push(`<div class="note"><p>${niceDate(day)} may be cheaper, from about ${money(fare)}.</p><button type="button" class="plain" data-day="${day}">Check that day</button></div>`);
  $('#status').innerHTML = notes.join('');

  const airlines = [...new Set(pool_.flatMap((i) => i.segments.map((x) => x.airline)))].sort();
  const f = r.filter;
  const missing = r.items.length ? s.from.filter((c) => airportsOn().includes(c) && !r.items.some((i) => depart(i).from === c)) : [];
  const added = airportsOn().filter((c) => !s.from.includes(c));
  const where = r.day ? ` on ${niceDate(r.day)}` : '';
  const title = s.layover ? `${plural(list.length, 'trip')} with time to explore ${s.layover.via ? esc(s.layover.via.city) : 'a city'}${where}` : `${plural(list.length, 'flight')} to ${esc(s.to.city)}${where}`;
  const facts = [
    s.layover && Number.isFinite(cheapest) ? `Cheapest ordinary flight: ${money(cheapest)}` : '',
    r.checkedAt && !r.sample ? `Fares checked ${checkedText(r)}` : '',
    missing.length ? `Nothing found from ${missing.join(', ')}` : '',
    added.length ? `Search again to include ${added.join(', ')}` : '',
  ].filter(Boolean).join('. ');

  $('#results').innerHTML = `${dayStrip(r)}
    <div class="bar"><div><h2>${title}</h2><span class="hint">${facts}</span></div>
      ${pool_.length ? `<div class="filters">
        <label><input type="checkbox" data-filter="nonstop"${f.nonstop ? ' checked' : ''}${s.layover ? ' disabled hidden' : ''}>${s.layover ? '' : 'Nonstop'}</label>
        <select data-filter="airline" aria-label="Airline"><option value="">Any airline</option>${airlines.map((a) => `<option${a === f.airline ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select>
        <select data-filter="hours" aria-label="Departure time"><option value="">Any time</option>${[['am', 'Before noon'], ['pm', 'Noon to 6 PM'], ['eve', 'After 6 PM']].map(([k, t]) => `<option value="${k}"${k === f.hours ? ' selected' : ''}>${t}</option>`).join('')}</select>
        ${r.sample ? '' : '<button type="button" class="plain" data-do="refresh">Refresh fares</button>'}
      </div>` : ''}</div>
    ${list.length ? `<ol class="flights">${list.slice(0, r.shown).map((it, i) => card(it, i === 0)).join('')}</ol>` : empty(r, pool_)}
    ${list.length > r.shown ? `<button type="button" class="plain more" data-do="more">Show ${Math.min(PAGE, list.length - r.shown)} more</button>` : ''}`;
  for (const el of document.querySelectorAll('[data-grow]')) el.style.flexGrow = el.dataset.grow;
}

function empty(r, all) {
  const s = r.s;
  if (all.length) return '<div class="note"><p>No flights match these filters, airports and date. Loosen one to see more.</p></div>';
  if (s.layover) return `<div class="note"><h2>No layovers long enough</h2><p>Try a shorter stay, ${s.layover.via ? 'a different city, ' : ''}or another date. Long layovers are easier to find on international trips.</p><button type="button" class="plain" data-do="ordinary">Show ordinary flights</button></div>`;
  const before = addDays(s.start, -1), after = addDays(s.end, 1);
  return `<div class="note"><h2>No flights found</h2><p>Nothing came back from ${s.from.join(', ')} for these dates.${s.range ? '' : ' Try a nearby day.'}</p>${s.range ? '' : `<p>${[before, after].filter((d) => d >= today()).map((d) => `<button type="button" class="plain" data-shift="${d}">${niceDate(d)}</button>`).join(' ')}</p>`}</div>`;
}

function fareParts(it) {
  const s = run.s, q = it.query, first = it.chosen[0];
  const more = it.step < q.legs.length - 1;
  const lines = [];
  if (s.adults > 1) lines.push(`total for ${s.adults} travelers`);
  if (s.round) lines.push(more ? 'round trip, from' : 'round trip');
  else if (q.kind === 'multi') lines.push(more ? 'both flights, from' : 'both flights');
  let ride = '';
  if (s.philly) {
    const out = depart(first).from, home = s.round ? (more ? out : arrive(it).to) : null;
    const c = transitCost(home ? [out, home] : [out], s.adults);
    if (c) ride = `+ about ${costText(c)} ${TRANSIT[out].mode}${home ? ', both ways' : ` to ${out}`}`;
  }
  return { note: lines.join(', '), ride };
}

function fareBlock(it) {
  const { note, ride } = fareParts(it);
  const price = it.price === null ? '<strong class="none">Price not listed</strong>' : `<strong>${money(it.price)}</strong>`;
  return `<div class="fare">${price}${ride ? `<small class="ride">${ride}</small>` : ''}${note ? `<small>${note}</small>` : ''}</div>`;
}

const checkedText = (r) => new Date(r.checkedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function copyFlight(it, button) {
  const r = run, { note, ride } = fareParts(it), c = it.chosen.map((x) => x.city).find(Boolean);
  const ok = await copyText(flightText({
    from: r.s.origin, to: r.s.to.city, chosen: it.chosen, legCount: it.query.legs.length, price: it.price === null ? 'price not listed' : money(it.price), priceNote: note,
    ride: ride && `${ride} (estimate)`, city: c && `About ${duration(Math.round(c.free / 15) * 15)} to explore ${places.city(c.code)}`,
    cityName: places.city, url: tripUrl(it.query, r.sample ? [] : it.chosen), checked: r.sample || !r.checkedAt ? '' : checkedText(r), sample: r.sample,
  }));
  button.textContent = ok ? 'Copied' : 'Copy failed';
  $('#announce').textContent = ok ? 'Flight copied' : 'Your browser blocked copying';
  setTimeout(() => { button.textContent = 'Copy'; $('#announce').textContent = ''; }, 2000);
}

function tripBar(it) {
  const t = run.s.philly && it.step === 0 && TRANSIT[depart(it).from];
  const parts = t ? [`<i class="ride" data-grow="${t.minutes}"></i>`] : [];
  it.segments.forEach((x, i) => {
    if (i) { const l = it.layovers[i - 1]; parts.push(`<i class="wait${it.city?.code === x.from ? ' city' : ''}" data-grow="${l?.minutes ?? 60}">${x.from}</i>`); }
    parts.push(`<i class="fly" data-grow="${x.minutes}"></i>`);
  });
  return `<div class="trip" aria-hidden="true">${parts.join('')}</div>`;
}

function card(it, first = false) {
  const a = depart(it), b = arrive(it), r = run, s = r.s;
  const stops = it.segments.length - 1;
  const stopText = stops ? `${plural(stops, 'stop')} in ${it.segments.slice(1).map((x) => esc(places.city(x.from))).join(', ')}` : 'nonstop';
  const days = dayDiff(a.dep, b.arr);
  const t = s.philly && it.step === 0 && TRANSIT[a.from];
  const airlines = [...new Set(it.segments.map((x) => x.airline))].join(', ');
  const tags = [];
  if (it.city) {
    const extra = it.price !== null && Number.isFinite(r.cheapest) ? it.price - r.cheapest : null;
    tags.push(`<li class="tag city">${duration(Math.round(it.city.free / 15) * 15)} to explore ${esc(places.city(it.city.code))}${extra === null ? '' : extra > 0 ? `, +${money(extra)} over cheapest` : ', no extra cost'}</li>`);
  } else if (it.query.kind === 'multi' && it.step === 0) tags.push(`<li class="tag city">Stop in ${esc(places.city(b.to))}, fly on ${niceDate(it.query.legs[1].date, SHORT)}</li>`);
  tags.push(...it.quirks.slice(0, 3).map((q) => `<li class="tag${q.serious ? ' serious' : ''}">${esc(q.label)}</li>`));
  if (it.quirks.length > 3) tags.push(`<li class="tag">+${it.quirks.length - 3} more</li>`);
  const open = r.open.has(it.id), more = it.step < it.query.legs.length - 1;
  const url = tripUrl(it.query, r.sample ? [] : it.chosen);
  return `<li class="flight${first && it.step === 0 ? ' first' : ''}${it.city ? ' explore' : ''}">${fareBlock(it)}
    <div><p class="times">${a.from} ${clockOf(a.dep)} to ${b.to} ${clockOf(b.arr)}${days ? ` <span class="hint">+${days} day${days > 1 ? 's' : ''}</span>` : ''}</p>
      <p class="meta">${niceDate(dateOf(a.dep))}, ${duration(it.minutes)}, ${stopText}, ${esc(airlines)}${t ? `. About ${duration(t.minutes)} to ${a.from}` : ''}</p>
      ${tripBar(it)}
      <ul class="tags">${tags.join('')}</ul>
      <div class="links"><a class="book" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${r.sample ? 'Search this route on Google Flights' : more ? 'See this flight on Google Flights' : 'Book on Google Flights'}</a>
        <button type="button" class="plain" data-open="${it.id}" aria-expanded="${open}">${open ? 'Hide details' : more ? `Details and ${nextName(it)} flights` : 'Details'}</button>
        <button type="button" class="plain" data-copy="${it.id}" aria-label="Copy this flight">Copy</button></div>
    </div>${open ? details(it) : ''}</li>`;
}
const nextName = (it) => (it.query.kind === 'round' || it.step === 1 ? 'return' : 'onward');

function details(it) {
  const legs = it.segments.map((x, i) => {
    const l = i && it.layovers[i - 1];
    return `${i ? `<li class="gap">${l ? duration(l.minutes) : 'Wait'} in ${esc(places.city(x.from))} (${x.from})</li>` : ''}
      <li><b>${clockOf(x.dep)}</b> ${x.from} to <b>${clockOf(x.arr)}</b> ${x.to}<small>${esc(x.airline)} ${esc(x.number)}, ${duration(x.minutes)}${x.plane ? `, ${esc(x.plane)}` : ''}${x.legroom ? `, ${esc(x.legroom)} legroom` : ''}</small></li>`;
  }).join('');
  const from = depart(it).from, t = run.s.philly && it.step === 0 && TRANSIT[from], c = it.city;
  const ride = t ? `<h3>Getting to ${from}</h3><p>${esc(t.route)}. About ${duration(t.minutes)} from 30th Street Station, ${costText({ low: t.cost[0], high: t.cost[1] })} per person each way (estimate). ${esc(t.note ?? '')} <a href="${t.link}" target="_blank" rel="noopener noreferrer">Check times and fares</a></p>` : '';
  const city = c ? `<h3>Your time in ${esc(places.city(c.code))}</h3><p>You are there from ${windowText(c)}, ${duration(c.wait)} in all. Taking off ${duration(c.exit)} to leave the airport, ${duration(c.travel)} of travel and ${duration(c.back)} to be back early leaves about ${duration(Math.round(c.free / 15) * 15)}.${c.dark >= 60 ? ` About ${duration(Math.round(c.dark / 15) * 15)} of that falls between 10 PM and 7 AM.` : ''}</p><p>${c.border && places.country(c.code) !== 'US' ? 'Check visa and entry rules for leaving the airport. ' : ''}Ask the airline whether you need to collect your bags.</p>` : '';
  const why = it.quirks.length ? `<h3>Worth knowing</h3><ul class="why">${it.quirks.map((q) => `<li><b class="${q.serious ? 'serious' : ''}">${esc(q.label)}:</b> ${esc(q.why)}</li>`).join('')}</ul>` : '';
  return `<div class="details"><h3>Flight details</h3><ul class="legs">${legs}</ul>${it.notes.length ? `<p class="hint">${it.notes.map(esc).join('. ')}.</p>` : ''}${ride}${city}${why}${nextStep(it)}</div>`;
}

function nextStep(it) {
  if (it.step >= it.query.legs.length - 1) return '';
  const name = nextName(it), n = it.next;
  if (!it.token && !n) return `<div class="next">Choose your ${name} flight on Google Flights.</div>`;
  if (!n) {
    const saved = !run.sample && isSaved('flights', { ...it.query, token: it.token });
    return `<div class="next"><button type="button" class="primary" data-next="${it.id}">Show ${name} flights</button> <span class="hint">${run.sample || saved ? '' : 'Uses 1 search'}</span></div>`;
  }
  if (n.loading) return `<div class="next"><p class="loading">Finding ${name} flights</p></div>`;
  if (n.error) return `<div class="next"><p>${esc(n.error)}</p><button type="button" class="plain" data-next="${it.id}">Try again</button></div>`;
  let list = n.items;
  const stop = it.query.kind === 'multi' && it.step === 0;
  if (stop) list = list.filter((x) => x.fits);
  const date = niceDate(it.query.legs[it.step + 1].date);
  if (!list.length) return `<div class="next"><p>${stop && n.items.length ? `None of the ${n.items.length} onward flights on ${date} leave you enough time in the city.` : `No ${name} flights found on ${date}.`}</p></div>`;
  return `<div class="next"><h3>${plural(list.length, `${name} flight`)} on ${date}</h3><p class="hint">Prices are for the whole trip.</p><ol class="flights">${rank(list).slice(0, n.shown).map((x) => card(x)).join('')}</ol>${list.length > n.shown ? `<button type="button" class="plain more" data-more="${it.id}">Show more</button>` : ''}</div>`;
}

/* ---------- actions ---------- */

function findItem(id, list = [...run.items, ...run.layovers]) {
  for (const it of list) {
    if (it.id === id) return it;
    const deep = it.next?.items && findItem(id, it.next.items);
    if (deep) return deep;
  }
  return null;
}

async function loadNext(it) {
  const r = run;
  it.next = { loading: true };
  render();
  const q = { ...it.query, token: it.token };
  try {
    const data = await api('flights', q, { sample: r.sample });
    it.next = { items: data.flights.map((f) => dress(r, f, it.query, it)), shown: 8 };
  } catch (e) { it.next = { error: e.message }; }
  if (run === r) render();
  if (!r.sample) refreshAccount();
}

async function pickDay(d) {
  const r = run;
  if (r.loading) return;
  r.day = r.day === d ? null : d;
  r.shown = PAGE;
  if (r.day && !r.loaded.has(d)) {
    r.loading = d;
    render();
    const before = r.failed.length;
    await loadDates(r, [d], { sample: r.sample });
    if (r.failed.length > before) r.day = null;
    r.loading = null;
    if (!r.sample) refreshAccount();
  }
  if (run === r) render();
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.airport) {
    form.off.has(d.airport) ? form.off.delete(d.airport) : form.off.add(d.airport);
    refreshForm();
    $(`[data-airport=${d.airport}]`).focus();
    render();
  } else if (d.day) pickDay(d.day);
  else if (d.open) {
    const id = Number(d.open);
    run.open.has(id) ? run.open.delete(id) : run.open.add(id);
    render();
    $(`[data-open="${id}"]`)?.focus({ preventScroll: true });
  } else if (d.copy) copyFlight(findItem(Number(d.copy)), b);
  else if (d.next) loadNext(findItem(Number(d.next)));
  else if (d.more) { findItem(Number(d.more)).next.shown += 8; render(); }
  else if (d.shift) { $('#start').value = d.shift; if (val('ret') < d.shift) $('#ret').value = d.shift; refreshForm(); search({ sample: run?.sample }); }
  else if (d.do === 'sample') search({ sample: true });
  else if (d.do === 'retry') search();
  else if (d.do === 'refresh') search({ fresh: true });
  else if (d.do === 'more') { run.shown += PAGE; render(); }
  else if (d.do === 'ordinary') { form.layover = false; run.s = { ...run.s, layover: null }; refreshForm(); render(); }
  else if (b.id === 'layover') { form.layover = !form.layover; refreshForm(); if (form.layover) $('#via').focus(); }
});

document.addEventListener('change', (e) => {
  const k = e.target.dataset?.filter;
  if (k) {
    run.filter[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    run.shown = PAGE;
    render();
    $(`[data-filter=${k}]`)?.focus();
  } else if (e.target.closest('#search')) {
    if (e.target.id === 'start' && val('start')) {
      if (val('end') < val('start')) $('#end').value = addDays(val('start'), 6);
      if (val('ret') < val('start')) $('#ret').value = addDays(val('start'), 7);
    }
    refreshForm();
  }
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'pass') { passcode.set(val('code')); search(); }
  if (e.target.id === 'search') search();
});

async function init() {
  $('#reviewed').textContent = niceDate(CHECKED, { month: 'long', day: 'numeric', year: 'numeric' });
  $('#stay').innerHTML = Object.entries(STAYS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('#start').min = today();
  try {
    places = buildPlaces(await (await fetch('/airports.json')).json());
  } catch {
    $('#form-error').textContent = 'The airport list did not load. Refresh the page.';
    return;
  }
  loadFromUrl();
  combo('from', (p) => { form.from = p ?? { codes: [], none: true }; form.off = new Set(); refreshForm(); });
  combo('to', (p) => { form.to = p; refreshForm(); });
  combo('via', (p) => { form.via = p; refreshForm(); });
  refreshForm();
  refreshAccount();
}
init();
