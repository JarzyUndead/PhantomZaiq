"use strict";
const {promisify} = require("node:util");
const execFileAsync = promisify(require("node:child_process").execFile);
const dns = require("node:dns/promises");
const net = require("node:net");
const https = require("node:https");
const http = require("node:http");
const {createResolver, createFixedLookup, isPoisonedAddress} = require("./dohResolver");

const DEFAULT_TIMEOUT_MS = 4000;
const DEFAULT_CONCURRENCY = 16;
const MAX_CONCURRENCY = 32;
function clamp(value, min, max) {
    return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : min;
}
function classifyFailure(error) {
    const message = error instanceof Error ? error.message : String(error ?? "");
    const code = typeof error?.code === "string" ? error.code : "";
    const text = `${code} ${message}`;
    if (error?.name === "AbortError" || error?.name === "TimeoutError" || error?.killed ||
        /timeout|таймаут|ETIMEDOUT/i.test(text)) return "timeout";
    if (/ENOTFOUND|EAI_AGAIN|ENODATA|ERR_NAME_NOT_RESOLVED|getaddrinfo/i.test(text)) return "dns";
    if (/ERR_SSL|ERR_TLS|EPROTO|CERT|SSL routines|certificate|handshake|socket hang up/i.test(text)) return "tls";
    if (/ECONNREFUSED|ECONNRESET|ECONNABORTED|EPIPE|ECONNCLOSED/i.test(text)) return "tcp";
    if (/ENETUNREACH|EHOSTUNREACH|ENETDOWN|ENETRESET|EADDRNOTAVAIL|network is unreachable|no route/i.test(text)) return "network";
    return "network";
}
function classifyHttpStatus(status) {
    if (!Number.isFinite(status) || status <= 0) return "network";
    // Policy answers (DPI/geo/bot pages) are failures, but not proof of a
    // DPI block until confirmed by a second observation.
    if (status === 401 || status === 403 || status === 407 || status === 429 || status === 451) return "policy";
    if (status === 511) return "captive";
    if (status >= 500) return "http";
    return null;
}
function failure(error) {
    const message = error instanceof Error ? error.message : String(error);
    const type = classifyFailure(error);
    const timeout = type === "timeout";
    return {status:timeout ? "timeout" : "fail", latencyMs:null, ttfbMs:null, httpStatus:null, failureType:type, error:timeout ? "таймаут" : message};
}

// Supply the OS answers directly to the socket, preserving all address
// families. The request's deadline also covers DNS and the optional fallback.
function createLookup(resolveDoh, timeoutMs, signal) {
    return (host, options, callback) => {
        async function lookup() {
            let rows = [], error;
            try {
                rows = await dns.lookup(host, {all:true, verbatim:true, hints:options.hints});
            } catch (e) { error = e; }
            signal.throwIfAborted();
            const ipv4 = rows.find(row=>row.family===4);
            if (!ipv4 || isPoisonedAddress(ipv4.address)) {
                const [address] = await resolveDoh(host, Math.min(2500, timeoutMs), signal);
                if (address) return [{address, family:4}];
            }
            if (!rows.length) throw error ?? Error("ENOTFOUND");
            return rows;
        }
        lookup().then(rows=>{
            if (options.all) callback(null, rows);
            else callback(null, rows[0].address, rows[0].family);
        }, callback);
    };
}

// Publish only complete service groups. A green dot must cover every address
// of that service, including slower media servers.
function progressFor(targets, publish) {
    const groups = new Map();
    for (const {category} of targets) {
        if (!groups.has(category)) groups.set(category, {name:category, total:0, done:0, passed:0, ms:0, timed:0});
        groups.get(category).total++;
    }
    let completed = 0, timer;
    const send = () => {
        timer = undefined;
        const categories = [];
        for (const {name, total, done, passed, ms, timed} of groups.values()) {
            if (done===total) categories.push({name, total, passed, latencyMs:timed ? Math.round(ms/timed) : null});
        }
        publish({completed, total:targets.length, categories});
    };
    send();
    return {
        add(result) {
            const row = groups.get(result.category);
            row.done++;
            completed++;
            if (result.status==="ok") {
                row.passed++;
                if (Number.isFinite(result.latencyMs)) {
                    row.ms += result.latencyMs;
                    row.timed++;
                }
            }
            timer ??= setTimeout(send, 80);
        },
        close() { clearTimeout(timer); }
    };
}

