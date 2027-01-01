const previewSize = 6;
const tokens = value => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function catalogSections(matches, {query, type} = {}) {
  const popular = query || type ? [] : matches.filter(row => row.ranked).slice(0, previewSize);
  const groups = [
    ['popular', 'Most downloaded on npm', popular],
    ...['Package', 'Extension', 'Skill', 'Plugin'].map(kind => {
      const more = popular.some(row => row.type === kind);
      const title = more ? 'More ' + kind.toLowerCase() + 's' : kind === 'Plugin' ? 'Pi Roam plugins' : kind + 's';
      return [kind, title, query ? [] : matches.filter(row => row.type === kind && !popular.includes(row))];
    }),
    ['search', 'Search results', query ? matches : []],
  ];
  return groups.map(([id, title, rows]) => {
    const noun = id === 'search' ? 'results' : id.toLowerCase() + 's';
    const extra = rows.slice(previewSize);
    return {
      id, title: rows.length ? title : '', count: rows.length,
      preview: rows.slice(0, previewSize), extra,
      showAll: extra.length ? `Show all ${rows.length} ${noun}` : '',
      showFewer: extra.length ? 'Show fewer ' + noun : '',
    };
  });
}

function setupLink(id, host, portable) {
  if (host === 'OMP') return `packages/${id}/index.html#omp`;
  if (!portable) return null;
  return id === 'agent-skills' ? `agents/${portable}/index.html` : `packages/${id}/index.html#portable-${portable}`;
}

// The catalog and the guides share the home page, so the build can only mark one of them.
function markSection() {
  const links = [...document.querySelectorAll('.nav-sections a')];
  const current = links.find(link => link.hash === (location.hash === '#guides' ? '#guides' : '#catalog'));
  for (const link of links) link.removeAttribute('aria-current');
  current.setAttribute('aria-current', 'page');
}

