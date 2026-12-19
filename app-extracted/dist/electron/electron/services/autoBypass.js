"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AutoBypass = void 0;
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const node_child_process_1 = require("node:child_process");
const node_util_1 = require("node:util");
const dns = require("node:dns/promises");
const net = require("node:net");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const AUTO_LIST_RELATIVE = ["runtime", "lists", "list-auto.txt"];
const DEFAULT_OPTIONS = {
    pollIntervalMs: 2000,
    startDelayMs: 1500,
    settleMs: 1800,
    probeTimeoutMs: 4500,
    tcpProbeTimeoutMs: 2500,
    cooldownMs: 10 * 60 * 1000,
    unreachableRetryMs: 30 * 60 * 1000,
    failedRetryMs: 6 * 60 * 60 * 1000,
    maxCandidates: 8,
    maxAutoTunePerSession: 12,
    deferWhileGaming: true,
    deferRetryMs: 5 * 60 * 1000,
};
const GAMING_OR_STREAMING_PROCESSES = new Set([
    "obs64.exe", "obs32.exe", "streamlabs.exe", "streamlabs obs.exe", "twitchstudio.exe",
    "cs2.exe", "csgo.exe", "valorant-win64-shipping.exe", "valorant.exe", "league of legends.exe",
    "dota2.exe", "rustclient.exe", "gta5.exe", "gtav.exe", "rdr2.exe", "fortniteclient-win64-shipping.exe",
    "robloxplayerbeta.exe", "minecraft.windows.exe", "javaw.exe", "genshinimpact.exe", "yuanshen.exe",
    "wuthering waves.exe", "client-win64-shipping.exe", "tslgame.exe", "r5apex.exe", "r5apex_dx12.exe",
    "pubg-win64-shipping.exe", "dayz_x64.exe", "rainbowsix.exe", "rainbowsix_dx11.exe", "destiny2.exe",
    "warframe.x64.exe", "worldoftanks.exe", "tanki.exe", "overwatch.exe", "cod.exe", "modernwarfare.exe",
    "bf2042.exe", "fifa23.exe", "fc24.exe", "fc25.exe", "ea fc 25.exe", "deadbydaylight-win64-shipping.exe",
]);
/**
 * Порядок перебора стратегий при автоподборе обхода для заблокированного
 * домена. Первым идёт универсальный "auto", затем наиболее сильные пресеты.
 */
const CANDIDATE_ORDER = [
    "auto",
    "origin",
    "nimbus",
    "cascade",
    "lab",
    "stealth",
    "stealth-2",
    "stealth-4",
    "stealth-3",
    "lite-prime",
    "lite-2",
    "vector",
    "lite",
    "nova",
    "helix",
    "flux",
    "drift",
];
function sleep(ms) {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}
function parseAutoHosts(text) {
    const hosts = [];
    const seen = new Set();
    for (const rawLine of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
        let line = rawLine.trim();
        if (!line || line.startsWith("#") || line.startsWith(";") || line.startsWith("/"))
            continue;
        while (line.startsWith("!") || line.startsWith("^"))
            line = line.slice(1);
        line = line.toLowerCase();
        if (!line || line.length > 253)
            continue;
        if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(line))
            continue;
        if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(line))
            continue;
        if (seen.has(line))
            continue;
        seen.add(line);
        hosts.push(line);
    }
    return hosts;
}
function isDnsFailure(error) {
    if (typeof error !== "string")
        return false;
    return /ENOTFOUND|EAI_AGAIN|ENODATA|ERR_NAME_NOT_RESOLVED|getaddrinfo/i.test(error);
}
function connectTcp(host, port, timeoutMs) {
    return new Promise((resolve) => {
        const socket = net.connect({ host, port });
        let done = false;
        const finish = (ok) => {
            if (done)
                return;
            done = true;
            socket.destroy();
            resolve(ok);
        };
        socket.setTimeout(timeoutMs, () => finish(false));
        socket.once("connect", () => finish(true));
        socket.once("error", () => finish(false));
    });
}
/**
 * Проверяет, принимает ли хотя бы один IP домена TCP-соединение на порту 443.
 * Если IP недоступны (блокировка по IP или проблема DNS), обход DPI не поможет:
 * TLS-десинк применяется только после установки TCP-соединения.
 */
