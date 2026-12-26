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

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/dnsBypass.ts
var dnsBypass_exports = {};
__export(dnsBypass_exports, {
  DnsBypass: () => DnsBypass
});
module.exports = __toCommonJS(dnsBypass_exports);
var import_node_child_process = require("node:child_process");
var import_promises = require("node:fs/promises");
var import_node_net2 = __toESM(require("node:net"));
var import_node_os = require("node:os");
var import_node_path2 = __toESM(require("node:path"));
var import_node_util = require("node:util");

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/dohResolver.ts
var import_dns_promises = __toESM(require("node:dns/promises"));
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
    const result = await import_dns_promises.default.lookup(hostname, { family: 4 });
    if (!isPoisonedAddress(result.address)) return null;
  } catch {
  }
  const addresses = await resolveViaDoh(hostname, timeoutMs);
  const ipv4 = addresses.find((address) => import_node_net.default.isIPv4(address));
  return ipv4 ?? null;
}

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/serviceRouting.ts
var import_node_fs = require("node:fs");
var import_node_path = __toESM(require("node:path"));
function isRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function normalizeDomain(value) {
  let clean = value.trim().toLowerCase();
  if (clean.startsWith("^")) clean = clean.slice(1);
  if (clean.startsWith("*.")) clean = clean.slice(2);
  clean = clean.replace(/\.+$/, "");
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(clean)) return null;
  return clean;
}
function loadServiceDomainMap(projectRoot) {
  const map = /* @__PURE__ */ new Map();
  try {
    const raw = JSON.parse(
      (0, import_node_fs.readFileSync)(import_node_path.default.join(projectRoot, "config", "service-domains.json"), "utf8")
    );
    if (!isRecord2(raw) || !isRecord2(raw["categories"])) return map;
    for (const [category, value] of Object.entries(raw["categories"])) {
      if (!Array.isArray(value)) continue;
      const roots = value.filter((item) => typeof item === "string").map((item) => normalizeDomain(item)).filter((item) => item !== null);
      map.set(category.trim().toLowerCase(), [...new Set(roots)]);
    }
  } catch {
  }
  return map;
}
function collectDisabledRoots(categories, disabledCategories) {
  const disabled = new Set(
    disabledCategories.map((category) => category.trim().toLowerCase()).filter((item) => item.length > 0)
  );
  if (disabled.size === 0) return [];
  const owners = /* @__PURE__ */ new Map();
  for (const [category, list] of categories) {
    for (const root of list) {
      const normalized = normalizeDomain(root);
      if (normalized === null) continue;
      let categorySet = owners.get(normalized);
      if (categorySet === void 0) {
        categorySet = /* @__PURE__ */ new Set();
        owners.set(normalized, categorySet);
      }
      categorySet.add(category.trim().toLowerCase());
    }
  }
  const roots = [];
  for (const [root, categorySet] of owners) {
    let allDisabled = true;
    for (const category of categorySet) {
      if (!disabled.has(category)) {
        allDisabled = false;
        break;
      }
    }
    if (allDisabled) roots.push(root);
  }
  return roots;
}
function matchesAnyRoot(host, roots) {
  if (roots.length === 0) return false;
  const clean = normalizeDomain(host);
  if (clean === null) return false;
  for (const root of roots) {
    const normalizedRoot = normalizeDomain(root);
    if (normalizedRoot === null) continue;
    if (clean === normalizedRoot || clean.endsWith(`.${normalizedRoot}`)) return true;
  }
  return false;
}
function filterDnsEntries(domains, overrides, nrptSuffixes, disabledRoots) {
  const filteredOverrides = /* @__PURE__ */ new Map();
  for (const [domain, ips] of overrides) {
    if (!matchesAnyRoot(domain, disabledRoots)) filteredOverrides.set(domain, [...ips]);
  }
  return {
    domains: domains.filter((domain) => !matchesAnyRoot(domain, disabledRoots)),
    overrides: filteredOverrides,
    nrptSuffixes: nrptSuffixes.filter(
      (suffix) => !matchesAnyRoot(suffix.replace(/^\./, ""), disabledRoots)
    )
  };
}

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/dnsBypass.ts
var execFileAsync = (0, import_node_util.promisify)(import_node_child_process.execFile);
var BLOCK_START = "# >>> Zaiq DNS bypass (DoH) >>>";
var BLOCK_END = "# <<< Zaiq DNS bypass (DoH) <<<";
var MAX_IPS_PER_DOMAIN = 2;
var MAX_DYNAMIC_DOMAINS = 300;
function isRecord3(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function defaultHostsPath() {
  if (process.platform === "win32") {
    const root = process.env["SystemRoot"] ?? "C:\\Windows";
    return import_node_path2.default.join(root, "System32", "drivers", "etc", "hosts");
  }
  return "/etc/hosts";
}
function detectEol(text) {
  return text.includes("\r\n") ? "\r\n" : "\n";
}
function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
function stripManagedBlock(text) {
  if (!text.includes(BLOCK_START) && !text.includes(BLOCK_END)) return text;
  // Keep the original bytes outside complete blocks, including mixed line endings.
  let start = -1, keptFrom = 0, result = "";
  const malformed = () => new Error("Повреждены границы блока Zaiq в hosts. Файл оставлен без изменений.");
  for (const match of text.matchAll(/[^\n]*\n|[^\n]+$/g)) {
    const line = match[0].trim();
    if (line === BLOCK_START) {
      if (start !== -1) throw malformed();
      start = match.index;
    } else if (line === BLOCK_END) {
      if (start === -1) throw malformed();
      const after = match.index + match[0].length;
      const prefix = text.slice(keptFrom, start);
      // Remove only the separator inserted by applyNow. Never join two user lines.
      const base = prefix.replace(/\r?\n$/, "");
      result += after === text.length || !base || base.endsWith("\n") ? base : prefix;
      keptFrom = after;
      start = -1;
    }
  }
  if (start !== -1) throw malformed();
  return result + text.slice(keptFrom);
}
var DnsBypass = class {
  projectRoot;
  hostsPath;
  configPath;
  dynamicPath;
  resolveDoh;
  isEnabled;
  getDisabledCategories;
  onLog;
  serviceDomains = /* @__PURE__ */ new Map();
  domains = [];
  dynamicDomains = /* @__PURE__ */ new Set();
  dynamicResolved = /* @__PURE__ */ new Map();
  overrides = /* @__PURE__ */ new Map();
  nrptServers = [];
  nrptSuffixes = [];
  applied = false;
  revision = 0;
  queue = Promise.resolve();
  constructor(options) {
    this.projectRoot = options.projectRoot;
    // An alternate hosts file belongs to a sandbox, never to Windows DNS.
    this.systemDns = options.hostsPath == null;
    this.hostsPath = options.hostsPath ?? defaultHostsPath();
    this.configPath = import_node_path2.default.join(options.projectRoot, "config", "dns-bypass.json");
    this.dynamicPath = import_node_path2.default.join(options.projectRoot, "core", "dns-bypass-dynamic.json");
    this.resolveDoh = options.resolveDoh ?? resolveViaDoh;
    this.isEnabled = options.isEnabled;
    this.getDisabledCategories = options.getDisabledCategories ?? (() => []);
    this.onLog = options.onLog;
  }
  async load() {
    this.serviceDomains = loadServiceDomainMap(this.projectRoot);
    try {
      const raw = JSON.parse(await (0, import_promises.readFile)(this.configPath, "utf8"));
      const record = isRecord3(raw) ? raw : null;
      if (record !== null && Array.isArray(record["domains"])) {
        const domains = record["domains"].filter((item) => typeof item === "string").map((item) => item.trim().toLowerCase()).filter((item) => item.length > 0 && /^[a-z0-9.-]+$/.test(item));
        this.domains = [...new Set(domains)];
      } else {
        this.domains = [];
      }
      this.overrides = /* @__PURE__ */ new Map();
      const overrides = record?.["overrides"];
      if (isRecord3(overrides)) {
        for (const [name, value] of Object.entries(overrides)) {
          const domain = name.trim().toLowerCase();
          if (domain.length === 0 || !/^[a-z0-9.-]+$/.test(domain)) continue;
          if (!Array.isArray(value)) continue;
          const ips = value.filter((item) => typeof item === "string").map((item) => item.trim()).filter((item) => import_node_net2.default.isIPv4(item));
          if (ips.length > 0) this.overrides.set(domain, [...new Set(ips)]);
        }
      }
      const nrptServers = record?.["nrptServers"];
      this.nrptServers = Array.isArray(nrptServers) ? [...new Set(
        nrptServers.filter((item) => typeof item === "string").map((item) => item.trim()).filter((item) => import_node_net2.default.isIPv4(item))
      )] : [];
      const nrptSuffixes = record?.["nrptSuffixes"];
      const parsedSuffixes = Array.isArray(nrptSuffixes) ? nrptSuffixes.filter((item) => typeof item === "string").map((item) => item.trim().toLowerCase()).filter((item) => /^\.[a-z0-9.-]+$/.test(item)) : [];
      this.nrptSuffixes = [...new Set(parsedSuffixes)];
    } catch {
      this.domains = [];
      this.overrides = /* @__PURE__ */ new Map();
      this.nrptServers = [];
      this.nrptSuffixes = [];
    }
    try {
      const rawDynamic = JSON.parse(await (0, import_promises.readFile)(this.dynamicPath, "utf8"));
      const items = Array.isArray(rawDynamic) ? rawDynamic : isRecord3(rawDynamic) && Array.isArray(rawDynamic["domains"]) ? rawDynamic["domains"] : [];
      for (const item of items) {
        if (typeof item !== "string") continue;
        const host = normalizeDomain(item);
        if (host !== null && host.includes(".") && host.length <= 253) this.dynamicDomains.add(host);
      }
      if (this.dynamicDomains.size > MAX_DYNAMIC_DOMAINS) {
        this.dynamicDomains = new Set([...this.dynamicDomains].slice(-MAX_DYNAMIC_DOMAINS));
      }
    } catch {
      this.dynamicDomains = /* @__PURE__ */ new Set();
    }
  }
  isApplied() {
    return this.applied;
  }
  /** Статический рабочий IP для домена (если задан в overrides). */
  getOverrideAddress(hostname) {
    const clean = hostname.trim().toLowerCase().replace(/\.$/, "");
    const roots = collectDisabledRoots(this.serviceDomains, this.getDisabledCategories());
    if (matchesAnyRoot(clean, roots)) return null;
    const ips = this.overrides.get(clean);
    return ips && ips.length > 0 ? ips[0] ?? null : null;
  }
  /** Рабочий IP для домена: статический override или найденный динамически через DoH. */
  getHostAddress(hostname) {
    const clean = hostname.trim().toLowerCase().replace(/\.$/, "");
    const roots = collectDisabledRoots(this.serviceDomains, this.getDisabledCategories());
    if (matchesAnyRoot(clean, roots)) return null;
    const ips = this.overrides.get(clean);
    if (ips && ips.length > 0) return ips[0] ?? null;
    const resolved = this.dynamicResolved.get(clean);
    return resolved && resolved.length > 0 ? resolved[0] ?? null : null;
  }
  /** Динамически добавленные домены (найденные авто-обходом). */
  getDynamicDomains() {
    return [...this.dynamicDomains];
  }
  // Test the exact IP that passed HTTPS. A second DoH lookup can return a
  // different CDN endpoint. Commit only the hostname after confirmation.
  tryDynamicDomain(host, address, confirm, active) {
    const revision = this.revision;
    return this.enqueue(async () => {
      if (revision !== this.revision || !this.isEnabled() || !active() ||
          !import_node_net2.default.isIPv4(address) || normalizeDomain(host) !== host ||
          !host.includes(".") || host.length > 253 || this.domains.includes(host) ||
          this.overrides.has(host) || this.dynamicDomains.has(host) ||
          matchesAnyRoot(host, collectDisabledRoots(this.serviceDomains, this.getDisabledCategories()))) return false;
      const previous = this.dynamicDomains;
      const applied = this.applied;
      this.dynamicDomains = new Set([...previous, host].slice(-MAX_DYNAMIC_DOMAINS));
      let accepted = false;
      try {
        await this.applyNow(revision, {host,address});
        if (revision !== this.revision || !active() || this.getHostAddress(host) !== address ||
            !await confirm() || revision !== this.revision || !active() || !this.isEnabled()) return false;
        accepted = true;
        await this.saveDynamic();
        return true;
      } finally {
        if (!accepted) {
          this.dynamicDomains = previous;
          // restore() increments the revision and queues its own cleanup.
          if (revision === this.revision) {
            if (applied) await this.applyNow(revision);
            else await this.restoreNow();
          }
        }
      }
    });
  }
  /** Добавить домены в динамический DNS-обход (переживают перезапуск приложения). */
  async addDynamicDomains(hosts) {
    const roots = collectDisabledRoots(this.serviceDomains, this.getDisabledCategories());
    const added = [];
    for (const item of hosts) {
      if (typeof item !== "string") continue;
      const host = normalizeDomain(item);
      if (host === null || host.length > 253 || !host.includes(".")) continue;
      if (matchesAnyRoot(host, roots)) continue;
      if (this.domains.includes(host) || this.dynamicDomains.has(host)) continue;
      this.dynamicDomains.add(host);
      added.push(host);
    }
    if (added.length > 0) {
      if (this.dynamicDomains.size > MAX_DYNAMIC_DOMAINS) {
        this.dynamicDomains = /* @__PURE__ */ new Set([...this.dynamicDomains].slice(-MAX_DYNAMIC_DOMAINS));
      }
      await this.saveDynamic();
    }
    return added;
  }
  async saveDynamic() {
    try {
      await (0, import_promises.mkdir)(import_node_path2.default.dirname(this.dynamicPath), { recursive: true });
      const payload = { version: 1, updatedAt: new Date().toISOString(), domains: [...this.dynamicDomains] };
      const temp = `${this.dynamicPath}.tmp`;
      await (0, import_promises.writeFile)(temp, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
      await (0, import_promises.rename)(temp, this.dynamicPath);
    } catch (error) {
      this.onLog("warn", `DNS-обход: не удалось сохранить динамические домены — ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  /** Действующие domains/overrides/nrptSuffixes с учётом выключенных сервисов. */
  effectiveEntries() {
    const roots = collectDisabledRoots(this.serviceDomains, this.getDisabledCategories());
    const dynamic = [...this.dynamicDomains].filter((domain) => !this.domains.includes(domain));
    return filterDnsEntries([...this.domains, ...dynamic], this.overrides, this.nrptSuffixes, roots);
  }
  apply() {
    const revision = this.revision;
    return this.enqueue(() => this.applyNow(revision));
  }
  cancelPending() {
    this.revision++;
  }
  restore() {
    this.cancelPending();
    this.applied = false;
    return this.enqueue(() => this.restoreNow());
  }
  /** Перечитать IP и перезаписать блок, если обход уже применён. */
  refresh() {
    const revision = this.revision;
    return this.enqueue(async () => {
      if (!this.applied) return;
      await this.applyNow(revision);
    });
  }
  enqueue(task) {
    const next = this.queue.then(task).catch((error) => {
      this.onLog(
        "warn",
        `DNS-\u043E\u0431\u0445\u043E\u0434: ${error instanceof Error ? error.message : String(error)}`
      );
    });
    this.queue = next;
    return next;
  }
  async applyNow(revision, candidate) {
    if (revision !== this.revision || (this.systemDns && process.platform !== "win32")) return;
    if (!this.isEnabled()) {
      await this.restoreNow();
      return;
    }
    const active = this.effectiveEntries();
    if (active.domains.length === 0 && active.overrides.size === 0 && active.nrptSuffixes.length === 0) {
      await this.restoreNow();
      return;
    }
    let nrptApplied = false;
    try {
      if (active.nrptSuffixes.length && this.nrptServers.length)
        nrptApplied = await this.applyNrpt(active.nrptSuffixes);
      else if (this.applied)
        await this.removeNrpt();
    } catch (error) {
      this.onLog(
        "warn",
        `DNS-\u043E\u0431\u0445\u043E\u0434: \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u0438\u043C\u0435\u043D\u0438\u0442\u044C \u043F\u0440\u0430\u0432\u0438\u043B\u0430 NRPT \u2014 ${error instanceof Error ? error.message : String(error)}`
      );
    }
    const entries = [];
    for (const [domain, ips] of active.overrides) {
      for (const ip of ips.slice(0, MAX_IPS_PER_DOMAIN)) entries.push(`${ip} ${domain}`);
    }
    const dohDomains = active.domains.filter((domain) => !active.overrides.has(domain));
    const resolved = [];
    let dohCursor = 0;
    const dohWorkers = Array.from({ length: Math.min(12, dohDomains.length) }, async () => {
      while (revision === this.revision && dohCursor < dohDomains.length) {
        const index = dohCursor;
        dohCursor += 1;
        const domain = dohDomains[index];
        if (domain === void 0) break;
        resolved.push({
          domain,
          addresses: candidate?.host === domain ? [candidate.address] : await this.resolveDoh(domain)
        });
      }
    });
    await Promise.all(dohWorkers);
    if (revision !== this.revision) return;
    const nextDynamicResolved = /* @__PURE__ */ new Map();
    for (const item of resolved) {
      let ipv4 = item.addresses.filter((address) => import_node_net2.default.isIPv4(address));
      if (ipv4.length === 0 && this.dynamicDomains.has(item.domain)) {
        ipv4 = this.dynamicResolved.get(item.domain) ?? [];
      }
      if (this.dynamicDomains.has(item.domain) && ipv4.length > 0) {
        nextDynamicResolved.set(item.domain, ipv4.slice(0, MAX_IPS_PER_DOMAIN));
      }
      for (const ip of ipv4.slice(0, MAX_IPS_PER_DOMAIN)) entries.push(`${ip} ${item.domain}`);
    }
    let hostsApplied = false;
    let hostsChanged = false;
    if (entries.length === 0) {
      this.onLog("warn", "DNS-обход: DoH не вернул адресов. Удаляю прежние временные записи.");
    }
    try {
      const original = await (0, import_promises.readFile)(this.hostsPath, "latin1");
      const eol = detectEol(original);
      const base = stripManagedBlock(original);
      const block = [
        BLOCK_START,
        "# Temporary Zaiq DNS entries. Removed automatically when engine stops.",
        ...entries,
        BLOCK_END
      ].join(eol);
      const next = entries.length ? `${base}${eol}${block}${eol}` : base;
      if (next !== original) {
        await this.writeHosts(next, original);
        hostsChanged = true;
      }
      hostsApplied = entries.length > 0;
    } catch (error) {
        this.onLog(
          "warn",
          `DNS-\u043E\u0431\u0445\u043E\u0434: \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C hosts \u2014 ${error instanceof Error ? error.message : String(error)}`
        );
    }
    this.dynamicResolved = hostsApplied ? nextDynamicResolved : new Map();
    this.applied = hostsApplied || nrptApplied;
    if (hostsChanged || nrptApplied) await this.flushDns();
    if (hostsApplied || nrptApplied) {
      const parts = [];
      if (hostsApplied) parts.push(`${entries.length} записей hosts (${active.overrides.size} статических${this.dynamicResolved.size > 0 ? `, ${this.dynamicResolved.size} динамических` : ""} доменов)`);
      if (nrptApplied) parts.push(`${active.nrptSuffixes.length} \u043F\u0440\u0430\u0432\u0438\u043B NRPT \u2192 ${this.nrptServers.join(", ")}`);
      this.onLog("info", `DNS-\u043E\u0431\u0445\u043E\u0434: \u043F\u0440\u0438\u043C\u0435\u043D\u0435\u043D\u043E \u2014 ${parts.join("; ")}`);
    }
  }
  async applyNrpt(suffixes) {
    if (!this.systemDns || suffixes.length === 0 || this.nrptServers.length === 0) return false;
    const servers = this.nrptServers.map((server) => `'${server}'`).join(",");
    const rulesFile = import_node_path2.default.join((0, import_node_os.tmpdir)(), `zaiq-nrpt-${String(process.pid)}.json`);
    await (0, import_promises.writeFile)(rulesFile, JSON.stringify(suffixes), "utf8");
    const escapedRulesFile = rulesFile.replace(/'/g, "''");
    const script = [
      "$ErrorActionPreference = 'Stop'",
      `$rules = Get-Content -LiteralPath '${escapedRulesFile}' -Raw -Encoding UTF8 | ConvertFrom-Json`,
      "Get-DnsClientNrptRule | Where-Object { $_.Comment -eq 'Zaiq DNS bypass' } | Remove-DnsClientNrptRule -Force",
      `foreach ($ns in @($rules)) { Add-DnsClientNrptRule -Namespace ([string]$ns) -NameServers @(${servers}) -Comment 'Zaiq DNS bypass' | Out-Null }`
    ].join("; ");
    try {
      await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
        { windowsHide: true, timeout: 6e4 }
      );
    } finally {
      try {
        await (0, import_promises.unlink)(rulesFile);
      } catch {
      }
    }
    return true;
  }
  async removeNrpt() {
    if (!this.systemDns) return false;
    const { stdout } = await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        "$ErrorActionPreference = 'Stop'; $rules = @(Get-DnsClientNrptRule | Where-Object { $_.Comment -eq 'Zaiq DNS bypass' }); if ($rules.Count) { $rules | Remove-DnsClientNrptRule -Force; 'removed' }"
      ],
      { windowsHide: true, timeout: 15e3 }
    );
    return stdout.trim() === "removed";
  }
  async restoreNow() {
    if (this.systemDns && process.platform !== "win32") return;
    let changed = false;
    try {
      changed = await this.removeNrpt();
    } catch (error) {
      this.onLog(
        "warn",
        `DNS-\u043E\u0431\u0445\u043E\u0434: \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u043F\u0440\u0430\u0432\u0438\u043B\u0430 NRPT \u2014 ${error instanceof Error ? error.message : String(error)}`
      );
    }
    try {
      const original = await (0, import_promises.readFile)(this.hostsPath, "latin1");
      if (original.includes(BLOCK_START)) {
        const cleaned = stripManagedBlock(original);
        if (cleaned !== original) {
          await this.writeHosts(cleaned, original);
          changed = true;
        }
      }
    } catch (error) {
      this.onLog(
        "warn",
        `DNS-\u043E\u0431\u0445\u043E\u0434: \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0447\u0438\u0441\u0442\u0438\u0442\u044C hosts \u2014 ${error instanceof Error ? error.message : String(error)}`
      );
    }
    this.applied = false;
    this.dynamicResolved = /* @__PURE__ */ new Map();
    if (changed) {
      await this.flushDns();
      this.onLog("info", "DNS-\u043E\u0431\u0445\u043E\u0434: \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u044B\u0435 \u0437\u0430\u043F\u0438\u0441\u0438 hosts \u0438 \u043F\u0440\u0430\u0432\u0438\u043B\u0430 NRPT \u0443\u0434\u0430\u043B\u0435\u043D\u044B");
    }
  }
  async writeHosts(content, original) {
    const temp = `${this.hostsPath}.${require("node:crypto").randomUUID()}.tmp`;
    let lastError = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        await (0, import_promises.writeFile)(temp, content, {encoding: "latin1", flag: "wx"});
        if (await (0, import_promises.readFile)(this.hostsPath, "latin1") !== original)
          throw new Error("Файл hosts изменён другой программой, запись отменена");
        await (0, import_promises.rename)(temp, this.hostsPath);
        return;
      } catch (error) {
        if (!["EBUSY", "EACCES", "EPERM"].includes(error.code)) throw error;
        lastError = error;
      } finally {
        await (0, import_promises.unlink)(temp).catch(() => {});
      }
      await sleep(150 * (attempt + 1));
    }
    throw lastError instanceof Error ? lastError : new Error("hosts write failed");
  }
  async flushDns() {
    if (!this.systemDns) return;
    try {
      await execFileAsync("ipconfig", ["/flushdns"], { windowsHide: true, timeout: 5e3 });
    } catch {
    }
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DnsBypass
});
