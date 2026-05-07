// ─── Templates Panel ─────────────────────────────────────────────────────────
async function renderTemplatesPanel(body) {
  body.innerHTML = '<div class="empty-msg">Loading…</div>';
  try {
    const templates = await api('/api/templates');
    body.innerHTML = '';
    const ul = document.createElement('ul');
    ul.style.cssText = 'list-style:none;padding:0;margin:0';
    templates.forEach(t => {
      const li = document.createElement('li');
      li.className = 'tpl-item';
      li.innerHTML = `<div class="tpl-icon">📄</div><div class="tpl-meta"><div class="tpl-name">${t.name}</div><div class="tpl-desc">${t.description||''}</div></div>`;
      li.onclick = () => useTemplate(t.id, t.name);
      ul.appendChild(li);
    });
    body.appendChild(ul);
  } catch(e) { body.innerHTML = '<div class="empty-msg">Failed to load templates.</div>'; }
}

async function useTemplate(id, name) {
  showModal(`
    <h3>Create from Template</h3>
    <p>Template: <strong>${name}</strong></p>
    <input class="modal-input" id="modal-tmpl-name" placeholder="Project name" value="${name}">
    <div class="modal-btns">
      <button class="btn modal-cancel">Cancel</button>
      <button class="btn primary modal-ok">Create</button>
    </div>`, async (modal) => {
    const projName = modal.querySelector('#modal-tmpl-name').value.trim();
    if (!projName) return;
    try {
      await api('/api/projects/from-template', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ templateId: id, name: projName })
      });
      await loadProjects();
      await openProject(projName);
      toast('Created from template', 'success');
    } catch(e) { toast(e.message, 'error'); }
  });
}
