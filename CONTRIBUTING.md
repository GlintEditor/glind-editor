# Contributing to Skript Editor

Setup for running the app is in the [README](./README.md#getting-started). Questions and bug reports go in [issues](https://github.com/GlintEditor/glind-editor/issues).

## Adding an addon to the completion

Addon syntax does not live here. Add a JSON file to [`glind-autotab`](https://github.com/GlintEditor/glind-autotab) instead. Its README explains every field.

## What to send

A good change does one thing.

- A bug fix with a short note on how you hit it and how you checked the fix.
- A small feature that fits the app. If people will notice the new behavior, open an issue first.
- Docs, when something is wrong or missing.

Please don't send reformatting, dependency bumps without a reason or rewrites nobody asked for.

## Reporting a bug

Search the issues first. If the bug is new, use the bug form and include the app version, your Windows version, what you did, what you expected and what happened instead. A short script that triggers the bug helps a lot.

## Making a change

1. Fork the repository and create a branch.
2. Make the change and follow the code style in [AGENTS.md](./AGENTS.md). It applies to people too.
3. Add or update a test if you changed the completion or Rust code.
4. Run the checks:

```bash
pnpm check
pnpm test
cd src-tauri && cargo test
```

5. Try it in the real app with `pnpm tauri dev`.
6. Open a pull request and fill in the template. Add a screenshot for changes to the interface.

## Commit messages

Short, in English and in the imperative, for example `Add search across all scripts`.

## License

By contributing you agree that your work is published under the [GPL-3.0](./LICENSE).
