/**
 * Browser-local sidebar organization keyed by stable conversation identity.
 *
 * The v1 shelf record (`pi-webui-session-shelves-v1`) stays unchanged so an
 * older client can still read it. Everything that must survive tab ID changes,
 * first saves and server restarts lives in this separate record instead.
 */
export const SESSION_ORGANIZATION_STORAGE_KEY = "pi-webui-session-organization-v1";
export const SESSION_ORGANIZATION_LIMITS = Object.freeze({ entries: 20_000, title: 200, id: 512, path: 4096, serialized: 12 * 1024 * 1024 });

const PLACES = ["top", "settled"];

function validString(value, max) {
  return typeof value === "string" && value.length > 0 && value.length <= max && !value.includes("\u0000");
}

function validSerial(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

const WINDOWS_PATH = /^[a-z]:[\\/]|^\\\\/i;

function windowsPathKey(value) {
  const replaced = value.replace(/\//g, "\\");
  const normalized = replaced.startsWith("\\\\")
    ? `\\\\${replaced.slice(2).replace(/\\+/g, "\\")}`
    : replaced.replace(/\\+/g, "\\");
  return normalized.toLowerCase();
}

/** Drive-letter paths are case-insensitive and accept either separator. */
export function sameSessionPath(left, right) {
  if (!left || !right) return false;
  if (left === right) return true;
  if (!WINDOWS_PATH.test(left) || !WINDOWS_PATH.test(right)) return false;
  return windowsPathKey(left) === windowsPathKey(right);
}

/** Equal for every pair of paths `sameSessionPath` accepts. */
export function sessionPathKey(value) {
  if (typeof value !== "string" || !value) return "";
  return WINDOWS_PATH.test(value) ? windowsPathKey(value) : value;
}

function normalizeRef(ref) {
  if (!ref || typeof ref !== "object") return null;
  const result = {};
  if (validString(ref.draftId, SESSION_ORGANIZATION_LIMITS.id)) {
    result.draftId = ref.draftId;
    return result;
  }
  if (validString(ref.sessionId, SESSION_ORGANIZATION_LIMITS.id)) result.sessionId = ref.sessionId;
  if (validString(ref.path, SESSION_ORGANIZATION_LIMITS.path)) result.path = ref.path;
  if (validString(ref.tabId, SESSION_ORGANIZATION_LIMITS.id) && validString(ref.boot, SESSION_ORGANIZATION_LIMITS.id)) {
    result.tabId = ref.tabId;
    result.boot = ref.boot;
  }
  return Object.keys(result).length ? result : null;
}

/**
 * Two references name the same conversation when their session IDs agree and
 * their saved paths do not contradict each other. Without a session ID, a saved
 * path or a boot-scoped tab ID identifies it. Drafts match only by draft ID.
 */
export function sessionRefsMatch(entry, ref) {
  if (!entry || !ref) return false;
  if (entry.draftId || ref.draftId) return Boolean(entry.draftId) && entry.draftId === ref.draftId;
  if (entry.sessionId && ref.sessionId) {
    return entry.sessionId === ref.sessionId && (!entry.path || !ref.path || sameSessionPath(entry.path, ref.path));
  }
  if (entry.path && ref.path) return sameSessionPath(entry.path, ref.path);
  if (entry.tabId && ref.tabId) return entry.tabId === ref.tabId && entry.boot === ref.boot;
  return false;
}

/**
 * Lookup keys for every field `sessionRefsMatch` can match on. Two references
 * that match always share at least one key, so a bucket lookup never misses a
 * match. It may return extra candidates, which `sessionRefsMatch` then rejects.
 */
function identityKeys(ref) {
  if (ref.draftId) return [`d\u0000${ref.draftId}`];
  const keys = [];
  if (ref.sessionId) keys.push(`s\u0000${ref.sessionId}`);
  if (ref.path) keys.push(`p\u0000${sessionPathKey(ref.path)}`);
  if (ref.tabId) keys.push(`t\u0000${ref.tabId}\u0000${ref.boot}`);
  return keys;
}

/**
 * A transient index for one pass over many references, so a redraw does not
 * compare every row with every remembered entry. `find` returns the earliest
 * added item that matches, the same one a linear `findIndex` would return.
 * Call `add` again after an item learns new identity fields: stale keys only
 * yield candidates that `sessionRefsMatch` checks against the current fields.
 */
export function createRefIndex(items = []) {
  const buckets = new Map();
  const order = new Map();
  const index = {
    add(item) {
      if (!order.has(item)) order.set(item, order.size);
      for (const key of identityKeys(item)) {
        let bucket = buckets.get(key);
        if (!bucket) buckets.set(key, bucket = new Set());
        bucket.add(item);
      }
    },
    find(ref) {
      let found = null;
      let position = Infinity;
      for (const key of identityKeys(ref)) {
        for (const item of buckets.get(key) || []) {
          const itemPosition = order.get(item);
          if (itemPosition < position && sessionRefsMatch(item, ref)) {
            found = item;
            position = itemPosition;
          }
        }
      }
      return found;
    },
    findAll(ref) {
      const matched = new Set();
      for (const key of identityKeys(ref)) {
        for (const item of buckets.get(key) || []) {
          if (!matched.has(item) && sessionRefsMatch(item, ref)) matched.add(item);
        }
      }
      return [...matched].sort((left, right) => order.get(left) - order.get(right));
    },
  };
  for (const item of items) index.add(item);
  return index;
}

function defaultTabPath(tab) {
  if (!tab || typeof tab !== "object") return "";
  if (tab.organizationTarget?.kind === "saved" && typeof tab.organizationTarget.path === "string" && tab.organizationTarget.path) {
    return tab.organizationTarget.path;
  }
  return tab.historyPath || tab.sessionFile || "";
}

function defaultTabSessionId(tab) {
  if (!tab || typeof tab !== "object") return "";
  if (tab.organizationTarget?.kind === "saved" && typeof tab.organizationTarget.sessionId === "string" && tab.organizationTarget.sessionId) {
    return tab.organizationTarget.sessionId;
  }
  return typeof tab.sessionId === "string" ? tab.sessionId : "";
}

/**
 * Indexes saved history rows by normalized path and session ID alongside live
 * tabs so sidebar lookups stay O(1) per row without hiding colliding IDs or
 * allowing ambiguous destructive actions.
 */
export function createSessionCatalogIndex({
  savedSessions = [],
  tabs = [],
  getTabPath = defaultTabPath,
  getTabSessionId = defaultTabSessionId,
} = {}) {
  const savedList = Array.isArray(savedSessions) ? savedSessions : [];
  const tabList = Array.isArray(tabs) ? tabs : [];
  const savedByPath = new Map();
  const savedById = new Map();
  const tabsByPath = new Map();
  const pathlessTabsById = new Map();
  const tabOrder = new Map();

  for (const session of savedList) {
    if (!session || typeof session !== "object") continue;
    const key = sessionPathKey(session.path);
    if (key) {
      let bucket = savedByPath.get(key);
      if (!bucket) savedByPath.set(key, bucket = []);
      bucket.push(session);
    }
    const id = typeof session.id === "string" ? session.id : "";
    if (id) {
      let bucket = savedById.get(id);
      if (!bucket) savedById.set(id, bucket = []);
      bucket.push(session);
    }
  }

  for (let i = 0; i < tabList.length; i += 1) {
    const tab = tabList[i];
    if (!tab || typeof tab !== "object") continue;
    tabOrder.set(tab, i);
    const key = sessionPathKey(getTabPath(tab));
    const id = getTabSessionId(tab);
    if (key) {
      let bucket = tabsByPath.get(key);
      if (!bucket) tabsByPath.set(key, bucket = []);
      bucket.push(tab);
    } else if (id) {
      let bucket = pathlessTabsById.get(id);
      if (!bucket) pathlessTabsById.set(id, bucket = []);
      bucket.push(tab);
    }
  }

  function findSavedByPath(path, sessionId = "") {
    const key = sessionPathKey(path);
    if (!key) return null;
    const candidates = savedByPath.get(key);
    if (!candidates) return null;
    for (const session of candidates) {
      if (sameSessionPath(session.path, path) && (!sessionId || session.id === sessionId)) {
        return session;
      }
    }
    return null;
  }

  function findSavedForTab(tab) {
    const tabPath = getTabPath(tab);
    const tabId = getTabSessionId(tab);
    if (tabPath) {
      if (tabId) return findSavedByPath(tabPath, tabId);
      const candidates = savedByPath.get(sessionPathKey(tabPath)) || [];
      const matched = candidates.filter(session => sameSessionPath(session.path, tabPath));
      if (matched.length === 1) return matched[0];
      if (matched.length > 1) {
        const distinctIds = new Set(matched.map(session => session.id || ""));
        return distinctIds.size === 1 ? matched[0] : null;
      }
      return null;
    }
    if (tabId) {
      const candidates = savedById.get(tabId);
      return candidates?.length === 1 ? candidates[0] : null;
    }
    return null;
  }

  function inspectSessionOwnership(session) {
    const key = sessionPathKey(session?.path);
    const id = typeof session?.id === "string" ? session.id : "";
    const savedAtPath = key ? (savedByPath.get(key) || []) : [];
    const savedWithId = id ? (savedById.get(id) || []) : [];
    const owners = [];
    const ownerSet = new Set();
    let samePathDifferentId = false;

    if (key) {
      for (const tab of tabsByPath.get(key) || []) {
        const tabPath = getTabPath(tab);
        if (!sameSessionPath(tabPath, session.path)) continue;
        const tabId = getTabSessionId(tab);
        if (id && tabId && tabId !== id) {
          samePathDifferentId = true;
          continue;
        }
        if (!ownerSet.has(tab)) {
          ownerSet.add(tab);
          owners.push(tab);
        }
      }
    }

    let collidingIdPathless = false;
    if (id) {
      const pathlessCandidates = pathlessTabsById.get(id) || [];
      if (pathlessCandidates.length > 0) {
        if (savedWithId.length === 1) {
          for (const tab of pathlessCandidates) {
            if (!ownerSet.has(tab)) {
              ownerSet.add(tab);
              owners.push(tab);
            }
          }
          if (owners.length > 1) owners.sort((left, right) => tabOrder.get(left) - tabOrder.get(right));
        } else {
          collidingIdPathless = true;
        }
      }
    }

    const duplicateSavedPath = savedAtPath.length > 1;
    const ambiguityReason = owners.length > 1 ? "multiple-owners"
      : collidingIdPathless ? "colliding-id-pathless-tab"
        : samePathDifferentId ? "same-path-different-id"
          : duplicateSavedPath ? "duplicate-saved-path"
            : "";

    return {
      owners,
      live: owners.length > 0,
      ambiguous: Boolean(ambiguityReason),
      ambiguityReason,
    };
  }

  function liveOwnersOfSession(session) {
    return inspectSessionOwnership(session).owners;
  }

  function isSessionLive(session) {
    return inspectSessionOwnership(session).live;
  }

  function isDestructiveActionSafe(session) {
    return !inspectSessionOwnership(session).ambiguous;
  }

  function visibleSavedSessions(deletedPaths = null) {
    let deletedKeys = null;
    if (deletedPaths) {
      deletedKeys = new Set();
      for (const path of deletedPaths) {
        const key = sessionPathKey(path);
        if (key) deletedKeys.add(key);
      }
    }
    return savedList.filter(session => {
      if (!session?.path) return false;
      if (deletedKeys && deletedKeys.has(sessionPathKey(session.path))) return false;
      return !isSessionLive(session);
    });
  }

  return {
    findSavedByPath,
    findSavedForTab,
    inspectSessionOwnership,
    liveOwnersOfSession,
    isSessionLive,
    isDestructiveActionSafe,
    visibleSavedSessions,
    savedByIdCount: sessionId => savedById.get(sessionId)?.length || 0,
    savedByPathCount: path => savedByPath.get(sessionPathKey(path))?.length || 0,
  };
}

function normalizeMark(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  if (!validString(value.boot, SESSION_ORGANIZATION_LIMITS.id) || !validSerial(value.serial)) return undefined;
  const at = Number.isSafeInteger(value.at) && value.at > 0 ? value.at : null;
  return { boot: value.boot, serial: value.serial, at };
}

function decodeEntry(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
  const ref = normalizeRef(value);
  if (!ref) throw new Error("invalid");
  const entry = { ...ref };
  if (value.place !== undefined) {
    if (!PLACES.includes(value.place)) throw new Error("invalid");
    entry.place = value.place;
  }
  if (value.pin !== undefined) {
    if (!Number.isSafeInteger(value.pin) || value.pin <= 0) throw new Error("invalid");
    entry.pin = value.pin;
  }
  if (value.title !== undefined) {
    if (!validString(value.title, SESSION_ORGANIZATION_LIMITS.title)) throw new Error("invalid");
    entry.title = value.title;
  }
  if (value.mark !== undefined) {
    const mark = normalizeMark(value.mark);
    if (!mark) throw new Error("invalid");
    entry.mark = mark;
  }
  return entry;
}

export function readSessionOrganizationRecord(storage) {
  const empty = { entries: [], pinSerial: 0, blockedReason: null, present: false };
  let raw;
  try {
    raw = storage?.getItem(SESSION_ORGANIZATION_STORAGE_KEY) ?? null;
  } catch {
    return { ...empty, blockedReason: "unavailable" };
  }
  if (raw === null) return empty;
  if (typeof raw !== "string" || raw.length > SESSION_ORGANIZATION_LIMITS.serialized) {
    return { ...empty, present: true, blockedReason: "invalid-storage" };
  }
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
    if (Number.isSafeInteger(value.v) && value.v > 1) return { ...empty, present: true, blockedReason: "future-storage" };
    if (value.v !== 1 || !Array.isArray(value.entries) || value.entries.length > SESSION_ORGANIZATION_LIMITS.entries
      || !validSerial(value.pinSerial)) throw new Error("invalid");
    const entries = value.entries.map(decodeEntry);
    const pinSerial = Math.max(value.pinSerial, ...entries.map(entry => entry.pin || 0));
    return { entries, pinSerial, blockedReason: null, present: true };
  } catch {
    return { ...empty, present: true, blockedReason: "invalid-storage" };
  }
}

/**
 * True when live activity supersedes a recorded settlement mark: active input
 * or work always wakes settlement; same-boot completions compare serials and
 * cross-boot completions compare durable activity timestamps.
 */
export function isOrganizationMarkWoken(markOrEntry, row, boot) {
  if (row?.state === "input" || row?.state === "working") return true;
  const mark = markOrEntry && Object.hasOwn(markOrEntry, "mark") ? markOrEntry.mark : markOrEntry;
  if (!mark) return false;
  if (mark.boot === boot) return validSerial(row?.serial) && row.serial > mark.serial;
  // Completion serials restart with each server boot. Compare durable activity instead.
  return Number.isSafeInteger(row?.activityAt) && Number.isSafeInteger(mark.at) && row.activityAt > mark.at;
}

function isEmptyEntry(entry) {
  return !entry.place && !entry.pin && !entry.title;
}

/**
 * @param {{ storage?: Storage }} options
 * Rows passed to `reconcile` have the shape
 * `{ ref, kind: "live"|"saved"|"draft", state, serial?, activityAt?, legacySettled? }`
 * where `state` is input, working, done, failed, idle, saved or draft.
 */
export function createSessionOrganization({ storage } = {}) {
  const loaded = readSessionOrganizationRecord(storage);
  const entries = loaded.entries;
  let pinSerial = loaded.pinSerial;
  const blockedReason = loaded.blockedReason;
  let persistence = { ok: blockedReason === null, reason: blockedReason };
  let batchDepth = 0;
  let dirty = false;

  function serialize() {
    return JSON.stringify({ v: 1, pinSerial, entries: entries.map(entry => ({ ...entry, ...(entry.mark && { mark: { ...entry.mark } }) })) });
  }

  function persist() {
    if (batchDepth > 0) {
      dirty = true;
      return { ...persistence };
    }
    dirty = false;
    // An unreadable or newer record may belong to another client. Keep it.
    if (blockedReason) return { ...persistence };
    try {
      const serialized = serialize();
      if (serialized.length > SESSION_ORGANIZATION_LIMITS.serialized) throw new Error("limit");
      storage.setItem(SESSION_ORGANIZATION_STORAGE_KEY, serialized);
      persistence = { ok: true, reason: null };
    } catch {
      persistence = { ok: false, reason: "unavailable" };
    }
    return { ...persistence };
  }

  function batch(run) {
    batchDepth += 1;
    try {
      return run();
    } finally {
      batchDepth -= 1;
      if (batchDepth === 0 && dirty) persist();
    }
  }

  function indexOf(ref) {
    const normalized = normalizeRef(ref);
    return normalized ? entries.findIndex(entry => sessionRefsMatch(entry, normalized)) : -1;
  }

  function ensure(ref) {
    const normalized = normalizeRef(ref);
    if (!normalized) return null;
    const index = entries.findIndex(entry => sessionRefsMatch(entry, normalized));
    if (index >= 0) return entries[index];
    if (entries.length >= SESSION_ORGANIZATION_LIMITS.entries) return null;
    const entry = { ...normalized };
    entries.push(entry);
    return entry;
  }

  /** Learns newer identity fields, such as the first saved path or a restarted tab ID. */
  function learn(entry, ref) {
    const normalized = normalizeRef(ref);
    if (!normalized || normalized.draftId) return false;
    let changed = false;
    for (const field of ["sessionId", "path", "tabId", "boot"]) {
      if (normalized[field] && entry[field] !== normalized[field]) {
        entry[field] = normalized[field];
        changed = true;
      }
    }
    return changed;
  }

  function drop(entry) {
    const index = entries.indexOf(entry);
    if (index >= 0) entries.splice(index, 1);
  }

  function result(ok, reason) {
    return ok ? { ...persistence } : { ok: false, reason };
  }

  function woken(entry, row, boot) {
    return isOrganizationMarkWoken(entry, row, boot);
  }

  return {
    get persistence() { return { ...persistence }; },
    entry(ref) {
      const index = indexOf(ref);
      return index >= 0 ? structuredClone(entries[index]) : null;
    },
    batch,
    /** Pins put a row first in the top list, newest pin first, without changing its placement. */
    pin(ref) {
      const entry = ensure(ref);
      if (!entry) return result(false, normalizeRef(ref) ? "limit" : "invalid-ref");
      entry.pin = ++pinSerial;
      return persist();
    },
    unpin(ref) {
      const index = indexOf(ref);
      if (index < 0 || !entries[index].pin) return { ...persistence };
      delete entries[index].pin;
      if (isEmptyEntry(entries[index])) entries.splice(index, 1);
      return persist();
    },
    /**
     * Explicit settlement clears the pin unless `keepPin` (an opened saved row keeps
     * its pin); `mark` scopes the choice to the activity it settled.
     */
    settle(ref, { boot, serial = 0, activityAt = null, keepPin = false } = {}) {
      const entry = ensure(ref);
      if (!entry) return result(false, normalizeRef(ref) ? "limit" : "invalid-ref");
      entry.place = "settled";
      if (!keepPin) delete entry.pin;
      const mark = normalizeMark({ boot, serial, at: activityAt });
      if (mark) entry.mark = mark;
      else delete entry.mark;
      return persist();
    },
    /** Explicit Unsettle, or an opened saved row that should stay in the top list. */
    unsettle(ref) {
      const entry = ensure(ref);
      if (!entry) return result(false, normalizeRef(ref) ? "limit" : "invalid-ref");
      entry.place = "top";
      delete entry.mark;
      return persist();
    },
    setTitle(ref, title) {
      const normalized = normalizeRef(ref);
      if (!normalized?.draftId) return result(false, "invalid-ref");
      const value = typeof title === "string" ? title.trim() : "";
      if (value && !validString(value, SESSION_ORGANIZATION_LIMITS.title)) return result(false, "invalid-title");
      const entry = value ? ensure(normalized) : entries[indexOf(normalized)];
      if (!entry) return value ? result(false, "limit") : { ...persistence };
      if (value) entry.title = value;
      else {
        delete entry.title;
        if (isEmptyEntry(entry)) drop(entry);
      }
      return persist();
    },
    /** Replaces one entry with a snapshot from `entry()`, for Undo. A null snapshot removes it. */
    restore(ref, snapshot) {
      const index = indexOf(ref);
      if (index >= 0) entries.splice(index, 1);
      if (snapshot) {
        const entry = decodeEntry(snapshot);
        learn(entry, ref);
        entries.push(entry);
        if (entry.pin) pinSerial = Math.max(pinSerial, entry.pin);
      }
      return persist();
    },
    /**
     * Undo of a close. The reopened terminal has a new tab ID and may have a new
     * session ID, so the choice recorded at close (`closedRef`) is forgotten and
     * `snapshot`, taken before the close, goes to `reopenedRef` alone. The
     * snapshot's own identity fields are dropped, so the restored entry never
     * claims the closed tab or a conversation that was never saved. A null
     * snapshot leaves the reopened conversation without a remembered choice.
     */
    reopen(closedRef, snapshot, reopenedRef) {
      const target = normalizeRef(reopenedRef);
      if (!target || target.draftId) return result(false, "invalid-ref");
      const closed = indexOf(closedRef);
      if (closed >= 0) entries.splice(closed, 1);
      const current = indexOf(target);
      if (current >= 0) entries.splice(current, 1);
      if (snapshot) {
        const { draftId: _draftId, sessionId: _sessionId, path: _path, tabId: _tabId, boot: _boot, ...choice } = snapshot;
        const entry = decodeEntry({ ...choice, ...target });
        if (!isEmptyEntry(entry)) {
          entries.push(entry);
          if (entry.pin) pinSerial = Math.max(pinSerial, entry.pin);
        }
      }
      return persist();
    },
    /** Delete or discard: forget only the target. */
    remove(ref) {
      const index = indexOf(ref);
      if (index < 0) return { ...persistence };
      entries.splice(index, 1);
      return persist();
    },
    /** Moves a draft's local title, pin and placement to the conversation it started. */
    transfer(fromRef, toRef) {
      const index = indexOf(fromRef);
      const target = normalizeRef(toRef);
      if (index < 0 || !target) return { ...persistence };
      const [source] = entries.splice(index, 1);
      const existing = entries.findIndex(entry => sessionRefsMatch(entry, target));
      if (existing >= 0) entries.splice(existing, 1);
      const moved = { ...target };
      if (source.pin) moved.pin = source.pin;
      if (source.place) moved.place = source.place;
      if (source.mark) moved.mark = source.mark;
      if (!isEmptyEntry(moved)) entries.push(moved);
      return persist();
    },
    /**
     * Forgets choices whose conversation no longer exists. Each source can only
     * prove absence for its own kind, and only from a complete snapshot.
     *
     * A saved conversation is never forgotten for being absent: the history scan
     * silently skips folders it cannot read and files it fails to parse, so a
     * missing entry may be back on the next scan. Only `remove()` after a
     * confirmed delete, discard or replacement forgets it. `savedComplete` is
     * accepted for older callers and ignored.
     */
    prune({ refs = [], liveComplete = false, draftsComplete = false } = {}) {
      // A tab-only identity belongs to an unsaved terminal, so only live tabs can hold it.
      const removable = entry => entry.draftId ? draftsComplete
        : entry.sessionId || entry.path ? false
          : liveComplete;
      if (!entries.some(removable)) return { ...persistence };
      const present = createRefIndex(Array.from(refs, normalizeRef).filter(Boolean));
      const kept = entries.filter(entry => !removable(entry) || present.find(entry));
      if (kept.length === entries.length) return { ...persistence };
      entries.splice(0, entries.length, ...kept);
      return persist();
    },
    /**
     * Assigns rows to the pinned, top, working and settled lists. Wakes stale
     * settlement and remembers placements for stable live identities.
     */
    reconcile(rows = [], { boot = null } = {}) {
      const output = { pinned: [], top: [], working: [], settled: [] };
      batch(() => {
        // Entries only grow or learn fields during this pass, so the index stays valid.
        const known = createRefIndex(entries);
        for (const row of Array.isArray(rows) ? rows : []) {
          const ref = normalizeRef(row?.ref);
          let entry = ref ? known.find(ref) : null;
          if (entry && row.kind !== "draft" && learn(entry, ref)) {
            known.add(entry);
            dirty = true;
          }
          let section;
          if (row.kind === "draft") section = "top";
          // A closed conversation keeps a remembered top placement, for example
          // after a restart dropped its terminal. Unknown saved rows default to Settled.
          else if (row.kind === "saved") section = entry?.place === "top" ? "top" : "settled";
          else if (row.state === "input") section = "top";
          else if (row.state === "working") section = "working";
          else if (entry?.place === "settled") section = "settled";
          else if (entry?.place === "top") section = "top";
          else section = row.legacySettled ? "settled" : "top";

          if (row.kind === "live" && entry?.place === "settled" && boot && woken(entry, row, boot)) {
            entry.place = "top";
            delete entry.mark;
            dirty = true;
            section = row.state === "working" ? "working" : "top";
          }
          // Remember where each stable live conversation sits, so a restart or
          // a new tab ID does not apply first-visit defaults to it again.
          if (row.kind === "live" && ref?.sessionId && boot && !entry?.place && (section === "top" || section === "settled")) {
            if (!entry && entries.length < SESSION_ORGANIZATION_LIMITS.entries) {
              entry = { ...ref };
              entries.push(entry);
              known.add(entry);
            }
            if (entry) {
              entry.place = section;
              if (section === "settled") entry.mark = { boot, serial: validSerial(row.serial) ? row.serial : 0, at: Number.isSafeInteger(row.activityAt) ? row.activityAt : null };
              dirty = true;
            }
          }
          const projected = { row, section, pin: entry?.pin || 0, title: entry?.title || "" };
          if (projected.pin) output.pinned.push(projected);
          else output[section].push(projected);
        }
      });
      output.pinned.sort((left, right) => right.pin - left.pin);
      return output;
    },
    snapshot() {
      return { v: 1, pinSerial, entries: structuredClone(entries), persistence: { ...persistence } };
    },
  };
}
