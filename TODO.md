# TODO: set up GitHub

`github.json` holds everything the app needs to find its updates. Both repositories have to stay **public** so the app can access them without a login.

- [x] App repository: `GlintEditor/glind-editor`, branch `main`
- [x] Completion repository: `GlintEditor/glind-autotab`, branch `master`
- [ ] `updateKey` in `github.json`: public key from step 1

## 1. Key for app updates

The app only installs updates signed with your key.

- [ ] Generate a key and choose a password:
      `pnpm tauri signer generate -w "$HOME/.tauri/skript-editor.key"`
- [ ] Copy the content of `skript-editor.key.pub` to `updateKey` in `github.json`
- [ ] In the app repository, add these under Settings → Secrets and variables → Actions:
  - `TAURI_SIGNING_PRIVATE_KEY`: content of `skript-editor.key`
  - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: your password
- [ ] Keep `skript-editor.key` and the password safe and never commit them. Without them, installed apps can't receive updates anymore.

## 2. Publish a release

- [ ] `git tag v0.2.0` and `git push origin v0.2.0`

The workflow builds the Windows installer and creates the release. The version comes from the tag. The app shows the update button the next time it checks.
Anyone who installed a version built before `updateKey` was filled in has to update by hand once.

## 3. Community settings

- [ ] In the app repository, enable private vulnerability reporting under Settings → Security. `SECURITY.md` links to it.
