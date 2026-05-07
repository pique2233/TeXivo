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
  <a href="#-about-texivo">About</a> ·
  <a href="#-core-features">Features</a> ·
  <a href="#-quick-start">Quick Start</a> ·
  <a href="#-setup-and-environment">Setup</a> ·
  <a href="#-configuration-reference">Configuration</a> ·
  <a href="#-troubleshooting">Troubleshooting</a>
</p>

---

## 💡 About TeXivo

**TeXivo** is a lightweight local LaTeX editor designed for academic paper
writing. It runs as a tiny Node.js server, manages project files directly on
your disk, calls your local TeX distribution, and provides a near-instant PDF
preview in the browser.

It is built for a clean single-machine workflow: no cloud account, no database,
no hidden remote state. That makes it a good fit for conference drafts, private
research notes, template-heavy submissions, and authors who care about speed,
privacy, and direct control over their files.

## ✨ Core Features

| Category | What it does |
| --- | --- |
| 🚀 Compile Engines | Supports `pdflatex`, `xelatex`, `lualatex`, and `latexmk`, with an optional BibTeX step from the UI. |
| 📝 Editor | CodeMirror-based LaTeX editing with auto-save, diagnostics, outline navigation, full-text search/replace, and basic completion. |
| 🔍 PDF Preview | High-DPI PDF rendering with selectable text, copy support, smooth trackpad/mouse zoom, fit-width controls, and SyncTeX navigation. |
| 📊 Log Parsing | Parses LaTeX logs into clear diagnostics for errors, warnings, undefined citations, undefined references, overfull boxes, and underfull boxes. |
| 📂 Project Management | Supports local projects, file/folder upload, main-file configuration, downloads, and edit-history snapshots. |
| 🔋 Minimal Runtime | Zero npm runtime dependencies. The server uses only Node.js built-ins. |

## 🏃 Quick Start

Start your local paper-writing workspace in a few commands:

```bash
# 1. Clone the repository
git clone https://github.com/pique2233/TeXivo.git
cd TeXivo

# 2. Start the local server
npm start
```

Then open:

```text
http://localhost:3939
```

On macOS, you can also double-click `start.command`.

## 🛠 Setup and Environment

TeXivo does not bundle a TeX distribution. It calls the TeX commands already
available on your machine.

### Requirements

| Requirement | Notes |
| --- | --- |
| Node.js | Version 18 or newer. |
| TeX distribution | MacTeX, BasicTeX, TeX Live, or another compatible local TeX installation. |
| Browser | Needs access to the CDN-hosted CodeMirror and PDF.js assets. For fully offline use, vendor those assets locally. |

Recommended command-line tools:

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

### 🍎 macOS

Install MacTeX or BasicTeX. BasicTeX is smaller:

```bash
brew install --cask basictex
```

Make sure TeX commands are visible from your shell:

```bash
echo 'export PATH="/Library/TeX/texbin:$PATH"' >> ~/.zshrc
source ~/.zshrc
```

Install common paper-writing tools and packages:

```bash
sudo tlmgr update --self
sudo tlmgr install latexmk bibtex biber natbib psnfss collection-fontsrecommended
```

### 🐧 Linux (Debian/Ubuntu)

```bash
sudo apt update
sudo apt install texlive-latex-base texlive-latex-extra texlive-xetex latexmk biber zip
```

For complex conference templates, a full TeX Live install may be easier:

```bash
sudo apt install texlive-full
```

## ⚙️ Configuration Reference

### Environment Variables

You can change TeXivo's runtime behavior with environment variables.

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | HTTP server port. | `3939` |
| `TEXIVO_PROJECTS_DIR` | Root directory for local TeXivo projects. | `./projects` |

Example:

```bash
PORT=4000 TEXIVO_PROJECTS_DIR="$HOME/MyPapers" npm start
```

### Project Storage

By default, projects are stored in:

```text
./projects
```

This directory is ignored by git. It may contain drafts, figures, generated
PDFs, logs, SyncTeX files, and project settings.

### Project-Level Settings

Each project can include a `.latex-editor.json` file. TeXivo writes this from
the UI, but the format is simple:

```json
{
  "mainFile": "main.tex",
  "engine": "pdflatex",
  "autoCompile": false
}
```

| Field | Purpose |
| --- | --- |
| `mainFile` | Main compile entry, such as `main.tex` or `paper.tex`. |
| `engine` | Compile engine: `pdflatex`, `xelatex`, `lualatex`, or `latexmk`. |
| `autoCompile` | Whether TeXivo should compile automatically after edits. |

## 📖 Usage Guide

1. Create or open a project from the left sidebar.
2. Upload your conference template, figures, `.bib` files, and style files.
3. Set the main file if your entry point is not `main.tex`.
4. Select a compile engine.
5. Click `Compile`, or press `Ctrl+Enter` / `Cmd+Enter`.
6. Use the PDF pane to preview, select text, copy text, and zoom with a trackpad
   or mouse.
7. Double-click inside the PDF preview to jump back to the matching source line
   when SyncTeX can resolve the location.

For BibTeX workflows, enable the `BibTeX` checkbox before compiling, or use
`latexmk` if your local setup handles the full compile chain correctly.

## 🔍 Troubleshooting

### Compile fails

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

### Citations or references are undefined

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

## 🛠 Developer Guide

Run syntax checks:

```bash
node --check server.js
for f in public/js/*.js; do node --check "$f" || exit 1; done
```

There is no build step.

Project structure:

| Path | Purpose |
| --- | --- |
| `server.js` | Local HTTP server, file I/O, compile process management, diagnostics, SyncTeX, templates, and translation API. |
| `public/index.html` | Frontend shell. |
| `public/styles.css` | Application styling. |
| `public/js/` | Frontend modules. |
| `assets/icon.svg` | Repository icon. |
| `projects/` | Default local project storage, ignored by git. |

Frontend API routes:

| Endpoint | Purpose |
| --- | --- |
| `/api/projects` | Project list and project creation. |
| `/api/projects/:name/files` | List, read, write, delete, and upload project files. |
| `/api/projects/:name/compile` | Trigger a compile task. |
| `/api/projects/:name/pdf` | Serve the compiled PDF. |
| `/api/projects/:name/synctex/edit` | Convert PDF coordinates to source location. |
| `/api/projects/:name/synctex/view` | Convert source location to PDF coordinates. |
| `/api/templates` | Built-in project templates. |
| `/api/health` | Local TeX environment detection. |
| `/api/translate` | Translation helper endpoint. |

## 🔒 Security Notes

TeXivo is designed as a local single-user tool. It executes local shell commands
to call your TeX toolchain against files in your project directory. Do not expose
the server directly to the public internet.

## 📄 License

No license file is currently included. Add a license before distributing or
reusing this project outside your own repositories.
