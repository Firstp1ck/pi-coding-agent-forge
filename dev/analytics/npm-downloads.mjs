import { setTimeout as delay } from 'node:timers/promises';

// Scoped npm packages need separate requests. Use one queue for the run,
// including retries, so a throttled batch cannot start four independent retries.
export function pacedNpmFetch(fetcher = fetch, wait = delay) {
  const deadline = Date.now() + 510_000;
  let queue = Promise.resolve();
  let cooldowns = 0;
  let stopped = false;
  async function request(url) {
    for (;;) {
      if (stopped || Date.now() >= deadline) {
        stopped = true;
        throw new Error('npm request budget exhausted');
      }
      const response = await fetcher(url, { signal: AbortSignal.timeout(8_000), redirect: 'error' });
      if (response.status !== 429) return response;
      const retry = response.headers.get('retry-after');
      const seconds = !retry ? 30 : /^\d+$/.test(retry) ? Number(retry) : (Date.parse(retry) - Date.now()) / 1000;
      if (++cooldowns > 3 || !Number.isFinite(seconds) || seconds > 90 || Date.now() + seconds * 1000 > deadline) {
        stopped = true;
        return response;
      }
      await response.body?.cancel();
      await wait(Math.max(1, seconds) * 1000);
    }
  }
  return url => {
    const response = queue.then(() => request(url));
    const pause = () => stopped ? undefined : wait(3200);
    queue = response.then(pause, pause);
    return response;
  };
}
