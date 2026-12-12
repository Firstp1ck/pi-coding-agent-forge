export const INSPECTOR_WIDTH_MIN = 240;
export const INSPECTOR_WIDTH_MAX = 640;
export const INSPECTOR_WIDTH_DEFAULT = 320;

/** Keep layout clamping separate from the user's explicitly committed width. */
export function createInspectorResize({ element, body, handle, onCommit }) {
  const view = element.ownerDocument.defaultView;
  let preferred = INSPECTOR_WIDTH_DEFAULT;
  let drag = null;
  let enabled = false;
  let disposed = false;
  let observedWidth = null;
  let observedWindowWidth = null;
  let lastMin = null;
  let lastMax = null;
  let lastWidth = null;
  const removers = [];
  function containerWidth() {
    const winWidth = view?.innerWidth ?? null;
    if (observedWidth !== null && observedWindowWidth === winWidth) return observedWidth;
    const measured = body.getBoundingClientRect().width;
    if (measured > 0) {
      observedWidth = measured;
      observedWindowWidth = winWidth;
    }
    return measured;
  }
  function bounds(available = containerWidth()) {
    // Match the CSS cap, including when a wide sidebar constrains the body.
    const max = Math.max(0, Math.min(INSPECTOR_WIDTH_MAX, Math.floor(available * 0.45), Math.floor(available - 320)));
    return { min: Math.min(INSPECTOR_WIDTH_MIN, max), max };
  }
  function clamp(value, range = bounds()) {
    return Math.max(range.min, Math.min(range.max, Math.round(value)));
  }
  const width = (range = bounds()) => clamp(drag?.width ?? preferred, range);
  function render() {
    const range = bounds();
    const current = width(range);
    if (current === lastWidth && range.min === lastMin && range.max === lastMax) return;
    if (current !== lastWidth) {
      element.style.setProperty('--focused-inspector-width', `${current}px`);
      handle.setAttribute('aria-valuenow', String(current));
      handle.setAttribute('aria-valuetext', `${current} pixels`);
    }
    if (range.min !== lastMin) handle.setAttribute('aria-valuemin', String(range.min));
    if (range.max !== lastMax) handle.setAttribute('aria-valuemax', String(range.max));
    lastMin = range.min;
    lastMax = range.max;
    lastWidth = current;
  }
  function save(value) {
    if (value === preferred) return;
    const previous = preferred;
    preferred = value;
    try {
      if (onCommit?.(value) === false) preferred = previous;
    } catch (error) {
      preferred = previous;
      throw error;
    } finally {
      render();
    }
  }
  function finish(commit) {
    if (!drag) return;
    const current = drag;
    drag = null;
    element.ownerDocument.removeEventListener('keydown', cancelOnEscape, true);
    element.classList.remove('focused-inspector-resizing');
    if (handle.hasPointerCapture(current.pointerId)) handle.releasePointerCapture(current.pointerId);
    if (commit && current.width !== current.start) save(clamp(current.width));
    else render();
  }
  function cancelOnEscape(event) {
    if (!drag || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    finish(false);
  }
  function listen(type, callback) {
    handle.addEventListener(type, callback);
    removers.push(() => handle.removeEventListener(type, callback));
  }
  listen('pointerdown', event => {
    if (!enabled || event.button !== 0 || drag) return;
    event.preventDefault();
    handle.focus({ preventScroll: true });
    const measured = body.getBoundingClientRect().width;
    if (measured > 0) observedWidth = measured;
    const current = width();
    drag = { pointerId: event.pointerId, x: event.clientX, start: current, width: current };
    handle.setPointerCapture(event.pointerId);
    element.ownerDocument.addEventListener('keydown', cancelOnEscape, true);
    element.classList.add('focused-inspector-resizing');
  });
  listen('pointermove', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.width = clamp(drag.start + drag.x - event.clientX);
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
    save(INSPECTOR_WIDTH_DEFAULT);
  });
  listen('keydown', event => {
    if (!enabled || drag || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const measured = body.getBoundingClientRect().width;
    if (measured > 0) observedWidth = measured;
    const range = bounds();
    const { min, max } = range;
    const step = event.shiftKey ? 50 : 10;
    const current = width(range);
    const next = clamp(event.key === 'Home' ? min : event.key === 'End' ? max
      : current + (event.key === 'ArrowLeft' ? step : -step), range);
    if (next !== current) save(next);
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
  observer.observe(body);
  return {
    update({ inspectorWidth, active }) {
      if (disposed) return;
      const nextPreferred = Number.isFinite(inspectorWidth)
        ? Math.max(INSPECTOR_WIDTH_MIN, Math.min(INSPECTOR_WIDTH_MAX, Math.round(inspectorWidth)))
        : INSPECTOR_WIDTH_DEFAULT;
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
