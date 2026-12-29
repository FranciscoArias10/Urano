# 🪐 Urano

<p align="center">
  <strong>A high-performance, local-first knowledge base & note-taking application.</strong><br>
  Built with <strong>Tauri 2.0 (Rust)</strong> and <strong>CodeMirror 6</strong> with zero-lock-in plaintext Markdown, infinite canvas, structured bases, and direct Google Drive cloud sync.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20Linux%20(beta)-blue?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Engine-Tauri%202.0%20(Rust)-orange?style=flat-square" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/Editor-CodeMirror%206-green?style=flat-square" alt="CodeMirror 6" />
  <img src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square" alt="License" />
</p>

---

## 🌟 Why Urano?

Most modern knowledge management tools either force your thoughts into proprietary cloud databases or wrap web technologies in bloated Electron containers that consume hundreds of megabytes of RAM before writing a single word.

**Urano** delivers the gold standard user experience with native desktop efficiency:
- **Lightweight:** It opened a vault of 2,000 notes in about half a second, using around 130 MB of RAM, on our Windows 10 test computer.
- **True Local-First:** Your notes belong to you. Every file is stored locally as human-readable standard Markdown (`.md`), Infinite Canvas (`.canvas`), or Structured Databases (`.base`).
- **Free Multi-Device Sync:** Built-in direct Google Drive synchronization with zero third-party intermediaries, MD5 differential checksums, and non-destructive conflict handling.
- **Signature Aesthetics:** Polished dark neutral interface (`#1e1e1e`) complemented by Urano's signature vibrant atomic-orange accent (`#e06c1b`).

---

## 🚀 Key Features

### 📝 1:1 Live Preview Editor (CodeMirror 6)
Powered by a modular next-generation editor architecture in Urano:
- **Visual Table Editor:** Insert clean 2x2 tables without raw pipe characters cluttering the document. Interactive contextual menu for adding/removing rows & columns, adjusting column alignments (left, center, right), and full keyboard navigation (`Tab`, `Shift+Tab`, `Enter`).
- **Interactive Callouts:** Native support for `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`, `> [!BUG]`, `> [!DANGER]`, and more with curated icons and styling.
- **LaTeX Math Formulas:** Instant KaTeX rendering for both inline `$E = mc^2$` and multiline equation blocks `$$\n...\n$$`. Cursor-aware transitions let you edit raw LaTeX fluidly upon focus.
- **Enhanced Code Blocks:** Syntax highlighting across dozens of languages, language indicator header, and one-click copy button with cursor-aware fence hiding.
- **Smart Formatting:** Bold (`Ctrl+B`), Italic (`Ctrl+I`), Strikethrough (`Ctrl+Shift+X`), Highlights (`==highlight==`), Comments (`%%comment%%`), and Inline Code with instant toggle shortcuts.

### 🔗 Wikilinks & Second Brain Connections
- **Bi-directional Links:** Type `[[` for instant note autocompletion.
- **Promptless Note Creation:** Clicking an unresolved link automatically creates the new note and focuses the editor without disruptive dialog popups.
- **Backlinks Explorer:** Discover all incoming and outgoing mentions of the current note across your entire vault.

### 🌐 60 FPS Interactive Graph View
- Force-directed physics simulation rendered on HTML5 Canvas.
- Visually navigate your web of knowledge and jump directly to any document by clicking its node.

### 🎨 Infinite Canvas & Structured Bases
- **Visual Canvas (`.canvas`):** Infinite 2D workspace to arrange cards, connect notes with arrows, and create visual concept maps.
- **Databases & Bases (`.base`):** Structured table view for tasks, properties, tags, and status tracking.

### 🔄 Differential Google Drive Cloud Sync (Zero Data Loss)
- **Direct Client-to-Cloud:** Connects directly from your machine to Google Drive API v3 via **OAuth 2.0 PKCE**—no intermediate servers, subscriptions, or telemetry.
- **Strict Privacy Scope:** Uses `https://www.googleapis.com/auth/drive.file`. Urano can *only* access files and folders created by the app itself.
- **3-Way Differential Sync:** Tracks MD5 file hashes in a JSON manifest (`.urano/drive_sync_manifest.json`).
- **Conflict Prevention:** Never overwrites work silently. In case of simultaneous edits across devices, Urano keeps your local file intact and preserves the remote version as `Note (Conflict YYYY-MM-DD).md`.

### 🎛️ Complete Urano Workspace
- **Left Ribbon:** Quick Switcher, Daily Notes, Graph View, Canvas, Bases, Templates, and Settings.
- **Dock Header:** Left sidebar toggle, Vault Explorer, Global Search, and Bookmarks panel.
- **Explorer Toolbar:** Sort files (A-Z, Z-A, Newest, Oldest), expand/collapse all folders, and create new notes or folders with one click.
- **Tabs & Breadcrumbs:** Multi-tab browsing, navigation history, breadcrumb navigation, reading/editing mode toggle, and automatic silent background saves.

---

## 🛠️ Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Native Core** | **Tauri 2.0 (Rust 2021)**, `tokio` (async runtime), `reqwest` + `rustls` (HTTPS REST client), `tiny_http` (OAuth local callback), `md-5` |
| **Frontend UI** | **React 18**, **TypeScript**, **Vite**, **Tailwind CSS** |
| **Editor** | **CodeMirror 6** (`@codemirror/view`, `@codemirror/state`, `@codemirror/lang-markdown`, `@codemirror/language-data`) |
| **Mathematics** | **KaTeX** with CodeMirror 6 `StateField` multiline decoration engine |
| **Visualizations** | **Force-Graph** (HTML5 Canvas physics engine) |
| **State & Icons** | **Zustand** (lightweight state store), **Lucide React** |

