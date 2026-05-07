// ─── Compile ─────────────────────────────────────────────────────────────────
async function compileCurrent(opts = {}) {
  if (!currentProject) { toast('No project open', 'error'); return; }
  await saveCurrent({ silent: opts.silent });
  const btn = $('btn-compile');
  btn.disabled = true;
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:13px;height:13px;animation:spin 1s linear infinite"><path d="M21 12a9 9 0 11-18 0 9 9 0 0118 0"/></svg> Compiling…';
  setStatus('Compiling', 'compiling');
  $('log-body').textContent = 'Compiling…';
  try {
    const engine = $('engine') ? $('engine').value : 'pdflatex';
    const bibtex = $('bibtex') ? $('bibtex').checked : false;
    const data = await api(`/api/projects/${encodeURIComponent(currentProject)}/compile`, {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ engine, bibtex, mainFile: projectConfig.mainFile })
    });
    projectConfig.mainFile = data.mainFile || projectConfig.mainFile;
    lastDiagnostics = data.diagnostics || [];
    renderLog(data);
    await loadSymbols().catch(() => {});
    if (data.pdf) {
      const ts = Date.now();
      const url = `/api/projects/${encodeURIComponent(currentProject)}/pdf?t=${ts}`;
      currentPdfUrl = url;
      $('pdf-empty').style.display = 'none';
      $('pdf-viewer').style.display = 'block';
      await renderPdf(url);
      showPreviewTab('pdf');
      setStatus(lastDiagnostics.length ? `${lastDiagnostics.length} warning(s)` : 'Compiled', lastDiagnostics.length ? 'success' : 'success');
      if (!opts.silent) toast('Compiled successfully', 'success');
    } else {
      showPreviewTab('log');
      setStatus('Compile failed', 'error');
      toast('Compilation failed — see log', 'error');
      highlightDiagnostics(lastDiagnostics);
    }
  } catch(e) {
    $('log-body').textContent = e.message;
    showPreviewTab('log');
    setStatus('Compile error', 'error');
    toast('Compile error: ' + e.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:13px;height:13px"><polygon points="5 3 19 12 5 21 5 3"/></svg> Compile';
  }
}

function renderLog(data) {
  const logBody = $('log-body');
  const diagnostics = data.diagnostics || [];
  const raw = data.log || '(no log)';
  logBody.innerHTML = '';
  if (diagnostics.length) {
    const diagBox = document.createElement('div');
    diagBox.className = 'log-diagnostics';
    diagnostics.forEach(d => {
      const row = document.createElement('div');
      row.className = 'list-row diagnostic ' + d.type;
      row.innerHTML = `<div class="list-title">${d.message || d.type}</div><div class="list-meta">${d.file || currentFile || projectConfig.mainFile}${d.line ? ':' + d.line : ''}</div>`;
      row.onclick = async () => {
        const target = d.file || currentFile || projectConfig.mainFile;
        if (target && currentFile !== target) await openFile(target);
        if (d.line) goToLine(d.line);
      };
      diagBox.appendChild(row);
    });
    logBody.appendChild(diagBox);
  }
  const pre = document.createElement('div');
  pre.className = 'log-raw';
  pre.textContent = raw;
  logBody.appendChild(pre);
  highlightDiagnostics(diagnostics);
}

function highlightDiagnostics(diagnostics) {
  if (!cm) return;
  cm.clearGutter('diagnostic-gutter');
  diagnostics.filter(d => d.line).forEach(d => {
    const ln = d.line - 1;
    if (ln >= 0 && ln < cm.lineCount()) {
      const marker = document.createElement('div');
      marker.style.cssText = `color:${d.type === 'error' ? '#e74c3c' : '#f59e0b'};font-size:9px;padding-top:4px;cursor:pointer`;
      marker.textContent = '●';
      marker.title = d.message || d.type;
      marker.onclick = () => goToLine(d.line);
      cm.setGutterMarker(ln, 'diagnostic-gutter', marker);
    }
  });
}

