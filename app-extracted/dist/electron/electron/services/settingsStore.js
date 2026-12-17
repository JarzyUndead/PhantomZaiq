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
    settings = { ...exports.DEFAULT_SETTINGS, autoReaction: { ...exports.DEFAULT_SETTINGS.autoReaction } };
    constructor(options) {
        this.filePath = node_path_1.default.join(options.projectRoot, "core", "settings.json");
    }
    async load() {
        if (!(0, node_fs_1.existsSync)(this.filePath))
            return this.get();
        try {
            const raw = JSON.parse(await (0, promises_1.readFile)(this.filePath, "utf8"));
            this.settings = normalizeSettings(raw);
        }
        catch {
            this.settings = { ...exports.DEFAULT_SETTINGS, autoReaction: { ...exports.DEFAULT_SETTINGS.autoReaction } };
        }
        return this.get();
    }
    get() {
        return { ...this.settings, autoReaction: { ...this.settings.autoReaction } };
    }
    async save(patch) {
        this.settings = mergePatch(this.settings, patch);
        await this.persist();
        return this.get();
    }
    async saveAutoReaction(patch) {
        return this.save({ autoReaction: patch });
    }
    async persist() {
        await (0, promises_1.mkdir)(node_path_1.default.dirname(this.filePath), { recursive: true });
        const tempPath = `${this.filePath}.tmp`;
        await (0, promises_1.writeFile)(tempPath, `${JSON.stringify(this.settings, null, 2)}\n`, "utf8");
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
