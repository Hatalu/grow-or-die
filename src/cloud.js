// Keeps one copy of the settings in a secret gist on the streamer's own GitHub, so every device shares it.
const API = 'https://api.github.com/gists', FILE = 'grow-or-die.json';

/** a and b are { values, at }, where at holds the time each value was last changed. Each value keeps its newest version. */
export function merge(a, b) {
  const out = { values: { ...a.values }, at: { ...a.at } };
  for (const k in b.at) if (b.at[k] > (a.at[k] ?? 0)) { out.values[k] = b.values[k]; out.at[k] = b.at[k]; }
  return out;
}
const newer = (a, b) => Object.keys(a.at).some((k) => a.at[k] > (b.at[k] ?? 0));

async function call(token, path = '', method = 'GET', data) {
  const r = await fetch(API + path, {
    method, cache: 'no-store', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    body: data && JSON.stringify({ description: 'Grow or Die settings', public: false, files: { [FILE]: { content: JSON.stringify(data) } } }),
  });
  if (!r.ok) throw Object.assign(new Error(`GitHub ${r.status}`), { status: r.status });
  return r.json();
}

/** Brings this device and the shared copy together. Returns the merged settings. */
export async function syncSettings(token, mine) {
  // shortcut: looks through the newest 100 gists, enough unless the streamer keeps more than that.
  const found = (await call(token, '?per_page=100')).filter((g) => g.files[FILE]).sort((a, b) => (a.created_at < b.created_at ? -1 : 1))[0];
  if (!found) {
    await call(token, '', 'POST', mine);
    return mine;
  }
  const theirs = JSON.parse((await call(token, `/${found.id}`)).files[FILE].content), both = merge(theirs, mine);
  if (newer(both, theirs)) await call(token, `/${found.id}`, 'PATCH', both);
  return both;
}