async function renderPdf(url) {
  const viewer = $('pdf-viewer');
  if (!window.pdfjsLib) {
    viewer.innerHTML = '<div class="empty-msg">PDF.js failed to load.</div>';
    return;
  }
  const oldVisualScale = pdfVisualScale || pdfScale;
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const renderScale = pdfScale;
  updatePdfZoomLabel();
  const scrollRatio = viewer.scrollHeight > viewer.clientHeight
    ? viewer.scrollTop / (viewer.scrollHeight - viewer.clientHeight)
    : 0;
  const token = ++pdfRenderToken;
  qsa('.pdf-stack-rendering').forEach(stack => stack.remove());
  const stack = document.createElement('div');
  stack.className = 'pdf-stack pdf-stack-rendering';
  viewer.appendChild(stack);
  const nextPageViews = new Map();
  const doc = await pdfjsLib.getDocument(url).promise;
  if (token !== pdfRenderToken) return;
  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    if (token !== pdfRenderToken) return;
    const viewport = page.getViewport({ scale: renderScale });
    const outputScale = Math.max(1, window.devicePixelRatio || 1);
    const pageWrap = document.createElement('div');
    pageWrap.className = 'pdf-page';
    pageWrap.dataset.page = String(pageNum);
    pageWrap.style.width = viewport.width + 'px';
    pageWrap.style.height = viewport.height + 'px';
    pageWrap.addEventListener('dblclick', e => reverseSyncTex(e, pageNum, canvas));
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width * outputScale);
    canvas.height = Math.floor(viewport.height * outputScale);
    canvas.style.width = viewport.width + 'px';
    canvas.style.height = viewport.height + 'px';
    canvas.dataset.pdfScale = String(renderScale);
    const textLayer = document.createElement('div');
    textLayer.className = 'pdf-text-layer textLayer';
    textLayer.style.width = viewport.width + 'px';
    textLayer.style.height = viewport.height + 'px';
    textLayer.style.setProperty('--scale-factor', viewport.scale);
    pageWrap.appendChild(canvas);
    pageWrap.appendChild(textLayer);
    stack.appendChild(pageWrap);
    nextPageViews.set(pageNum, { pageWrap, canvas, viewport });
    await page.render({
      canvasContext: canvas.getContext('2d'),
      viewport,
      transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null
    }).promise;
    await renderPdfTextLayer(page, textLayer, viewport);
  }
  if (token !== pdfRenderToken) return;
  if (Math.abs(renderScale - pdfScale) > 0.001 && pdfRenderQueued) {
    stack.remove();
    return;
  }
  qsa('.pdf-stack:not(.pdf-stack-rendering)').forEach(oldStack => oldStack.remove());
  stack.classList.remove('pdf-stack-rendering');
  stack.style.zoom = '1';
  pdfDoc = doc;
  pdfRenderedScale = renderScale;
  pdfVisualScale = renderScale;
  pdfPageViews = nextPageViews;
  if (scrollRatio > 0) {
    viewer.scrollTop = scrollRatio * (viewer.scrollHeight - viewer.clientHeight);
  }
  if (Math.abs(oldVisualScale - renderScale) > 0.001) updatePdfZoomLabel();
}

async function renderPdfTextLayer(page, container, viewport) {
  if (!pdfjsLib.renderTextLayer) return;
  try {
    const textContent = await page.getTextContent();
    const task = pdfjsLib.renderTextLayer({
      textContentSource: textContent,
      container,
      viewport,
      textDivs: [],
      enhanceTextSelection: true
    });
    if (task && task.promise) await task.promise;
  } catch (err) {
    console.warn('PDF text layer failed', err);
  }
}

function updatePdfZoomLabel() {
  const label = $('pdf-zoom-label');
  if (label) label.textContent = Math.round(pdfScale * 100) + '%';
}

function clampPdfScale(scale) {
  return Math.max(0.5, Math.min(4, Number(scale) || pdfScale));
}

