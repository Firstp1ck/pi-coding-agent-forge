import { EventEmitter } from "node:events";
import { watch as watchDirectory } from "node:fs";
import path from "node:path";

const poolsByWatch = new WeakMap();

function canonicalRoot(value) {
  const root = String(value || "").trim();
  return root ? path.resolve(root) : "";
}

function normalizeWatchOptions(options) {
  if (typeof options === "function" || options === null || options === undefined) {
    return { recursive: false, persistent: true };
  }
  if (typeof options === "string") {
    return { encoding: options, recursive: false, persistent: true };
  }
  return {
    ...options,
    recursive: Boolean(options.recursive),
    persistent: options.persistent !== false,
  };
}

function entryKey(root, options) {
  return `${root}\0${options.recursive ? 1 : 0}\0${options.persistent ? 1 : 0}`;
}

/**
 * Create a refcounted pool of underlying `fs.watch` handles keyed by canonical
 * root and watch flags (`recursive`, `persistent`). Each subscriber receives an
 * independent handle whose `close()` releases only its own subscription; the
 * underlying OS watcher closes when the last subscriber disconnects or on error.
 */
export function createSharedDirectoryWatcherPool(watchImpl = watchDirectory) {
  if (typeof watchImpl !== "function") {
    throw new TypeError("watch implementation must be a function");
  }
  const entries = new Map();

  function releaseEntry(entry) {
    if (entries.get(entry.key) === entry) entries.delete(entry.key);
    try {
      entry.watcher?.close?.();
    } catch {
      // The underlying watcher may already be closed after an error.
    }
  }

  function watch(rootValue, optionsOrListener, maybeListener) {
    const listener = typeof optionsOrListener === "function" ? optionsOrListener : maybeListener;
    const options = normalizeWatchOptions(typeof optionsOrListener === "function" ? undefined : optionsOrListener);
    const root = canonicalRoot(rootValue);
    if (!root) throw new Error("Directory watch root is required");
    const key = entryKey(root, options);

    let entry = entries.get(key);
    if (!entry) {
      entry = { key, root, watcher: null, subscribers: new Set() };
      entries.set(key, entry);
      try {
        entry.watcher = watchImpl(root, options, (eventType, filename) => {
          for (const subscriber of [...entry.subscribers]) {
            if (subscriber.closed || typeof subscriber.listener !== "function") continue;
            try {
              subscriber.listener(eventType, filename);
            } catch {
              // One subscriber's callback error must not starve sibling subscribers.
            }
          }
        });
        entry.watcher?.on?.("error", (error) => {
          if (entries.get(key) !== entry) return;
          releaseEntry(entry);
          const active = [...entry.subscribers];
          entry.subscribers.clear();
          for (const subscriber of active) {
            if (subscriber.closed) continue;
            subscriber.closed = true;
            if (subscriber.handle.listenerCount("error") > 0) {
              try {
                subscriber.handle.emit("error", error);
              } catch {
                // Keep error fan-out isolated per subscriber.
              }
            }
          }
        });
        entry.watcher?.on?.("close", () => {
          if (entries.get(key) !== entry) return;
          entries.delete(key);
          const active = [...entry.subscribers];
          entry.subscribers.clear();
          for (const subscriber of active) {
            if (subscriber.closed) continue;
            subscriber.closed = true;
            try {
              subscriber.handle.emit("close");
            } catch {
              // Keep close fan-out isolated per subscriber.
            }
          }
        });
      } catch (error) {
        entries.delete(key);
        throw error;
      }
    }

    const handle = new EventEmitter();
    const subscriber = { handle, listener, closed: false };
    entry.subscribers.add(subscriber);
    handle.close = () => {
      if (subscriber.closed) return;
      subscriber.closed = true;
      entry.subscribers.delete(subscriber);
      if (entries.get(key) === entry && entry.subscribers.size === 0) {
        releaseEntry(entry);
      }
    };
    return handle;
  }

  function closeAll() {
    for (const entry of [...entries.values()]) {
      for (const subscriber of entry.subscribers) subscriber.closed = true;
      entry.subscribers.clear();
      releaseEntry(entry);
    }
  }

  return {
    watch,
    closeAll,
    watchedRootCount: () => entries.size,
    subscriberCount: (rootValue, options = { recursive: true, persistent: false }) => {
      const root = canonicalRoot(rootValue);
      if (!root) return 0;
      const normalized = normalizeWatchOptions(options);
      return entries.get(entryKey(root, normalized))?.subscribers.size || 0;
    },
  };
}

/**
 * Return the shared directory-watcher pool associated with a given `watch`
 * implementation. Production callers sharing `node:fs`'s `watch` share one OS
 * handle per canonical root, while tests injecting distinct `watch` stubs stay
 * isolated automatically.
 */
export function sharedDirectoryWatcherPool(watchImpl = watchDirectory) {
  if (typeof watchImpl !== "function") {
    throw new TypeError("watch implementation must be a function");
  }
  let pool = poolsByWatch.get(watchImpl);
  if (!pool) {
    pool = createSharedDirectoryWatcherPool(watchImpl);
    poolsByWatch.set(watchImpl, pool);
  }
  return pool;
}
