// ─── State ───────────────────────────────────────────────────────────────────
let currentProject = null;
let currentFile    = null;
let projects       = [];
let fileTree       = [];
let cm             = null;
let autoSaveTimer  = null;
let autoCompileTimer = null;
let isDirty        = false;
let activePanel    = null;
let projectConfig  = { mainFile: 'main.tex', engine: 'pdflatex', autoCompile: false };
let projectSymbols = { citations: [], labels: [], refs: [], outline: [], images: [], texFiles: [] };
let lastDiagnostics = [];
let pdfDoc = null;
let pdfScale = 1.25;
let pdfRenderedScale = pdfScale;
let pdfVisualScale = pdfScale;
let currentPdfUrl = null;
let pdfRenderToken = 0;
let pdfPageViews = new Map();
let pdfRenderInFlight = false;
let pdfRenderQueued = false;
let pdfQueuedAnchor = null;
let pdfZoomCommitTimer = null;
let pdfGestureStartScale = null;
let pdfGestureAnchor = null;

// ─── Helpers ─────────────────────────────────────────────────────────────────
const $  = id => document.getElementById(id);
const qs = sel => document.querySelector(sel);
const qsa = sel => document.querySelectorAll(sel);

function toast(msg, type = 'info') {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'toast show ' + type;
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 3000);
}

function showModal(html, onConfirm) {
  const modal = $('modal');
  modal.innerHTML = html;
  $('overlay').classList.add('show');
  const ok = modal.querySelector('.modal-ok');
  const cancel = modal.querySelector('.modal-cancel');
  if (ok) ok.onclick = () => { hideModal(); onConfirm && onConfirm(modal); };
  if (cancel) cancel.onclick = hideModal;
  const inp = modal.querySelector('.modal-input');
  if (inp) { inp.focus(); inp.select(); }
}
function hideModal() { $('overlay').classList.remove('show'); }

async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  if (!res.ok) {
    const txt = await res.text().catch(() => res.statusText);
    throw new Error(txt || res.statusText);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) return res.json();
  return res;
}

async function loadProjectConfig() {
  if (!currentProject) return;
  projectConfig = await api(`/api/projects/${encodeURIComponent(currentProject)}/config`);
  if ($('engine')) $('engine').value = projectConfig.engine || 'pdflatex';
  if ($('auto-compile')) $('auto-compile').checked = !!projectConfig.autoCompile;
}

async function saveProjectConfig(patch) {
  if (!currentProject) return;
  projectConfig = await api(`/api/projects/${encodeURIComponent(currentProject)}/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...projectConfig, ...patch })
  });
  if ($('engine')) $('engine').value = projectConfig.engine || 'pdflatex';
  if ($('auto-compile')) $('auto-compile').checked = !!projectConfig.autoCompile;
}

async function loadSymbols() {
  if (!currentProject) return;
  projectSymbols = await api(`/api/projects/${encodeURIComponent(currentProject)}/symbols`);
}

function goToLine(line, column = 1) {
  if (!cm || !line) return;
  const pos = { line: Math.max(0, line - 1), ch: Math.max(0, column - 1) };
  cm.focus();
  cm.setCursor(pos);
  cm.scrollIntoView(pos, 120);
}

function setStatus(text, type = '') {
  const status = $('status');
  const label = $('status-text');
  if (!status || !label) return;
  status.className = 'status' + (type ? ' ' + type : '');
  label.textContent = text;
}

// ─── CodeMirror ──────────────────────────────────────────────────────────────
function initEditor() {
  const ta = $('editor');
  cm = CodeMirror.fromTextArea(ta, {
    mode: 'stex',
    theme: 'default',
    lineNumbers: true,
    lineWrapping: true,
    tabSize: 2,
    indentWithTabs: false,
    autofocus: true,
    gutters: ['CodeMirror-linenumbers', 'diagnostic-gutter'],
    extraKeys: {
      'Ctrl-Enter': compileCurrent,
      'Cmd-Enter':  compileCurrent,
      'Ctrl-S':     saveCurrent,
      'Cmd-S':      saveCurrent,
      'Esc': hideCompletion,
    }
  });
  cm.on('change', () => { isDirty = true; resetAutoSave(); resetAutoCompile(); scheduleCompletion(); });
  cm.on('cursorActivity', () => { updateCursorPos(); scheduleCompletion(); });
}

function updateCursorPos() {
  if (!cm) return;
  const c = cm.getCursor();
  const el = $('cursor-pos');
  if (el) el.textContent = `Ln ${c.line+1}, Col ${c.ch+1}`;
}

function resetAutoSave() {
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => saveCurrent({ silent: true }), 30000);
}

function resetAutoCompile() {
  clearTimeout(autoCompileTimer);
  if (!projectConfig.autoCompile) return;
  autoCompileTimer = setTimeout(() => {
    if (currentProject && currentFile && isDirty) compileCurrent({ silent: true });
  }, 1800);
}

// ─── Side Panel ──────────────────────────────────────────────────────────────
function togglePanel(name) {
  const panel = $('side-panel');
  if (activePanel === name) {
    panel.classList.remove('open');
    activePanel = null;
    qsa('.ibar-btn').forEach(b => b.classList.remove('active'));
    return;
  }
  activePanel = name;
  panel.classList.add('open');
  qsa('.ibar-btn').forEach(b => b.classList.remove('active'));
  $('ib-' + name).classList.add('active');

  const title = {
    projects: 'Projects', files: 'Files', outline: 'Outline', search: 'Search',
    assets: 'Figures & Tables', history: 'History', templates: 'Templates',
    translate: 'Translate', health: 'Environment'
  };
  $('sp-title').textContent = title[name] || name;

  // Render panel content
  const body = $('sp-body');
  const actions = $('sp-actions');
  body.innerHTML = '';
  actions.innerHTML = '';

  if (name === 'projects') renderProjectsPanel(body, actions);
  else if (name === 'files') renderFilesPanel(body, actions);
  else if (name === 'outline') renderOutlinePanel(body);
  else if (name === 'search') renderSearchPanel(body);
  else if (name === 'assets') renderAssetsPanel(body);
  else if (name === 'history') renderHistoryPanel(body);
  else if (name === 'health') renderHealthPanel(body);
  else if (name === 'templates') renderTemplatesPanel(body);
}
