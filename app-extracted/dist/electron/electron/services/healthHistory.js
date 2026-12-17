"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.HealthHistory = exports.HISTORY_INTERVAL_MS = void 0;
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
/** Сколько точек хранить: при шаге 10 минут это примерно двое суток. */
const MAX_POINTS = 288;
/** Шаг фоновой проверки. */
exports.HISTORY_INTERVAL_MS = 10 * 60 * 1000;
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parsePoint(value) {
    if (!isRecord(value))
        return null;
    const { at, source, engineRunning, profileName, total, passed, avgLatencyMs, categories } = value;
    if (typeof at !== "string" || typeof total !== "number" || typeof passed !== "number")
        return null;
    const parsedCategories = Array.isArray(categories)
        ? categories.flatMap((item) => {
            if (!isRecord(item))
                return [];
            const name = item["name"];
            const ok = item["passed"];
            const all = item["total"];
            if (typeof name !== "string" || typeof ok !== "number" || typeof all !== "number")
                return [];
            return [{ name, passed: ok, total: all }];
        })
        : [];
    return {
        at,
        source: source === "manual" ? "manual" : "auto",
        engineRunning: engineRunning === true,
        profileName: typeof profileName === "string" ? profileName : null,
        total,
        passed,
        avgLatencyMs: typeof avgLatencyMs === "number" ? avgLatencyMs : null,
        categories: parsedCategories,
    };
}
/** Хранит историю проверок доступности (core/history.json) и делает фоновые замеры. */
class HealthHistory {
    options;
    filePath;
    points = [];
    timer = null;
    busy = false;
    writeChain = Promise.resolve();
    constructor(options) {
        this.options = options;
        this.filePath = node_path_1.default.join(options.projectRoot, "core", "history.json");
    }
    async load() {
        try {
            const raw = await (0, promises_1.readFile)(this.filePath, "utf8");
            const parsed = JSON.parse(raw);
            const items = Array.isArray(parsed) ? parsed : [];
            this.points = items
                .map(parsePoint)
                .filter((point) => point !== null)
                .slice(-MAX_POINTS);
        }
        catch {
            this.points = [];
        }
    }
    list() {
        return [...this.points];
    }
    async clear() {
        this.points = [];
        await this.persist();
    }
    /** Превращает отчёт проверки в точку истории и сохраняет её. */
    record(report, source) {
        const context = this.options.getContext();
        const byCategory = new Map();
        for (const result of report.results) {
            const entry = byCategory.get(result.category) ?? { name: result.category, passed: 0, total: 0 };
            entry.total += 1;
            if (result.status === "ok")
                entry.passed += 1;
            byCategory.set(result.category, entry);
        }
        const latencies = report.results
            .filter((result) => result.status === "ok" && result.latencyMs !== null)
            .map((result) => result.latencyMs ?? 0);
        const avgLatencyMs = latencies.length > 0
            ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length)
            : null;
        const point = {
            at: report.finishedAt,
            source,
            engineRunning: context.engineRunning,
            profileName: context.profileName,
            total: report.total,
            passed: report.passed,
            avgLatencyMs,
            categories: [...byCategory.values()],
        };
        this.points = [...this.points, point].slice(-MAX_POINTS);
        void this.persist();
        this.options.onPoint(point);
        return point;
    }
    /** Фоновая проверка: только когда движок работает, иначе график бессмыслен. */
    start(intervalMs = exports.HISTORY_INTERVAL_MS) {
        this.stop();
        this.timer = setInterval(() => {
            void this.tick();
        }, intervalMs);
    }
    stop() {
        if (this.timer !== null)
            clearInterval(this.timer);
        this.timer = null;
    }
    /** Замер через небольшую паузу после запуска движка. */
    scheduleSoon(delayMs = 20000) {
        setTimeout(() => {
            void this.tick();
        }, delayMs);
    }
    async tick() {
        if (this.busy || !this.options.getContext().engineRunning)
            return;
        this.busy = true;
        try {
            const report = await this.options.runCheck();
            this.record(report, "auto");
        }
        catch (error) {
            this.options.onLog("warn", `История доступности: проверка не удалась — ${error instanceof Error ? error.message : String(error)}`);
        }
        finally {
            this.busy = false;
        }
    }
    persist() {
        const snapshot = JSON.stringify(this.points, null, 1);
        this.writeChain = this.writeChain
            .then(async () => {
            await (0, promises_1.mkdir)(node_path_1.default.dirname(this.filePath), { recursive: true });
            const temp = `${this.filePath}.tmp`;
            await (0, promises_1.writeFile)(temp, snapshot, "utf8");
            await (0, promises_1.rename)(temp, this.filePath);
        })
            .catch((error) => {
            this.options.onLog("warn", `Не удалось сохранить историю доступности: ${error instanceof Error ? error.message : String(error)}`);
        });
        return this.writeChain;
    }
}
exports.HealthHistory = HealthHistory;
