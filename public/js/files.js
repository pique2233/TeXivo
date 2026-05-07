// ─── Files Panel ─────────────────────────────────────────────────────────────
function renderFilesPanel(body, actions) {
  if (!currentProject) {
    body.innerHTML = '<div class="empty-msg">Open a project first.</div>';
    return;
  }
  actions.innerHTML = `
    <button class="sp-btn" id="btn-new-file" title="New file">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>
    </button>
    <button class="sp-btn" id="btn-new-folder" title="New folder">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/></svg>
    </button>
    <button class="sp-btn" id="btn-upload" title="Upload files / folders (or drag onto editor)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0018 9h-1.26A8 8 0 103 16.3"/></svg>
    </button>
    <button class="sp-btn" id="btn-upload-folder" title="Upload folder">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/><polyline points="12 11 12 17"/><polyline points="9 14 12 11 15 14"/></svg>
    </button>`;
  $('btn-new-file').onclick = newFile;
  $('btn-new-folder').onclick = newFolder;
  $('btn-upload').onclick = () => $('fi-files').click();
  $('btn-upload-folder').onclick = () => $('fi-folder').click();

  const ul = document.createElement('ul');
  ul.id = 'file-list';
  ul.style.cssText = 'list-style:none;padding:0;margin:0';
  body.appendChild(ul);
  renderFileTree(ul);
}

async function loadFileTree() {
  if (!currentProject) return;
  try {
    fileTree = await api(`/api/projects/${encodeURIComponent(currentProject)}/files`);
    renderFileTree();
  } catch(e) { toast('Failed to load files: ' + e.message, 'error'); }
}

function renderFileTree(ul) {
  if (!ul) ul = $('file-list');
  if (!ul) return;
  ul.innerHTML = '';
  if (!fileTree || fileTree.length === 0) {
    ul.innerHTML = '<li class="empty-msg">No files yet.<br>Drop a folder here or use the + button.</li>';
    return;
  }
  // Filter out placeholder files, but keep directory entries so empty folders show.
  const filteredTree = fileTree.filter(f => {
    const relPath = f.path || f.name || '';
    return relPath.split('/').pop() !== '.gitkeep';
  });
  if (filteredTree.length === 0) {
    ul.innerHTML = '<li class="empty-msg">No files yet.<br>Drop a folder here or use the + button.</li>';
    return;
  }
  // Build tree from full relative paths. The API returns both a display name
  // and a path; using only name flattens files from subfolders into the root.
  const tree = {};
  function ensureDir(parts) {
    let node = tree;
    parts.forEach(part => {
      if (!node[part] || node[part] === null) node[part] = {};
      node = node[part];
    });
    return node;
  }
  filteredTree.forEach(f => {
    const relPath = (f.path || f.name || '').replace(/^\/+|\/+$/g, '');
    if (!relPath) return;
    const parts = relPath.split('/').filter(Boolean);
    if (f.type === 'directory') {
      ensureDir(parts);
      return;
    }
    const fileName = parts.pop();
    ensureDir(parts)[fileName] = null;
  });
  function renderNode(node, prefix, container, depth) {
    const keys = Object.keys(node).sort((a,b) => {
      const aDir = node[a] !== null && typeof node[a] === 'object';
      const bDir = node[b] !== null && typeof node[b] === 'object';
      if (aDir !== bDir) return aDir ? -1 : 1;
      return a.localeCompare(b);
    });
    keys.forEach(key => {
      const fullPath = prefix ? prefix + '/' + key : key;
      const isDir = node[key] !== null && typeof node[key] === 'object';
      const li = document.createElement('li');
      li.style.paddingLeft = (depth * 12) + 'px';
      if (isDir) {
        li.className = 'ftree-item is-dir';
        li.innerHTML = `<span class="ftree-icon">📁</span><span class="ftree-name">${key}</span>`;
        container.appendChild(li);
        const sub = document.createElement('ul');
        sub.style.cssText = 'list-style:none;padding:0;margin:0';
        container.appendChild(sub);
        renderNode(node[key], fullPath, sub, depth + 1);
      } else {
        li.className = 'ftree-item' + (fullPath === currentFile ? ' active' : '');
        const ext = key.split('.').pop().toLowerCase();
        const icon = { tex:'📄', bib:'📚', pdf:'📕', png:'🖼', jpg:'🖼', jpeg:'🖼', svg:'🖼', gif:'🖼' }[ext] || '📄';
        const isMain = fullPath === projectConfig.mainFile;
        li.innerHTML = `<span class="ftree-icon">${icon}</span><span class="ftree-name" title="${fullPath}">${key}${isMain ? '<span class="badge">main</span>' : ''}</span>
          ${ext === 'tex' ? `<button class="ftree-del" title="Set as main" data-main="${fullPath}">★</button>` : ''}
          <button class="ftree-del" title="Delete" data-path="${fullPath}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg>
          </button>`;
        li.querySelector('.ftree-name').onclick = () => openFile(fullPath);
        const mainBtn = li.querySelector('[data-main]');
        if (mainBtn) mainBtn.onclick = async e => {
          e.stopPropagation();
          await saveProjectConfig({ mainFile: fullPath });
          renderFileTree();
          toast('Main file set: ' + fullPath, 'success');
        };
        li.querySelector('[data-path]').onclick = e => { e.stopPropagation(); deleteFile(fullPath); };
        container.appendChild(li);
      }
    });
  }
  renderNode(tree, '', ul, 0);
}

