# AGENTS.md

Instructions for AI coding agents working in this repository. Read `CONTRIBUTING.md` first.

## Scope

- One change does one thing. No drive-by reformatting, unrequested dependency bumps or rewrites of unrelated files.
- Check open and closed issues and pull requests before starting, so work is not repeated.
- If a change adds noticeable new behavior, stop and suggest opening an issue first.

## Code style

- No comments in code, configs or workflows. Use clear names instead.
- Everything is in English: interface texts, errors, tests and commit messages.
- Match the surrounding code. Do not add a new pattern for a single call site.
- Style with Tailwind. Colors are neutral plus one accent color.
- Animate with `motion`. The animation setting has to be able to turn every animation off.
- Do not use `data-tauri-*` attributes in `src`.

## Structure

- `src` never touches files, Git or the network for the user's projects directly. It goes through `src/lib/backend.ts` to the commands in `src-tauri/src/lib.rs`.
- A new command also needs an example implementation in `backend.ts`, so `pnpm dev` keeps working in the browser.
- Paths from the interface are untrusted. Check them in Rust like the existing commands do.
- `src/syntax/skript.json` is generated. Change it in `glind-autotab` and run `node scripts/bundle-syntax.mjs`.

## Before you finish

Run `pnpm check`, `pnpm test` and, in `src-tauri`, `cargo test`. Never commit keys, `build/` or `src-tauri/target/`.
