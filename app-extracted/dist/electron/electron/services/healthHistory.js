"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.HealthHistory = exports.HISTORY_INTERVAL_MS = void 0;
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
/** Максимум 30 суток при интервале 10 минут без ручных замеров. */
const MAX_POINTS = 4320;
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
            this.points=[];
            for(let i=items.length-1;i>=0&&this.points.length<MAX_POINTS;i--){
                const point=parsePoint(items[i]);
                if(point)this.points.push(point);
            }
            this.points.reverse();
        }
        catch {
            this.points = [];
        }
    }
    list(view, now = Date.now()) {
        if (view === "dashboard") return {count:this.points.length,recent:this.points.slice(-72)};
        if(view==="ranking"){
            const groups=new Map();
            for(const point of this.points){
                if(!point.engineRunning||!point.profileName||!point.total)continue;
                const age=now-Date.parse(point.at);
                if(!Number.isFinite(age)||age<0||age>86400000)continue;
                const row=groups.get(point.profileName)??{name:point.profileName,passed:0,total:0};
                row.passed+=point.passed;
                row.total+=point.total;
                groups.set(row.name,row);
            }
            return [...groups.values()].sort((a,b)=>b.passed/b.total-a.passed/a.total);
        }
        if (view === "network") {
            const periods=[1,7,30].map(days=>({days,count:0,passed:0,total:0,latency:0,timed:0}));
            for(const point of this.points){
                if(!point.engineRunning)continue;
                const age=now-Date.parse(point.at);
                if(!Number.isFinite(age)||age<0)continue;
                for(const period of periods){
                    if(age>period.days*86400000)continue;
                    period.count++;
                    period.passed+=point.passed;
                    period.total+=point.total;
                    if(point.avgLatencyMs!==null){
                        period.latency+=point.avgLatencyMs;
                        period.timed++;
                    }
                }
            }
            return periods.map(({latency,timed,...p})=>({...p,avgLatencyMs:timed?Math.round(latency/timed):null}));
        }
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
        this.points.push(point);
        if(this.points.length>MAX_POINTS)this.points.shift();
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
        clearTimeout(this.soon);
        if (this.timer !== null)
            clearInterval(this.timer);
        this.timer = null;
    }
    /** Замер через небольшую паузу после запуска движка. */
    scheduleSoon(delayMs = 20000) {
        clearTimeout(this.soon);
        this.soon = setTimeout(() => {
            void this.tick();
        }, delayMs);
        this.soon.unref();
    }
    async tick() {
        const initial = this.options.getContext();
        if (this.busy || !initial.engineRunning)
            return;
        this.busy = true;
        try {
            const report = await this.options.runCheck();
            const latest = this.options.getContext();
            if (latest.engineRunning && latest.profileName === initial.profileName)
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
        // Share pending writes; serialize only once the previous write has finished.
        if(this.queued)return this.writeChain;
        this.queued=true;
        this.writeChain = this.writeChain
            .then(async () => {
            this.queued=false;
            const snapshot=JSON.stringify(this.points);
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
