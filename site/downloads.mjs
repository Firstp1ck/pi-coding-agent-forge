// The registry includes scoped packages in search, while the downloads API
// requires a separate request per scoped package and can throttle a full build.
export async function registrySnapshot(fetcher, warn = console.warn) {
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
    const {time, objects} = await response.json();
    const observed = new Date(time);
    if (typeof time !== 'string' || !Number.isFinite(observed.getTime()) || !Array.isArray(objects)) {
      warn('npm weekly downloads unavailable: ' + failure);
      return null;
    }
    return {observed, objects};
  } catch (error) {
    warn('npm weekly downloads unavailable: ' + (error?.name === 'TimeoutError' ? 'timeout' : failure));
    return null;
  }
}

export function downloadRanking(entries, {observed, objects}, warn = console.warn) {
  const names = new Set(entries.map(e => e.name));
  names.delete('@firstpick/pi-utils');
  const counts = new Map();
  const metadata = new Map();
  for (const row of objects) {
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
    warn(`npm weekly downloads: ${counts.size}/${names.size} valid catalog totals in ${objects.length} search results`);
  }
  if (counts.size === 0) return null;
  const date = observed.toLocaleDateString('en-GB', {timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric'});
  return {date, counts, metadata};
}

// A registry row with a stable version proves a release. A missing row proves
// nothing, since search can lag or omit packages. Ignore 0.0.0 placeholders.
export function publishedVersions(names, snapshot) {
  const versions = new Map();
  for (const row of snapshot?.objects ?? []) {
    const {name, version} = row?.package ?? {};
    if (names.includes(name) && /^\d+\.\d+\.\d+$/.test(version) && version !== '0.0.0') versions.set(name, version);
  }
  return versions;
}

export async function skillsDownload(fetcher) {
  try {
    const response = await fetcher('https://api.github.com/repos/Firstp1ck/pi-coding-agent-forge/releases?per_page=100', {
      signal: AbortSignal.timeout(12_000), redirect: 'error',
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('HTTP ' + response.status);
    }
    for (const release of await response.json()) {
      if (release.draft || release.prerelease || !/^\d{4}\.\d{2}\.\d{2}\.\d+$/.test(release.tag_name)) continue;
      const files = new Set(release.assets.filter(a => a.state === 'uploaded').map(a => a.name));
      for (const file of files) {
        const match = /^firstpick-agent-skills-(\d+\.\d+\.\d+)\.zip$/.exec(file);
        if (match && files.has(file + '.sha256')) return {tag: release.tag_name, version: match[1], file};
      }
    }
  } catch (error) {
    console.warn('Skills download lookup failed. Linking to GitHub Releases.', error.message);
  }
}
