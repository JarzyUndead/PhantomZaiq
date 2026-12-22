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
    with archive.open(members["resources/assets/PzMonitor.exe"]) as stream:
        if digest(stream) != manifest["assets/PzMonitor.exe"]:
            raise RuntimeError("Portable monitor differs from the integrity manifest")
    print("Portable OK:", len(members), "entries")