function capturePdfAnchor(eventOrPoint = null, displayedScale = pdfVisualScale || pdfScale) {
  const viewer = $('pdf-viewer');
  if (!viewer) return null;
  const rect = viewer.getBoundingClientRect();
  const clientX = eventOrPoint && Number.isFinite(eventOrPoint.clientX)
    ? eventOrPoint.clientX
    : rect.left + viewer.clientWidth / 2;
  const clientY = eventOrPoint && Number.isFinite(eventOrPoint.clientY)
    ? eventOrPoint.clientY
    : rect.top + viewer.clientHeight / 2;
  return {
    x: clientX - rect.left,
    y: clientY - rect.top,
    scrollLeft: viewer.scrollLeft,
    scrollTop: viewer.scrollTop,
    displayedScale: displayedScale || pdfVisualScale || pdfScale
  };
}

function restorePdfAnchor(anchor, displayedScale) {
  const viewer = $('pdf-viewer');
  if (!viewer || !anchor) return;
  const previous = anchor.displayedScale || pdfVisualScale || displayedScale || 1;
  const ratio = displayedScale / previous;
  viewer.scrollLeft = (anchor.scrollLeft + anchor.x) * ratio - anchor.x;
  viewer.scrollTop = (anchor.scrollTop + anchor.y) * ratio - anchor.y;
}

function getVisiblePdfStack() {
  return qs('#pdf-viewer .pdf-stack:not(.pdf-stack-rendering)');
}

function applyPdfVisualScale(anchor) {
  const stack = getVisiblePdfStack();
  pdfVisualScale = pdfScale;
  updatePdfZoomLabel();
  if (!stack || !pdfRenderedScale) return;
  const ratio = pdfScale / pdfRenderedScale;
  stack.style.zoom = Math.abs(ratio - 1) < 0.001 ? '1' : String(ratio);
  restorePdfAnchor(anchor, pdfVisualScale);
}

function queuePdfRerender(anchor, delay = 220) {
  if (!currentPdfUrl) return;
  pdfQueuedAnchor = anchor || pdfQueuedAnchor;
  pdfRenderQueued = true;
  clearTimeout(pdfZoomCommitTimer);
  pdfZoomCommitTimer = setTimeout(drainPdfRenderQueue, delay);
}

async function drainPdfRenderQueue() {
  if (pdfRenderInFlight) return;
  pdfRenderInFlight = true;
  try {
    while (pdfRenderQueued && currentPdfUrl) {
      const anchor = pdfQueuedAnchor || capturePdfAnchor(null, pdfVisualScale);
      pdfRenderQueued = false;
      pdfQueuedAnchor = null;
      await renderPdf(currentPdfUrl);
      restorePdfAnchor(anchor, pdfVisualScale);
    }
  } catch (err) {
    console.error(err);
    toast('PDF render failed: ' + err.message, 'error');
  } finally {
    pdfRenderInFlight = false;
  }
}

async function setPdfScale(nextScale, opts = {}) {
  const next = clampPdfScale(nextScale);
  if (Math.abs(next - pdfScale) < 0.001) return;
  const anchor = opts.anchor || capturePdfAnchor(opts.event, pdfVisualScale);
  pdfScale = next;
  applyPdfVisualScale(anchor);
  if (currentPdfUrl) queuePdfRerender(capturePdfAnchor(null, pdfVisualScale), opts.commitDelay ?? 220);
}

async function zoomPdf(delta) {
  await setPdfScale(pdfScale + delta);
}

async function fitPdfWidth() {
  const viewer = $('pdf-viewer');
  if (!viewer || !currentPdfUrl) return;
  if (!pdfDoc) await renderPdf(currentPdfUrl);
  if (!pdfDoc) return;
  const page = await pdfDoc.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const available = Math.max(240, viewer.clientWidth - 54);
  await setPdfScale(available / base.width);
}

function initPdfInteractions() {
  const viewer = $('pdf-viewer');
  if (!viewer || viewer.dataset.pdfInteractions === '1') return;
  viewer.dataset.pdfInteractions = '1';
  viewer.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 0.08 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 0.32 : 0.006;
    const factor = Math.exp(-e.deltaY * unit);
    setPdfScale(pdfScale * factor, { anchor: capturePdfAnchor(e, pdfVisualScale) });
  }, { passive: false });
  viewer.addEventListener('gesturestart', e => {
    e.preventDefault();
    pdfGestureStartScale = pdfScale;
    pdfGestureAnchor = capturePdfAnchor(e, pdfVisualScale);
  }, { passive: false });
  viewer.addEventListener('gesturechange', e => {
    e.preventDefault();
    if (!pdfGestureStartScale) pdfGestureStartScale = pdfScale;
    setPdfScale(pdfGestureStartScale * e.scale, { anchor: pdfGestureAnchor || capturePdfAnchor(e, pdfVisualScale) });
  }, { passive: false });
  viewer.addEventListener('gestureend', e => {
    e.preventDefault();
    pdfGestureStartScale = null;
    pdfGestureAnchor = null;
  }, { passive: false });
}

