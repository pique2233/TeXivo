// ─── Dark Mode ───────────────────────────────────────────────────────────────
function initDarkMode() {
  const saved = localStorage.getItem('darkMode');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  if (saved === 'true' || (saved === null && prefersDark)) {
    document.body.classList.add('dark');
  }
}

function toggleDarkMode() {
  const isDark = document.body.classList.toggle('dark');
  localStorage.setItem('darkMode', isDark);
}

// ─── Divider Drag ────────────────────────────────────────────────────────────
function initDivider() {
  const divider  = $('divider');
  const edWrap   = qs('.editor-wrap');
  const prevWrap = qs('.preview-wrap');
  const workspace = qs('.workspace');
  let dragging = false;

  divider.addEventListener('mousedown', e => {
    dragging = true;
    divider.classList.add('drag');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    e.preventDefault();
  });
  document.addEventListener('mousemove', e => {
    if (!dragging) return;
    const rect = workspace.getBoundingClientRect();
    const pct = Math.min(Math.max((e.clientX - rect.left) / rect.width * 100, 20), 80);
    edWrap.style.flex = 'none';
    edWrap.style.width = pct + '%';
    prevWrap.style.flex = '1';
    prevWrap.style.width = '';
    cm && cm.refresh();
  });
  document.addEventListener('mouseup', () => {
    if (dragging) {
      dragging = false;
      divider.classList.remove('drag');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
  });
}

// ─── Toolbar inline insert ────────────────────────────────────────────────────
function ins(snippet) {
  if (!cm) return;
  // Replace escaped newlines
  const s = snippet.replace(/\\n/g, '\n');
  const sel = cm.getSelection();
  if (sel && s.includes('{}')) {
    cm.replaceSelection(s.replace('{}', '{' + sel + '}'));
  } else {
    cm.replaceSelection(s);
    // Move cursor inside braces if empty
    if (s.endsWith('{}')) {
      const cur = cm.getCursor();
      cm.setCursor({ line: cur.line, ch: cur.ch - 1 });
    }
  }
  cm.focus();
}

// ─── Wire Events ─────────────────────────────────────────────────────────────
function wireEvents() {
  // Header
  $('btn-compile').onclick = compileCurrent;
  $('btn-save').onclick    = saveCurrent;
  $('btn-dl-pdf').onclick  = downloadPdf;
  $('btn-dl-tex').onclick  = downloadTex;
  $('btn-dl-zip').onclick  = downloadZip;
  $('btn-sync-pdf').onclick = jumpPdfToCursor;
  $('pdf-zoom-out').onclick = () => zoomPdf(-0.25);
  $('pdf-zoom-in').onclick = () => zoomPdf(0.25);
  $('pdf-fit-width').onclick = fitPdfWidth;
  initPdfInteractions();
  $('engine').onchange = () => saveProjectConfig({ engine: $('engine').value }).catch(e => toast(e.message, 'error'));
  $('auto-compile').onchange = () => saveProjectConfig({ autoCompile: $('auto-compile').checked }).catch(e => toast(e.message, 'error'));

  // Icon bar
  $('ib-projects').onclick  = () => togglePanel('projects');
  $('ib-files').onclick     = () => togglePanel('files');
  $('ib-outline').onclick   = () => togglePanel('outline');
  $('ib-search').onclick    = () => togglePanel('search');
  $('ib-assets').onclick    = () => togglePanel('assets');
  $('ib-history').onclick   = () => togglePanel('history');
  $('ib-templates').onclick = () => togglePanel('templates');
  $('ib-translate').onclick = () => { showPreviewTab('translate'); };
  $('ib-dark').onclick      = toggleDarkMode;
  $('ib-health').onclick    = () => togglePanel('health');

  // Preview tabs
  qsa('.ptab').forEach(tab => {
    tab.onclick = () => showPreviewTab(tab.dataset.pane);
  });

  // Translate
  $('btn-tr').onclick     = doTranslate;
  $('btn-tr-sel').onclick = translateFromSelection;
  $('btn-tr-ins').onclick = insertTranslation;
  $('tr-swap').onclick    = swapLanguages;

  // File inputs
  $('fi-files').onchange = e => { uploadFiles(Array.from(e.target.files)); e.target.value = ''; };
  $('fi-folder').onchange = e => { uploadFiles(Array.from(e.target.files)); e.target.value = ''; };

  // Drag-and-drop onto entire main area
  const mainArea = qs('.main');
  mainArea.addEventListener('dragover', e => {
    e.preventDefault();
    e.stopPropagation();
    mainArea.classList.add('drag-over');
  });
  mainArea.addEventListener('dragleave', e => {
    if (!mainArea.contains(e.relatedTarget)) mainArea.classList.remove('drag-over');
  });
  mainArea.addEventListener('drop', async e => {
    e.preventDefault();
    e.stopPropagation();
    mainArea.classList.remove('drag-over');
    if (!currentProject) { toast('Open a project first', 'error'); return; }
    const items = e.dataTransfer.items;
    if (items && items.length > 0) {
      const entries = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file') {
          const entry = items[i].webkitGetAsEntry ? items[i].webkitGetAsEntry() : null;
          if (entry) entries.push(entry);
        }
      }
      if (entries.length > 0) {
        const files = [];
        for (const entry of entries) {
          const f = await readAllEntries(entry);
          files.push(...f);
        }
        uploadFiles(files);
      } else {
        uploadFiles(Array.from(e.dataTransfer.files));
      }
    } else {
      uploadFiles(Array.from(e.dataTransfer.files));
    }
  });

  // Modal close on overlay click
  $('overlay').addEventListener('click', e => { if (e.target === $('overlay')) hideModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { hideModal(); hideCompletion(); } });
  document.addEventListener('mousedown', e => { if (!$('completion-box').contains(e.target)) hideCompletion(); });
}

// ─── CSS animation for spinner ────────────────────────────────────────────────
const spinStyle = document.createElement('style');
spinStyle.textContent = '@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}';
document.head.appendChild(spinStyle);

// ─── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  initDarkMode();
  initEditor();
  initDivider();
  wireEvents();
  await loadProjects();
  togglePanel('projects');
});
