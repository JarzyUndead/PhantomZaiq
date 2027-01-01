"use strict";
const os = require("node:os");
const fs = require("node:fs/promises");
const {WriteQueue} = require("./writeQueue");
const {version} = require("../../../../package.json");
const repo = "JarzyUndead/PhantomZaiq";
const firstCheck = 15000, interval = 6 * 3600000, retry = 30 * 60000;

function parts(tag) {
    if (typeof tag !== "string" || !/^v?\d{1,9}\.\d{1,9}(\.\d{1,9})?$/.test(tag))
        throw new Error("Неизвестный формат версии");
    const [major, minor, patch = 0] = tag.replace(/^v/, "").split(".").map(Number);
    return [major, minor, patch];
}
function newer(tag, installed) {
    const next = parts(tag), current = parts(installed);
    for (let i = 0; i < 3; i++)
        if (next[i] !== current[i]) return next[i] > current[i];
    return false;
}

async function release(signal) {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]), redirect: "error",
        headers: {"User-Agent": `PhantomZaiq/${version}`}
    });
    if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
    const data = await res.json();
    if (data.draft || data.prerelease) throw new Error("Нет стабильного релиза");
    const update = newer(data.tag_name, version);
    return {version, update, latest: data.tag_name, url: `https://github.com/${repo}/releases/tag/${data.tag_name}`};
}

// Keep the timer and the pending notice in the main process, even with no renderer.
class ReleaseWatcher {
    constructor({file, enabled, changed, notify, log, request = release}) {
        Object.assign(this, {file, enabled, changed, notify, log, request});
        this.writes = new WriteQueue();
        this.notice = null;
        this.state = {};
    }
    async start() {
        try {
            const data = JSON.parse(await fs.readFile(this.file, "utf8"));
            if (typeof data?.notified === "string")
                this.state = {notified: parts(data.notified).join("."), dismissed: data.dismissed === true};
        } catch (error) {
            if (error.code !== "ENOENT") this.log("Не удалось прочитать историю уведомлений об обновлениях");
        }
        this.ready = true;
        this.sync();
    }
    sync() {
        const running = !!this.ready && !this.stopped && this.enabled();
        if (running === this.running) return;
        this.running = running;
        clearTimeout(this.timer);
        if (running) this.schedule(firstCheck);
        else {
            this.background?.abort();
            this.clear();
        }
    }
    schedule(delay) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.check(), delay);
        this.timer.unref();
    }
    lookup() {
        if (this.stopped) return Promise.reject(new Error("Приложение завершает работу"));
        if (this.active && !this.controller.signal.aborted) return this.active;
        const controller = this.controller = new AbortController();
        this.active = this.request(controller.signal).finally(() => {
            if (controller === this.controller) this.active = null;
        });
        return this.active;
    }
    async check() {
        if (!this.running || !this.enabled()) return this.sync();
        const result = this.lookup();
        const current = this.background = this.controller;
        let next = interval;
        try {
            const info = await result;
            if (current.signal.aborted || !this.running || !this.enabled()) return;
            if (!info.update) return this.clear();
            const id = parts(info.latest).join(".");
            const fresh = this.state.notified !== id;
            if (!fresh && this.state.dismissed) return this.clear();
            if (this.notice?.latest !== info.latest) {
                this.clear();
                this.notice = info;
                this.changed(info);
            }
            if (fresh) {
                this.state = {notified: id, dismissed: false};
                this.save();
                this.closeNotification = this.notify(info);
            }
        } catch (error) {
            next = retry;
            if (!current.signal.aborted) this.log(`Обновления: ${error.message}`);
        } finally {
            if (current === this.background) {
                this.background = null;
                if (!current.signal.aborted && this.running) this.schedule(next);
                this.sync();
            }
        }
    }
    clear() {
        try { this.closeNotification?.(); } catch { /* The OS can dismiss a notification first. */ }
        this.closeNotification = null;
        if (this.notice) {
            this.notice = null;
            this.changed(null);
        }
    }
    dismiss(tag) {
        if (!this.notice || tag !== this.notice.latest) return;
        this.state.dismissed = true;
        this.clear();
        return this.save();
    }
    save() {
        const text = JSON.stringify(this.state);
        return this.writes.run(async () => {
            await fs.writeFile(this.file + ".tmp", text);
            await fs.rename(this.file + ".tmp", this.file);
        }).catch(() => this.log("Не удалось сохранить статус уведомления об обновлении"));
    }
    stop() {
        this.stopped = true;
        this.controller?.abort();
        this.sync();
        return this.writes.pending;
    }
}

function diagnostics(services) {
    const status = services.processManager.currentStatus();
    const logs = services.processManager.getLogs(100).entries;
    const interfaces = Object.values(os.networkInterfaces()).filter(
        entries => entries?.some(entry => !entry.internal)
    );
    const driver = status.driver ?? {};
    // Exclude messages, local paths, IP addresses, remote hosts and account names.
    return {
        version, time: new Date().toISOString(), platform: os.platform(), os: os.release(),
        arch: os.arch(), adapters: interfaces.length,
        engine: status.state, driver: driver.serviceState,
        driverServices: Array.isArray(driver.services)
            ? driver.services.map(({name, state}) => ({name, state})) : [],
        driverConflicts: Array.isArray(driver.conflicts) ? [...driver.conflicts] : [],
        stealthActive: driver.stealthActive === true,
        vpnPaused: services.vpnPaused === true, networkPaused: services.networkPaused === true,
        memoryMiB: Math.round(process.memoryUsage().rss / 1048576),
        events: logs.map(({level,stream,timestamp}) => ({level,stream,timestamp}))
    };
}

function register(ipc, services, options) {
    const updates = services.updates = new ReleaseWatcher(options || {});
    ipc.handle("workspace:diagnostics", () => diagnostics(services));
    ipc.handle("workspace:release", () => {
        if (services.gameActive || services.store.get().gameMode) throw new Error("Отключите режим «Играю»");
        return updates.lookup();
    });
    ipc.handle("workspace:notice", () => updates.notice);
    ipc.handle("workspace:dismiss", (_, tag) => updates.dismiss(tag));
}
module.exports = { newer, diagnostics, register, ReleaseWatcher, release };