---

## 📋 Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| <kbd>Ctrl</kbd> + <kbd>P</kbd> / <kbd>Cmd</kbd> + <kbd>P</kbd> | Open Command Palette |
| <kbd>Ctrl</kbd> + <kbd>S</kbd> / <kbd>Cmd</kbd> + <kbd>S</kbd> | Save Current Document (Auto-save is also active) |
| <kbd>Ctrl</kbd> + <kbd>B</kbd> / <kbd>Cmd</kbd> + <kbd>B</kbd> | Toggle Bold |
| <kbd>Ctrl</kbd> + <kbd>I</kbd> / <kbd>Cmd</kbd> + <kbd>I</kbd> | Toggle Italic |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>X</kbd> | Toggle Strikethrough |
| <kbd>Tab</kbd> / <kbd>Shift</kbd> + <kbd>Tab</kbd> | Navigate Table Cells / Indent |
| <kbd>Enter</kbd> | Insert Table Row (in table cell) |
| <kbd>Right Click</kbd> | Open Urano Context Menu (formatting, tables, callouts, code blocks) |

---

## ⬇️ Download

Get Urano for Windows or Linux from [Releases](https://github.com/FranciscoArias10/Urano/releases). Urano is in beta: keep a copy of your notes.

The Windows installer is not signed yet, so Windows may show *"Windows protected your PC"*. Choose **More info → Run anyway**.

On Linux, use the `.deb` (Ubuntu 22.04, Debian 12 or later) or the `.AppImage`. macOS has no installer yet, and Urano has not been tested there.

---

## 🚀 Building from Source

### Prerequisites
- **Node.js**: v18.0.0 or later
- **Rust & Cargo**: Latest stable toolchain ([Install Rust](https://rustup.rs/))
- System dependencies for Tauri on Linux (e.g. `webkit2gtk-4.1` on Arch/Debian/Fedora).

### 1. Clone the repository
```bash
git clone https://github.com/FranciscoArias10/Urano.git
cd Urano
```

### 2. Install dependencies
```bash
npm install
```

### 3. Run in Development Mode
```bash
npm run tauri dev
```

### 4. Build Production Executable
```bash
npm run tauri build
```
The optimized native executable will be located in:
- **Linux:** `src-tauri/target/release/urano` (or `.deb` / `.AppImage` in `src-tauri/target/release/bundle/`)
- **Windows:** `src-tauri/target/release/urano.exe` (or `.msi` in `src-tauri/target/release/bundle/`)
- **macOS:** `src-tauri/target/release/bundle/macos/Urano.app`

---

## 🔑 Google Drive Sync

1. Open **Settings → General** and click **Sign in**.
2. Choose your Google account in the browser and allow access to Drive.
3. Your vault is uploaded to the `Urano Vaults` folder of your Drive and stays in sync while Urano is open.

Urano can only see the files it creates. Work and school accounts may show `admin_policy_enforced`: the organization blocks external apps, and only its administrator can allow them. Personal accounts are not affected.

**If you build Urano yourself**, sign-in needs your own Google client: enable the Google Drive API in the [Google Cloud Console](https://console.cloud.google.com/), create an OAuth client of type **Desktop app**, and put its values in a `.env` file in the project root, as in [`src-tauri/.env.example`](src-tauri/.env.example). They are included when compiling.

---

<a id="languages"></a>
## 🌍 Languages

Urano speaks whichever language you choose in **Settings → General → Language**. Changes apply instantly across the entire interface (title bar, tabs, file explorer, context menus, Canvas, and the Settings window itself) without restarting. Your language preference is saved in `localStorage` (`urano_language`) and in your vault's `.urano/settings.json`.

The built-in catalog includes 51 languages listed by their native name (*Español*, *Deutsch*, *日本語*, *العربية*…). Urano ships complete dictionaries for `en` and `es`; any other language falls back to English for untranslated strings.

### Adding or fixing a language without rebuilding

1. Open the `.urano/locales/` folder inside your vault (clicking *"Learn how to add a new language to Urano."* in Settings opens it for you).
2. Create `<code>.json` — for example `fr.json`, `pt-br.json`, or `es.json` if you only want to override a single string. Keys match [`src/locales/en.json`](src/locales/en.json); you can nest them or write flat dot-separated keys (`"settings.general.language": "Langue"`). You only need to include the keys you want to change—everything else falls back to English.
3. For a language not listed in the catalog, add a `_meta` block:

```json
{
  "_meta": { "name": "Esperanto", "nativeName": "Esperanto", "dir": "ltr" },
  "settings": { "general": { "language": "Lingvo" } }
}
```

4. Reopen the vault (or restart Urano): the language appears in the dropdown and your strings override the bundled ones. Setting `dir: "rtl"` enables right-to-left layout for menus and modals in Urano.

To contribute a language to the repository, copy your file to `src/locales/<code>.json` and run `npm run i18n:check`, which lists any keys missing compared to `en.json`.

---

## 📂 Included Sample Vault

A ready-to-use sample vault is provided in `./sample-vault` with interconnected notes, LaTeX math formulas, callout examples, and wikilinks to immediately test graph visualization and live editing.

---

## 🔒 Privacy

Urano has no servers or telemetry. See the [Privacy Policy](PRIVACY.md).

## 📄 License

This project is open-source and available under the [MIT License](LICENSE).

The bundled fonts Inter, JetBrains Mono and Fira Code are distributed under the [SIL Open Font License 1.1](https://openfontlicense.org).
