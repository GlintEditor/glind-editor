<div align="center">

<img src="./.github/assets/icon.png" alt="Skript Editor icon" width="128" />

# Skript Editor

**Desktop editor for Minecraft scripts written in Skript, with smart completion, Git and a built-in test server.**

[![CI](https://img.shields.io/github/actions/workflow/status/GlintEditor/glind-editor/ci.yml?branch=main&style=flat-square&label=CI&labelColor=0d0d10&logo=githubactions&logoColor=white)](https://github.com/GlintEditor/glind-editor/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/GlintEditor/glind-editor?style=flat-square&label=release&labelColor=0d0d10&color=4c8dff)](https://github.com/GlintEditor/glind-editor/releases/latest) [![Downloads](https://img.shields.io/github/downloads/GlintEditor/glind-editor/total?style=flat-square&label=downloads&labelColor=0d0d10&color=2bb8a9)](https://github.com/GlintEditor/glind-editor/releases) [![Platform](https://img.shields.io/badge/platform-Windows-9271f0?style=flat-square&labelColor=0d0d10)](https://github.com/GlintEditor/glind-editor/releases/latest) [![License](https://img.shields.io/badge/license-GPL--3.0-4cb963?style=flat-square&labelColor=0d0d10)](./LICENSE)

[Preview](#preview) • [Features](#features) • [Architecture](#architecture) • [Getting Started](#getting-started) • [Building](#building) • [Docs](#docs) • [Contributing](#contributing) • [License](#license)

<br/>

<img src="./.github/assets/editor.png" alt="Skript Editor with an open script" width="100%" />

</div>

---

## Preview

<div align="center">
  <table>
    <tr>
      <td align="center" width="50%">
        <img src="./.github/assets/completion.png" alt="Suggestions while typing" />
        <br/>
        <sub><b>Completion</b></sub>
      </td>
      <td align="center" width="50%">
        <img src="./.github/assets/extensions.png" alt="Extensions page" />
        <br/>
        <sub><b>Extensions</b></sub>
      </td>
    </tr>
  </table>
</div>

---

## Features

- **Completion** that knows the syntax of Skript and suggests what fits at the cursor
- **Community addons** from a shared repository, updated with one click
- **Test server** that runs Paper on your PC and reloads your scripts on every change
- **Git** for commits, history, push and pull without a terminal
- **Search and replace** across all scripts, plus an outline of events, commands and functions
- **Themes** in light, dark and OLED with your own accent color

---

> [!NOTE]
> The completion data comes from the [`glind-autotab`](https://github.com/GlintEditor/glind-autotab) repository. Without internet access the editor uses the last version it loaded, or the bundled Skript syntax.

---

## Architecture

The interface is a React app. Everything that touches files, Git, the test server or the network runs in Rust.

```
glind-editor/
├── src/
│   ├── components/          # Editor, sidebar, tabs, panels and pages
│   ├── lib/
│   │   ├── backend.ts       # Bridge to Rust, example data in the browser
│   │   ├── workspace.ts     # Open project, tabs and saving
│   │   ├── pattern.ts       # Reads Skript patterns such as [the] (a|b) %player%
│   │   ├── suggest.ts       # Decides what fits at the cursor
│   │   └── updates.ts       # App and completion updates
│   ├── syntax/              # Bundled Skript syntax
│   └── main.tsx             # Vite entry point
├── src-tauri/src/
│   ├── lib.rs               # Tauri commands and window setup
│   ├── files.rs             # Reading, writing, moving and deleting scripts
│   ├── git.rs               # Git integration
│   ├── server.rs            # Paper test server
│   └── updates.rs           # Completion download from GitHub
├── tests/                   # Completion tests
├── scripts/                 # Release preparation and syntax bundling
└── github.json              # Repositories used for updates
```

---

## Getting Started

### Prerequisites

- **Node.js** `v24+` and **pnpm** `v12+`
- **Rust** (stable) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/)
- **Git** for the Git features, **Java** for the test server

---

### Setup

```bash
git clone https://github.com/GlintEditor/glind-editor.git
cd glind-editor
pnpm install
```

---

### Running in Development

```bash
# Desktop app with hot reload
pnpm tauri dev

# Only the interface in the browser, with example data
pnpm dev
```

---

## Testing

```bash
# Types and completion tests
pnpm check
pnpm test

# Rust tests
cd src-tauri
cargo test

# Rust tests that need internet access, downloads a real server (about 60 MB)
cargo test -- --ignored
```

---

## Building

```bash
pnpm tauri build
```

The installer is placed in `src-tauri/target/release/bundle/`. Pushing a tag such as `v0.2.0` builds and publishes a signed release.

---

## Docs

- [Extensions](./docs/EXTENSIONS.md): teach the editor your own syntax
- [GitHub setup](./TODO.md): what has to be configured before the first release

---

## Contributing

Bug fixes, small features and docs fixes are welcome. Read [CONTRIBUTING.md](./CONTRIBUTING.md) and [AGENTS.md](./AGENTS.md) before you open a pull request, and report bugs with the [issue forms](https://github.com/GlintEditor/glind-editor/issues/new/choose). Security issues go to [SECURITY.md](./SECURITY.md). Addon syntax belongs in [`glind-autotab`](https://github.com/GlintEditor/glind-autotab).

---

## Special Thanks

- [SkriptLang](https://github.com/SkriptLang/skript-docs): the official Skript docs the bundled syntax is based on
- [PrismarineJS](https://github.com/PrismarineJS/minecraft-data): Minecraft item and entity data
- [Tauri](https://tauri.app), [Monaco Editor](https://microsoft.github.io/monaco-editor/), [Motion](https://motion.dev) and [Lucide](https://lucide.dev)

---

## License

Skript Editor is licensed under the [GNU General Public License v3.0](./LICENSE). It is not affiliated with SkriptLang, Mojang or Microsoft.
