export const DRAFT_STORAGE_KEY = "pi-webui-draft-conversations-v1";
export const DRAFT_LIMITS = Object.freeze({ records: 100, text: 200_000, cwd: 4096, serialized: 2_000_000 });
export const DRAFT_TITLE_MAX_LENGTH = 200;

const validId = id => typeof id === "string" && /^draft:[a-zA-Z0-9-]{1,80}$/.test(id);
const validCwd = cwd => typeof cwd === "string" && cwd.length <= DRAFT_LIMITS.cwd && !cwd.includes("\u0000");
const validTitle = title => typeof title === "string" && title.length <= DRAFT_TITLE_MAX_LENGTH && !title.includes("\u0000");
const validPinOrder = pinOrder => Number.isSafeInteger(pinOrder) && pinOrder > 0;

function browserDraftId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function normalizeRecordFields(record) {
  const normalized = {
    id: record.id,
    text: record.text,
    revision: record.revision,
    updatedAt: record.updatedAt,
    ...(record.cwd ? { cwd: record.cwd } : {}),
  };
  if (typeof record.title === "string" && record.title.trim() && validTitle(record.title.trim())) {
    normalized.title = record.title.trim();
  }
  if (validPinOrder(record.pinOrder)) {
    normalized.pinOrder = record.pinOrder;
  }
  return normalized;
}

function decode(raw) {
  if (raw.length > DRAFT_LIMITS.serialized) throw new Error("Saved drafts exceed this version's storage limit.");
  const value = JSON.parse(raw);
  if (value?.version !== 1 || !Array.isArray(value.records) || value.records.length > DRAFT_LIMITS.records) {
    throw new Error("Saved drafts have an unsupported or invalid format.");
  }
  const ids = new Set();
  for (const record of value.records) {
    if (!validId(record?.id) || ids.has(record.id) || typeof record.text !== "string"
      || record.text.length > DRAFT_LIMITS.text || !record.text.trim()
      || (record.cwd !== undefined && !validCwd(record.cwd))
      || (record.title !== undefined && !validTitle(record.title))
      || (record.pinOrder !== undefined && !validPinOrder(record.pinOrder))
      || !Number.isSafeInteger(record.revision) || record.revision < 0
      || !Number.isSafeInteger(record.updatedAt) || record.updatedAt < 0) {
      throw new Error("A saved draft is invalid. The saved data was kept unchanged.");
    }
    ids.add(record.id);
  }
  if (value.activeId !== null && value.activeId !== "blank" && !ids.has(value.activeId)) {
    throw new Error("The saved draft selection is invalid.");
  }
  return value;
}

