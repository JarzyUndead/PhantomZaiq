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
const dohResolver = require("./dohResolver");
const dns = require("node:dns/promises");
const net = require("node:net");
const {baseFor, compatible, isDomain, MAX_RULES, RULE_TTL, scopeFor} = require("./adaptiveRules");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const AUTO_LIST_RELATIVE = ["runtime", "lists", "list-auto.txt"];
const DEFAULT_OPTIONS = {
    pollIntervalMs: 1000,
    startDelayMs: 250,
    settleMs: 700,
    probeTimeoutMs: 4500,
    tcpProbeTimeoutMs: 2500,
    cooldownMs: 10 * 60 * 1000,
    confirmMs: 350,
    tuneWindowMs: 60 * 60 * 1000,
    unreachableRetryMs: 30 * 60 * 1000,
    failedRetryMs: 6 * 60 * 60 * 1000,
    successRetryMs: 24 * 60 * 60 * 1000,
    dnsFixWaitMs: 400,
    maxCandidates: 3,
    maxAutoTunePerSession: 6,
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
function isIpv4(value) {
    return typeof value === "string" && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(value);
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
async function reachableFromIps(ips, timeoutMs) {
    const checks = await Promise.all(ips.map(async (ip) => ({ ip, ok: await connectTcp(ip, 443, timeoutMs) })));
    return checks.filter((row) => row.ok).map((row) => row.ip);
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
    windowStart = Date.now();
    rules = new Map();
    pendingChecks = new Map();
    reportAttempts = new Map();
    restoreRevision = null;
    tried = new Map();
    outcomes = new Map();
    services = new Map();
    lastSolvedProfileId = null;
    stateFilePath;
    stateLoaded = false;
    stopped = false;
    pendingSave = Promise.resolve();
    retryTimers = new Set();
    retryHosts = new Set();
    tcpReachable;
    checkIps;
    resolveDoh;
    tuning = false;
    engineWasRunning = false;
    constructor(deps) {
        this.deps = deps;
        this.options = { ...DEFAULT_OPTIONS, ...(deps.options ?? {}) };
        this.filePath = node_path_1.default.join(deps.projectRoot, ...AUTO_LIST_RELATIVE);
        this.stateFilePath = node_path_1.default.join(deps.projectRoot, "core", "auto-bypass.json");
        this.tcpReachable = deps.tcpReachable ?? tcpReachable;
        this.checkIps = deps.checkIps ?? reachableFromIps;
        this.resolveDoh = deps.resolveDoh ?? ((host, timeoutMs) => dohResolver.resolveViaDoh(host, timeoutMs));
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
            if (raw && typeof raw === "object" && raw.services && typeof raw.services === "object") {
                for (const [category, solved] of Object.entries(raw.services)) {
                    if (typeof category === "string" && solved && typeof solved === "object" && typeof solved.profileId === "string")
                        this.services.set(category, solved);
                }
            }
            if (raw && typeof raw === "object" && typeof raw.lastSolvedProfileId === "string")
                this.lastSolvedProfileId = raw.lastSolvedProfileId;
            if (raw?.rules && typeof raw.rules === "object") {
                for (const [scope, row] of Object.entries(raw.rules)) {
                    if (this.rules.size >= MAX_RULES) break;
                    if (!/^[a-z0-9-]{1,48}$/.test(scope) && !(scope.startsWith("site:") && isDomain(scope.slice(5)))) continue;
                    const age = Date.now() - Date.parse(row?.at);
                    if (age >= 0 && age < RULE_TTL && typeof row.profileId === "string" && compatible(row.profileId))
                        this.rules.set(scope, {profileId:row.profileId, at:row.at});
                }
                if ([...this.rules.keys()].some(scope => scope.startsWith("site:"))) {
                    const hosts = new Set(await this.readHosts());
                    for (const scope of this.rules.keys())
                        if (scope.startsWith("site:") && !hosts.has(scope.slice(5))) this.rules.delete(scope);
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
            const payload = {
                version: 1,
                updatedAt: new Date().toISOString(),
                outcomes: Object.fromEntries(this.outcomes),
                services: Object.fromEntries(this.services),
                rules: Object.fromEntries(this.rules),
                lastSolvedProfileId: this.lastSolvedProfileId,
            };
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
        if (this.saveQueued) return;
        this.saveQueued = true;
        this.pendingSave = this.pendingSave.then(() => {
            this.saveQueued = false;
            return this.saveState();
        });
    }
    isTuning() {
        return this.tuning;
    }
    isProcessing() {
        return this.processing;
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
    scheduleRetry(host, fromReport = false) {
        if (this.stopped || this.retryHosts.has(host)) return;
        const revision = this.deps.processManager.revision;
        this.retryHosts.add(host);
        const timer = setTimeout(() => {
            this.retryTimers.delete(timer);
            this.retryHosts.delete(host);
            if (this.stopped || this.deps.processManager.revision !== revision) return;
            if (fromReport) this.pendingChecks.set(scopeFor(host, this.deps.categoryForHost?.(host)), host);
            else if (!this.queue.includes(host))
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
        this.stopped = false;
        void this.tick();
        this.timer = setInterval(() => {
            void this.tick();
        }, this.options.pollIntervalMs);
        if (typeof this.timer.unref === "function")
            this.timer.unref();
    }
    stop() {
        this.stopped = true;
        for (const timer of this.retryTimers) clearTimeout(timer);
        this.retryTimers.clear();
        this.retryHosts.clear();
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
            tuning: this.tuning,
            autoTuneCount: this.autoTuneCount,
            outcomes: Object.fromEntries(this.outcomes),
        };
    }
    async readHosts() {
        try {
            // Still read every tick: Windows can defer timestamp updates while a writer is open.
            const bytes = await promises_1.readFile(this.filePath);
            if (this.hostCache?.bytes.equals(bytes)) return this.hostCache.hosts;
            const hosts = parseAutoHosts(bytes.toString("utf8"));
            this.hostCache = bytes.length <= 1024 * 1024 ? {bytes, hosts} : undefined;
            return hosts;
        }
        catch {
            this.hostCache = undefined;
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
        return age >= this.options.successRetryMs;
    }
    engineRunning() {
        const pm = this.deps.processManager;
        const status = typeof pm.currentStatus === "function" ? pm.currentStatus() : null;
        return status ? status.state === "running" : pm.getStatus().then((s) => s.state === "running");
    }
    async tick() {
        if (this.ticking) return;
        this.ticking = true;
        try { await this.poll(); }
        finally { this.ticking = false; }
    }
    async poll() {
        // A temporary restart must not clear the other service's pending check.
        if (this.stopped || this.tuning || this.deps.paused?.()) return;
        await this.loadState();
        if (this.restoreRevision !== null && !this.processing) await this.restoreRules(this.restoreRevision);
        const running = await this.engineRunning();
        if (this.deps.loadTargets && !running) {
            this.pendingChecks.clear();
            this.engineWasRunning = false;
            return;
        }
        const allHosts = await this.readHosts();
        if (allHosts === null) {
            if (running && this.pendingChecks.size) void this.processQueue();
            return;
        }
        const hosts = this.deps.filterHosts ? this.deps.filterHosts(allHosts) : allHosts;
        // Перепроверка выученных доменов — один раз на каждый запуск движка.
        const started = running && !this.engineWasRunning && !this.processing;
        this.engineWasRunning = running;
        if (!this.initialized) {
            this.known = new Set(hosts);
            this.initialized = true;
        }
        else if (hosts !== this.previousHosts) {
            const nextKnown = new Set(hosts);
            for (const host of nextKnown) {
                if (this.known.has(host))
                    continue;
                this.queue.push(host);
                this.deps.onLog("info", `Авто-обход: движок обнаружил блокировку ${host} и добавил домен в авто-список`);
            }
            this.known = nextKnown;
            for (const key of this.rules.keys())
                if (key.startsWith("site:") && !this.known.has(key.slice(5))) this.rules.delete(key);
        }
        // A category change can produce a different filtered list even for identical bytes.
        this.previousHosts = this.hostCache ? hosts : undefined;
        if (started) {
            // Домены, выученные в прошлых сеансах, перепроверяем при запуске движка:
            // без записи в outcomes (например, www.instagram.com) или с давней ошибкой.
            const now = Date.now();
            const pending = new Set(this.queue);
            let queued = 0;
            for (const host of hosts) {
                if (!this.shouldRecheck(host, now) || pending.has(host))
                    continue;
                this.queue.push(host);
                pending.add(host);
                queued += 1;
            }
            if (queued > 0)
                this.deps.onLog("info", `Авто-обход: при запуске движка перепроверю выученные домены (${queued})`);
        }
        // Пока движок выключен, очередь ждёт его запуска.
        if (running && (this.queue.length > 0 || this.pendingChecks.size) && !this.processing)
            void this.processQueue();
    }
    async processQueue() {
        if (this.stopped || this.deps.paused?.()) return;
        if (this.processing)
            return;
        this.processing = true;
        try {
            while (this.queue.length > 0 || this.pendingChecks.size) {
                if(this.stopped || this.deps.paused?.())break;
                const pending = this.pendingChecks.entries().next().value;
                const host = pending ? pending[1] : this.queue.shift();
                if (pending) this.pendingChecks.delete(pending[0]);
                if (!host || (this.deps.filterHosts && !this.deps.filterHosts([host]).length))
                    continue;
                try {
                    if (await this.handleHost(host, !!pending) === "deferred") break;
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
            return await this.deps.healthCheck.checkSite(host, this.options.probeTimeoutMs, {fresh:true});
        }
        catch (error) {
            return { status: "fail", error: error instanceof Error ? error.message : String(error), latencyMs: null, httpStatus: null };
        }
    }
    async excluded(host) {
        const folder = node_path_1.default.dirname(this.filePath);
        for (const name of ["list-exclude-user.txt", "list-exclude.txt"]) {
            try {
                const text = await promises_1.readFile(node_path_1.default.join(folder,name),"utf8");
                for (const line of text.split(/\r?\n/)) {
                    const item = line.trim().toLowerCase().replace(/^\*\./,"");
                    if (item === `^${host}` || item === host || (isDomain(item) && host.endsWith(`.${item}`))) return true;
                }
            } catch (error) {
                if (error.code !== "ENOENT") throw error;
            }
        }
        return false;
    }
    async tryDnsFix(host, status, reach) {
        const dnsBypass = this.deps.dnsBypass;
        const pm = this.deps.processManager;
        const revision = pm.revision;
        const active = () => !this.stopped && !this.deps.paused?.() && pm.revision === revision &&
            this.deps.dnsBypassEnabled?.() !== false && (!pm.currentStatus || pm.currentStatus().state === "running");
        if (!dnsBypass || !active()) return null;
        try {
            if (dnsBypass.getHostAddress?.(host))
                return null;
            const dohIps = (await this.resolveDoh(host, 2500)).filter(isIpv4);
            if (dohIps.length === 0)
                return null;
            const reachable = await this.checkIps(dohIps, this.options.tcpProbeTimeoutMs);
            if (!reachable || reachable.length === 0)
                return null;
            const sys = reach ?? await this.tcpReachable(host, 443, this.options.tcpProbeTimeoutMs).catch(() => null);
            const sysOpen = new Set(sys?.open ?? []);
            const fresh = reachable.filter((ip) => !sysOpen.has(ip));
            if (!fresh.length || !active() || !await this.engineRunning()) return null;
            // A CDN often has many open TCP endpoints. Require a real TLS/HTTP
            // response for this hostname before adding a new dynamic DNS entry.
            const test = await this.deps.healthCheck.probeHttps(`https://${host}`, this.options.probeTimeoutMs, {
                fresh:true, address:fresh[0]
            });
            if (test.status !== "ok" || !active()) return null;
            this.deps.onLog("info", `Авто-обход: ${host} — DoH нашёл доступный адрес. Проверяю DNS-обход без переключения профилей…`);
            const confirmed = await dnsBypass.tryDynamicDomain(host, fresh[0], async () => {
                await sleep(this.options.dnsFixWaitMs);
                return active() && (await this.probe(host)).status === "ok";
            }, active);
            if (confirmed && active()) {
                this.recordOutcome(host, {
                    profileId: status.profileId,
                    profileName: status.profileName,
                    at: new Date().toISOString(),
                    tuned: false,
                    dnsFix: true,
                    ip: fresh[0],
                });
                this.deps.onLog("info", `Авто-обход: ${host} открывается через DNS-обход (DoH → ${fresh[0]}), профиль не менялся`);
                return "fixed";
            }
            return "failed";
        }
        catch (error) {
            this.deps.onLog("warn", `Авто-обход: DNS-проверка ${host} не удалась — ${error instanceof Error ? error.message : String(error)}`);
            return null;
        }
    }
    async handleHost(host, fromReport = false) {
        const pm = this.deps.processManager;
        const revision = pm.revision;
        this.deps.onLog("info", `Авто-обход: проверяю ${host} через текущую стратегию…`);
        await sleep(this.options.startDelayMs);
        if (pm.revision !== revision) return;
        const status = pm.currentStatus?.() ?? await pm.getStatus();
        if (fromReport && (status.profileId !== "auto" || status.state !== "running" || this.deps.paused?.())) return;
        if (this.deps.filterHosts && !this.deps.filterHosts([host]).length) return;
        if (status.state !== "running" || this.stopped || this.deps.paused?.()) {
            this.deps.onLog("info", `Авто-обход: движок не запущен, проверка ${host} отложена`);
            if (!this.queue.includes(host))
                this.queue.unshift(host);
            return "deferred";
        }
        const adaptive = status.profileId === "auto" && !!this.deps.loadTargets;
        const scope = adaptive ? scopeFor(host, this.deps.categoryForHost?.(host)) : host;
        if (fromReport) this.reportAttempts.set(scope, Date.now());
        const first = await this.probe(host);
        if (this.stopped || this.deps.paused?.() || pm.revision !== revision) return;
        if (first.status === "ok") {
            this.recordOutcome(host, { profileId: status.profileId, profileName: status.profileName, at: new Date().toISOString(), tuned: false });
            this.deps.onLog("info", `Авто-обход: ${host} открывается через «${status.profileName ?? status.profileId ?? "текущий профиль"}»`);
            return;
        }
        if (await this.excluded(host)) {
            this.deps.onLog("info", `Авто-обход: ${host} в списке исключений, пропускаю подбор`);
            return;
        }
        if (this.options.deferWhileGaming) {
            const busyProcess = await this.detectGamingOrStreaming();
            if (this.stopped || this.deps.paused?.() || pm.revision !== revision) return;
            if (busyProcess) {
                this.deps.onLog("info", `Авто-обход: ${host} — подбор отложен на ${Math.round(this.options.deferRetryMs / 60000)} мин (запущен ${busyProcess})`);
                this.scheduleRetry(host, fromReport);
                return;
            }
        }
        const reach = isDnsFailure(first.error) ? {dnsError:true, open:[]} :
            await this.tcpReachable(host, 443, this.options.tcpProbeTimeoutMs).catch(() => null);
        if (this.stopped || this.deps.paused?.() || pm.revision !== revision || !reach) return;
        const dnsResult = await this.tryDnsFix(host, status, reach);
        if (dnsResult === "fixed" || this.stopped || this.deps.paused?.() || pm.revision !== revision) return;
        if (reach.dnsError) {
            this.deps.onLog("info", `Авто-обход: ${host} не резолвится в DNS — пропускаю`);
            return;
        }
        if (!reach.reachable) {
            this.cooldowns.set(host, Date.now());
            this.recordOutcome(host, { profileId: status.profileId, profileName: status.profileName, at: new Date().toISOString(), tuned: false, unreachable: true });
            const ips = (reach.ips ?? []).slice(0, 4).join(", ");
            this.deps.onLog("warn", `Авто-обход: ${host} — TCP-соединение не устанавливается (${ips}). Похоже на блокировку по IP или проблему DNS: обход DPI не поможет, нужен VPN или другой DNS. Перебор стратегий пропущен`);
            return;
        }
        const last = this.cooldowns.get(scope);
        if (last !== undefined && Date.now() - last < this.options.cooldownMs) {
            this.deps.onLog("info", `Авто-обход: ${host} недавно проверялся, пропускаю повторный перебор`);
            return;
        }
        if (Date.now() - this.windowStart >= this.options.tuneWindowMs) {
            this.autoTuneCount = 0;
            this.windowStart = Date.now();
            for (const [key, time] of this.cooldowns)
                if (Date.now() - time >= Math.max(this.options.cooldownMs,this.options.unreachableRetryMs)) this.cooldowns.delete(key);
        }
        if (this.autoTuneCount >= this.options.maxAutoTunePerSession) {
            this.deps.onLog("warn", `Авто-обход: ${host} недоступен, достигнут часовой лимит автоподбора`);
            return;
        }
        if (this.stopped || this.deps.paused?.() || pm.revision !== revision) return;
        if (adaptive) await this.tuneRules(host, scope, revision, fromReport);
        else await this.findStrategy(host, status, revision);
    }
    async pickCandidates(initialProfileId, category = null, scope = null) {
        const adaptive = !!scope;
        const profiles = await this.deps.profiles.list();
        const builtin = profiles.filter((profile) => profile.builtin);
        const byId = new Map(builtin.map((profile) => [profile.id, profile]));
        const ordered = [];
        const push = (id) => {
            if (typeof id === "string" && id !== initialProfileId && byId.has(id) && !ordered.includes(id) && (!adaptive || compatible(id)))
                ordered.push(id);
        };
        const solvedService = category ? this.services.get(category) : null;
        if (solvedService && typeof solvedService.profileId === "string")
            push(solvedService.profileId);
        try {
            for (const id of this.deps.getRankedProfileIds?.(category, builtin) ?? [])
                push(id);
        }
        catch {
            // ранжирование не критично
        }
        if (adaptive && (category === "discord" || category === "youtube")) {
            for (const id of category === "discord" ? ["stealth-3", "vector", "auto"] : ["auto", "vector", "stealth-2"]) push(id);
        }
        push(this.lastSolvedProfileId);
        for (const id of CANDIDATE_ORDER)
            push(id);
        if (adaptive) {
            for (const profile of builtin) push(profile.id);
            // Some presets differ only in UDP or game filters. Restarting with
            // identical HTTPS actions is not another independent attempt.
            const signatures = this.deps.profiles.ruleSignatures?.(scope);
            const action = id => signatures ? signatures.get(id) : id;
            const seen = new Set([action(initialProfileId)]);
            const tried = this.tried.get(scope);
            if (tried) {
                const failed = new Set([...tried].map(action));
                ordered.sort((a,b) => Number(failed.has(action(a)))-Number(failed.has(action(b))));
            }
            const distinct = [];
            for (const id of ordered) {
                const key = action(id);
                if (!key || seen.has(key)) continue;
                distinct.push(byId.get(id));
                seen.add(key);
                if (distinct.length >= this.options.maxCandidates) break;
            }
            return distinct;
        }
        return ordered.slice(0, this.options.maxCandidates).map((id) => byId.get(id)).filter(Boolean);
    }
    expireRules(now = Date.now()) {
        for (const [scope,row] of this.rules) {
            const age = now - Date.parse(row.at);
            if (!(age >= 0 && age < RULE_TTL)) this.rules.delete(scope);
        }
    }
    activeRules() {
        this.expireRules();
        return new Map([...this.rules].map(([key,row]) => [key, row.profileId]));
    }
    // Reuse the regular history check; adding a second polling loop would double
    // network traffic. Only configured HTTPS endpoints can schedule a trial.
    observeReport(report) {
        const status = this.deps.processManager.currentStatus();
        if (this.stopped || this.deps.paused?.() || this.tuning || status.state !== "running" ||
            status.profileId !== "auto" || Date.parse(report.startedAt) < Date.parse(status.startedAt)) return;
        const web = report.results.filter(row => row.kind === "https" && !row.skipped);
        const failed = web.filter(row => row.status !== "ok");
        if (!failed.length || failed.length === web.length || (web.length >= 6 && failed.length > web.length * .6)) return;
        const keys = new Set(failed.map(row => row.key));
        const targets = this.deps.loadTargets().targets;
        const eligible = [];
        const now = Date.now();
        for (const row of targets) {
            if (row.kind !== "https" || !keys.has(row.key)) continue;
            let url;
            try { url = new URL(row.url); } catch { continue; }
            const host = url.hostname;
            if (url.protocol !== "https:" || url.port || !isDomain(host)) continue;
            const category = this.deps.categoryForHost?.(host);
            if (!category || category !== row.category) continue;
            const scope = scopeFor(host, category);
            if (this.queue.includes(host) || this.retryHosts.has(host) || now - (this.cooldowns.get(scope) ?? 0) < this.options.cooldownMs ||
                now - (this.cooldowns.get(host) ?? 0) < this.options.unreachableRetryMs) continue;
            eligible.push({scope,host,key:row.key,last:this.reportAttempts.get(scope) ?? 0});
        }
        // Rotate through failures so two consistently failing services cannot
        // starve every entry lower down in targets.json.
        for (const {scope,host,key} of eligible.sort((a,b) => a.last-b.last)) {
            if (this.pendingChecks.size >= 2) break;
            if (this.pendingChecks.has(scope)) continue;
            this.pendingChecks.set(scope,host);
            this.deps.onLog("info", `Авто-обход: перепроверю сбой ${key} перед подбором правила`);
        }
    }
    guardHosts(host, category) {
        const hosts = new Set();
        for (const target of this.deps.loadTargets().targets) {
            if (target.kind !== "https" || (![category, "youtube", "discord"].includes(target.category)
                && !["GoogleMain","CloudflareWeb"].includes(target.key))) continue;
            try {
                const url = new URL(target.url);
                if (url.protocol === "https:" && !url.port && url.hostname !== host && isDomain(url.hostname))
                    hosts.add(url.hostname);
            } catch { /* Invalid entries cannot be used as controls. */ }
        }
        return [...hosts].slice(0, 12);
    }
    async responding(hosts) {
        const results = await Promise.all(hosts.map(host => this.probe(host)));
        return hosts.filter((host, i) => results[i].status === "ok");
    }
    async restoreRules(revision) {
        const pm = this.deps.processManager;
        this.restoreRevision = null;
        const state = pm.currentStatus();
        if (this.stopped || pm.revision !== revision || state.profileId !== "auto" ||
            !["running", "error"].includes(state.state)) return;
        if (this.deps.paused?.()) {
            this.restoreRevision = revision;
            return;
        }
        try {
            const restored = await pm.start("auto");
            if (restored.state !== "running") throw Error(restored.error || "Движок не запустился");
            this.deps.onLog("info", "Авто-обход: возвращены прежние правила");
        } catch (error) {
            this.deps.onLog("error", `Авто-обход: не удалось вернуть правила — ${error.message}`);
        }
    }
    async deferForVoice(host, revision, fromReport) {
        const busy = await this.deps.discordUdp?.();
        if (this.stopped || this.deps.paused?.() || this.deps.processManager.revision !== revision) return true;
        if (!busy) return false;
        this.deps.onLog("info", "Авто-обход: Discord использует UDP, смена правил отложена");
        this.scheduleRetry(host, fromReport);
        return true;
    }
    async tuneRules(host, scope, revision, fromReport) {
        const pm = this.deps.processManager;
        const category = this.deps.categoryForHost?.(host) ?? null;
        const interrupted = () => this.stopped || this.deps.paused?.() || pm.revision !== revision;
        this.expireRules();
        if (!this.rules.has(scope) && this.rules.size >= MAX_RULES) {
            this.deps.onLog("info", "Авто-обход: лимит отдельных правил достигнут, рабочие правила сохранены");
            return;
        }
        const previous = this.rules.get(scope)?.profileId ?? baseFor(scope);
        const candidates = await this.pickCandidates(previous, category, scope);
        if (interrupted() || !candidates.length) return;
        const guards = this.guardHosts(host, category);
        const baseline = await this.responding([host, ...guards]);
        if (interrupted() || baseline.includes(host) || (guards.length && !baseline.length)) return;
        if (await this.deferForVoice(host, revision, fromReport) || interrupted()) return;
        const current = pm.currentStatus();
        if (current.state !== "running" || current.profileId !== "auto") return;
        this.autoTuneCount++;
        this.cooldowns.set(scope, Date.now());
        this.tuning = true;
        pm.setHoldCleanup(true);
        let revert = false;
        try {
            for (const candidate of candidates) {
                if (interrupted()) return;
                const choices = this.activeRules();
                choices.set(scope, candidate.id);
                this.deps.onLog("info", `Авто-обход: ${host} · пробую HTTPS из «${candidate.name}»`);
                const task = pm.start("auto", {scope, choices});
                // start() increments synchronously. An explicit stop or another
                // launch invalidates both the trial and any pending rollback.
                revision = pm.revision;
                revert = true;
                const launched = await task;
                if (interrupted() || launched.state !== "running") return;
                await sleep(this.options.settleMs);
                if (interrupted() || pm.currentStatus().state !== "running") return;
                const result = await this.probe(host);
                if (interrupted()) return;
                if (result.status !== "ok") {
                    if (isDnsFailure(result.error)) break;
                    continue;
                }
                await sleep(this.options.confirmMs);
                if (interrupted()) return;
                const confirmed = await this.responding([host, ...baseline]);
                if (interrupted() || pm.currentStatus().state !== "running") return;
                if (confirmed.length !== baseline.length + 1) {
                    this.deps.onLog("warn", `Авто-обход: «${candidate.name}» не прошёл повторную проверку ${host} и контрольных адресов`);
                    continue;
                }
                const at = new Date().toISOString();
                if (candidate.id === baseFor(scope) && ["discord","youtube","googlevideo"].includes(scope)) this.rules.delete(scope);
                else this.rules.set(scope, {profileId:candidate.id, at});
                this.tried.delete(scope);
                revert = false;
                this.recordOutcome(host, {profileId:"auto", at, tuned:true, rule:candidate.id});
                this.deps.onLog("info", `Авто-обход: ${host} · сохранено правило «${candidate.name}», профиль «Авто» остаётся активным`);
                this.deps.onRulesChanged?.();
                return;
            }
            if (this.tried.size >= 64) this.tried.clear();
            const failed = this.tried.get(scope) ?? new Set();
            if (candidates.every(row => failed.has(row.id))) failed.clear();
            for (const candidate of candidates) failed.add(candidate.id);
            this.tried.set(scope, failed);
            this.recordOutcome(host, {profileId:"auto", at:new Date().toISOString(), tuned:false, failed:true});
        } finally {
            try {
                if (revert) await this.restoreRules(revision);
            } finally {
                pm.setHoldCleanup(false);
                this.tuning = false;
                if (["stopped", "error"].includes(pm.currentStatus().state)) await pm.runAfterStop?.();
                pm.emitStatus();
            }
        }
    }
    async findStrategy(host, initial, revision = this.deps.processManager.revision) {
        const originalId = initial.profileId;
        if (!originalId) {
            this.deps.onLog("warn", `Авто-обход: неизвестен активный профиль, не могу подобрать стратегию для ${host}`);
            return;
        }
        const category = this.deps.categoryForHost?.(host) ?? null;
        const candidates = await this.pickCandidates(originalId, category);
        if (this.stopped || this.deps.paused?.() || candidates.length === 0)
            return;
        if (await this.deferForVoice(host, revision, false)) return;
        this.autoTuneCount += 1;
        this.cooldowns.set(host, Date.now());
        const pm = this.deps.processManager;
        // На время перебора не показываем промежуточные «выключено/включено» в уведомлениях
        // и не откатываем DNS-обход на каждом перезапуске движка.
        this.tuning = true;
        pm.setHoldCleanup?.(true);
        let currentId = originalId;
        let solved = null;
        try {
            this.deps.onLog("warn", `Авто-обход: ${host} недоступен через «${initial.profileName ?? originalId}». Быстрый автоподбор стратегии (${candidates.length} вариантов)…`);
            for (const candidate of candidates) {
                const check = await pm.getStatus(false);
                if (this.stopped || this.deps.paused?.())
                    return;
                if (check.state !== "running" || check.profileId !== currentId) {
                    this.deps.onLog("info", "Авто-обход: автоподбор прерван — профиль или состояние движка изменились");
                    return;
                }
                try {
                    await pm.start(candidate.id);
                }
                catch (error) {
                    this.deps.onLog("warn", `Авто-обход: не удалось запустить «${candidate.name}» — ${error instanceof Error ? error.message : String(error)}`);
                    continue;
                }
                currentId = candidate.id;
                this.deps.onLog("info", `Авто-обход: пробую «${candidate.name}» для ${host}…`);
                await sleep(this.options.settleMs);
                const checkAfterStart = await pm.getStatus(false);
                if (checkAfterStart.state !== "running" || checkAfterStart.profileId !== candidate.id) {
                    this.deps.onLog("info", "Авто-обход: автоподбор прерван во время проверки стратегии");
                    return;
                }
                const result = await this.probe(host);
                if (this.stopped || this.deps.paused?.())
                    return;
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
                const at = new Date().toISOString();
                this.lastSolvedProfileId = solved.id;
                if (category)
                    this.services.set(category, { profileId: solved.id, profileName: solved.name, at });
                this.recordOutcome(host, { profileId: solved.id, profileName: solved.name, at, tuned: true });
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
            const current = await pm.getStatus(false);
            if (!this.stopped && !this.deps.paused?.() && currentId !== originalId && current.state === "running" && current.profileId === currentId) {
                try {
                    await pm.start(originalId);
                    this.deps.onLog("warn", `Авто-обход: не удалось открыть ${host} ни одной из стратегий, возвращён профиль «${initial.profileName ?? originalId}»`);
                }
                catch (error) {
                    this.deps.onLog("error", `Авто-обход: не удалось вернуть исходный профиль — ${error instanceof Error ? error.message : String(error)}`);
                }
            }
        }
        finally {
            let finalState = null;
            try {
                finalState = await pm.getStatus(false);
            }
            catch {
                finalState = null;
            }
            pm.setHoldCleanup?.(false);
            this.tuning = false;
            try {
                if (finalState && ["stopped", "error"].includes(finalState.state))
                    await pm.runAfterStop?.();
                else
                    pm.emitStatus?.();
            }
            catch {
                // состояние обновится при следующем событии движка
            }
        }
    }
}
exports.AutoBypass = AutoBypass;
