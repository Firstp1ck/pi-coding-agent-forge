const ICONS = {
  open: 'M4 5h16v12H9l-5 4zM8 9h8m-8 4h5',
  resume: 'M4 4v6h6M4 10a8 8 0 1 1 1 7',
  pin: 'M15 3l6 6-3 1-4 4v4l-8-8h4l4-4zM10 14l-7 7',
  rename: 'm4 16 12-12a3 3 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  settle: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0m-13 0 3 3 5-6',
  unsettle: 'M4 4v6h6M4 10a8 8 0 1 1 1 7',
  stop: 'M5 5h14v14H5z',
  close: 'M6 6l12 12M6 18 18 6',
  remove: 'M3 6h18M9 6V3h6v3m-10 0 1.5 15h11L19 6m-9 4v7m4-7v7',
  split: 'M4 5h16v14H4zM12 5v14',
  summary: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  menu: 'M12 5.5a.75.75 0 1 0 0 1.5a.75.75 0 1 0 0-1.5M12 11.25a.75.75 0 1 0 0 1.5a.75.75 0 1 0 0-1.5M12 17a.75.75 0 1 0 0 1.5a.75.75 0 1 0 0-1.5',
};

const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP_PX = 9;
const VIEWPORT_MARGIN_PX = 5;

export function sessionMenuIcon(document, name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'session-menu-icon');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name] || ICONS.open);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

/**
 * Context menu for sidebar rows and groups. Rows carry `data-sidebar-key`.
 * Opening the menu never selects or launches its target.
 *
 * @param {object} options
 * @param {Document} options.document
 * @param {HTMLElement} options.root delegated event root that contains the rows
 * @param {(key: string) => ({ heading: string, items: Array<object> } | null)} options.describe
 *   menu content for a key; items are `{ id, label, icon, danger, disabled, separator, run }`
 * @param {(key: string) => HTMLElement | null} options.findControl the row's focusable control
 * @param {(key: string) => HTMLElement | null} [options.fallbackFocus] focus after the target vanished
 * @param {(key: string | null) => void} [options.onOpenChange]
 */
