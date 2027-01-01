"use strict";
const { protectVoice } = require("./voice");
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProcessManager = void 0;
const node_child_process_1 = require("node:child_process");
const node_fs_1 = require("node:fs");
const node_path_1 = __importDefault(require("node:path"));
const node_util_1 = require("node:util");
const serviceRouting_1 = require("./serviceRouting");
const { findLocalProcesses } = require("./localProcesses");
const { writeSiteLists } = require("./adaptiveRules");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const LOG_LIMIT = 2000;
const LOG_CHARS = 1024 * 1024;
const STOP_TIMEOUT_MS = 3000;
const ENGINE_IMAGES = ["zaiq-engine.exe", "zaiq-engine-stealth.exe"];
const ENGINE_LABEL = "сетевой движок";
const DRIVER_LABEL = "драйвер перехвата";
const NORMAL_ENGINE = "zaiq-engine.exe";
const STEALTH_ENGINE = "zaiq-engine-stealth.exe";
// Службы WinDivert: обычная и скрытая (переименованная сборка NetFltr01).
const DRIVER_SERVICES = ["WinDivert", "NetFltr01"];
const MASK_RULES = [
    [/zaiq-engine-stealth(?:\.exe)?/gi, ENGINE_LABEL],
    [/zaiq-engine\.exe/gi, ENGINE_LABEL],
    [/winws2?(?:\.exe)?/gi, ENGINE_LABEL],
    [/netfltr01(?:64)?\.(?:dll|sys)/gi, DRIVER_LABEL],
    [/netfltr01/gi, DRIVER_LABEL],
    [/windivert(?:64)?\.(?:dll|sys)/gi, DRIVER_LABEL],
    [/windivert/gi, DRIVER_LABEL],
];
function sanitizeLogMessage(message) {
    return MASK_RULES.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), message);
}
const LIST_ARG_PATTERN = /^--(?:hostlist|hostlist-auto|hostlist-exclude|ipset|ipset-exclude)=(.+)$/;
/** Файлы списков, которые движок не сможет зарегистрировать (нет файла или он пустой). */
function findBrokenListFiles(args) {
    const broken = new Set();
    const checked = new Set();
    for (const arg of args) {
        const file = LIST_ARG_PATTERN.exec(arg)?.[1];
        if (!file || checked.has(file))
            continue;
        checked.add(file);
        try {
            const stat = (0, node_fs_1.statSync)(file);
            if (!stat.isFile() || stat.size === 0)
                broken.add(node_path_1.default.basename(file));
        }
        catch {
            broken.add(node_path_1.default.basename(file));
        }
    }
    return [...broken];
}
function asExecError(error) {
    if (typeof error === "object" && error !== null)
        return error;
    return { message: String(error) };
}
async function queryService(name) {
    try {
        const { stdout } = await execFileAsync("sc", ["query", name], { windowsHide: true, timeout: 4000 });
        return { found: true, running: /RUNNING/i.test(stdout) };
    }
    catch {
        return { found: false, running: false };
    }
}
class ProcessManager {
    projectRoot;
    engineDir;
    binDir;
    executable;
    profiles;
    onStatus;
    onLog;
    prepare;
    state = "stopped";
    child = null;
    presetId = null;
    presetName = null;
    profileId = null;
    profileName = null;
    startedAt = null;
    lastExitCode = null;
    lastError = null;
    duplicatePids = [];
    driver = { filePresent: false, serviceState: "unknown" };
    logs = [];
    logChars = 0;
    logSequence = 0;
    stdoutBuffer = "";
    stderrBuffer = "";
    holdCleanup = false;
    startTask = null;
    stopTask = null;
    closing = false;
    revision = 0;
    constructor(options) {
        this.projectRoot = options.projectRoot;
        this.engineDir = node_path_1.default.join(this.projectRoot, "runtime");
        this.binDir = node_path_1.default.join(this.engineDir, "bin");
        this.executable = node_path_1.default.join(this.binDir, "zaiq-engine.exe");
        this.profiles = options.profiles;
        this.onStatus = options.onStatus;
        this.onLog = options.onLog;
        this.prepare = options.prepare ?? null;
        this.getSettings = options.getSettings ?? null;
        this.getDisabledCategories = options.getDisabledCategories ?? null;
        this.getAutoRules = options.getAutoRules;
        this.getAutoRuleHosts = options.getAutoRuleHosts ?? null;
        this.imagesAbsent = options.imagesAbsent;
        this.onBeforeStart = options.onBeforeStart ?? null;
        this.onAfterStop = options.onAfterStop ?? null;
        this.stealthActive = false;
        void this.refreshDriver();
    }
    emitStatus() {
        this.onStatus(this.snapshot());
    }
    /** Не выполнять очистку после остановки (например, на время автоподбора). */
    setHoldCleanup(hold) {
        this.holdCleanup = hold;
    }
    async runBeforeStart(signal) {
        if (!this.onBeforeStart)
            return;
        try {
            await this.onBeforeStart(signal);
        }
        catch (error) {
            this.appendLog("warn", "system", `Не удалось выполнить подготовку перед запуском: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    async runAfterStop(restarting = false) {
        if (!this.child && this.clearSiteLists) {
            this.clearSiteLists();
            this.clearSiteLists = undefined;
        }
        if (this.holdCleanup || !this.onAfterStop)
            return;
        try {
            await this.onAfterStop(restarting);
        }
        catch (error) {
            this.appendLog("warn", "system", `Не удалось выполнить очистку после остановки: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    hasProcess() {
        return this.child !== null;
    }
    getProfileId() {
        return this.profileId;
    }
    getLogs(limit = 300) {
        const safeLimit = Math.max(1, Math.min(limit, LOG_LIMIT));
        return {
            entries: this.logs.slice(-safeLimit).map((entry) => ({ ...entry })),
            total: this.logs.length,
        };
    }
    clearLogs() {
        this.logs = [];
        this.logChars = 0;
    }
    /** Публичная запись служебного сообщения в общий буфер логов. */
    log(level, message) {
        this.appendLog(level, "system", message);
    }
    currentStatus() {
        return this.snapshot();
    }
    async getStatus(waitForDriver = true) {
        // The dashboard only needs the engine state and local files. The
        // diagnostics screen can explicitly wait for a fresh service query.
        if (waitForDriver) await this.refreshDriver();
        return this.snapshot();
    }
    async start(profileId, trial) {
        if (this.child && this.getSettings?.()?.gameMode)
            throw new Error("Перезапуск заблокирован режимом «Играю»");
        if (this.closing || this.startTask || this.stopTask || this.state === "starting" || this.state === "stopping") {
            throw new Error("Процесс находится в переходном состоянии, повторите попытку");
        }
        this.revision++;
        this.startController = new AbortController();
        const {signal} = this.startController;
        this.startTask = Promise.resolve().then(() => this.startNow(profileId, signal, trial));
        try {
            return await this.startTask;
        } catch (error) {
            if (!this.child && !signal.aborted) {
                this.lastError = sanitizeLogMessage(error.message || String(error));
                this.setState("error");
                await this.runAfterStop();
            }
            throw error;
        } finally {
            this.startTask = null;
            this.startController = null;
        }
    }
    async startNow(profileId, signal, trial) {
        // Validate a temporary combination before interrupting the working engine.
        const autoChoices = trial?.choices ?? this.getAutoRules?.();
        const plan = await this.profiles.resolve(profileId, profileId === "auto" ? {
            disabled:this.getDisabledCategories?.() ?? [],
            choices:autoChoices, trial:trial?.scope,
            hostsByScope: trial?.hostsByScope ?? this.getAutoRuleHosts?.(autoChoices, trial?.scope),
        } : undefined);
        const args = this.buildArgs(plan.args);
        // Leave space for the executable, quotes, separators and trailing NUL.
        if (process.platform === "win32" && args.reduce((n,a) => n + a.length + 3, this.executable.length + 24) > 32767)
            throw Error("Слишком длинная команда для Windows. Выберите более короткий путь к приложению.");
        // Останавливаем предыдущий экземпляр, чтобы не было дублей.
        if (signal.aborted) return this.snapshot();
        if (this.child)
            await this.stopNow(true);
        if (signal.aborted) return this.snapshot();
        this.lastError = null;
        this.setState("starting");
        const stealth = !!(this.getSettings?.()?.stealthDriver);
        const executablePath = node_path_1.default.join(this.binDir, stealth ? STEALTH_ENGINE : NORMAL_ENGINE);
        if (!(0, node_fs_1.existsSync)(executablePath)) {
            this.lastError = stealth
                ? "Не найден скрытый модуль сетевого движка. Переустановите PhantomZaiq."
                : "Не найден модуль сетевого движка. Проверьте установку PhantomZaiq.";
            this.setState("error");
            this.appendLog("error", "system", this.lastError);
            await this.runAfterStop();
            return this.snapshot();
        }
        this.stealthActive = stealth;
        if (!this.holdCleanup) {
            const leftovers = await this.findEnginePids();
            if (signal.aborted) return this.snapshot();
            this.duplicatePids = leftovers;
            for (const pid of leftovers) {
                this.appendLog("warn", "system", `${ENGINE_LABEL} уже запущен (PID ${pid}), останавливаю`);
                await this.killPid(pid);
            }
            if (leftovers.length > 0)
                this.duplicatePids = [];
        }
        else {
            this.duplicatePids = [];
        }
        let repairedLists = [];
        try {
            repairedLists = this.prepare?.() ?? [];
        }
        catch (error) {
            this.appendLog("warn", "system", `Не удалось подготовить файлы списков: ${error instanceof Error ? error.message : String(error)}`);
        }
        for (const name of repairedLists) {
            this.appendLog("warn", "system", `Пользовательский список ${name} был пустым — добавлена заглушка`);
        }
        if (plan.siteHosts?.length) this.clearSiteLists = writeSiteLists(this.projectRoot, plan.siteHosts);
        const broken = findBrokenListFiles(args);
        if (broken.length > 0) {
            this.lastError = `Отсутствуют или пусты файлы списков: ${broken.join(", ")}. Восстановите папку runtime\\lists или переустановите PhantomZaiq.`;
            this.setState("error");
            this.appendLog("error", "system", this.lastError);
            await this.runAfterStop();
            return this.snapshot();
        }
        if (signal.aborted) return this.snapshot();
        await this.runBeforeStart(signal);
        if (signal.aborted) return this.snapshot();
        // Never launch with a stale driver service from a previous crash or
        // the other driver build (WinDivert vs NetFltr01).
        if (!this.holdCleanup)
            await this.stopWinDivertService();
        if (signal.aborted) return this.snapshot();
        this.appendLog("info", "system", `Запуск: ${plan.profile.name} (${plan.preset.id}), аргументов: ${args.length}${stealth ? " (скрытый драйвер)" : ""}`);
        this.presetId = plan.preset.id;
        this.presetName = plan.preset.name;
        this.profileId = plan.profile.id;
        this.profileName = plan.profile.name;
        this.autoRules = plan.labels;
        this.lastError = null;
        const child = (0, node_child_process_1.spawn)(executablePath, args, {
            cwd: this.binDir,
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
        });
        this.child = child;
        this.attachStreams(child);
        const launched = new Promise(resolve => {
            child.once("spawn", () => resolve(true));
            child.once("error", () => resolve(false));
        });
        child.on("error", (error) => {
            if (this.child !== child) return;
            const errno = error;
            const message = errno.code === "EACCES"
                ? "Недостаточно прав для запуска сетевого движка. Перезапустите PhantomZaiq от имени администратора."
                : sanitizeLogMessage(error.message);
            this.lastError = message;
            this.appendLog("error", "system", `Ошибка запуска сетевого движка: ${message}`);
            // A failed spawn does not emit exit. A failed kill can leave a live child.
            if (child.pid === undefined) {
                this.child = null;
                this.startedAt = null;
                this.setState("error");
            }
        });
        child.on("exit", (code, signal) => {
            if (this.child !== child) return;
            this.flushStreams();
            this.lastExitCode = code;
            const wasStopping = this.state === "stopping";
            this.child = null;
            this.startedAt = null;
            if (wasStopping) {
                this.appendLog("info", "system", "Процесс остановлен");
                this.setState("stopped");
                return;
            }
            if (code === 0) {
                this.appendLog("warn", "system", `${ENGINE_LABEL} завершился (код 0)`);
                this.setState("stopped");
                void this.runAfterStop();
                return;
            }
            const reason = signal ? `сигнал ${signal}` : `код ${code ?? "неизвестен"}`;
            this.lastError = `${ENGINE_LABEL} неожиданно завершился: ${reason}`;
            this.appendLog("error", "system", this.lastError);
            this.setState("error");
            void this.runAfterStop();
        });
        if (!await launched) {
            await this.runAfterStop();
            await this.stopWinDivertService();
            return this.snapshot();
        }
        if (this.child !== child || signal.aborted) return this.snapshot();
        this.startedAt = Date.now();
        this.setState("running");
        if (!this.holdCleanup)
            void this.refreshDriver();
        return this.snapshot();
    }
    stop() {
        if (this.stopTask) return this.stopTask;
        this.revision++;
        this.startController?.abort();
        this.stopTask = Promise.resolve(this.startTask)
            .catch(() => {})
            .then(() => this.stopNow())
            .finally(() => { this.stopTask = null; });
        return this.stopTask;
    }
    shutdown() {
        this.closing = true;
        this.setHoldCleanup(false);
        return this.stop();
    }
    async stopNow(restarting = false) {
        const child = this.child;
        if (!child) {
            this.startedAt = null;
            this.lastError = null;
            this.setState("stopped");
            await this.runAfterStop();
            return this.snapshot();
        }
        this.setState("stopping");
        const exited = this.waitForExit(child);
        try {
            child.kill();
        }
        catch (error) {
            this.appendLog("warn", "system", `Не удалось мягко остановить ${ENGINE_LABEL}: ${asExecError(error).message ?? "неизвестно"}`);
        }
        const finished = await this.raceWithTimeout(exited, STOP_TIMEOUT_MS);
        if (!finished && child.pid !== undefined) {
            this.appendLog("warn", "system", `${ENGINE_LABEL} не завершился за ${STOP_TIMEOUT_MS} мс, принудительная остановка`);
            await this.killPid(child.pid);
            if (!await this.raceWithTimeout(exited, STOP_TIMEOUT_MS) && this.child === child) {
                this.lastError = "Не удалось остановить сетевой движок";
                this.setState("error");
                throw new Error(this.lastError);
            }
        }
        if (this.child === child)
            this.child = null;
        this.startedAt = null;
        this.lastError = null;
        await this.stopWinDivertService();
        this.setState("stopped");
        await this.runAfterStop(restarting);
        return this.snapshot();
    }
    /** Останавливает службы драйвера (WinDivert / NetFltr01), чтобы файлы драйвера не оставались занятыми. */
    async stopWinDivertService() {
        if (process.platform !== "win32")
            return;
        for (const name of DRIVER_SERVICES) {
            try {
                await execFileAsync("sc", ["stop", name], { windowsHide: true, timeout: 4000 });
            }
            catch {
                // служба уже остановлена или не зарегистрирована
            }
        }
    }
    /**
     * Аварийная очистка: останавливает процесс сетевого движка
     * и пытается остановить службу драйвера перехвата.
     */
    async cleanup() {
        const actions = [];
        await this.stop();
        actions.push("Текущий процесс остановлен");
        const pids = await this.findEnginePids();
        const killedPids = [];
        for (const pid of pids) {
            if (await this.killPid(pid)) {
                killedPids.push(pid);
                actions.push(`Удалён зависший процесс сетевого движка (PID ${pid})`);
            }
        }
        let serviceFound = false;
        let serviceStopped = false;
        for (const name of DRIVER_SERVICES) {
            const before = await queryService(name);
            if (!before.found)
                continue;
            serviceFound = true;
            actions.push(`${DRIVER_LABEL} найден (${name})`);
            if (before.running) {
                await this.stopService(name, actions, DRIVER_LABEL);
            }
            else {
                actions.push(`Служба ${DRIVER_LABEL} уже остановлена`);
            }
            const after = await queryService(name);
            if (before.running && !after.running)
                serviceStopped = true;
        }
        if (!serviceFound)
            actions.push(`Служба ${DRIVER_LABEL} не зарегистрирована`);
        await this.refreshDriver();
        return {
            killedPids,
            serviceFound,
            serviceStopped,
            actions,
            status: this.snapshot(),
        };
    }
    async stopService(name, actions, label) {
        try {
            await execFileAsync("sc", ["stop", name], { windowsHide: true });
            actions.push(`Служба ${label} остановлена`);
        }
        catch (error) {
            actions.push(`Не удалось остановить службу ${label}: ${asExecError(error).message ?? "неизвестно"}`);
        }
    }
    buildArgs(args) {
        const disabled = this.getDisabledCategories?.() ?? [];
        const enabled = (0, serviceRouting_1.filterDisabledStrategyBlocks)(args, disabled);
        return protectVoice(enabled).map((arg) => this.absolutize((0, serviceRouting_1.rewriteActiveListArg)(arg)));
    }
    /** Преобразует относительные пути runtime/... в абсолютные (cwd = runtime/bin). */
    absolutize(arg) {
        return arg.replace(/(^|[=@,])(runtime[\\/][^:,]*)/g, (_match, prefix, relative) => `${prefix}${node_path_1.default.join(this.projectRoot, relative)}`);
    }
    attachStreams(child) {
        child.stdout?.setEncoding("utf8");
        child.stderr?.setEncoding("utf8");
        child.stdout?.on("data", (chunk) => {
            if (this.child !== child) return;
            this.stdoutBuffer = this.consumeLines(this.stdoutBuffer + chunk, "stdout", "info");
        });
        child.stderr?.on("data", (chunk) => {
            if (this.child !== child) return;
            this.stderrBuffer = this.consumeLines(this.stderrBuffer + chunk, "stderr", "error");
        });
    }
    consumeLines(buffer, stream, level) {
        const lines = buffer.split(/\r?\n/);
        const rest = lines.pop() ?? "";
        for (const line of lines) {
            const message = line.trim();
            if (message)
                this.appendLog(level, stream, message);
        }
        // A subprocess can write an arbitrarily long line without a newline.
        return rest.length > 8192 ? Buffer.from(rest.slice(0, 8191)).toString() + "…" : rest;
    }
    flushStreams() {
        if (this.stdoutBuffer.trim()) {
            this.appendLog("info", "stdout", this.stdoutBuffer.trim());
        }
        if (this.stderrBuffer.trim()) {
            this.appendLog("error", "stderr", this.stderrBuffer.trim());
        }
        this.stdoutBuffer = "";
        this.stderrBuffer = "";
    }
    appendLog(level, stream, message) {
        this.logSequence += 1;
        const text=sanitizeLogMessage(message);
        const entry = {
            id: this.logSequence,
            timestamp: new Date().toISOString(),
            level,
            stream,
            message: text.length>8192 ? Buffer.from(text.slice(0,8191)).toString()+"…" : text,
        };
        this.logs.push(entry);
        this.logChars+=entry.message.length;
        while(this.logs.length>LOG_LIMIT||this.logChars>LOG_CHARS)
            this.logChars-=this.logs.shift().message.length;
        this.onLog({ ...entry });
    }
    snapshot() {
        return {
            state: this.state,
            pid: pidOfCurrent(this.child),
            presetId: this.presetId,
            presetName: this.presetName,
            profileId: this.profileId,
            profileName: this.profileName,
            autoRules: this.state === "running" && this.autoRules ? {...this.autoRules} : undefined,
            startedAt: this.startedAt === null ? null : new Date(this.startedAt).toISOString(),
            uptimeMs: this.startedAt === null ? 0 : Math.max(0, Date.now() - this.startedAt),
            lastExitCode: this.lastExitCode,
            error: this.lastError,
            driver: { ...this.driver },
            duplicatePids: [...this.duplicatePids],
        };
    }
    setState(state) {
        if (this.state === state)
            return;
        this.state = state;
        this.driverQuery = undefined;
        this.onStatus(this.snapshot());
    }
    refreshDriver() {
        if (this.driverQuery) return this.driverQuery;
        const hasOriginal = (0, node_fs_1.existsSync)(node_path_1.default.join(this.binDir, "WinDivert64.sys"))
            && (0, node_fs_1.existsSync)(node_path_1.default.join(this.binDir, "WinDivert.dll"));
        const stealthAvailable = (0, node_fs_1.existsSync)(node_path_1.default.join(this.binDir, "NetFltr0164.sys"))
            && (0, node_fs_1.existsSync)(node_path_1.default.join(this.binDir, "NetFltr01.dll"))
            && (0, node_fs_1.existsSync)(node_path_1.default.join(this.binDir, STEALTH_ENGINE));
        const filePresent = hasOriginal || stealthAvailable;
        const previous = this.driver;
        this.driver = {...previous, filePresent, stealthAvailable};
        const query = Promise.all(DRIVER_SERVICES.map(queryService)).then(rows => {
            if (this.driverQuery !== query) return;
            const serviceState = rows.some(row => row.running) ? "running"
                : rows.some(row => row.found) ? "stopped" : "absent";
            const services = rows.map((row, index) => ({
                name: DRIVER_SERVICES[index] ?? String(index),
                state: row.running ? "running" : row.found ? "stopped" : "absent",
            }));
            const conflicts = [];
            const running = rows.map(row => row.running === true);
            if (running.every(Boolean)) conflicts.push("both_drivers_running");
            if (this.state !== "running" && running.some(Boolean)) conflicts.push("foreign_driver_running");
            if (this.state === "running" && this.stealthActive && running[0]) conflicts.push("windivert_while_stealth");
            if (this.state === "running" && !this.stealthActive && running[1]) conflicts.push("stealth_while_original");
            this.driver = { filePresent, serviceState, stealthAvailable, stealthActive: this.stealthActive === true, services, conflicts };
            if (filePresent !== previous.filePresent || serviceState !== previous.serviceState ||
                stealthAvailable !== previous.stealthAvailable ||
                JSON.stringify(services) !== JSON.stringify(previous.services) ||
                JSON.stringify(conflicts) !== JSON.stringify(previous.conflicts)) this.onStatus(this.snapshot());
        }).finally(() => {
            if (this.driverQuery === query) this.driverQuery = undefined;
        });
        this.driverQuery = query;
        return query;
    }
    async findEnginePids() {
        return findLocalProcesses(this.binDir, ENGINE_IMAGES, this.imagesAbsent);
    }
    async killPid(pid) {
        if (process.platform !== "win32" || pid <= 0)
            return false;
        try {
            await execFileAsync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 4000 });
            return true;
        }
        catch {
            return false;
        }
    }
    waitForExit(child) {
        if (child.exitCode !== null)
            return Promise.resolve();
        return new Promise((resolve) => {
            child.once("exit", () => resolve());
        });
    }
    async raceWithTimeout(promise, timeoutMs) {
        let timer = null;
        const timeout = new Promise((resolve) => {
            timer = setTimeout(() => resolve(false), timeoutMs);
            timer.unref();
        });
        const result = await Promise.race([promise.then(() => true), timeout]);
        if (timer)
            clearTimeout(timer);
        return result;
    }
}
exports.ProcessManager = ProcessManager;
function pidOfCurrent(child) {
    if (child === null)
        return null;
    const pid = child.pid;
    return typeof pid === "number" && pid > 0 ? pid : null;
}
