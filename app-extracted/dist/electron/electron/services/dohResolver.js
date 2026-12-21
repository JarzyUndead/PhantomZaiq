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

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/dohResolver.ts
var dohResolver_exports = {};
__export(dohResolver_exports, {
  createFixedLookup: () => createFixedLookup,
  isIpLiteral: () => isIpLiteral,
  isPoisonedAddress: () => isPoisonedAddress,
  resolvePublicAddress: () => resolvePublicAddress,
  resolveViaDoh: () => resolveViaDoh
});
module.exports = __toCommonJS(dohResolver_exports);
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
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  createFixedLookup,
  isIpLiteral,
  isPoisonedAddress,
  resolvePublicAddress,
  resolveViaDoh
});
