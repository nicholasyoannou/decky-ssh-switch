// Builds the GitHub release assets in release/: the plugin ZIP for manual
// installs, one mounting-helper ZIP per OS, and SHA256SUMS.
// Run `pnpm run build` first.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { strToU8, zipSync } from "fflate";

const { version } = JSON.parse(await readFile("package.json", "utf8"));
const help = "https://github.com/nicholasyoannou/decky-ssh-switch#mount-files-on-your-computer";

const helpers = {
  windows: {
    scripts: ["mount-windows.cmd", "unmount-windows.cmd", "mount-windows.ps1"],
    usage: `Double-click mount-windows.cmd to mount, or unmount-windows.cmd to disconnect.
Keep both launchers beside mount-windows.ps1.
Missing SSHFS-Win and WinFsp dependencies are installed automatically when mounting.

Mount locations are recorded even if you choose not to save your password.
Unmounting keeps saved settings for the next connection. To change them, run:
mount-windows.cmd -Configure`,
  },
  linux: {
    scripts: ["mount-linux.sh", "unmount-linux.sh", "mount-unix.sh"],
    usage: `Install sshfs with your package manager (Ubuntu/Debian: sudo apt install sshfs).
In this extracted folder, run as your normal user:
bash mount-linux.sh

To disconnect the recorded mounts:
bash unmount-linux.sh`,
  },
  macos: {
    scripts: ["mount-macos.sh", "unmount-macos.sh", "mount-unix.sh"],
    usage: `Install FUSE-T and SSHFS with Homebrew:
brew install macos-fuse-t/homebrew-cask/fuse-t macos-fuse-t/homebrew-cask/sshfs-fuse-t

In this extracted folder, run as your normal user:
bash mount-macos.sh

To disconnect the recorded mounts:
bash unmount-macos.sh`,
  },
};

async function filesIn(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`;
    files.push(...(entry.isDirectory() ? await filesIn(path) : [path]));
  }
  return files;
}

const assets = {};

// The same files the Decky store puts in its build, inside a decky-ssh/ folder.
const pluginFiles = [
  "LICENSE", "README.md", "main.py", "package.json", "plugin.json",
  ...(await filesIn("dist")),
];
const plugin = {};
for (const file of pluginFiles) plugin[`decky-ssh/${file}`] = await readFile(file);
assets[`ssh-switch-${version}.zip`] = zipSync(plugin, { level: 9 });

for (const [platform, { scripts, usage }] of Object.entries(helpers)) {
  const readme = `SSH Switch mounting helper - ${platform}
Version: ${version}

Extract all files before running.
Enable SSH on your Deck and open SSH Switch > Connect from computer.
Keep both devices on the same network.

${usage}

Help: ${help}
`;
  const files = { LICENSE: await readFile("LICENSE"), "README.txt": strToU8(readme) };
  for (const script of scripts) files[script] = await readFile(`mount/${script}`);
  assets[`ssh-switch-mount-${platform}.zip`] = zipSync(files, { level: 9 });
}

await rm("release", { recursive: true, force: true });
await mkdir("release");
const checksums = [];
for (const [name, bytes] of Object.entries(assets)) {
  await writeFile(`release/${name}`, bytes);
  checksums.push(`${createHash("sha256").update(bytes).digest("hex")}  ${name}`);
  console.log(`Created release/${name}`);
}
await writeFile("release/SHA256SUMS", checksums.join("\n") + "\n");
