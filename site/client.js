const previewSize = 6;
const tokens = value => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Null unless every term occurs. Terms that are whole words outrank terms inside longer words.
function matchQuery({title, id, name, search}, query) {
  const terms = query.split(' ');
  const shortId = id.replace(/^pi-(skill|package|extension|roam)-/, '');
  const label = tokens(title + ' ' + shortId);
  const text = tokens(search);
  if (!terms.every(term => text.includes(term))) return null;
  const exact = [title, id, name, shortId].map(tokens).includes(query);
  const named = exact || terms.every(term => label.includes(term));
  const words = new Set((named ? label : text).split(' '));
  const whole = terms.filter(term => words.has(term)).length;
  const inLabel = terms.filter(term => label.includes(term)).length;
  return {named, score: exact ? Infinity : whole * (terms.length + 1) + inLabel};
}

// Keeps the given npm order within equal matches.
function findMatches(rows, query) {
  if (!query) return rows.map(row => ({...row, named: false, score: 0}));
  return rows.map(row => ({...row, ...matchQuery(row, query)})).filter(row => row.score !== undefined)
    .sort((a, b) => b.score === a.score ? 0 : b.score - a.score);
}

// On phones a full preview of every type would push the later types several screens down.
function catalogSections(matches, {query, type, term = query, phone} = {}) {
  const popular = query || type ? [] : matches.filter(row => row.ranked).slice(0, previewSize);
  const named = query ? matches.filter(row => row.named) : [];
  const mentioned = query ? matches.filter(row => !row.named) : [];
  const tools = count => count + (count === 1 ? ' tool' : ' tools');
  const mention = (named.length ? mentioned.length + ' more' : tools(mentioned.length))
    + (mentioned.length === 1 ? ' mentions' : ' mention');
  const groups = [
    ['popular', 'Most downloaded on npm', popular],
    ...['Package', 'Extension', 'Skill', 'Plugin'].map(kind => {
      const more = popular.some(row => row.type === kind);
      const title = more ? 'More ' + kind.toLowerCase() + 's' : kind === 'Plugin' ? 'Pi Roam plugins' : kind + 's';
      return [kind, title, query ? [] : matches.filter(row => row.type === kind && !popular.includes(row))];
    }),
    ['named', `${tools(named.length)} named “${term}”`, named],
    ['mentioned', `${mention} “${term}”`, mentioned],
  ];
  return groups.map(([id, title, rows]) => {
    const size = phone && !query && !type && id !== 'popular' ? 2 : previewSize;
    const noun = query ? 'result' : id.toLowerCase();
    const extra = rows.slice(size);
    return {
      id, title: rows.length ? title : '', count: rows.length,
      preview: rows.slice(0, size), extra,
      showAll: extra.length ? `Show ${extra.length} more ${noun}${extra.length === 1 ? '' : 's'}` : '',
      showFewer: extra.length ? `Show fewer ${noun}s` : '',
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

// Shrinks the search bar once it sticks. The dock keeps the full height, so the page never jumps.
function setupDock(form) {
  const dock = form.parentElement;
  const toggle = document.getElementById('filter-toggle');

  function expand(open) {
    form.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', open);
  }
  function update() {
    const stuck = dock.parentElement.getBoundingClientRect().top < parseFloat(getComputedStyle(dock).top);
    if (stuck === form.classList.contains('stuck')) return;
    dock.style.height = stuck ? dock.getBoundingClientRect().height + 'px' : '';
    form.classList.toggle('stuck', stuck);
    if (!stuck) expand(false);
  }
  function measure() {
    form.classList.remove('stuck');
    dock.style.height = '';
    update();
  }

  toggle.addEventListener('click', () => expand(!form.classList.contains('open')));
  form.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !form.classList.contains('open')) return;
    // Escape would also clear the search field.
    event.preventDefault();
    toggle.focus();
    expand(false);
  });
  // The open filters cover more than the scroll margin allows for, so they must not outlast their use.
  for (const type of ['pointerdown', 'focusin']) {
    document.addEventListener(type, event => { if (!form.contains(event.target)) expand(false); });
  }
  window.addEventListener('scroll', update, {passive: true});
  window.addEventListener('resize', measure);
  return measure;
}

function setupFilters(form) {
  const byId = id => document.getElementById(id);
  const reset = byId('reset');
  const order = byId('order');
  const defaultOrder = order?.textContent;
  const results = document.querySelector('.results');
  const empty = byId('empty');
  const agentLinks = document.querySelector('#catalog > .agent-links');
  const phone = window.matchMedia('(max-width: 680px)');
  const sections = [...document.querySelectorAll('section[data-group]')];
  const rows = JSON.parse(byId('index').textContent)
    .map(item => ({...item, element: byId('card-' + item.id)}));
  const inputs = form.elements;

  function showEmpty(term, type, host, unfiltered) {
    const kind = type ? type.toLowerCase() + 's' : 'tools';
    empty.querySelector('h2').textContent = `No ${kind}${host ? ' for ' + host : ''}${term ? ` match “${term}”` : ''}`;
    const filtered = type || host;
    const blocked = filtered && term && unfiltered;
    byId('empty-hint').textContent = blocked
      ? `${unfiltered} ${unfiltered === 1 ? 'tool matches' : 'tools match'} “${term}” without the filters.`
      : term ? 'Check the spelling, or start from one of these tasks.' : 'No tool fits both filters. Change one of them or clear both.';
    byId('suggestions').hidden = byId('ask').hidden = blocked || !term;
    const request = new URL(byId('ask').href);
    request.searchParams.set('title', 'Tool request: ' + term);
    byId('ask').href = request;
    byId('drop-filters').hidden = !blocked;
    byId('clear-all').textContent = filtered ? 'Clear search and filters' : 'Clear search';
  }

  function render({open = [], save = true, align = false} = {}) {
    const data = new FormData(form);
    const term = data.get('q').trim();
    const query = tokens(term);
    const host = data.get('host');
    const type = data.get('type');
    const found = findMatches(rows, query);
    const portable = inputs.host.selectedOptions[0]?.dataset.guide;
    const guide = byId('agent-guide');
    guide.hidden = !portable;
    guide.href = portable ? `agents/${portable}/index.html` : 'agents/index.html';
    guide.textContent = portable ? `${host} setup →` : 'All supported agents →';
    for (const row of found) {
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
    }
    const forHost = found.filter(row => !host || row.hosts.includes(host));
    const matches = forHost.filter(row => !type || row.type === type);
    for (const input of inputs.type) {
      input.nextElementSibling.querySelector('b').textContent =
        forHost.filter(row => !input.value || row.type === input.value).length;
    }
    const groups = catalogSections(matches, {query, type, term, phone: phone.matches});
    for (const group of groups) {
      const section = sections.find(node => node.dataset.group === group.id);
      const details = section.querySelector('details');
      section.hidden = !group.count;
      section.querySelector('.group-name').textContent = group.title;
      const total = section.querySelector('.total');
      if (total) total.textContent = group.count;
      section.querySelector('.grid').replaceChildren(...group.preview.map(row => row.element));
      details.querySelector('.grid').replaceChildren(...group.extra.map(row => row.element));
      details.hidden = !group.extra.length;
      details.open = !details.hidden && open.includes(group.id);
      details.querySelector('.show-all').textContent = group.showAll;
      details.querySelector('.show-fewer').textContent = group.showFewer;
    }
    const ranked = groups.some(group => group.id === 'popular' && group.count);
    const filters = [type, host].filter(Boolean).length;
    byId('count').textContent = matches.length + (matches.length === 1 ? ' result' : ' results');
    if (order) {
      order.textContent = query ? 'Best matches · npm downloads' : defaultOrder;
      // The popular group shows the date below its own heading.
      order.parentElement.hidden = ranked;
    }
    results.classList.toggle('idle', !matches.length || (ranked && !filters));
    empty.hidden = matches.length !== 0;
    if (!matches.length) showEmpty(term, type, host, found.length);
    agentLinks.hidden = !!(query || filters);
    // The empty message has its own button, and the results row is out of sight then.
    reset.hidden = !filters || !matches.length;
    byId('clear-search').hidden = !data.get('q');
    byId('filter-toggle').textContent = filters ? `Filters · ${filters}` : 'Filters';
    measureDock();
    if (align) {
      // At the page end the catalog's own end pushes the bar above the place where it sticks.
      const bar = form.getBoundingClientRect();
      const barTop = Math.max(bar.top, parseFloat(getComputedStyle(form.parentElement).top));
      const covered = results.getBoundingClientRect().top - barTop - bar.height;
      if (covered < 0) window.scrollBy({top: covered, behavior: 'instant'});
    }
    if (save) saveState();
  }

  const openGroups = () => sections.filter(section => section.querySelector('details').open).map(section => section.dataset.group);

  function saveState() {
    // Fragments keep searches out of requests and referrer headers.
    const state = new URLSearchParams([...new FormData(form)].filter(([, value]) => value));
    for (const group of openGroups()) state.append('open', group);
    const hash = state.size ? '#' + state : '#catalog';
    if (location.hash !== hash) {
      try { history.replaceState(null, '', hash); } catch { /* Some local file viewers block same-document updates. */ }
    }
    markSection();
  }

  function restore({align = false} = {}) {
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
    const open = state.getAll('open');
    // Older links expanded one list that held all search results.
    if (open.includes('search')) open.push('named', 'mentioned');
    render({open, align});
    if (scroll) byId('catalog').scrollIntoView({behavior: 'instant'});
  }

  form.hidden = false;
  const measureDock = setupDock(form);
  // A reload can precede the queued toggle event. Save as soon as the open attribute changes.
  const expansion = new MutationObserver(saveState);
  for (const section of sections) {
    expansion.observe(section.querySelector('details'), {attributeFilter: ['open']});
  }
  form.addEventListener('input', () => render({align: true}));
  form.addEventListener('submit', event => event.preventDefault());
  function change(clear) {
    clear();
    render({align: true});
    inputs.q.focus();
  }
  const clearFilters = () => {
    // Chromium ignores an empty value set on a radio group.
    inputs.type[0].checked = true;
    inputs.host.value = '';
  };
  byId('clear-search').addEventListener('click', () => change(() => { inputs.q.value = ''; }));
  byId('drop-filters').addEventListener('click', () => change(clearFilters));
  for (const button of [reset, byId('clear-all')]) {
    button.addEventListener('click', () => change(() => form.reset()));
  }
  phone.addEventListener('change', () => render({open: openGroups(), save: false}));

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
  else if (phone.matches) render({save: false});
  else measureDock();
  markSection();
  window.addEventListener('hashchange', () => {
    markSection();
    if (location.hash.includes('=') || ['', '#catalog', '#pi-roam'].includes(location.hash)) {
      restore({align: location.hash.includes('=')});
    }
  });
}

function setupPreviews(dialog) {
  if (!dialog?.showModal) return;
  const title = dialog.querySelector('h2');
  const fullSize = dialog.querySelector('a');
  const image = dialog.querySelector('img');
  const error = dialog.querySelector('[role=status]');

  for (const link of document.querySelectorAll('a[data-preview]')) {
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
  // The browser still scrolls to the address's own target while the page loads, which hides the picker.
  if (performance.getEntriesByType('navigation')[0]?.type === 'navigate') {
    window.addEventListener('load', () => requestAnimationFrame(openAgent), {once: true});
  }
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
  module.exports = {catalogSections, findMatches, setupLink};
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
