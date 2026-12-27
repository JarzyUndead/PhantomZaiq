"""Verify Windows release files and compare the portable package with the local ASAR."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
import json

root = Path(__file__).resolve().parents[1]
version = json.loads((root / "app-extracted/package.json").read_text(encoding="utf-8"))["version"]
def digest(stream):
    h = sha256()
    for data in iter(lambda: stream.read(1024 * 1024), b""):
        h.update(data)
    return h.hexdigest()

for kind, extension in (("Setup", "exe"), ("Portable", "zip")):
    asset = root / "dist" / f"PhantomZaiq-{kind}-{version}.{extension}"
    expected, filename = Path(str(asset) + ".sha256").read_text(encoding="ascii").split()
    with asset.open("rb") as stream:
        if filename != asset.name or expected != digest(stream):
            raise RuntimeError(f"Bad digest: {asset}")
    print(asset.name, expected)

with ZipFile(asset) as archive:
    bad = archive.testzip()
    if bad:
        raise RuntimeError(f"CRC mismatch: {bad}")
    members = {name.replace("\\", "/"): name for name in archive.namelist()}
    if len({name.casefold() for name in members}) != len(archive.namelist()):
        raise RuntimeError("Duplicate Portable file")
    for name in ("PhantomZaiq.exe", "resources/portable.flag", "resources/assets/PzMonitor.exe",
                 "resources/config/dns-bypass.json", "resources/config/service-domains.json",
                 "resources/runtime/bin/xray.exe", "resources/runtime/bin/XRAY-LICENSE.txt",
                 "resources/tgws/TgWsProxy.exe", "resources/tgws/LICENSE.txt",
                 "resources/runtime/lists/ipset-telegram.txt", "resources/runtime/lists/list-auto.txt",
                 "resources/core/settings.json", "resources/core/profiles.json",
                 "resources/runtime/lists/list-main-user.txt"):
        if name not in members:
            raise RuntimeError(f"Missing file: {name}")
    for name in members:
        if (name.startswith("resources/core/") and name not in (
                "resources/core/", "resources/core/settings.json", "resources/core/profiles.json")
                or name.endswith(("/desktop-v2.json", "-active.txt", ".tmp", ".bak", ".log"))
                or "/portable-data/" in name or "/TgWsProxy_data/" in name):
            raise RuntimeError(f"Unexpected user data: {name}")
    with archive.open(members["resources/app.asar"]) as stream, (root / "build/app.asar").open("rb") as local:
        if digest(stream) != digest(local):
            raise RuntimeError("Portable ASAR differs from the tested build")
    manifest = json.loads((root / "app-extracted/integrity.json").read_text(encoding="utf-8"))
    for name, expected in manifest.items():
        file = (root / "resources" if name == "assets/PzMonitor.exe" else root / "app-extracted") / name
        if sha256(file.read_bytes()).hexdigest() != expected:
            raise RuntimeError(f"Local file differs from integrity manifest: {name}")
    with archive.open(members["resources/assets/PzMonitor.exe"]) as stream:
        if digest(stream) != manifest["assets/PzMonitor.exe"]:
            raise RuntimeError("Portable monitor differs from the integrity manifest")
    print("Integrity OK:", len(manifest), "hashes")
    defaults = {"resources/core/settings.json", "resources/core/profiles.json",
                "resources/runtime/lists/list-auto.txt", "resources/runtime/lists/list-main-user.txt",
                "resources/runtime/lists/list-exclude-user.txt", "resources/runtime/lists/ipset-exclude-user.txt"}
    for name in defaults:
        if archive.read(members[name]) != (root / name).read_bytes():
            raise RuntimeError(f"Portable defaults differ from source: {name}")
    stage = root / "installer/stage"
    if (stage / "files.txt").exists():
        _, worker_hash, *files = (stage / "files.txt").read_text(encoding="utf-8-sig").splitlines()
        with (stage / "install.exe").open("rb") as stream:
            if digest(stream) != worker_hash.lower():
                raise RuntimeError("Setup worker differs from the installer manifest")
        common = {name for name in members if not name.endswith("/")} - defaults - {"resources/portable.flag"}
        for line in files:
            expected, path = line.split("  ", 1)
            name = path.replace("\\", "/")
            common.remove(name)
            with archive.open(members[name]) as stream:
                if digest(stream) != expected.lower():
                    raise RuntimeError(f"Setup and Portable differ: {name}")
        if common:
            raise RuntimeError(f"Unexpected Portable files: {sorted(common)}")
        print("Setup and Portable match:", len(files), "common files")
    print("Portable OK:", len(members), "entries")
