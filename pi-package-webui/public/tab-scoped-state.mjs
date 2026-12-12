/**
 * Unified registry for tab-scoped browser state collections and disposers.
 * Per-entry errors during retirement are isolated so one failure never skips
 * remaining entries; pass `{ onError }` to handle them without rethrowing.
 */
export function createTabScopedRegistry({ onError } = {}) {
  const entries = [];
  const seenLiveTabIds = new Set();
  const toIdSet = (ids) => {
    const out = new Set();
    for (const id of ids) if (typeof id === "string" && id) out.add(id);
    return out;
  };
  const flushErrors = (errors, tabId) => {
    if (!errors.length) return;
    if (typeof onError === "function") return errors.forEach((err) => onError(err, tabId));
    if (errors.length === 1) throw errors[0];
    throw new AggregateError(errors, `Tab-scoped retirement failed for ${errors.length} entries`);
  };
  function register(target, options = {}) {
    if (typeof target === "function") {
      entries.push({ target, kind: "disposer" });
      return target;
    }
    if (!target || typeof target !== "object") {
      throw new TypeError("Tab-scoped target must be a Map, Set, collection/disposer object, or function");
    }
    const isCollection = target instanceof Map || target instanceof Set
      || (typeof target.delete === "function" && (typeof target.keys === "function" || typeof target.forEach === "function"));
    const isCustom = typeof target.retire === "function" || typeof target.retireMissing === "function";
    if (!isCollection && !isCustom) {
      throw new TypeError("Tab-scoped target must implement delete()+keys()/forEach(), retire(), retireMissing(), or be a function");
    }
    const disposeValue = typeof options?.disposeValue === "function" ? options.disposeValue : null;
    const onDelete = typeof options?.onDelete === "function" ? options.onDelete : null;
    if (!disposeValue && !onDelete && entries.some((entry) => entry.target === target)) return target;
    entries.push({ target, kind: isCustom ? "custom" : "collection", disposeValue, onDelete });
    return target;
  }
  function registerTimers(map, clearTimer = globalThis.clearTimeout) {
    if (!map || typeof map.get !== "function" || typeof map.delete !== "function" || typeof map.keys !== "function") {
      throw new TypeError("Tab-scoped timer target must be a Map-like object with get(), delete(), and keys()");
    }
    return register(map, { disposeValue: (timer) => { if (timer !== undefined && timer !== null) clearTimer(timer); } });
  }
  function retireEntry(entry, tabId, liveSet, inBulk) {
    const { target, kind, disposeValue, onDelete } = entry;
    if (kind === "disposer") return target(tabId, liveSet);
    if (kind === "custom") {
      if (!(inBulk && typeof target.retireMissing === "function") && typeof target.retire === "function") target.retire(tabId, liveSet);
      return;
    }
    const hasValue = typeof target.get === "function" && typeof target.has === "function" && target.has(tabId);
    const value = hasValue ? target.get(tabId) : undefined;
    const deleted = target.delete(tabId);
    if (disposeValue && hasValue) disposeValue(value, tabId);
    if (onDelete && deleted) onDelete(tabId, value);
  }
  const runAll = (tabId, liveSet, inBulk, errors) => {
    for (const entry of entries) {
      try { retireEntry(entry, tabId, liveSet, inBulk); } catch (error) { errors.push(error); }
    }
  };
  function retire(tabId, liveTabIds) {
    if (typeof tabId !== "string" || !tabId) return false;
    seenLiveTabIds.delete(tabId);
    const errors = [];
    runAll(tabId, liveTabIds ? toIdSet(liveTabIds) : undefined, false, errors);
    flushErrors(errors, tabId);
    return true;
  }
  function retireMissing(liveTabIds, knownTabIds) {
    const liveSet = toIdSet(liveTabIds ?? []);
    const candidates = new Set(seenLiveTabIds);
    if (knownTabIds) for (const id of toIdSet(knownTabIds)) candidates.add(id);
    for (const { target, kind } of entries) {
      if (kind === "disposer") continue;
      if (typeof target.keys === "function") for (const key of target.keys()) { if (typeof key === "string" && key) candidates.add(key); }
      else if (typeof target.forEach === "function") target.forEach((val, key) => { const id = key ?? val; if (typeof id === "string" && id) candidates.add(id); });
    }
    const retired = [];
    const errors = [];
    for (const tabId of candidates) {
      if (liveSet.has(tabId)) continue;
      retired.push(tabId);
      seenLiveTabIds.delete(tabId);
      runAll(tabId, liveSet, true, errors);
    }
    for (const { target, kind } of entries) {
      if (kind === "custom" && typeof target.retireMissing === "function") {
        try { target.retireMissing(liveSet); } catch (error) { errors.push(error); }
      }
    }
    for (const id of liveSet) seenLiveTabIds.add(id);
    flushErrors(errors, null);
    return retired;
  }
  const registeredCount = () => entries.length;
  return { register, registerTimers, retire, retireMissing, size: registeredCount, registeredCount };
}
