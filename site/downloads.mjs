const day = 86_400_000;

async function weeklyTotal(name, fetcher) {
  try {
    const response = await fetcher('https://api.npmjs.org/downloads/range/last-week/' + name, {
      signal: AbortSignal.timeout(8_000), redirect: 'error',
    });
    if (!response.ok) {
      await response.body?.cancel();
      return;
    }
    const data = await response.json();
    const start = Date.parse(data.start);
    if (data.package !== name || !Array.isArray(data.downloads) || data.downloads.length !== 7 ||
        !Number.isFinite(start) || data.start !== data.downloads[0].day || data.end !== data.downloads[6].day) return;
    let count = 0;
    for (const [i, row] of data.downloads.entries()) {
      if (row.day !== new Date(start + day * i).toISOString().slice(0, 10) ||
          !Number.isSafeInteger(row.downloads) || row.downloads < 0) return;
      count += row.downloads;
    }
    if (Number.isSafeInteger(count)) return {start, count};
  } catch {
    // An unavailable package must not hide the rest of the catalog.
    return;
  }
}

export async function downloadRanking(entries, fetcher) {
  const weeks = new Map();
  const names = entries.map(e => e.name).filter(name => name !== '@firstpick/pi-utils');
  for (let i = 0; i < names.length; i += 4) {
    await Promise.all(names.slice(i, i + 4).map(async name => {
      const result = await weeklyTotal(name, fetcher);
      if (!result) return;
      if (!weeks.has(result.start)) weeks.set(result.start, new Map());
      weeks.get(result.start).set(name, result.count);
    }));
  }
  // npm caches packages separately. Compare the best covered week, preferring the latest on ties.
  const [start, counts] = [...weeks].sort(([a, left], [b, right]) => right.size - left.size || b - a)[0] ?? [];
  if (!counts) return null;
  const date = value => new Date(value).toLocaleDateString('en-GB', {timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric'});
  return {range: date(start) + ' – ' + date(start + 6 * day), counts};
}
