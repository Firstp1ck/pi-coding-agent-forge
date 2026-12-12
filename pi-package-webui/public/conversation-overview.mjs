import { applyUsagePace } from './activity-usage-controller.mjs';

/** Creates a nonmodal summary. The caller supplies snapshots and authorizes actions. */
export function createConversationOverview({ document, onClose, onAction }) {
  let disposed = false;
  let open = false;
  let target;
  const sections = new Map();
  const actions = new WeakMap();

  function node(tag, className, text) {
    const result = document.createElement(tag);
    result.className = className;
    if (text !== undefined) result.textContent = text;
    return result;
  }

  const element = node('section', 'conversation-overview');
  element.setAttribute('role', 'region');
  element.setAttribute('aria-label', 'Conversation overview');
  element.hidden = true;
  element.inert = true;
  const header = node('header', 'conversation-overview-header');
  const heading = node('div', 'conversation-overview-heading');
  const title = node('strong', 'conversation-overview-title');
  const plainContext = node('span', 'conversation-overview-caption');
  const context = node('button', 'conversation-overview-context');
  context.type = 'button';
  context.setAttribute('aria-label', 'Open files');
  context.dataset.tooltip = 'Open files';
  heading.append(title, context, plainContext);
  const close = node('button', 'conversation-overview-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close conversation overview');
  close.dataset.tooltip = 'Close conversation overview';
  header.append(heading, close);
  const launcher = node('div', 'overview-launcher');
  const split = node('div', 'overview-editor-split');
  const launch = node('button', 'overview-editor-open');
  const launchLabel = node('span', 'overview-editor-name');
  launch.append(launchLabel);
  const toggle = node('button', 'overview-editor-toggle', '⌄');
  launch.type = toggle.type = 'button';
  toggle.setAttribute('aria-label', 'Choose a workspace application');
  toggle.dataset.tooltip = 'Choose an editor or file manager';
  const choices = node('div', 'overview-editor-choices');
  choices.id = 'overviewEditorChoices';
  toggle.setAttribute('aria-controls', choices.id);
  const notice = node('div', 'conversation-overview-detail');
  notice.setAttribute('role', 'status');
  split.append(launch, toggle);
  launcher.append(split, choices, notice);
  let lastEditors;

  choices.setAttribute('popover', 'manual');
  const viewport = document.defaultView;
  function positionEditors() {
    if (choices.hidden) return;
    const rect = split.getBoundingClientRect();
    const above = rect.top - 12;
    const below = viewport.innerHeight - rect.bottom - 12;
    const flip = below < choices.scrollHeight && above > below;
    choices.style.width = `${rect.width}px`;
    choices.style.left = `${rect.left}px`;
    choices.style.maxHeight = `${Math.max(0, flip ? above : below)}px`;
    choices.style.top = `${flip ? rect.top - choices.offsetHeight - 4 : rect.bottom + 4}px`;
  }
  function expandEditors(expand) {
    if (expand) {
      choices.hidden = false;
      choices.showPopover?.();
      positionEditors();
      viewport.addEventListener('resize', positionEditors);
      document.addEventListener('scroll', positionEditors, true);
    } else {
      choices.hidePopover?.();
      viewport.removeEventListener('resize', positionEditors);
      document.removeEventListener('scroll', positionEditors, true);
    }
    choices.hidden = !expand;
    toggle.setAttribute('aria-expanded', String(expand));
  }
  expandEditors(false);

  function updateEditors(state) {
    setOptionalText(notice, state?.error);
    launcher.hidden = !state?.choices?.length && !state?.error;
    split.hidden = !state?.choices?.length;
    if (split.hidden) return expandEditors(false);
    const selected = state.choices.find(choice => choice.id === state.preferred) || state.choices[0];
    launchLabel.textContent = state.busy ? 'Opening…' : `Open in ${selected.label}`;
    launch.dataset.editor = selected.id;
    launch.dataset.tooltip = `Open the workspace folder in ${selected.label}`;
    launch.disabled = toggle.disabled = !!state.busy;
    toggle.hidden = state.choices.length < 2;
    if (lastEditors === state.choices) return;
    lastEditors = state.choices;
    expandEditors(false);
    choices.replaceChildren();
    for (const { id, label } of state.choices) {
      const option = node('button', 'overview-editor-option');
      option.append(node('span', 'overview-editor-name', label));
      option.type = 'button';
      option.dataset.editor = id;
      option.dataset.tooltip = `Open the workspace folder in ${label}`;
      choices.append(option);
    }
  }

  function dismissEditors(event) {
    if (!choices.hidden && !launcher.contains(event.target)) expandEditors(false);
  }
  const content = node('div', 'conversation-overview-content');
  element.append(header, content);

  function interactive() {
    return !disposed && open && element.isConnected && !element.closest('[hidden], [inert]');
  }

  function hide() {
    open = false;
    expandEditors(false);
    element.hidden = true;
    element.inert = true;
  }

  function requestClose() {
    if (!interactive()) return;
    hide();
    onClose?.();
  }

  function handleClick(event) {
    if (!interactive()) return;
    const button = event.target.closest('button');
    if (!button || button.disabled || button.closest('[hidden], [inert]')) return;
    if (button === close) return requestClose();
    if (button === toggle) return expandEditors(choices.hidden);
    if (button.dataset.editor && launcher.contains(button)) {
      expandEditors(false);
      if (button !== launch) launch.focus({ preventScroll: true });
      return onAction?.(`editor:${button.dataset.editor}`, target);
    }
    const item = actions.get(button);
    if (item?.actionId) onAction?.(item.actionId, target, button);
  }

  function handleKeydown(event) {
    if (event.key !== 'Escape' || event.defaultPrevented || !interactive()) return;
    if (document.body.classList.contains('footer-model-picker-open')) return;
    const active = document.activeElement;
    const hostId = element.parentElement?.id;
    const onTrigger = !!hostId && active?.getAttribute?.('aria-controls') === hostId;
    if (!element.contains(active) && !onTrigger) return;
    event.preventDefault();
    event.stopPropagation();
    if (!choices.hidden) {
      expandEditors(false);
      toggle.focus({ preventScroll: true });
      return;
    }
    requestClose();
  }

  element.addEventListener('click', handleClick);
  document.addEventListener('keydown', handleKeydown);
  document.addEventListener('pointerdown', dismissEditors, true);
  document.addEventListener('focusin', dismissEditors, true);

  function createItem() {
    const row = node('div', 'conversation-overview-item');
    const summary = node('span', 'conversation-overview-summary');
    const label = node('span', 'conversation-overview-label');
    const value = node('span', 'conversation-overview-value');
    summary.append(label, value);
    const action = node('button', 'conversation-overview-action');
    action.type = 'button';
    const detail = node('span', 'conversation-overview-detail');
    const reason = node('span', 'conversation-overview-reason');
    const progress = node('div', 'conversation-overview-progress');
    progress.setAttribute('role', 'progressbar');
    progress.setAttribute('aria-valuemin', '0');
    progress.setAttribute('aria-valuemax', '100');
    const fill = node('span', 'conversation-overview-progress-fill');
    progress.append(fill);
    row.append(summary, action, progress, detail, reason);
    const item = { row, summary, label, value, action, detail, reason, progress, fill, actionId: null };
    actions.set(action, item);
    return item;
  }

  function setOptionalText(element, text) {
    element.textContent = text ?? '';
    element.hidden = !element.textContent;
  }

  function updateItem(item, snapshot) {
    item.row.dataset.item = snapshot.id;
    item.row.classList.toggle('overview-primary', !!snapshot.primary);
    item.label.textContent = snapshot.label || 'Unknown';
    item.value.hidden = !!snapshot.primary;
    item.value.textContent = snapshot.primary ? '' : snapshot.value === '' || snapshot.value == null ? 'Unknown' : snapshot.value;
    if (snapshot.stats?.added || snapshot.stats?.removed) {
      item.value.append(node('span', 'overview-added', `+${snapshot.stats.added}`),
        node('span', 'overview-removed', `−${snapshot.stats.removed}`));
    }
    setOptionalText(item.detail, snapshot.detail);
    setOptionalText(item.reason, snapshot.reason);
    if (snapshot.actionId && item.summary.parentNode !== item.action) item.action.append(item.summary);
    if (!snapshot.actionId && item.summary.parentNode !== item.row) item.row.prepend(item.summary);
    item.actionId = snapshot.actionId;
    item.action.hidden = !snapshot.actionId;
    item.action.disabled = !!snapshot.disabled;
    const name = snapshot.primary ? snapshot.label : `Open ${item.label.textContent}`;
    item.action.setAttribute('aria-label', name);
    item.action.dataset.tooltip = snapshot.reason || snapshot.tooltip || name;
    if (['workspace:branch', 'workspace:model', 'workspace:effort'].includes(snapshot.actionId)) {
      item.action.dataset.picker = snapshot.id;
    } else delete item.action.dataset.picker;
    if (snapshot.disabled && snapshot.reason) item.action.setAttribute('aria-description', snapshot.reason);
    else item.action.removeAttribute('aria-description');
    const hasProgress = Number.isFinite(snapshot.progress);
    item.progress.hidden = !hasProgress;
    applyUsagePace(item.progress, snapshot.pace);
    if (hasProgress) {
      const percent = Math.min(100, Math.max(0, snapshot.progress));
      item.progress.setAttribute('aria-label', item.label.textContent);
      item.progress.setAttribute('aria-valuenow', String(percent));
      item.fill.style.width = `${percent}%`;
    } else {
      item.progress.removeAttribute('aria-valuenow');
      item.fill.style.width = '';
    }
  }

  function place(parent, child, index) {
    const next = parent.children[index] ?? null;
    if (next === child) return;
    // Native moves retain focus without needing a focus call on modern browsers.
    if (parent.moveBefore && child.parentNode === parent) parent.moveBefore(child, next);
    else parent.insertBefore(child, next);
  }

  function update(snapshot = {}) {
    if (disposed) return;
    const focused = element.contains(document.activeElement) ? document.activeElement : null;
    if (!snapshot.open || target?.cwd !== snapshot.target?.cwd || target?.tabId !== snapshot.target?.tabId
        || target?.draftId !== snapshot.target?.draftId || target?.generation !== snapshot.target?.generation) expandEditors(false);
    target = snapshot.target;
    updateEditors(snapshot.editors);
    title.textContent = snapshot.title || 'Overview';
    setOptionalText(context, snapshot.contextAction ? snapshot.context : '');
    setOptionalText(plainContext, snapshot.contextAction ? '' : snapshot.context);
    context.dataset.tooltip = snapshot.context ? `Open files in ${snapshot.context}` : 'Open files';
    actions.set(context, { actionId: snapshot.contextAction });
    element.classList.toggle('overview-interactive', !!snapshot.collapsible);
    const activeSections = new Set();
    for (const [sectionIndex, data] of (snapshot.sections ?? []).entries()) {
      activeSections.add(data.id);
      let section = sections.get(data.id);
      if (!section) {
        const root = node('section', 'conversation-overview-section');
        const label = node('h3', 'conversation-overview-section-title');
        const items = node('div', 'conversation-overview-items');
        root.dataset.section = data.id;
        const body = node('div', 'overview-section-body');
        body.append(items);
        if (data.id === 'workspace') body.append(launcher);
        const bar = node('div', 'overview-section-bar');
        const refresh = node('button', 'overview-refresh');
        refresh.type = 'button';
        refresh.append(node('span', 'overview-refresh-icon'));
        refresh.setAttribute('aria-label', 'Refresh provider limits');
        refresh.dataset.tooltip = 'Refresh provider limits';
        if (snapshot.collapsible) {
          const toggleSection = node('button', 'overview-section-toggle');
          toggleSection.type = 'button';
          toggleSection.setAttribute('aria-expanded', 'true');
          toggleSection.addEventListener('click', () => {
            if (body.contains(launcher)) expandEditors(false);
            body.hidden = !body.hidden;
            toggleSection.setAttribute('aria-expanded', String(!body.hidden));
          });
          toggleSection.append(label);
          bar.append(toggleSection, refresh);
        } else bar.append(label);
        root.append(bar, body);
        section = { root, label, items, refresh, entries: new Map() };
        sections.set(data.id, section);
      }
      setOptionalText(section.label, data.label);
      section.refresh.hidden = !data.refresh;
      section.refresh.disabled = !!data.loading;
      if (data.refresh) actions.set(section.refresh, { actionId: `workspace:${data.refresh}` });
      const activeItems = new Set();
      for (const [itemIndex, dataItem] of (data.items ?? []).entries()) {
        activeItems.add(dataItem.id);
        let item = section.entries.get(dataItem.id);
        if (!item) {
          item = createItem();
          section.entries.set(dataItem.id, item);
        }
        updateItem(item, dataItem);
        place(section.items, item.row, itemIndex);
      }
      for (const [id, item] of section.entries) {
        if (activeItems.has(id)) continue;
        actions.delete(item.action);
        item.row.remove();
        section.entries.delete(id);
      }
      place(content, section.root, sectionIndex);
    }
    for (const [id, section] of sections) {
      if (activeSections.has(id)) continue;
      for (const item of section.entries.values()) actions.delete(item.action);
      section.root.remove();
      sections.delete(id);
    }
    open = !!snapshot.open;
    element.hidden = !open;
    element.inert = !open;
    if (!choices.hidden) positionEditors();
    // Only repair focus lost by a DOM move, never focus a newly opened card.
    if (open && focused?.isConnected && document.activeElement === document.body && !focused.disabled && !focused.hidden) {
      focused.focus({ preventScroll: true });
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    hide();
    target = undefined;
    element.removeEventListener('click', handleClick);
    document.removeEventListener('keydown', handleKeydown);
    document.removeEventListener('pointerdown', dismissEditors, true);
    document.removeEventListener('focusin', dismissEditors, true);
    sections.clear();
    element.remove();
  }

  return { element, update, dispose };
}
