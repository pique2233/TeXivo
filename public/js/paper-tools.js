// ─── Paper workflow panels ───────────────────────────────────────────────────
function renderOutlinePanel(body) {
  if (!currentProject) { body.innerHTML = '<div class="empty-msg">Open a project first.</div>'; return; }
  if (!projectSymbols.outline.length) {
    body.innerHTML = '<div class="empty-msg">No sections found.</div>';
    return;
  }
  body.innerHTML = '';
  projectSymbols.outline.forEach(item => {
    const row = document.createElement('div');
    row.className = 'list-row outline-lv-' + item.level;
    row.innerHTML = `<div class="list-title">${item.title}</div><div class="list-meta">${item.file}:${item.line}</div>`;
    row.onclick = async () => { if (currentFile !== item.file) await openFile(item.file); goToLine(item.line); };
    body.appendChild(row);
  });
}

function renderSearchPanel(body) {
  body.innerHTML = `
    <div class="side-tools">
      <label class="field">Find<input id="search-q" placeholder="Text across .tex/.bib/.sty"></label>
      <label class="field">Replace with<input id="replace-q" placeholder="Optional"></label>
      <div class="row-actions">
        <button class="mini-btn primary" id="btn-search-run">Search</button>
        <button class="mini-btn" id="btn-replace-run">Replace all</button>
      </div>
    </div>
    <div id="search-results"></div>`;
  $('btn-search-run').onclick = runProjectSearch;
  $('btn-replace-run').onclick = runProjectReplace;
  $('search-q').onkeydown = e => { if (e.key === 'Enter') runProjectSearch(); };
}

async function runProjectSearch() {
  const q = $('search-q').value;
  if (!q) return;
  const box = $('search-results');
  box.innerHTML = '<div class="empty-msg">Searching…</div>';
  const data = await api(`/api/projects/${encodeURIComponent(currentProject)}/search?q=${encodeURIComponent(q)}`);
  box.innerHTML = '';
  if (!data.matches.length) { box.innerHTML = '<div class="empty-msg">No matches.</div>'; return; }
  data.matches.forEach(m => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `<div class="list-title">${m.text || '(blank line)'}</div><div class="list-meta">${m.file}:${m.line}</div>`;
    row.onclick = async () => { if (currentFile !== m.file) await openFile(m.file); goToLine(m.line, m.column); };
    box.appendChild(row);
  });
}

async function runProjectReplace() {
  const q = $('search-q').value;
  const replacement = $('replace-q').value;
  if (!q) return;
  showModal(`
    <h3>Replace all</h3>
    <p>Replace all occurrences of <strong>${q}</strong> across project text files?</p>
    <div class="modal-btns"><button class="btn modal-cancel">Cancel</button><button class="btn danger modal-ok">Replace</button></div>`,
    async () => {
      const data = await api(`/api/projects/${encodeURIComponent(currentProject)}/replace`, {
        method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ q, replacement })
      });
      await loadSymbols();
      if (currentFile) await openFile(currentFile);
      toast(`Replaced ${data.count} occurrence(s)`, 'success');
    });
}

function renderAssetsPanel(body) {
  if (!currentProject) { body.innerHTML = '<div class="empty-msg">Open a project first.</div>'; return; }
  body.innerHTML = `
    <div class="side-tools">
      <div class="row-actions">
        <button class="mini-btn primary" id="btn-refresh-assets">Refresh</button>
        <button class="mini-btn" id="btn-table-helper">CSV to table</button>
      </div>
    </div>
    <div id="asset-list"></div>`;
  $('btn-refresh-assets').onclick = async () => { await loadSymbols(); renderAssetsPanel(body); };
  $('btn-table-helper').onclick = showTableHelper;
  const list = $('asset-list');
  if (!projectSymbols.images.length) { list.innerHTML = '<div class="empty-msg">No figures found.</div>'; return; }
  projectSymbols.images.forEach(img => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `<div class="list-title">${img.name}</div><div class="list-meta">${img.path}</div>`;
    row.onclick = () => insertFigure(img.path);
    list.appendChild(row);
  });
}

