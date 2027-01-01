"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SettingsStore = exports.DEFAULT_SETTINGS = void 0;
const promises_1 = require("node:fs/promises");
const node_fs_1 = require("node:fs");
const node_path_1 = __importDefault(require("node:path"));
const legacyIds_1 = require("../legacyIds");
const ACTIONS = ["notify", "restart", "restart-and-notify"];
exports.DEFAULT_SETTINGS = {
    presetId: "auto",
    minimizeToTray: false,
    closeToTray: true,
    autoStart: false,
    autoStartEngine: false,
    gameMode: false,
    quiet: false,
    stealthDriver: false,
    dnsBypass: true,
    autoTuneRules: true,
    disabledCategories: [],
    healthTimeoutMs: 4000,
    autoReaction: {
        enabled: false,
        intervalMs: 60 * 1000,
        failureThreshold: 3,
        action: "restart",
        cooldownMs: 5 * 60 * 1000,
    },
};
class SettingsStore {
    filePath;
    settings = { ...exports.DEFAULT_SETTINGS, disabledCategories: [], autoReaction: { ...exports.DEFAULT_SETTINGS.autoReaction } };
    constructor(options) {
        this.filePath = node_path_1.default.join(options.projectRoot, "core", "settings.json");
    }
    async load() {
        this.savedPrimary = false;
        for (const file of [this.filePath,this.filePath+".last-good"]) {
            try {
                const raw=JSON.parse(await (0,promises_1.readFile)(file,"utf8"));
                if (!isRecord(raw))continue;
                this.settings=normalizeSettings(raw);
                this.savedPrimary = file === this.filePath;
                break;
            } catch { /* use last known settings */ }
        }
        return this.get();
    }
    get() {
        return { ...this.settings, disabledCategories: [...this.settings.disabledCategories], autoReaction: { ...this.settings.autoReaction } };
    }
    pending = Promise.resolve();
    save(patch) {
        const write = this.pending.then(async () => {
            const next = mergePatch(this.settings, patch);
            // Re-selecting the active profile must not overwrite the last-good
            // backup. Still repair a missing or previously damaged settings file.
            if (this.savedPrimary && Object.keys(patch).length === 1 && patch.presetId === this.settings.presetId &&
                (0, node_fs_1.existsSync)(this.filePath)) return this.get();
            await this.persist(next);
            this.savedPrimary = true;
            this.settings = next;
            return this.get();
        });
        this.pending = write.catch(() => {});
        return write;
    }
    async saveAutoReaction(patch) {
        return this.save({ autoReaction: patch });
    }
    async persist(next = this.settings) {
        await (0, promises_1.mkdir)(node_path_1.default.dirname(this.filePath), { recursive: true });
        const tempPath = `${this.filePath}.tmp`;
        await (0,promises_1.writeFile)(this.filePath+".last-good.tmp",JSON.stringify(this.settings),"utf8");
        await (0,promises_1.rename)(this.filePath+".last-good.tmp",this.filePath+".last-good");
        await (0, promises_1.writeFile)(tempPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
        await (0, promises_1.rename)(tempPath, this.filePath);
    }
}
exports.SettingsStore = SettingsStore;
function clamp(value, min, max) {
    if (!Number.isFinite(value))
        return min;
    return Math.min(max, Math.max(min, Math.round(value)));
}
function isAction(value) {
    return ACTIONS.includes(value);
}
function normalizeDisabledCategories(value) {
    if (!Array.isArray(value))
        return [];
    const result = [];
    const seen = new Set();
    for (const item of value) {
        if (typeof item !== "string")
            continue;
        const id = item.trim().toLowerCase().slice(0, 80);
        if (id.length === 0 || seen.has(id))
            continue;
        seen.add(id);
        result.push(id);
        if (result.length >= 64)
            break;
    }
    return result;
}
function mergeAutoReaction(base, patch) {
    return {
        enabled: patch.enabled ?? base.enabled,
        intervalMs: clamp(patch.intervalMs ?? base.intervalMs, 5000, 15 * 60 * 1000),
        failureThreshold: clamp(patch.failureThreshold ?? base.failureThreshold, 1, 10),
        action: patch.action !== undefined && isAction(patch.action) ? patch.action : base.action,
        cooldownMs: clamp(patch.cooldownMs ?? base.cooldownMs, 30 * 1000, 60 * 60 * 1000),
    };
}
function mergePatch(base, patch) {
    return {
        presetId: typeof patch.presetId === "string" && patch.presetId ? patch.presetId : base.presetId,
        minimizeToTray: patch.minimizeToTray ?? base.minimizeToTray,
        closeToTray: patch.closeToTray ?? base.closeToTray,
        autoStart: patch.autoStart ?? base.autoStart,
        autoStartEngine: patch.autoStartEngine ?? base.autoStartEngine,
        gameMode: typeof patch.gameMode === "boolean" ? patch.gameMode : base.gameMode,
        quiet: typeof patch.quiet === "boolean" ? patch.quiet : base.quiet,
        stealthDriver: typeof patch.stealthDriver === "boolean" ? patch.stealthDriver : base.stealthDriver,
        dnsBypass: typeof patch.dnsBypass === "boolean" ? patch.dnsBypass : base.dnsBypass,
        autoTuneRules: typeof patch.autoTuneRules === "boolean" ? patch.autoTuneRules : base.autoTuneRules,
        disabledCategories: patch.disabledCategories !== undefined ? normalizeDisabledCategories(patch.disabledCategories) : [...base.disabledCategories],
        healthTimeoutMs: clamp(patch.healthTimeoutMs ?? base.healthTimeoutMs, 1000, 30000),
        autoReaction: mergeAutoReaction(base.autoReaction, patch.autoReaction ?? {}),
    };
}
function normalizeSettings(value) {
    const record = isRecord(value) ? value : {};
    const auto = isRecord(record["autoReaction"]) ? record["autoReaction"] : {};
    return mergePatch(exports.DEFAULT_SETTINGS, {
        presetId: typeof record["presetId"] === "string" ? (0, legacyIds_1.migratePresetId)(record["presetId"]) : undefined,
        minimizeToTray: typeof record["minimizeToTray"] === "boolean" ? record["minimizeToTray"] : undefined,
        closeToTray: typeof record["closeToTray"] === "boolean" ? record["closeToTray"] : undefined,
        autoStart: typeof record["autoStart"] === "boolean" ? record["autoStart"] : undefined,
        autoStartEngine: typeof record["autoStartEngine"] === "boolean" ? record["autoStartEngine"] : undefined,
        gameMode: record.gameMode === true,
        quiet: record.quiet === true,
        stealthDriver: typeof record["stealthDriver"] === "boolean" ? record["stealthDriver"] : undefined,
        dnsBypass: typeof record["dnsBypass"] === "boolean" ? record["dnsBypass"] : undefined,
        autoTuneRules: typeof record["autoTuneRules"] === "boolean" ? record["autoTuneRules"] : undefined,
        disabledCategories: Array.isArray(record["disabledCategories"]) ? normalizeDisabledCategories(record["disabledCategories"]) : undefined,
        healthTimeoutMs: typeof record["healthTimeoutMs"] === "number" ? record["healthTimeoutMs"] : undefined,
        autoReaction: {
            enabled: typeof auto["enabled"] === "boolean" ? auto["enabled"] : undefined,
            intervalMs: typeof auto["intervalMs"] === "number" ? auto["intervalMs"] : undefined,
            failureThreshold: typeof auto["failureThreshold"] === "number" ? auto["failureThreshold"] : undefined,
            action: typeof auto["action"] === "string" && isAction(auto["action"]) ? auto["action"] : undefined,
            cooldownMs: typeof auto["cooldownMs"] === "number" ? auto["cooldownMs"] : undefined,
        },
    });
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
