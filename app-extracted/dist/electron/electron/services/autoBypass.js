"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AutoBypass = void 0;
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const AUTO_LIST_RELATIVE = ["runtime", "lists", "list-auto.txt"];
const DEFAULT_OPTIONS = {
    pollIntervalMs: 2000,
    startDelayMs: 1500,
    settleMs: 1800,
    probeTimeoutMs: 4500,
    cooldownMs: 10 * 60 * 1000,
    maxCandidates: 8,
    maxAutoTunePerSession: 12,
};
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
    "stealth-4",
    "lite-prime",
    "lite-2",
    "stealth-3",
    "stealth-2",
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
    constructor(deps) {
        this.deps = deps;
        this.options = { ...DEFAULT_OPTIONS, ...(deps.options ?? {}) };
        this.filePath = node_path_1.default.join(deps.projectRoot, ...AUTO_LIST_RELATIVE);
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
    async tick() {
        const hosts = await this.readHosts();
        if (hosts === null)
            return;
        if (!this.initialized) {
            // Уже накопленные домены не перепроверяем при каждом запуске.
            this.known = new Set(hosts);
            this.initialized = true;
            return;
        }
        const nextKnown = new Set(hosts);
        for (const host of nextKnown) {
            if (this.known.has(host))
                continue;
            this.queue.push(host);
            this.deps.onLog("info", `Авто-обход: движок обнаружил блокировку ${host} и добавил домен в авто-список`);
        }
        this.known = nextKnown;
        void this.processQueue();
    }
    async processQueue() {
        if (this.processing)
            return;
        this.processing = true;
        try {
            while (this.queue.length > 0) {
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
            this.deps.onLog("warn", `Авто-обход: движок не запущен, проверка ${host} отложена`);
            return;
        }
        const first = await this.probe(host);
        if (first.status === "ok") {
            this.outcomes.set(host, { profileId: status.profileId, profileName: status.profileName, at: new Date().toISOString(), tuned: false });
            this.deps.onLog("info", `Авто-обход: ${host} открывается через «${status.profileName ?? status.profileId ?? "текущий профиль"}»`);
            return;
        }
        if (isDnsFailure(first.error)) {
            this.deps.onLog("info", `Авто-обход: ${host} не резолвится в DNS — пропускаю`);
            return;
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
        await this.findStrategy(host, status);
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
            this.outcomes.set(host, { profileId: solved.id, profileName: solved.name, at: new Date().toISOString(), tuned: true });
            this.deps.onLog("info", `Авто-обход: для ${host} подобрана рабочая стратегия «${solved.name}» (${solved.id})`);
            try {
                await this.deps.onProfileSelected?.(solved.id);
            }
            catch (error) {
                this.deps.onLog("warn", `Авто-обход: не удалось сохранить выбранный профиль — ${error instanceof Error ? error.message : String(error)}`);
            }
            return;
        }
        this.outcomes.set(host, { profileId: originalId, profileName: initial.profileName, at: new Date().toISOString(), tuned: false, failed: true });
        const current = await this.deps.processManager.getStatus();
        if (current.state === "running" && current.profileId === currentId) {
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
