"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.HealthCheck = void 0;
const node_child_process_1 = require("node:child_process");
const node_https_1 = __importDefault(require("node:https"));
const node_util_1 = require("node:util");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const DEFAULT_TIMEOUT_MS = 4000;
const DEFAULT_CONCURRENCY = 4;
const MAX_CONCURRENCY = 12;
class HealthCheck {
    async check(targetsConfig, options = {}) {
        const timeoutMs = clamp(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 500, 30000);
        const concurrency = clamp(options.concurrency ?? DEFAULT_CONCURRENCY, 1, MAX_CONCURRENCY);
        const selected = this.selectTargets(targetsConfig, options.targetKeys);
        const startedAt = new Date();
        const results = await mapLimit(selected, concurrency, (target) => this.checkTarget(target, timeoutMs));
        const finishedAt = new Date();
        const passed = results.filter((result) => result.status === "ok").length;
        return {
            startedAt: startedAt.toISOString(),
            finishedAt: finishedAt.toISOString(),
            durationMs: finishedAt.getTime() - startedAt.getTime(),
            total: results.length,
            passed,
            failed: results.length - passed,
            results,
        };
    }
    /** Проверяет произвольный адрес: HTTPS-доступность или ping для IP. */
    async checkSite(host, timeoutMs = DEFAULT_TIMEOUT_MS) {
        const clean = host.trim().replace(/\s+/g, "");
        if (clean.length === 0)
            throw new Error("Укажите домен или IP-адрес");
        if (clean.length > 300)
            throw new Error("Адрес слишком длинный");
        const isIp = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(clean);
        const isUrl = /^https?:\/\//i.test(clean);
        const target = isIp
            ? { key: clean, category: "Пользовательская проверка", kind: "ping", host: clean }
            : {
                key: clean,
                category: "Пользовательская проверка",
                kind: "https",
                url: isUrl ? clean : `https://${clean}`,
            };
        return this.checkTarget(target, clamp(timeoutMs, 500, 30000));
    }
    selectTargets(config, keys) {
        if (!keys || keys.length === 0)
            return config.targets;
        const wanted = new Set(keys);
        return config.targets.filter((target) => wanted.has(target.key));
    }
    async checkTarget(target, timeoutMs) {
        const base = {
            key: target.key,
            category: target.category,
            kind: target.kind,
            target: target.kind === "https" ? target.url : target.host,
        };
        if (target.kind === "ping") {
            return { ...base, ...(await this.ping(target.host, timeoutMs)) };
        }
        return { ...base, ...(await this.probeHttps(target.url, timeoutMs)) };
    }
    async probeHttps(url, timeoutMs) {
        const started = Date.now();
        try {
            const result = await new Promise((resolve, reject) => {
                const request = node_https_1.default.request(url, {
                    method: "GET",
                    signal: AbortSignal.timeout(timeoutMs),
                    timeout: timeoutMs,
                    headers: { "user-agent": "PhantomZaiq/1.1", accept: "*/*" },
                }, (response) => {
                    const latencyMs = Date.now() - started;
                    const httpStatus = response.statusCode ?? 0;
                    response.destroy();
                    resolve({ httpStatus, latencyMs });
                });
                request.on("timeout", () => {
                    request.destroy(new Error("таймаут"));
                });
                request.on("error", reject);
                request.end();
            });
            return {
                status: result.httpStatus > 0 ? "ok" : "fail",
                latencyMs: result.latencyMs,
                httpStatus: result.httpStatus,
                error: result.httpStatus > 0 ? null : "нет HTTP-ответа",
            };
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const timeout = error?.code==="ABORT_ERR" || error?.code==="ETIMEDOUT" || message.includes("таймаут") || message.includes("timeout");
            return {
                status: timeout ? "timeout" : "fail",
                latencyMs: null,
                httpStatus: null,
                error: message,
            };
        }
    }
    async ping(host, timeoutMs) {
        const started = Date.now();
        try {
            await execFileAsync("ping", ["-n", "1", "-w", String(timeoutMs), host], { windowsHide: true, timeout: timeoutMs + 1000 });
            return {
                status: "ok",
                latencyMs: Date.now() - started,
                httpStatus: null,
                error: null,
            };
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return {
                status: /timeout|таймаут/i.test(message) ? "timeout" : "fail",
                latencyMs: null,
                httpStatus: null,
                error: message,
            };
        }
    }
}
exports.HealthCheck = HealthCheck;
function clamp(value, min, max) {
    if (!Number.isFinite(value))
        return min;
    return Math.min(max, Math.max(min, Math.round(value)));
}
async function mapLimit(items, limit, worker) {
    const results = new Array(items.length);
    let cursor = 0;
    async function run() {
        while (cursor < items.length) {
            const index = cursor;
            cursor += 1;
            const item = items[index];
            if (item === undefined || index >= items.length)
                continue;
            results[index] = await worker(item);
        }
    }
    const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
    await Promise.all(workers);
    return results.filter((item) => item !== undefined);
}
