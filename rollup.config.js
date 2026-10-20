import deckyPlugin from "@decky/rollup";
import { readFile } from "node:fs/promises";

// @decky/api is LGPL-2.1, so its license and unmodified source ship with the
// plugin. They go in dist/ because that is the only folder the Decky store
// packages, and "src" becomes "source" because its builder skips folders named src.
const api = "node_modules/@decky/api/";
const licenseFiles = {
  "THIRD_PARTY_NOTICES.md": "THIRD_PARTY_NOTICES.md",
  "third_party/decky-api/LICENSE": api + "LICENSE",
  "third_party/decky-api/README.md": api + "README.md",
  "third_party/decky-api/package.json": api + "package.json",
  "third_party/decky-api/source/index.ts": api + "src/index.ts",
  "third_party/decky-api/source/types.ts": api + "src/types.ts",
  "third_party/decky-api/source/types.d.ts": api + "src/types.d.ts",
  "third_party/decky-api/dist/index.js": api + "dist/index.js",
  "third_party/decky-api/dist/index.d.ts": api + "dist/index.d.ts",
  "third_party/decky-api/dist/types.d.ts": api + "dist/types.d.ts",
};

const config = deckyPlugin({});
config.output.sourcemap = false;
config.plugins.push({
  name: "license-files",
  async generateBundle() {
    for (const [fileName, path] of Object.entries(licenseFiles)) {
      const source = await readFile(new URL(path, import.meta.url));
      this.emitFile({ type: "asset", fileName, source });
    }
  },
});

export default config;
