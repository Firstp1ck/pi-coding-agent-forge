/**
 * Browser-safe API timeout, signal composition, and bounded body-read helpers.
 *
 * GET/HEAD requests receive a finite default deadline covering both response
 * headers and body consumption so stalled endpoints cannot poison in-flight
 * deduplication or foreground reconciliation. Mutations stay on separate
 * timeout semantics (no default GET deadline and never auto-retried).
 */

export const DEFAULT_GET_API_TIMEOUT_MS = 15_000;
export const HEALTH_PROBE_TIMEOUT_MS = 5_000;

/**
 * Resolve the effective timeout in milliseconds for an API request.
 *
 * - An explicit `timeoutMs` of `0`, `null`, or `false` disables the local timer.
 * - A positive finite `timeoutMs` overrides the default for any HTTP method.
 * - When `timeoutMs` is omitted, GET and HEAD default to `defaultGetTimeoutMs`
 *   while mutating methods default to `0` (unbounded unless caller specifies
 *   `timeoutMs` or `signal`).
 */
export function resolveApiTimeoutMs({
  method = "GET",
  timeoutMs,
  defaultGetTimeoutMs = DEFAULT_GET_API_TIMEOUT_MS,
} = {}) {
  if (timeoutMs === 0 || timeoutMs === null || timeoutMs === false) return 0;
  if (timeoutMs !== undefined) {
    const parsed = Number(timeoutMs);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  const normalizedMethod = String(method || "GET").toUpperCase();
  if (normalizedMethod === "GET" || normalizedMethod === "HEAD") {
    const parsedDefault = Number(defaultGetTimeoutMs);
    return Number.isFinite(parsedDefault) && parsedDefault > 0 ? parsedDefault : 0;
  }
  return 0;
}

/**
 * Create a structured timeout error recognized by `isApiTimeoutError`.
 */
export function createApiTimeoutError(timeoutMs = DEFAULT_GET_API_TIMEOUT_MS, message = "") {
  const numericMs = Number(timeoutMs);
  const effectiveMs = Number.isFinite(numericMs) && numericMs > 0 ? numericMs : 0;
  const seconds = Math.round((effectiveMs / 1000) * 10) / 10;
  const text = message || (effectiveMs > 0 ? `Request timed out after ${seconds}s` : "Request timed out");
  const error = new Error(text);
  error.name = "TimeoutError";
  error.code = "API_TIMEOUT";
  error.isTimeout = true;
  error.timeoutMs = effectiveMs;
  return error;
}

/**
 * Return true when an error represents an API request or body-read timeout.
 */
export function isApiTimeoutError(error) {
  if (!error || typeof error !== "object") return false;
  return error.isTimeout === true
    || error.code === "API_TIMEOUT"
    || error.name === "TimeoutError";
}

/**
 * Return true when an error represents an explicit abort (distinct from timeout).
 */
export function isAbortError(error) {
  if (!error || typeof error !== "object") return false;
  if (isApiTimeoutError(error)) return false;
  return error.name === "AbortError" || error.code === "ABORT_ERR";
}

function normalizeAbortReason(reason) {
  if (reason instanceof Error) return reason;
  if (reason && typeof reason === "object" && typeof reason.name === "string") return reason;
  const error = new Error(typeof reason === "string" && reason.trim() ? reason : "The operation was aborted.");
  error.name = "AbortError";
  return error;
}

/**
 * Compose an optional finite deadline with an optional caller `AbortSignal`.
 *
 * Callers MUST invoke `cleanup()` in a `finally` block after BOTH response
 * headers and body consumption settle so timers and abort listeners never leak.
 */
export function createBoundedFetchSignal({
  timeoutMs = 0,
  signal,
  setTimeout: setTimeoutImpl = globalThis.setTimeout,
  clearTimeout: clearTimeoutImpl = globalThis.clearTimeout,
} = {}) {
  const numericMs = Number(timeoutMs);
  const effectiveTimeoutMs = Number.isFinite(numericMs) && numericMs > 0 ? numericMs : 0;

  if (effectiveTimeoutMs <= 0) {
    return {
      signal: signal || undefined,
      timeoutMs: 0,
      didTimeout: () => false,
      didCallerAbort: () => Boolean(signal?.aborted),
      timeoutError: () => null,
      cleanup: () => {},
    };
  }

  const controller = new AbortController();
  let timedOut = false;
  let callerAborted = false;
  let timeoutErr = null;
  let timer = null;
  let cleanedUp = false;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeoutImpl(timer);
      timer = null;
    }
  };

  if (signal?.aborted) {
    callerAborted = true;
    controller.abort(signal.reason);
    return {
      signal: controller.signal,
      timeoutMs: effectiveTimeoutMs,
      didTimeout: () => false,
      didCallerAbort: () => true,
      timeoutError: () => null,
      cleanup: () => {},
    };
  }

  const onCallerAbort = () => {
    if (cleanedUp || controller.signal.aborted) return;
    callerAborted = true;
    clearTimer();
    controller.abort(signal.reason);
  };

  if (signal && typeof signal.addEventListener === "function") {
    signal.addEventListener("abort", onCallerAbort, { once: true });
  }

  timer = setTimeoutImpl(() => {
    timer = null;
    if (cleanedUp || controller.signal.aborted) return;
    timedOut = true;
    timeoutErr = createApiTimeoutError(effectiveTimeoutMs);
    controller.abort(timeoutErr);
  }, effectiveTimeoutMs);

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    clearTimer();
    if (signal && typeof signal.removeEventListener === "function") {
      signal.removeEventListener("abort", onCallerAbort);
    }
  };

  return {
    signal: controller.signal,
    timeoutMs: effectiveTimeoutMs,
    didTimeout: () => timedOut,
    didCallerAbort: () => callerAborted,
    timeoutError: () => timeoutErr,
    cleanup,
  };
}