/** Browser drafts have no server identity. Failed writes never discard memory or overwrite unreadable data. */
export function createDraftConversations({ storage = () => globalThis.localStorage, randomId = browserDraftId, now = Date.now } = {}) {
  const records = new Map();
  let activeId = null;
  let error = "";
  let unreadable = false;
  let scopeAdapter = null;
  let pendingDirty = false;
  const pendingDeletedIds = new Set();
  const pendingDeletedGuards = new Map();

  function normalizeDeletedGuard(guard) {
    if (!guard || typeof guard !== "object") return null;
    const maxRevision = Number.isSafeInteger(guard.maxRevision) && guard.maxRevision >= 0
      ? guard.maxRevision
      : (Number.isSafeInteger(guard.revision) && guard.revision >= 0 ? guard.revision : null);
    if (maxRevision === null) return null;
    const out = { maxRevision };
    if (Number.isSafeInteger(guard.maxUpdatedAt) && guard.maxUpdatedAt >= 0) {
      out.maxUpdatedAt = guard.maxUpdatedAt;
    } else if (Number.isSafeInteger(guard.updatedAt) && guard.updatedAt >= 0) {
      out.maxUpdatedAt = guard.updatedAt;
    }
    if (typeof guard.contentHash === "string" && guard.contentHash.trim()) {
      out.contentHash = guard.contentHash.trim();
    }
    return out;
  }

  function loadLegacyFromStorage() {
    records.clear();
    activeId = null;
    error = "";
    unreadable = false;
    pendingDirty = false;
    pendingDeletedIds.clear();
    pendingDeletedGuards.clear();
    try {
      const raw = storage().getItem(DRAFT_STORAGE_KEY);
      if (raw !== null) {
        const stored = decode(raw);
        for (const record of stored.records) records.set(record.id, { ...normalizeRecordFields(record), saved: true });
        activeId = stored.activeId;
      }
    } catch (cause) {
      unreadable = true;
      error = `Browser drafts could not be loaded. ${cause.message || cause} Existing storage is unchanged; edits remain in this page only.`;
    }
    if (activeId === "blank") create();
  }

  function create() {
    const id = `draft:${randomId()}`;
    if (!validId(id) || records.has(id)) throw new Error("Could not allocate a unique browser draft.");
    records.set(id, { id, text: "", revision: 0, updatedAt: now(), saved: false });
    activeId = id;
    return id;
  }

  /** Reuses an existing empty unsaved blank draft instead of creating duplicates. */
  function ensureBlank() {
    const current = activeId ? records.get(activeId) : null;
    if (current && !current.saved && !current.text.trim()) return current.id;
    for (const record of records.values()) {
      if (!record.saved && !record.text.trim() && !record.cwd && !record.title && !record.pinOrder) {
        activeId = record.id;
        return record.id;
      }
    }
    return create();
  }

  function savedRecordsSnapshot() {
    return [...records.values()]
      .filter(record => record.saved && record.text.trim())
      .map(record => normalizeRecordFields(record));
  }

  function exportSnapshot() {
    const saved = savedRecordsSnapshot();
    return {
      activeId: activeId ? (saved.some(record => record.id === activeId) ? activeId : "blank") : null,
      records: saved,
    };
  }

  function persist({ markDirty = true, deletedIds = [], deletedGuards = null } = {}) {
    const saved = savedRecordsSnapshot();
    const savedIds = new Set(saved.map(record => record.id));
    for (const id of savedIds) {
      pendingDeletedIds.delete(id);
      pendingDeletedGuards.delete(id);
    }
    const incomingDeleted = Array.isArray(deletedIds) ? deletedIds : [];
    const mergedDeletedIds = [...new Set([...pendingDeletedIds, ...incomingDeleted])].filter(id => !savedIds.has(id));
    const mergedDeletedIdSet = new Set(mergedDeletedIds);
    const mergedGuardsObj = {};
    for (const [id, guard] of pendingDeletedGuards) {
      if (mergedDeletedIdSet.has(id)) mergedGuardsObj[id] = { ...guard };
    }
    if (deletedGuards && typeof deletedGuards === "object") {
      for (const [id, rawGuard] of Object.entries(deletedGuards)) {
        if (!mergedDeletedIdSet.has(id)) continue;
        const normalized = normalizeDeletedGuard(rawGuard);
        if (normalized) mergedGuardsObj[id] = normalized;
      }
    }
    const hasMergedGuards = Object.keys(mergedGuardsObj).length > 0;
    const effectiveMarkDirty = Boolean(markDirty || pendingDirty);
    if (scopeAdapter) {
      if (saved.length > DRAFT_LIMITS.records || saved.some(record => record.text.length > DRAFT_LIMITS.text)) {
        if (effectiveMarkDirty) pendingDirty = true;
        for (const id of mergedDeletedIds) pendingDeletedIds.add(id);
        for (const [id, guard] of Object.entries(mergedGuardsObj)) pendingDeletedGuards.set(id, { ...guard });
        error = "Browser drafts could not be saved. The browser draft storage limit was reached. Edits remain in this page only; copy them before closing or reloading.";
        return false;
      }
      const snapshot = {
        activeId: activeId ? (saved.some(record => record.id === activeId) ? activeId : "blank") : null,
        records: saved,
      };
      const result = scopeAdapter.writeSnapshot(snapshot, {
        markDirty: effectiveMarkDirty,
        deletedIds: mergedDeletedIds,
        ...(hasMergedGuards ? { deletedGuards: mergedGuardsObj } : {}),
      });
      error = result?.error || "";
      const ok = result?.ok !== false;
      if (ok) {
        pendingDirty = false;
        pendingDeletedIds.clear();
        pendingDeletedGuards.clear();
      } else {
        if (effectiveMarkDirty) pendingDirty = true;
        for (const id of mergedDeletedIds) pendingDeletedIds.add(id);
        for (const [id, guard] of Object.entries(mergedGuardsObj)) pendingDeletedGuards.set(id, { ...guard });
      }
      return ok;
    }
    if (unreadable) return false;
    try {
      if (saved.length > DRAFT_LIMITS.records || saved.some(record => record.text.length > DRAFT_LIMITS.text)) {
        throw new Error("The browser draft storage limit was reached.");
      }
      const serialized = JSON.stringify({
        version: 1,
        activeId: activeId ? saved.some(record => record.id === activeId) ? activeId : "blank" : null,
        records: saved.map(({ id, text, revision, updatedAt, cwd }) => ({ id, text, revision, updatedAt, ...(cwd ? { cwd } : {}) })),
      });
      if (serialized.length > DRAFT_LIMITS.serialized) throw new Error("The browser draft storage limit was reached.");
      storage().setItem(DRAFT_STORAGE_KEY, serialized);
      pendingDirty = false;
      pendingDeletedIds.clear();
      pendingDeletedGuards.clear();
      error = "";
      return true;
    } catch (cause) {
      if (effectiveMarkDirty) pendingDirty = true;
      for (const id of mergedDeletedIds) pendingDeletedIds.add(id);
      for (const [id, guard] of Object.entries(mergedGuardsObj)) pendingDeletedGuards.set(id, { ...guard });
      error = `Browser drafts could not be saved. ${cause.message || cause} Edits remain in this page only; copy them before closing or reloading.`;
      return false;
    }
  }

  function applyScopedSnapshot(snapshot, { preserveBlankSelection = false } = {}) {
    pendingDirty = false;
    pendingDeletedIds.clear();
    pendingDeletedGuards.clear();
    const previousActive = activeId ? records.get(activeId) : null;
    const reuseEmptyBlank = preserveBlankSelection
      && previousActive
      && !previousActive.saved
      && !previousActive.text.trim()
      && !previousActive.cwd;
    records.clear();
    const incoming = Array.isArray(snapshot?.records) ? snapshot.records : [];
    for (const record of incoming) {
      if (!validId(record?.id) || typeof record.text !== "string" || !record.text.trim()) continue;
      records.set(record.id, {
        ...normalizeRecordFields({
          id: record.id,
          text: record.text,
          cwd: validCwd(record.cwd) ? record.cwd : undefined,
          title: typeof record.title === "string" ? record.title : undefined,
          pinOrder: validPinOrder(record.pinOrder) ? record.pinOrder : undefined,
          revision: Number.isSafeInteger(record.revision) && record.revision >= 0 ? record.revision : 0,
          updatedAt: Number.isSafeInteger(record.updatedAt) && record.updatedAt >= 0 ? record.updatedAt : now(),
        }),
        saved: true,
      });
    }
    const nextActive = snapshot?.activeId ?? null;
    if (nextActive && nextActive !== "blank" && records.has(nextActive)) {
      activeId = nextActive;
    } else if (nextActive === "blank") {
      if (reuseEmptyBlank) {
        records.set(previousActive.id, previousActive);
        activeId = previousActive.id;
      } else {
        activeId = null;
        ensureBlank();
      }
    } else {
      activeId = null;
    }
    error = typeof snapshot?.error === "string" ? snapshot.error : "";
  }

  loadLegacyFromStorage();

  return {
    get activeId() { return activeId; },
    get error() { return error; },
    get scoped() { return Boolean(scopeAdapter); },
    create,
    ensureBlank,
    get(id) { const record = records.get(id); return record ? { ...record } : null; },
    list() { return [...records.values()].filter(record => record.saved).map(record => ({ ...record })); },
    exportSnapshot,
    bindScopeAdapter(adapter, initialSnapshot = null, options = {}) {
      scopeAdapter = adapter || null;
      if (scopeAdapter && initialSnapshot) applyScopedSnapshot(initialSnapshot, options);
    },
    replaceScopedSnapshot(snapshot, options = {}) {
      applyScopedSnapshot(snapshot, options);
    },
    unbindScopeAdapter() {
      if (!scopeAdapter) return;
      scopeAdapter = null;
      loadLegacyFromStorage();
    },
    /** Sets the draft folder; an empty string clears it so the draft starts a No Project thread. */
    setCwd(id, cwd) {
      if (!validCwd(cwd)) throw new Error("The draft workspace path is invalid or too long.");
      const record = records.get(id);
      if (!record) return false;
      const changed = (record.cwd || "") !== cwd;
      if (changed) {
        if (cwd) record.cwd = cwd;
        else delete record.cwd;
        record.revision += 1;
        record.updatedAt = now();
      }
      if (record.saved && changed) persist({ markDirty: true });
      return true;
    },
    setTitle(id, title) {
      const value = typeof title === "string" ? title.trim() : "";
      if (value && !validTitle(value)) throw new Error("The draft title is invalid or too long.");
      const record = records.get(id);
      if (!record) return false;
      const changed = (record.title || "") !== value;
      if (changed) {
        if (value) record.title = value;
        else delete record.title;
        record.revision += 1;
        record.updatedAt = now();
      }
      if (record.saved && changed) persist({ markDirty: true });
      return true;
    },
    setPinOrder(id, pinOrder) {
      if (pinOrder !== null && pinOrder !== undefined && !validPinOrder(pinOrder)) {
        throw new Error("The draft pin order is invalid.");
      }
      const record = records.get(id);
      if (!record) return false;
      const nextPin = pinOrder ?? undefined;
      const changed = record.pinOrder !== nextPin;
      if (changed) {
        if (nextPin !== undefined) record.pinOrder = nextPin;
        else delete record.pinOrder;
        record.revision += 1;
        record.updatedAt = now();
      }
      if (record.saved && changed) persist({ markDirty: true });
      return true;
    },
    edit(id, text) {
      const record = records.get(id);
      if (!record) return false;
      const next = String(text);
      const hadText = Boolean(record.text.trim());
      const prevRevision = record.revision;
      const prevUpdatedAt = record.updatedAt;
      const changed = record.text !== next;
      if (changed) {
        record.text = next;
        record.revision += 1;
        record.updatedAt = now();
      }
      if (record.saved && changed) {
        const emptied = hadText && !next.trim();
        const deletedGuards = emptied && Number.isSafeInteger(prevRevision) && prevRevision > 0
          ? { [id]: { maxRevision: prevRevision, maxUpdatedAt: prevUpdatedAt } }
          : null;
        persist({ markDirty: true, deletedIds: emptied ? [id] : [], deletedGuards });
      }
      return true;
    },
    save(id) {
      const record = records.get(id);
      const prevSavedFlag = Boolean(record?.saved);
      const prevRevision = record?.revision || 0;
      const prevUpdatedAt = record?.updatedAt || 0;
      const wasSaved = Boolean(record?.saved && record.text.trim());
      const nextSaved = Boolean(record && record.text.trim());
      if (record) record.saved = nextSaved;
      const becameSaved = !wasSaved && nextSaved;
      const clearedSaved = (wasSaved || prevSavedFlag) && !nextSaved;
      const deletedGuards = clearedSaved && prevRevision > 0
        ? { [id]: { maxRevision: prevRevision, maxUpdatedAt: prevUpdatedAt } }
        : null;
      return persist({
        markDirty: becameSaved || clearedSaved,
        deletedIds: clearedSaved ? [id] : [],
        deletedGuards,
      });
    },
    select(id) {
      if (id !== null && !records.has(id)) return false;
      activeId = id;
      persist({ markDirty: false, deletedIds: [] });
      return true;
    },
    remove(id, { reason = null, submission = null } = {}) {
      const existing = records.get(id);
      const removed = records.delete(id);
      if (activeId === id) activeId = null;
      const removedSaved = Boolean(removed && existing?.saved);
      const guard = submission
        ? normalizeDeletedGuard(submission)
        : (removedSaved && Number.isSafeInteger(existing.revision) && existing.revision > 0
            ? { maxRevision: existing.revision, maxUpdatedAt: existing.updatedAt || 0 }
            : null);
      if (removedSaved && reason && scopeAdapter?.onDispose) {
        const disposeRevision = Number.isSafeInteger(submission?.revision) && submission.revision >= 0
          ? submission.revision
          : existing.revision;
        scopeAdapter.onDispose(id, {
          reason,
          revision: disposeRevision,
          ...(submission ? { submission } : {}),
        });
      }
      persist({
        markDirty: removedSaved,
        deletedIds: removedSaved ? [id] : [],
        deletedGuards: removedSaved && guard ? { [id]: guard } : null,
      });
      return removed;
    },
    persist,
  };
}
