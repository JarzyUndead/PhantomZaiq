"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadPresets = loadPresets;
exports.parsePresets = parsePresets;
exports.loadTargets = loadTargets;
exports.findPreset = findPreset;
const node_fs_1 = require("node:fs");
const node_path_1 = __importDefault(require("node:path"));
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function requireRecord(value, what) {
    if (!isRecord(value))
        throw new Error(`Некорректный JSON: ожидался объект ${what}`);
    return value;
}
function requireString(value, what) {
    if (typeof value !== "string")
        throw new Error(`Некорректный JSON: ${what} должен быть строкой`);
    return value;
}
function requireNumber(value, what) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`Некорректный JSON: ${what} должен быть числом`);
    }
    return value;
}
function requireStringArray(value, what) {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
        throw new Error(`Некорректный JSON: ${what} должен быть массивом строк`);
    }
    return value;
}
function readJson(filePath) {
    const text = (0, node_fs_1.readFileSync)(filePath, "utf8");
    const parsed = JSON.parse(text);
    return parsed;
}
const PRESET_GROUPS = [
    "base",
    "alt",
    "fake-tls-auto",
    "simple-fake",
    "experimental",
];
function isPresetGroup(value) {
    return PRESET_GROUPS.includes(value);
}
function parseTemplate(value) {
    const record = requireRecord(value, "template");
    return {
        name: requireString(record["name"], "template.name"),
        args: requireStringArray(record["args"], "template.args"),
    };
}
function parseProfile(value) {
    const record = requireRecord(value, "profile");
    return {
        name: requireString(record["name"], "profile.name"),
        args: requireStringArray(record["args"], "profile.args"),
    };
}
function parsePreset(value) {
    const record = requireRecord(value, "preset");
    const group = requireString(record["group"], "preset.group");
    if (!isPresetGroup(group))
        throw new Error(`Неизвестная группа пресета: ${group}`);
    const templates = record["templates"];
    const profiles = record["profiles"];
    if (!Array.isArray(templates) || !Array.isArray(profiles)) {
        throw new Error("Некорректный JSON: preset.templates/profiles должны быть массивами");
    }
    return {
        id: requireString(record["id"], "preset.id"),
        name: requireString(record["name"], "preset.name"),
        group,
        file: requireString(record["file"], "preset.file"),
        globalArgs: requireStringArray(record["globalArgs"], "preset.globalArgs"),
        templates: templates.map(parseTemplate),
        profiles: profiles.map(parseProfile),
        args: requireStringArray(record["args"], "preset.args"),
        placeholders: requireStringArray(record["placeholders"], "preset.placeholders"),
    };
}
function loadPresets(projectRoot) {
    return parsePresets(readJson(node_path_1.default.join(projectRoot, "config", "presets.json")));
}
function parsePresets(data) {
    const record = requireRecord(data, "presets");
    const presets = record["presets"];
    if (!Array.isArray(presets))
        throw new Error("Некорректный JSON: presets должен быть массивом");
    const defaults = requireRecord(record["defaults"], "defaults");
    const paths = requireRecord(record["paths"], "paths");
    const variables = requireRecord(defaults["variables"], "defaults.variables");
    const gameFilter = requireRecord(defaults["gameFilter"], "defaults.gameFilter");
    const youtube = requireRecord(defaults["youtubeWS"], "defaults.youtubeWS");
    const variablesMap = {};
    for (const [key, value] of Object.entries(variables)) {
        variablesMap[key] = requireString(value, `defaults.variables.${key}`);
    }
    return {
        version: requireNumber(record["version"], "version"),
        generatedAt: requireString(record["generatedAt"], "generatedAt"),
        source: requireString(record["source"], "source"),
        executable: requireString(record["executable"], "executable"),
        paths: {
            bin: requireString(paths["bin"], "paths.bin"),
            lists: requireString(paths["lists"], "paths.lists"),
            lua: requireString(paths["lua"], "paths.lua"),
            utils: requireString(paths["utils"], "paths.utils"),
        },
        defaults: {
            variables: variablesMap,
            gameFilter: {
                tcp: requireString(gameFilter["tcp"], "defaults.gameFilter.tcp"),
                udp: requireString(gameFilter["udp"], "defaults.gameFilter.udp"),
                modes: requireStringArray(gameFilter["modes"], "defaults.gameFilter.modes"),
            },
            youtubeWS: {
                settingsFile: requireString(youtube["settingsFile"], "defaults.youtubeWS.settingsFile"),
                defaultMode: requireString(youtube["defaultMode"], "defaults.youtubeWS.defaultMode"),
            },
        },
        presets: presets.map(parsePreset),
    };
}
function parseTarget(value) {
    const record = requireRecord(value, "target");
    const key = requireString(record["key"], "target.key");
    const category = requireString(record["category"], "target.category");
    const kind = requireString(record["kind"], "target.kind");
    if (kind === "https") {
        return { key, category, kind, url: requireString(record["url"], "target.url") };
    }
    if (kind === "ping") {
        return { key, category, kind, host: requireString(record["host"], "target.host") };
    }
    throw new Error(`Неизвестный тип цели: ${kind}`);
}
function loadTargets(projectRoot) {
    const record = requireRecord(readJson(node_path_1.default.join(projectRoot, "config", "targets.json")), "targets");
    const targets = record["targets"];
    const lists = requireRecord(record["lists"], "lists");
    if (!Array.isArray(targets))
        throw new Error("Некорректный JSON: targets должен быть массивом");
    const listsMap = {};
    for (const [key, value] of Object.entries(lists)) {
        const meta = requireRecord(value, `lists.${key}`);
        listsMap[key] = {
            path: requireString(meta["path"], `lists.${key}.path`),
            entries: requireNumber(meta["entries"], `lists.${key}.entries`),
            description: requireString(meta["description"], `lists.${key}.description`),
        };
    }
    return {
        version: requireNumber(record["version"], "version"),
        generatedAt: requireString(record["generatedAt"], "generatedAt"),
        source: requireString(record["source"], "source"),
        targets: targets.map(parseTarget),
        lists: listsMap,
        userLists: requireStringArray(record["userLists"], "userLists"),
    };
}
function findPreset(config, presetId) {
    const preset = config.presets.find((item) => item.id === presetId);
    if (!preset)
        throw new Error(`Пресет не найден: ${presetId}`);
    return preset;
}
