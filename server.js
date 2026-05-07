const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');

const PORT = Number(process.env.PORT || 3939);
const PUBLIC = path.join(__dirname, 'public');
const PROJECTS = process.env.TEXIVO_PROJECTS_DIR
  ? path.resolve(process.env.TEXIVO_PROJECTS_DIR)
  : path.join(__dirname, 'projects');

const MIME = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.pdf': 'application/pdf', '.bib': 'text/plain', '.tex': 'text/plain',
  '.cls': 'text/plain', '.sty': 'text/plain', '.bst': 'text/plain',
};

// Common TeX install paths (macOS, Linux)
const TEX_SEARCH_PATHS = [
  '/Library/TeX/texbin',
  '/usr/local/texlive/2024/bin/universal-darwin',
  '/usr/local/texlive/2023/bin/universal-darwin',
  '/usr/local/texlive/2022/bin/universal-darwin',
  '/usr/local/texlive/2025/bin/universal-darwin',
  '/usr/local/texlive/2022/bin/x86_64-linux',
  '/usr/local/texlive/2024/bin/x86_64-linux',
  '/usr/local/bin',
  '/opt/homebrew/bin',
  '/usr/bin',
];

// Add TeX paths to PATH if they exist
for (const p of TEX_SEARCH_PATHS) {
  if (fs.existsSync(p) && !process.env.PATH.includes(p)) {
    process.env.PATH = p + ':' + process.env.PATH;
  }
}

// Detect available TeX engines
function detectEngines() {
  const engines = {};
  for (const cmd of ['pdflatex', 'xelatex', 'lualatex', 'latexmk', 'bibtex', 'biber', 'synctex']) {
    try {
      const versionCmd = cmd === 'synctex' ? `${cmd} help 2>&1` : `${cmd} --version 2>&1`;
      const ver = execSync(versionCmd, { timeout: 5000 }).toString().split('\n')[0];
      engines[cmd] = ver;
    } catch (e) {
      engines[cmd] = null;
    }
  }
  return engines;
}

const availableEngines = detectEngines();
console.log('Detected engines:', Object.entries(availableEngines).map(([k,v]) => `${k}: ${v||'not found'}`).join(' | '));

// ===== Helpers =====

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readBodyText(req) {
  return readBody(req).then(b => b.toString());
}

function parseQuery(url) {
  const u = new URL(url, 'http://localhost');
  const obj = {};
  u.searchParams.forEach((v, k) => obj[k] = v);
  return obj;
}

function serveStatic(req, res) {
  let urlPath = req.url.split('?')[0];
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC, urlPath));
  if (!filePath.startsWith(PUBLIC)) return sendJSON(res, 403, { error: 'Forbidden' });
  if (!fs.existsSync(filePath)) return sendJSON(res, 404, { error: 'Not found' });
  const ext = path.extname(filePath);
  const mime = MIME[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Cache-Control': ['.html', '.css', '.js'].includes(ext) ? 'no-cache' : 'public, max-age=3600'
  });
  fs.createReadStream(filePath).pipe(res);
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function sanitizeName(name) {
  return (name || 'untitled').replace(/[^a-zA-Z0-9_一-鿿-]/g, '_');
}

function getProjectDir(name) {
  return path.join(PROJECTS, sanitizeName(name));
}

function safeProjectPath(projectDir, relPath) {
  const absPath = path.resolve(projectDir, relPath || '');
  const root = path.resolve(projectDir);
  if (absPath !== root && !absPath.startsWith(root + path.sep)) return null;
  return absPath;
}

function getProjectConfigPath(projectDir) {
  return path.join(projectDir, '.latex-editor.json');
}

function readProjectConfig(projectDir) {
  const fallbackMain = findMainTex(projectDir);
  const fallback = {
    mainFile: fallbackMain ? path.relative(projectDir, fallbackMain) : 'main.tex',
    autoCompile: false,
    engine: availableEngines.latexmk ? 'latexmk' : 'pdflatex'
  };
  const configPath = getProjectConfigPath(projectDir);
  try {
    if (!fs.existsSync(configPath)) return fallback;
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    return { ...fallback, ...config };
  } catch (e) {
    return fallback;
  }
}

function writeProjectConfig(projectDir, patch) {
  const current = readProjectConfig(projectDir);
  const next = { ...current, ...patch };
  if (next.mainFile) next.mainFile = next.mainFile.replace(/^\/+/, '');
  fs.writeFileSync(getProjectConfigPath(projectDir), JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

function getTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'latex-'));
}

// Parse multipart/form-data without dependencies
function parseMultipart(buffer, boundary) {
  const files = [];
  const fields = {};
  const boundaryBuf = Buffer.from('--' + boundary);
  const parts = [];

  // Split by boundary
  let start = buffer.indexOf(boundaryBuf) + boundaryBuf.length + 2; // skip \r\n
  while (true) {
    let end = buffer.indexOf(boundaryBuf, start);
    if (end === -1) break;
    parts.push(buffer.slice(start, end - 2)); // -2 for \r\n before boundary
    start = end + boundaryBuf.length + 2;
  }

  for (const part of parts) {
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd === -1) continue;
    const headerStr = part.slice(0, headerEnd).toString();
    const body = part.slice(headerEnd + 4);

    // Parse Content-Disposition
    const nameMatch = headerStr.match(/name="([^"]+)"/);
    const filenameMatch = headerStr.match(/filename="([^"]+)"/);
    const contentTypeMatch = headerStr.match(/Content-Type:\s*(.+)/i);

    if (!nameMatch) continue;
    const fieldName = nameMatch[1];

    if (filenameMatch) {
      files.push({
        fieldName,
        filename: filenameMatch[1],
        contentType: contentTypeMatch ? contentTypeMatch[1].trim() : 'application/octet-stream',
        data: body
      });
    } else {
      fields[fieldName] = body.toString();
    }
  }

  return { files, fields };
}

// ===== Project Management =====

function listProjects() {
  ensureDir(PROJECTS);
  return fs.readdirSync(PROJECTS)
    .filter(f => fs.statSync(path.join(PROJECTS, f)).isDirectory())
    .map(name => {
      const dir = path.join(PROJECTS, name);
      const config = readProjectConfig(dir);
      const mainTex = safeProjectPath(dir, config.mainFile);
      return {
        name,
        hasMainTex: !!mainTex && fs.existsSync(mainTex),
        mainFile: config.mainFile,
        engine: config.engine,
        autoCompile: !!config.autoCompile,
        fileCount: countFiles(dir),
        mtime: fs.statSync(dir).mtimeMs
      };
    })
    .sort((a, b) => b.mtime - a.mtime);
}

function findMainTex(dir) {
  // Look for main.tex first, then any .tex file with \documentclass
  const mainPath = path.join(dir, 'main.tex');
  if (fs.existsSync(mainPath)) return mainPath;

  const texFiles = walkDir(dir).filter(f => f.endsWith('.tex'));
  for (const f of texFiles) {
    const content = fs.readFileSync(f, 'utf-8');
    if (content.includes('\\documentclass')) return f;
  }
  return texFiles[0] || null;
}