function setupFilters(form) {
  const reset = document.getElementById('reset');
  const dockCount = document.getElementById('dock-count');
  const order = document.getElementById('order');
  const defaultOrder = order?.textContent;
  const sections = [...document.querySelectorAll('section[data-group]')];
  const rows = JSON.parse(document.getElementById('index').textContent).map(item => ({
    ...item, element: document.getElementById('card-' + item.id), text: tokens(item.search),
    labels: [item.title, item.id, item.name, item.id.replace(/^pi-(skill|package|extension|roam)-/, '')].map(tokens),
  }));
  const inputs = form.elements;

  function render(open = []) {
    const data = new FormData(form);
    const query = tokens(data.get('q'));
    const terms = query.split(' ');
    const host = data.get('host');
    const type = data.get('type');
    const matches = [];
    const portable = inputs.host.selectedOptions[0]?.dataset.guide;
    const guide = document.getElementById('agent-guide');
    guide.hidden = !portable;
    guide.href = portable ? `agents/${portable}/index.html` : 'agents/index.html';
    guide.textContent = portable ? `${host} setup →` : 'All supported agents →';
    for (const row of rows) {
      if ((host && !row.hosts.includes(host)) || (type && row.type !== type)
        || !terms.every(term => row.text.includes(term))) continue;
      row.score = row.labels.includes(query) ? 100 :
        terms.filter(term => row.labels.some(label => label.includes(term))).length;
      const setup = row.element.querySelector('.host-setup');
      if (setup) {
        const href = setupLink(row.id, host, portable);
        setup.hidden = !href;
        row.element.querySelector('.quick-install').hidden = !!href;
        if (href) {
          setup.href = href;
          setup.textContent = `Set up in ${host} →`;
        }
      }
      matches.push(row);
    }
    // Stable sorting preserves the build's npm ranking within each relevance score.
    if (order) order.textContent = query ? 'Best matches · npm downloads' : defaultOrder;
    matches.sort((a, b) => b.score - a.score);
    for (const group of catalogSections(matches, {query, type})) {
      const section = sections.find(node => node.dataset.group === group.id);
      const details = section.querySelector('details');
      section.hidden = !group.count;
      // Cached pages from before asset versioning put the title directly in the h2.
      const title = section.querySelector('.group-name') ?? section.querySelector('h2');
      title.textContent = group.title;
      const total = section.querySelector('.total');
      if (total) total.textContent = group.count;
      section.querySelector('.grid').replaceChildren(...group.preview.map(row => row.element));
      details.querySelector('.grid').replaceChildren(...group.extra.map(row => row.element));
      details.hidden = !group.extra.length;
      details.open = !details.hidden && open.includes(group.id);
      details.querySelector('.show-all').textContent = group.showAll;
      details.querySelector('.show-fewer').textContent = group.showFewer;
    }
    const label = matches.length + (matches.length === 1 ? ' result' : ' results');
    document.getElementById('count').textContent = label;
    if (dockCount) dockCount.textContent = label;
    document.getElementById('empty').hidden = matches.length !== 0;
    reset.hidden = !(data.get('q') || type || host);
    saveState();
  }

  function saveState() {
    // Fragments keep searches out of requests and referrer headers.
    const state = new URLSearchParams([...new FormData(form)].filter(([, value]) => value));
    for (const section of sections) {
      if (section.querySelector('details').open) state.append('open', section.dataset.group);
    }
    const hash = state.size ? '#' + state : '#catalog';
    if (location.hash !== hash) {
      try { history.replaceState(null, '', hash); } catch { /* Some local file viewers block same-document updates. */ }
    }
    markSection();
  }

  function restore() {
    // Older links to the plugin section, which also work without JavaScript.
    const roam = location.hash === '#pi-roam';
    const scroll = roam || /^#host=(Pi|OMP)$/.test(location.hash);
    const state = new URLSearchParams(roam ? 'type=Plugin' : location.hash.slice(1));
    form.reset();
    inputs.q.value = state.get('q') || '';
    for (const key of ['type', 'host']) {
      if (state.has(key) && [...form.querySelectorAll(`[name="${key}"] option, input[name="${key}"]`)].some(input => input.value === state.get(key))) {
        inputs[key].value = state.get(key);
      }
    }
    render(state.getAll('open'));
    if (scroll) form.scrollIntoView({behavior: 'instant'});
  }

  form.hidden = false;
  // A reload can precede the queued toggle event. Save as soon as the open attribute changes.
  const expansion = new MutationObserver(saveState);
  for (const section of sections) {
    expansion.observe(section.querySelector('details'), {attributeFilter: ['open']});
  }
  form.addEventListener('input', () => render());
  form.addEventListener('submit', event => event.preventDefault());
  reset.addEventListener('click', () => {
    form.reset();
    render();
    inputs.q.focus();
  });

  document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (document.querySelector('dialog[open]')) return;
    const active = document.activeElement;
    if (active?.matches('input, textarea, select') || active?.isContentEditable) return;
    event.preventDefault();
    inputs.q.focus();
    inputs.q.select();
  });

  if (location.hash.includes('=') || location.hash === '#pi-roam') restore();
  markSection();
  window.addEventListener('hashchange', () => {
    markSection();
    if (location.hash.includes('=') || ['', '#catalog', '#pi-roam'].includes(location.hash)) restore();
  });
}

function setupPreviews(dialog) {
  if (!dialog?.showModal) return;
  const title = dialog.querySelector('h2');
  const fullSize = dialog.querySelector('a');
  const image = dialog.querySelector('img');
  const error = dialog.querySelector('[role=status]');

  for (const link of document.querySelectorAll('a.art')) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', event => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      title.textContent = link.dataset.preview;
      image.alt = link.querySelector('img').alt;
      image.hidden = false;
      error.textContent = '';
      image.src = fullSize.href = link.href;
      link.focus({preventScroll: true});
      dialog.showModal();
    });
  }
  image.addEventListener('error', () => {
    image.hidden = true;
    error.textContent = 'The preview could not load. Close it and try again.';
  });

  // Backdrop events target the dialog itself, just like clicks on its padding.
  function outside(event) {
    const {left, right, top, bottom} = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
  }
  let startedOutside = false;
  dialog.addEventListener('pointerdown', event => {
    startedOutside = event.isPrimary && event.button === 0 && outside(event);
  });
  dialog.addEventListener('click', event => {
    if (startedOutside && event.target === dialog && outside(event)) dialog.close();
    startedOutside = false;
  });
}

