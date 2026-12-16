const SECTIONS = ['working', 'settled'];
const LABELS = { working: 'Working', settled: 'Settled' };
const EMPTY = { working: 'No active runs', settled: 'No settled threads' };
let nextInstance = 0;

function countLabel(value) {
  if (!Number.isSafeInteger(value) || value < 0) return '0';
  return value > 999 ? '999+' : String(value);
}

function caret(document) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'session-shelf-chevron');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'm9 5 7 7-7 7');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

/**
 * Hosts caller-owned canonical rows in three independently scrolling lists:
 * an unnamed, always visible top list, then Working and Settled anchored at the
 * bottom. Toggle callbacks request a change; the caller applies it with update.
 * Move rows out of the slots before dispose to keep them mounted.
 */
export function createSessionShelves({ document, onToggle } = {}) {
  const element = document.createElement('div');
  element.className = 'session-shelves';
  const slots = {};
  const controls = {};
  const expanded = { working: true, settled: false };
  let disposed = false;

  const top = document.createElement('div');
  top.className = 'session-shelf-body session-shelf-top';
  top.dataset.sessionShelfBody = 'top';
  element.append(top);
  slots.top = top;

  for (const section of SECTIONS) {
    let prefix;
    do {
      prefix = `session-shelf-${++nextInstance}`;
    } while (document.getElementById(`${prefix}-label`) || document.getElementById(`${prefix}-body`));

    const region = document.createElement('section');
    region.className = 'session-shelf';
    region.dataset.sessionShelf = section;
    region.setAttribute('aria-labelledby', `${prefix}-label`);

    const header = document.createElement('button');
    header.type = 'button';
    header.className = 'session-shelf-header';
    header.dataset.sessionShelfToggle = section;
    header.setAttribute('aria-controls', `${prefix}-body`);
    header.setAttribute('aria-expanded', String(expanded[section]));

    const label = document.createElement('span');
    label.id = `${prefix}-label`;
    label.className = 'session-shelf-label';
    label.textContent = LABELS[section];
    const count = document.createElement('span');
    count.className = 'session-shelf-count';
    count.textContent = '0';
    header.append(caret(document), label, count);

    const body = document.createElement('div');
    body.id = `${prefix}-body`;
    body.className = 'session-shelf-body';
    body.dataset.sessionShelfBody = section;
    body.hidden = !expanded[section];
    const empty = document.createElement('p');
    empty.className = 'session-shelf-empty';
    empty.textContent = EMPTY[section];
    empty.hidden = true;
    region.append(header, body);
    element.append(region);
    slots[section] = body;

    const toggle = () => {
      if (!disposed) onToggle?.(section, !expanded[section]);
    };
    header.addEventListener('click', toggle);
    controls[section] = { header, count, toggle, empty };
  }

  function update({ counts = {}, expanded: nextExpanded = {}, historyStatus } = {}) {
    if (disposed) return;
    for (const section of SECTIONS) {
      const { header, count, empty } = controls[section];
      const body = slots[section];
      if (Object.hasOwn(counts, section)) {
        const waiting = section === 'settled' && historyStatus === 'loading' && counts.settled === 0;
        const failed = section === 'settled' && historyStatus === 'failed';
        count.textContent = waiting ? '…' : failed ? '!' : countLabel(counts[section]);
        if (waiting || failed) {
          header.title = waiting ? 'Loading saved sessions…' : 'Could not load saved sessions. Expand to retry.';
          header.setAttribute('aria-label', LABELS[section] + ', ' + header.title);
        } else {
          header.removeAttribute('title');
          header.removeAttribute('aria-label');
        }
        // A loading or failed history already shows its own status row.
        const showEmpty = counts[section] === 0 && !waiting && !failed && !(section === 'settled' && historyStatus === 'loading');
        empty.hidden = !showEmpty;
        if (showEmpty && empty.parentElement !== body) body.prepend(empty);
        else if (!showEmpty) empty.remove();
      }
      if (typeof nextExpanded[section] !== 'boolean') continue;
      expanded[section] = nextExpanded[section];
      if (!expanded[section] && body.contains(document.activeElement)) header.focus({ preventScroll: true });
      header.setAttribute('aria-expanded', String(expanded[section]));
      body.hidden = !expanded[section];
    }
  }

  /** Scroll offsets of each list, keyed by section, for redraws and reloads. */
  function scrollPositions() {
    return { top: top.scrollTop, working: slots.working.scrollTop, settled: slots.settled.scrollTop };
  }

  function restoreScrollPositions(positions = {}) {
    for (const section of ['top', ...SECTIONS]) {
      if (Number.isFinite(positions[section])) slots[section].scrollTop = positions[section];
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const section of SECTIONS) {
      const { header, toggle } = controls[section];
      header.removeEventListener('click', toggle);
    }
    element.remove();
  }

  return { element, slots, update, scrollPositions, restoreScrollPositions, dispose };
}
