const form = document.getElementById('filters');

if (form) {
  const reset = document.getElementById('reset');
  const order = document.getElementById('order');
  const defaultOrder = order?.textContent;
  const grid = document.querySelector('.grid');
  const tokens = value => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const rows = JSON.parse(document.getElementById('index').textContent).map((item, i) => ({
    ...item, element: grid.children[i], text: tokens(item.search),
    labels: [item.title, item.id, item.name, item.id.replace(/^pi-(skill|package|extension)-/, '')].map(tokens),
  }));
  const inputs = form.elements;

  function render() {
    const data = new FormData(form);
    const query = tokens(data.get('q'));
    const terms = query.split(' ');
    const host = data.get('host');
    const type = data.get('type');
    const matches = [];
    for (const row of rows) {
      row.element.hidden = Boolean((host && !row.hosts.includes(host)) || (type && row.type !== type)
        || !terms.every(term => row.text.includes(term)));
      if (row.element.hidden) continue;
      row.score = row.labels.includes(query) ? 100 :
        terms.filter(term => row.labels.some(label => label.includes(term))).length;
      matches.push(row);
    }
    // Stable sorting preserves the build's npm ranking within each relevance score.
    if (order) order.textContent = query ? 'Best matches · npm downloads' : defaultOrder;
    matches.sort((a, b) => b.score - a.score);
    for (const row of matches) grid.append(row.element);
    document.getElementById('count').textContent = matches.length + (matches.length === 1 ? ' result' : ' results');
    document.getElementById('empty').hidden = matches.length !== 0;
    reset.hidden = !(data.get('q') || type || host);
    // Fragments keep searches out of requests and referrer headers.
    const state = new URLSearchParams([...data].filter(([, value]) => value));
    const hash = state.size ? '#' + state : '#catalog';
    if (location.hash !== hash) {
      try { history.replaceState(null, '', hash); } catch { /* Some local file viewers block same-document updates. */ }
    }
  }

  function restore() {
    const state = new URLSearchParams(location.hash.slice(1));
    form.reset();
    inputs.q.value = state.get('q') || '';
    for (const key of ['type', 'host']) {
      if (state.has(key)) inputs[key].value = state.get(key);
    }
    render();
  }

  form.hidden = false;
  form.addEventListener('input', render);
  form.addEventListener('submit', event => {
    event.preventDefault();
    render();
  });
  reset.addEventListener('click', () => {
    form.reset();
    render();
    inputs.q.focus();
  });
  if (location.hash.includes('=')) restore();
  window.addEventListener('hashchange', () => {
    if (location.hash.includes('=') || location.hash === '#catalog' || !location.hash) restore();
  });
}

for (const button of document.querySelectorAll('.command button')) {
  button.hidden = false;
  const code = button.previousElementSibling;
  const feedback = button.parentElement.nextElementSibling;
  button.setAttribute('aria-label', 'Copy ' + code.textContent);
  button.addEventListener('click', async () => {
    feedback.textContent = '';
    try {
      await navigator.clipboard.writeText(code.textContent);
      feedback.textContent = 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      feedback.textContent = 'Clipboard blocked. Copy the selected command manually.';
    }
  });
}