function cancelUnlockedResponseBody(response) {
  try {
    const body = response?.body;
    if (body && typeof body.cancel === "function" && !body.locked) {
      Promise.resolve(body.cancel()).catch(() => {});
    }
  } catch {
    // Ignore body cancellation errors when the stream is already locked or closed.
  }
}

/**
 * Parse a Fetch Response's JSON body while honoring an active abort/timeout
 * signal. Unlike `response.json().catch(() => ({}))`, timeouts and aborts that
 * fire during body consumption escape as rejections instead of resolving `{}`.
 * Non-JSON or empty bodies (e.g. HTTP 204 or plain-text error pages) still
 * return `{}` once body reading finishes normally.
 */
export async function readJsonBodyWithDeadline(response, {
  signal,
  didTimeout,
  timeoutMs = 0,
  timeoutError,
} = {}) {
  const buildAbortFailure = () => {
    if (didTimeout?.()) {
      return timeoutError?.() || createApiTimeoutError(timeoutMs);
    }
    return normalizeAbortReason(signal?.reason);
  };

  if (signal?.aborted) {
    cancelUnlockedResponseBody(response);
    throw buildAbortFailure();
  }

  let bodyPromise;
  try {
    bodyPromise = Promise.resolve(response.json());
  } catch (error) {
    bodyPromise = Promise.reject(error);
  }

  if (!signal || typeof signal.addEventListener !== "function") {
    try {
      return await bodyPromise;
    } catch (error) {
      if (didTimeout?.()) throw timeoutError?.() || createApiTimeoutError(timeoutMs);
      if (isApiTimeoutError(error) || isAbortError(error)) throw error;
      return {};
    }
  }

  // Prevent unhandled rejection noise when the abort race settles before bodyPromise rejects.
  bodyPromise.catch(() => {});

  let onAbort = null;
  const abortPromise = new Promise((_, reject) => {
    onAbort = () => {
      cancelUnlockedResponseBody(response);
      reject(buildAbortFailure());
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

  try {
    return await Promise.race([bodyPromise, abortPromise]);
  } catch (error) {
    if (didTimeout?.()) {
      throw timeoutError?.() || createApiTimeoutError(timeoutMs);
    }
    if (signal.aborted) {
      throw buildAbortFailure();
    }
    if (isApiTimeoutError(error) || isAbortError(error)) {
      throw error;
    }
    return {};
  } finally {
    if (onAbort && typeof signal.removeEventListener === "function") {
      signal.removeEventListener("abort", onAbort);
    }
  }
}
