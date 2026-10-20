"""Exercise mount scripts with fake SSHFS commands; no mounts or network calls."""

import json
import os
from contextlib import contextmanager
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
PLATFORMS = ("Linux", "Darwin")
MOUNT = {"Linux": "mount-linux.sh", "Darwin": "mount-macos.sh"}
UNMOUNT = {"Linux": "unmount-linux.sh", "Darwin": "unmount-macos.sh"}

# Stands in for uname, sshfs, ssh, findmnt, mount, fusermount3 and umount. It keeps
# a pretend mount table in MOUNT_STATE and logs every other command to MOUNT_LOG.
FAKE_COMMAND = """
import json, os, sys
from pathlib import Path

name = Path(sys.argv[0]).name
state = Path(os.environ["MOUNT_STATE"])
mounts = json.loads(state.read_text())

if name == "uname":
    print(os.environ["MOUNT_PLATFORM"])
elif name == "findmnt":
    if os.environ.get("MOUNT_QUERY_FAILURE"):
        sys.exit(2)
    folder = sys.argv[sys.argv.index("--mountpoint") + 1]
    if folder not in mounts:
        sys.exit(1)
    print(mounts[folder] + " fuse.sshfs")
elif name == "mount":
    if os.environ.get("MOUNT_QUERY_FAILURE"):
        sys.exit(2)
    for folder, identity in mounts.items():
        print(identity + " on " + folder + " (nfs)")
else:
    with open(os.environ["MOUNT_LOG"], "a") as log:
        log.write(json.dumps([name] + sys.argv[1:]) + "\\n")
    if name == "sshfs":
        if os.environ.get("MOUNT_FAILURE"):
            sys.exit(1)
        mounts[sys.argv[2]] = str(len(mounts) + 100) + " " + sys.argv[1]
    elif name in ("fusermount3", "umount"):
        if sys.argv[-1] == os.environ.get("MOUNT_BUSY_FOLDER"):
            sys.exit(1)
        mounts.pop(sys.argv[-1], None)
    state.write_text(json.dumps(mounts))
"""


