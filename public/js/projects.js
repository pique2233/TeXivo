// ─── Projects Panel ──────────────────────────────────────────────────────────
function renderProjectsPanel(body, actions) {
  actions.innerHTML = `
    <button class="sp-btn" id="btn-new-proj" title="New project">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
    </button>`;
  $('btn-new-proj').onclick = createProject;

  const ul = document.createElement('ul');
  ul.id = 'project-list';
  ul.style.cssText = 'list-style:none;padding:0;margin:0';
  body.appendChild(ul);
  renderProjectList(ul);
}

function renderProjectList(ul) {
  if (!ul) ul = $('project-list');
  if (!ul) return;
  ul.innerHTML = '';
  if (projects.length === 0) {
    ul.innerHTML = '<li class="empty-msg">No projects yet.<br><a id="link-new-proj">Create one</a></li>';
    const a = ul.querySelector('#link-new-proj');
    if (a) a.onclick = createProject;
    return;
  }
  projects.forEach(p => {
    const li = document.createElement('li');
    li.className = 'proj-item' + (p.name === currentProject ? ' active' : '');
    li.innerHTML = `
      <div class="proj-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg></div>
      <div class="proj-meta"><div class="proj-name">${p.name}</div></div>
      <div class="proj-acts">
        <button class="proj-act" title="Rename" data-action="rename" data-name="${p.name}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </button>
        <button class="proj-act del" title="Delete" data-action="delete" data-name="${p.name}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
        </button>
      </div>`;
    li.querySelector('.proj-meta').onclick = () => openProject(p.name);
    li.querySelectorAll('[data-action]').forEach(btn => {
      btn.onclick = e => { e.stopPropagation(); handleProjectAction(btn.dataset.action, btn.dataset.name); };
    });
    ul.appendChild(li);
  });
}

async function loadProjects() {
  try {
    projects = await api('/api/projects');
    renderProjectList();
    if (projects.length > 0 && !currentProject) {
      await openProject(projects[0].name);
    }
  } catch(e) { toast('Failed to load projects: ' + e.message, 'error'); }
}

async function openProject(name) {
  if (isDirty && currentFile) await saveCurrent();
  currentProject = name;
  currentFile = null;
  isDirty = false;
  renderProjectList();
  await loadProjectConfig();
  await loadFileTree();
  await loadSymbols();
  const main = fileTree.find(f => (f.path || f.name) === projectConfig.mainFile)
    || fileTree.find(f => f.name === 'main.tex')
    || fileTree.find(f => f.name.endsWith('.tex'));
  if (main) await openFile(main.path || main.name);
  else { cm && cm.setValue(''); }
  // Force-open files panel (refresh if already open)
  if (activePanel !== 'files') { activePanel = null; togglePanel('files'); }
  else { renderFilesPanel($('sp-body'), $('sp-actions')); }
}

async function createProject() {
  showModal(`
    <h3>New Project</h3>
    <input class="modal-input" id="modal-proj-name" placeholder="Project name">
    <div class="modal-btns">
      <button class="btn modal-cancel">Cancel</button>
      <button class="btn primary modal-ok">Create</button>
    </div>`, async (modal) => {
    const name = modal.querySelector('#modal-proj-name').value.trim();
    if (!name) return;
    try {
      await api('/api/projects', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name }) });
      await loadProjects();
      await openProject(name);
      toast('Created ' + name, 'success');
    } catch(e) { toast(e.message, 'error'); }
  });
}

function handleProjectAction(action, name) {
  if (action === 'rename') {
    showModal(`
      <h3>Rename Project</h3>
      <input class="modal-input" id="modal-rename" value="${name}" placeholder="New name">
      <div class="modal-btns">
        <button class="btn modal-cancel">Cancel</button>
        <button class="btn primary modal-ok">Rename</button>
      </div>`, async (modal) => {
      const newName = modal.querySelector('#modal-rename').value.trim();
      if (!newName || newName === name) return;
      try {
        await api(`/api/projects/${encodeURIComponent(name)}/rename`, {
          method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ newName })
        });
        if (currentProject === name) currentProject = newName;
        await loadProjects();
        toast('Renamed to ' + newName, 'success');
      } catch(e) { toast(e.message, 'error'); }
    });
  } else if (action === 'delete') {
    showModal(`
      <h3>Delete Project</h3>
      <p>Delete <strong>${name}</strong>? This cannot be undone.</p>
      <div class="modal-btns">
        <button class="btn modal-cancel">Cancel</button>
        <button class="btn danger modal-ok">Delete</button>
      </div>`, async () => {
      try {
        await api(`/api/projects/${encodeURIComponent(name)}`, { method: 'DELETE' });
        if (currentProject === name) { currentProject = null; currentFile = null; cm && cm.setValue(''); }
        await loadProjects();
        toast('Deleted ' + name, 'success');
      } catch(e) { toast(e.message, 'error'); }
    });
  }
}