class HealthCheck {
    constructor(deps = {}) {
        this.getStaticHost = deps.getStaticHost;
        this.resolveDoh = deps.resolveDoh ?? createResolver();
    }
    async check(targetsConfig, options = {}) {
        const timeoutMs = clamp(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 500, 30000);
        const limit = clamp(options.concurrency ?? DEFAULT_CONCURRENCY, 1, MAX_CONCURRENCY);
        const targets = this.selectTargets(targetsConfig, options.targetKeys);
        const startedAt = new Date();
        const failFast = options.failFast > 0 ? options.failFast : Infinity;
        const {signal} = options;
        signal?.throwIfAborted();
        const progress = options.onProgress && progressFor(targets, options.onProgress);
        const results = [];
        let cursor = 0, failed = 0;
        const run = async () => {
            while (cursor<targets.length && failed<failFast) {
                signal?.throwIfAborted();
                const index = cursor++;
                const result = await this.checkTarget(targets[index], timeoutMs, {fresh:options.fresh===true, signal});
                signal?.throwIfAborted();
                if (result.status!=="ok") failed++;
                results[index] = result;
                progress?.add(result);
            }
        };
        try {
            await Promise.all(Array.from({length:Math.min(limit, targets.length)}, run));
        } finally {
            progress?.close();
        }
        const finishedAt = new Date();
        return {
            startedAt:startedAt.toISOString(), finishedAt:finishedAt.toISOString(),
            durationMs:finishedAt.getTime()-startedAt.getTime(),
            total:results.length, passed:results.length-failed, failed, results
        };
    }
    async checkSite(host, timeoutMs = DEFAULT_TIMEOUT_MS, options = {}) {
        const clean = host.trim();
        if (/\s/.test(clean)) throw Error("Адрес не должен содержать пробелы");
        if (!clean) throw Error("Укажите домен или IP-адрес");
        if (clean.length>300) throw Error("Адрес слишком длинный");
        const target = {key:clean, category:"Пользовательская проверка"};
        if (net.isIP(clean)) Object.assign(target, {kind:"ping",host:clean});
        else Object.assign(target, {kind:"https",url:/^https?:\/\//i.test(clean) ? clean : `https://${clean}`});
        return this.checkTarget(target, clamp(timeoutMs,500,30000), options);
    }
    selectTargets(config, keys) {
        if (!keys?.length) return config.targets;
        const wanted = new Set(keys);
        return config.targets.filter(target=>wanted.has(target.key));
    }
    async checkTarget({key, category, kind, url, host}, timeoutMs, options) {
        const ping = kind==="ping";
        const result = ping ? await this.ping(host, timeoutMs, options?.signal)
            : await this.probeHttps(url, timeoutMs, options);
        return {key, category, kind, target:ping ? host : url, ...result};
    }
    async probeHttps(url, timeoutMs, {fresh = false, address, signal} = {}) {
        const started = Date.now();
        try {
            const parsed = new URL(url);
            if (!["http:", "https:"].includes(parsed.protocol)) throw Error("Ожидается HTTP или HTTPS");
            const transport = parsed.protocol==="http:" ? http : https;
            const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
            const fixed = address ?? (fresh ? null : this.getStaticHost?.(hostname));
            const deadline = AbortSignal.timeout(timeoutMs);
            const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
            // Auto and comparison trials use a fresh connection through the
            // current system DNS. Never redirect a failed trial via DoH.
            const lookup = fixed ? createFixedLookup(fixed, net.isIP(fixed) || 4)
                : fresh ? undefined : createLookup(this.resolveDoh, timeoutMs, requestSignal);
            const outcome = await new Promise((resolve, reject)=>{
                const request = transport.request({
                    protocol:parsed.protocol, hostname, port:parsed.port || (transport===http ? 80 : 443),
                    path:parsed.pathname+parsed.search, method:"GET", lookup, signal:requestSignal,
                    ...(fresh ? {agent:false} : {}),
                    headers:{"user-agent":"Zaiq/0.1", accept:"*/*"}
                }, response=>{
                    const code = response.statusCode ?? 0;
                    const ttfbMs = Date.now()-started;
                    response.destroy();
                    resolve({code, ttfbMs});
                });
                request.on("error", reject);
                request.end();
            });
            const httpStatus = outcome.code;
            const failureType = httpStatus > 0 ? classifyHttpStatus(httpStatus) : "network";
            const ok = httpStatus > 0 && failureType === null;
            return {status:ok ? "ok" : "fail", latencyMs:Date.now()-started,
                ttfbMs:outcome.ttfbMs, httpStatus, failureType,
                error:ok ? null : httpStatus<=0 ? "нет HTTP-ответа" : `HTTP ${httpStatus}`};
        } catch (error) { return failure(error); }
    }
    async ping(host, timeoutMs, signal) {
        const started = Date.now();
        try {
            await execFileAsync("ping", ["-n", "1", "-w", String(timeoutMs), host],
                {windowsHide:true, timeout:timeoutMs+1000, signal});
            return {status:"ok", latencyMs:Date.now()-started, ttfbMs:null, httpStatus:null, failureType:null, error:null};
        } catch (error) { return failure(error); }
    }
}
module.exports = {HealthCheck, DEFAULT_CONCURRENCY, classifyFailure, classifyHttpStatus, failure};
