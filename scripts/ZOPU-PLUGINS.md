# Vendored plugins (`plugins/`)

External Pascal plugins live in this repo as `git subtree --squash` copies, so Pascal, our
patches and the plugins build, test and release together.

| Folder | Package | Upstream |
|---|---|---|
| `plugins/mep-kernel` | `@kruschdev/pascal-mep-kernel` | kruschdev/pascal-mep-kernel (demo `assets/` dropped) |
| `plugins/docs` | `@kruschdev/pascal-plugin-docs` | kruschdev/pascal-plugin-docs |
| `plugins/catalog` | `@kruschdev/pascal-plugin-catalog` | kruschdev/pascal-plugin-catalog |
| `plugins/mit-assets` | `@kruschdev/pascal-plugin-mit-assets` | kruschdev/pascal-plugin-mit-assets |

- **Sync:** `node scripts/zopu-plugins.mjs [dir…]`. It refreshes `Main/<repo>` (remote `upstream`),
  rebuilds its local `zopu/sync` branch (upstream/main minus `drop`), then runs `git subtree
  pull --squash`. Never subtree-pull from upstream directly: that would bring the media back.
- **Add a plugin:** append it to `PLUGINS` in `zopu-plugins.mjs` and run the script with its
  `dir`. Kernel-dependent plugins must come after `mep-kernel` (build order).
- **Local fixes** go straight into `plugins/<dir>`. Subtree pulls merge them like any other
  change. Worth upstreaming to kruschdev when they are general.
- **Resolution:** the plugins' `@pascal-app/*` (1.1.6) and kernel (`^0.3.0`) ranges match the
  workspace packages, so bun links our fork, never npm. Check `node_modules/@pascal-app/*` after
  a sync bumps either range.
- **Release:** `zopu-release.mjs` builds and packs every entry in `PLUGINS` as `<dir>.tgz`, with
  the plugin → kernel link rewritten to the release URL.
- **Checks:** each plugin has `bun run test` / `check-types`. docs' CLI test needs `bun run build` first.
