// Talks to the Worker and keeps recent answers, so repeating a search is free.
const KEEP = 3 * 3600e3, PREFIX = 'fares:';

function read(key) {
  try {
    const v = JSON.parse(localStorage.getItem(PREFIX + key));
    return v && Date.now() - v.at < KEEP ? v.data : null;
  } catch { return null; }
}
function write(key, data) {
  const save = () => localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), data }));
  try { save(); } catch {
    try { clearFares(); save(); } catch { /* storage is off or full: carry on without it */ }
  }
}
export function clearFares() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k); } catch { /* storage is off */ }
}
export const passcode = {
  get: () => { try { return localStorage.getItem('passcode') ?? ''; } catch { return ''; } },
  set: (v) => { try { localStorage.setItem('passcode', v); } catch { /* storage is off */ } },
};
const pathOf = (name, q) => `/api/${name}?q=${encodeURIComponent(JSON.stringify(q))}`;
export const isSaved = (name, q) => !!read(pathOf(name, q));

export async function api(name, q = {}, { sample = false, fresh = false } = {}) {
  const key = pathOf(name, q);
  if (!sample && !fresh && name !== 'account') { const hit = read(key); if (hit) return hit; }
  const path = pathOf(name, fresh ? { ...q, fresh: true } : q) + (sample ? '&sample=1' : '');
  let res, data;
  try {
    res = await fetch(path, { headers: { 'x-passcode': encodeURIComponent(passcode.get()) } });
    data = await res.json();
  } catch {
    throw Object.assign(new Error('Could not reach the flight search. Check your connection and try again.'), { code: 'network' });
  }
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'Something went wrong.'), { code: data.code });
  if (!sample && name !== 'account') write(key, data);
  return data;
}

/** Run jobs a few at a time; resolves to [{ok, value|error}] in order. */
export async function pool(jobs, size = 4) {
  const out = new Array(jobs.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, jobs.length) }, async () => {
    while (i < jobs.length) {
      const n = i++;
      try { out[n] = { ok: true, value: await jobs[n]() }; } catch (error) { out[n] = { ok: false, error }; }
    }
  }));
  return out;
}
