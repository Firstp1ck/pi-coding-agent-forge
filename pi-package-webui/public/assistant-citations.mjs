const MAX_QUOTE = 8000;
const START = "\n\n<assistant_citations>\n";
const END = "\n</assistant_citations>";
const NOTE = "Quoted reference material from earlier assistant replies. Comments are from the user.\n";

export function positionBeside(panel, rect, { above = false } = {}) {
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  const fitsAbove = rect.top - height - 7 >= 8;
  const fitsBelow = rect.bottom + 7 + height <= window.innerHeight - 8;
  const top = (above && fitsAbove) || !fitsBelow ? rect.top - height - 7 : rect.bottom + 7;
  const left = above ? rect.left + (rect.width - width) / 2 : rect.right - width;
  panel.style.left = Math.max(8, Math.min(left, window.innerWidth - width - 8)) + "px";
  panel.style.top = Math.max(8, Math.min(top, window.innerHeight - height - 8)) + "px";
}

// Keep the complete quote in the ordinary draft and sent text. No second store
// or server lookup is required when a message is recalled or a send fails.
export function formatCitations(parts) {
  const quotes = [];
  const text = parts.map(part => {
    if (typeof part === "string") return part;
    const id = "assistant-quote-" + (quotes.length + 1);
    quotes.push({ ...part, id });
    return "[" + id + "]";
  }).join("");
  if (!quotes.length) return text;
  return text + START + NOTE + JSON.stringify(quotes).replaceAll("<", "\\u003c") + END;
}

export function parseCitations(text) {
  const start = text.lastIndexOf(START + NOTE);
  if (start < 0) return null;
  const end = text.indexOf(END, start);
  if (end < 0) return null;
  let quotes;
  try { quotes = JSON.parse(text.slice(start + START.length + NOTE.length, end)); }
  catch { return null; }
  if (!Array.isArray(quotes) || !quotes.length) return null;
  const parts = [];
  let offset = 0;
  for (const [index, quote] of quotes.entries()) {
    if (quote?.id !== "assistant-quote-" + (index + 1) ||
        typeof quote.text !== "string" || !quote.text.trim() || quote.text.length > MAX_QUOTE ||
        typeof quote.comment !== "string" || quote.comment.length > MAX_QUOTE ||
        !Number.isSafeInteger(quote.message) || quote.message < 0 ||
        !Number.isSafeInteger(quote.start) || quote.start < 0 ||
        !Number.isSafeInteger(quote.end) || quote.end <= quote.start) return null;
    const token = "[" + quote.id + "]";
    const at = text.indexOf(token, offset);
    if (at < 0 || at >= start) return null;
    const { text: excerpt, comment, message, start: position, end: limit } = quote;
    parts.push(text.slice(offset, at), { text: excerpt, comment, message, start: position, end: limit, ...(quote.reply === true && { reply: true }) });
    offset = at + token.length;
  }
  parts.push(text.slice(offset, start) + text.slice(end + END.length));
  return parts;
}

function button(label, text, className) {
  const el = document.createElement("button");
  el.type = "button";
  el.setAttribute("aria-label", label);
  el.textContent = text;
  el.className = className;
  return el;
}

