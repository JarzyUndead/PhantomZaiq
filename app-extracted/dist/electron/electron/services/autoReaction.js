"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AutoReaction = void 0;
const MIN_INTERVAL_MS = 5000;
const MAX_INTERVAL_MS = 15 * 60 * 1000;
const MIN_COOLDOWN_MS = 30 * 1000;
const MAX_COOLDOWN_MS = 60 * 60 * 1000;
const REACTION_ACTIONS = [
    "notify",
    "restart",
    "restart-and-notify",
];
function isReactionAction(value) {
    return REACTION_ACTIONS.includes(value);
}
function clamp(value, min, max) {
    if (!Number.isFinite(value))
        return min;
    return Math.min(max, Math.max(min, Math.round(value)));
}
function mergeSettings(base, patch) {
    return {
        enabled: patch.enabled ?? base.enabled,
        intervalMs: clamp(patch.intervalMs ?? base.intervalMs, MIN_INTERVAL_MS, MAX_INTERVAL_MS),
        failureThreshold: clamp(patch.failureThreshold ?? base.failureThreshold, 1, 10),
        action: patch.action !== undefined && isReactionAction(patch.action) ? patch.action : base.action,
        cooldownMs: clamp(patch.cooldownMs ?? base.cooldownMs, MIN_COOLDOWN_MS, MAX_COOLDOWN_MS),
    };
}
/**
 * Авто-реакция на падение доступности целей.
 * По умолчанию выключена и активируется только через настройки.
 */
class AutoReaction {
    deps;
    settings;
    timer = null;
    checking = false;
    revision = 0;
    consecutiveFailures = 0;
    lastCheckAt = null;
    lastActionAt = null;
    lastAction = null;
    constructor(deps) {
        this.deps = deps;
        this.settings = mergeSettings({
            enabled: false,
            intervalMs: 60 * 1000,
            failureThreshold: 3,
            action: "restart",
            cooldownMs: 5 * 60 * 1000,
        }, deps.initialSettings);
        if (this.settings.enabled)
            this.start();
    }
    getState() {
        return {
            settings: { ...this.settings },
            running: this.timer !== null,
            lastCheckAt: this.lastCheckAt,
            consecutiveFailures: this.consecutiveFailures,
            lastActionAt: this.lastActionAt,
            lastAction: this.lastAction,
        };
    }
    configure(patch) {
        this.revision++;
        const interval=this.settings.intervalMs;
        this.settings = mergeSettings(this.settings, patch);
        if (interval!==this.settings.intervalMs && this.timer!==null)
            this.stop();
        if (this.settings.enabled)
            this.start();
        else
            this.stop();
        return this.getState();
    }
    start() {
        if (this.timer !== null)
            return;
        this.timer = setInterval(() => {
            if(this.deps.paused?.())return;
            void this.checkNow().catch((error) => {
                if (error?.name === "AbortError") return;
                this.deps.onLog("error", `Авто-реакция: ошибка проверки — ${error instanceof Error ? error.message : String(error)}`);
            });
        }, this.settings.intervalMs);
        this.timer.unref();
        this.deps.onLog("info", "Авто-реакция включена");
    }
    stop() {
        this.revision++;
        this.consecutiveFailures = 0;
        if (this.timer === null)
            return;
        clearInterval(this.timer);
        this.timer = null;
        this.deps.onLog("info", "Авто-реакция выключена");
    }
    async checkNow() {
        if (this.checking) {
            throw new Error("Проверка сети уже выполняется");
        }
        this.checking = true;
        const revision = this.revision;
        try {
            const report = await (this.deps.checkFull?.() ?? this.deps.healthCheck.check(this.deps.loadTargets()));
            if (revision !== this.revision) return report;
            this.lastCheckAt = new Date().toISOString();
            if (report.failed > 0) {
                this.consecutiveFailures += 1;
                this.deps.onLog("warn", `Авто-реакция: неудачных проверок ${report.failed} из ${report.total} (подряд: ${this.consecutiveFailures})`);
            }
            else {
                this.consecutiveFailures = 0;
            }
            if (this.timer && this.settings.enabled && !this.deps.paused?.() &&
                this.consecutiveFailures >= this.settings.failureThreshold &&
                this.cooldownPassed()) {
                await this.react(report, revision);
            }
            return report;
        }
        finally {
            this.checking = false;
        }
    }
    async react(report, revision) {
        const message = `Недоступно целей: ${report.failed} из ${report.total}`;
        this.lastActionAt = new Date().toISOString();
        this.lastAction = message;
        this.consecutiveFailures = 0;
        if (this.settings.action === "notify" || this.settings.action === "restart-and-notify") {
            this.deps.notify("PhantomZaiq: проблемы с сетью", message);
        }
        if (this.settings.action === "restart" || this.settings.action === "restart-and-notify") {
            const status = await this.deps.processManager.getStatus(false);
            if(revision !== this.revision || !this.timer || this.deps.paused?.())return;
            if (status.state !== "running") {
                this.deps.onLog("warn", "Авто-реакция: процесс не запущен, перезапуск пропущен");
                return;
            }
            const engineRevision = this.deps.processManager.revision;
            if (await this.deps.discordUdp?.()) {
                this.deps.onLog("info", "Авто-реакция: Discord использует UDP, перезапуск пропущен");
                return;
            }
            if (revision !== this.revision || !this.timer || this.deps.paused?.() ||
                engineRevision !== this.deps.processManager.revision) return;
            const profileId = status.profileId ?? this.deps.getFallbackPresetId();
            this.deps.onLog("warn", `Авто-реакция: перезапуск профиля ${profileId}`);
            await this.deps.processManager.start(profileId);
        }
        this.deps.onAction(message);
    }
    cooldownPassed() {
        if (this.lastActionAt === null)
            return true;
        const elapsed = Date.now() - Date.parse(this.lastActionAt);
        return Number.isFinite(elapsed) && elapsed >= this.settings.cooldownMs;
    }
}
exports.AutoReaction = AutoReaction;
