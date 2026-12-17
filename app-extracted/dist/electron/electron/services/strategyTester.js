"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.StrategyTester = void 0;
const DEFAULT_SETTLE_MS = 1500;
const DEFAULT_TIMEOUT_MS = 3000;
function scoreOf(passed, total) {
    if (total <= 0)
        return 0;
    return Math.round((passed / total) * 100);
}
function sleep(ms) {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}
/**
 * Последовательный автоподбор: запускает каждый профиль, ждёт стабилизации
 * и проверяет доступность целей. В конце восстанавливает исходное состояние.
 */
class StrategyTester {
    deps;
    running = false;
    cancelRequested = false;
    constructor(deps) {
        this.deps = deps;
    }
    isRunning() {
        return this.running;
    }
    cancel() {
        this.cancelRequested = true;
    }
    async run(profileIds, options = {}) {
        if (this.running)
            throw new Error("Автоподбор уже выполняется");
        const all = await this.deps.profiles.list();
        const wanted = profileIds && profileIds.length > 0 ? new Set(profileIds) : null;
        const candidates = wanted
            ? all.filter((profile) => wanted.has(profile.id))
            : all.filter((profile) => profile.builtin);
        if (candidates.length === 0)
            throw new Error("Нет профилей для тестирования");
        const settleMs = Math.max(200, options.settleMs ?? DEFAULT_SETTLE_MS);
        const timeoutMs = Math.max(500, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
        this.running = true;
        this.cancelRequested = false;
        const initial = await this.deps.processManager.getStatus();
        const startedAt = new Date().toISOString();
        const results = [];
        try {
            for (let index = 0; index < candidates.length; index += 1) {
                if (this.cancelRequested)
                    break;
                const profile = candidates[index];
                if (!profile)
                    continue;
                const started = Date.now();
                this.deps.onProgress({
                    profileId: profile.id,
                    profileName: profile.name,
                    index,
                    totalProfiles: candidates.length,
                    passed: 0,
                    failed: 0,
                    total: 0,
                    durationMs: 0,
                    score: 0,
                    error: null,
                    state: "running",
                });
                try {
                    await this.deps.processManager.start(profile.id);
                    await sleep(settleMs);
                    let report = null;
                    if (!this.cancelRequested) {
                        report = await this.deps.healthCheck.check(this.deps.loadTargets(), {
                            timeoutMs,
                            targetKeys: options.targetKeys,
                        });
                    }
                    const result = {
                        profileId: profile.id,
                        profileName: profile.name,
                        passed: report?.passed ?? 0,
                        failed: report?.failed ?? 0,
                        total: report?.total ?? 0,
                        durationMs: Date.now() - started,
                        score: report ? scoreOf(report.passed, report.total) : 0,
                        error: this.cancelRequested ? "Тестирование отменено" : null,
                    };
                    results.push(result);
                    this.deps.onProgress({
                        ...result,
                        index,
                        totalProfiles: candidates.length,
                        state: this.cancelRequested ? "error" : "done",
                    });
                    this.deps.onLog(result.score >= 100 ? "info" : "warn", `Автоподбор: ${profile.name} — ${result.score}% (${result.passed}/${result.total})`);
                }
                catch (error) {
                    const result = {
                        profileId: profile.id,
                        profileName: profile.name,
                        passed: 0,
                        failed: 0,
                        total: 0,
                        durationMs: Date.now() - started,
                        score: 0,
                        error: error instanceof Error ? error.message : String(error),
                    };
                    results.push(result);
                    this.deps.onProgress({
                        ...result,
                        index,
                        totalProfiles: candidates.length,
                        state: "error",
                    });
                    this.deps.onLog("error", `Автоподбор: ${profile.name} — ${result.error ?? "ошибка"}`);
                }
            }
        }
        finally {
            // Возвращаем исходный профиль или останавливаем процесс.
            try {
                if (initial.state === "running" && initial.profileId !== null) {
                    await this.deps.processManager.start(initial.profileId);
                }
                else {
                    await this.deps.processManager.stop();
                }
            }
            catch (error) {
                this.deps.onLog("error", `Автоподбор: не удалось восстановить исходное состояние — ${error instanceof Error ? error.message : String(error)}`);
            }
            this.running = false;
        }
        return {
            startedAt,
            finishedAt: new Date().toISOString(),
            cancelled: this.cancelRequested,
            results,
        };
    }
}
exports.StrategyTester = StrategyTester;
