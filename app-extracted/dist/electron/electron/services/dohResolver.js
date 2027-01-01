"use strict";
const dns = require("node:dns/promises");
const dnsSync = require("node:dns");
const os = require("node:os");
const https = require("node:https");
const net = require("node:net");
const CACHE_TTL_MS = 5 * 60 * 1000;
const MIN_TTL_MS = 15000;
const MAX_TTL_MS = 60 * 60 * 1000;
const MAX_RESPONSE_BYTES = 64 * 1024;
const DOH_PROVIDERS = [
    {host:"cloudflare-dns.com", ip:"1.1.1.1", path:"/dns-query"},
    {host:"dns.adguard-dns.com", ip:"94.140.14.14", path:"/resolve"},
    {host:"dns.google", ip:"8.8.8.8", path:"/resolve"},
];
const DOH_PROVIDER_PRIORITY = [1, 0, 2];

function isIpLiteral(name) { return net.isIP(name) !== 0; }
function isPoisonedAddress(ip) {
    return ip === "0.0.0.0" || ip === "::" || ip === "::1" || ip.startsWith("127.") || ip.startsWith("::ffff:127.");
}
function createFixedLookup(address, family = 4) {
    return (_hostname, options, callback) => {
        if (options.all) callback(null, [{address, family}]);
        else callback(null, address, family);
    };
}
function ttlMsOf(raw) {
    const value = Number(raw?.ttlMs);
    if (!Number.isFinite(value) || value <= 0) return CACHE_TTL_MS;
    return Math.min(MAX_TTL_MS, Math.max(MIN_TTL_MS, Math.round(value)));
}
function queryDohProvider(hostname, provider, timeoutMs, signal) {
    return new Promise((resolve, reject) => {
        const request = https.request({
            host:provider.host, servername:provider.host, lookup:createFixedLookup(provider.ip),
            path:`${provider.path}?name=${encodeURIComponent(hostname)}&type=A`,
            method:"GET", headers:{accept:"application/dns-json"},
            signal:AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
        }, response => {
            if (response.statusCode !== 200) {
                response.destroy();
                return resolve([]);
            }
            const chunks = [];
            let size = 0;
            response.on("data", chunk => {
                size += chunk.length;
                if (size > MAX_RESPONSE_BYTES) request.destroy(Error("DoH response too large"));
                else chunks.push(chunk);
            });
            response.on("error", reject);
            response.on("end", () => {
                try {
                    const records = JSON.parse(Buffer.concat(chunks).toString("utf8")).Answer;
                    const answers = Array.isArray(records) ? records.filter(item=>item?.type===1).map(item=>item.data) : [];
                    const ttls = Array.isArray(records)
                        ? records.filter(item=>item?.type===1 && Number.isFinite(item.TTL) && item.TTL > 0).map(item=>item.TTL)
                        : [];
                    if (answers.length && ttls.length) {
                        Object.defineProperty(answers, "ttlMs", {
                            value: Math.min(...ttls) * 1000, enumerable: false
                        });
                    }
                    resolve(answers);
                } catch { resolve([]); }
            });
        });
        request.on("error", reject);
        request.end();
    });
}

// Validate not only TCP:443 but also the TLS certificate for the requested
// hostname via this exact IP. A captive or poisoned IP with a foreign
// certificate must never be pinned into hosts or NRPT.
function httpsProbe(ip, timeoutMs, signal, hostname) {
    return new Promise(resolve => {
        if (signal?.aborted) return resolve(false);
        let settled = false, request = null;
        const finish = ok => {
            if (settled) return;
            settled = true;
            try { request?.destroy(); } catch { /* already closed */ }
            resolve(ok);
        };
        const timeout = AbortSignal.timeout(timeoutMs);
        const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
        const target = typeof hostname === "string" && hostname ? hostname : ip;
        try {
            request = https.request({
                host: target, servername: target, port: 443, path: "/", method: "HEAD",
                lookup: createFixedLookup(ip), agent: false, rejectUnauthorized: true,
                signal: deadline, headers: {host: target, "user-agent": "Zaiq/0.1", accept: "*/*"},
            }, response => {
                response.resume();
                response.destroy();
                finish(true);
            });
            request.on("error", () => finish(false));
            request.end();
        } catch {
            finish(false);
        }
    });
}