function walkDir(dir) {
  const results = [];
  const items = fs.readdirSync(dir);
  for (const item of items) {
    const full = path.join(dir, item);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkDir(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function countFiles(dir) {
  return walkDir(dir).length;
}

const BUILD_SUFFIXES = ['.aux', '.log', '.out', '.toc', '.fls', '.fdb_latexmk', '.synctex.gz', '.bbl', '.blg', '.nav', '.snm', '.vrb', '.dvi'];

function hasBuildSuffix(fileName) {
  const lower = fileName.toLowerCase();
  return BUILD_SUFFIXES.some(suffix => lower.endsWith(suffix));
}

function isGeneratedPdf(filePath) {
  if (path.extname(filePath).toLowerCase() !== '.pdf') return false;
  const sourceTex = path.join(path.dirname(filePath), path.basename(filePath, '.pdf') + '.tex');
  return fs.existsSync(sourceTex);
}

function listProjectFiles(dir) {
  const results = [];
  function walk(currentDir, relativePath) {
    const items = fs.readdirSync(currentDir);
    for (const item of items) {
      // Skip hidden files and macOS metadata
      if (item.startsWith('.')) continue;
      const full = path.join(currentDir, item);
      const stat = fs.statSync(full);
      const rel = relativePath ? `${relativePath}/${item}` : item;
      if (stat.isDirectory()) {
        results.push({ name: item, path: rel, type: 'directory' });
        walk(full, rel);
      } else {
        const ext = path.extname(item).toLowerCase();
        // Skip build artifacts
        if (hasBuildSuffix(item)) continue;
        if (isGeneratedPdf(full)) continue;
        const isImage = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.eps'].includes(ext);
        const isPdf = ext === '.pdf';
        results.push({
          name: item,
          path: rel,
          type: isImage ? 'image' : (isPdf ? 'pdf' : (ext === '.tex' ? 'tex' : (ext === '.bib' ? 'bib' : 'file'))),
          size: stat.size,
          mtime: stat.mtimeMs
        });
      }
    }
  }
  walk(dir, '');
  return results;
}

// ===== LaTeX Compilation =====

function parseDiagnostics(log) {
  const diagnostics = [];
  const lines = log.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fileLine = line.match(/^(?:\.\/)?(.+\.tex):(\d+):\s*(.+)/);
    if (fileLine) {
      diagnostics.push({
        type: 'error',
        file: fileLine[1],
        line: parseInt(fileLine[2], 10),
        message: fileLine[3].trim()
      });
      continue;
    }
    const bang = line.match(/^!\s+(.+)/);
    if (bang) {
      diagnostics.push({ type: 'error', file: null, line: 0, message: bang[1].trim() });
      continue;
    }
    const citation = line.match(/Package natbib Warning: Citation `([^']+)' on page .* input line (\d+)/);
    if (citation) {
      diagnostics.push({ type: 'citation', file: null, line: parseInt(citation[2], 10), key: citation[1], message: `Undefined citation: ${citation[1]}` });
      continue;
    }
    const reference = line.match(/LaTeX Warning: Reference `([^']+)' on page .* input line (\d+)/);
    if (reference) {
      diagnostics.push({ type: 'reference', file: null, line: parseInt(reference[2], 10), key: reference[1], message: `Undefined reference: ${reference[1]}` });
      continue;
    }
    const overfull = line.match(/Overfull \\hbox \(([^)]+)\).* lines? ([0-9]+)(?:--([0-9]+))?/);
    if (overfull) {
      diagnostics.push({ type: 'overfull', file: null, line: parseInt(overfull[2], 10), message: `Overfull hbox (${overfull[1]})` });
      continue;
    }
    const underfull = line.match(/Underfull \\hbox .* lines? ([0-9]+)(?:--([0-9]+))?/);
    if (underfull) {
      diagnostics.push({ type: 'underfull', file: null, line: parseInt(underfull[1], 10), message: 'Underfull hbox' });
    }
  }
  return diagnostics.slice(0, 200);
}

function parseErrors(log) {
  return parseDiagnostics(log).filter(d => d.type === 'error').slice(0, 50);
}

function runCommand(cmd, args, cwd, timeout = 30000) {
  return new Promise((resolve) => {
    const proc = spawn(cmd, args, { cwd, timeout });
    let stdout = '', stderr = '';
    proc.stdout.on('data', d => stdout += d.toString());
    proc.stderr.on('data', d => stderr += d.toString());
    proc.on('close', code => resolve({ code, stdout, stderr }));
    proc.on('error', err => resolve({ code: -1, stdout: '', stderr: err.message }));
  });
}

async function compileProject(projectDir, mainFile, engine, enableBibtex) {
  // mainFile is relative to projectDir (may include subdirs, e.g. "AnonymousSubmission/LaTeX/file.tex")
  const mainDir = path.dirname(mainFile);
  const mainName = path.basename(mainFile);
  const mainNameOnly = path.basename(mainFile, '.tex');
  // If in subdir, compile FROM that subdir so relative includes (fig/image.png) work
  const compileDir = mainDir === '.' ? projectDir : path.join(projectDir, mainDir);
  const mainTexPath = path.join(projectDir, mainFile);

  if (!fs.existsSync(mainTexPath)) {
    return { pdf: null, log: `Main file not found: ${mainFile}`, errors: [{ file: mainFile, line: 0, message: 'File not found' }], exitCode: -1 };
  }

  // Check if bibtex is needed
  const texContent = fs.readFileSync(mainTexPath, 'utf-8');
  const hasBibliography = texContent.includes('\\bibliography{') || texContent.includes('\\addbibresource');
  const needsBibtex = (enableBibtex || hasBibliography) && hasBibliography;
  const hasBibFile = walkDir(projectDir).some(f => f.endsWith('.bib'));

  // Use just the basename (without .tex extension) since we compile from the same directory
  const fileArg = mainName;  // pdflatex accepts filename.tex or filename
  const args = ['-interaction=nonstopmode', '-halt-on-error', '-file-line-error', '-synctex=1', fileArg];

  let cmd = engine;
  if (engine === 'latexmk') {
    cmd = 'latexmk';
    const pdfEngine = texContent.includes('\\usepackage{xeCJK') || texContent.includes('\\XeTeX') ? 'xelatex' : 'pdflatex';
    const latexmkArgs = ['-pdf', `-pdflatex=${pdfEngine} -synctex=1 -interaction=nonstopmode -halt-on-error -file-line-error`, '-interaction=nonstopmode', '-halt-on-error', fileArg];
    const result = await runCommand(cmd, latexmkArgs, compileDir, 60000);
    return await collectResult(compileDir, mainNameOnly, result, mainFile);
  }

  // Step 1: First pdflatex pass (run from the subdirectory so includes work)
  let result = await runCommand(cmd, args, compileDir);
  if (result.code !== 0) {
    const logFile = path.join(compileDir, mainNameOnly + '.log');
    const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf-8') : result.stderr;
    return {
      pdf: null,
      log: log.slice(-5000),
      errors: parseErrors(log),
      diagnostics: parseDiagnostics(log),
      exitCode: result.code
    };
  }

  // Step 2: bibtex (if needed) — bibtex also runs from the compile directory
  if (needsBibtex && hasBibFile) {
    const bibCommand = texContent.includes('\\addbibresource') && availableEngines.biber ? 'biber' : 'bibtex';
    const bibtexResult = await runCommand(bibCommand, [mainNameOnly], compileDir);
    if (bibtexResult.stderr) {
      console.log('bibtex stderr:', bibtexResult.stderr.slice(0, 500));
    }
  }

  // Step 3: Second pdflatex pass (resolve refs)
  await runCommand(cmd, args, compileDir);

  // Step 4: Third pdflatex pass (finalize)
  result = await runCommand(cmd, args, compileDir);

  // Output is in compileDir (same dir as source file)
  return await collectResult(compileDir, mainNameOnly, result, mainFile);
}

async function collectResult(projectDir, mainTex, result, mainFile = mainTex + '.tex') {
  const pdfFile = path.join(projectDir, mainTex + '.pdf');
  const logFile = path.join(projectDir, mainTex + '.log');
  const syncFile = path.join(projectDir, mainTex + '.synctex.gz');
  const rawLog = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf-8') : '';
  const fullLog = rawLog || result.stderr || result.stdout || `Exit code: ${result.code}`;
  const diagnostics = parseDiagnostics(fullLog);

  if (fs.existsSync(pdfFile)) {
    const pdf = fs.readFileSync(pdfFile);
    return {
      pdf: pdf.toString('base64'),
      log: fullLog.slice(-12000),
      errors: diagnostics.filter(d => d.type === 'error'),
      diagnostics,
      mainFile,
      synctex: fs.existsSync(syncFile),
      stdout: result.stdout.slice(-500),
      exitCode: result.code
    };
  } else {
    return {
      pdf: null,
      log: fullLog.slice(-5000),
      errors: parseErrors(fullLog),
      diagnostics,
      stderr: result.stderr.slice(-1000),
      stdout: result.stdout.slice(-500),
      exitCode: result.code
    };
  }
}

function getCompileContext(projectDir, mainFile) {
  const mainDir = path.dirname(mainFile);
  const mainName = path.basename(mainFile);
  const mainNameOnly = path.basename(mainFile, '.tex');
  const compileDir = mainDir === '.' ? projectDir : path.join(projectDir, mainDir);
  return {
    mainFile,
    mainDir,
    mainName,
    mainNameOnly,
    compileDir,
    pdfFile: path.join(compileDir, mainNameOnly + '.pdf')
  };
}

function parseSyncTexOutput(output) {
  const result = {};
  for (const line of output.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z]+):\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    result[key] = m[2];
  }
  if (result.input) result.file = result.input;
  if (result.line) result.line = parseInt(result.line, 10) + (output.includes('Line:') ? 0 : 0);
  if (result.column) result.column = parseInt(result.column, 10);
  if (result.page) result.page = parseInt(result.page, 10);
  for (const key of ['x', 'y', 'h', 'v', 'width', 'height']) {
    if (result[key] !== undefined) result[key] = Number(result[key]);
  }
  return result;
}

async function runSyncTexEdit(projectDir, mainFile, page, x, y) {
  if (!availableEngines.synctex) return { error: 'synctex command not found' };
  const ctx = getCompileContext(projectDir, mainFile);
  if (!fs.existsSync(ctx.pdfFile)) return { error: 'PDF not found. Compile first.' };
  const result = await runCommand('synctex', ['edit', '-o', `${page}:${x}:${y}:${ctx.pdfFile}`, '-d', ctx.compileDir], ctx.compileDir, 10000);
  const parsed = parseSyncTexOutput(result.stdout);
  if (parsed.file) {
    const abs = path.isAbsolute(parsed.file) ? parsed.file : path.resolve(ctx.compileDir, parsed.file);
    if (abs.startsWith(path.resolve(projectDir))) parsed.file = path.relative(projectDir, abs);
  }
  return { ...parsed, raw: result.stdout, exitCode: result.code };
}

async function runSyncTexView(projectDir, mainFile, file, line, column = 1, pageHint = 0) {
  if (!availableEngines.synctex) return { error: 'synctex command not found' };
  const ctx = getCompileContext(projectDir, mainFile);
  if (!fs.existsSync(ctx.pdfFile)) return { error: 'PDF not found. Compile first.' };
  const inputPath = safeProjectPath(projectDir, file);
  if (!inputPath) return { error: 'Invalid file path' };
  const relToCompile = path.relative(ctx.compileDir, inputPath);
  const candidates = [
    `${ctx.compileDir}/./${relToCompile}`,
    inputPath,
    relToCompile,
    './' + relToCompile
  ];
  let last = null;
  for (const candidate of candidates) {
    const spec = `${line}:${column}:${pageHint}:${candidate}`;
    const result = await runCommand('synctex', ['view', '-i', spec, '-o', ctx.pdfFile, '-d', ctx.compileDir], ctx.compileDir, 10000);
    last = result;
    if (result.stdout.includes('SyncTeX result begin')) {
      return { ...parseSyncTexOutput(result.stdout), raw: result.stdout, exitCode: result.code };
    }
  }
  return { raw: last ? last.stdout : '', exitCode: last ? last.code : -1 };
}

function getTextFiles(projectDir) {
  const textExts = new Set(['.tex', '.bib', '.cls', '.sty', '.bst', '.md', '.txt']);
  return walkDir(projectDir).filter(file => {
    const rel = path.relative(projectDir, file);
    return !rel.split(path.sep).some(part => part.startsWith('.')) && textExts.has(path.extname(file).toLowerCase());
  });
}

function extractField(entry, field) {
  const m = entry.match(new RegExp(`${field}\\s*=\\s*(\\{([^{}]*(?:\\{[^{}]*\\}[^{}]*)*)\\}|\"([^\"]*)\")`, 'i'));
  return m ? (m[2] || m[3] || '').replace(/\s+/g, ' ').trim() : '';
}

function collectProjectSymbols(projectDir) {
  const citations = [];
  const labels = [];
  const refs = [];
  const outline = [];
  const images = [];
  const texFiles = [];
  for (const file of walkDir(projectDir)) {
    const rel = path.relative(projectDir, file).split(path.sep).join('/');
    if (rel.split('/').some(part => part.startsWith('.'))) continue;
    const ext = path.extname(file).toLowerCase();
    if (hasBuildSuffix(rel) || isGeneratedPdf(file)) continue;
    if (['.png', '.jpg', '.jpeg', '.gif', '.svg', '.pdf', '.eps'].includes(ext)) {
      images.push({ path: rel, name: path.basename(file), type: ext.slice(1), size: fs.statSync(file).size });
      continue;
    }
    if (ext === '.tex') texFiles.push(rel);
    if (!['.tex', '.bib'].includes(ext)) continue;
    const content = fs.readFileSync(file, 'utf-8');
    if (ext === '.bib') {
      const entries = content.split(/\n@/).map((entry, idx) => idx === 0 ? entry : '@' + entry);
      for (const entry of entries) {
        const m = entry.match(/^@\w+\s*\{\s*([^,\s]+)/);
        if (!m) continue;
        citations.push({
          key: m[1],
          file: rel,
          title: extractField(entry, 'title'),
          author: extractField(entry, 'author'),
          year: extractField(entry, 'year')
        });
      }
    } else {
      content.split(/\r?\n/).forEach((lineText, idx) => {
        let m;
        const line = idx + 1;
        const section = lineText.match(/\\(section|subsection|subsubsection)\*?\{([^}]*)\}/);
        if (section) outline.push({ file: rel, line, level: section[1], title: section[2] });
        const labelRe = /\\label\{([^}]+)\}/g;
        while ((m = labelRe.exec(lineText))) labels.push({ key: m[1], file: rel, line });
        const refRe = /\\(?:ref|eqref|cref|Cref)\{([^}]+)\}/g;
        while ((m = refRe.exec(lineText))) refs.push({ key: m[1], file: rel, line });
      });
    }
  }
  return { citations, labels, refs, outline, images, texFiles };
}

