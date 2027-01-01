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
const {baseFor, compatible, isDomain, MAX_RULES, registrableDomain, RULE_TTL, scopeFor} = require("./adaptiveRules");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const AUTO_LIST_RELATIVE = ["runtime", "lists", "list-auto.txt"];
const DEFAULT_SCOPES = ["discord", "youtube", "googlevideo"];
const CONTROL_TARGET_KEYS = new Set(["GoogleMain", "GoogleGstatic", "CloudflareWeb", "CloudflareCDN"]);
const RULE_SOURCE = new Set(["report", "history", "learned"]);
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
    // A single typed failure is only a signal; it must be confirmed by a
    // fresh probe or a second report inside this window.
    failureConfirmWindowMs: 15 * 60 * 1000,
    latencyDegradeFactor: 2.5,
    latencyDegradeMinMs: 1500,
    rollbackCooldownMs: 30 * 60 * 1000,
    maxRuleRollbacks: 3,
    rollbackWindowMs: 24 * 60 * 60 * 1000,
    ruleVerifyMs: 6 * 60 * 60 * 1000,
    dynamicRevalidateMs: 6 * 60 * 60 * 1000,
    networkCheckMs: 30 * 1000,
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
function failureKind(result) {
    if (result && typeof result.failureType === "string")
        return result.failureType;
    const text = `${result?.error ?? ""}`;
    if (result?.status === "timeout" || /timeout|таймаут|ETIMEDOUT/i.test(text))
        return "timeout";
    if (isDnsFailure(text))
        return "dns";
    if (/ERR_SSL|ERR_TLS|EPROTO|CERT|certificate|handshake|socket hang up/i.test(text))
        return "tls";
    if (/ECONNREFUSED|ECONNRESET|ECONNABORTED|EPIPE|ECONNCLOSED/i.test(text))
        return "tcp";
    return "network";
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
function isoDate(value) {
    return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}
function validScope(scope) {
    return typeof scope === "string" && (/^[a-z0-9-]{1,48}$/.test(scope) || (scope.startsWith("site:") && isDomain(scope.slice(5))));
}
function timeLabel(ms) {
    try {
        return new Date(ms).toLocaleTimeString("ru-RU", {hour: "2-digit", minute: "2-digit"});
    }
    catch {
        return new Date(ms).toISOString().slice(11, 16);
    }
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
    restoreNotBefore = 0;
    tried = new Map();
    outcomes = new Map();
    services = new Map();
    lastSolvedProfileId = null;
    stateFilePath;
    stateLoaded = false;
    stopped = false;
    pendingSave = Promise.resolve();
    saveQueued = false;
    retryTimers = new Set();
    retryHosts = new Set();
    failureSignals = new Map();
    degradationSignals = new Map();
    degradationConfirm = new Set();
    latencyBaselines = new Map();
    lastScopeRates = new Map();
    ruleRollbacks = new Map();
    rollbackQueue = [];
    rollbackRetryPending = false;
    lastRestoreError = null;
    revalidating = false;
    networkFp = null;
    lastNetworkCheckAt = 0;
    lastDynamicRevalidateAt = Date.now();
    lastOwnProbeAt = 0;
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
    ruleRecord(scope, row, extra = {}) {
        const base = row && typeof row === "object" ? row : {};
        const at = isoDate(base.at) ?? new Date().toISOString();
        const category = typeof (extra.category ?? base.category) === "string" ? (extra.category ?? base.category)
            : (scope.startsWith("site:") ? null : (scope === "googlevideo" ? "youtube" : scope));
        const record = {
            schemaVersion: 2,
            profileId: extra.profileId ?? base.profileId,
            at,
            updatedAt: isoDate(extra.updatedAt ?? base.updatedAt) ?? at,
            lastVerifiedAt: isoDate(extra.lastVerifiedAt ?? base.lastVerifiedAt) ?? at,
            successStreak: Number.isFinite(extra.successStreak ?? base.successStreak) ? Math.max(0, Math.round(extra.successStreak ?? base.successStreak)) : 0,
            failureStreak: Number.isFinite(extra.failureStreak ?? base.failureStreak) ? Math.max(0, Math.round(extra.failureStreak ?? base.failureStreak)) : 0,
            baselineProfileId: typeof (extra.baselineProfileId ?? base.baselineProfileId) === "string" && compatible(extra.baselineProfileId ?? base.baselineProfileId)
                ? (extra.baselineProfileId ?? base.baselineProfileId) : baseFor(scope),
            source: RULE_SOURCE.has(extra.source ?? base.source) ? (extra.source ?? base.source) : "report",
            category,
            scope,
            reason: typeof (extra.reason ?? base.reason) === "string" ? (extra.reason ?? base.reason).slice(0, 240) : "прежнее правило",
            attempts: Number.isFinite(extra.attempts ?? base.attempts) ? Math.max(0, Math.round(extra.attempts ?? base.attempts)) : 0,
        };
        const hosts = extra.hosts ?? base.hosts;
        if (Array.isArray(hosts)) {
            const clean = [...new Set(hosts.filter(isDomain))].slice(0, 64);
            if (clean.length) record.hosts = clean;
        }
        const baselineRate = extra.baselineRate ?? base.baselineRate;
        if (Number.isFinite(baselineRate)) record.baselineRate = Math.max(0, Math.min(1, baselineRate));
        const evidence = extra.evidence ?? base.evidence;
        if (evidence && typeof evidence === "object" && Number.isFinite(evidence.passed) && Number.isFinite(evidence.total)) {
            record.evidence = {passed: Math.max(0, Math.round(evidence.passed)), total: Math.max(0, Math.round(evidence.total))};
        }
        for (const key of ["rolledBackFrom", "rolledBackAt", "rollbackReason"]) {
            const value = extra[key] ?? base[key];
            if (typeof value === "string" && value) record[key] = value.slice(0, 240);
        }
        const previous = extra.previousRule ?? base.previousRule;
        if (previous && typeof previous === "object" && typeof previous.profileId === "string" && compatible(previous.profileId)) {
            record.previousRule = {
                schemaVersion: 2, profileId: previous.profileId, at: isoDate(previous.at) ?? at,
                updatedAt: isoDate(previous.updatedAt) ?? isoDate(previous.at) ?? at,
                lastVerifiedAt: isoDate(previous.lastVerifiedAt) ?? isoDate(previous.at) ?? at,
                successStreak: Number.isFinite(previous.successStreak) ? previous.successStreak : 0,
                failureStreak: 0, baselineProfileId: typeof previous.baselineProfileId === "string" ? previous.baselineProfileId : baseFor(scope),
                source: RULE_SOURCE.has(previous.source) ? previous.source : "report",
                category, scope, reason: typeof previous.reason === "string" ? previous.reason.slice(0, 240) : "прежнее правило",
                attempts: Number.isFinite(previous.attempts) ? previous.attempts : 0,
            };
            if (Array.isArray(previous.hosts)) record.previousRule.hosts = previous.hosts.filter(isDomain).slice(0, 64);
        }
        return record;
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
                    if (!validScope(scope)) continue;
                    if (!row || typeof row !== "object" || typeof row.profileId !== "string" || !compatible(row.profileId)) continue;
                    const at = isoDate(row.at);
                    if (!at) continue;
                    const age = Date.now() - Date.parse(at);
                    if (!(age >= 0 && age < RULE_TTL)) continue;
                    // Old {profileId, at} entries migrate without losing the rule.
                    const migrated = this.ruleRecord(scope, row, {
                        baselineProfileId: typeof row.baselineProfileId === "string" ? row.baselineProfileId : baseFor(scope),
                        source: RULE_SOURCE.has(row.source) ? row.source : "report",
                        reason: typeof row.reason === "string" && row.reason ? row.reason : "правило из прежней версии",
                        attempts: Number.isFinite(row.attempts) ? row.attempts : 1,
                    });
                    this.rules.set(scope, migrated);
                }
                if ([...this.rules.keys()].some(scope => scope.startsWith("site:"))) {
                    const hosts = new Set((await this.readHosts()) ?? []);
                    for (const scope of [...this.rules.keys()])
                        if (scope.startsWith("site:") && !this.siteRuleActive(scope, hosts)) this.rules.delete(scope);
                }
            }
            if (raw?.rollbacks && typeof raw.rollbacks === "object") {
                for (const [scope, row] of Object.entries(raw.rollbacks)) {
                    if (this.ruleRollbacks.size >= 64 || !validScope(scope) || !row || typeof row !== "object") continue;
                    const at = isoDate(row.at);
                    if (!at || typeof row.profileId !== "string") continue;
                    this.ruleRollbacks.set(scope, {
                        scope, profileId: row.profileId,
                        restoredProfileId: typeof row.restoredProfileId === "string" ? row.restoredProfileId : baseFor(scope),
                        at, reason: typeof row.reason === "string" ? row.reason.slice(0, 240) : "",
                        count: Number.isFinite(row.count) ? Math.max(0, Math.round(row.count)) : 0,
                        until: Number.isFinite(row.until) ? row.until : 0,
                        recovered: row.recovered === true,
                        resolvedAt: isoDate(row.resolvedAt) ?? undefined,
                    });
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
                schemaVersion: 2,
                version: 1,
                updatedAt: new Date().toISOString(),
                outcomes: Object.fromEntries(this.outcomes),
                services: Object.fromEntries(this.services),
                rules: Object.fromEntries([...this.rules].map(([scope, row]) => [scope, this.ruleRecord(scope, row)])),
                lastSolvedProfileId: this.lastSolvedProfileId,
                rollbacks: Object.fromEntries([...this.ruleRollbacks].map(([scope, row]) => [scope, { ...row }])),
            };
            const temp = `${this.stateFilePath}.tmp`;
            await (0, promises_1.writeFile)(temp, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
            await (0, promises_1.rename)(temp, this.stateFilePath);
        }
        catch {
            // не критично для работы автоподбора
        }
    }
    queueSave() {
        if (this.saveQueued) return this.pendingSave;
        this.saveQueued = true;
        this.pendingSave = this.pendingSave.then(() => {
            this.saveQueued = false;
            return this.saveState();
        });
        return this.pendingSave;
    }
    recordOutcome(host, outcome) {
        this.outcomes.set(host, outcome);
        return this.queueSave();
    }
    isTuning() {
        return this.tuning;
    }
    isProcessing() {
        return this.processing;
    }
    onAutoTuneSetting(enabled) {
        if (enabled === false) {
            this.pendingChecks.clear();
            this.rollbackQueue = [];
            this.failureSignals.clear();
            this.degradationConfirm.clear();
        }
        this.deps.onRulesChanged?.();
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
    deferLog(host, reason, fromReport = false) {
        const next = timeLabel(Date.now() + this.options.deferRetryMs);
        this.deps.onLog("info", `Авто-обход: ${host} — отложено: ${reason}; следующая попытка в ${next}${fromReport ? " (после отчёта проверки)" : ""}`);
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
    scheduleRollbackRetry() {
        if (this.stopped || this.rollbackRetryPending) return;
        this.rollbackRetryPending = true;
        const timer = setTimeout(() => {
            this.retryTimers.delete(timer);
            this.rollbackRetryPending = false;
            if (this.stopped) return;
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
        this.rollbackRetryPending = false;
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
            pendingChecks: [...this.pendingChecks.keys()],
            rollbackQueue: [...this.rollbackQueue],
            processing: this.processing,
            tuning: this.tuning,
            autoTuneCount: this.autoTuneCount,
            autoTuneEnabled: this.deps.isAutoTuneEnabled?.() !== false,
            outcomes: Object.fromEntries(this.outcomes),
            lastRestoreError: this.lastRestoreError,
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
    siteRuleActive(scope, hosts) {
        const base = scope.slice(5);
        for (const host of hosts) {
            if (host === base || host.endsWith(`.${base}`) || registrableDomain(host) === base) return true;
        }
        return false;
    }
    siteHostsFor(scope) {
        if (!scope.startsWith("site:")) return [];
        const base = scope.slice(5);
        const hosts = [];
        for (const host of this.known) {
            if (host === base || host.endsWith(`.${base}`) || registrableDomain(host) === base) hosts.push(host);
        }
        if (!hosts.length) {
            const row = this.rules.get(scope);
            if (Array.isArray(row?.hosts)) for (const host of row.hosts) if (isDomain(host)) hosts.push(host);
        }
        if (!hosts.length && isDomain(base)) hosts.push(base);
        return [...new Set(hosts)].slice(0, 64);
    }
    siteHostsByScope(choices) {
        const map = new Map();
        const scopes = choices instanceof Map ? [...choices.keys()] : [];
        for (const scope of scopes) {
            if (typeof scope === "string" && scope.startsWith("site:"))
                map.set(scope, this.siteHostsFor(scope));
        }
        return map;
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
    async currentStatus() {
        const pm = this.deps.processManager;
        return typeof pm.currentStatus === "function" ? pm.currentStatus() : await pm.getStatus();
    }
    async tick() {
        if (this.ticking) return;
        this.ticking = true;
        try { await this.poll(); }
        finally { this.ticking = false; }
    }
    networkCheck(now) {
        if (now - this.lastNetworkCheckAt < this.options.networkCheckMs) return;
        this.lastNetworkCheckAt = now;
        let fp = null;
        try {
            fp = (this.deps.networkFingerprint ?? dohResolver.networkFingerprint)();
        } catch { /* сетевые интерфейсы могут быть временно недоступны */ }
        if (typeof fp !== "string" || !fp) return;
        if (this.networkFp !== null && fp !== this.networkFp) this.onNetworkChanged();
        if (this.networkFp === null) this.networkFp = fp;
    }
    onNetworkChanged() {
        const now = Date.now();
        this.deps.onLog("info", "Авто-обход: обнаружена смена сети — сбрасываю кэш DoH и перепроверяю DNS-обход и правила «Авто»");
        this.failureSignals.clear();
        this.degradationSignals.clear();
        this.degradationConfirm.clear();
        try {
            (this.deps.resetDohCache ?? dohResolver.resetDohCache)();
        } catch { /* кэш уже пуст */ }
        this.lastDynamicRevalidateAt = now;
        if (this.deps.dnsBypass?.revalidateDynamic) {
            Promise.resolve(this.deps.dnsBypass.revalidateDynamic()).catch(() => undefined);
        }
        void this.verifyRules("смена сети", {onlyStale: false}).catch(() => undefined);
    }
    async poll() {
        // A temporary restart must not clear the other service's pending check.
        if (this.stopped || this.tuning || this.deps.paused?.()) return;
        await this.loadState();
        const now = Date.now();
        this.networkCheck(now);
        if (this.rules.size) this.expireRules(now, true);
        if (this.restoreRevision !== null && !this.processing && now >= this.restoreNotBefore) await this.restoreRules(this.restoreRevision);
        const running = await this.engineRunning();
        if (this.deps.loadTargets && !running) {
            this.pendingChecks.clear();
            this.engineWasRunning = false;
            return;
        }
        if (running && this.deps.dnsBypass?.revalidateDynamic && now - this.lastDynamicRevalidateAt >= this.options.dynamicRevalidateMs) {
            this.lastDynamicRevalidateAt = now;
            Promise.resolve(this.deps.dnsBypass.revalidateDynamic()).catch(() => undefined);
        }
        const allHosts = await this.readHosts();
        if (allHosts === null) {
            if (running && (this.pendingChecks.size || this.rollbackQueue.length)) void this.processQueue();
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
            for (const key of [...this.rules.keys()])
                if (key.startsWith("site:") && !this.siteRuleActive(key, this.known)) this.rules.delete(key);
        }
        // A category change can produce a different filtered list even for identical bytes.
        this.previousHosts = this.hostCache ? hosts : undefined;
        if (started) {
            this.expireRules(now, true);
            // Домены, выученные в прошлых сеансах, перепроверяем при запуске движка:
            // без записи в outcomes (например, www.instagram.com) или с давней ошибкой.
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
            if (this.rules.size) void this.verifyRules("перезапуск движка", {onlyStale: true}).catch(() => undefined);
        }
        // Пока движок выключен, очередь ждёт его запуска.
        if (running && (this.queue.length > 0 || this.pendingChecks.size || this.rollbackQueue.length) && !this.processing)
            void this.processQueue();
    }
    async processQueue() {
        if (this.stopped || this.deps.paused?.()) return;
        if (this.processing)
            return;
        this.processing = true;
        try {
            while (this.rollbackQueue.length > 0 || this.queue.length > 0 || this.pendingChecks.size > 0) {
                if(this.stopped || this.deps.paused?.())break;
                if (this.rollbackQueue.length > 0) {
                    const outcome = await this.processRollbackTask(this.rollbackQueue[0]);
                    if (outcome === "deferred") break;
                    if (outcome === "done" || outcome === "skip") this.rollbackQueue.shift();
                    continue;
                }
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
        this.lastOwnProbeAt = Date.now();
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
    recordFailureSignal(scope, type, now = Date.now()) {
        let signal = this.failureSignals.get(scope);
        if (!signal || now - signal.lastAt > this.options.failureConfirmWindowMs)
            signal = {count: 0, firstAt: now, lastAt: now, types: []};
        signal.count += 1;
        signal.lastAt = now;
        if (type) signal.types = [...signal.types.slice(-4), type];
        if (this.failureSignals.size >= 128 && !this.failureSignals.has(scope))
            this.failureSignals.delete(this.failureSignals.keys().next().value);
        this.failureSignals.set(scope, signal);
        return signal.count;
    }
    targetHost(row, targetsByKey) {
        let raw = row?.url;
        if (!raw && targetsByKey) {
            const config = targetsByKey.get(row?.key);
            raw = config?.url ?? config?.target;
        }
        if (!raw && row?.target && /^https?:\/\//i.test(row.target)) raw = row.target;
        try {
            const url = new URL(raw);
            if (url.protocol !== "https:" || url.port) return null;
            return isDomain(url.hostname) ? url.hostname : null;
        } catch {
            return null;
        }
    }
    observeReport(report) {
        const status = this.deps.processManager.currentStatus();
        if (this.stopped || this.deps.paused?.() || this.tuning || status.state !== "running" ||
            status.profileId !== "auto" || Date.parse(report.startedAt) < Date.parse(status.startedAt)) return;
        if (this.deps.isAutoTuneEnabled?.() === false) return;
        const settle = Number.isFinite(this.options.settleMs) ? this.options.settleMs : 0;
        const started = Date.parse(status.startedAt ?? "");
        if (Number.isFinite(started) && Date.parse(report.startedAt) < started + settle) return;
        const web = report.results.filter(row => row.kind === "https" && !row.skipped);
        const targets = this.deps.loadTargets().targets;
        const targetsByKey = new Map(targets.map(row => [row.key, row]));
        const targetHost = row => this.targetHost(row, targetsByKey);
        const keySet = new Set(web.map(row => row.key));
        const resolvedHosts = new Map();
        for (const row of web) resolvedHosts.set(row, targetHost(row));
        const now = Date.now();
        const failed = web.filter(row => row.status !== "ok");
        // Remember the service's own baseline success rate for later degradation checks.
        const rates = new Map();
        for (const row of web) {
            const host = resolvedHosts.get(row);
            const category = row.category;
            const scope = scopeFor(host ?? "", category);
            if (!host || scope === "site:") continue;
            const entry = rates.get(scope) ?? {passed: 0, total: 0};
            entry.total += 1;
            if (row.status === "ok") entry.passed += 1;
            rates.set(scope, entry);
        }
        this.lastScopeRates = new Map([...rates].map(([scope, r]) => [scope, r.total ? r.passed / r.total : 1]));
        if (!web.length) return;
        const controlsAlive = web.some(row => (CONTROL_TARGET_KEYS.has(row.key) || row.category === "cloudflare" || row.category === "google") && row.status === "ok");

        // 1. Captive portal or control-site failure: never tune DPI rules.
        if (failed.some(row => row.failureType === "captive" || row.httpStatus === 511)) {
            if (failed.length) this.deps.onLog("info", "Авто-обход: обнаружен captive portal/перехват входа — подбор правил отложен");
            return;
        }
        const controlFailed = failed.some(row => CONTROL_TARGET_KEYS.has(row.key) || row.category === "cloudflare" || row.category === "google");
        if (controlFailed) {
            this.deps.onLog("info", "Авто-обход: проблема на контрольных сайтах — похоже на общую сетевую аварию, подбор правил отложен");
            return;
        }

        // 2. Persistent latency/TTFB degradation relative to the service's own baseline.
        const degradeCandidates = [];
        for (const row of web) {
            const host = resolvedHosts.get(row);
            if (!host) continue;
            const sample = Number.isFinite(row.latencyMs) ? row.latencyMs : Number.isFinite(row.ttfbMs) ? row.ttfbMs : null;
            if (sample === null) continue;
            const key = host;
            const base = this.latencyBaselines.get(key);
            if (base) {
                const threshold = Math.max(this.options.latencyDegradeMinMs, base.value * this.options.latencyDegradeFactor);
                if (row.status === "ok" && sample > threshold) {
                    const count = (this.degradationSignals.get(key) ?? 0) + 1;
                    this.degradationSignals.set(key, count);
                    if (count >= 2) degradeCandidates.push({row, host});
                } else if (row.status === "ok") {
                    this.degradationSignals.delete(key);
                }
            }
            if (row.status === "ok" && !(base && sample > Math.max(this.options.latencyDegradeMinMs, base.value * this.options.latencyDegradeFactor))) {
                if (base) base.value = base.samples < 8 ? (base.value * base.samples + sample) / (base.samples + 1) : base.value * 0.8 + sample * 0.2;
                else this.latencyBaselines.set(key, {value: sample, samples: 1});
                this.latencyBaselines.get(key).samples += 1;
                if (this.latencyBaselines.size > 256) this.latencyBaselines.delete(this.latencyBaselines.keys().next().value);
            }
        }
        for (const {row, host} of degradeCandidates) {
            if (!host) continue;
            const category = this.deps.categoryForHost?.(host);
            if (!category || category !== row.category) continue;
            const scope = scopeFor(host, category);
            const blocked = now - (this.cooldowns.get(scope) ?? 0) < this.options.cooldownMs ||
                now - (this.cooldowns.get(host) ?? 0) < this.options.unreachableRetryMs ||
                this.rollbackQueue.includes(scope) || this.isRollbackBlocked(scope, now);
            if (blocked) continue;
            this.degradationConfirm.add(scope);
            this.degradationSignals.delete(host);
            if (!this.pendingChecks.has(scope) && this.pendingChecks.size < 2) {
                this.pendingChecks.set(scope, host);
                this.deps.onLog("info", `Авто-обход: устойчивая деградация задержки/TTFB ${row.key} — перепроверю перед подбором правила`);
            }
        }

        // 3. Failures: server errors (5xx) are not DPI blocks; typed failures
        // need a second observation; legacy reports without failureType already
        // carry a confirmed failure from older callers/tests.
        const actionable = failed.filter(row => row.failureType !== "http" && row.failureType !== "captive");
        if (!actionable.length) {
            if (failed.length) this.deps.onLog("info", "Авто-обход: ошибки HTTP/сервера не считаются DPI-блокировкой — подбор не нужен");
            return;
        }
        if (actionable.length === web.length || (web.length >= 6 && actionable.length > web.length * .6)) {
            this.deps.onLog("info", "Авто-обход: массовые сбои (общая сетевая авария) — подбор правил отложен");
            return;
        }
        const keys = new Set(actionable.map(row => row.key));
        const typedSignal = new Map();
        for (const row of actionable) {
            const host = resolvedHosts.get(row);
            if (!host) continue;
            const category = this.deps.categoryForHost?.(host);
            if (!category || category !== row.category) continue;
            const scope = scopeFor(host, category);
            if (typeof row.failureType !== "string") {
                // Legacy row: confirmed immediately, record two counts so the
                // recheck probe keeps the existing fast confirmation path.
                this.recordFailureSignal(scope, "legacy", now);
                this.recordFailureSignal(scope, "legacy", now);
                typedSignal.set(scope, {confirmed: true, legacy: true});
            } else {
                const count = this.recordFailureSignal(scope, row.failureType, now);
                typedSignal.set(scope, {confirmed: count >= 2, type: row.failureType, count});
                if (count >= 2)
                    this.deps.onLog("info", `Авто-обход: подтверждённый сбой ${row.key} (${row.failureType}) — перепроверю перед подбором правила`);
            }
        }
        const eligible = [];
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
            const signal = typedSignal.get(scope);
            const kind = signal?.type ? ` (${signal.type})` : "";
            if (signal && signal.confirmed === false) {
                this.deps.onLog("info", `Авто-обход: одиночный сбой ${key}${kind} — перепроверю перед подбором правила`);
            } else if (!signal?.type) {
                this.deps.onLog("info", `Авто-обход: перепроверю сбой ${key} перед подбором правила`);
            }
        }

        // 4. Rule lifecycle: track per-service success/failure streaks while
        // controls are alive and queue rollback when a saved rule degrades.
        if (this.rules.size) this.observeRuleHealth(web, resolvedHosts, controlsAlive, report, now);
    }
    observeRuleHealth(web, resolvedHosts, controlsAlive, report, now) {
        const finishedAt = isoDate(report.finishedAt) ?? new Date(now).toISOString();
        let matched = false;
        for (const [scope, row] of [...this.rules]) {
            if (!validScope(scope) || !row) continue;
            const rule = this.ruleRecord(scope, row);
            const serviceRows = web.filter(webRow => {
                const host = resolvedHosts.get(webRow);
                if (!host) return false;
                if (scope.startsWith("site:")) {
                    const base = scope.slice(5);
                    return host === base || host.endsWith(`.${base}`) || registrableDomain(host) === base;
                }
                return scopeFor(host, webRow.category) === scope;
            });
            if (!serviceRows.length) {
                this.rules.set(scope, rule);
                continue;
            }
            const passedRows = serviceRows.filter(r => r.status === "ok").length;
            const failedRows = serviceRows.length - passedRows;
            matched = true;
            rule.lastVerifiedAt = finishedAt;
            rule.updatedAt = new Date(now).toISOString();
            if (!rule.evidence) rule.evidence = {passed: 0, total: 0};
            rule.evidence = {passed: rule.evidence.passed + passedRows, total: rule.evidence.total + serviceRows.length};
            let rollbackReason = null;
            if (failedRows === 0) {
                rule.successStreak += 1;
                rule.failureStreak = 0;
            } else {
                rule.successStreak = 0;
                rule.failureStreak += 1;
                if (rule.failureStreak >= 2 && controlsAlive)
                    rollbackReason = "два неудачных полных отчёта подряд при живых контрольных сайтах";
            }
            if (!rollbackReason && Number.isFinite(rule.baselineRate) && rule.baselineRate > 0.5 &&
                rule.evidence.total >= 6 && rule.evidence.passed / rule.evidence.total < rule.baselineRate - 0.25) {
                rollbackReason = "успешность сервиса ниже исходной";
            }
            this.rules.set(scope, rule);
            if (rollbackReason && !this.rollbackQueue.some(task => task.scope === scope) && !this.isRollbackBlocked(scope, now)) {
                this.queueRollback(scope, rollbackReason, rule);
            }
        }
        if (matched) void this.queueSave();
    }
    queueRollback(scope, reason, rule) {
        const current = this.ruleRecord(scope, rule ?? this.rules.get(scope));
        const previousRule = current.previousRule && compatible(current.previousRule.profileId) ? current.previousRule : null;
        this.rollbackQueue.push({scope, profileId: current.profileId, previousRule, reason, queuedAt: Date.now()});
        this.deps.onLog("warn", `Авто-обход: правило ${scope} деградировало (${reason}) — возвращаю к предыдущему/базовому`);
    }
    async processRollbackTask(task) {
        if (!task) return "skip";
        if (this.stopped) return "skip";
        if (this.deps.paused?.()) return "deferred";
        const pm = this.deps.processManager;
        const revision = pm.revision;
        const status = await this.currentStatus();
        const host = this.rollbackVerifyHosts(task.scope)[0] ?? task.scope;
        if ((await this.deferRollbackForVoiceOrGame(host, revision))) return "deferred";
        if (this.stopped || this.deps.paused?.() || pm.revision !== revision) return "deferred";
        const current = this.rules.get(task.scope);
        if (!current || current.profileId !== task.profileId) return "skip";
        const now = Date.now();
        if (this.isRollbackBlocked(task.scope, now)) return "skip";
        const previous = task.previousRule;
        const restoredProfileId = previous && compatible(previous.profileId) && previous.profileId !== baseFor(task.scope)
            ? previous.profileId : baseFor(task.scope);
        // Persist the restored rule: previous explicit rule or base default.
        if (previous && compatible(previous.profileId) && previous.profileId !== baseFor(task.scope)) {
            this.rules.set(task.scope, this.ruleRecord(task.scope, previous, {
                updatedAt: new Date(now).toISOString(), lastVerifiedAt: new Date(now).toISOString(),
                successStreak: 0, failureStreak: 0, rolledBackFrom: task.profileId,
                rolledBackAt: new Date(now).toISOString(), rollbackReason: task.reason,
            }));
        } else {
            this.rules.delete(task.scope);
        }
        const existing = this.ruleRollbacks.get(task.scope);
        const windowMs = this.options.rollbackWindowMs;
        const inWindow = existing && now - Date.parse(existing.at) < windowMs && existing.until > 0;
        const count = inWindow ? (existing.count ?? 0) + 1 : 1;
        const blocked = count >= this.options.maxRuleRollbacks;
        const until = now + (blocked ? windowMs : Math.min(windowMs, this.options.rollbackCooldownMs * count));
        const rollback = {
            scope: task.scope,
            profileId: task.profileId,
            restoredProfileId,
            at: new Date(now).toISOString(),
            reason: task.reason,
            count,
            until,
            recovered: false,
        };
        this.ruleRollbacks.set(task.scope, rollback);
        this.failureSignals.delete(task.scope);
        this.degradationConfirm.delete(task.scope);
        this.pendingChecks.delete(task.scope);
        await this.queueSave();
        this.deps.onLog("warn", `Авто-обход: правило возвращено после деградации — ${task.scope}: ${task.profileId} → ${restoredProfileId} (${task.reason})`);
        if (blocked) this.deps.onLog("warn", `Авто-обход: достигнут лимит откатов правила ${task.scope} — повторный подбор приостановлен на ${Math.round(windowMs / 3600000)} ч`);
        let recoveryError = null;
        if (status.state === "running" && status.profileId === "auto") {
            try {
                const restored = await pm.start("auto");
                const after = restored && restored.state ? restored : await this.currentStatus();
                if (after.state !== "running") throw Error(after.error || "Движок не запустился");
                const hosts = this.rollbackVerifyHosts(task.scope);
                if (hosts.length) {
                    await sleep(this.options.settleMs);
                    const ok = await this.responding(hosts);
                    rollback.recovered = ok.length === hosts.length;
                    if (rollback.recovered) this.deps.onLog("info", `Авто-обход: сервис ${task.scope} восстановлен после возврата правила`);
                    else this.deps.onLog("warn", `Авто-обход: правило ${task.scope} возвращено, но сервис пока не подтвердил восстановление`);
                }
            } catch (error) {
                recoveryError = error instanceof Error ? error.message : String(error);
                this.lastRestoreError = {at: new Date().toISOString(), message: recoveryError, action: "rollback", scope: task.scope};
                this.deps.onLog("error", `Авто-обход: не удалось применить откат правила ${task.scope} — ${recoveryError}`);
            }
        }
        this.ruleRollbacks.set(task.scope, rollback);
        await this.queueSave();
        try {
            this.deps.onRulesChanged?.();
            pm.emitStatus?.();
        } catch { /* состояние обновится при следующем событии движка */ }
        return "done";
    }
    async deferRollbackForVoiceOrGame(host, revision) {
        const busyUdp = await this.deps.discordUdp?.();
        if (this.stopped || this.deps.paused?.() || this.deps.processManager.revision !== revision) return true;
        if (busyUdp) {
            this.deferLog(host, "активен голос Discord");
            this.scheduleRollbackRetry();
            return true;
        }
        if (this.options.deferWhileGaming) {
            const busyProcess = await this.detectGamingOrStreaming();
            if (this.stopped || this.deps.paused?.() || this.deps.processManager.revision !== revision) return true;
            if (busyProcess) {
                this.deferLog(host, `запущена игра или стрим (${busyProcess})`);
                this.scheduleRollbackRetry();
                return true;
            }
        }
        return false;
    }
    rollbackVerifyHosts(scope) {
        if (!this.deps.loadTargets) return [];
        const targets = this.deps.loadTargets().targets;
        const hosts = [];
        for (const row of targets) {
            if (row.kind !== "https") continue;
            let url;
            try { url = new URL(row.url); } catch { continue; }
            if (url.protocol !== "https:" || url.port || !isDomain(url.hostname)) continue;
            const host = url.hostname;
            const category = this.deps.categoryForHost?.(host);
            if (!category || category !== row.category) continue;
            if (scope.startsWith("site:")) {
                const base = scope.slice(5);
                if (host !== base && !host.endsWith(`.${base}`) && registrableDomain(host) !== base) continue;
            } else if (scopeFor(host, category) !== scope) continue;
            hosts.push(host);
        }
        if (!hosts.length && scope.startsWith("site:")) {
            const base = scope.slice(5);
            if (isDomain(base)) hosts.push(base);
        }
        return [...new Set(hosts)];
    }
    async verifyRules(reason, {onlyStale = false} = {}) {
        if (this.revalidating || this.stopped || this.tuning || this.deps.paused?.()) return {checked: 0};
        if (!this.rules.size || !this.deps.loadTargets) return {checked: 0};
        this.revalidating = true;
        try {
            const now = Date.now();
            const status = await this.currentStatus();
            if (status.state !== "running" || status.profileId !== "auto") return {checked: 0};
            if (!onlyStale) {
                const controlHost = this.guardHosts("", "").find(host => {
                    const targets = this.deps.loadTargets?.().targets ?? [];
                    return targets.some(row => row.key === "GoogleMain" && this.targetHost(row) === host);
                }) ?? this.guardHosts("", "")[0];
                if (controlHost) {
                    const control = await this.probe(controlHost);
                    if (control.status !== "ok") {
                        this.deps.onLog("info", `Авто-обход: ${reason} — контрольный сайт недоступен, проверка правил отложена`);
                        return {checked: 0};
                    }
                }
            }
            let checked = 0;
            let changed = false;
            for (const [scope, row] of [...this.rules]) {
                if (this.stopped || this.tuning || this.deps.paused?.()) break;
                if (!validScope(scope)) continue;
                const rule = this.ruleRecord(scope, row);
                const last = Date.parse(rule.lastVerifiedAt ?? rule.at);
                if (onlyStale && Number.isFinite(last) && now - last < this.options.ruleVerifyMs) continue;
                const hosts = this.rollbackVerifyHosts(scope);
                if (!hosts.length) continue;
                checked += 1;
                const ok = (await this.responding(hosts)).length === hosts.length;
                rule.lastVerifiedAt = new Date().toISOString();
                rule.updatedAt = rule.lastVerifiedAt;
                if (ok) {
                    rule.successStreak += 1;
                    rule.failureStreak = 0;
                } else {
                    rule.successStreak = 0;
                    rule.failureStreak += 1;
                    if (rule.failureStreak >= 2 && !this.rollbackQueue.some(t => t.scope === scope) && !this.isRollbackBlocked(scope)) {
                        this.queueRollback(scope, `проверка (${reason}): два сбоя подряд`, rule);
                    }
                }
                this.rules.set(scope, rule);
                changed = true;
            }
            if (changed) await this.queueSave();
            if (this.rollbackQueue.length) void this.processQueue();
            return {checked};
        } finally {
            this.revalidating = false;
        }
    }
    async revalidateRules(reason = "вручную") {
        const removed = this.expireRules(Date.now(), true);
        let pruned = 0;
        try {
            const hosts = new Set((await this.readHosts()) ?? []);
            for (const scope of [...this.rules.keys()]) {
                if (scope.startsWith("site:") && !this.siteRuleActive(scope, hosts)) {
                    this.rules.delete(scope);
                    pruned += 1;
                }
            }
        } catch { /* список может быть временно недоступен */ }
        if (pruned) {
            await this.queueSave();
            this.deps.onLog("info", `Авто-обход: удалены правила для исчезнувших доменов (${pruned})`);
            this.deps.onRulesChanged?.();
        }
        const result = await this.verifyRules(reason, {onlyStale: false});
        return {removed: removed.length, pruned, checked: result.checked};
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
            if (fromReport && (this.degradationConfirm.has(scope) || this.degradationConfirm.has(host))) {
                this.degradationConfirm.delete(scope);
                this.degradationConfirm.delete(host);
                this.deps.onLog("warn", `Авто-обход: деградация ${host} подтверждена повторной проверкой`);
            } else {
                this.failureSignals.delete(scope);
                this.recordOutcome(host, { profileId: status.profileId, profileName: status.profileName, at: new Date().toISOString(), tuned: false });
                this.deps.onLog("info", `Авто-обход: ${host} открывается через «${status.profileName ?? status.profileId ?? "текущий профиль"}»`);
                return;
            }
        }
        if (fromReport && first.status !== "ok") {
            const count = this.recordFailureSignal(scope, failureKind(first), Date.now());
            if (count < 2) {
                this.deps.onLog("info", `Авто-обход: одиночный сбой ${host} (${failureKind(first)}) — перепроверю позже`);
                return;
            }
        }
        if (await this.excluded(host)) {
            this.deps.onLog("info", `Авто-обход: ${host} в списке исключений, пропускаю подбор`);
            return;
        }
        if (this.options.deferWhileGaming) {
            const busyProcess = await this.detectGamingOrStreaming();
            if (this.stopped || this.deps.paused?.() || pm.revision !== revision) return;
            if (busyProcess) {
                this.deferLog(host, `запущена игра или стрим (${busyProcess})`, fromReport);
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
        if (adaptive) {
            if (this.deps.isAutoTuneEnabled?.() === false) {
                this.deps.onLog("info", "Авто-обход: автоподбор правил «Авто» отключён в настройках — оставляю базовые правила");
                return;
            }
            await this.tuneRules(host, scope, revision, fromReport);
        }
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
    expireRules(now = Date.now(), notify = false) {
        const removed = [];
        for (const [scope,row] of this.rules) {
            const age = now - Date.parse(row?.at);
            if (!(age >= 0 && age < RULE_TTL) || typeof row?.profileId !== "string" || !compatible(row.profileId)) {
                this.rules.delete(scope);
                removed.push(scope);
            }
        }
        if (removed.length && notify) {
            this.deps.onLog("info", `Авто-обход: истёк срок или правило несовместимо — удалено (${removed.length}): ${removed.slice(0, 4).join(", ")}`);
            this.deps.onRulesChanged?.();
            void this.queueSave();
        }
        return removed;
    }
    activeRules() {
        if (this.deps.isAutoTuneEnabled?.() === false) return new Map();
        this.expireRules();
        return new Map([...this.rules].map(([key,row]) => [key, row.profileId]));
    }
    isRollbackBlocked(scope, now = Date.now()) {
        const row = this.ruleRollbacks.get(scope);
        return !!row && Number(row.until) > now;
    }
    async getRuleDetails() {
        this.expireRules();
        let profiles = [];
        try { profiles = await this.deps.profiles.list(); } catch { /* имена не критичны */ }
        const names = new Map(profiles.map(p => [p.id, p.name]));
        const rows = [];
        for (const [scope, raw] of this.rules) {
            const rule = this.ruleRecord(scope, raw);
            const rollback = this.ruleRollbacks.get(scope);
            rows.push({
                ...rule,
                active: true,
                profileName: names.get(rule.profileId) ?? rule.profileId,
                baselineProfileName: names.get(rule.baselineProfileId) ?? rule.baselineProfileId,
                rolledBack: !!(rollback && Date.parse(rollback.at) >= Date.parse(rule.at)),
            });
        }
        return rows;
    }
    async getRuleDiagnostics() {
        const rules = await this.getRuleDetails();
        const rollbacks = [...this.ruleRollbacks.values()].map(row => ({...row}));
        return {
            autoTuneEnabled: this.deps.isAutoTuneEnabled?.() !== false,
            rules,
            rollbacks,
            lastRestoreError: this.lastRestoreError,
            udp: {
                voice: "nimbus",
                media: "stealth-3",
                adaptive: false,
                recommendation: "Голос и медиа Discord закреплены за Nimbus и Stealth III: HTTPS-проверка не измеряет UDP/QUIC, поэтому UDP-правила автоматически не меняются.",
            },
        };
    }
    async resetRules(scope) {
        if (this.tuning) throw Error("Дождитесь завершения автоподбора правил");
        await this.loadState();
        if (scope !== undefined && scope !== null && !validScope(scope)) throw Error("Неверное правило");
        const removed = [];
        if (scope === undefined || scope === null) {
            removed.push(...this.rules.keys());
            this.rules.clear();
            this.failureSignals.clear();
            this.degradationConfirm.clear();
            this.ruleRollbacks.clear();
            this.rollbackQueue = [];
        } else if (this.rules.has(scope)) {
            this.rules.delete(scope);
            this.failureSignals.delete(scope);
            this.degradationConfirm.delete(scope);
            this.ruleRollbacks.delete(scope);
            this.rollbackQueue = this.rollbackQueue.filter(task => task.scope !== scope);
            removed.push(scope);
        }
        if (removed.length) {
            const label = scope ? `правило ${scope}` : "все правила";
            this.deps.onLog("info", `Авто-обход: ${label} сброшено пользователем`);
            this.deps.onRulesChanged?.();
            await this.queueSave();
        }
        const pm = this.deps.processManager;
        let status = null;
        try { status = await this.currentStatus(); } catch { status = null; }
        if (removed.length && status && status.state === "running" && status.profileId === "auto") {
            if (this.deps.paused?.() || await this.deps.discordUdp?.()) {
                this.restoreRevision = pm.revision;
                if (!this.deps.paused?.()) {
                    this.restoreNotBefore = Date.now() + this.options.deferRetryMs;
                    this.deferLog("сброс правил «Авто»", "активен голос Discord");
                }
            } else {
                try {
                    const restored = await pm.start("auto");
                    const after = restored && restored.state ? restored : await this.currentStatus();
                    if (after.state !== "running") throw Error(after.error || "Движок не запустился");
                    this.lastRestoreError = null;
                    this.deps.onLog("info", "Авто-обход: правила «Авто» применены без сброшенных правил");
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    this.lastRestoreError = {at: new Date().toISOString(), message, action: "reset", scope: scope ?? null};
                    this.deps.onLog("error", `Авто-обход: не удалось применить сброс правил — ${message}`);
                }
                try { pm.emitStatus?.(); } catch { /* необязательно */ }
            }
        }
        return this.getRuleDiagnostics();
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
        const state = await this.currentStatus();
        if (this.stopped || pm.revision !== revision || state.profileId !== "auto" ||
            !["running", "error"].includes(state.state)) return;
        if (this.deps.paused?.()) {
            this.restoreRevision = revision;
            return;
        }
        if (await this.deps.discordUdp?.()) {
            this.restoreRevision = revision;
            this.restoreNotBefore = Date.now() + this.options.deferRetryMs;
            this.deferLog("правила «Авто»", "активен голос Discord");
            return;
        }
        try {
            const restored = await pm.start("auto");
            const after = restored && restored.state ? restored : await this.currentStatus();
            if (after.state !== "running") throw Error(after.error || "Движок не запустился");
            this.lastRestoreError = null;
            this.deps.onLog("info", "Авто-обход: возвращены прежние правила");
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.lastRestoreError = {at: new Date().toISOString(), message, action: "restore"};
            this.deps.onLog("error", `Авто-обход: не удалось вернуть правила — ${message}`);
            try { pm.emitStatus?.(); } catch { /* необязательно */ }
        }
    }
    async deferForVoice(host, revision, fromReport) {
        const busy = await this.deps.discordUdp?.();
        if (this.stopped || this.deps.paused?.() || this.deps.processManager.revision !== revision) return true;
        if (!busy) return false;
        this.deferLog(host, "активен голос Discord", fromReport);
        this.scheduleRetry(host, fromReport);
        return true;
    }
    async tuneRules(host, scope, revision, fromReport) {
        const pm = this.deps.processManager;
        const category = this.deps.categoryForHost?.(host) ?? null;
        const interrupted = () => this.stopped || this.deps.paused?.() || pm.revision !== revision;
        const now = Date.now();
        this.expireRules(now, true);
        if (this.isRollbackBlocked(scope, now)) {
            const until = timeLabel(this.ruleRollbacks.get(scope)?.until ?? now);
            this.deps.onLog("info", `Авто-обход: ${host} — повторный подбор после отката приостановлен до ${until}`);
            return;
        }
        if (!this.rules.has(scope) && this.rules.size >= MAX_RULES) {
            this.deps.onLog("info", "Авто-обход: лимит отдельных правил достигнут, рабочие правила сохранены");
            return;
        }
        const previousRule = this.rules.has(scope) ? this.ruleRecord(scope, this.rules.get(scope)) : null;
        const previous = previousRule?.profileId ?? baseFor(scope);
        const candidates = await this.pickCandidates(previous, category, scope);
        if (interrupted() || !candidates.length) return;
        const guards = this.guardHosts(host, category);
        const baseline = await this.responding([host, ...guards]);
        if (interrupted() || baseline.includes(host) || (guards.length && !baseline.length)) return;
        if (await this.deferForVoice(host, revision, fromReport) || interrupted()) return;
        const current = await this.currentStatus();
        if (current.state !== "running" || current.profileId !== "auto") return;
        this.autoTuneCount++;
        this.cooldowns.set(scope, Date.now());
        this.tuning = true;
        pm.setHoldCleanup?.(true);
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
                let launched = null;
                try {
                    launched = await task;
                } catch (error) {
                    this.deps.onLog("warn", `Авто-обход: не удалось запустить «${candidate.name}» — ${error instanceof Error ? error.message : String(error)}`);
                    break;
                }
                if (interrupted()) return;
                if (!launched || launched.state !== "running") {
                    this.deps.onLog("warn", `Авто-обход: движок не поднялся с «${candidate.name}» — возвращаю прежние правила`);
                    break;
                }
                await sleep(this.options.settleMs);
                if (interrupted() || (await this.currentStatus()).state !== "running") return;
                const result = await this.probe(host);
                if (interrupted()) return;
                if (result.status !== "ok") {
                    if (isDnsFailure(result.error)) break;
                    continue;
                }
                await sleep(this.options.confirmMs);
                if (interrupted()) return;
                const confirmed = await this.responding([host, ...baseline]);
                if (interrupted() || (await this.currentStatus()).state !== "running") return;
                if (confirmed.length !== baseline.length + 1) {
                    this.deps.onLog("warn", `Авто-обход: «${candidate.name}» не прошёл повторную проверку ${host} и контрольных адресов`);
                    continue;
                }
                const at = new Date().toISOString();
                if (candidate.id === baseFor(scope) && DEFAULT_SCOPES.includes(scope)) this.rules.delete(scope);
                else {
                    const attempts = (Number.isFinite(previousRule?.attempts) ? previousRule.attempts : 0) + 1;
                    this.rules.set(scope, this.ruleRecord(scope, {profileId: candidate.id, at}, {
                        updatedAt: at, lastVerifiedAt: at, successStreak: 0, failureStreak: 0,
                        baselineProfileId: previous, source: fromReport ? "report" : "learned",
                        category, reason: `проверка ${host} (${fromReport ? "отчёт проверки" : "авто-список"})`,
                        attempts, baselineRate: this.lastScopeRates.get(scope),
                        hosts: scope.startsWith("site:") ? this.siteHostsFor(scope) : undefined,
                        previousRule: previousRule ?? undefined,
                    }));
                }
                this.tried.delete(scope);
                this.failureSignals.delete(scope);
                this.degradationConfirm.delete(scope);
                const rollback = this.ruleRollbacks.get(scope);
                if (rollback && rollback.until > 0)
                    this.ruleRollbacks.set(scope, {...rollback, until: 0, count: 0, resolvedAt: at});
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
                pm.setHoldCleanup?.(false);
                this.tuning = false;
                let stateAfter = null;
                try { stateAfter = await this.currentStatus(); } catch { stateAfter = null; }
                if (stateAfter && ["stopped", "error"].includes(stateAfter.state)) await pm.runAfterStop?.();
                try { pm.emitStatus?.(); } catch { /* необязательно */ }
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