function insertFigure(imagePath) {
  const label = 'fig:' + imagePath.split('/').pop().replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '');
  ins(`\\\\begin{figure}[t]\\n  \\\\centering\\n  \\\\includegraphics[width=\\\\columnwidth]{${imagePath}}\\n  \\\\caption{}\\n  \\\\label{${label}}\\n\\\\end{figure}`);
}

function showTableHelper() {
  showModal(`
    <h3>CSV to LaTeX table</h3>
    <textarea class="modal-input" id="modal-csv" rows="8" placeholder="Metric,Value\\nAccuracy,91.2"></textarea>
    <div class="modal-btns"><button class="btn modal-cancel">Cancel</button><button class="btn primary modal-ok">Insert</button></div>`,
    modal => {
      const csv = modal.querySelector('#modal-csv').value.trim();
      if (!csv) return;
      const rows = csv.split(/\r?\n/).map(line => line.split(',').map(cell => cell.trim().replace(/&/g, '\\\\&')));
      const cols = rows[0] ? rows[0].length : 1;
      const body = rows.map((row, i) => `    ${row.join(' & ')} \\\\\\\\${i === 0 ? '\\n    \\\\midrule' : ''}`).join('\n');
      ins(`\\\\begin{table}[t]\\n  \\\\centering\\n  \\\\begin{tabular}{${'l'.repeat(cols)}}\\n    \\\\toprule\\n${body}\\n    \\\\bottomrule\\n  \\\\end{tabular}\\n  \\\\caption{}\\n  \\\\label{tab:}\\n\\\\end{table}`);
    });
}

async function renderHistoryPanel(body) {
  if (!currentProject || !currentFile) { body.innerHTML = '<div class="empty-msg">Open a text file first.</div>'; return; }
  body.innerHTML = '<div class="empty-msg">Loading history…</div>';
  const data = await api(`/api/projects/${encodeURIComponent(currentProject)}/history?file=${encodeURIComponent(currentFile)}`);
  body.innerHTML = `<div class="side-tools"><div class="list-title">${currentFile}</div><div class="list-meta">Snapshots are created before overwriting saved text.</div></div>`;
  if (!data.history.length) { body.innerHTML += '<div class="empty-msg">No snapshots yet.</div>'; return; }
  data.history.forEach(h => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `<div class="list-title">${new Date(h.mtime).toLocaleString()}</div><div class="list-meta">${h.id}</div>`;
    row.onclick = () => restoreHistory(h.id);
    body.appendChild(row);
  });
}

async function restoreHistory(id) {
  showModal(`
    <h3>Restore snapshot</h3>
    <p>Restore this snapshot into <strong>${currentFile}</strong>?</p>
    <div class="modal-btns"><button class="btn modal-cancel">Cancel</button><button class="btn danger modal-ok">Restore</button></div>`,
    async () => {
      await api(`/api/projects/${encodeURIComponent(currentProject)}/history`, {
        method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ file: currentFile, id })
      });
      await openFile(currentFile);
      toast('Snapshot restored', 'success');
    });
}

async function renderHealthPanel(body) {
  body.innerHTML = '<div class="empty-msg">Checking…</div>';
  const data = await api('/api/health');
  body.innerHTML = '<div class="side-tools"><div class="list-title">Local TeX environment</div></div>';
  Object.entries(data.engines || {}).forEach(([name, version]) => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `<div class="list-title">${version ? '✓' : '×'} ${name}</div><div class="list-meta">${version || 'not found'}</div>`;
    body.appendChild(row);
  });
  (data.recommendations || []).forEach(text => {
    const row = document.createElement('div');
    row.className = 'list-row diagnostic reference';
    row.innerHTML = `<div class="list-title">${text}</div>`;
    body.appendChild(row);
  });
}