function setupCopyButton(button) {
  button.hidden = false;
  const code = button.previousElementSibling;
  const feedback = button.parentElement.nextElementSibling;
  const idleLabel = button.textContent;
  let timer;
  if (code.closest('.quick-install, .specimen-foot')) code.title = code.textContent;
  button.setAttribute('aria-label', 'Copy ' + code.textContent);
  button.addEventListener('click', async () => {
    if (button.ariaBusy === 'true') return;
    button.ariaBusy = 'true';
    clearTimeout(timer);
    delete button.dataset.copied;
    button.textContent = idleLabel;
    feedback.textContent = '';
    try {
      await navigator.clipboard.writeText(code.textContent);
      feedback.textContent = 'Copied';
      button.dataset.copied = 'true';
      button.textContent = 'Copied';
      timer = setTimeout(() => {
        delete button.dataset.copied;
        button.textContent = idleLabel;
        feedback.textContent = '';
      }, 1800);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      feedback.textContent = 'Clipboard blocked. Copy the selected command manually.';
    } finally {
      button.ariaBusy = 'false';
    }
  });
}

function setupAgentPicker(section) {
  const picker = section.querySelector('.agent-picker');
  const panels = [...section.querySelectorAll('details[name="agent"]')];

  function show(panel) {
    for (const other of panels) other.open = other === panel;
    picker.elements.agent.value = panel.id;
  }

  function openAgent() {
    const target = document.getElementById(location.hash.slice(1));
    const panel = target?.closest('.portable-section details[name="agent"]');
    if (!panel) return;
    show(panel);
    target.open = true;
    // Start at the picker, so the chosen agent is visible above its commands.
    (target === panel ? section : target).scrollIntoView();
  }

  picker.addEventListener('change', event => {
    const id = event.target.value;
    const current = panels.find(panel => panel.open);
    let hash = '#' + id;
    for (const skill of current.querySelectorAll('details[id]')) {
      const same = document.getElementById(id + skill.id.slice(current.id.length));
      same.open = skill.open;
      if (skill.open && hash === '#' + id) hash = '#' + same.id;
    }
    show(document.getElementById(id));
    try { history.replaceState(history.state, '', hash); } catch { /* Some local file viewers block same-document updates. */ }
  });
  // A link to the current address fires no hashchange, but its target may be folded by now.
  section.addEventListener('click', event => {
    if (event.target.closest('a[href^="#portable-"]')?.hash === location.hash) openAgent();
  });

  section.classList.add('picking');
  picker.hidden = false;
  show(panels[0]);
  openAgent();
  window.addEventListener('hashchange', openAgent);
}

function setupSkillList(section) {
  const search = section.querySelector('.search');
  const input = search.querySelector('input');
  const more = section.querySelector('.more-rows');
  const items = [...section.querySelectorAll('li')].map(item =>
    ({item, text: tokens(item.textContent + ' ' + item.dataset.example)}));
  // Kept with the history entry, so Back returns to the same place in the long list.
  let expanded = !!history.state?.allSkills;

  function render() {
    const query = tokens(input.value);
    const terms = query.split(' ');
    let count = 0;
    for (const {item, text} of items) {
      item.hidden = !terms.every(term => text.includes(term));
      if (!item.hidden) count++;
    }
    const short = !query && !expanded;
    section.classList.toggle('short', short);
    more.hidden = !short;
    search.querySelector('[role=status]').textContent = !query ? '' : count ? count + ' found' : 'No matches';
  }

  search.hidden = false;
  input.addEventListener('input', render);
  more.addEventListener('click', () => {
    const next = items.find(({item}) => !item.offsetParent).item;
    expanded = true;
    try { history.replaceState({...history.state, allSkills: true}, ''); } catch { /* Some local file viewers block same-document updates. */ }
    render();
    next.querySelector('a').focus({preventScroll: true});
  });
  render();
  // Browsers can restore the search text after this script ran.
  window.addEventListener('pageshow', render);
}

// Keep the local file preview usable without a module server.
if (typeof module === 'object') {
  module.exports = {catalogSections, setupLink};
} else {
  const portable = document.querySelector('.portable-section');
  if (portable) setupAgentPicker(portable);
  // Restoring a shared search detaches nonmatching cards, so bind their controls first.
  setupPreviews(document.querySelector('.lightbox'));
  for (const button of document.querySelectorAll('.command button')) setupCopyButton(button);
  const form = document.getElementById('filters');
  if (form) setupFilters(form);
  const skills = document.querySelector('.workflow-index');
  if (skills) setupSkillList(skills);
}