export function installAssistantCitations({ chat, input, getTab, offsetOf, pointAt, send, shouldSend, paste, replyText }) {
  const editor = document.querySelector("#citationEditor");
  const cite = button("Cite selection in composer", "❞  Cite", "cite-selection transcript-popover");
  const popup = document.querySelector("#citationComment");
  const field = popup.querySelector("textarea");
  const saveComment = popup.querySelector(".primary");
  const preview = document.createElement("div");
  preview.className = "citation-preview transcript-popover";
  preview.setAttribute("role", "tooltip");
  cite.hidden = preview.hidden = true;
  document.body.append(cite, preview);
  let selected = null;
  let editing = null;
  let rendered = "";
  let highlighted = null;
  let highlightTimer;
  let dragging = false;
  let caret = null;
  let draftCaret = null;

  function setHidden(el, value) {
    if (el.hidden !== value) el.hidden = value;
  }

  function clearHighlight() {
    clearTimeout(highlightTimer);
    highlighted?.classList.remove("citation-source");
    highlighted = null;
    globalThis.CSS?.highlights?.delete("pi-quote");
  }

  function highlight(source, range) {
    clearHighlight();
    highlighted = source;
    source.classList.add("citation-source");
    if (globalThis.CSS?.highlights && globalThis.Highlight) CSS.highlights.set("pi-quote", new Highlight(range));
  }

  function dismiss() {
    selected = editing = null;
    setHidden(popup, true);
    setHidden(cite, true);
    setHidden(preview, true);
    field.value = "";
    clearHighlight();
  }

  function capture() {
    if (!popup.hidden || dragging) return;
    selected = null;
    const selection = window.getSelection();
    if (!getTab() || selection.rangeCount !== 1 || selection.isCollapsed) {
      setHidden(cite, true);
      return;
    }
    const range = selection.getRangeAt(0);
    const source = range.startContainer.parentElement?.closest(".message.assistant[data-message-index]:not(.streaming)");
    const body = source?.querySelector(".message-body");
    if (!body || !chat.contains(body) || !body.contains(range.startContainer) || !body.contains(range.endContainer)) {
      setHidden(cite, true);
      return;
    }
    const text = selection.toString();
    const start = offsetOf(body, range.startContainer, range.startOffset);
    const end = offsetOf(body, range.endContainer, range.endOffset);
    if (start === null || end === null || end <= start || !text.trim()) {
      setHidden(cite, true);
      return;
    }
    const rects = range.getClientRects();
    const rect = rects[rects.length - 1];
    const bounds = chat.getBoundingClientRect();
    if (!rect?.width || rect.bottom < bounds.top || rect.top > bounds.bottom) {
      setHidden(cite, true);
      return;
    }
    const quote = { text, comment: "", message: Number(source.dataset.messageIndex), start, end };
    selected = { source, range: range.cloneRange(), rect, quote, tab: getTab() };
    const disabled = text.length > MAX_QUOTE;
    if (cite.disabled !== disabled) cite.disabled = disabled;
    const label = disabled ? "Shorten selection" : "❞  Cite";
    if (cite.textContent !== label) cite.textContent = label;
    setHidden(cite, false);
    positionBeside(cite, rect);
  }

  function replyExcerpt(source) {
    const text = replyText(source).trim();
    return text.length > MAX_QUOTE ? text.slice(0, MAX_QUOTE - 1) + "…" : text;
  }

  function reply(source) {
    if (!getTab() || !chat.contains(source) || input.disabled || input.readOnly) return;
    const text = replyExcerpt(source);
    if (!text) return;
    const quote = { text, comment: "", message: Number(source.dataset.messageIndex), start: 0, end: text.length, reply: true };
    const parts = parseCitations(input.value) || [input.value];
    if (/\S$/.test(parts.at(-1))) parts.push(" ");
    input.value = formatCitations([...parts, quote, " "]);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    focus();
    window.getSelection().collapse(editor, editor.childNodes.length);
  }

  function resolve(quote) {
    const selector = '.message.assistant[data-message-index="' + quote.message + '"]';
    for (const source of chat.querySelectorAll(selector)) {
      const body = source.querySelector(".message-body");
      if (!body) continue;
      if (quote.reply) {
        if (replyExcerpt(source) !== quote.text) continue;
        const range = document.createRange();
        range.selectNodeContents(body);
        return { source, range, start: 0, text: quote.text };
      }
      const text = body.textContent;
      const { start, end } = quote;
      // The visible selection includes line breaks between Markdown blocks.
      // DOM offsets count only text nodes, so verify the excerpt independently.
      if (end > text.length || text.slice(start, end).replace(/\s/g, "") !== quote.text.replace(/\s/g, "")) continue;
      const a = pointAt(body, start);
      const b = pointAt(body, end);
      const range = document.createRange();
      range.setStart(a.node, a.offset);
      range.setEnd(b.node, b.offset);
      return { source, range, start, text };
    }
    return null;
  }

  function showPreview(anchor, quote) {
    const hit = resolve(quote);
    const mark = document.createElement("mark");
    mark.textContent = quote.text;
    preview.replaceChildren();
    if (hit) {
      const end = quote.end;
      const radius = 55;
      preview.append(hit.start > radius ? "… " : "", hit.text.slice(Math.max(0, hit.start - radius), hit.start),
        mark, hit.text.slice(end, end + radius), end + radius < hit.text.length ? " …" : "");
    } else {
      preview.append("Source unavailable · ", mark);
    }
    setHidden(preview, false);
    positionBeside(preview, anchor.getBoundingClientRect(), { above: true });
  }

  function chip(quote, editable) {
    const wrapper = document.createElement("span");
    wrapper.contentEditable = "false";
    wrapper.className = "citation-chip";
    wrapper.quote = quote;
    const label = (quote.comment || quote.text).replace(/\s+/g, " ");
    const link = button("View cited assistant text: " + label.slice(0, 64), "❞ " + label, "citation-link");
    link.addEventListener("click", () => {
      const hit = resolve(quote);
      if (!hit) return showPreview(link, quote);
      setHidden(preview, true);
      hit.source.scrollIntoView({ block: "center" });
      highlight(hit.source, hit.range);
      highlightTimer = setTimeout(clearHighlight, 3000);
    });
    for (const event of ["mouseenter", "focus"]) link.addEventListener(event, () => showPreview(link, quote));
    for (const event of ["mouseleave", "blur"]) link.addEventListener(event, () => { setHidden(preview, true); });
    wrapper.append(link);
    if (editable) {
      const edit = button(quote.comment ? "Edit citation comment" : "Add comment to citation", "✎", "citation-edit");
      edit.addEventListener("click", () => openComment(wrapper));
      wrapper.append(edit);
    }
    return wrapper;
  }

  function renderParts(host, parts, editable = false) {
    host.replaceChildren(...parts.map(p => typeof p === "string" ? p : chip(p, editable)));
  }

  function renderSent(body) {
    for (const block of body.querySelectorAll(".text-block")) {
      const parts = parseCitations(block.textContent);
      if (parts) renderParts(block, parts);
    }
  }

  function focus() {
    (editor.hidden ? input : editor).focus({ preventScroll: true });
  }

  function sync() {
    if (input.value === rendered) return !editor.hidden;
    caret = null;
    draftCaret = input.selectionEnd;
    const parts = parseCitations(input.value);
    const hadFocus = editor.contains(document.activeElement) || document.activeElement === input;
    if (editing) dismiss();
    rendered = input.value;
    editor.hidden = !parts;
    input.hidden = !!parts;
    if (parts) renderParts(editor, parts, true);
    else if (editor.childNodes.length) editor.replaceChildren();
    if (hadFocus) focus();
    return !!parts;
  }

  function readParts(container) {
    // Chromium inserts a trailing BR to hold the caret after an inline chip.
    return Array.from(container.childNodes, node => {
      if (node.nodeName === "BR") return node === container.lastChild ? "" : "\n";
      return node.quote || node.textContent;
    });
  }

  function commit() {
    const parts = readParts(editor);
    const next = formatCitations(parts);
    if (parts.some(part => typeof part !== "string")) rendered = next;
    else rendered = null;
    input.value = next;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function openComment(wrapper, selectionRect) {
    selected = null;
    setHidden(cite, true);
    setHidden(preview, true);
    editing = wrapper;
    field.value = wrapper.quote.comment;
    saveComment.disabled = true;
    field.maxLength = MAX_QUOTE;
    setHidden(popup, false);
    positionBeside(popup, selectionRect || wrapper.getBoundingClientRect(), { above: !selectionRect });
    field.focus({ preventScroll: true });
  }

  function finishComment(save, restoreFocus = true) {
    const wrapper = editing;
    if (!wrapper) return;
    const comment = field.value.trim();
    dismiss();
    if (!editor.contains(wrapper)) return;
    const next = save ? chip({ ...wrapper.quote, comment }, true) : wrapper;
    if (save) {
      wrapper.replaceWith(next);
      commit();
    }
    if (restoreFocus) {
      focus();
      const range = document.createRange();
      const space = next.nextSibling;
      if (space?.nodeType === Node.TEXT_NODE && space.data.startsWith(" ")) range.setStart(space, 1);
      else range.setStartAfter(next);
      range.collapse(true);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
    }
  }

  cite.addEventListener("pointerdown", event => event.preventDefault());
  cite.addEventListener("click", () => {
    if (!selected || selected.tab !== getTab() || !chat.contains(selected.source) || input.disabled || input.readOnly) return;
    const { source, range, rect, quote } = selected;
    const wrapper = chip(quote, true);
    if (editor.hidden) {
      const at = draftCaret ?? input.value.length;
      const before = input.value.slice(0, at);
      editor.replaceChildren(...[before, /\S$/.test(before) ? " " : "", wrapper, " ", input.value.slice(at)].filter(Boolean));
      editor.hidden = false;
      input.hidden = true;
    } else if (caret && editor.contains(caret.startContainer)) {
      const fragment = document.createDocumentFragment();
      fragment.append(wrapper, " ");
      caret.insertNode(fragment);
    } else editor.append(wrapper, " ");
    commit();
    window.getSelection().removeAllRanges();
    highlight(source, range);
    openComment(wrapper, rect);
  });

  popup.querySelector("button").addEventListener("click", () => finishComment(false));
  field.addEventListener("input", () => { saveComment.disabled = field.value.trim() === editing?.quote.comment; });
  saveComment.addEventListener("click", () => finishComment(true));
  popup.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      finishComment(false);
    } else if (event.key === "Enter" && !event.shiftKey && event.target === field) {
      event.preventDefault();
      finishComment(true);
      if (event.ctrlKey || event.metaKey) send();
    }
  });
  document.addEventListener("pointerdown", event => {
    if (editing && !popup.contains(event.target)) finishComment(true, false);
    if (event.target === cite) return;
    setHidden(cite, true);
    dragging = chat.contains(event.target);
  }, true);
  document.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    capture();
  });
  document.addEventListener("pointercancel", () => { dragging = false; });
  for (const event of ["keyup", "pointerup", "input"]) {
    input.addEventListener(event, () => { draftCaret = input.selectionEnd; });
  }
  document.addEventListener("selectionchange", () => {
    const selection = window.getSelection();
    if (selection.rangeCount && editor.contains(selection.anchorNode) && editor.contains(selection.focusNode)) {
      caret = selection.getRangeAt(0).cloneRange();
      caret.collapse(false);
    }
    if (document.activeElement !== cite) capture();
  });
  document.addEventListener("keydown", event => {
    if (cite.hidden) return;
    if (event.key === "Escape") dismiss();
    if (event.key === "Tab" && !event.shiftKey && !cite.disabled && event.target !== cite) {
      event.preventDefault();
      cite.focus({ preventScroll: true });
    }
  }, true);
  chat.addEventListener("scroll", () => { setHidden(cite, true); });
  window.addEventListener("resize", () => {
    setHidden(cite, true);
    setHidden(preview, true);
    if (editing) positionBeside(popup, editing.getBoundingClientRect());
  });
  editor.addEventListener("input", commit);
  editor.addEventListener("beforeinput", event => {
    const backward = event.inputType === "deleteContentBackward";
    if (!backward && event.inputType !== "deleteContentForward") return;
    const { anchorNode: node, anchorOffset: offset, isCollapsed } = window.getSelection();
    if (!isCollapsed || !editor.contains(node)) return;
    let adjacent;
    if (node === editor) {
      adjacent = editor.childNodes[backward ? offset - 1 : offset];
    } else if (node.nodeType === Node.TEXT_NODE && offset === (backward ? 0 : node.length)) {
      adjacent = backward ? node.previousSibling : node.nextSibling;
    }
    if (!adjacent?.quote) return;
    event.preventDefault();
    adjacent.remove();
    if (!editor.textContent.trim()) editor.replaceChildren();
    setHidden(preview, true);
    commit();
  });
  editor.addEventListener("keydown", event => {
    if (event.target !== editor || !shouldSend(event)) return;
    event.preventDefault();
    send();
  });
  editor.addEventListener("paste", event => {
    const parts = parseCitations(event.clipboardData?.getData("text/plain") || "");
    if (!parts || event.clipboardData.files.length) return paste(event);
    const selection = window.getSelection();
    if (!selection.rangeCount || !editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) return;
    event.preventDefault();
    const range = selection.getRangeAt(0);
    const fragment = document.createDocumentFragment();
    renderParts(fragment, parts, true);
    const last = fragment.lastChild;
    range.deleteContents();
    range.insertNode(fragment);
    range.setStartAfter(last);
    range.collapse(true);
    commit();
  });
  editor.addEventListener("copy", event => {
    const selection = window.getSelection();
    if (selection.isCollapsed || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    const fragment = range.cloneContents();
    const originals = [...editor.querySelectorAll(".citation-chip")].filter(el => range.intersectsNode(el));
    if (!originals.length) return;
    fragment.querySelectorAll(".citation-chip").forEach((el, index) => { el.quote = originals[index]?.quote; });
    event.clipboardData.setData("text/plain", formatCitations(readParts(fragment)));
    event.preventDefault();
  });

  return { sync, focus, dismiss, renderSent, reply };
}
