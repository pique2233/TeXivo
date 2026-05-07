// ─── Translate ───────────────────────────────────────────────────────────────
async function doTranslate() {
  const src = $('tr-src').value.trim();
  if (!src) { toast('Enter text to translate', 'error'); return; }
  const from = $('tr-from').value;
  const to   = $('tr-to').value;
  const btn  = $('btn-tr');
  btn.disabled = true;
  btn.textContent = 'Translating…';
  $('tr-dst').value = '';
  try {
    const data = await api('/api/translate', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ text: src, from, to })
    });
    $('tr-dst').value = data.result || '';
  } catch(e) { toast('Translation failed: ' + e.message, 'error'); }
  finally { btn.disabled = false; btn.textContent = 'Translate'; }
}

function translateFromSelection() {
  if (!cm) return;
  const sel = cm.getSelection();
  if (!sel) { toast('Select text in editor first', 'error'); return; }
  $('tr-src').value = sel;
  showPreviewTab('translate');
  doTranslate();
}

function insertTranslation() {
  const txt = $('tr-dst').value;
  if (!txt || !cm) return;
  cm.replaceSelection(txt);
  toast('Inserted', 'success');
}

function swapLanguages() {
  const from = $('tr-from'), to = $('tr-to');
  const tmp = from.value; from.value = to.value; to.value = tmp;
  const srcTxt = $('tr-src').value;
  $('tr-src').value = $('tr-dst').value;
  $('tr-dst').value = srcTxt;
}

// ─── Cite/ref completion ─────────────────────────────────────────────────────
function scheduleCompletion() {
  clearTimeout(scheduleCompletion._t);
  scheduleCompletion._t = setTimeout(showContextCompletion, 120);
}

function hideCompletion() {
  const box = $('completion-box');
  if (box) box.style.display = 'none';
}

function getCompletionContext() {
  if (!cm) return null;
  const cur = cm.getCursor();
  const before = cm.getLine(cur.line).slice(0, cur.ch);
  const cite = before.match(/\\cite[a-zA-Z*]*\{([^}]*)$/);
  const ref = before.match(/\\(?:ref|eqref|cref|Cref)\{([^}]*)$/);
  const match = cite || ref;
  if (!match) return null;
  const open = before.lastIndexOf('{');
  return {
    type: cite ? 'cite' : 'ref',
    prefix: match[1] || '',
    from: { line: cur.line, ch: open + 1 },
    to: cur
  };
}

function showContextCompletion() {
  const ctx = getCompletionContext();
  const box = $('completion-box');
  if (!ctx || !box) { hideCompletion(); return; }
  const source = ctx.type === 'cite'
    ? projectSymbols.citations.map(c => ({ key: c.key, detail: [c.author, c.year, c.title].filter(Boolean).join(' · ') }))
    : projectSymbols.labels.map(l => ({ key: l.key, detail: `${l.file}:${l.line}` }));
  const items = source
    .filter(item => item.key.toLowerCase().includes(ctx.prefix.toLowerCase()))
    .slice(0, 24);
  if (!items.length) { hideCompletion(); return; }
  const coords = cm.cursorCoords(null, 'page');
  box.innerHTML = '';
  items.forEach(item => {
    const row = document.createElement('div');
    row.className = 'completion-item';
    row.innerHTML = `<div class="completion-key">${item.key}</div><div class="completion-detail">${item.detail || ''}</div>`;
    row.onmousedown = e => {
      e.preventDefault();
      cm.replaceRange(item.key, ctx.from, ctx.to);
      hideCompletion();
      cm.focus();
    };
    box.appendChild(row);
  });
  box.style.left = coords.left + 'px';
  box.style.top = (coords.bottom + 4) + 'px';
  box.style.display = 'block';
}
