export const NAVIGATION_WIDTH_MIN = 180;
export const NAVIGATION_WIDTH_MAX = 420;
export const NAVIGATION_WIDTH_DEFAULT = 202;

/** Resize presentation immediately; persist only explicit completed changes. */
export function createNavigationResize({ element, handle, onCommit }) {
  const view = element.ownerDocument.defaultView;
  let preferred = NAVIGATION_WIDTH_DEFAULT;
  let drag = null;
  let enabled = false;
  let disposed = false;
  let observedWidth = null;
  let observedWindowWidth = null;
  let lastWidth = null;
  let lastMax = null;
  const removers = [];
  const containerWidth = () => {
    const winWidth = view?.innerWidth ?? null;
    if (observedWidth !== null && observedWindowWidth === winWidth) return observedWidth;
    const measured = element.getBoundingClientRect().width;
    if (measured > 0) {
      observedWidth = measured;
      observedWindowWidth = winWidth;
    }
    return measured;
  };
  const limitFor = (available) => Math.max(NAVIGATION_WIDTH_MIN,
    Math.min(NAVIGATION_WIDTH_MAX, Math.floor(available - 46 - 480)));
  const limit = () => limitFor(containerWidth());
  const clamp = (value, max = limit()) => Math.max(NAVIGATION_WIDTH_MIN, Math.min(max, Math.round(value)));
  const width = (max = limit()) => clamp(drag?.width ?? preferred, max);
  function render({ measure = false } = {}) {
    if (measure) {
      const measured = element.getBoundingClientRect().width;
      if (measured > 0) observedWidth = measured;
    }
    const max = limit();
    const current = width(max);
    if (current === lastWidth && max === lastMax) return;
    if (current !== lastWidth) {
      element.style.setProperty('--focused-navigation-width', `${current}px`);
      handle.setAttribute('aria-valuenow', String(current));
      handle.setAttribute('aria-valuetext', `${current} pixels`);
    }
    if (lastMax === null) handle.setAttribute('aria-valuemin', String(NAVIGATION_WIDTH_MIN));
    if (max !== lastMax) handle.setAttribute('aria-valuemax', String(max));
    lastWidth = current;
    lastMax = max;
  }
  function listen(type, callback) {
    handle.addEventListener(type, callback);
    removers.push(() => handle.removeEventListener(type, callback));
  }
  function finish(commit) {
    if (!drag) return;
    const current = drag;
    drag = null;
    element.ownerDocument.removeEventListener('keydown', cancelDragOnEscape, true);
    element.classList.remove('focused-navigation-resizing');
    if (handle.hasPointerCapture(current.pointerId)) handle.releasePointerCapture(current.pointerId);
    if (commit && clamp(current.width) !== current.start) save(clamp(current.width));
    else render();
  }
  function save(value) {
    const previous = preferred;
    preferred = value;
    if (onCommit?.(value) === false) preferred = previous;
    render();
  }
  function cancelDragOnEscape(event) {
    if (!drag || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    finish(false);
  }
  listen('pointerdown', event => {
    if (!enabled || event.button !== 0 || drag) return;
    event.preventDefault();
    handle.focus({ preventScroll: true });
    const measured = element.getBoundingClientRect().width;
    if (measured > 0) observedWidth = measured;
    const current = width();
    drag = { pointerId: event.pointerId, x: event.clientX, start: current, width: current };
    handle.setPointerCapture(event.pointerId);
    element.ownerDocument.addEventListener('keydown', cancelDragOnEscape, true);
    element.classList.add('focused-navigation-resizing');
  });
  listen('pointermove', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.width = clamp(drag.start + event.clientX - drag.x);
    render();
  });
  listen('pointerup', event => {
    if (drag?.pointerId === event.pointerId) finish(true);
  });
  listen('pointercancel', event => {
    if (drag?.pointerId === event.pointerId) finish(false);
  });
  listen('lostpointercapture', () => finish(false));
  listen('dblclick', event => {
    if (!enabled) return;
    event.preventDefault();
    finish(false);
    save(NAVIGATION_WIDTH_DEFAULT);
  });
  listen('keydown', event => {
    if (!enabled) return;
    if (drag || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const measured = element.getBoundingClientRect().width;
    if (measured > 0) observedWidth = measured;
    const max = limit();
    const step = event.shiftKey ? 50 : 10;
    const next = event.key === 'Home' ? NAVIGATION_WIDTH_MIN : event.key === 'End' ? max
      : width(max) + (event.key === 'ArrowLeft' ? -step : step);
    save(clamp(next, max));
  });
  const observer = new view.ResizeObserver((entries) => {
    const entry = entries?.[entries.length - 1];
    const nextWidth = entry?.borderBoxSize?.[0]?.inlineSize ?? entry?.contentRect?.width;
    if (Number.isFinite(nextWidth) && nextWidth > 0) {
      observedWidth = nextWidth;
      observedWindowWidth = view?.innerWidth ?? null;
    }
    render();
  });
  observer.observe(element);
  return {
    update({ navigationWidth, active }) {
      if (disposed) return;
      const nextPreferred = Number.isInteger(navigationWidth)
        ? Math.max(NAVIGATION_WIDTH_MIN, Math.min(NAVIGATION_WIDTH_MAX, navigationWidth))
        : NAVIGATION_WIDTH_DEFAULT;
      const changed = enabled !== active || preferred !== nextPreferred;
      enabled = active;
      handle.hidden = !enabled;
      if (!enabled) finish(false);
      preferred = nextPreferred;
      if (changed || lastWidth === null) render();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      enabled = false;
      finish(false);
      observer.disconnect();
      for (const remove of removers) remove();
    },
  };
}
