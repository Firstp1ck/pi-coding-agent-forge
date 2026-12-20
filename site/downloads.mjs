// The registry includes scoped packages in search, while the downloads API
// requires a separate request per scoped package and can throttle a full build.
export async function downloadRanking(entries, fetcher, warn = console.warn) {
  const names = new Set(entries.map(e => e.name));
  names.delete('@firstpick/pi-utils');
  const counts = new Map();
  const metadata = new Map();
  let failure = 'network error';
  try {
    const response = await fetcher('https://registry.npmjs.org/-/v1/search?text=%40firstpick&size=250', {
      signal: AbortSignal.timeout(12_000), redirect: 'error',
    });
    if (!response.ok) {
      await response.body?.cancel();
      warn('npm weekly downloads unavailable: HTTP ' + response.status);
      return null;
    }
    failure = 'invalid registry response';
    const data = await response.json();
    const observed = new Date(data.time);
    if (typeof data.time !== 'string' || !Number.isFinite(observed.getTime()) || !Array.isArray(data.objects)) {
      warn('npm weekly downloads unavailable: ' + failure);
      return null;
    }
    for (const row of data.objects) {
      const name = row?.package?.name;
      if (!names.has(name)) continue;
      const {weekly, monthly} = row.downloads ?? {};
      if (Number.isSafeInteger(weekly) && weekly >= 0) counts.set(name, weekly);
      const publisher = row.package.publisher?.username;
      const published = row.package.date;
      const age = typeof published === 'string' ? observed - Date.parse(published) : NaN;
      metadata.set(name, {
        publisher: typeof publisher === 'string' ? publisher : undefined,
        monthly: Number.isSafeInteger(monthly) && monthly >= 0 ? monthly : undefined,
        release: age >= 0 ? {date: new Date(published).toISOString().slice(0, 10), days: Math.floor(age / 86_400_000)} : undefined,
      });
    }
    if (counts.size < names.size) {
      warn(`npm weekly downloads: ${counts.size}/${names.size} valid catalog totals in ${data.objects.length} search results`);
    }
    if (counts.size === 0) return null;
    const date = observed.toLocaleDateString('en-GB', {timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric'});
    return {date, counts, metadata};
  } catch (error) {
    warn('npm weekly downloads unavailable: ' + (error?.name === 'TimeoutError' ? 'timeout' : failure));
    return null;
  }
}
