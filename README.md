<p align="center">
  <img src="assets/icon.svg" width="96" alt="TeXivo icon" />
</p>

<h1 align="center">TeXivo</h1>

<p align="center">
  <b>A tiny local Overleaf-style LaTeX workspace for writing papers.</b><br/>
  Write LaTeX. Compile locally. Preview clearly. Keep every project on your machine.
</p>

<p align="center">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white">
  <img alt="LaTeX" src="https://img.shields.io/badge/LaTeX-local-008080?logo=latex&logoColor=white">
  <img alt="Dependencies" src="https://img.shields.io/badge/npm_dependencies-zero-blue">
  <img alt="Workflow" src="https://img.shields.io/badge/workflow-paper_writing-2563eb">
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#requirements">Requirements</a> ·
  <a href="#install">Install</a> ·
  <a href="#configure-latex">Configure LaTeX</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

---

## What is TeXivo?

TeXivo is a lightweight local LaTeX editor for writing conference papers. It
runs as a small Node.js server on your machine, stores projects on disk, calls
your local TeX installation, and shows the compiled PDF in the browser.

It is meant for a single-user local workflow: drafts, figures, BibTeX files,
compile diagnostics, PDF preview, and quick edit-compile-preview loops without a
cloud account or a database.

## Features

- Local project manager with file and folder upload.
- CodeMirror LaTeX editor with save, auto-save, diagnostics, outline, search,
  replace, and simple completion.
- Compile with `pdflatex`, `xelatex`, `lualatex`, or `latexmk`.
- Optional BibTeX pass from the UI.
- Main-file project configuration.
- Compile log parsing for LaTeX errors, warnings, undefined citations,
  undefined references, overfull boxes, and underfull boxes.
- PDF preview with high-DPI rendering, selectable/copyable text, trackpad or
  mouse zoom inside the PDF pane, and fit-width controls.
- SyncTeX support for editor-to-PDF and PDF-to-editor navigation when the local
  TeX toolchain provides `synctex`.
- Project history snapshots for files you edit through TeXivo.
- Built-in templates and a small translation panel.

## Requirements

You need:

- Node.js 18 or newer.
- A local TeX distribution.
- A browser that can access the CDN-hosted frontend libraries used by the app
  (CodeMirror and PDF.js).

Recommended TeX commands:

```bash
pdflatex
xelatex
lualatex
latexmk
bibtex
biber
synctex
zip
```

TeXivo has no npm runtime dependencies. The server uses only Node.js built-ins.

## Install

```bash
git clone https://github.com/pique2233/TeXivo.git
cd TeXivo
npm start
```

Open:

```text
http://localhost:3939
```

On macOS you can also double-click `start.command`.

## Configure LaTeX

TeXivo does not bundle TeX. It uses the TeX commands already installed on your
computer.

### macOS

Install MacTeX or BasicTeX. BasicTeX is smaller:

```bash
brew install --cask basictex
```

Make sure TeX is on your shell path:

```bash
which pdflatex
pdflatex --version
```

If `pdflatex` is not found, add the TeX binary directory:

```bash
echo 'export PATH="/Library/TeX/texbin:$PATH"' >> ~/.zshrc
source ~/.zshrc
```

For BasicTeX, install common paper-writing tools and packages as needed:

```bash
sudo tlmgr update --self
sudo tlmgr install latexmk bibtex biber natbib psnfss collection-fontsrecommended
```

If a compile log says a `.sty`, `.cls`, `.bst`, or font metric file is missing,
install the corresponding TeX Live package with `tlmgr`.

### Linux

Debian or Ubuntu:

```bash
sudo apt update
sudo apt install texlive-latex-base texlive-latex-extra texlive-xetex latexmk biber zip
```

For larger conference templates, a fuller install is often simpler:

```bash
sudo apt install texlive-full
```

## Configure TeXivo

### Port

Default port:

```text
3939
```

Use another port:

```bash
PORT=4000 npm start
```

Then open:

```text
http://localhost:4000
```

### Project storage

By default, TeXivo stores local projects in:

```text
./projects
```

That directory is intentionally ignored by git. It contains your local papers,
figures, generated PDFs, logs, SyncTeX files, and project settings.

Store projects somewhere else:

```bash
TEXIVO_PROJECTS_DIR="$HOME/Documents/TeXivoProjects" npm start
```

You can combine both options:

```bash
PORT=4000 TEXIVO_PROJECTS_DIR="$HOME/Documents/TeXivoProjects" npm start
```

### Per-project settings

Each project can store settings in `.latex-editor.json` inside that project
directory. TeXivo writes this file for you from the UI.

Common fields:

```json
{
  "mainFile": "main.tex",
  "engine": "pdflatex",
  "autoCompile": false
}
```

## Basic Use

1. Start TeXivo.
2. Create or open a project from the left sidebar.
3. Upload a conference template or create files manually.
4. Choose the main `.tex` file if your project does not use `main.tex`.
5. Select the engine.
6. Click `Compile`, or press `Ctrl+Enter` / `Cmd+Enter`.
7. Use the PDF pane to inspect output, select text, copy text, zoom, and jump
   back to the source with double-click when SyncTeX can resolve the location.

For BibTeX workflows, enable the `BibTeX` checkbox before compiling, or use
`latexmk` if your local setup handles the full compile chain correctly.

## Troubleshooting

### The app opens but compile fails

Open the `Log` tab. TeXivo shows the raw log plus parsed diagnostics. LaTeX
errors usually include the file and line number.

### `pdflatex`, `xelatex`, or `latexmk` is missing

Check:

```bash
which pdflatex
which latexmk
```

Install or fix your TeX distribution, then restart TeXivo so it can detect the
commands again.

### Citations or references stay undefined

For citations, make sure the `.bib` file is present and referenced by your
document. Then run with the `BibTeX` checkbox enabled, or use `latexmk`.

For references, LaTeX may need multiple passes. Compile again after the first
successful run.

### PDF-to-source jump does not work

SyncTeX requires the document to be compiled with SyncTeX enabled and the local
`synctex` command to be available. TeXivo passes `-synctex=1` during compile.

Check:

```bash
which synctex
```

### PDF text cannot be selected

The preview uses PDF.js text layers. If the PDF was rendered from scanned images
or image-only figures, there may be no embedded text to select.

### Frontend libraries do not load offline

The current UI loads CodeMirror and PDF.js from public CDNs. For fully offline
use, download those assets and update `public/index.html` to point to local
copies.

## Development

Run syntax checks:

```bash
node --check server.js
for f in public/js/*.js; do node --check "$f" || exit 1; done
```

There is no build step.

Useful paths:

```text
server.js           Local HTTP server and compile backend
public/index.html   Browser UI shell
public/styles.css   App styling
public/js/          Frontend modules
assets/icon.svg     Repository icon
projects/           Local user projects, ignored by git
```

## API Notes

The frontend primarily uses the REST routes under:

```text
/api/projects
/api/projects/:name
/api/projects/:name/files
/api/projects/:name/compile
/api/projects/:name/pdf
/api/projects/:name/synctex/edit
/api/projects/:name/synctex/view
/api/templates
/api/health
/api/translate
```

The server also keeps several legacy endpoints for compatibility with older UI
code.

## Security

TeXivo is designed for local use. It executes your local TeX toolchain on files
inside your project directory. Do not expose the server directly to the public
internet.

## License

No license file is currently included. Add a license before distributing or
reusing this project outside your own repositories.
