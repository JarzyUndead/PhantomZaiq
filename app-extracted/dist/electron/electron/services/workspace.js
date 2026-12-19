"use strict";
const os = require("node:os");
const {version} = require("../../../../package.json");
const repo = "JarzyUndead/PhantomZaiq";

function newer(tag, installed) {
    if (!/^v?\d+\.\d+(\.\d+)?$/.test(tag)) throw new Error("Неизвестный формат версии");
    const parts = tag.replace(/^v/, "").split(".").map(Number);
    for (const [i, n] of installed.split(".").map(Number).entries()) {
        if ((parts[i] || 0) !== n) return (parts[i] || 0) > n;
    }
    return false;
}

async function release() {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        signal: AbortSignal.timeout(9000), redirect: "error",
        headers: {"User-Agent": `PhantomZaiq/${version}`}
    });
    if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
    const data = await res.json();
    const update = newer(data.tag_name, version);
    return {version, update, latest: data.tag_name, url: `https://github.com/${repo}/releases/latest`};
}

function diagnostics(services) {
    const status = services.processManager.currentStatus();
    const logs = services.processManager.getLogs(100).entries;
    // Exclude messages, local paths, IP addresses, remote hosts and account names.
    return {
        version, time: new Date().toISOString(), platform: os.platform(), os: os.release(),
        arch: os.arch(), adapters: Object.values(os.networkInterfaces()).filter(
            entries => entries?.some(entry => !entry.internal)
        ).length,
        engine: status.state, driver: status.driver?.serviceState,
        memoryMiB: Math.round(process.memoryUsage().rss / 1048576),
        events: logs.map(({level,stream,timestamp}) => ({level,stream,timestamp}))
    };
}

function register(ipc, services) {
    let active;
    ipc.handle("workspace:diagnostics", () => diagnostics(services));
    ipc.handle("workspace:release", () => {
        if (services.gameActive || services.store.get().gameMode) throw new Error("Отключите режим «Играю»");
        return active ??= release().finally(() => { active = null; });
    });
}
module.exports = { newer, diagnostics, register };
