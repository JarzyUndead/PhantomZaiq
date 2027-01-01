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

const {createResolver} = require("./dohResolver");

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
  // Always check for a previous crash on startup, and retry after errors.
  nrptNeedsCleanup = true;
  hostsNeedsCleanup = true;
  nrptKey = null;
  revision = 0;
  queue = Promise.resolve();
  constructor(options) {
    this.projectRoot = options.projectRoot;
    // An alternate hosts file belongs to a sandbox, never to Windows DNS.
    this.systemDns = options.hostsPath == null;
    this.hostsPath = options.hostsPath ?? defaultHostsPath();
    this.configPath = import_node_path2.default.join(options.projectRoot, "config", "dns-bypass.json");
    this.dynamicPath = import_node_path2.default.join(options.projectRoot, "core", "dns-bypass-dynamic.json");
    this.resolveDoh = options.resolveDoh ?? createResolver();
    this.isEnabled = options.isEnabled;
    this.getDisabledCategories = options.getDisabledCategories ?? (() => []);
    this.onLog = options.onLog;
  }
  async load() {
    this.appliedCategories = null;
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
  canRefreshInPlace() {
    return this.applied && this.isEnabled() && !this.lookupController &&
      this.appliedCategories === JSON.stringify(this.getDisabledCategories());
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
  /** Перепроверить динамические домены через DoH и убрать протухшие/недоступные. */
  revalidateDynamic() {
    const revision = this.revision;
    return this.enqueue(async () => {
      if (!this.dynamicDomains.size) return { checked: 0, removed: [] };
      const controller = new AbortController();
      this.lookupController = controller;
      const domains = [...this.dynamicDomains];
      const removed = [];
      let cursor = 0;
      try {
        const workers = Array.from({ length: Math.min(6, domains.length) }, async () => {
          while (cursor < domains.length && !controller.signal.aborted && revision === this.revision) {
            const domain = domains[cursor++];
            try {
              const addresses = await this.resolveDoh(domain, 2500, controller.signal);
              if (!Array.isArray(addresses) || !addresses.some((ip) => import_node_net2.default.isIPv4(ip))) removed.push(domain);
            } catch (error) {
              if (controller.signal.aborted || error?.name === "AbortError") return;
              removed.push(domain);
            }
          }
        });
        await Promise.all(workers);
      } finally {
        if (this.lookupController === controller) this.lookupController = null;
      }
      if (revision !== this.revision || controller.signal.aborted) return { checked: 0, removed: [] };
      const gone = removed.filter((domain) => this.dynamicDomains.has(domain));
      for (const domain of gone) this.dynamicDomains.delete(domain);
      if (!gone.length) return { checked: domains.length, removed: [] };
      await this.saveDynamic();
      this.onLog("info", `DNS-\u043E\u0431\u0445\u043E\u0434: \u0443\u0434\u0430\u043B\u0435\u043D\u044B \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u0435 \u0434\u0438\u043D\u0430\u043C\u0438\u0447\u0435\u0441\u043A\u0438\u0435 \u0434\u043E\u043C\u0435\u043D\u044B (${gone.length}): ${gone.slice(0, 5).join(", ")}${gone.length > 5 ? "\u2026" : ""}`);
      if (this.isEnabled()) await this.applyNow(revision);
      return { checked: domains.length, removed: gone };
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
    this.lookupController?.abort();
  }
  restore() {
    this.cancelPending();
    this.appliedCategories = null;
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
  async syncNrpt(suffixes) {
    try {
      if (suffixes.length && this.nrptServers.length) {
        const key = JSON.stringify([suffixes, this.nrptServers]);
        if (this.applied && this.nrptKey === key) return true;
        this.nrptKey = null;
        this.nrptNeedsCleanup = true;
        const installed = await this.applyNrpt(suffixes);
        if (installed) this.nrptKey = key;
        return installed;
      }
      if (this.applied && this.nrptNeedsCleanup) await this.clearNrpt();
    } catch (error) {
      this.onLog("warn", `DNS-обход: не удалось применить правила NRPT — ${error instanceof Error ? error.message : String(error)}`);
    }
    return false;
  }
  async clearNrpt() {
    this.nrptKey = null;
    const changed = await this.removeNrpt();
    this.nrptNeedsCleanup = false;
    return changed;
  }
  async applyNow(revision, candidate) {
    if (revision !== this.revision || (this.systemDns && process.platform !== "win32")) return;
    if (!this.isEnabled()) {
      await this.restoreNow();
      return;
    }
    const categories = JSON.stringify(this.getDisabledCategories());
    const active = this.effectiveEntries();
    if (active.domains.length === 0 && active.overrides.size === 0 && active.nrptSuffixes.length === 0) {
      await this.restoreNow();
      return;
    }
    // DoH providers have fixed IPs, so lookups do not depend on Windows
    // installing the rules. Always join both tasks before releasing the queue.
    const previousKey = this.nrptKey;
    const installing = this.syncNrpt(active.nrptSuffixes);
    const controller = this.lookupController = new AbortController();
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
        try {
          const addresses = candidate?.host === domain ? [candidate.address]
            : await this.resolveDoh(domain, 2500, controller.signal);
          resolved[index] = {domain, addresses};
        } catch (error) {
          if (controller.signal.aborted) return;
          resolved[index] = {domain, addresses:[]};
        }
      }
    });
    const [nrptApplied] = await Promise.all([installing, ...dohWorkers]);
    this.lookupController = null;
    if (revision !== this.revision) return;
    const nextDynamicResolved = /* @__PURE__ */ new Map();
    for (const item of resolved) {
      const ipv4 = item.addresses.filter((address) => import_node_net2.default.isIPv4(address));
      if (this.dynamicDomains.has(item.domain) && ipv4.length > 0) {
        nextDynamicResolved.set(item.domain, ipv4.slice(0, MAX_IPS_PER_DOMAIN));
      }
      // Do not pin a previously resolved address when DoH now rejects every
      // answer (expired CDN address, invalid TLS certificate or outage).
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
    this.hostsNeedsCleanup = hostsApplied;
    this.applied = hostsApplied || nrptApplied;
    this.appliedCategories = this.applied ? categories : null;
    if (hostsChanged || this.nrptKey !== previousKey) await this.flushDns();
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
      if (this.nrptNeedsCleanup) changed = await this.clearNrpt();
    } catch (error) {
      this.nrptNeedsCleanup = true;
      this.onLog(
        "warn",
        `DNS-\u043E\u0431\u0445\u043E\u0434: \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u043F\u0440\u0430\u0432\u0438\u043B\u0430 NRPT \u2014 ${error instanceof Error ? error.message : String(error)}`
      );
    }
    try {
      const original = await (0, import_promises.readFile)(this.hostsPath, "latin1");
      if (this.hostsNeedsCleanup || original.includes(BLOCK_START)) {
        const cleaned = stripManagedBlock(original);
        if (cleaned !== original) {
          await this.writeHosts(cleaned, original);
          changed = true;
        }
      }
      this.hostsNeedsCleanup = false;
    } catch (error) {
      // Keep the flag set so the next stop/startup retries the cleanup.
      this.hostsNeedsCleanup = true;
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
    throw new Error(`hosts write failed${lastError instanceof Error ? `: ${lastError.message}` : ""}`);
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