async function tcpReachable(host, port = 443, timeoutMs = 2500) {
    let addresses;
    try {
        addresses = await dns.lookup(host, { all: true, verbatim: true });
    }
    catch {
        return { reachable: false, dnsError: true, ips: [], open: [] };
    }
    const ips = [...new Set(addresses.map((row) => row.address).filter(Boolean))];
    if (ips.length === 0)
        return { reachable: false, dnsError: true, ips: [], open: [] };
    const checks = await Promise.all(ips.map(async (ip) => ({ ip, ok: await connectTcp(ip, port, timeoutMs) })));
    const open = checks.filter((row) => row.ok).map((row) => row.ip);
    return { reachable: open.length > 0, dnsError: false, ips, open };
}
class AutoBypass {
    deps;
    options;
    filePath;
    timer = null;
    known = new Set();
    initialized = false;
    queue = [];
    processing = false;
    cooldowns = new Map();
    autoTuneCount = 0;
    outcomes = new Map();
    stateFilePath;
    stateLoaded = false;
    retryTimers = new Set();
    tcpReachable;
    engineWasRunning = false;
    constructor(deps) {
        this.deps = deps;
        this.options = { ...DEFAULT_OPTIONS, ...(deps.options ?? {}) };
        this.filePath = node_path_1.default.join(deps.projectRoot, ...AUTO_LIST_RELATIVE);
        this.stateFilePath = node_path_1.default.join(deps.projectRoot, "core", "auto-bypass.json");
        this.tcpReachable = deps.tcpReachable ?? tcpReachable;
    }
    async loadState() {
        if (this.stateLoaded)
            return;
        this.stateLoaded = true;
        try {
            const raw = JSON.parse(await (0, promises_1.readFile)(this.stateFilePath, "utf8"));
            if (raw && typeof raw === "object" && raw.outcomes && typeof raw.outcomes === "object") {
                for (const [host, outcome] of Object.entries(raw.outcomes)) {
                    if (typeof host === "string" && outcome && typeof outcome === "object")
                        this.outcomes.set(host, outcome);
                }
            }
        }
        catch {
            // файла ещё нет — это нормально
        }
    }
    async saveState() {
        try {
            await (0, promises_1.mkdir)(node_path_1.default.dirname(this.stateFilePath), { recursive: true });
            const payload = { version: 1, updatedAt: new Date().toISOString(), outcomes: Object.fromEntries(this.outcomes) };
            const temp = `${this.stateFilePath}.tmp`;
            await (0, promises_1.writeFile)(temp, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
            await (0, promises_1.rename)(temp, this.stateFilePath);
        }
        catch {
            // не критично для работы автоподбора
        }
    }
    recordOutcome(host, outcome) {
        this.outcomes.set(host, outcome);
        void this.saveState();
    }
    async detectGamingOrStreaming() {
        if (process.platform !== "win32")
            return "";
        try {
            const { stdout } = await execFileAsync("tasklist", ["/FO", "CSV", "/NH"], { windowsHide: true, timeout: 4000, maxBuffer: 4 * 1024 * 1024 });
            for (const line of stdout.split(/\r?\n/)) {
                const match = line.match(/^"([^"]+)"/);
                if (!match)
                    continue;
                const name = match[1].toLowerCase();
                if (GAMING_OR_STREAMING_PROCESSES.has(name))
                    return match[1];
            }
        }
        catch {
            // не смогли проверить — не блокируем подбор
        }
        return "";
    }
    scheduleRetry(host) {
        const timer = setTimeout(() => {
            this.retryTimers.delete(timer);
            if (!this.queue.includes(host))
                this.queue.push(host);
            void this.processQueue();
        }, this.options.deferRetryMs);
        if (typeof timer.unref === "function")
            timer.unref();
        this.retryTimers.add(timer);
    }
    start() {
        if (this.timer !== null)
            return;
        void this.tick();
        this.timer = setInterval(() => {
            void this.tick();
        }, this.options.pollIntervalMs);
        if (typeof this.timer.unref === "function")
            this.timer.unref();
    }
    stop() {
        if (this.timer !== null) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }
    getState() {
        return {
            running: this.timer !== null,
            known: [...this.known],
            queued: [...this.queue],
            processing: this.processing,
            autoTuneCount: this.autoTuneCount,
            outcomes: Object.fromEntries(this.outcomes),
        };
    }
    async readHosts() {
        try {
            const text = await (0, promises_1.readFile)(this.filePath, "utf8");
            return parseAutoHosts(text);
        }
        catch {
            return null;
        }
    }
    shouldRecheck(host, now) {
        const outcome = this.outcomes.get(host);
        if (!outcome)
            return true;
        const at = Date.parse(outcome.at ?? "");
        const age = Number.isFinite(at) ? now - at : Infinity;
        if (outcome.unreachable)
            return age >= this.options.unreachableRetryMs;
        if (outcome.failed)
            return age >= this.options.failedRetryMs;
        return false;
    }
    engineRunning() {
        const pm = this.deps.processManager;
        const status = typeof pm.currentStatus === "function" ? pm.currentStatus() : null;
        return status ? status.state === "running" : pm.getStatus().then((s) => s.state === "running");
    }
    async tick() {
        if (this.deps.paused?.()) return;
        await this.loadState();
        const hosts = await this.readHosts();
        if (hosts === null)
            return;
        const running = await this.engineRunning();
        // Перепроверка выученных доменов — один раз на каждый запуск движка.
        const started = running && !this.engineWasRunning && !this.processing;
        this.engineWasRunning = running;
        if (!this.initialized) {
            this.known = new Set(hosts);
            this.initialized = true;
        }
        else {
            const nextKnown = new Set(hosts);
            for (const host of nextKnown) {
                if (this.known.has(host))
                    continue;
                this.queue.push(host);
                this.deps.onLog("info", `Авто-обход: движок обнаружил блокировку ${host} и добавил домен в авто-список`);
            }
            this.known = nextKnown;
        }
        if (started) {
            // Домены, выученные в прошлых сеансах, перепроверяем при запуске движка:
            // без записи в outcomes (например, www.instagram.com) или с давней ошибкой.
            const now = Date.now();
            let queued = 0;
            for (const host of hosts) {
                if (!this.shouldRecheck(host, now) || this.queue.includes(host))
                    continue;
                this.queue.push(host);
                queued += 1;
            }
            if (queued > 0)
                this.deps.onLog("info", `Авто-обход: при запуске движка перепроверю выученные домены (${queued})`);
        }
        // Пока движок выключен, очередь ждёт его запуска.
        if (running && this.queue.length > 0)
            void this.processQueue();
    }
    async processQueue() {
        if (this.deps.paused?.()) return;
        if (this.processing)
            return;
        this.processing = true;
        try {
            while (this.queue.length > 0) {
                if(this.deps.paused?.())break;
                const host = this.queue.shift();
                if (!host)
                    continue;
                try {
                    await this.handleHost(host);
                }
                catch (error) {
                    this.deps.onLog("warn", `Авто-обход: ошибка обработки ${host} — ${error instanceof Error ? error.message : String(error)}`);
                }
            }
        }
        finally {
            this.processing = false;
        }
    }
    async probe(host) {
        try {
            return await this.deps.healthCheck.checkSite(host, this.options.probeTimeoutMs);
        }
        catch (error) {
            return { status: "fail", error: error instanceof Error ? error.message : String(error), latencyMs: null, httpStatus: null };
        }
    }
    async handleHost(host) {
        this.deps.onLog("info", `Авто-обход: проверяю ${host} через текущую стратегию…`);
        await sleep(this.options.startDelayMs);
        const status = await this.deps.processManager.getStatus();
        if (status.state !== "running") {
            this.deps.onLog("info", `Авто-обход: движок не запущен, проверка ${host} отложена`);
            if (!this.queue.includes(host))
                this.queue.unshift(host);
            return;
        }
        const first = await this.probe(host);
        if (first.status === "ok") {
            this.recordOutcome(host, { profileId: status.profileId, profileName: status.profileName, at: new Date().toISOString(), tuned: false });
            this.deps.onLog("info", `Авто-обход: ${host} открывается через «${status.profileName ?? status.profileId ?? "текущий профиль"}»`);
            return;
        }
        if (isDnsFailure(first.error)) {
            this.deps.onLog("info", `Авто-обход: ${host} не резолвится в DNS — пропускаю`);
            return;
        }
        const reach = await this.tcpReachable(host, 443, this.options.tcpProbeTimeoutMs).catch(() => null);
        if (reach && !reach.dnsError && reach.ips?.length && !reach.reachable) {
            this.cooldowns.set(host, Date.now());
            this.recordOutcome(host, { profileId: status.profileId, profileName: status.profileName, at: new Date().toISOString(), tuned: false, unreachable: true });
            const ips = reach.ips.slice(0, 4).join(", ");
            this.deps.onLog("warn", `Авто-обход: ${host} — TCP-соединение не устанавливается (${ips}). Похоже на блокировку по IP или проблему DNS: обход DPI не поможет, нужен VPN или другой DNS. Перебор стратегий пропущен`);
            return;
        }
        if (this.options.deferWhileGaming) {
            const busyProcess = await this.detectGamingOrStreaming();
            if (busyProcess) {
                this.deps.onLog("info", `Авто-обход: ${host} — перебор стратегий отложен на ${Math.round(this.options.deferRetryMs / 60000)} мин (запущен ${busyProcess})`);
                this.scheduleRetry(host);
                return;
            }
        }
        const last = this.cooldowns.get(host);
        if (last !== undefined && Date.now() - last < this.options.cooldownMs) {
            this.deps.onLog("info", `Авто-обход: ${host} недавно проверялся, пропускаю повторный перебор`);
            return;
        }
        if (this.autoTuneCount >= this.options.maxAutoTunePerSession) {
            this.deps.onLog("warn", `Авто-обход: ${host} всё ещё недоступен, но лимит автоподбора на сессию исчерпан`);
            return;
        }
        if(!this.deps.paused?.())await this.findStrategy(host, status);
    }
    async pickCandidates(initialProfileId) {
        const profiles = await this.deps.profiles.list();
        const builtin = profiles.filter((profile) => profile.builtin);
        const byId = new Map(builtin.map((profile) => [profile.id, profile]));
        const candidates = [];
        for (const id of CANDIDATE_ORDER) {
            const profile = byId.get(id);
            if (profile && profile.id !== initialProfileId)
                candidates.push(profile);
            if (candidates.length >= this.options.maxCandidates)
                break;
        }
        return candidates;
    }
    async findStrategy(host, initial) {
        const originalId = initial.profileId;
        if (!originalId) {
            this.deps.onLog("warn", `Авто-обход: неизвестен активный профиль, не могу подобрать стратегию для ${host}`);
            return;
        }
        const candidates = await this.pickCandidates(originalId);
        if (candidates.length === 0)
            return;
        this.autoTuneCount += 1;
        this.cooldowns.set(host, Date.now());
        this.deps.onLog("warn", `Авто-обход: ${host} недоступен через «${initial.profileName ?? originalId}». Автоподбор стратегии (${candidates.length} вариантов)…`);
        let currentId = originalId;
        let solved = null;
        for (const candidate of candidates) {
            const check = await this.deps.processManager.getStatus();
            if(this.deps.paused?.())break;
            if (check.state !== "running" || check.profileId !== currentId) {
                this.deps.onLog("info", "Авто-обход: автоподбор прерван — профиль или состояние движка изменились");
                return;
            }
            try {
                await this.deps.processManager.start(candidate.id);
            }
            catch (error) {
                this.deps.onLog("warn", `Авто-обход: не удалось запустить «${candidate.name}» — ${error instanceof Error ? error.message : String(error)}`);
                continue;
            }
            currentId = candidate.id;
            this.deps.onLog("info", `Авто-обход: пробую «${candidate.name}» для ${host}…`);
            await sleep(this.options.settleMs);
            const checkAfterStart = await this.deps.processManager.getStatus();
            if (checkAfterStart.state !== "running" || checkAfterStart.profileId !== candidate.id) {
                this.deps.onLog("info", "Авто-обход: автоподбор прерван во время проверки стратегии");
                return;
            }
            const result = await this.probe(host);
            if(this.deps.paused?.())break;
            if (result.status === "ok") {
                solved = candidate;
                break;
            }
            if (isDnsFailure(result.error)) {
                this.deps.onLog("info", `Авто-обход: ${host} перестал резолвиться — прекращаю перебор`);
                break;
            }
        }
        if (solved !== null) {
            this.recordOutcome(host, { profileId: solved.id, profileName: solved.name, at: new Date().toISOString(), tuned: true });
            this.deps.onLog("info", `Авто-обход: для ${host} подобрана рабочая стратегия «${solved.name}» (${solved.id})`);
            try {
                await this.deps.onProfileSelected?.(solved.id);
            }
            catch (error) {
                this.deps.onLog("warn", `Авто-обход: не удалось сохранить выбранный профиль — ${error instanceof Error ? error.message : String(error)}`);
            }
            return;
        }
        this.recordOutcome(host, { profileId: originalId, profileName: initial.profileName, at: new Date().toISOString(), tuned: false, failed: true });
        const current = await this.deps.processManager.getStatus();
        if (currentId!==originalId && current.state === "running" && current.profileId === currentId) {
            try {
                await this.deps.processManager.start(originalId);
                this.deps.onLog("warn", `Авто-обход: не удалось открыть ${host} ни одной из стратегий, возвращён профиль «${initial.profileName ?? originalId}»`);
            }
            catch (error) {
                this.deps.onLog("error", `Авто-обход: не удалось вернуть исходный профиль — ${error instanceof Error ? error.message : String(error)}`);
            }
        }
    }
}
exports.AutoBypass = AutoBypass;