function remember(cache, key, value, ttlMs = CACHE_TTL_MS) {
    if (cache.size >= 1024) cache.delete(cache.keys().next().value);
    cache.set(key, {at:Date.now(), expiresAt:Date.now() + ttlMs, value});
}
function recent(cache, key) {
    const row = cache.get(key);
    if (!row) return undefined;
    if (Date.now() >= (row.expiresAt ?? row.at + CACHE_TTL_MS)) {
        cache.delete(key);
        return undefined;
    }
    return row.value;
}

// Keep caches separate for application DNS, diagnostics and automatic trials.
// A custom probe is used by tests and preserves shared per-IP probe batches.
// The production HTTPS probe also binds the cached result to the hostname,
// because a certificate is valid only for that name.
function createResolver(query = queryDohProvider, probe) {
    const secureProbe = typeof probe !== "function";
    const activeProbe = secureProbe ? httpsProbe : probe;
    const names = new Map(), ips = new Map();
    // Several CDN hostnames in one DNS update often point to the same IP.
    // Only share probes with the same cancellation lifetime.
    const batches = new WeakMap();
    const cacheKey = (hostname, ip) => secureProbe ? `${hostname}|${ip}` : ip;
    async function reachable(ip, signal, hostname) {
        const key = cacheKey(hostname, ip);
        const saved = recent(ips, key);
        if (saved !== undefined) return saved;
        let probes = batches.get(signal);
        if (!probes) batches.set(signal, probes = new Map());
        if (probes.has(key)) return probes.get(key);
        const work = Promise.resolve().then(() => activeProbe(ip, 1200, signal, hostname));
        probes.set(key, work);
        try {
            const open = await work;
            signal.throwIfAborted();
            remember(ips, key, open);
            return open;
        } finally {
            probes.delete(key);
        }
    }
    async function resolve(hostname, timeoutMs = 2500, signal) {
        const clean = hostname.trim().toLowerCase().replace(/\.$/, "");
        if (!/^[a-z0-9.-]+$/.test(clean) || isIpLiteral(clean)) return [];
        signal?.throwIfAborted();
        const cached = recent(names, clean);
        if (cached) return [...cached];
        const stop = new AbortController();
        const pending = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
        // All three requests start together. Consume them in trust order, and
        // stop waiting for slow backups once a higher-priority answer works.
        const answers = DOH_PROVIDER_PRIORITY.map(async index => {
            try { return await query(clean, DOH_PROVIDERS[index], timeoutMs, pending); }
            catch { return []; }
        });
        let availableAnswer;
        let ttlMs = CACHE_TTL_MS;
        try {
            for (const answer of answers) {
                const raw = await answer;
                pending.throwIfAborted();
                const list = [...new Set(raw.filter(ip=>typeof ip==="string" && net.isIPv4(ip) &&
                    !isPoisonedAddress(ip) && !ip.startsWith("169.254.")))];
                if (!list.length) continue;
                const ok = await Promise.all(list.map(ip => reachable(ip, signal ?? pending, clean)));
                const available = list.filter((_, i)=>ok[i]);
                if (available.length) {
                    availableAnswer = available;
                    ttlMs = ttlMsOf(raw);
                    break;
                }
            }
            pending.throwIfAborted();
            if (!availableAnswer) return [];
            remember(names, clean, availableAnswer, ttlMs);
            return [...availableAnswer];
        } finally {
            stop.abort();
        }
    }
    resolve.clear = () => {
        names.clear();
        ips.clear();
    };
    return resolve;
}
const resolveViaDoh = createResolver();
function resetDohCache() {
    resolveViaDoh.clear?.();
}
async function resolvePublicAddress(hostname, timeoutMs = 2500) {
    if (isIpLiteral(hostname)) return null;
    try {
        const result = await dns.lookup(hostname, {family:4});
        if (!isPoisonedAddress(result.address)) return null;
    } catch { /* Try the configured resolvers. */ }
    return (await resolveViaDoh(hostname, timeoutMs))[0] ?? null;
}
// Cheap network identity for change detection: active interface addresses and
// configured DNS servers. Never includes gateway credentials or user data.
function networkFingerprint(interfaces = os.networkInterfaces(), servers = dnsSync.getServers()) {
    const rows = Object.entries(interfaces).map(([name, list]) => [name, (list ?? []).filter(row => !row.internal).map(row => `${row.family}:${row.address}`).sort()]).filter(([, list]) => list.length).sort();
    return JSON.stringify({rows, servers:[...servers].map(String).sort()});
}
module.exports = {createFixedLookup, createResolver, httpsProbe, isIpLiteral, isPoisonedAddress, networkFingerprint, resetDohCache, resolvePublicAddress, resolveViaDoh};
