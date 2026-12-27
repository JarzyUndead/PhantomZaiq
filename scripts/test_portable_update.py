import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from portable_update import REQUIRED, update, rollback, unpack


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


class PortableTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.app = self.root / "Portable"
        self.package = self.root / "update.zip"
        with ZipFile(self.package, "w") as archive:
            for name in REQUIRED:
                file = self.app / name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_bytes(b"old")
                archive.writestr(name, b"new")
        self.exe = self.app / "PhantomZaiq.exe"

    def test_roundtrip(self):
        saved = update(self.app, self.package, digest(self.package))
        self.assertEqual(self.exe.read_bytes(), b"new")
        self.assertEqual((self.app / "resources/core/settings.json").read_bytes(), b"old")
        other = rollback(self.app, saved)
        self.assertEqual(self.exe.read_bytes(), b"old")
        self.assertEqual((other / self.exe.name).read_bytes(), b"new")

    def test_check_only(self):
        with patch("portable_update.swap", side_effect=AssertionError):
            update(self.app, self.package, digest(self.package), dry_run=True)
            with self.assertRaises(ValueError):
                update(self.app, self.package, "f"*64, dry_run=True)
        self.assertEqual(self.exe.read_bytes(), b"old")
        self.assertEqual(set(self.root.iterdir()), {self.app, self.package})

    def test_failed_swap(self):
        rename = Path.rename
        def fail_second(path, dest):
            if path.name == "app":
                raise PermissionError("locked")
            return rename(path, dest)
        with patch.object(Path, "rename", fail_second), self.assertRaises(PermissionError):
            update(self.app, self.package, digest(self.package))
        self.assertEqual(self.exe.read_bytes(), b"old")

    def test_reject_bad_zip_or_digest(self):
        with self.assertRaises(ValueError):
            update(self.app, self.package, "0" * 64)
        with ZipFile(self.package, "a") as archive:
            archive.writestr("../outside", b"unexpected")
        with self.assertRaises(ValueError):
            update(self.app, self.package, digest(self.package))
        self.assertEqual(self.exe.read_bytes(), b"old")

    def test_session_lock(self):
        marker = self.app / "resources/portable-data/session-v2"
        marker.parent.mkdir()
        marker.touch()
        with self.assertRaises(ValueError):
            update(self.app, self.package, digest(self.package))

    def test_refuse_wrong_data_type(self):
        data = self.app / "resources/runtime/lists/list-main-user.txt"
        data.parent.mkdir(parents=True)
        data.write_text("test.example", encoding="utf-8")
        with ZipFile(self.package, "a") as archive:
            archive.writestr("resources/runtime/lists/list-main-user.txt/unexpected", b"")
        with self.assertRaises(ValueError):
            update(self.app, self.package, digest(self.package))
        self.assertEqual(data.read_text(encoding="utf-8"), "test.example")
        self.assertEqual(self.exe.read_bytes(), b"old")

    def test_refuse_ambiguous_names(self):
        with ZipFile(self.package, "a") as archive:
            archive.writestr("RESOURCES/core/Settings.json", b"duplicate")
        with self.assertRaises(ValueError):
            update(self.app, self.package, digest(self.package))

    def test_refuse_unrelated_backup(self):
        saved = update(self.app, self.package, digest(self.package))
        unrelated = self.root / "Portable.previous-other"
        saved.rename(unrelated)
        with self.assertRaises(ValueError):
            rollback(self.app, unrelated)
        self.assertEqual(self.exe.read_bytes(), b"new")

    def test_local_releases(self):
        self.roundtrip_from("3.1.0")

    def test_from_316(self):
        self.roundtrip_from("3.1.6")

    def roundtrip_from(self, previous):
        dist = Path(__file__).resolve().parents[1] / "dist"
        version = json.loads((dist.parent / "app-extracted/package.json").read_text(encoding="utf-8"))["version"]
        before, after = [dist / f"PhantomZaiq-Portable-{v}.zip" for v in (previous, version)]
        if not (before.exists() and after.exists()):
            self.skipTest("Requires both local Portable archives")
        def checksum(file):
            return Path(str(file)+".sha256").read_text(encoding="ascii").split()[0]
        app = self.root / "Portable-real"
        unpack(before, checksum(before), app)
        asar = app / "resources/app.asar"
        original = digest(asar)
        files = ["core/profiles.json", "core/settings.json", "core/settings.json.last-good", "core/history.json",
                 "core/router.json", "core/auto-bypass.json",
                 "core/dns-bypass-dynamic.json", "core/tiktok.json", "core/strategy-tests.json",
                 "runtime/lists/list-main-user.txt", "runtime/lists/list-auto.txt",
                 "portable-data/desktop-v2.json", "portable-data/desktop-v2.json.bak",
                  "portable-data/outages.json", "portable-data/release-notices.json", "tgws/TgWsProxy_data/config.json"]
        for name in files:
            dest = app / "resources" / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text("test data", encoding="utf-8")
        update(app, after, checksum(after), dry_run=True)
        self.assertEqual(digest(asar), original)
        saved = update(app, after, checksum(after))
        self.assertNotEqual(digest(asar), original)
        for name in files:
            self.assertEqual((app / "resources" / name).read_text(encoding="utf-8"), "test data")
        rollback(app, saved)
        self.assertEqual(digest(asar), original)
        for name in files:
            self.assertEqual((app / "resources" / name).read_text(encoding="utf-8"), "test data")


if __name__ == "__main__":
    unittest.main()
