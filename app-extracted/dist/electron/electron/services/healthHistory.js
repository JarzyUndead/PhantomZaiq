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
const WRITE_ROWS = 128;
/** Шаг фоновой проверки. */
exports.HISTORY_INTERVAL_MS = 10 * 60 * 1000;
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
// Reuse identical, read-only category results while loading long histories.
// The lookup tables are bounded and discarded after load; IPC returns copies.
function category(cache, name, passed, total, latencyMs) {
    let rows = cache.get(name);
    if (!rows && cache.size < 128) {
        rows = new Map();
        cache.set(name, rows);
    }
    const previous = rows?.get(latencyMs);
    if (previous && previous.passed === passed && previous.total === total) return previous;
    const row = {name, passed, total, latencyMs};
    if (rows && rows.size < 256) rows.set(latencyMs, Object.freeze(row));
    return row;
}
function parsePoint(value, cache) {
    if (!isRecord(value))
        return null;
    const { at, source, engineRunning, profileName, total, passed, avgLatencyMs, categories } = value;
    if (typeof at !== "string" || typeof total !== "number" || typeof passed !== "number")
        return null;
    const parsedCategories = [];
    if (Array.isArray(categories)) {
        for (const item of categories) {
            if (!isRecord(item)) continue;
            const {name, passed, total} = item;
            if (typeof name !== "string" || typeof passed !== "number" || typeof total !== "number") continue;
            const latencyMs = Number.isFinite(item.latencyMs) ? item.latencyMs : null;
            parsedCategories.push(category(cache, name, passed, total, latencyMs));
        }
    }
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
function appendPoints(points, items, cache) {
    if (!Array.isArray(items)) return;
    for (const item of items) {
        const point = parsePoint(item, cache);
        if (point) points.push(point);
    }
    if (points.length > MAX_POINTS) points.splice(0, points.length - MAX_POINTS);
}
function readPoints(bytes) {
    // The usual history is a compact JSON array. Decode a few hundred KiB at a
    // time instead of keeping a second, full UTF-16 copy and all the parsed rows.
    const blockSize = 256 * 1024;
    if (bytes.length > blockSize && bytes[0] === 91 && bytes.at(-1) === 93) {
        try {
            const points = [], cache = new Map();
            let start = 1;
            while (start < bytes.length - 1) {
                const marker = bytes.indexOf('},{"at":', start + blockSize);
                const end = marker < 0 ? bytes.length - 1 : marker + 1;
                appendPoints(points, JSON.parse("[" + bytes.toString("utf8", start, end) + "]"), cache);
                start = end + 1;
            }
            return points;
        } catch {
            // A nested object in imported data can resemble a point boundary.
            // Discard the partial result and validate the whole document below.
        }
    }
    const points = [];
    appendPoints(points, JSON.parse(bytes.toString("utf8")), new Map());
    return points;
}
function* historyChunks(points) {
    // Preserve the exact compact JSON format, even when upgrading an existing copy.
    for (let i=0; i<points.length; i+=WRITE_ROWS) {
        const json = JSON.stringify(points.slice(i, i+WRITE_ROWS));
        yield Buffer.from((i ? "," : "[") + json.slice(1,-1) + (i+WRITE_ROWS >= points.length ? "]" : ""));
    }
}
/** Хранит историю проверок доступности (core/history.json) и делает фоновые замеры. */
class HealthHistory {
    options;
    filePath;
    points = [];
    timer = null;
    busy = false;
    revision = 0;
    writeChain = Promise.resolve();
    constructor(options) {
        this.options = options;
        this.filePath = node_path_1.default.join(options.projectRoot, "core", "history.json");
    }
    async load() {
        try {
            this.points = readPoints(await promises_1.readFile(this.filePath));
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
        this.revision++;
        this.points = [];
        await this.persist();
    }
    /** Превращает отчёт проверки в точку истории и сохраняет её. */
    record(report, source) {
        const context = this.options.getContext();
        const byCategory = new Map();
        for (const result of report.results) {
            const entry = byCategory.get(result.category) ?? { name: result.category, passed: 0, total: 0, ms: 0, timed: 0 };
            entry.total += 1;
            if (result.status === "ok") {
                entry.passed += 1;
                if (Number.isFinite(result.latencyMs)) {
                    entry.ms += result.latencyMs;
                    entry.timed++;
                }
            }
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
            categories: [...byCategory.values()].map(({ms, timed, ...entry}) => ({
                ...entry, latencyMs: timed ? Math.round(ms / timed) : null,
            })),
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
        this.revision++;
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
        const revision = this.revision;
        const initial = this.options.getContext();
        if (this.busy || !initial.engineRunning)
            return;
        this.busy = true;
        try {
            const report = await this.options.runCheck();
            const latest = this.options.getContext();
            if (revision === this.revision && latest.engineRunning && latest.profileName === initial.profileName)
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
            const snapshot = this.points.length <= WRITE_ROWS ? JSON.stringify(this.points) : historyChunks(this.points.slice());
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
