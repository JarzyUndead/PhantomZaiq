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
async function readCompact(file, size) {
    // Reuse a single buffer, including the tail of a partially read row. Keep
    // incomplete UTF-8 characters as bytes until the next complete boundary.
    const blockSize = 256 * 1024;
    const bytes = Buffer.allocUnsafe(Math.min(blockSize, size));
    const points = [], cache = new Map();
    let position = 0, tail = 0;
    while (position < size) {
        const first = position === 0;
        const length = Math.min(size-position, bytes.length-tail);
        const {bytesRead} = await file.read(bytes, tail, length, position);
        if (bytesRead !== length || (first && bytes[0] !== 91)) return null;
        position += bytesRead;
        const filled = tail + bytesRead;
        let end = filled - 1;
        if (position === size) {
            if (bytes[end] !== 93) return null;
        } else {
            const marker = bytes.subarray(0, filled).lastIndexOf('},{"at":');
            if (marker < 0) return null;
            end = marker + 1;
        }
        const chunk = bytes.toString("utf8", first ? 1 : 0, end);
        appendPoints(points, JSON.parse(`[${chunk}]`), cache);
        tail = bytes.copy(bytes, 0, end+1, filled);
    }
    return points;
}
async function readPoints(filePath) {
    const file = await promises_1.open(filePath, "r");
    try {
        const {size} = await file.stat();
        if (size > 256 * 1024) {
            try {
                const points = await readCompact(file, size);
                if (points) return points;
            } catch {
                // A nested field in imported data may resemble a point boundary.
            }
        }
        // Positional reads above leave the file cursor at the beginning.
        const points = [];
        appendPoints(points, JSON.parse(await file.readFile("utf8")), new Map());
        return points;
    } finally {
        await file.close();
    }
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
    active = null;
    revision = 0;
    writeChain = Promise.resolve();
    constructor(options) {
        this.options = options;
        this.filePath = node_path_1.default.join(options.projectRoot, "core", "history.json");
    }
    async load() {
        try {
            this.points = await readPoints(this.filePath);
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
        this.cancel();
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
        this.options.onPoint(point, report);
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
        this.cancel();
        if (this.timer !== null)
            clearInterval(this.timer);
        this.timer = null;
    }
    /** Замер через небольшую паузу после запуска движка. */
    scheduleSoon(delayMs = 1500) {
        clearTimeout(this.soon);
        this.soon = setTimeout(() => {
            void this.tick();
        }, delayMs);
        this.soon.unref();
    }
    cancel() {
        if (!this.active) return;
        const job = this.active;
        this.active = null;
        job.controller.abort(new DOMException("Проверка отменена: состояние изменилось", "AbortError"));
        if (job.source !== "reaction") this.options.onProgress?.(null);
    }
    // A check from the dashboard, tray and scheduled sampler can overlap.
    // Share only the current run, never a completed result or a trial profile.
    checkFull(source, options = {}) {
        const context = this.options.getContext();
        const key = JSON.stringify([this.revision, context, options.timeoutMs, options.concurrency]);
        if (this.active?.key === key) {
            const job = this.active;
            if (source === "manual" || job.source === "reaction") {
                const reveal = job.source === "reaction" && source !== "reaction";
                job.source = source;
                if (reveal && job.progress) this.options.onProgress?.(job.progress);
            }
            return job.promise;
        }
        this.cancel();
        const job = {key, source, controller:new AbortController()};
        this.active = job;
        job.promise = this.runFull(job, context, options);
        return job.promise;
    }
    async runFull(job, context, options) {
        const {signal} = job.controller;
        try {
            const report = await this.options.runCheck({
                ...options, signal,
                onProgress:this.options.onProgress && (value => {
                    if (this.active !== job) return;
                    job.progress = value;
                    if (job.source !== "reaction") this.options.onProgress(value);
                }),
            });
            signal.throwIfAborted();
            if (JSON.stringify(this.options.getContext()) !== JSON.stringify(context))
                throw new DOMException("Проверка отменена: состояние изменилось", "AbortError");
            if (job.source !== "reaction") {
                if (context.engineRunning) clearTimeout(this.soon);
                this.record(report, job.source);
            }
            return report;
        } finally {
            if (this.active === job) {
                this.active = null;
                if (job.source !== "reaction") this.options.onProgress?.(null);
            }
        }
    }
    async tick() {
        if (!this.options.getContext().engineRunning) return;
        if (this.active && this.active.source !== "reaction") return;
        try {
            await this.checkFull("auto", this.options.defaults?.());
        } catch (error) {
            if (error?.name !== "AbortError")
                this.options.onLog("warn", `История доступности: проверка не удалась — ${error instanceof Error ? error.message : String(error)}`);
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