async function reverseSyncTex(e, page, canvas) {
  if (!currentProject) return;
  const rect = canvas.getBoundingClientRect();
  const renderedScale = Number(canvas.dataset.pdfScale) || pdfRenderedScale || pdfScale;
  const x = (e.clientX - rect.left) / renderedScale;
  const y = (e.clientY - rect.top) / renderedScale;
  try {
    const data = await api(`/api/projects/${encodeURIComponent(currentProject)}/synctex/edit`, {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ page, x, y })
    });
    if (data.file) {
      if (currentFile !== data.file) await openFile(data.file);
      goToLine(Number(data.line || 1), Number(data.column || 1));
      toast(`PDF → ${data.file}:${data.line}`, 'success');
    }
  } catch (err) {
    toast('SyncTeX failed: ' + err.message, 'error');
  }
}

async function jumpPdfToCursor() {
  if (!currentProject || !currentFile || !cm) return;
  const pos = cm.getCursor();
  try {
    const data = await api(`/api/projects/${encodeURIComponent(currentProject)}/synctex/view`, {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ file: currentFile, line: pos.line + 1, column: pos.ch + 1 })
    });
    const page = Number(data.page || data.pagex || data['page+1'] || 0);
    const target = pdfPageViews.get(page);
    if (!target) { toast('No PDF target found. Compile first.', 'error'); return; }
    target.pageWrap.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.pageWrap.querySelector('.pdf-sync-mark')?.remove();
    const mark = document.createElement('div');
    mark.className = 'pdf-sync-mark';
    const rawX = Number(data.x ?? data.h);
    const rawY = Number(data.y ?? data.v);
    const renderedScale = target.viewport.scale || pdfRenderedScale || pdfScale;
    const left = Number.isFinite(rawX) ? rawX * renderedScale : target.viewport.width / 2;
    const top = Number.isFinite(rawY) ? rawY * renderedScale : target.viewport.height / 2;
    mark.style.left = Math.max(0, Math.min(target.viewport.width, left)) + 'px';
    mark.style.top = Math.max(0, Math.min(target.viewport.height, top)) + 'px';
    target.pageWrap.appendChild(mark);
    setTimeout(() => mark.remove(), 2500);
  } catch (err) {
    toast('SyncTeX failed: ' + err.message, 'error');
  }
}

// ─── Preview Tabs ─────────────────────────────────────────────────────────────
function showPreviewTab(tab) {
  qsa('.ptab').forEach(t => t.classList.toggle('active', t.dataset.pane === tab));
  qsa('.ppane').forEach(p => p.classList.toggle('active', p.id === 'pane-' + tab));
}

// ─── Download ────────────────────────────────────────────────────────────────
function downloadPdf() {
  if (!currentProject) { toast('No project open', 'error'); return; }
  const a = document.createElement('a');
  a.href = `/api/projects/${encodeURIComponent(currentProject)}/pdf`;
  a.download = currentProject + '.pdf';
  a.click();
}

function downloadZip() {
  if (!currentProject) { toast('No project open', 'error'); return; }
  const a = document.createElement('a');
  a.href = `/api/projects/${encodeURIComponent(currentProject)}/download`;
  a.download = currentProject + '.zip';
  a.click();
}

function downloadTex() {
  if (!currentProject || !currentFile) { toast('No file open', 'error'); return; }
  const a = document.createElement('a');
  a.href = `/api/projects/${encodeURIComponent(currentProject)}/files/${encodeURIComponent(currentFile)}`;
  a.download = currentFile.split('/').pop();
  a.click();
}