function searchProject(projectDir, query) {
  if (!query) return [];
  const matches = [];
  for (const file of getTextFiles(projectDir)) {
    const rel = path.relative(projectDir, file).split(path.sep).join('/');
    const lines = fs.readFileSync(file, 'utf-8').split(/\r?\n/);
    lines.forEach((text, idx) => {
      const col = text.toLowerCase().indexOf(query.toLowerCase());
      if (col !== -1) matches.push({ file: rel, line: idx + 1, column: col + 1, text: text.trim() });
    });
  }
  return matches.slice(0, 500);
}

function getHistoryDir(projectDir, filePath) {
  const safe = Buffer.from(filePath).toString('base64url');
  return path.join(projectDir, '.latex-history', safe);
}

function snapshotFile(projectDir, filePath, previousContent) {
  if (!previousContent) return;
  const dir = getHistoryDir(projectDir, filePath);
  ensureDir(dir);
  const latest = fs.readdirSync(dir).filter(f => f.endsWith('.bak')).sort().pop();
  if (latest) {
    const latestPath = path.join(dir, latest);
    const ageMs = Date.now() - fs.statSync(latestPath).mtimeMs;
    if (ageMs < 5 * 60 * 1000 && fs.readFileSync(latestPath, 'utf-8') === previousContent) return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.writeFileSync(path.join(dir, `${stamp}.bak`), previousContent, 'utf-8');
}

function listFileHistory(projectDir, filePath) {
  const dir = getHistoryDir(projectDir, filePath);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.bak'))
    .sort()
    .reverse()
    .map(id => ({ id, mtime: fs.statSync(path.join(dir, id)).mtimeMs }));
}

async function compileSingleFile(tex, engine) {
  if (!availableEngines[engine]) {
    return {
      pdf: null,
      log: `${engine} not found. Please install TeX Live or MacTeX.\nSearched PATH: ${process.env.PATH}`,
      errors: [{ line: 0, message: `${engine} not found. Install TeX Live: https://www.tug.org/texlive/` }],
      exitCode: -1
    };
  }

  const tmpDir = getTmpDir();
  const mainTex = 'main';
  const texFile = path.join(tmpDir, mainTex + '.tex');
  fs.writeFileSync(texFile, tex, 'utf-8');

  let args = ['-interaction=nonstopmode', '-halt-on-error', '-file-line-error', '-synctex=1', mainTex + '.tex'];
  let cmd = engine;
  if (engine === 'latexmk') {
    cmd = 'latexmk';
    const pdfEngine = tex.includes('\\usepackage{xeCJK') || tex.includes('\\XeTeX') ? 'xelatex' : 'pdflatex';
    args = ['-pdf', `-pdflatex=${pdfEngine} -synctex=1 -interaction=nonstopmode -halt-on-error -file-line-error`, '-interaction=nonstopmode', '-halt-on-error', mainTex + '.tex'];
  }

  // Check if bibtex is needed
  const needsBibtex = tex.includes('\\bibliography{') || tex.includes('\\addbibresource');

  // First pass
  let result = await runCommand(cmd, args, tmpDir);

  // bibtex pass
  if (needsBibtex && result.code === 0) {
    await runCommand('bibtex', [mainTex], tmpDir);
    await runCommand(cmd, args, tmpDir);
    result = await runCommand(cmd, args, tmpDir);
  }

  const collected = await collectResult(tmpDir, mainTex, result);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  return collected;
}

// ===== Templates =====

const TEMPLATES = {
  'article': {
    name: 'Article',
    description: 'Standard article',
    tex: `\\documentclass[12pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{geometry}
\\usepackage{hyperref}
\\usepackage{cite}
\\geometry{a4paper, margin=1in}

\\title{My Article}
\\author{Author Name}
\\date{\\today}

\\begin{document}
\\maketitle

\\begin{abstract}
Your abstract here.
\\end{abstract}

\\section{Introduction}
Your introduction here.

\\section{Methods}
Your methods here.

\\section{Results}
Your results here.

\\section{Discussion}
Your discussion here.

\\bibliographystyle{plain}
\\bibliography{references}

\\end{document}`
  },
  'report': {
    name: 'Report',
    description: 'Technical report with chapters',
    tex: `\\documentclass[12pt]{report}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{geometry}
\\usepackage{hyperref}
\\usepackage{fancyhdr}
\\geometry{a4paper, margin=1in}

\\pagestyle{fancy}
\\fancyhead[L]{\\leftmark}
\\fancyhead[R]{\\thepage}

\\title{Technical Report}
\\author{Author Name}
\\date{\\today}

\\begin{document}
\\maketitle
\\tableofcontents

\\chapter{Introduction}
Your introduction here.

\\chapter{Background}
Your background here.

\\chapter{Methodology}
Your methodology here.

\\chapter{Results}
Your results here.

\\chapter{Conclusion}
Your conclusion here.

\\end{document}`
  },
  'beamer': {
    name: 'Beamer Slides',
    description: 'Presentation slides',
    tex: `\\documentclass{beamer}
\\usetheme{Madrid}
\\usecolortheme{default}

\\title{Presentation Title}
\\author{Author Name}
\\institute{Institute}
\\date{\\today}

\\begin{document}

\\frame{\\titlepage}

\\begin{frame}
\\frametitle{Outline}
\\tableofcontents
\\end{frame}

\\section{Introduction}
\\begin{frame}{Introduction}
\\begin{itemize}
  \\item First point
  \\item Second point
  \\item Third point
\\end{itemize}
\\end{frame}

\\section{Methods}
\\begin{frame}{Methods}
Your methods here.
\\end{frame}

\\section{Results}
\\begin{frame}{Results}
Your results here.
\\end{frame}

\\begin{frame}
\\centering
\\Large Thank you!\\\\[1em]
\\normalsize Questions?
\\end{frame}

\\end{document}`
  },
  'ieee': {
    name: 'IEEE Paper',
    description: 'IEEE conference paper format',
    tex: `\\documentclass[conference]{IEEEtran}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{cite}
\\usepackage{hyperref}

\\title{Paper Title}
\\author{
\\IEEEauthorblockN{Author Name}
\\IEEEauthorblockA{Department\\\\University\\\\Email}
}

\\begin{document}
\\maketitle

\\begin{abstract}
Your abstract here.
\\end{abstract}

\\begin{IEEEkeywords}
keyword1, keyword2, keyword3
\\end{IEEEkeywords}

\\section{Introduction}
Your introduction here.

\\section{Related Work}
Your related work here.

\\section{Methodology}
Your methodology here.

\\section{Experiments}
Your experiments here.

\\section{Conclusion}
Your conclusion here.

\\bibliographystyle{IEEEtran}
\\bibliography{references}

\\end{document}`
  },
  'homework': {
    name: 'Homework',
    description: 'Homework assignment',
    tex: `\\documentclass[12pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage{geometry}
\\usepackage{enumitem}
\\geometry{a4paper, margin=1in}

\\newcommand{\\course}{Course Name}
\\newcommand{\\hwnum}{1}
\\newcommand{\\student}{Student Name}

\\title{\\course --- Homework \\hwnum}
\\author{\\student}
\\date{\\today}

\\begin{document}
\\maketitle

\\section*{Problem 1}
Your solution here.

\\begin{equation}
E = mc^2
\\end{equation}

\\section*{Problem 2}
Your solution here.

\\begin{enumerate}[label=(\\alph*)]
  \\item Part a
  \\item Part b
  \\item Part c
\\end{enumerate}

\\end{document}`
  },
  'letter': {
    name: 'Letter',
    description: 'Formal letter',
    tex: `\\documentclass[12pt]{letter}
\\usepackage[utf8]{inputenc}
\\usepackage{geometry}
\\geometry{a4paper, margin=1in}

\\signature{Your Name}
\\address{Your Address \\\\ City, State ZIP}
\\date{\\today}

\\begin{document}

\\begin{letter}{Recipient Name \\\\ Recipient Address \\\\ City, State ZIP}

\\opening{Dear Sir or Madam,}

Your letter content here.

\\closing{Sincerely,}

\\end{letter}
\\end{document}`
  }
};

// ===== HTTP Handler =====

async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  try {
    // ===== Compile =====
    if (p === '/api/compile' && req.method === 'POST') {
      const body = JSON.parse(await readBodyText(req));
      const { tex, engine = 'pdflatex', project, mainFile, bibtex = false } = body;

      // Project-based compilation
      if (project && mainFile) {
        const projectDir = getProjectDir(project);
        if (!fs.existsSync(projectDir)) return sendJSON(res, 404, { error: 'Project not found' });
        const result = await compileProject(projectDir, mainFile, engine, bibtex);
        return sendJSON(res, 200, result);
      }

      // Single-file compilation
      if (!tex) return sendJSON(res, 400, { error: 'No tex content' });
      const validEngines = ['pdflatex', 'xelatex', 'lualatex', 'latexmk'];
      if (!validEngines.includes(engine)) return sendJSON(res, 400, { error: 'Invalid engine' });
      const result = await compileSingleFile(tex, engine);
      return sendJSON(res, 200, result);
    }

    // ===== Health =====
    if (p === '/api/health' && req.method === 'GET') {
      const checks = {
        engines: availableEngines,
        platform: process.platform,
        path: process.env.PATH,
        recommendations: []
      };
      if (!availableEngines.latexmk) checks.recommendations.push('Install latexmk for fully automatic multi-pass builds.');
      if (!availableEngines.synctex) checks.recommendations.push('Install synctex for PDF/source jump support.');
      if (!availableEngines.bibtex && !availableEngines.biber) checks.recommendations.push('Install BibTeX or Biber for bibliography support.');
      return sendJSON(res, 200, checks);
    }

    // ===== Templates =====
    if (p === '/api/templates' && req.method === 'GET') {
      return sendJSON(res, 200, Object.entries(TEMPLATES).map(([id, t]) => ({
        id, name: t.name, description: t.description
      })));
    }

    if (p.startsWith('/api/template/') && req.method === 'GET') {
      const id = p.slice('/api/template/'.length);
      const t = TEMPLATES[id];
      if (!t) return sendJSON(res, 404, { error: 'Template not found' });
      return sendJSON(res, 200, { tex: t.tex });
    }

    // ===== Projects =====
    if (p === '/api/projects' && req.method === 'GET') {
      return sendJSON(res, 200, listProjects());
    }

    // ===== Create project =====
    if (p === '/api/project/create' && req.method === 'POST') {
      const body = JSON.parse(await readBodyText(req));
      const name = sanitizeName(body.name);
      if (!name) return sendJSON(res, 400, { error: 'Name required' });
      const dir = getProjectDir(name);
      ensureDir(dir);
      ensureDir(path.join(dir, 'figures'));
      if (body.tex) {
        const mainFile = body.mainFile || 'main.tex';
        fs.writeFileSync(path.join(dir, mainFile), body.tex, 'utf-8');
      }
      return sendJSON(res, 200, { ok: true, name });
    }

    // ===== Save project tex =====
    if (p === '/api/project/save' && req.method === 'POST') {
      const body = JSON.parse(await readBodyText(req));
      const { project, file = 'main.tex', tex } = body;
      if (!project || !tex) return sendJSON(res, 400, { error: 'Project and tex required' });
      const dir = getProjectDir(project);
      ensureDir(dir);
      const filePath = path.join(dir, file);
      ensureDir(path.dirname(filePath));
      fs.writeFileSync(filePath, tex, 'utf-8');
      return sendJSON(res, 200, { ok: true });
    }

    // ===== Load project file =====
    if (p.startsWith('/api/project/') && p.endsWith('/file') && req.method === 'POST') {
      const body = JSON.parse(await readBodyText(req));
      const { project, file = 'main.tex' } = body;
      const filePath = path.join(getProjectDir(project), file);
      if (!fs.existsSync(filePath)) return sendJSON(res, 404, { error: 'File not found' });
      return sendJSON(res, 200, { content: fs.readFileSync(filePath, 'utf-8') });
    }

    // ===== List project files =====
    if (p.startsWith('/api/project/') && p.endsWith('/files') && req.method === 'GET') {
      const projectName = p.slice('/api/project/'.length, -'/files'.length);
      const dir = getProjectDir(projectName);
      if (!fs.existsSync(dir)) return sendJSON(res, 404, { error: 'Project not found' });
      return sendJSON(res, 200, listProjectFiles(dir));
    }

    // ===== Delete project =====
    if (p.startsWith('/api/project/') && p.endsWith('/delete') && req.method === 'POST') {
      const projectName = p.slice('/api/project/'.length, -'/delete'.length);
      const dir = getProjectDir(projectName);
      if (!fs.existsSync(dir)) return sendJSON(res, 404, { error: 'Project not found' });
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch (e) {
        // Fallback: use shell rm for permission issues
        try { execSync(`rm -rf "${dir}"`, { timeout: 5000 }); } catch (e2) { return sendJSON(res, 500, { error: e2.message }); }
      }
      return sendJSON(res, 200, { ok: true });
    }

    // ===== Rename project =====
    if (p.startsWith('/api/project/') && p.endsWith('/rename') && req.method === 'POST') {
      const oldName = p.slice('/api/project/'.length, -'/rename'.length);
      const body = JSON.parse(await readBodyText(req));
      const newName = sanitizeName(body.newName);
      const oldDir = getProjectDir(oldName);
      const newDir = getProjectDir(newName);
      if (!fs.existsSync(oldDir)) return sendJSON(res, 404, { error: 'Project not found' });
      if (fs.existsSync(newDir)) return sendJSON(res, 409, { error: 'Name already exists' });
      fs.renameSync(oldDir, newDir);
      return sendJSON(res, 200, { ok: true, name: newName });
    }

    // ===== Delete file in project =====
    if (p.endsWith('/delfile') && req.method === 'POST') {
      const body = JSON.parse(await readBodyText(req));
      const { project, file } = body;
      if (!project || !file) return sendJSON(res, 400, { error: 'Project and file required' });
      const filePath = path.join(getProjectDir(project), file);
      if (!fs.existsSync(filePath)) return sendJSON(res, 404, { error: 'File not found' });
      // Safety: don't delete outside project dir
      const realPath = path.resolve(filePath);
      const projectDir = path.resolve(getProjectDir(project));
      if (!realPath.startsWith(projectDir)) return sendJSON(res, 403, { error: 'Forbidden' });
      try {
        const stat = fs.statSync(realPath);
        if (stat.isDirectory()) {
          try { fs.rmSync(realPath, { recursive: true, force: true }); } catch (e) { execSync(`rm -rf "${realPath}"`, { timeout: 5000 }); }
        } else {
          fs.unlinkSync(realPath);
        }
      } catch (e) { return sendJSON(res, 500, { error: e.message }); }
      return sendJSON(res, 200, { ok: true });
    }

    // ===== Upload files =====
    if (p === '/api/upload' && req.method === 'POST') {
      const contentType = req.headers['content-type'] || '';
      const boundaryMatch = contentType.match(/boundary=(.+)/);
      if (!boundaryMatch) return sendJSON(res, 400, { error: 'No boundary' });

      const buffer = await readBody(req);
      const { files, fields } = parseMultipart(buffer, boundaryMatch[1]);
      const project = sanitizeName(fields.project);
      if (!project) return sendJSON(res, 400, { error: 'Project name required' });

      const projectDir = getProjectDir(project);
      ensureDir(projectDir);

      const uploaded = [];
      for (const file of files) {
        // Sanitize filename, preserve directory structure for subfolders
        const safeName = file.filename.replace(/[^a-zA-Z0-9._一-鿿\/-]/g, '_');
        const destPath = path.join(projectDir, safeName);
        ensureDir(path.dirname(destPath));
        fs.writeFileSync(destPath, file.data);
        uploaded.push({ name: safeName, size: file.data.length });
      }

      return sendJSON(res, 200, { ok: true, uploaded });
    }

    // ===== Download PDF =====
    if (p === '/api/download/pdf' && req.method === 'GET') {
      const { project, mainFile = 'main.tex' } = parseQuery(req.url);
      if (!project) return sendJSON(res, 400, { error: 'Project required' });
      const dir = getProjectDir(project);
      const texName = path.basename(mainFile, '.tex');
      const pdfPath = path.join(dir, texName + '.pdf');
      if (!fs.existsSync(pdfPath)) return sendJSON(res, 404, { error: 'PDF not found. Compile first.' });
      const pdf = fs.readFileSync(pdfPath);
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${texName}.pdf"`,
        'Content-Length': pdf.length
      });
      return res.end(pdf);
    }

    // ===== Download tex =====
    if (p === '/api/download/tex' && req.method === 'GET') {
      const { project, file = 'main.tex' } = parseQuery(req.url);
      if (!project) return sendJSON(res, 400, { error: 'Project required' });
      const filePath = path.join(getProjectDir(project), file);
      if (!fs.existsSync(filePath)) return sendJSON(res, 404, { error: 'File not found' });
      const content = fs.readFileSync(filePath);
      res.writeHead(200, {
        'Content-Type': 'application/x-tex',
        'Content-Disposition': `attachment; filename="${file}"`,
        'Content-Length': content.length
      });
      return res.end(content);
    }

    // ===== Download project as zip =====
    if (p === '/api/download/project' && req.method === 'GET') {
      const { project } = parseQuery(req.url);
      if (!project) return sendJSON(res, 400, { error: 'Project required' });
      const dir = getProjectDir(project);
      if (!fs.existsSync(dir)) return sendJSON(res, 404, { error: 'Project not found' });

      // Use zip command if available
      const zipFile = path.join(os.tmpdir(), `${sanitizeName(project)}.zip`);
      try {
        execSync(`cd "${dir}" && zip -r "${zipFile}" . -x "*.aux" "*.log" "*.out" "*.toc" "*.fls" "*.fdb_latexmk" "*.synctex.gz"`, { timeout: 10000 });
        const zip = fs.readFileSync(zipFile);
        fs.unlinkSync(zipFile);
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${sanitizeName(project)}.zip"`,
          'Content-Length': zip.length
        });
        return res.end(zip);
      } catch (e) {
        return sendJSON(res, 500, { error: 'Failed to create zip' });
      }
    }

    // ===== Translate (via iFlytek MaaS / Anthropic protocol) =====
    if (p === '/api/translate' && req.method === 'GET') {
      const { q, from = 'en', to = 'zh-CN' } = parseQuery(req.url);
      if (!q) return sendJSON(res, 400, { error: 'No text' });

      const LANG_NAMES = {
        'en': 'English', 'zh-CN': 'Chinese', 'ja': 'Japanese',
        'ko': 'Korean', 'fr': 'French', 'de': 'German', 'es': 'Spanish'
      };
      const fromName = LANG_NAMES[from] || from;
      const toName = LANG_NAMES[to] || to;

      const prompt = `Translate the following text from ${fromName} to ${toName}. Output ONLY the translated text, no explanations, no quotes, no extra formatting.\n\n${q}`;

      const apiKey = '999cab51b6f5746ccf39165b5adf3a7c:YjJiNDVmNDIzOTI5NTcwYzZkMjU5NWZi';
      const apiUrl = 'https://maas-coding-api.cn-huabei-1.xf-yun.com/anthropic/v1/messages';

      const postData = JSON.stringify({
        model: 'astron-code-latest',
        max_tokens: 2048,
        messages: [{ role: 'user', content: prompt }]
      });

      const urlObj = new URL(apiUrl);
      const options = {
        hostname: urlObj.hostname,
        port: 443,
        path: urlObj.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'Content-Length': Buffer.byteLength(postData)
        }
      };

      const apiReq = https.request(options, (apiRes) => {
        let data = '';
        apiRes.on('data', c => data += c);
        apiRes.on('end', () => {
          try {
            const j = JSON.parse(data);
            if (j.content && j.content[0] && j.content[0].text) {
              sendJSON(res, 200, { text: j.content[0].text.trim() });
            } else if (j.error) {
              sendJSON(res, 200, { text: q, error: j.error.message || JSON.stringify(j.error) });
            } else {
              sendJSON(res, 200, { text: q, error: 'Unexpected response format' });
            }
          } catch (e) { sendJSON(res, 500, { error: 'Parse error: ' + data.slice(0, 200) }); }
        });
      });
      apiReq.on('error', (e) => sendJSON(res, 500, { error: e.message }));
      apiReq.write(postData);
      apiReq.end();
      return;
    }

    // ===== REST API v2 (new frontend) =====

    // POST /api/projects — create project
    if (p === '/api/projects' && req.method === 'POST') {
      const body = JSON.parse(await readBodyText(req));
      const name = sanitizeName(body.name);
      if (!name) return sendJSON(res, 400, { error: 'Name required' });
      const dir = getProjectDir(name);
      if (fs.existsSync(dir)) return sendJSON(res, 409, { error: 'Project already exists' });
      ensureDir(dir);
      ensureDir(path.join(dir, 'figures'));
      fs.writeFileSync(path.join(dir, 'main.tex'), '\\documentclass{article}\n\\begin{document}\nHello World!\n\\end{document}\n', 'utf-8');
      return sendJSON(res, 200, { ok: true, name });
    }

    // POST /api/projects/from-template
    if (p === '/api/projects/from-template' && req.method === 'POST') {
      const body = JSON.parse(await readBodyText(req));
      const name = sanitizeName(body.name);
      const templateId = body.templateId;
      if (!name) return sendJSON(res, 400, { error: 'Name required' });
      const t = TEMPLATES[templateId];
      if (!t) return sendJSON(res, 404, { error: 'Template not found' });
      const dir = getProjectDir(name);
      if (fs.existsSync(dir)) return sendJSON(res, 409, { error: 'Project already exists' });
      ensureDir(dir);
      ensureDir(path.join(dir, 'figures'));
      fs.writeFileSync(path.join(dir, 'main.tex'), t.tex, 'utf-8');
      return sendJSON(res, 200, { ok: true, name });
    }

    // REST routes for /api/projects/:name/...
    const projMatch = p.match(/^\/api\/projects\/([^\/]+)(\/.*)?$/);
    if (projMatch) {
      const projectName = decodeURIComponent(projMatch[1]);
      const sub = projMatch[2] || '';

      // DELETE /api/projects/:name
      if (sub === '' && req.method === 'DELETE') {
        const dir = getProjectDir(projectName);
        if (!fs.existsSync(dir)) return sendJSON(res, 404, { error: 'Project not found' });
        try { fs.rmSync(dir, { recursive: true, force: true }); }
        catch (e) { try { execSync(`rm -rf "${dir}"`, { timeout: 5000 }); } catch (e2) { return sendJSON(res, 500, { error: e2.message }); } }
        return sendJSON(res, 200, { ok: true });
      }

      // POST /api/projects/:name/rename
      if (sub === '/rename' && req.method === 'POST') {
        const body = JSON.parse(await readBodyText(req));
        const newName = sanitizeName(body.newName);
        const oldDir = getProjectDir(projectName);
        const newDir = getProjectDir(newName);
        if (!fs.existsSync(oldDir)) return sendJSON(res, 404, { error: 'Project not found' });
        if (fs.existsSync(newDir)) return sendJSON(res, 409, { error: 'Name already exists' });
        fs.renameSync(oldDir, newDir);
        return sendJSON(res, 200, { ok: true, name: newName });
      }

      // GET/PUT /api/projects/:name/config
      if (sub === '/config') {
        const projectDir = getProjectDir(projectName);
        if (!fs.existsSync(projectDir)) return sendJSON(res, 404, { error: 'Project not found' });
        if (req.method === 'GET') return sendJSON(res, 200, readProjectConfig(projectDir));
        if (req.method === 'PUT') {
          const body = JSON.parse(await readBodyText(req));
          if (body.mainFile) {
            const mainPath = safeProjectPath(projectDir, body.mainFile);
            if (!mainPath || !fs.existsSync(mainPath)) return sendJSON(res, 400, { error: 'Main file not found' });
          }
          return sendJSON(res, 200, writeProjectConfig(projectDir, body));
        }
      }

      // GET /api/projects/:name/symbols
      if (sub === '/symbols' && req.method === 'GET') {
        const projectDir = getProjectDir(projectName);
        if (!fs.existsSync(projectDir)) return sendJSON(res, 404, { error: 'Project not found' });
        return sendJSON(res, 200, collectProjectSymbols(projectDir));
      }

      // GET /api/projects/:name/search?q=...
      if (sub === '/search' && req.method === 'GET') {
        const projectDir = getProjectDir(projectName);
        if (!fs.existsSync(projectDir)) return sendJSON(res, 404, { error: 'Project not found' });
        const { q = '' } = parseQuery(req.url);
        return sendJSON(res, 200, { matches: searchProject(projectDir, q) });
      }

      // POST /api/projects/:name/replace
      if (sub === '/replace' && req.method === 'POST') {
        const projectDir = getProjectDir(projectName);
        if (!fs.existsSync(projectDir)) return sendJSON(res, 404, { error: 'Project not found' });
        const { q, replacement = '' } = JSON.parse(await readBodyText(req));
        if (!q) return sendJSON(res, 400, { error: 'Search text required' });
        let count = 0;
        for (const file of getTextFiles(projectDir)) {
          const oldText = fs.readFileSync(file, 'utf-8');
          const newText = oldText.split(q).join(replacement);
          if (newText !== oldText) {
            fs.writeFileSync(file, newText, 'utf-8');
            count += oldText.split(q).length - 1;
          }
        }
        return sendJSON(res, 200, { ok: true, count });
      }

      // POST /api/projects/:name/synctex/edit
      if (sub === '/synctex/edit' && req.method === 'POST') {
        const projectDir = getProjectDir(projectName);
        if (!fs.existsSync(projectDir)) return sendJSON(res, 404, { error: 'Project not found' });
        const body = JSON.parse(await readBodyText(req));
        const config = readProjectConfig(projectDir);
        const result = await runSyncTexEdit(projectDir, config.mainFile, body.page, body.x, body.y);
        return sendJSON(res, result.error ? 400 : 200, result);
      }

      // POST /api/projects/:name/synctex/view
      if (sub === '/synctex/view' && req.method === 'POST') {
        const projectDir = getProjectDir(projectName);
        if (!fs.existsSync(projectDir)) return sendJSON(res, 404, { error: 'Project not found' });
        const body = JSON.parse(await readBodyText(req));
        const config = readProjectConfig(projectDir);
        const result = await runSyncTexView(projectDir, config.mainFile, body.file || config.mainFile, body.line, body.column || 1, body.pageHint || 0);
        return sendJSON(res, result.error ? 400 : 200, result);
      }

      // GET/POST /api/projects/:name/history?file=...
      if (sub === '/history') {
        const projectDir = getProjectDir(projectName);
        if (!fs.existsSync(projectDir)) return sendJSON(res, 404, { error: 'Project not found' });
        const { file = '' } = parseQuery(req.url);
        if (req.method === 'GET') return sendJSON(res, 200, { history: listFileHistory(projectDir, file) });
        if (req.method === 'POST') {
          const body = JSON.parse(await readBodyText(req));
          const target = safeProjectPath(projectDir, body.file);
          const hist = body.id ? path.join(getHistoryDir(projectDir, body.file), body.id) : null;
          if (!target || !hist || !fs.existsSync(hist)) return sendJSON(res, 404, { error: 'Snapshot not found' });
          snapshotFile(projectDir, body.file, fs.existsSync(target) ? fs.readFileSync(target, 'utf-8') : '');
          fs.writeFileSync(target, fs.readFileSync(hist, 'utf-8'), 'utf-8');
          return sendJSON(res, 200, { ok: true });
        }
      }

      // POST /api/projects/:name/compile
      if (sub === '/compile' && req.method === 'POST') {
        const projectDir = getProjectDir(projectName);
        if (!fs.existsSync(projectDir)) return sendJSON(res, 404, { error: 'Project not found' });
        const config = readProjectConfig(projectDir);
        let engine = config.engine || 'pdflatex', bibtex = false, mainFile = config.mainFile;
        try {
          const body = JSON.parse(await readBodyText(req));
          if (body.engine) engine = body.engine;
          if (body.bibtex !== undefined) bibtex = !!body.bibtex;
          if (body.mainFile) mainFile = body.mainFile;
        } catch(e) { /* no body or invalid JSON — use defaults */ }
        const validEngines = ['pdflatex', 'xelatex', 'lualatex', 'latexmk'];
        if (!validEngines.includes(engine)) engine = 'pdflatex';
        if (!availableEngines[engine]) engine = availableEngines.latexmk ? 'latexmk' : 'pdflatex';
        if (!safeProjectPath(projectDir, mainFile) || !fs.existsSync(safeProjectPath(projectDir, mainFile))) {
          const mainFileResult = findMainTex(projectDir);
          mainFile = mainFileResult ? path.relative(projectDir, mainFileResult) : 'main.tex';
        }
        writeProjectConfig(projectDir, { mainFile, engine });
        const result = await compileProject(projectDir, mainFile, engine, bibtex);
        return sendJSON(res, 200, result);
      }

      // GET /api/projects/:name/files — list files
      if (sub === '/files' && req.method === 'GET') {
        const dir = getProjectDir(projectName);
        if (!fs.existsSync(dir)) return sendJSON(res, 404, { error: 'Project not found' });
        return sendJSON(res, 200, listProjectFiles(dir));
      }

      // GET /api/projects/:name/pdf — search recursively for PDFs
      if (sub === '/pdf' && req.method === 'GET') {
        const dir = getProjectDir(projectName);
        if (!fs.existsSync(dir)) return sendJSON(res, 404, { error: 'Project not found' });
        const config = readProjectConfig(dir);
        const ctx = getCompileContext(dir, config.mainFile);
        let pdfPath = ctx.pdfFile;
        if (!fs.existsSync(pdfPath)) {
          const allPdfs = walkDir(dir).filter(f => f.endsWith('.pdf'));
          const pdfs = allPdfs.filter(f => {
            const rel = path.relative(dir, f);
            return !rel.startsWith('figures') && !rel.startsWith('fig');
          });
          if (pdfs.length === 0) return sendJSON(res, 404, { error: 'PDF not found. Compile first.' });
          pdfPath = pdfs.sort((a,b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
        }
        const pdf = fs.readFileSync(pdfPath);
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length });
        return res.end(pdf);
      }

      // GET /api/projects/:name/download — zip
      if (sub === '/download' && req.method === 'GET') {
        const dir = getProjectDir(projectName);
        if (!fs.existsSync(dir)) return sendJSON(res, 404, { error: 'Project not found' });
        const zipFile = path.join(os.tmpdir(), `${sanitizeName(projectName)}.zip`);
        try {
          execSync(`cd "${dir}" && zip -r "${zipFile}" . -x "*.aux" "*.log" "*.out" "*.toc" "*.fls" "*.fdb_latexmk" "*.synctex.gz"`, { timeout: 10000 });
          const zip = fs.readFileSync(zipFile);
          try { fs.unlinkSync(zipFile); } catch(e) {}
          res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${sanitizeName(projectName)}.zip"`, 'Content-Length': zip.length });
          return res.end(zip);
        } catch (e) { return sendJSON(res, 500, { error: 'Failed to create zip' }); }
      }

      // POST /api/projects/:name/upload
      if (sub === '/upload' && req.method === 'POST') {
        const contentType = req.headers['content-type'] || '';
        const boundaryMatch = contentType.match(/boundary=(.+)/);
        if (!boundaryMatch) return sendJSON(res, 400, { error: 'No boundary' });
        const buffer = await readBody(req);
        const { files } = parseMultipart(buffer, boundaryMatch[1]);
        const projectDir = getProjectDir(projectName);
        ensureDir(projectDir);
        const uploaded = [];
        for (const file of files) {
          const safeName = file.filename.replace(/[^a-zA-Z0-9._一-鿿\/-]/g, '_');
          const destPath = path.join(projectDir, safeName);
          const realDest = path.resolve(destPath);
          if (!realDest.startsWith(path.resolve(projectDir))) continue; // safety
          ensureDir(path.dirname(destPath));
          fs.writeFileSync(destPath, file.data);
          uploaded.push({ name: safeName, size: file.data.length });
        }
        return sendJSON(res, 200, { ok: true, uploaded });
      }

      // File operations: /api/projects/:name/files/:filepath
      const fileMatch = sub.match(/^\/files\/(.+)$/);
      if (fileMatch) {
        const filePath = decodeURIComponent(fileMatch[1]);
        const projectDir = getProjectDir(projectName);
        const absPath = safeProjectPath(projectDir, filePath);
        // Safety check
        if (!absPath) {
          return sendJSON(res, 403, { error: 'Forbidden' });
        }

        // GET — read file
        if (req.method === 'GET') {
          if (!fs.existsSync(absPath)) return sendJSON(res, 404, { error: 'File not found' });
          const content = fs.readFileSync(absPath);
          const ext = path.extname(filePath).toLowerCase();
          const textExts = ['.tex', '.bib', '.txt', '.cls', '.sty', '.bst', '.md', '.cfg', '.def'];
          const ct = textExts.includes(ext) ? 'text/plain; charset=utf-8' : 'application/octet-stream';
          res.writeHead(200, { 'Content-Type': ct, 'Content-Length': content.length });
          return res.end(content);
        }

        // PUT — write file
        if (req.method === 'PUT') {
          ensureDir(path.dirname(absPath));
          const body = await readBodyText(req);
          if (fs.existsSync(absPath) && ['.tex', '.bib', '.sty', '.cls', '.bst', '.txt', '.md'].includes(path.extname(filePath).toLowerCase())) {
            const previous = fs.readFileSync(absPath, 'utf-8');
            if (previous !== body) snapshotFile(projectDir, filePath, previous);
          }
          fs.writeFileSync(absPath, body, 'utf-8');
          return sendJSON(res, 200, { ok: true });
        }

        // DELETE — delete file
        if (req.method === 'DELETE') {
          if (!fs.existsSync(absPath)) return sendJSON(res, 404, { error: 'File not found' });
          try {
            const stat = fs.statSync(absPath);
            if (stat.isDirectory()) {
              try { fs.rmSync(absPath, { recursive: true, force: true }); } catch(e) { execSync(`rm -rf "${absPath}"`, { timeout: 5000 }); }
            } else {
              fs.unlinkSync(absPath);
            }
          } catch(e) { return sendJSON(res, 500, { error: e.message }); }
          return sendJSON(res, 200, { ok: true });
        }
      }
    }

    // POST /api/translate (new frontend uses POST)
    if (p === '/api/translate' && req.method === 'POST') {
      const body = JSON.parse(await readBodyText(req));
      const { text: q, from = 'en', to = 'zh-CN' } = body;
      if (!q) return sendJSON(res, 400, { error: 'No text' });

      const LANG_NAMES = { 'en': 'English', 'zh-CN': 'Chinese', 'ja': 'Japanese', 'ko': 'Korean', 'fr': 'French', 'de': 'German', 'es': 'Spanish' };
      const fromName = LANG_NAMES[from] || from;
      const toName = LANG_NAMES[to] || to;
      const prompt = `Translate the following text from ${fromName} to ${toName}. Output ONLY the translated text, no explanations, no quotes, no extra formatting.\n\n${q}`;

      const apiKey = '999cab51b6f5746ccf39165b5adf3a7c:YjJiNDVmNDIzOTI5NTcwYzZkMjU5NWZi';
      const apiUrl = 'https://maas-coding-api.cn-huabei-1.xf-yun.com/anthropic/v1/messages';
      const postData = JSON.stringify({ model: 'astron-code-latest', max_tokens: 2048, messages: [{ role: 'user', content: prompt }] });
      const urlObj = new URL(apiUrl);
      const options = {
        hostname: urlObj.hostname, port: 443, path: urlObj.pathname, method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'Content-Length': Buffer.byteLength(postData) }
      };
      const apiReq = https.request(options, (apiRes) => {
        let data = '';
        apiRes.on('data', c => data += c);
        apiRes.on('end', () => {
          try {
            const j = JSON.parse(data);
            if (j.content && j.content[0] && j.content[0].text) {
              sendJSON(res, 200, { result: j.content[0].text.trim() });
            } else if (j.error) {
              sendJSON(res, 500, { error: j.error.message || JSON.stringify(j.error) });
            } else {
              sendJSON(res, 500, { error: 'Unexpected response: ' + data.slice(0, 200) });
            }
          } catch (e) { sendJSON(res, 500, { error: 'Parse error: ' + data.slice(0, 200) }); }
        });
      });
      apiReq.on('error', (e) => sendJSON(res, 500, { error: e.message }));
      apiReq.write(postData);
      apiReq.end();
      return;
    }

    // ===== Static files =====
    serveStatic(req, res);

  } catch (e) {
    console.error('Server error:', e);
    sendJSON(res, 500, { error: e.message });
  }
}

const server = http.createServer(handler);
server.listen(PORT, () => {
  console.log(`\n  TeXivo running at http://localhost:${PORT}\n`);
});
