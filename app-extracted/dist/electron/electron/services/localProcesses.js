"use strict";
const { promisify } = require("node:util");
const { execFile } = require("node:child_process");
const path = require("node:path");
const run = promisify(execFile);

// Several Portable copies can use the same executable name. Never act on the
// name alone, or on a process whose full executable path cannot be read.
async function localPids(executable, execute = run) {
    if (process.platform !== "win32") return [];
    const options = {windowsHide: true, timeout: 4000};
    try {
        const {stdout} = await execute("tasklist", ["/FI", `IMAGENAME eq ${path.basename(executable)}`, "/FO", "CSV", "/NH"], options);
        const candidates = new Set([...stdout.matchAll(/^"[^"]+","(\d+)"/gm)].map(match => Number(match[1])).filter(id => id > 0));
        if (!candidates.size) return [];
        const result = await execute("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
            `Get-Process -Id ${[...candidates].join(",")} -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:PZ_LOCAL_EXE } | ForEach-Object { $_.Id }`
        ], {...options, env: {...process.env, PZ_LOCAL_EXE: path.resolve(executable)}});
        return result.stdout.trim().split(/\s+/).map(Number).filter(id => candidates.has(id));
    } catch {
        return [];
    }
}
exports.localPids = localPids;
