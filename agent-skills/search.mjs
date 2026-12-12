const [query, limit = '5'] = process.argv.slice(2);
const key = process.env.BRAVE_SEARCH_API_KEY;
if (!query?.trim() || !/^(?:[1-9]|1[0-9]|20)$/.test(limit)) {
  console.error('Usage: node search.mjs "query" [1-20]');
  process.exitCode = 1;
} else if (!key) {
  console.error('Set BRAVE_SEARCH_API_KEY in the environment first.');
  process.exitCode = 1;
} else {
  const url = new URL('https://api.search.brave.com/res/v1/web/search');
  url.searchParams.set('q', query);
  url.searchParams.set('count', limit);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'X-Subscription-Token': key },
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      console.error('Brave Search HTTP error', response.status);
      process.exitCode = 1;
    } else {
      const data = await response.json();
      const results = data.web?.results ?? [];
      console.log(JSON.stringify(results.slice(0, Number(limit)).map(({ title, url, description }) =>
        ({ title, url, description }))));
    }
  } catch {
    console.error('Brave Search failed. Check connectivity and response format.');
    process.exitCode = 1;
  }
}