async function openFile(path) {
  if (isDirty && currentFile) await saveCurrent();
  currentFile = path;
  isDirty = false;
  renderFileTree();
  const ext = path.split('.').pop().toLowerCase();
  if (['png','jpg','jpeg','gif','svg'].includes(ext)) {
    cm.setValue(`% Image: ${path}\n% (binary file — not editable here)`);
    return;
  }
  try {
    const res = await api(`/api/projects/${encodeURIComponent(currentProject)}/files/${encodeURIComponent(path)}`);
    const text = await res.text();
    cm.setValue(text);
    cm.clearHistory();
    await loadSymbols().catch(() => {});
    if (activePanel === 'outline') renderOutlinePanel($('sp-body'));
    if (activePanel === 'assets') renderAssetsPanel($('sp-body'));
  } catch(e) { toast('Failed to open: ' + e.message, 'error'); }
}

async function saveCurrent(opts = {}) {
  if (!currentProject || !currentFile) return;
  const content = cm.getValue();
  try {
    await api(`/api/projects/${encodeURIComponent(currentProject)}/files/${encodeURIComponent(currentFile)}`, {
      method: 'PUT', headers: {'Content-Type':'text/plain'}, body: content
    });
    isDirty = false;
    await loadSymbols().catch(() => {});
    if (!opts.silent) toast('Saved', 'success');
  } catch(e) { toast('Save failed: ' + e.message, 'error'); }
}

async function deleteFile(path) {
  showModal(`
    <h3>Delete File</h3>
    <p>Delete <strong>${path}</strong>?</p>
    <div class="modal-btns">
      <button class="btn modal-cancel">Cancel</button>
      <button class="btn danger modal-ok">Delete</button>
    </div>`, async () => {
    try {
      await api(`/api/projects/${encodeURIComponent(currentProject)}/files/${encodeURIComponent(path)}`, { method: 'DELETE' });
      if (currentFile === path) { currentFile = null; cm.setValue(''); }
      await loadFileTree();
      await loadSymbols().catch(() => {});
      renderFileTree();
      toast('Deleted', 'success');
    } catch(e) { toast(e.message, 'error'); }
  });
}

function newFile() {
  if (!currentProject) { toast('Open a project first', 'error'); return; }
  showModal(`
    <h3>New File</h3>
    <input class="modal-input" id="modal-file-name" placeholder="e.g. chapters/intro.tex">
    <p style="font-size:11px;color:var(--fg-3);margin:-8px 0 10px">Use / to create in subfolder, e.g. chapters/intro.tex</p>
    <div class="modal-btns">
      <button class="btn modal-cancel">Cancel</button>
      <button class="btn primary modal-ok">Create</button>
    </div>`, async (modal) => {
    const name = modal.querySelector('#modal-file-name').value.trim();
    if (!name) return;
    try {
      await api(`/api/projects/${encodeURIComponent(currentProject)}/files/${encodeURIComponent(name)}`, {
        method: 'PUT', headers: {'Content-Type':'text/plain'}, body: ''
      });
      await loadFileTree();
      await loadSymbols().catch(() => {});
      renderFileTree();
      await openFile(name);
      toast('Created ' + name, 'success');
    } catch(e) { toast(e.message, 'error'); }
  });
}

function newFolder() {
  if (!currentProject) { toast('Open a project first', 'error'); return; }
  showModal(`
    <h3>New Folder</h3>
    <input class="modal-input" id="modal-folder-name" placeholder="folder name">
    <div class="modal-btns">
      <button class="btn modal-cancel">Cancel</button>
      <button class="btn primary modal-ok">Create</button>
    </div>`, async (modal) => {
    const name = modal.querySelector('#modal-folder-name').value.trim();
    if (!name) return;
    // Create a .gitkeep file inside to materialize the folder
    try {
      await api(`/api/projects/${encodeURIComponent(currentProject)}/files/${encodeURIComponent(name + '/.gitkeep')}`, {
        method: 'PUT', headers: {'Content-Type':'text/plain'}, body: ''
      });
      await loadFileTree();
      await loadSymbols().catch(() => {});
      renderFileTree();
      toast('Created folder: ' + name, 'success');
    } catch(e) { toast(e.message, 'error'); }
  });
}

// ─── Upload ──────────────────────────────────────────────────────────────────
async function uploadFiles(files) {
  if (!currentProject) { toast('Open a project first', 'error'); return; }
  if (!files || files.length === 0) return;
  // Send all files in one multipart request
  const fd = new FormData();
  for (const file of files) {
    const rel = file.webkitRelativePath || file.name;
    const parts = rel.split('/');
    // Strip top-level folder name (from webkitdirectory or drag-drop)
    const uploadPath = parts.length > 1 ? parts.slice(1).join('/') : parts[0];
    fd.append('file', file, uploadPath);
  }
  try {
    const result = await api(`/api/projects/${encodeURIComponent(currentProject)}/upload`, { method: 'POST', body: fd });
    const count = result.uploaded ? result.uploaded.length : 0;
    await loadFileTree();
    await loadSymbols().catch(() => {});
    renderFileTree();
    toast(`Uploaded ${count} file(s)`, 'success');
  } catch(e) {
    toast('Upload failed: ' + e.message, 'error');
  }
}

// Recursively read FileSystemDirectoryEntry → File list with webkitRelativePath
async function readAllEntries(entry) {
  const files = [];
  async function traverse(ent, prefix) {
    if (ent.isFile) {
      const f = await new Promise((res, rej) => ent.file(res, rej));
      Object.defineProperty(f, 'webkitRelativePath', { value: prefix + f.name, writable: false, configurable: true });
      files.push(f);
    } else if (ent.isDirectory) {
      const reader = ent.createReader();
      // readEntries returns batches — must call repeatedly until empty
      let batch;
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const sub of batch) await traverse(sub, prefix + ent.name + '/');
      } while (batch.length > 0);
    }
  }
  await traverse(entry, '');
  return files;
}
