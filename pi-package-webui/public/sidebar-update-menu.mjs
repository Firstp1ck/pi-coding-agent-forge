export const SIDEBAR_UPDATE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 17.9 17"/></svg>';

const CHOICES = [
  ['all', 'Pi and extensions + WebUI', 'Update Pi, extensions and WebUI.'],
  ['webui', 'WebUI only', 'Update existing WebUI installations.'],
  ['pi', 'Pi only', 'Update the Pi coding agent.'],
];
const PROGRESS_STATES = ['launching', 'running', 'success', 'unchanged', 'partial', 'failed', 'unknown'];
const RUNNING_STATES = ['launching', 'running'];
const DISMISSED_JOBS_STORAGE_KEY = 'pi-webui-sidebar-update-dismissed-jobs-v1';
const DISMISSED_JOBS_LIMIT = 20;
let nextId = 0;

/** Present update scopes. The caller owns discovery and execution. */
export function createSidebarUpdateMenu({ button, systemButton, onSelect }) {
  const triggers = systemButton ? [button, systemButton] : [button];
  let anchorButton = button;
  const document = button.ownerDocument;
  const window = document.defaultView;
  const id = `sidebarUpdateMenu${++nextId}`;
  const attributes = ['aria-haspopup', 'aria-expanded', 'aria-controls', 'aria-describedby', 'aria-disabled', 'aria-busy', 'title', 'disabled', 'hidden'];
  const originals = triggers.map(trigger => ({
    trigger,
    attributes: new Map(attributes.map(name => [name, trigger.getAttribute(name)])),
    hadTriggerClass: trigger.classList.contains('sidebar-update-trigger'),
  }));
  const triggerBadge = document.createElement('span');
  triggerBadge.className = 'sidebar-update-trigger-badge';
  triggerBadge.setAttribute('aria-hidden', 'true');
  triggerBadge.hidden = true;
  button.append(triggerBadge);
  const lifetime = new window.AbortController();
  const listen = (target, type, handler, options = {}) => target.addEventListener(type, handler, { ...options, signal: lifetime.signal });
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const setText = (element, text) => {
    if (element.textContent !== text) element.textContent = text;
  };

  const popup = node('div', 'sidebar-update-menu');
  popup.id = id;
  popup.hidden = true;
  const usesPopover = typeof popup.showPopover === 'function';
  if (usesPopover) popup.setAttribute('popover', 'manual');
  const header = node('div', 'sidebar-update-menu-header');
  const title = node('h2', 'sidebar-update-menu-title', 'Updates');
  title.id = `${id}Title`;
  const upgradableCount = node('span', 'sidebar-update-menu-count');
  upgradableCount.id = `${id}UpgradableCount`;
  upgradableCount.hidden = true;
  header.append(title, upgradableCount);
  const availability = node('p', 'sidebar-update-menu-availability');
  availability.id = `${id}Availability`;
  const status = node('p', 'sidebar-update-menu-status');
  status.id = `${id}Status`;
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  const menu = node('div', 'sidebar-update-menu-choices');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-labelledby', title.id);
  const choiceBadges = new Map();
  const choiceDescriptions = new Map();
  const choices = CHOICES.map(([mode, label, description]) => {
    const item = node('button', 'sidebar-update-menu-choice');
    item.type = 'button';
    item.dataset.mode = mode;
    item.tabIndex = -1;
    item.setAttribute('role', 'menuitem');
    item.setAttribute('aria-label', label);
    const head = node('span', 'sidebar-update-menu-choice-head');
    const badge = node('span', 'sidebar-update-menu-badge');
    badge.id = `${id}${mode}Badge`;
    badge.hidden = true;
    head.append(node('span', 'sidebar-update-menu-label', label), badge);
    const detail = node('span', 'sidebar-update-menu-description', description);
    detail.id = `${id}${mode}Description`;
    item.setAttribute('aria-describedby', detail.id);
    item.append(head, detail);
    menu.append(item);
    choiceBadges.set(mode, badge);
    choiceDescriptions.set(mode, detail);
    return item;
  });
  const returnToProgress = node('button', 'sidebar-update-menu-return', 'Back to progress');
  returnToProgress.type = 'button';
  returnToProgress.hidden = true;
  popup.append(header, availability, status, menu, returnToProgress);
  const card = node('section', 'sidebar-update-progress');
  card.hidden = true;
  card.setAttribute('aria-labelledby', `${id}ProgressTitle`);
  const summary = node('div', 'sidebar-update-progress-summary');
  summary.setAttribute('role', 'status');
  summary.setAttribute('aria-live', 'polite');
  summary.setAttribute('aria-atomic', 'true');
  const progressTitle = node('h2', 'sidebar-update-progress-title');
  progressTitle.id = `${id}ProgressTitle`;
  const progressLabel = node('p', 'sidebar-update-progress-label');
  const result = node('p', 'sidebar-update-progress-result');
  summary.append(progressTitle, progressLabel, result);
  const step = node('p', 'sidebar-update-progress-step');
  const timing = node('p', 'sidebar-update-progress-timing');
  timing.setAttribute('aria-live', 'off');
  const track = node('div', 'sidebar-update-progress-track');
  track.setAttribute('role', 'img');
  const fill = node('div', 'sidebar-update-progress-fill');
  track.append(fill);
  const heuristic = node('p', 'sidebar-update-progress-heuristic', 'Time-based estimate · about 60s per command');
  const output = node('div', 'sidebar-update-progress-output');
  const stdout = node('pre', 'sidebar-update-progress-stdout');
  stdout.setAttribute('aria-label', 'Current command output');
  const stderr = node('pre', 'sidebar-update-progress-stderr');
  stderr.setAttribute('aria-label', 'Current command error output');
  output.append(stdout, stderr);
  const actions = node('div', 'sidebar-update-progress-actions');
  const details = node('button', 'sidebar-update-progress-details', 'Details');
  details.type = 'button';
  details.setAttribute('aria-controls', `${id}Results`);
  details.setAttribute('aria-expanded', 'false');
  const dismiss = node('button', 'sidebar-update-progress-dismiss', 'Dismiss');
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', 'Dismiss update result');
  const back = node('button', 'sidebar-update-progress-back', 'Back to progress');
  back.type = 'button';
  back.hidden = true;
  actions.append(back, details, dismiss);
  const commandResults = node('div', 'sidebar-update-command-results');
  commandResults.id = `${id}Results`;
  commandResults.hidden = true;
  const resultsTitle = node('h3', 'sidebar-update-results-title', 'Command results');
  commandResults.setAttribute('role', 'group');
  commandResults.setAttribute('aria-label', 'Command results');
  const commands = node('pre', 'sidebar-update-receipts');
  const receipts = node('pre', 'sidebar-update-receipts');
  commandResults.append(resultsTitle, commands, receipts);
  card.append(summary, actions, step, timing, track, heuristic, commandResults, output);
  // Body-level controls are inert while the System settings dialog is open.
  function syncHost() {
    const host = systemButton?.closest('dialog:modal') || document.body;
    if (disposed || popup.parentElement === host) return;
    close({ restoreFocus: false });
    host.append(popup, card);
    schedulePosition();
  }
  for (const trigger of triggers) {
    trigger.classList.add('sidebar-update-trigger');
    trigger.disabled = false;
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-controls', id);
    trigger.setAttribute('aria-expanded', 'false');
  }

  function readDismissedJobIds() {
    try {
      const raw = window.localStorage?.getItem(DISMISSED_JOBS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string' && item) : [];
    } catch {
      return [];
    }
  }

  function writeDismissedJobIds(ids) {
    try {
      window.localStorage?.setItem(DISMISSED_JOBS_STORAGE_KEY, JSON.stringify(ids.slice(-DISMISSED_JOBS_LIMIT)));
    } catch {
      // Ignore storage failures in private or restricted browsing contexts.
    }
  }

  const dismissedJobIds = new Set(readDismissedJobIds());

  function isDismissed(jobId) {
    return Boolean(jobId && dismissedJobIds.has(jobId));
  }

  function rememberDismissedJob(jobId) {
    if (!jobId) return;
    dismissedJobIds.delete(jobId);
    dismissedJobIds.add(jobId);
    while (dismissedJobIds.size > DISMISSED_JOBS_LIMIT) {
      dismissedJobIds.delete(dismissedJobIds.values().next().value);
    }
    writeDismissedJobIds([...dismissedJobIds]);
  }

  let opened = false;
  let showIndicator = false;
  let showingDetails = false;
  let disposed = false;
  let blocked = false;
  let frame = null;
  let progress = null;
  let lastJobId = null;
  let lastCardAnchor = null;
  let timer = null;
  let lastEstimate = 0;

  function isRunning() {
    return progress && RUNNING_STATES.includes(progress.state);
  }

  function visibleTrigger(preferred) {
    const settings = button.parentElement?.querySelector('.terminal-settings-button');
    const workspaces = button.parentElement?.querySelector('#workspaceMenuButton');
    return [preferred, ...triggers, settings, workspaces].find(target => target?.getClientRects().length);
  }

  function positionCard() {
    if (card.hidden || disposed) return;
    const viewport = window.visualViewport;
    const margin = 8;
    const gap = 6;
    const left = (viewport?.offsetLeft ?? 0) + margin;
    const top = (viewport?.offsetTop ?? 0) + margin;
    const right = left + (viewport?.width ?? window.innerWidth) - margin * 2;
    const bottom = top + (viewport?.height ?? window.innerHeight) - margin * 2;
    // A completed job can outlive its sidebar indicator, including in Details.
    if (button.getClientRects().length) lastCardAnchor = button.getBoundingClientRect();
    const anchor = lastCardAnchor ?? visibleTrigger()?.getBoundingClientRect() ?? button.getBoundingClientRect();
    const width = Math.max(0, right - left);
    const height = Math.max(0, bottom - top);
    card.style.maxWidth = `${width}px`;
    card.style.maxHeight = `${height}px`;
    const bounds = card.getBoundingClientRect();
    const spaces = [
      { left, top, width, height: Math.max(0, Math.min(bottom, anchor.top - gap) - top), side: 'above' },
      { left, top: Math.max(top, anchor.bottom + gap), width, height: Math.max(0, bottom - Math.max(top, anchor.bottom + gap)), side: 'below' },
      { left: Math.max(left, anchor.right + gap), top, width: Math.max(0, right - Math.max(left, anchor.right + gap)), height, side: 'right' },
      { left, top, width: Math.max(0, Math.min(right, anchor.left - gap) - left), height, side: 'left' },
    ];
    // Prefer above/below; constrain the card to free space instead of covering Updates.
    const space = spaces.find((space) => space.width >= bounds.width && space.height >= bounds.height)
      || spaces.reduce((best, space) => space.width * space.height > best.width * best.height ? space : best);
    card.style.maxWidth = `${space.width}px`;
    card.style.maxHeight = `${space.height}px`;
    const fitted = card.getBoundingClientRect();
    card.style.left = `${Math.max(space.left, Math.min(anchor.left, space.left + space.width - fitted.width))}px`;
    card.style.top = `${space.side === 'above' ? space.top + space.height - fitted.height : space.top}px`;
  }

  function refreshCardVisibility() {
    const visible = progress && (isRunning() || !isDismissed(progress.jobId)) && !opened;
    card.hidden = !visible;
    positionCard();
  }

  function refreshTiming() {
    if (!progress) return;
    const running = isRunning();
    const total = Math.max(0, Math.trunc(progress.totalSteps) || 0);
    const completed = Math.max(0, Math.min(total, Math.trunc(progress.completedSteps) || 0));
    const secondsSince = (timestamp) => Math.max(0, (Date.now() - Date.parse(timestamp)) / 1000) || 0;
    const elapsed = Math.max(0, Math.floor(((progress.stoppedAt ?? Date.now()) - Date.parse(progress.startedAt)) / 1000)) || 0;
    if (running) {
      const stepFraction = progress.state === 'running' ? Math.min(0.95, secondsSince(progress.stepStartedAt) / 60) : 0;
      const estimate = total ? Math.floor(100 * (completed + stepFraction) / total) : 0;
      lastEstimate = Math.max(lastEstimate, Math.min(99, estimate));
      timing.textContent = `Elapsed ${elapsed}s · Estimated ${lastEstimate}%`;
      track.setAttribute('aria-label', `Estimated ${lastEstimate} percent, based on time, not measured work`);
      fill.style.width = `${lastEstimate}%`;
    } else {
      timing.textContent = `Elapsed ${elapsed}s`;
      const complete = ['success', 'unchanged'].includes(progress.state);
      fill.style.width = `${complete ? 100 : lastEstimate}%`;
      track.setAttribute('aria-label', complete ? 'Commands finished' : 'Update has no confirmed completion');
    }
    heuristic.hidden = !running;
  }

  function updateProgress(snapshot, statusText) {
    const next = snapshot && PROGRESS_STATES.includes(snapshot.state) ? snapshot : null;
    if (next && next.jobId !== lastJobId) {
      lastJobId = next.jobId;
      lastCardAnchor = null;
      lastEstimate = 0;
      card.scrollTop = 0;
      output.scrollTop = 0;
      showingDetails = false;
    }
    const wasRunning = isRunning();
    const parsedFinishedAt = next?.finishedAt ? Date.parse(next.finishedAt) : Number.NaN;
    // Prefer the server's finishedAt timestamp so reloads preserve the actual
    // command duration; otherwise freeze elapsed time at the first terminal poll.
    const stoppedAt = next && !RUNNING_STATES.includes(next.state)
      ? (Number.isFinite(parsedFinishedAt)
        ? parsedFinishedAt
        : (progress?.jobId === next.jobId && !wasRunning ? progress.stoppedAt : Date.now()))
      : null;
    progress = next ? { ...next, stoppedAt } : null;
    if (timer !== null) window.clearInterval(timer);
    timer = null;
    const running = Boolean(isRunning());
    button.classList.toggle('sidebar-update-trigger-running', running);
    if (!running && opened && document.activeElement === returnToProgress) {
      choices[0].focus({ preventScroll: true });
      choices[0].scrollIntoView({ block: 'nearest' });
    }
    returnToProgress.hidden = !running;
    if (!progress) {
      showingDetails = false;
      refreshCardVisibility();
      return;
    }
    card.dataset.state = progress.state;
    setText(progressTitle, {
      launching: 'Preparing update', running: 'Updating', success: 'Update complete',
      unchanged: 'Already up to date', partial: 'Update partly completed',
      failed: 'Update failed', unknown: 'Update status unknown',
    }[progress.state]);
    setText(progressLabel, progress.label || '');
    progressLabel.hidden = !progressLabel.textContent;
    setText(result, running ? '' : statusText);
    result.hidden = !result.textContent;
    const total = Math.max(0, Math.trunc(progress.totalSteps) || 0);
    const completed = Math.max(0, Math.min(total, Math.trunc(progress.completedSteps) || 0));
    step.textContent = running && total > completed
      ? `Step ${completed + 1} of ${total}${progress.currentTargetId ? ` · ${progress.currentTargetId}` : ''}`
      : `${completed} of ${total} steps completed`;
    stdout.textContent = String(progress.stdout || '').slice(-8000);
    stderr.textContent = String(progress.stderr || '').slice(-8000);
    stdout.hidden = !stdout.textContent;
    stderr.hidden = !stderr.textContent;
    output.hidden = stdout.hidden && stderr.hidden;
    const steps = progress.steps || [];
    const commandLines = steps.map((item) => {
      const receipt = item.receipt;
      const state = receipt?.status || (progress.currentTargetId === item.id && running ? 'running' : 'pending');
      const command = item.command ? [item.command.command, ...(item.command.args || [])].map((part) => JSON.stringify(part)).join(' ') : '';
      return [
        `${item.id}: ${state}${receipt?.exitCode != null ? ` · exit ${receipt.exitCode}` : ''}${receipt?.signal ? ` · signal ${receipt.signal}` : ''}${receipt?.afterVersion ? ` · installed ${receipt.afterVersion}` : ''}`,
        item.installedRoot ? `Installation: ${item.installedRoot}` : '',
        ...(item.coveredInstallations || []).map((covered) => `Includes ${covered.id} at ${covered.installedRoot}`), command,
      ].filter(Boolean).join('\n');
    }).join('\n\n');
    setText(commands, commandLines || 'Waiting for command results.');
    const lines = steps.filter((item) => item.receipt).map(({ id, receipt }) => [
      `${id} output`,
      receipt.stdout ? `stdout: ${String(receipt.stdout).slice(-2000)}` : '',
      receipt.stderr ? `stderr: ${String(receipt.stderr).slice(-2000)}` : '',
      receipt.error ? `error: ${String(receipt.error).slice(-600)}` : '',
    ].filter(Boolean).join('\n')).join('\n\n').slice(-8000);
    setText(receipts, lines);
    receipts.hidden = !lines;
    refreshTiming();
    refreshDetails();
    if (running) timer = window.setInterval(refreshTiming, 1000);
    refreshCardVisibility();
  }

  function refreshDetails() {
    const minimal = progress?.state === 'unchanged' && !showingDetails;
    card.dataset.details = String(showingDetails);
    details.hidden = showingDetails;
    details.setAttribute('aria-expanded', String(showingDetails));
    back.hidden = !showingDetails;
    commandResults.hidden = !showingDetails;
    result.hidden = minimal || !result.textContent;
    step.hidden = minimal;
    timing.hidden = minimal;
    track.hidden = minimal;
    heuristic.hidden = !isRunning() || minimal;
    output.hidden = (stdout.hidden && stderr.hidden) || (!isRunning() && !showingDetails)
      || (showingDetails && !isRunning() && progress?.steps?.some((item) => item.receipt));
    dismiss.hidden = Boolean(isRunning()) || showingDetails;
    setText(back, isRunning() ? 'Back to progress' : 'Back to result');
    positionCard();
  }

  function showProgress() {
    showingDetails = false;
    refreshDetails();
    details.focus({ preventScroll: true });
  }

  function position() {
    if (!opened || disposed) return;
    if (!anchorButton.isConnected || !anchorButton.getClientRects().length) {
      close({ restoreFocus: false });
      return;
    }
    const viewport = window.visualViewport;
    const margin = 8;
    const gap = 6;
    const leftEdge = (viewport?.offsetLeft ?? 0) + margin;
    const topEdge = (viewport?.offsetTop ?? 0) + margin;
    const width = viewport?.width ?? window.innerWidth;
    const height = viewport?.height ?? window.innerHeight;
    const rightEdge = leftEdge + width - margin * 2;
    const bottomEdge = topEdge + height - margin * 2;
    popup.style.maxWidth = `${Math.max(0, width - margin * 2)}px`;
    popup.style.maxHeight = `${Math.max(0, height - margin * 2)}px`;
    const anchor = anchorButton.getBoundingClientRect();
    const bounds = popup.getBoundingClientRect();
    let left = anchor.left;
    let top = anchor.top - gap - bounds.height;
    if (top < topEdge) {
      top = anchor.bottom + gap;
      if (top + bounds.height > bottomEdge) {
        top = anchor.top;
        if (anchor.right + gap + bounds.width <= rightEdge) left = anchor.right + gap;
      }
    }
    popup.style.left = `${Math.max(leftEdge, Math.min(left, rightEdge - bounds.width))}px`;
    popup.style.top = `${Math.max(topEdge, Math.min(top, bottomEdge - bounds.height))}px`;
  }

  function schedulePosition() {
    if ((!opened && card.hidden) || disposed || frame !== null) return;
    frame = window.requestAnimationFrame(() => {
      frame = null;
      position();
      positionCard();
    });
  }

  function close({ restoreFocus = true } = {}) {
    if (disposed || !opened) return;
    opened = false;
    if (frame !== null) window.cancelAnimationFrame(frame);
    frame = null;
    if (usesPopover && popup.matches(':popover-open')) popup.hidePopover();
    popup.hidden = true;
    anchorButton.setAttribute('aria-expanded', 'false');
    refreshCardVisibility();
    if (systemButton) button.hidden = !showIndicator;
    if (restoreFocus) {
      visibleTrigger(anchorButton)?.focus({ preventScroll: true });
    }
  }

  function open(index = 0) {
    if (disposed || !anchorButton.isConnected) return;
    if (!opened) {
      opened = true;
      popup.hidden = false;
      refreshCardVisibility();
      popup.scrollTop = 0;
      if (usesPopover) popup.showPopover();
      anchorButton.setAttribute('aria-expanded', 'true');
      position();
    }
    choices[index].focus({ preventScroll: true });
    choices[index].scrollIntoView({ block: 'nearest' });
  }

  function normalizeUpgradable(entries) {
    if (!Array.isArray(entries)) return [];
    const normalized = [];
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      const target = String(entry.target || '').trim();
      const label = String(entry.label || '').trim() || (target === 'pi' ? 'Pi' : target === 'webui' ? 'WebUI' : target);
      if (!target && !label) continue;
      const currentVersion = String(entry.currentVersion || '').trim();
      const latestVersion = String(entry.latestVersion || '').trim();
      const versionText = currentVersion && latestVersion
        ? `${currentVersion} → ${latestVersion}`
        : (latestVersion || 'Update available');
      const summary = currentVersion && latestVersion
        ? `${label} ${currentVersion} → ${latestVersion}`
        : latestVersion ? `${label} ${latestVersion}` : label;
      normalized.push({ target, label, currentVersion, latestVersion, versionText, summary });
    }
    return normalized;
  }

  /**
   * progress is optional: {jobId, state, label, totalSteps, completedSteps,
   * currentTargetId, startedAt, stepStartedAt, finishedAt, stdout, stderr, steps}. Timestamps are ISO
   * strings; state is launching/running/success/unchanged/partial/failed/unknown.
   * upgradable is optional: [{target, label, currentVersion, latestVersion}].
   * The parent owns result wording in statusText. Omission removes the job card.
   */
  function update({ busy = false, disabledReason = '', statusText = '', statusTone = '', progress: snapshot, upgradable = [] } = {}) {
    if (disposed) return;
    updateProgress(snapshot, statusText);
    const running = Boolean(isRunning());
    const upgradableItems = normalizeUpgradable(upgradable);
    const upgradableByTarget = new Map(upgradableItems.map((item) => [item.target, item]));
    const count = upgradableItems.length;
    setText(triggerBadge, count > 0 ? String(count) : '');
    triggerBadge.hidden = count === 0;
    button.classList.toggle('sidebar-update-trigger-has-updates', count > 0);
    setText(upgradableCount, count > 0 ? `${count} available` : '');
    upgradableCount.hidden = count === 0;
    for (const item of choices) {
      const mode = item.dataset.mode;
      const badge = choiceBadges.get(mode);
      const detail = choiceDescriptions.get(mode);
      let badgeText = '';
      if (mode === 'all') {
        badgeText = count === 1 ? '1 update' : count > 1 ? `${count} updates` : '';
      } else {
        badgeText = upgradableByTarget.get(mode)?.versionText || '';
      }
      setText(badge, badgeText);
      badge.hidden = !badgeText;
      if (badgeText) item.dataset.upgradable = 'true';
      else delete item.dataset.upgradable;
      item.setAttribute('aria-describedby', badgeText ? `${badge.id} ${detail.id}` : detail.id);
    }
    blocked = Boolean(busy || running || disabledReason);
    availability.textContent = disabledReason || (busy || running ? 'An update is in progress.' : '');
    availability.hidden = !availability.textContent;
    setText(status, statusText);
    status.hidden = !statusText;
    status.dataset.tone = ['error', 'danger', 'warning', 'success'].includes(statusTone) ? statusTone : '';
    if (systemButton) {
      const unresolved = ['partial', 'failed', 'unknown'].includes(progress?.state);
      showIndicator = Boolean(count || busy || running || unresolved || ['error', 'danger'].includes(status.dataset.tone));
      button.hidden = !showIndicator && !(opened && anchorButton === button);
    }
    for (const { trigger, attributes } of originals) {
      const descriptions = [attributes.get('aria-describedby'),
        upgradableCount.hidden ? '' : upgradableCount.id,
        availability.hidden ? '' : availability.id, status.hidden ? '' : status.id].filter(Boolean);
      if (descriptions.length) trigger.setAttribute('aria-describedby', descriptions.join(' '));
      else trigger.removeAttribute('aria-describedby');
      trigger.disabled = false;
      trigger.setAttribute('aria-disabled', 'false');
      trigger.setAttribute('aria-busy', String(Boolean(busy || running)));
      trigger.title = blocked
        ? `Updates unavailable: ${availability.textContent} Open for status.`
        : count > 0
          ? `Updates (${count} available): ${upgradableItems.map((item) => item.summary).join(', ')}`
          : 'Updates';
    }
    for (const item of choices) item.setAttribute('aria-disabled', String(blocked));
    position();
  }

  listen(details, 'click', () => {
    showingDetails = true;
    refreshDetails();
    back.focus({ preventScroll: true });
  });
  listen(back, 'click', showProgress);
  listen(returnToProgress, 'click', () => {
    if (!isRunning()) return;
    close({ restoreFocus: false });
    showProgress();
  });
  listen(dismiss, 'click', () => {
    if (!progress || isRunning()) return;
    rememberDismissedJob(progress.jobId);
    refreshCardVisibility();
    visibleTrigger()?.focus({ preventScroll: true });
  });
  for (const trigger of triggers) {
    listen(trigger, 'click', () => {
      if (opened && anchorButton === trigger) return close();
      close({ restoreFocus: false });
      anchorButton = trigger;
      open();
    });
    listen(trigger, 'keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      event.stopPropagation();
      anchorButton = trigger;
      open(event.key === 'ArrowUp' ? choices.length - 1 : 0);
    });
  }
  listen(menu, 'click', (event) => {
    const item = event.target.closest('[role="menuitem"]');
    if (!opened || blocked || !choices.includes(item)) return;
    const mode = item.dataset.mode;
    close();
    onSelect(mode);
  });
  listen(menu, 'keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const index = choices.indexOf(document.activeElement);
    let next;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = choices.length - 1;
    else if (event.key === 'ArrowDown') next = (index + 1) % choices.length;
    else if (event.key === 'ArrowUp') next = (index - 1 + choices.length) % choices.length;
    else if (event.key === 'Tab') {
      if (!event.shiftKey && !returnToProgress.hidden) {
        event.preventDefault();
        returnToProgress.focus({ preventScroll: true });
        returnToProgress.scrollIntoView({ block: 'nearest' });
        return;
      }
      close();
      return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
    choices[next].focus({ preventScroll: true });
    choices[next].scrollIntoView({ block: 'nearest' });
  });
  listen(returnToProgress, 'keydown', (event) => {
    if (event.key !== 'Tab') return;
    event.preventDefault();
    if (event.shiftKey) {
      choices.at(-1).focus({ preventScroll: true });
      choices.at(-1).scrollIntoView({ block: 'nearest' });
    }
    else close();
  });
  listen(document, 'keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!opened && showingDetails && !card.hidden && card.contains(document.activeElement)) {
      event.preventDefault();
      event.stopPropagation();
      showProgress();
      return;
    }
    if (!opened) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }, { capture: true });
  listen(document, 'pointerdown', (event) => {
    if (opened && !popup.contains(event.target) && !anchorButton.contains(event.target)) close({ restoreFocus: false });
  }, { capture: true });
  listen(document, 'focusin', (event) => {
    if (opened && !popup.contains(event.target) && !anchorButton.contains(event.target)) close({ restoreFocus: false });
  });
  listen(window, 'resize', schedulePosition, { passive: true });
  listen(document, 'scroll', schedulePosition, { passive: true, capture: true });
  if (window.visualViewport) {
    listen(window.visualViewport, 'resize', schedulePosition, { passive: true });
    listen(window.visualViewport, 'scroll', schedulePosition, { passive: true });
  }
  const observer = new window.ResizeObserver(schedulePosition);
  observer.observe(popup);
  for (const trigger of triggers) observer.observe(trigger);
  observer.observe(card);

  function dispose() {
    if (disposed) return;
    close();
    disposed = true;
    if (frame !== null) window.cancelAnimationFrame(frame);
    if (timer !== null) window.clearInterval(timer);
    frame = null;
    timer = null;
    lifetime.abort();
    observer.disconnect();
    popup.remove();
    card.remove();
    triggerBadge.remove();
    for (const { trigger, attributes, hadTriggerClass } of originals) {
      trigger.classList.remove('sidebar-update-trigger-running', 'sidebar-update-trigger-has-updates');
      if (!hadTriggerClass) trigger.classList.remove('sidebar-update-trigger');
      for (const [name, value] of attributes) {
        if (value === null) trigger.removeAttribute(name);
        else trigger.setAttribute(name, value);
      }
    }
  }

  syncHost();
  update();
  return { update, close, dispose, syncHost };
}