@unittest.skipUnless(os.name == "posix" and shutil.which("bash"), "Requires Bash on Linux/macOS")
class UnixMountTests(unittest.TestCase):
    @contextmanager
    def computer(self, platform):
        with tempfile.TemporaryDirectory(prefix="ssh switch ") as temporary:
            root = Path(temporary).resolve()
            folder = root / "mount space ' quote"
            folder.mkdir()
            log = root / "calls.jsonl"
            state = root / "mounted.json"
            state.write_text("{}")
            fake = root / "fake"
            fake.write_text(f"#!{sys.executable}\n" + FAKE_COMMAND)
            fake.chmod(0o755)
            for command in ("uname", "sshfs", "ssh", "findmnt", "mount", "fusermount3", "umount"):
                (root / command).symlink_to(fake)
            env = {
                **os.environ,
                "PATH": str(root) + os.pathsep + os.environ["PATH"],
                "MOUNT_PLATFORM": platform,
                "MOUNT_STATE": str(state),
                "MOUNT_LOG": str(log),
                "HOME": str(root / "home"),
                "XDG_STATE_HOME": str(root / "state"),
            }
            yield root, folder, log, state, env

    def records(self, root):
        return sorted(root.rglob("mount.*"))

    def calls(self, log):
        return [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []

    def script(self, root, env, name, *args, answers=None):
        # Always run inside the temporary folder, so NEVER_CREATE checks cover every run.
        command = ["bash", str(ROOT / "mount" / name), *args]
        return subprocess.run(command, input=answers, env=env, cwd=root, capture_output=True, text=True)

    def mount_with_defaults(self, root, env, platform, folder):
        # Enter accepts the default address, port, username and remote folder.
        return self.script(root, env, MOUNT[platform], answers=f"\n\n\n\n{folder}\n")

    def run_mount(self, platform="Linux", address="192.0.2.10", port="22", remote=None,
                  occupied=False, nonempty=False, failure=False, unmount=False):
        with self.computer(platform) as (root, folder, log, state, env):
            if nonempty:
                (folder / "existing.txt").write_text("keep")
            if occupied:
                state.write_text(json.dumps({str(folder): "another filesystem"}))
            if failure:
                env["MOUNT_FAILURE"] = "1"
            remote = remote or "/run/media/deck/My SD ' $(touch NEVER_CREATE)"
            args = ["--unmount", str(folder)] if unmount else []
            answers = f"{address}\n{port}\ndeck\n{remote}\n{folder}\n"
            result = self.script(root, env, MOUNT[platform], *args, answers=answers)
            calls = self.calls(log)
            self.assertFalse((root / "NEVER_CREATE").exists())
            if nonempty:
                self.assertEqual((folder / "existing.txt").read_text(), "keep")
            records = self.records(root)
            self.assertEqual(len(records), int(result.returncode == 0 and not unmount))
            if records:
                self.assertEqual(records[0].read_text().splitlines()[0], str(folder))
                self.assertEqual(records[0].stat().st_mode & 0o777, 0o600)
            return result, calls, str(folder), remote

    def test_both_platforms_preserve_literal_remote_and_local_paths(self):
        for platform in PLATFORMS:
            with self.subTest(platform=platform):
                result, calls, folder, remote = self.run_mount(platform=platform, port="02222")
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(len(calls), 1)
                self.assertEqual(calls[0][:5], ["sshfs", "deck@192.0.2.10:" + remote, folder, "-p", "2222"])
                self.assertIn("StrictHostKeyChecking=ask", calls[0])
                self.assertIn("HostKeyAlgorithms=ssh-ed25519", calls[0])
                self.assertNotIn("password_stdin", calls[0])

    def test_invalid_inputs_never_reach_sshfs(self):
        for changes in (
            {"address": "-oProxyCommand=bad"},
            {"address": "host;touch NEVER_CREATE"},
            {"port": "65536"},
            {"port": "0"},
            {"remote": "relative"},
        ):
            with self.subTest(changes=changes):
                result, calls, _, _ = self.run_mount(**changes)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(calls, [])

    def test_ipv6_address_is_bracketed_for_sshfs(self):
        # sshfs splits host from path on the first colon, so an IPv6 literal only
        # survives inside brackets, the form its manual page documents.
        address = "2a04:201:74de:f300:3e22:7fff:feae:2543"
        result, calls, folder, remote = self.run_mount(address=address)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][1], f"deck@[{address}]:{remote}")

    def test_unusable_ipv6_addresses_never_reach_sshfs(self):
        # Link-local needs a %zone naming an interface on this computer, which is
        # not what the Deck shows, so it is refused rather than mounting nothing.
        for address in ("fe80::3e22:7fff:feae:2543", "fe80::1%wlan0", "2a04:201::1%4", "not:valid:ipv6"):
            with self.subTest(address=address):
                result, calls, _, _ = self.run_mount(address=address)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(calls, [])

    def test_a_bad_address_fails_before_the_later_prompts(self):
        result, _, _, _ = self.run_mount(address="bad;address")
        self.assertNotIn("Remote folder", result.stdout)
        self.assertNotIn("Local mount folder", result.stdout)

    def test_occupied_and_nonempty_folders_are_preserved(self):
        for platform in PLATFORMS:
            for changes in ({"occupied": True}, {"nonempty": True}):
                result, calls, _, _ = self.run_mount(platform=platform, **changes)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(calls, [])

    def test_failed_mount_is_not_reported_as_success(self):
        result, _, _, _ = self.run_mount(failure=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("Mounted at", result.stdout)

    def test_unmount_uses_native_tool_and_literal_path(self):
        for platform, expected in (("Linux", ["fusermount3", "-u"]), ("Darwin", ["umount"])):
            result, calls, folder, _ = self.run_mount(platform=platform, unmount=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(calls, [expected + [folder]])

    def test_recorded_unmount_handles_multiple_mounts_busy_drives_and_retries(self):
        for platform in PLATFORMS:
            with self.subTest(platform=platform), self.computer(platform) as (root, folder, log, state, env):
                second = root / "second $(touch NEVER_CREATE)"
                for destination in (folder, second):
                    result = self.mount_with_defaults(root, env, platform, destination)
                    self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(len(self.records(root)), 2)
                self.assertIn("deck@steamdeck.local:/home/deck", self.calls(log)[0])

                # A busy folder stays mounted and recorded; the other one is unmounted.
                result = self.script(root, {**env, "MOUNT_BUSY_FOLDER": str(folder)}, UNMOUNT[platform])
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(list(json.loads(state.read_text())), [str(folder)], result.stdout + result.stderr)
                self.assertEqual(len(self.records(root)), 1)
                self.assertEqual(self.records(root)[0].read_text().splitlines()[0], str(folder))

                # Retrying finishes the job, and a third run has nothing left to do.
                result = self.script(root, env, UNMOUNT[platform])
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(state.read_text()), {})
                self.assertEqual(self.records(root), [])
                count = len(self.calls(log))
                result = self.script(root, env, UNMOUNT[platform])
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("No recorded folders", result.stdout)
                self.assertEqual(len(self.calls(log)), count)
                self.assertTrue(folder.is_dir() and second.is_dir())
                self.assertFalse((root / "NEVER_CREATE").exists())

    def test_recorded_unmount_preserves_replacements_and_handles_missing_mounts(self):
        for platform in PLATFORMS:
            for replacement in (False, True):
                with (
                    self.subTest(platform=platform, replacement=replacement),
                    self.computer(platform) as (root, folder, log, state, env),
                ):
                    result = self.mount_with_defaults(root, env, platform, folder)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    current = {str(folder): "replacement filesystem"} if replacement else {}
                    state.write_text(json.dumps(current))
                    result = self.script(root, env, UNMOUNT[platform])
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertEqual(json.loads(state.read_text()), current)
                    self.assertEqual(len(self.calls(log)), 1, "No native unmount should run for a missing or replaced mount")
                    self.assertEqual(self.records(root), [])

    def test_unmount_keeps_records_when_inspection_fails(self):
        for platform in PLATFORMS:
            with self.subTest(platform=platform), self.computer(platform) as (root, folder, log, state, env):
                result = self.mount_with_defaults(root, env, platform, folder)
                self.assertEqual(result.returncode, 0, result.stderr)
                before = self.records(root)[0].read_bytes()
                result = self.script(root, {**env, "MOUNT_QUERY_FAILURE": "1"}, UNMOUNT[platform])
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(self.records(root)[0].read_bytes(), before)
                self.assertEqual(len(self.calls(log)), 1)

    def test_unmount_rejects_a_corrupt_record(self):
        for platform in PLATFORMS:
            with self.subTest(platform=platform), self.computer(platform) as (root, folder, log, state, env):
                result = self.mount_with_defaults(root, env, platform, folder)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.records(root)[0].write_text("relative/path\ninvalid record\n")
                result = self.script(root, env, UNMOUNT[platform])
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Cannot read mount record", result.stderr)
                self.assertEqual(len(self.records(root)), 1)
                self.assertEqual(len(self.calls(log)), 1)
                self.assertIn(str(folder), json.loads(state.read_text()))

    def test_record_write_failure_prints_a_manual_unmount_command(self):
        for platform in PLATFORMS:
            with self.subTest(platform=platform), self.computer(platform) as (root, folder, log, state, env):
                unavailable = root / "not-a-folder"
                unavailable.write_text("keep")
                env["XDG_STATE_HOME" if platform == "Linux" else "HOME"] = str(unavailable)
                result = self.mount_with_defaults(root, env, platform, folder)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("its location could not be saved", result.stderr)
                self.assertIn("--unmount", result.stderr)
                self.assertEqual(self.records(root), [])
                self.assertIn(str(folder), json.loads(state.read_text()))
                self.assertEqual(unavailable.read_text(), "keep")


@unittest.skipUnless(os.name == "nt", "Requires native Windows process argument parsing")
class WindowsMountTests(unittest.TestCase):
    def test_double_click_launcher_handles_spaces_and_preserves_exit_codes(self):
        with tempfile.TemporaryDirectory(prefix="ssh switch & (launcher) ! ") as temporary:
            folder = Path(temporary)
            log = folder / "launched.txt"
            environment = {**os.environ, "SSH_SWITCH_LAUNCHER_LOG": str(log)}
            for name, parameter, arguments in (
                ("mount-windows.cmd", "Configure", ["-Configure"]),
                ("unmount-windows.cmd", "Unmount", []),
            ):
                (folder / name).write_bytes((ROOT / "mount" / name).read_bytes())
                for code in (0, 37):
                    with self.subTest(launcher=name, code=code):
                        self.check_launcher(folder, name, parameter, arguments, code, log, environment)

    def check_launcher(self, folder, name, parameter, arguments, code, log, environment):
        (folder / "mount-windows.ps1").write_text(
            f"param([switch] ${parameter})\n"
            f"if (-not ${parameter}) {{ exit 99 }}\n"
            "[IO.File]::WriteAllText($env:SSH_SWITCH_LAUNCHER_LOG, $PSScriptRoot)\n"
            f"exit {code}\n", encoding="utf-8")
        result = subprocess.run([os.environ["COMSPEC"], "/d", "/c", name, *arguments],
                                cwd=folder, env=environment, input="\n", capture_output=True, text=True, timeout=20)
        self.assertEqual(result.returncode, code, result.stdout + result.stderr)
        # PowerShell expands the short Windows paths used by hosted runners.
        self.assertTrue(folder.samefile(log.read_text()))
        self.assertEqual("Press any key to close." in result.stdout, code != 0)

    def test_powershell_setup_persistence_and_encrypted_settings(self):
        script = str(ROOT / "tests" / "test_mount_windows.ps1")
        for shell in ("powershell", "pwsh"):
            if not shutil.which(shell):
                continue
            with self.subTest(shell=shell):
                command = [shell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script]
                result = subprocess.run(command, capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
