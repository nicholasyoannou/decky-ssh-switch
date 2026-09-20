import { spawnSync } from "node:child_process";

const executable = process.platform === "win32" ? "python" : "python3";
const result = spawnSync(
  executable,
  ["-B", "-m", "unittest", "discover", "-s", "tests", "-v"],
  { stdio: "inherit" },
);

if (result.error) {
  console.error(`Could not run ${executable}: ${result.error.message}`);
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
