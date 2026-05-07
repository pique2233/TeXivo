<p align="center">
  <img src="assets/icon.svg" width="96" alt="TeXivo icon" />
</p>

<h1 align="center">TeXivo</h1>

<p align="center">
  <b>A tiny local Overleaf-style LaTeX workspace.</b><br/>
  Write LaTeX. Compile locally. Preview instantly. No cloud. No database. No heavy stack.
</p>

<p align="center">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white">
  <img alt="LaTeX" src="https://img.shields.io/badge/LaTeX-local-008080?logo=latex&logoColor=white">
  <img alt="Dependencies" src="https://img.shields.io/badge/npm_dependencies-zero-blue">
  <img alt="Status" src="https://img.shields.io/badge/status-lightweight-success">
</p>

---

## ✨ What is TeXivo?

**TeXivo** is a super-lightweight local LaTeX editor and compiler.

It brings the core feeling of an online LaTeX workspace into a tiny localhost app: a clean editor, local compilation, PDF preview, project saving, compile logs, and a built-in translation panel.

The whole project is intentionally small:

```text
.
├── server.js
├── package.json
└── public/
    └── index.html
```

No framework. No database. No account system. Just your browser, Node.js, and your local TeX installation.

---

## 🚀 Features

- 📝 **LaTeX editor** with CodeMirror
- ⚡ **One-click compile** from the browser
- 🧠 **Engine selection**: `pdfLaTeX`, `XeLaTeX`, `LuaLaTeX`, and server-side `latexmk`
- 👀 **PDF preview** directly inside the app
- 🧾 **Compile log panel** with highlighted errors and warnings
- 📍 **Line-level error markers** in the editor
- 📁 **Local project save/load**
- 📦 **Project file upload/download**
- 🌐 **Built-in translation panel**
- ↔️ **Resizable editor / preview split view**
- 🧊 **Zero npm dependencies**
- 🖥️ **Runs fully on localhost**

---

## 🖼️ Interface

```text
┌─────────────────────────────────────────────────────────────────┐
│ TeXivo                         pdfLaTeX   ▶ Compile   Save      │
├──────┬───────────────────────────────┬──────────────────────────┤
│ 📁   │                               │                          │
│ 🌐   │        LaTeX Editor            │       PDF Preview         │
│ ⚙️   │                               │                          │
├──────┴───────────────────────────────┴──────────────────────────┤
│ Logs · Translation · Project Files · Local Compile Status        │
└─────────────────────────────────────────────────────────────────┘
```

---

## 📦 Installation

### 1. Install a local LaTeX distribution

TeXivo does not bundle LaTeX. It calls the TeX tools already installed on your machine.

#### macOS

```bash
brew install --cask basictex
```

Then make sure TeX is available:

```bash
which pdflatex
pdflatex --version
```

If `pdflatex` is not found, add TeX to your shell path:

```bash
echo 'export PATH="/Library/TeX/texbin:$PATH"' >> ~/.zshrc
source ~/.zshrc
```

Optional but recommended:

```bash
sudo tlmgr update --self
sudo tlmgr install latexmk
```

#### Linux

```bash
sudo apt update
sudo apt install texlive-latex-base texlive-latex-extra texlive-xetex latexmk
```

---

### 2. Install Node.js

Use Node.js 18 or newer.

```bash
node -v
```

---

### 3. Start TeXivo

```bash
npm start
```

Then open:

```text
http://localhost:3939
```

---

## ⚡ Quick Start

1. Open TeXivo in your browser.
2. Write or paste your LaTeX source.
3. Select a compile engine.
4. Press **Compile** or use:

```text
Ctrl + Enter
```

On macOS, `Cmd + Enter` also works in most browsers.

---

## 🛠️ Project Structure

```text
.
├── public/
│   └── index.html      # Single-page editor UI
├── projects/           # Local saved projects
├── server.js           # Local HTTP server and compile backend
├── package.json        # npm start script
└── README.md
```

---

## 🔌 API Overview

TeXivo exposes a small local HTTP API:

| Endpoint | Method | Purpose |
|---|---:|---|
| `/api/health` | `GET` | Check detected TeX engines |
| `/api/compile` | `POST` | Compile LaTeX into PDF |
| `/api/projects` | `GET` | List saved projects |
| `/api/project/create` | `POST` | Create a local project |
| `/api/project/save` | `POST` | Save a project file |
| `/api/upload` | `POST` | Upload project assets |
| `/api/download/pdf` | `GET` | Download compiled PDF |
| `/api/download/tex` | `GET` | Download `.tex` source |
| `/api/download/project` | `GET` | Export project as `.zip` |
| `/api/translate` | `GET` | Translate selected text |

---

## 🧪 Compile Engines

TeXivo can detect and use common TeX tools:

```text
pdflatex
xelatex
lualatex
latexmk
bibtex
biber
```

The app automatically checks common TeX paths, including:

```text
/Library/TeX/texbin
/opt/homebrew/bin
/usr/local/bin
/usr/bin
```

---

## 🧯 Troubleshooting

### `pdflatex: command not found`

Check whether LaTeX is installed:

```bash
which pdflatex
```

On macOS, add TeX to PATH:

```bash
export PATH="/Library/TeX/texbin:$PATH"
```

### The browser opens, but compilation fails

Open the **Log** tab. LaTeX errors are usually shown with the exact line number.

### Missing LaTeX packages

Install the missing package with `tlmgr`, for example:

```bash
sudo tlmgr install latexmk
```

For BasicTeX users, you may need extra packages depending on your document.

---

## 🧬 Design Philosophy

TeXivo is built around one idea:

> A LaTeX workspace should be fast enough to open instantly, small enough to understand, and local enough to trust.

It is not trying to replace a full collaborative platform.  
It is for people who want a clean, private, local LaTeX compiler that just works.

---

## 🗺️ Roadmap

- [ ] Rename UI title from `LaTeX Online` to `TeXivo`
- [ ] Add dark mode
- [ ] Add project templates in the UI
- [ ] Add drag-and-drop file upload
- [ ] Add BibTeX/Biber workflow controls
- [ ] Add auto-compile on save
- [ ] Package as a desktop app with Tauri or Electron

---

## 📄 License

MIT License.

---

<p align="center">
  <b>TeXivo</b> · tiny TeX workspace, local-first.
</p>
