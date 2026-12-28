// Flight times arrive as local wall-clock strings, "2027-05-12 06:05". They are
// kept that way: comparing two is only meaningful at the same airport.
export const DAY = 1440;

export function mins(stamp) {
  const [d, t = '00:00'] = stamp.split(' ');
  const [y, m, day] = d.split('-').map(Number);
  const [h, min] = t.split(':').map(Number);
  return Date.UTC(y, m - 1, day, h, min) / 60000;
}
export const dateOf = (stamp) => stamp.slice(0, 10);
export const minuteOfDay = (stamp) => ((mins(stamp) % DAY) + DAY) % DAY;
export const dayDiff = (a, b) => Math.round((mins(dateOf(b)) - mins(dateOf(a))) / DAY);
export function addDays(date, n) {
  const d = new Date(mins(date) * 60000 + n * 864e5);
  return d.toISOString().slice(0, 10);
}
export function dateRange(start, end) {
  const out = [];
  for (let i = 0, n = dayDiff(start, end); i <= n; i++) out.push(addDays(start, i));
  return out;
}
export function today() {
  const n = new Date();
  return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export function clock(minute) {
  const m = ((Math.round(minute) % DAY) + DAY) % DAY;
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
export const clockOf = (stamp) => clock(minuteOfDay(stamp));
export function duration(m) {
  const h = Math.floor(m / 60), r = Math.round(m % 60);
  return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`;
}
export function niceDate(date, opts = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return new Date(mins(date) * 60000).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
}