export function createSessionContextMenu({ document, root, describe, findControl, findTrigger, fallbackFocus, onOpenChange } = {}) {
  const view = document.defaultView;
  const menu = document.createElement('div');
  menu.className = 'session-context-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  document.body.append(menu);

  let targetKey = null;
  let anchor = null;
  let scrollSnapshot = null;
  let press = null;
  let held = false;
  let openedViaTrigger = false;
  let disposed = false;

  const rowFor = node => node?.closest?.('[data-sidebar-key]');
  const keyFor = row => row?.dataset?.sidebarKey || null;
  const hasFocus = () => menu.contains(document.activeElement);

  function enabledItems() {
    return [...menu.querySelectorAll('[role="menuitem"]:not([disabled])')];
  }

  function markTarget() {
    for (const node of root.querySelectorAll('.session-context-target')) node.classList.remove('session-context-target');
    if (!targetKey) return;
    const control = findControl(targetKey);
    rowFor(control)?.classList.add('session-context-target');
  }

  function build(content, focusId) {
    menu.replaceChildren();
    menu.setAttribute('aria-label', `Actions for ${content.heading}`);
    const heading = document.createElement('div');
    heading.className = 'session-context-heading';
    heading.setAttribute('aria-hidden', 'true');
    heading.textContent = content.heading;
    menu.append(heading);
    for (const item of content.items) {
      if (item.separator) {
        const rule = document.createElement('div');
        rule.className = 'session-context-rule';
        rule.setAttribute('role', 'separator');
        menu.append(rule);
        continue;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.tabIndex = -1;
      button.dataset.menuItem = item.id;
      button.className = `session-context-item${item.danger ? ' session-context-danger' : ''}`;
      button.disabled = item.disabled === true;
      if (item.title) button.title = item.title;
      button.append(sessionMenuIcon(document, item.icon), document.createTextNode(item.label));
      button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (button.disabled) return;
        close({ restoreFocus: true });
        item.run?.();
      });
      menu.append(button);
    }
    const items = enabledItems();
    const focusTarget = items.find(item => item.dataset.menuItem === focusId) || items[0] || null;
    return focusTarget;
  }

  function position() {
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const viewportWidth = view.innerWidth;
    const viewportHeight = view.innerHeight;
    const left = Math.max(VIEWPORT_MARGIN_PX, Math.min(anchor.x, viewportWidth - width - VIEWPORT_MARGIN_PX));
    const top = Math.max(VIEWPORT_MARGIN_PX, Math.min(anchor.y, viewportHeight - height - VIEWPORT_MARGIN_PX));
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function scrollers(row) {
    const result = [];
    for (let node = row?.parentElement; node && node !== document.body; node = node.parentElement) {
      if (node.scrollHeight > node.clientHeight) result.push([node, node.scrollTop]);
    }
    return result;
  }

  function open(key, point = null, { viaTrigger = false } = {}) {
    if (disposed || !key) return false;
    const content = describe(key);
    const control = findControl(key) || (viaTrigger ? findTrigger?.(key) : null);
    if (!content || !control) return false;
    close();
    targetKey = key;
    openedViaTrigger = Boolean(viaTrigger);
    const row = rowFor(control) || control;
    const rect = row.getBoundingClientRect();
    anchor = point && Number.isFinite(point.x) && Number.isFinite(point.y)
      ? { x: point.x, y: point.y }
      : { x: Math.max(rect.left, rect.right - 42), y: rect.top + Math.min(15, rect.height / 2) };
    scrollSnapshot = scrollers(row);
    const focusTarget = build(content);
    menu.hidden = false;
    position();
    markTarget();
    onOpenChange?.(targetKey);
    focusTarget?.focus({ preventScroll: true });
    return true;
  }

  /** Closes the menu. Focus returns to the row only when the menu held it. */
  function close({ restoreFocus = false } = {}) {
    if (menu.hidden && !targetKey) return;
    const key = targetKey;
    const viaTrigger = openedViaTrigger;
    const returnFocus = restoreFocus || hasFocus();
    menu.hidden = true;
    menu.replaceChildren();
    targetKey = null;
    anchor = null;
    scrollSnapshot = null;
    openedViaTrigger = false;
    markTarget();
    onOpenChange?.(null);
    if (returnFocus && key) {
      const control = (viaTrigger ? findTrigger?.(key) : null) || findControl(key) || fallbackFocus?.(key) || null;
      control?.focus({ preventScroll: true });
      control?.scrollIntoView?.({ block: 'nearest' });
    }
  }

  /** Call after the host redraws rows. Keeps the menu on a surviving target. */
  function refresh() {
    if (!targetKey || disposed) return;
    const control = findControl(targetKey);
    const content = control ? describe(targetKey) : null;
    if (!content) {
      const key = targetKey;
      const hadFocus = hasFocus();
      close();
      if (hadFocus) (findControl(key) || fallbackFocus?.(key))?.focus({ preventScroll: true });
      return;
    }
    const focusedId = document.activeElement?.dataset?.menuItem;
    const hadFocus = hasFocus();
    const focusTarget = build(content, focusedId);
    position();
    markTarget();
    if (hadFocus) focusTarget?.focus({ preventScroll: true });
    scrollSnapshot = scrollers(rowFor(control) || control);
  }

  function cancelPress() {
    if (press) view.clearTimeout(press.timer);
    press = null;
  }

  function onContextMenu(event) {
    const key = keyFor(rowFor(event.target));
    if (!key) return;
    event.preventDefault();
    cancelPress();
    // Touch browsers also fire contextmenu after the long press opened it.
    if (held && targetKey === key) return;
    open(key, { x: event.clientX, y: event.clientY });
  }

  function onPointerDown(event) {
    held = false;
    cancelPress();
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    if (event.target?.closest?.('[data-sidebar-menu-trigger], [data-settlement-action]')) return;
    const key = keyFor(rowFor(event.target));
    if (!key) return;
    const start = { x: event.clientX, y: event.clientY };
    press = {
      start,
      timer: view.setTimeout(() => {
        press = null;
        held = true;
        open(key, start);
      }, LONG_PRESS_MS),
    };
  }

  function onPointerMove(event) {
    if (press && Math.hypot(event.clientX - press.start.x, event.clientY - press.start.y) > LONG_PRESS_SLOP_PX) cancelPress();
  }

  function onClickCapture(event) {
    if (!held) return;
    held = false;
    event.preventDefault();
    event.stopPropagation();
  }

  function onKeyDown(event) {
    // A keyboard activation is never the synthetic tap after a long press.
    held = false;
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    const key = keyFor(rowFor(event.target));
    if (!key) return;
    event.preventDefault();
    event.stopPropagation();
    open(key);
  }

  function onMenuKeyDown(event) {
    const items = enabledItems();
    const index = items.indexOf(document.activeElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close({ restoreFocus: true });
      return;
    }
    if (event.key === 'Tab') {
      // Return to the row first so Tab continues from the target, as for any popup menu.
      close({ restoreFocus: true });
      return;
    }
    const next = { ArrowDown: index + 1, ArrowUp: index < 0 ? items.length - 1 : index - 1, Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined || !items.length) return;
    event.preventDefault();
    items[(next + items.length) % items.length].focus({ preventScroll: true });
  }

  function onDocumentPointerDown(event) {
    if (menu.hidden || menu.contains(event.target)) return;
    const trigger = event.target?.closest?.('[data-sidebar-menu-trigger]');
    if (trigger && trigger.dataset.sidebarMenuTrigger === targetKey) return;
    close();
  }

  function onScroll(event) {
    cancelPress();
    if (menu.hidden || !scrollSnapshot) return;
    const entry = scrollSnapshot.find(([node]) => node === event.target);
    if (entry && entry[0].scrollTop !== entry[1]) close();
  }

  const onResize = () => close();
  const onBlur = () => cancelPress();

  root.addEventListener('contextmenu', onContextMenu);
  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('pointermove', onPointerMove);
  for (const type of ['pointerup', 'pointercancel']) root.addEventListener(type, cancelPress, true);
  root.addEventListener('click', onClickCapture, true);
  root.addEventListener('keydown', onKeyDown);
  menu.addEventListener('keydown', onMenuKeyDown);
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  document.addEventListener('scroll', onScroll, true);
  view.addEventListener('resize', onResize);
  view.addEventListener('blur', onBlur);

  function dispose() {
    if (disposed) return;
    close();
    disposed = true;
    cancelPress();
    root.removeEventListener('contextmenu', onContextMenu);
    root.removeEventListener('pointerdown', onPointerDown);
    root.removeEventListener('pointermove', onPointerMove);
    for (const type of ['pointerup', 'pointercancel']) root.removeEventListener(type, cancelPress, true);
    root.removeEventListener('click', onClickCapture, true);
    root.removeEventListener('keydown', onKeyDown);
    menu.removeEventListener('keydown', onMenuKeyDown);
    document.removeEventListener('pointerdown', onDocumentPointerDown, true);
    document.removeEventListener('scroll', onScroll, true);
    view.removeEventListener('resize', onResize);
    view.removeEventListener('blur', onBlur);
    menu.remove();
  }

  return {
    element: menu,
    open,
    close,
    refresh,
    dispose,
    get targetKey() { return targetKey; },
    isOpen: () => !menu.hidden,
  };
}
