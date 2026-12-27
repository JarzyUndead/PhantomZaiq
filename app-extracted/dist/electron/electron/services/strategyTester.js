"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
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
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// ../../../AppData/Local/Temp/opencode/orig-zaiq-src/electron/services/strategyTester.ts
var strategyTester_exports = {};
__export(strategyTester_exports, {
  StrategyTester: () => StrategyTester
});
module.exports = __toCommonJS(strategyTester_exports);
var DEFAULT_SETTLE_MS = 250;
var DEFAULT_TIMEOUT_MS = 1500;
var FAST_STAGE_TIMEOUT_MS = 1e3;
var FAST_CONCURRENCY = 16;
var FAST_STAGE_MIN_PASSED = 4;
var STAGE2_FAIL_FAST = 2;
var FAST_TARGET_KEYS = [
  "DiscordMain",
  "DiscordGateway",
  "DiscordCDN",
  "DiscordUpdates",
  "YouTubeWeb",
  "YouTubeShort",
  "YouTubeImage",
  "YouTubeVideoRedirect",
  "GoogleMain",
  "CloudflareWeb",
  "InstagramWeb",
  "InstagramAPI",
  "InstagramCDN",
  "InstagramCaptcha",
  "ThreadsMain",
  "ThreadsNet",
  "XMain",
  "XAPI",
  "XCDN",
  "TelegramWeb",
  "TikTokWeb",
  "TikTokCDN",
  "SteamStore",
  "SteamImage"
];
var FAST_STAGE_KEYS = [
  "DiscordMain",
  "YouTubeWeb",
  "InstagramWeb",
  "ThreadsMain",
  "XMain"
];
function scoreOf(passed, total) {
  if (total <= 0) return 0;
  return Math.round(passed / total * 100);
}
function serviceScores(report) {
  const services = Object.create(null);
  for (const result of report?.results ?? []) {
    if (!result.category || result.kind === "ping" || result.skipped) continue;
    const row = services[result.category] ??= {passed:0, total:0};
    row.total++;
    if (result.status === "ok") row.passed++;
  }
  return services;
}
const {setTimeout: sleep} = require("node:timers/promises");
function mergeReports(first, second) {
  const results = [...first.results, ...second.results];
  const passed = results.filter((result) => result.status === "ok").length;
  return {
    startedAt: first.startedAt,
    finishedAt: second.finishedAt,
    durationMs: Math.max(0, new Date(second.finishedAt).getTime() - new Date(first.startedAt).getTime()),
    total: results.length,
    passed,
    failed: results.length - passed,
    results
  };
}
function fillSkipped(report, allTargets, reason) {
  const checked = new Set(report.results.map((result) => result.key));
  const skipped = allTargets.filter((target) => !checked.has(target.key)).map((target) => ({
    key: target.key,
    category: target.category,
    kind: target.kind,
    target: target.kind === "https" ? target.url : target.host,
    status: "fail",
    skipped: true,
    latencyMs: null,
    httpStatus: null,
    error: reason
  }));
  if (skipped.length === 0) return report;
  const results = [...report.results, ...skipped];
  const passed = results.filter((result) => result.status === "ok").length;
  return {
    ...report,
    total: results.length,
    passed,
    failed: results.length - passed,
    results
  };
}
var StrategyTester = class {
  deps;
  running = false;
  cancelRequested = false;
  constructor(deps) {
    this.deps = deps;
  }
  isRunning() {
    return this.running;
  }
  cancel({stopEngine = false} = {}) {
    this.cancelRequested = true;
    if (stopEngine) this.skipRestore = true;
    this.controller?.abort();
  }
  async run(profileIds, options = {}) {
    if (this.running) throw new Error("\u0410\u0432\u0442\u043E\u043F\u043E\u0434\u0431\u043E\u0440 \u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F");
    // Reserve the comparison before the first await. Two IPC calls can arrive together.
    this.running = true;
    this.cancelRequested = false;
    this.controller = new AbortController();
    this.skipRestore = false;
    try {
      return await this.runExclusive(profileIds, options);
    } finally {
      this.controller = undefined;
      this.running = false;
      this.deps.processManager.emitStatus();
    }
  }
  async runExclusive(profileIds, options) {
    const {signal} = this.controller;
    const all = await this.deps.profiles.list();
    const wanted = profileIds && profileIds.length > 0 ? new Set(profileIds) : null;
    const candidates = wanted ? all.filter((profile) => wanted.has(profile.id)) : all.filter((profile) => profile.builtin);
    if (candidates.length === 0) throw new Error("\u041D\u0435\u0442 \u043F\u0440\u043E\u0444\u0438\u043B\u0435\u0439 \u0434\u043B\u044F \u0442\u0435\u0441\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F");
    const settleMs = Math.max(150, options.settleMs ?? DEFAULT_SETTLE_MS);
    const timeoutMs = Math.max(400, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const allTargetsConfig = this.deps.loadTargets();
    if (allTargetsConfig.targets.length === 0) {
      throw new Error("\u0412\u0441\u0435 \u0441\u0435\u0440\u0432\u0438\u0441\u044B \u0432\u044B\u043A\u043B\u044E\u0447\u0435\u043D\u044B \u2014 \u0432\u043A\u043B\u044E\u0447\u0438\u0442\u0435 \u0445\u043E\u0442\u044F \u0431\u044B \u043E\u0434\u0438\u043D \u0441\u0435\u0440\u0432\u0438\u0441 \u043D\u0430 \u0433\u043B\u0430\u0432\u043D\u043E\u0439");
    }
    const requestedKeys = options.targetKeys && options.targetKeys.length > 0 ? new Set(options.targetKeys) : null;
    const fastKeys = new Set(FAST_TARGET_KEYS);
    const selectedTargets = requestedKeys ? allTargetsConfig.targets.filter((target) => requestedKeys.has(target.key)) : allTargetsConfig.targets.filter((target) => target.kind !== "ping" && fastKeys.has(target.key));
    if (requestedKeys && !selectedTargets.length) throw new Error("Выбранные цели проверки недоступны");
    const targets = selectedTargets.length > 0 ? selectedTargets : allTargetsConfig.targets;
    const selectedKeys = new Set(targets.map((target) => target.key));
    const stage1Keys = requestedKeys ? [] : FAST_STAGE_KEYS.filter((key) => selectedKeys.has(key));
    const targetsConfig = { ...allTargetsConfig, targets };
    const stage1Set = new Set(stage1Keys);
    const initial = await this.deps.processManager.getStatus(false);
    if (initial.state === "starting" || initial.state === "stopping")
      throw new Error("Дождитесь завершения запуска или остановки движка");
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const results = [];
    let attempted = false;
    this.deps.processManager.setHoldCleanup(true);
    try {
      for (let index = 0; index < candidates.length; index += 1) {
        if (this.cancelRequested) break;
        const profile = candidates[index];
        if (!profile) continue;
        const started = Date.now();
        this.deps.onProgress({
          profileId: profile.id,
          profileName: profile.name,
          index,
          totalProfiles: candidates.length,
          passed: 0,
          failed: 0,
          total: 0,
          durationMs: 0,
          score: 0,
          error: null,
          state: "running"
        });
        try {
          if (this.cancelRequested) break;
          attempted = true;
          const launched = await this.deps.processManager.start(profile.id);
          if (launched.state !== "running")
            throw new Error(launched.error || "Движок не запустился");
          if (!this.cancelRequested) await sleep(settleMs, undefined, {signal});
          let report = null;
          if (!this.cancelRequested) {
            const active = this.deps.processManager.currentStatus?.() ?? launched;
            if (active.state !== "running" || active.profileId !== profile.id)
              throw new Error(active.error || "Движок остановился или сменил профиль");
            if (stage1Keys.length >= 3) {
              const stage1Targets = targets.filter((target) => stage1Set.has(target.key));
              const stage1Report = await this.deps.healthCheck.check(
                { ...targetsConfig, targets: stage1Targets },
                { timeoutMs: Math.min(timeoutMs, FAST_STAGE_TIMEOUT_MS), concurrency: stage1Targets.length, fresh:true, signal }
              );
              if (!this.cancelRequested && stage1Report.passed >= Math.min(stage1Targets.length, FAST_STAGE_MIN_PASSED)) {
                const stage2Targets = targets.filter((target) => !stage1Set.has(target.key));
                if (stage2Targets.length > 0) {
                  const stage2Report = await this.deps.healthCheck.check(
                    { ...targetsConfig, targets: stage2Targets },
                    { timeoutMs, concurrency: FAST_CONCURRENCY, failFast: STAGE2_FAIL_FAST, fresh:true, signal }
                  );
                  report = mergeReports(stage1Report, stage2Report);
                } else {
                  report = stage1Report;
                }
              } else {
                report = fillSkipped(
                  stage1Report,
                  targets,
                  "\u043D\u0435 \u043F\u0440\u043E\u0432\u0435\u0440\u044F\u043B\u043E\u0441\u044C: \u043F\u0440\u043E\u0444\u0438\u043B\u044C \u043D\u0435 \u043F\u0440\u043E\u0448\u0451\u043B \u0431\u044B\u0441\u0442\u0440\u044B\u0439 \u043E\u0442\u0431\u043E\u0440"
                );
              }
            } else {
              report = await this.deps.healthCheck.check(targetsConfig, {
                timeoutMs,
                fresh:true,
                signal,
                concurrency: FAST_CONCURRENCY,
                failFast: STAGE2_FAIL_FAST
              });
            }
            if (report !== null && report.results.length < targets.length) {
              report = fillSkipped(report, targets, "\u043D\u0435 \u043F\u0440\u043E\u0432\u0435\u0440\u044F\u043B\u043E\u0441\u044C: \u0434\u043E\u0441\u0442\u0438\u0433\u043D\u0443\u0442 \u043B\u0438\u043C\u0438\u0442 \u043E\u0448\u0438\u0431\u043E\u043A");
            }
          }
          const after = this.deps.processManager.currentStatus?.();
          if (!this.cancelRequested && after && (after.state !== "running" || after.profileId !== profile.id))
            throw new Error(after.error || "Во время проверки изменился активный профиль");
          const result = {
            profileId: profile.id,
            profileName: profile.name,
            passed: report?.passed ?? 0,
            failed: report?.failed ?? 0,
            total: report?.total ?? 0,
            durationMs: Date.now() - started,
            score: report ? scoreOf(report.passed, report.total) : 0,
            services: serviceScores(report),
            error: this.cancelRequested ? "\u0422\u0435\u0441\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u043E\u0442\u043C\u0435\u043D\u0435\u043D\u043E" : null
          };
          results.push(result);
          this.deps.onProgress({
            ...result,
            index,
            totalProfiles: candidates.length,
            state: this.cancelRequested ? "error" : "done"
          });
          this.deps.onLog(
            result.score >= 100 ? "info" : "warn",
            `\u0410\u0432\u0442\u043E\u043F\u043E\u0434\u0431\u043E\u0440: ${profile.name} \u2014 ${result.score}% (${result.passed}/${result.total}), ${(result.durationMs / 1e3).toFixed(1)} \u0441`
          );
        } catch (error) {
          if (this.cancelRequested && error?.name === "AbortError") break;
          const result = {
            profileId: profile.id,
            profileName: profile.name,
            passed: 0,
            failed: 0,
            total: 0,
            durationMs: Date.now() - started,
            score: 0,
            error: error instanceof Error ? error.message : String(error)
          };
          results.push(result);
          this.deps.onProgress({
            ...result,
            index,
            totalProfiles: candidates.length,
            state: "error"
          });
          this.deps.onLog("error", `\u0410\u0432\u0442\u043E\u043F\u043E\u0434\u0431\u043E\u0440: ${profile.name} \u2014 ${result.error ?? "\u043E\u0448\u0438\u0431\u043A\u0430"}`);
        }
      }
    } finally {
      try {
        if (attempted && !this.skipRestore && initial.state === "running" && initial.profileId) {
          const restored = await this.deps.processManager.start(initial.profileId);
          if (restored.state !== "running") throw Error(restored.error || "Движок не запустился");
        }
      } catch (error) {
        this.deps.onLog(
          "error",
          `\u0410\u0432\u0442\u043E\u043F\u043E\u0434\u0431\u043E\u0440: \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u0438\u0441\u0445\u043E\u0434\u043D\u043E\u0435 \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u2014 ${error instanceof Error ? error.message : String(error)}`
        );
      } finally {
        this.deps.processManager.setHoldCleanup(false);
        if (attempted && !this.skipRestore) {
          if (initial.state !== "running" || !initial.profileId)
            await this.deps.processManager.stop();
          else if (this.deps.processManager.currentStatus?.().state !== "running")
            await this.deps.processManager.runAfterStop?.();
        }
      }
    }
    return {
      startedAt,
      finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
      cancelled: this.cancelRequested,
      results
    };
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  StrategyTester
});
