# TreeNote

TreeNote is an Electron-based desktop notes app that organizes notes in a parent-child tree.

![TreeNote main screen](docs/treenote.png)

## Features

- Hierarchical notes (create, rename, delete, reorder, move by drag-and-drop)
- Split layout: tree, editor, and search views
- Search by note title and content (case-insensitive)
- Keyboard shortcuts and menu actions for common workflows
- YAML-based persistence with auto-save and manual save
- Cross-platform packaging targets (Windows, macOS, Linux)

## Installation

Download the Windows installer or portable app, universal macOS DMG, or Linux AppImage from the
[GitHub Releases](https://github.com/musukvl/treenote/releases/latest) page.

No additional runtime or dependencies required — TreeNote is a self-contained executable.

## Development

### Tech Stack

- Electron + electron-vite
- TypeScript
- Vitest for unit tests
- ESLint + Prettier
- `js-yaml` for persistence

### Prerequisites

- Node.js 24.15+ (24.x recommended), 22.22.2+ (22.x), or 26+
- npm

### Install dependencies

```bash
npm ci
```

### Run in Development

```bash
npm run dev
```

Run with a specific notes file:

```bash
npm run dev -- -- /path/to/notes.tnyml
```

Supported startup argument formats:

- positional path: `/path/to/notes.tnyml`
- `--file /path/to/notes.tnyml`
- `--file=/path/to/notes.tnyml`
- `-f /path/to/notes.tnyml`

If the file does not exist, TreeNote creates it on the first permitted save.

## Build

### App build (no installer packaging)

```bash
npm run build
```

### Cross-platform package (from package scripts)

```bash
npm run package
```

### Windows package

```bash
npm run package:win
```

### Windows package to directory output

```bash
npm run package:dir
```

## Build Scripts in Repo

These scripts install dependencies and build from scratch:

- `build.sh` – install dependencies and create the native package in `dist/`
- `build-win.sh` – Windows installer + portable packaging via `electron-builder`
- `build-win.bat` – Windows batch equivalent of `build-win.sh`; outputs to `dist/`

## Local macOS Brew Release

Use the local release script to build and publish a DMG release, then update the Homebrew tap cask
in a sibling `homebrew-treenote` repository:

```bash
./release-mac.sh 1.0.3
```

The script performs the following:

- validates GitHub CLI authentication and repository cleanliness
- updates `package.json` version locally and commits release version files
- runs `npm ci` and `npm run build`
- packages macOS DMG via `electron-builder`
- normalizes DMG file name to `TreeNote-<version>.dmg`
- calculates SHA256 checksum
- creates GitHub release `v<version>` and uploads the DMG
- creates/syncs local git tag after release publication
- updates and pushes `../homebrew-treenote/Casks/treenote.rb`

Optional second argument:

- release notes file path (default: `RELEASE_NOTES.md`)

Optional environment variables:

- `TAP_REPO_PATH` (default: `../homebrew-treenote`)
- `SOURCE_REPO` (default: auto-detected from git remote)
- `TAP_BRANCH` (default: `main`)

The script is designed to execute the full release flow from local machine without GitHub Actions.

## Test, Lint, Typecheck

```bash
npm run test
npm run lint
npm run typecheck
```

Additional scripts:

- `npm run test:watch`
- `npm run test:e2e` — build and test in Electron using an isolated notes file. On headless Linux use `xvfb-run -a npm run test:e2e`.
- `npm run lint:fix`

## Data Storage

TreeNote asks before the first automatic save each time you open a file, including when you expand or collapse a branch. **Cancel** or **Escape** turns autosave off for that session. Changes stay in memory and are discarded when you leave the file unless you use **File → Save** (Ctrl/Cmd+S). A manual save does not turn autosave back on.

- Notes are stored in YAML, using the `.tnyml` file extension.
- Default file name is `notes.tnyml`.
- In portable mode, the default data file is placed next to the executable.

## Keyboard Shortcuts

Core shortcuts available via app menu:

- `Ctrl/Cmd+N` — New Note
- `Ctrl/Cmd+Shift+N` — New Child Note
- `Ctrl/Cmd+S` — Save
- `Ctrl/Cmd+F` — Find
- `Ctrl/Cmd+1` — Focus Tree
- `Ctrl/Cmd+2` — Focus Editor
- `Ctrl/Cmd+3` — Focus Search

## Project Structure

- `src/main` – Electron main process (window, IPC, file handling, menu)
- `src/preload` – secure renderer API bridge
- `src/renderer` – UI, app core, views, styles
- `tests/unit` – unit tests by module area
- `resources` – app icons and packaging resources
- `scripts` – helper scripts for packaging/build customization

## Windows Installation

### Download and install (recommended)

1. Download `TreeNote-Setup-<version>.exe` from [GitHub Releases](../../releases).
2. Run the installer — it installs per-user (no admin required).
3. The installer adds the TreeNote directory to your **user PATH** automatically.
4. Open a new command prompt and run:
   ```
   treenote
   ```

### Portable (no install)

Download `TreeNote-<version>.exe`, place it anywhere, and run it directly.
No PATH changes are made in portable mode.

### Uninstall

Use **Settings → Apps** or **Control Panel → Programs** to uninstall.
The installer removes itself and its installed files cleanly.

## Packaging Targets

Configured in `electron-builder.yml`:

- Windows: NSIS installer + portable
- macOS: dmg
- Linux: AppImage, deb

## License

MIT (see `LICENSE`).
