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

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/serviceRouting.ts
var serviceRouting_exports = {};
__export(serviceRouting_exports, {
  collectDisabledRoots: () => collectDisabledRoots,
  filterDisabledStrategyBlocks: () => filterDisabledStrategyBlocks,
  filterDnsEntries: () => filterDnsEntries,
  filterHostlistText: () => filterHostlistText,
  loadServiceDomainMap: () => loadServiceDomainMap,
  matchesAnyRoot: () => matchesAnyRoot,
  normalizeDomain: () => normalizeDomain,
  rewriteActiveListArg: () => rewriteActiveListArg,
  writeActiveLists: () => writeActiveLists
});
module.exports = __toCommonJS(serviceRouting_exports);
var import_node_fs = require("node:fs");
var import_node_path = __toESM(require("node:path"));
var HOSTLIST_PLACEHOLDER = "domain.example.abc";
var SPECIAL_STRATEGY_CATEGORIES = {
  "Discord Voice": ["discord"],
  "Discord Media": ["discord"],
  Googlevideo: ["youtube"],
  Telegram: ["telegram"]
};
var ACTIVE_LIST_REWRITES = {
  "runtime/lists/list-main.txt": "runtime/lists/list-main-active.txt",
  "runtime/lists/list-google.txt": "runtime/lists/list-google-active.txt"
};
function isRecord(value) {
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
    if (!isRecord(raw) || !isRecord(raw["categories"])) return map;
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
function filterHostlistText(text, roots) {
  const source = text.replace(/^\uFEFF/, "");
  if (roots.length === 0) return source.endsWith("\n") ? source : `${source}
`;
  const suffixes = new Set(roots.map(normalizeDomain).filter(Boolean));
  function excluded(host) {
    for (;;) {
      if (suffixes.has(host)) return true;
      const dot = host.indexOf(".");
      if (dot === -1) return false;
      host = host.slice(dot+1);
    }
  }
  const lines = source.split(/\r?\n/);
  const kept = [];
  let hosts = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length === 0) continue;
    if (line.startsWith("#")) {
      kept.push(line);
      continue;
    }
    const host = normalizeDomain(line);
    if (host !== null && excluded(host)) continue;
    kept.push(line);
    if (host !== null) hosts += 1;
  }
  if (hosts === 0) kept.push(HOSTLIST_PLACEHOLDER);
  return `${kept.join("\n")}
`;
}
function rewriteActiveListArg(arg) {
  if (!arg.startsWith("--hostlist=")) return arg;
  const target = arg.slice("--hostlist=".length);
  const normalized = target.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
  const replacement = ACTIVE_LIST_REWRITES[normalized];
  if (replacement === void 0) return arg;
  return `--hostlist=${target.startsWith("./") ? `./${replacement}` : replacement}`;
}
function filterDisabledStrategyBlocks(args, disabledCategories) {
  const disabled = new Set(disabledCategories.map((category) => category.trim().toLowerCase()));
  const disabledNames = /* @__PURE__ */ new Set();
  for (const [name, categories] of Object.entries(SPECIAL_STRATEGY_CATEGORIES)) {
    if (categories.some((category) => disabled.has(category))) disabledNames.add(name);
  }
  if (disabledNames.size === 0) return [...args];
  const blocks = [];
  let current = [];
  for (const arg of args) {
    if (arg === "--new") {
      blocks.push(current);
      current = [];
      continue;
    }
    current.push(arg);
  }
  blocks.push(current);
  const kept = blocks.filter((block) => {
    const nameArg = block.find((arg) => arg.startsWith("--name="));
    if (nameArg === void 0) return true;
    return !disabledNames.has(nameArg.slice("--name=".length));
  });
  return kept.flatMap((block, index) => index === 0 ? block : ["--new", ...block]);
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
function countHosts(text) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0 && !line.startsWith("#") && line !== HOSTLIST_PLACEHOLDER).length;
}
function writeActiveFile(filePath, content) {
  try {
    if ((0, import_node_fs.readFileSync)(filePath, "utf8") === content) return;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const tempPath = `${filePath}.tmp`;
  (0, import_node_fs.writeFileSync)(tempPath, content, "utf8");
  try {
    (0, import_node_fs.renameSync)(tempPath, filePath);
  } catch {
    (0, import_node_fs.writeFileSync)(filePath, content, "utf8");
  }
}
function writeActiveLists(projectRoot, disabledCategories) {
  const listsDir = import_node_path.default.join(projectRoot, "runtime", "lists");
  const categories = loadServiceDomainMap(projectRoot);
  const roots = collectDisabledRoots(categories, disabledCategories);
  const mainBase = (0, import_node_fs.readFileSync)(import_node_path.default.join(listsDir, "list-main.txt"), "utf8");
  const googleBase = (0, import_node_fs.readFileSync)(import_node_path.default.join(listsDir, "list-google.txt"), "utf8");
  const mainActive = filterHostlistText(mainBase, roots);
  const googleActive = filterHostlistText(googleBase, roots);
  writeActiveFile(import_node_path.default.join(listsDir, "list-main-active.txt"), mainActive);
  writeActiveFile(import_node_path.default.join(listsDir, "list-google-active.txt"), googleActive);
  return {
    mainEntries: countHosts(mainActive),
    googleEntries: countHosts(googleActive)
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  collectDisabledRoots,
  filterDisabledStrategyBlocks,
  filterDnsEntries,
  filterHostlistText,
  loadServiceDomainMap,
  matchesAnyRoot,
  normalizeDomain,
  rewriteActiveListArg,
  writeActiveLists
});
