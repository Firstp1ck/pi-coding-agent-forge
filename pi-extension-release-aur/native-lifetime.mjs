// A command answer belongs to the session and operation that opened it.
export function createReleaseLifetime() {
  let controller = new AbortController();
  return {
    get signal() { return controller.signal; },
    invalidate() {
      controller.abort();
      controller = new AbortController();
    },
    async answer(signal, run) {
      signal.throwIfAborted();
      const answer = await run();
      signal.throwIfAborted();
      return answer;
    },
  };
}
