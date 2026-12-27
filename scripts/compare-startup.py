"""Compare two local, trusted app.asar builds using the same development Electron."""
import argparse
import json
import os
import statistics
import subprocess
import tempfile
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("electron", type=Path)
    parser.add_argument("reference", type=Path, help="3.1.6 tree with build/app.asar and resources/")
    parser.add_argument("--runs", type=int, default=3, choices=range(1, 11))
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    script = root / "scripts/smoke-window.cjs"
    reference = args.reference.resolve(strict=True)
    electron = args.electron.resolve(strict=True)
    for folder in (reference, root):
        for name in ("build/app.asar", "resources/assets/PzMonitor.exe", "resources/config/targets.json"):
            if not (folder / name).is_file():
                parser.error(f"Missing: {folder / name}")
    if electron.name.lower() != "electron.exe" or reference == root:
        parser.error("Use a separate development electron.exe and a different reference tree")
    for mode in ("--tray-start", "--vector", "--mock-dns"):
        samples = {}
        for i in range(args.runs):
            for folder in ((reference, root) if i % 2 == 0 else (root, reference)):
                command = [electron, script, "--speed", "--history", mode]
                if folder == reference:
                    command.append(f"--reference={folder}")
                # The renderer can keep cache files open until Electron exits.
                # Reclaim the synthetic history and caches from the parent.
                with tempfile.TemporaryDirectory(prefix="pz-comparison-") as temp:
                    run = subprocess.run(command, cwd=root, env={**os.environ, "TEMP":temp, "TMP":temp},
                                         capture_output=True, timeout=50, encoding="utf-8", errors="replace")
                lines = [line for line in run.stdout.splitlines() if line.startswith("TIMINGS ")]
                if run.returncode or len(lines) != 1:
                    raise RuntimeError(run.stdout[-1000:] + run.stderr[-1000:])
                row = json.loads(lines[0].split(" ", 1)[1])
                print(mode, json.dumps(row), flush=True)
                samples.setdefault(row["version"], []).append(row)
        if len(samples) != 2:
            raise RuntimeError("The reference and candidate versions must differ")
        for version, rows in samples.items():
            fields = {k: statistics.median(r[k] for r in rows) for k, v in rows[0].items()
                      if type(v) is int and all(r[k] is not None for r in rows)}
            print(mode, "median", version, json.dumps(fields), flush=True)


if __name__ == "__main__":
    main()
