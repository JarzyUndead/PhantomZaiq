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

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/strategyTestStore.ts
var strategyTestStore_exports = {};
__export(strategyTestStore_exports, {
  StrategyTestStore: () => StrategyTestStore
});
module.exports = __toCommonJS(strategyTestStore_exports);
var import_promises = require("node:fs/promises");
var import_node_path = __toESM(require("node:path"));
var MAX_REPORTS = 20;
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function copyScores(input) {
  if (!isRecord(input)) return {};
  const services = Object.create(null);
  for (const [name, row] of Object.entries(input).slice(0, 64)) {
    if (!/^[a-z0-9-]{1,48}$/.test(name) || !isRecord(row)) continue;
    const {passed, total} = row;
    if (Number.isInteger(total) && total > 0 && total <= 1024 &&
        Number.isInteger(passed) && passed >= 0 && passed <= total) services[name] = {passed, total};
  }
  return {services};
}
function parseResult(value) {
  if (!isRecord(value)) return null;
  const {
    profileId,
    profileName,
    passed,
    failed,
    total,
    durationMs,
    score,
    error
  } = value;
  if (typeof profileId !== "string" || typeof profileName !== "string" || typeof passed !== "number" || typeof failed !== "number" || typeof total !== "number" || typeof durationMs !== "number" || typeof score !== "number") {
    return null;
  }
  return {
    profileId,
    profileName,
    passed,
    failed,
    total,
    durationMs,
    score,
    ...copyScores(value.services),
    error: typeof error === "string" ? error : null
  };
}
function parseReport(value) {
  if (!isRecord(value)) return null;
  const { startedAt, finishedAt, cancelled, results } = value;
  if (typeof startedAt !== "string" || typeof finishedAt !== "string" || typeof cancelled !== "boolean" || !Array.isArray(results)) {
    return null;
  }
  const parsedResults = results.map(parseResult).filter((item) => item !== null);
  return {
    startedAt,
    finishedAt,
    cancelled,
    results: parsedResults
  };
}
function cloneReport(report) {
  return {
    startedAt: report.startedAt,
    finishedAt: report.finishedAt,
    cancelled: report.cancelled,
    results: report.results.map((result) => ({ ...result, ...copyScores(result.services) }))
  };
}
var StrategyTestStore = class {
  filePath;
  onLog;
  reports = [];
  writeChain = Promise.resolve();
  constructor(options) {
    this.filePath = import_node_path.default.join(options.projectRoot, "core", "strategy-tests.json");
    this.onLog = options.onLog;
  }
  async load() {
    try {
      const raw = await (0, import_promises.readFile)(this.filePath, "utf8");
      const parsed = JSON.parse(raw);
      const items = Array.isArray(parsed) ? parsed : isRecord(parsed) && Array.isArray(parsed["reports"]) ? parsed["reports"] : [];
      this.reports = items.map(parseReport).filter((report) => report !== null).slice(-MAX_REPORTS);
    } catch {
      this.reports = [];
    }
  }
  /** Последний сохранённый отчёт или null, если автоподбор ещё не запускался. */
  latest() {
    const last = this.reports[this.reports.length - 1];
    return last ? cloneReport(last) : null;
  }
  async save(report) {
    this.reports = [...this.reports, cloneReport(report)].slice(-MAX_REPORTS);
    await this.persist();
  }
  persist() {
    const data = { reports: this.reports };
    const snapshot = `${JSON.stringify(data, null, 2)}
`;
    this.writeChain = this.writeChain.then(async () => {
      await (0, import_promises.mkdir)(import_node_path.default.dirname(this.filePath), { recursive: true });
      const temp = `${this.filePath}.tmp`;
      await (0, import_promises.writeFile)(temp, snapshot, "utf8");
      await (0, import_promises.rename)(temp, this.filePath);
    }).catch((error) => {
      this.onLog(
        "warn",
        `\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442\u044B \u0430\u0432\u0442\u043E\u043F\u043E\u0434\u0431\u043E\u0440\u0430: ${error instanceof Error ? error.message : String(error)}`
      );
    });
    return this.writeChain;
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  StrategyTestStore
});
