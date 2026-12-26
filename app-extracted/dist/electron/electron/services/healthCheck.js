"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/healthCheck.ts
var healthCheck_exports = {};
__export(healthCheck_exports, {
  HealthCheck: () => HealthCheck
});
module.exports = __toCommonJS(healthCheck_exports);
var import_node_child_process = require("node:child_process");
var import_node_https2 = __toESM(require("node:https"));
var import_node_util = require("node:util");

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/dohResolver.ts
var import_promises = __toESM(require("node:dns/promises"));
var import_node_https = __toESM(require("node:https"));
var import_node_net = __toESM(require("node:net"));
var DOH_HOST = "cloudflare-dns.com";
var DOH_SERVER_IP = "1.1.1.1";
var CACHE_TTL_MS = 5 * 60 * 1e3;
var MAX_RESPONSE_BYTES = 64 * 1024;
var dohCache = /* @__PURE__ */ new Map();
function isIpLiteral(hostname) {
  return import_node_net.default.isIP(hostname) !== 0;
}
function isPoisonedAddress(address) {
  return address === "0.0.0.0" || address === "::" || address === "::1" || address.startsWith("127.") || address.startsWith("::ffff:127.");
}
function createFixedLookup(address, family = 4) {
  return (_hostname, options, callback) => {
    if (options.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseDohAnswers(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed["Answer"])) return [];
  const addresses = [];
  for (const item of parsed["Answer"]) {
    if (!isRecord(item)) continue;
    if (item["type"] !== 1) continue;
    const data = item["data"];
    if (typeof data === "string" && import_node_net.default.isIPv4(data) && !addresses.includes(data)) {
      addresses.push(data);
    }
  }
  return addresses;
}
function queryDohOnce(hostname, pinCloudflare, timeoutMs) {
  return new Promise((resolve, reject) => {
    const path = `/dns-query?name=${encodeURIComponent(hostname)}&type=A`;
    const request = import_node_https.default.request(
      {
        host: DOH_HOST,
        servername: DOH_HOST,
        path,
        method: "GET",
        headers: { accept: "application/dns-json" },
        timeout: timeoutMs,
        ...pinCloudflare ? { lookup: createFixedLookup(DOH_SERVER_IP, 4) } : {}
      },
      (response) => {
        if ((response.statusCode ?? 0) !== 200) {
          response.resume();
          reject(new Error(`DoH HTTP ${response.statusCode ?? 0}`));
          return;
        }
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
          if (body.length > MAX_RESPONSE_BYTES) {
            request.destroy(new Error("DoH \u043E\u0442\u0432\u0435\u0442 \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u0431\u043E\u043B\u044C\u0448\u043E\u0439"));
          }
        });
        response.on("end", () => {
          resolve(parseDohAnswers(body));
        });
        response.on("error", reject);
      }
    );
    request.on("timeout", () => {
      request.destroy(new Error("DoH \u0442\u0430\u0439\u043C\u0430\u0443\u0442"));
    });
    request.on("error", reject);
    request.end();
  });
}
var DOH_PROVIDERS = [
  { host: "cloudflare-dns.com", ip: "1.1.1.1", path: (name) => `/dns-query?name=${encodeURIComponent(name)}&type=A` },
  { host: "dns.adguard-dns.com", ip: "94.140.14.14", path: (name) => `/resolve?name=${encodeURIComponent(name)}&type=A` },
  { host: "dns.google", ip: "8.8.8.8", path: (name) => `/resolve?name=${encodeURIComponent(name)}&type=A` }
];
// Порядок доверия: AdGuard DoH (94.140.14.14) не подменяется провайдерами РФ и отдаёт
// рабочие зарубежные edge-IP; Cloudflare/Google используются только как резерв.
var DOH_PROVIDER_PRIORITY = [1, 0, 2];
var tcpCache = /* @__PURE__ */ new Map();
function queryDohProvider(hostname, provider, timeoutMs) {
  return new Promise((resolve, reject) => {
    const request = import_node_https.default.request(
      {
        host: provider.host,
        servername: provider.host,
        path: provider.path(hostname),
        method: "GET",
        headers: { accept: "application/dns-json" },
        timeout: timeoutMs,
        lookup: createFixedLookup(provider.ip, 4)
      },
      (response) => {
        if ((response.statusCode ?? 0) !== 200) {
          response.resume();
          reject(new Error(`DoH HTTP ${response.statusCode ?? 0}`));
          return;
        }
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
          if (body.length > MAX_RESPONSE_BYTES) request.destroy(new Error("DoH response too large"));
        });
        response.on("end", () => resolve(parseDohAnswers(body)));
        response.on("error", reject);
      }
    );
    request.on("timeout", () => request.destroy(new Error("DoH timeout")));
    request.on("error", reject);
    request.end();
  });
}
function tcpProbe(ip, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = import_node_net.default.connect({ host: ip, port });
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}
async function reachableIps(addresses, timeoutMs = 1200) {
  const checks = await Promise.all(addresses.map(async (ip) => {
    const cached = tcpCache.get(ip);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return { ip, ok: cached.ok };
    const ok = await tcpProbe(ip, 443, timeoutMs);
    tcpCache.set(ip, { at: Date.now(), ok });
    return { ip, ok };
  }));
  return checks.filter((row) => row.ok).map((row) => row.ip);
}
async function resolveViaDoh(hostname, timeoutMs = 2500) {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (clean.length === 0 || isIpLiteral(clean)) return [];
  if (!/^[a-z0-9.-]+$/.test(clean)) return [];
  const cached = dohCache.get(clean);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return [...cached.addresses];
  const results = await Promise.allSettled(DOH_PROVIDERS.map((provider) => queryDohProvider(clean, provider, timeoutMs)));
  const providerLists = [];
  for (const index of DOH_PROVIDER_PRIORITY) {
    const result = results[index];
    if (result.status !== "fulfilled") continue;
    const list = [];
    for (const ip of result.value) {
      if (!import_node_net.default.isIPv4(ip)) continue;
      if (ip === "0.0.0.0" || ip.startsWith("127.") || ip.startsWith("169.254.")) continue;
      if (!list.includes(ip)) list.push(ip);
    }
    if (list.length > 0) providerLists.push(list);
  }
  let addresses = [];
  if (providerLists.length > 0) {
    addresses = providerLists[0];
    for (const list of providerLists) {
      let reachable = [];
      try {
        reachable = await reachableIps(list, 1200);
      } catch {
        reachable = [];
      }
      if (reachable.length > 0) {
        addresses = reachable;
        break;
      }
    }
    dohCache.set(clean, { at: Date.now(), addresses });
  }
  return addresses;
}
async function resolvePublicAddress(hostname, timeoutMs = 2500) {
  if (isIpLiteral(hostname)) return null;
  try {
    const result = await import_promises.default.lookup(hostname, { family: 4 });
    if (!isPoisonedAddress(result.address)) return null;
  } catch {
  }
  const addresses = await resolveViaDoh(hostname, timeoutMs);
  const ipv4 = addresses.find((address) => import_node_net.default.isIPv4(address));
  return ipv4 ?? null;
}

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/healthCheck.ts
var execFileAsync = (0, import_node_util.promisify)(import_node_child_process.execFile);
var DEFAULT_TIMEOUT_MS = 4e3;
var DEFAULT_CONCURRENCY = 4;
var MAX_CONCURRENCY = 32;
var HealthCheck = class {
  getStaticHost;
  constructor(deps = {}) {
    this.getStaticHost = deps.getStaticHost ?? null;
  }
  async check(targetsConfig, options = {}) {
    const timeoutMs = clamp(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 500, 3e4);
    const concurrency = clamp(options.concurrency ?? DEFAULT_CONCURRENCY, 1, MAX_CONCURRENCY);
    const selected = this.selectTargets(targetsConfig, options.targetKeys);
    const startedAt = /* @__PURE__ */ new Date();
    const failFast = typeof options.failFast === "number" && options.failFast > 0 ? options.failFast : null;
    let failedCount = 0;
    let stopLaunching = false;
    const results = await mapLimit(
      selected,
      concurrency,
      async (target) => {
        const result = await this.checkTarget(target, timeoutMs, {fresh:options.fresh === true});
        if (result.status !== "ok") {
          failedCount += 1;
          if (failFast !== null && failedCount >= failFast) stopLaunching = true;
        }
        return result;
      },
      () => stopLaunching
    );
    const finishedAt = /* @__PURE__ */ new Date();
    const passed = results.filter((result) => result.status === "ok").length;
    return {
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      total: results.length,
      passed,
      failed: results.length - passed,
      results
    };
  }
  /** Проверяет произвольный адрес: HTTPS-доступность или ping для IP. */
  async checkSite(host, timeoutMs = DEFAULT_TIMEOUT_MS, options = {}) {
    const clean = host.trim();
    if (/\s/.test(clean)) throw new Error("Адрес не должен содержать пробелы");
    if (clean.length === 0) throw new Error("\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0434\u043E\u043C\u0435\u043D \u0438\u043B\u0438 IP-\u0430\u0434\u0440\u0435\u0441");
    if (clean.length > 300) throw new Error("\u0410\u0434\u0440\u0435\u0441 \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u0434\u043B\u0438\u043D\u043D\u044B\u0439");
    const isIp = import_node_net.default.isIP(clean) !== 0;
    const isUrl = /^https?:\/\//i.test(clean);
    const target = isIp ? { key: clean, category: "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C\u0441\u043A\u0430\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430", kind: "ping", host: clean } : {
      key: clean,
      category: "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C\u0441\u043A\u0430\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430",
      kind: "https",
      url: isUrl ? clean : `https://${clean}`
    };
    return this.checkTarget(target, clamp(timeoutMs, 500, 3e4), options);
  }
  selectTargets(config, keys) {
    if (!keys || keys.length === 0) return config.targets;
    const wanted = new Set(keys);
    return config.targets.filter((target) => wanted.has(target.key));
  }
  async checkTarget(target, timeoutMs, options) {
    const base = {
      key: target.key,
      category: target.category,
      kind: target.kind,
      target: target.kind === "https" ? target.url : target.host
    };
    if (target.kind === "ping") {
      return { ...base, ...await this.ping(target.host, timeoutMs) };
    }
    return { ...base, ...await this.probeHttps(target.url, timeoutMs, options) };
  }
  async probeHttps(url, timeoutMs, {fresh = false, address} = {}) {
    const started = Date.now();
    try {
      const parsed = new URL(url);
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Ожидается HTTP или HTTPS");
      const http = parsed.protocol === "http:";
      const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
      const staticAddress = address ?? (fresh ? null : this.getStaticHost?.(hostname)) ?? null;
      // Trials must use the DNS visible to apps and a new connection through
      // the active rule. A per-request DoH fallback could hide a DNS failure.
      const dohAddress = staticAddress ?? (fresh ? null : await resolvePublicAddress(hostname, Math.min(2500, timeoutMs)));
      const requestTimeout = Math.max(500, timeoutMs - (Date.now() - started));
      const result = await new Promise((resolve, reject) => {
        const transport = http ? require("node:http") : import_node_https2.default;
        const request = transport.request(
          {
            protocol: parsed.protocol,
            hostname,
            port: parsed.port || (http ? 80 : 443),
            path: `${parsed.pathname}${parsed.search}`,
            method: "GET",
            timeout: requestTimeout,
            signal: AbortSignal.timeout(requestTimeout),
            ...fresh ? {agent:false} : {},
            headers: { "user-agent": "Zaiq/0.1", accept: "*/*" },
            ...dohAddress !== null ? { lookup: createFixedLookup(dohAddress, 4) } : {}
          },
          (response) => {
            const latencyMs = Date.now() - started;
            const httpStatus = response.statusCode ?? 0;
            response.destroy();
            resolve({ httpStatus, latencyMs });
          }
        );
        request.on("timeout", () => {
          request.destroy(new Error("\u0442\u0430\u0439\u043C\u0430\u0443\u0442"));
        });
        request.on("error", reject);
        request.end();
      });
      return {
        status: result.httpStatus > 0 ? "ok" : "fail",
        latencyMs: result.latencyMs,
        httpStatus: result.httpStatus,
        error: result.httpStatus > 0 ? null : "\u043D\u0435\u0442 HTTP-\u043E\u0442\u0432\u0435\u0442\u0430"
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const timeout = error?.name === "AbortError" || message.includes("\u0442\u0430\u0439\u043C\u0430\u0443\u0442") || message.includes("timeout");
      return {
        status: timeout ? "timeout" : "fail",
        latencyMs: null,
        httpStatus: null,
        error: message
      };
    }
  }
  async ping(host, timeoutMs) {
    const started = Date.now();
    try {
      await execFileAsync(
        "ping",
        ["-n", "1", "-w", String(timeoutMs), host],
        { windowsHide: true, timeout: timeoutMs + 1e3 }
      );
      return {
        status: "ok",
        latencyMs: Date.now() - started,
        httpStatus: null,
        error: null
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        status: /timeout|таймаут/i.test(message) ? "timeout" : "fail",
        latencyMs: null,
        httpStatus: null,
        error: message
      };
    }
  }
};
function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}
async function mapLimit(items, limit, worker, shouldStop) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      if (shouldStop?.()) break;
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (item === void 0 || index >= items.length) continue;
      results[index] = await worker(item);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(workers);
  return results.filter((item) => item !== void 0);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  HealthCheck
});
