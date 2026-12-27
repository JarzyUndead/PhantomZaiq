"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TgWsProxyManager = void 0;
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = require("node:crypto");
const node_child_process_1 = require("node:child_process");
const node_net_1 = require("node:net");
const node_util_1 = require("node:util");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const { WriteQueue } = require("./writeQueue");
const { findLocalProcesses } = require("./localProcesses");
const APP_NAME = "TgWsProxy";
const PROCESS_NAME = "TgWsProxy.exe";
const DEFAULT_PORT = 1443;
const MAX_PORT_ATTEMPTS = 12;
const DEFAULTS = {
    enabled: true,
    port: DEFAULT_PORT,
    secret: "",
    linkedAt: null,
};
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function isPortOpen(host, port, timeoutMs = 600) {
    return new Promise((resolve) => {
        let settled = false;
        const socket = node_net_1.createConnection({ host, port });
        const finish = (open) => {
            if (settled)
                return;
            settled = true;
            try {
                socket.destroy();
            }
            catch {
                // ignore
            }
            resolve(open);
        };
        socket.setTimeout(timeoutMs, () => finish(false));
        socket.once("connect", () => finish(true));
        socket.once("error", () => finish(false));
    });
}
class TgWsProxyManager {
    writes = new WriteQueue();
    operations = new WriteQueue();
    closing = false;
    deps;
    exePath;
    dirPath;
    dataDir;
    configPath;
    settingsPath;
    settings;
    child = null;
    spawnedByUs = false;
    logAttached = false;
    lastError = null;
    constructor(deps) {
        this.deps = deps;
        this.dirPath = node_path_1.default.join(deps.projectRoot, "tgws");
        this.exePath = node_path_1.default.join(this.dirPath, PROCESS_NAME);
        this.dataDir = node_path_1.default.join(this.dirPath, "TgWsProxy_data");
        this.configPath = node_path_1.default.join(this.dataDir, "config.json");
        this.settingsPath = node_path_1.default.join(deps.projectRoot, "core", "tgws.json");
        this.settings = { ...DEFAULTS };
    }
    normalizeSettings(raw) {
        const value = typeof raw === "object" && raw !== null ? raw : {};
        let port = Number.isInteger(value.port) && value.port >= 1024 && value.port <= 65535 ? value.port : DEFAULT_PORT;
        let secret = typeof value.secret === "string" ? value.secret.trim().toLowerCase() : "";
        if (!/^[0-9a-f]{32}$/.test(secret))
            secret = "";
        return {
            enabled: typeof value.enabled === "boolean" ? value.enabled : DEFAULTS.enabled,
            port,
            secret,
            linkedAt: typeof value.linkedAt === "string" ? value.linkedAt : null,
        };
    }
    async load() {
        // Status polling and startup may arrive together. Generate a secret only once.
        if (!this.initialization) {
            this.initialization = this.loadOnce().catch(error => {
                this.initialization = null;
                throw error;
            });
        }
        await this.initialization;
        return { ...this.settings };
    }
    async loadOnce() {
        try {
            const raw = JSON.parse(await (0, promises_1.readFile)(this.settingsPath, "utf8"));
            this.settings = this.normalizeSettings(raw);
        }
        catch (error) {
            if (error.code !== "ENOENT") throw new Error("Не удалось прочитать настройки Telegram-прокси", {cause: error});
            this.settings = { ...DEFAULTS };
        }
        if (!this.settings.secret) {
            this.settings.secret = (0, node_crypto_1.randomBytes)(16).toString("hex");
            await this.persistSettings();
        }
    }
    persistSettings() {
        return this.writes.run(() => this.writeSettings());
    }
    async writeSettings() {
        await (0, promises_1.mkdir)(node_path_1.default.dirname(this.settingsPath), { recursive: true });
        const tempPath = `${this.settingsPath}.tmp`;
        await (0, promises_1.writeFile)(tempPath, `${JSON.stringify(this.settings, null, 2)}\n`, "utf8");
        await (0, promises_1.rename)(tempPath, this.settingsPath);
    }
    async ensureSetup() {
        await this.load();
        await (0, promises_1.mkdir)(this.dataDir, { recursive: true });
        // Portable-конфиг TgWsProxy: без окна первого запуска и без проверки обновлений.
        const config = {
            port: this.settings.port,
            host: "127.0.0.1",
            dc_ip: ["2:149.154.167.220", "4:149.154.167.220"],
            verbose: false,
            check_updates: false,
            log_max_mb: 5,
            buf_kb: 256,
            pool_size: 4,
            cfproxy: true,
            h2: true,
            cfproxy_user_domain_enabled: false,
            cfproxy_user_domain: [],
            cfproxy_worker_enabled: false,
            cfproxy_worker_domain: [],
            force_test_dc: false,
            no_secure: false,
            appearance: "auto",
            secret: this.settings.secret,
            language: "ru",
            autostart: false,
        };
        await (0, promises_1.writeFile)(this.configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
        await (0, promises_1.writeFile)(node_path_1.default.join(this.dataDir, ".first_run_done_mtproto"), "", "utf8");
        await (0, promises_1.writeFile)(node_path_1.default.join(this.dataDir, ".ipv6_warned"), "", "utf8");
    }
    getLink() {
        return `tg://proxy?server=127.0.0.1&port=${this.settings.port}&secret=dd${this.settings.secret}`;
    }
    async findPids() {
        if (this.child?.pid && this.child.exitCode === null) return [this.child.pid];
        return findLocalProcesses(this.dirPath, [PROCESS_NAME], this.deps.imagesAbsent);
    }
    async getStatus() {
        await this.load();
        const {port} = this.settings;
        const child = this.child;
        const [pids, portOpen] = await Promise.all([this.findPids(), isPortOpen("127.0.0.1", port, 400)]);
        if (port !== this.settings.port || child !== this.child) return this.getStatus();
        const running = pids.length > 0;
        let state;
        if (running)
            state = portOpen ? "running" : "starting";
        else if (portOpen)
            state = "port-busy";
        else if (this.lastError)
            state = "error";
        else
            state = "stopped";
        const statusMessage = state === "running"
            ? `Прокси работает на 127.0.0.1:${this.settings.port}`
            : state === "starting"
                ? "Прокси запускается…"
                : state === "port-busy"
                    ? `Порт ${this.settings.port} занят другим приложением`
                    : state === "error"
                        ? this.lastError
                        : "Прокси остановлен";
        return {
            state,
            running,
            portOpen,
            enabled: this.settings.enabled,
            host: "127.0.0.1",
            port: this.settings.port,
            link: this.getLink(),
            linkedAt: this.settings.linkedAt,
            exePresent: (0, node_fs_1.existsSync)(this.exePath),
            message: statusMessage,
            checkedAt: new Date().toISOString(),
        };
    }
    async emitStatus() {
        const status = await this.getStatus();
        this.deps.onStatus?.(status);
        return status;
    }
    async chooseFreePort(startPort) {
        for (let i = 0; i < MAX_PORT_ATTEMPTS; i += 1) {
            const port = startPort + i;
            if (port > 65535)
                break;
            if (!(await isPortOpen("127.0.0.1", port, 300)))
                return port;
        }
        throw new Error("Нет свободного порта для Telegram-прокси");
    }
    start() {
        return this.operations.run(() => this.startNow());
    }
    async startNow() {
        await this.load();
        if (this.closing) return this.getStatus();
        if (!(0, node_fs_1.existsSync)(this.exePath)) {
            this.lastError = "Telegram-прокси: не найден файл tgws/TgWsProxy.exe";
            this.deps.onLog("error", this.lastError);
            return await this.emitStatus();
        }
        const pids = await this.findPids();
        if (pids.length > 0) {
            // Уже запущен (например, после перезапуска PhantomZaiq) — просто используем его.
            if (!this.settings.enabled) {
                this.settings.enabled = true;
                await this.persistSettings();
            }
            return await this.emitStatus();
        }
        if (await isPortOpen("127.0.0.1", this.settings.port, 300)) {
            const freePort = await this.chooseFreePort(this.settings.port + 1);
            this.deps.onLog("warn", `Telegram-прокси: порт ${this.settings.port} занят, переключаюсь на ${freePort}`);
            this.settings.port = freePort;
        }
        if (!this.settings.enabled) {
            this.settings.enabled = true;
        }
        await this.ensureSetup();
        await this.persistSettings();
        if (this.closing) return this.getStatus();
        this.logAttached = false;
        this.lastError = null;
        const child = (0, node_child_process_1.spawn)(this.exePath, ["--portable"], {
            cwd: this.dirPath,
            windowsHide: true,
            stdio: "ignore",
            detached: false,
        });
        this.child = child;
        this.spawnedByUs = true;
        child.on("error", (error) => {
            if (this.child !== child) return;
            this.lastError = `Ошибка запуска TgWsProxy: ${error.message}`;
            this.deps.onLog("error", `Telegram-прокси: ${this.lastError}`);
            this.child = null;
            this.spawnedByUs = false;
            void this.emitStatus().catch(error => this.deps.onLog("warn", error.message));
        });
        child.on("exit", (code) => {
            if (this.child !== child) return;
            this.child = null;
            this.spawnedByUs = false;
            if (this.settings.enabled && !this.closing && !this.stopping) {
                this.lastError = `Процесс TgWsProxy неожиданно завершился (код ${code ?? "?"})`;
                this.deps.onLog("warn", `Telegram-прокси: ${this.lastError}`);
            }
            void this.emitStatus().catch(error => this.deps.onLog("warn", error.message));
        });
        // Ждём, пока порт начнёт слушаться (обычно 1-3 секунды).
        for (let i = 0; i < 20; i += 1) {
            await sleep(i === 0 ? 75 : i === 1 ? 150 : 250);
            if (this.child !== child || this.closing) break;
            if (await isPortOpen("127.0.0.1", this.settings.port, 250))
                break;
        }
        const status = await this.emitStatus();
        if (status.state === "running")
            this.deps.onLog("info", `Telegram-прокси: запущен на 127.0.0.1:${this.settings.port} (TgWsProxy 1.12.0)`);
        return status;
    }
    stop(options = {}) {
        return this.operations.run(async () => {
            this.stopping = true;
            try { return await this.stopNow(options); }
            finally { this.stopping = false; }
        });
    }
    async stopNow(options) {
        await this.load();
        if (options.persist !== false) {
            this.settings.enabled = false;
            await this.persistSettings();
        }
        const pids = await this.findPids();
        if (pids.length > 0) {
            for (const pid of pids) {
                try {
                    await execFileAsync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 4000 });
                }
                catch {
                    // процесс мог уже завершиться
                }
            }
            await sleep(200);
        }
        this.child = null;
        this.spawnedByUs = false;
        this.lastError = null;
        this.deps.onLog("info", "Telegram-прокси: остановлен");
        return await this.emitStatus();
    }
    async shutdown() {
        this.closing = true;
        await this.operations.pending;
        await this.writes.pending;
        if (this.spawnedByUs) return this.stop({persist: false});
    }
    async toggle(desired) {
        const target = typeof desired === "boolean" ? desired : !(await this.getStatus()).running;
        return target ? await this.start() : await this.stop();
    }
    async getPublicSettings() {
        await this.load();
        return {
            enabled: this.settings.enabled,
            port: this.settings.port,
            linkedAt: this.settings.linkedAt,
            link: this.getLink(),
        };
    }
    async configure(patch) {
        await this.load();
        const record = typeof patch === "object" && patch !== null ? patch : {};
        if (typeof record.enabled === "boolean")
            this.settings.enabled = record.enabled;
        let portChanged = false;
        if (typeof record.port === "number" && Number.isInteger(record.port) && record.port >= 1024 && record.port <= 65535 && record.port !== this.settings.port) {
            this.settings.port = record.port;
            portChanged = true;
        }
        await this.persistSettings();
        if (portChanged) {
            const wasRunning = (await this.findPids()).length > 0;
            if (wasRunning)
                await this.stop({ persist: false });
            await this.ensureSetup();
            if (this.settings.enabled)
                return await this.start();
            return await this.getStatus();
        }
        if (!this.settings.enabled)
            return await this.stop({ persist: false });
        const status = await this.getStatus();
        if (!status.running)
            return await this.start();
        return status;
    }
    async restart() {
        await this.load();
        const wasRunning = (await this.findPids()).length > 0;
        if (wasRunning || this.settings.enabled) {
            await this.stop({ persist: false });
        }
        this.settings.enabled = true;
        this.lastError = null;
        await this.persistSettings();
        return await this.start();
    }
    async openTelegramLink() {
        await this.load();
        let status = await this.getStatus();
        if (!status.running) {
            status = await this.start();
        }
        if (status.state !== "running") {
            throw new Error(status.message || "Не удалось запустить Telegram-прокси");
        }
        const link = this.getLink();
        await this.deps.openExternal(link);
        this.settings.linkedAt = new Date().toISOString();
        await this.persistSettings();
        this.deps.onLog("info", `Telegram-прокси: ссылка для подключения отправлена в Telegram (${link.replace(/secret=[0-9a-f]+/i, "secret=dd…")})`);
        return await this.emitStatus();
    }
    async autoStart() {
        await this.load();
        if (!this.settings.enabled)
            return await this.getStatus();
        return await this.start();
    }
}
exports.TgWsProxyManager = TgWsProxyManager;
