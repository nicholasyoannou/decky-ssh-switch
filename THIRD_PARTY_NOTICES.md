# Third-party notices

The frontend bundles `@decky/api` 1.1.3 by the SteamDeckHomebrew Team, licensed under LGPL-2.1. Its unmodified source, metadata and license are included in every plugin build, including the Decky store's, under `dist/third_party/decky-api/`. The library's `src/` folder is named `source/` there because the store builder skips folders named `src`.

To rebuild the plugin with a modified `@decky/api`, install Node.js 20+ and pnpm 9.15.9, run `pnpm install --frozen-lockfile`, change the library in `node_modules/@decky/api`, then run `pnpm run package` to build a new plugin ZIP. Nothing in the plugin prevents installing a modified build.

React and `@decky/ui` are provided by Decky at runtime and are not bundled.

SSH Switch itself is MIT licensed; see `LICENSE`.

Upstream library: https://github.com/SteamDeckHomebrew/loader-api
