"""Offline Portable update/rollback. Run outside the application folder, Python 3.12+."""
import argparse
import hashlib
import os
from pathlib import Path, PureWindowsPath
import re
import shutil
import tempfile
import uuid
from zipfile import ZipFile


REQUIRED = ("PhantomZaiq.exe", "resources/portable.flag", "resources/app.asar",
            "resources/core/settings.json", "resources/core/profiles.json")
DATA_DIRS = ("core", "portable-data", "tgws/TgWsProxy_data")
DATA_FILES = ("runtime/lists/list-auto.txt", "runtime/lists/list-main-user.txt",
              "runtime/lists/list-exclude-user.txt", "runtime/lists/ipset-exclude-user.txt")


def validate(folder):
    if folder.is_symlink() or folder.is_junction() or not folder.is_dir():
        raise ValueError(f"Expected a local Portable directory: {folder}")
    if not all((folder / f).is_file() for f in REQUIRED):
        raise ValueError(f"Incomplete Portable directory: {folder}")
    if (folder / "resources/portable-data/session-v2").exists():
        raise ValueError("Close Portable normally before updating or restoring.")
    for relative in DATA_DIRS + DATA_FILES:
        item = folder / "resources" / relative
        if item.exists() and (item.is_dir() if relative in DATA_FILES else not item.is_dir()):
            raise ValueError(f"Unexpected data path type: {item}")
    for root, dirs, files in os.walk(folder, onerror=raise_error):
        for name in dirs + files:
            path = Path(root) / name
            if path.is_symlink() or path.is_junction():
                raise ValueError(f"Unexpected link: {path}")


def raise_error(error):
    raise error


def unpack(archive, expected, staging):
    with archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected.lower():
            raise ValueError("SHA-256 mismatch")
        stream.seek(0)
        with ZipFile(stream) as package:
            if len(package.filelist) > 5000 or sum(f.file_size for f in package.filelist) > 2**30:
                raise ValueError("Package exceeds size limit")
            names = set()
            for entry in package.filelist:
                name = entry.filename.replace("\\", "/").removesuffix("/")
                if name.casefold() in names:
                    raise ValueError(f"Duplicate archive path: {name}")
                names.add(name.casefold())
                parts = name.split("/")
                if any(not p or p in (".", "..") or p.endswith((" ", ".")) or
                       PureWindowsPath(p).is_reserved() or any(c in p for c in ':*?"<>|')
                       for p in parts):
                    raise ValueError(f"Invalid archive path: {name}")
                target = staging.joinpath(*parts)
                if entry.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                with package.open(entry) as source, target.open("xb") as dest:
                    shutil.copyfileobj(source, dest)
    validate(staging)


def swap(current, candidate):
    backup = current.with_name(current.name + ".previous-" + uuid.uuid4().hex[:12])
    current.rename(backup)
    try:
        candidate.rename(current)
    except BaseException:
        backup.rename(current)
        raise
    return backup


def update(current, archive, expected, *, dry_run=False):
    validate(current)
    with tempfile.TemporaryDirectory(dir=current.parent, prefix="pz-update-") as temp:
        staging = Path(temp) / "app"
        staging.mkdir()
        unpack(archive, expected, staging)
        for relative in DATA_DIRS + DATA_FILES:
            source = current / "resources" / relative
            target = staging / "resources" / relative
            if relative in DATA_DIRS and source.is_dir():
                shutil.copytree(source, target, dirs_exist_ok=True)
            elif source.is_file():
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target)
        validate(staging)
        validate(current)
        if dry_run:
            return None
        return swap(current, staging)


def rollback(current, previous):
    if (current.parent.resolve() != previous.parent.resolve() or
            not re.fullmatch(re.escape(current.name) + r"\.previous-[0-9a-f]{12}", previous.name)):
        raise ValueError("Choose a sibling backup created for this Portable folder")
    validate(current)
    validate(previous)
    return swap(current, previous)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--update", nargs=2, metavar=("ZIP", "TRUSTED_SHA256"))
    action.add_argument("--check", nargs=2, metavar=("ZIP", "TRUSTED_SHA256"),
                        help="Verify and stage the migration without switching folders")
    action.add_argument("--rollback", type=Path, metavar="PREVIOUS_FOLDER")
    args = parser.parse_args()
    folder = args.folder.absolute()
    if args.check:
        update(folder, Path(args.check[0]), args.check[1], dry_run=True)
        print("Portable migration check passed. Current folder unchanged.")
        raise SystemExit(0)
    if args.update:
        saved = update(folder, Path(args.update[0]), args.update[1])
    else:
        saved = rollback(folder, args.rollback.absolute())
    print("Previous version and data:", saved)
