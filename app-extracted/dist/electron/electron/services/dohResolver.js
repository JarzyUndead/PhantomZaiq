"use strict";
const dns = require("node:dns/promises");
const https = require("node:https");
const net = require("node:net");
const CACHE_TTL_MS = 5 * 60 * 1000;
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
                    resolve(Array.isArray(records) ? records.filter(item=>item?.type===1).map(item=>item.data) : []);
                } catch { resolve([]); }
            });
        });
        request.on("error", reject);
        request.end();
    });
}
function tcpProbe(ip, timeoutMs, signal) {
    return new Promise(resolve => {
        if (signal.aborted) return resolve(false);
        const socket = net.connect({host:ip, port:443, signal});
        function finish(ok) {
            socket.destroy();
            resolve(ok);
        }
        socket.setTimeout(timeoutMs, () => finish(false));
        socket.once("connect", () => finish(true));
        socket.once("error", () => finish(false));
    });
}
function remember(cache, key, value) {
    if (cache.size >= 1024) cache.delete(cache.keys().next().value);
    cache.set(key, {at:Date.now(), value});
}
function recent(cache, key) {
    const row = cache.get(key);
    if (row && Date.now()-row.at < CACHE_TTL_MS) return row.value;
}

// Keep caches separate for application DNS, diagnostics and automatic trials.
function createResolver(query = queryDohProvider, probe = tcpProbe) {
    const names = new Map(), ips = new Map();
    // Several CDN hostnames in one DNS update often point to the same IP.
    // Only share probes with the same cancellation lifetime.
    const batches = new WeakMap();
    async function reachable(ip, signal) {
        const saved = recent(ips, ip);
        if (saved !== undefined) return saved;
        let probes = batches.get(signal);
        if (!probes) batches.set(signal, probes = new Map());
        if (probes.has(ip)) return probes.get(ip);
        const work = probe(ip, 1200, signal);
        probes.set(ip, work);
        try {
            const open = await work;
            signal.throwIfAborted();
            remember(ips, ip, open);
            return open;
        } finally {
            probes.delete(ip);
        }
    }
    return async function resolve(hostname, timeoutMs = 2500, signal) {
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
        let fallback;
        try {
            for (const answer of answers) {
                const raw = await answer;
                pending.throwIfAborted();
                const list = [...new Set(raw.filter(ip=>typeof ip==="string" && net.isIPv4(ip) &&
                    !isPoisonedAddress(ip) && !ip.startsWith("169.254.")))];
                if (!list.length) continue;
                fallback ??= list;
                const ok = await Promise.all(list.map(ip => reachable(ip, signal ?? pending)));
                const available = list.filter((_, i)=>ok[i]);
                if (available.length) {
                    fallback = available;
                    break;
                }
            }
            pending.throwIfAborted();
            if (!fallback) return [];
            remember(names, clean, fallback);
            return [...fallback];
        } finally {
            stop.abort();
        }
    };
}
const resolveViaDoh = createResolver();
async function resolvePublicAddress(hostname, timeoutMs = 2500) {
    if (isIpLiteral(hostname)) return null;
    try {
        const result = await dns.lookup(hostname, {family:4});
        if (!isPoisonedAddress(result.address)) return null;
    } catch { /* Try the configured resolvers. */ }
    return (await resolveViaDoh(hostname, timeoutMs))[0] ?? null;
}
module.exports = {createFixedLookup, createResolver, isIpLiteral, isPoisonedAddress, resolvePublicAddress, resolveViaDoh};
