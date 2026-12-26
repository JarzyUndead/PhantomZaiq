"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProfileStore = void 0;
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const config_1 = require("../config");
const legacyIds_1 = require("../legacyIds");
const { WriteQueue } = require("./writeQueue");
const { composeAuto, httpsActions } = require("./adaptiveRules");
const { loadServiceDomainMap } = require("./serviceRouting");
/**
 * Профили Zaiq: встроенные (по одному на каждый пресет из config/presets.json) и
 * пользовательские копии с отредактированным набором стратегий.
 */
class ProfileStore {
    writes = new WriteQueue();
    projectRoot;
    filePath;
    constructor(options) {
        this.projectRoot = options.projectRoot;
        this.filePath = node_path_1.default.join(options.projectRoot, "core", "profiles.json");
    }
    async builtinCatalog() {
        // Compare the actual bytes, including after an external restore with the same timestamp.
        const bytes = await promises_1.readFile(node_path_1.default.join(this.projectRoot, "config", "presets.json"));
        if (this.catalog?.bytes.equals(bytes)) return this.catalog;
        const presets = config_1.parsePresets(JSON.parse(bytes.toString("utf8")));
        const groupOrder = {
            base: 0,
            alt: 1,
            "fake-tls-auto": 2,
            "simple-fake": 3,
            experimental: 4,
        };
        const ordered = [...presets.presets].sort((a, b) => {
            const rank = (groupOrder[a.group] ?? 99) - (groupOrder[b.group] ?? 99);
            return rank !== 0 ? rank : a.name.localeCompare(b.name, "ru");
        });
        const byPreset = new Map(presets.presets.map(preset => [preset, this.builtinProfile(preset)]));
        const profiles = ordered.map(preset => byPreset.get(preset));
        const bases = [...byPreset.values()];
        const names = new Map();
        for (const base of bases) {
            if (!names.has(base.id)) names.set(base.id, new Set(base.enabledProfiles));
        }
        const catalog = {bytes, profiles, bases, names};
        this.catalog = bytes.length <= 1024 * 1024 ? catalog : undefined;
        return catalog;
    }
    async list(view) {
        const [catalog, custom] = await Promise.all([this.builtinCatalog(), this.readCustom()]);
        // The caller can edit a returned profile. Never expose the cached arrays.
        const profiles = catalog.profiles.map(p => ({...p, enabledProfiles:[...p.enabledProfiles]}));
        for (const profile of custom) {
            const enabled = catalog.names.get(profile.basePresetId);
            if (enabled && profile.enabledProfiles.some(name => enabled.has(name)))
                profiles.push({...profile, builtin:false});
        }
        if (view !== "editor") return profiles;
        // The editor only needs names, in the original order, without engine arguments.
        const presets = catalog.bases.map(p => ({
            id:p.id, name:p.name, profiles:p.enabledProfiles.map(name => ({name})),
        }));
        return {profiles, presets};
    }
    async has(id) {
        return (await this.list()).some((profile) => profile.id === id);
    }
    ruleSignatures(scope) {
        const {presets} = config_1.loadPresets(this.projectRoot);
        return new Map(presets.map(preset => [preset.id, httpsActions(preset,scope).join("\n")]));
    }
    async resolve(id, options = {}) {
        const presets = (0, config_1.loadPresets)(this.projectRoot);
        const builtinPreset = presets.presets.find((preset) => preset.id === id);
        if (builtinPreset) {
            const profile = this.builtinProfile(builtinPreset);
            if (id === "auto") {
                const {preset, used, labels, siteHosts} = composeAuto(presets.presets, {
                    domains:loadServiceDomainMap(this.projectRoot), ...options
                });
                if (options.trial && used.get(options.trial) !== options.choices?.get(options.trial))
                    throw Error("Нет совместимого правила для выбранного сервиса");
                return {profile, preset, labels, siteHosts, args:this.buildArgs(preset, preset.profiles.map(row => row.name))};
            }
            return {
                profile,
                preset: builtinPreset,
                args: this.buildArgs(builtinPreset, profile.enabledProfiles),
            };
        }
        const custom = (await this.readCustom()).find((profile) => profile.id === id);
        if (!custom)
            throw new Error(`Профиль не найден: ${id}`);
        const preset = (0, config_1.findPreset)(presets, custom.basePresetId);
        const enabled = this.filterEnabled(preset, custom.enabledProfiles);
        if (enabled.length === 0)
            throw new Error("В профиле не выбрано ни одной стратегии");
        return {
            profile: { ...custom, builtin: false },
            preset,
            args: this.buildArgs(preset, enabled),
        };
    }
    importCopies(data) {
        return this.writes.run(() => this.importCopiesNow(data));
    }
    async importCopiesNow(data) {
        if (data?.version !== 1 || !Array.isArray(data.profiles) || !data.profiles.length ||
            data.profiles.length>100 || JSON.stringify(data).length>512000)
            throw Error("Ожидается файл с 1–100 профилями PhantomZaiq");
        const presets = (0,config_1.loadPresets)(this.projectRoot);
        const current = await this.readCustom(true);
        const planned = [...current];
        for(const raw of data.profiles){
            const p=parseStoredProfile(raw);
            if(!p || !p.name.trim() || p.name.length>64 || p.description.length>2048)
                throw Error("Некорректный профиль");
            const preset=(0,config_1.findPreset)(presets,p.basePresetId);
            const enabled=this.filterEnabled(preset,p.enabledProfiles);
            if(!enabled.length || enabled.length!==p.enabledProfiles.length)
                throw Error("Профиль несовместим с установленными пресетами");
            const now=new Date().toISOString();
            planned.push({...p,id:await this.newId(planned),enabledProfiles:enabled,createdAt:now,updatedAt:now});
        }
        await this.persist(planned);
        return planned.length-current.length;
    }
    clone(baseId, name) {
        return this.writes.run(() => this.cloneNow(baseId, name));
    }
    async cloneNow(baseId, name) {
        const plans = await this.list();
        const base = plans.find((profile) => profile.id === baseId);
        if (!base)
            throw new Error(`Профиль не найден: ${baseId}`);
        const cleanName = name.trim();
        if (!cleanName)
            throw new Error("Укажите название профиля");
        if (cleanName.length > 64)
            throw new Error("Название профиля слишком длинное");
        const now = new Date().toISOString();
        const stored = {
            id: await this.newId(plans),
            name: cleanName,
            description: `Копия профиля «${base.name}»`,
            basePresetId: base.basePresetId,
            enabledProfiles: [...base.enabledProfiles],
            createdAt: now,
            updatedAt: now,
        };
        const custom = await this.readCustom(true);
        custom.push(stored);
        await this.persist(custom);
        return { ...stored, builtin: false };
    }
    update(id, patch) {
        return this.writes.run(() => this.updateNow(id, patch));
    }
    async updateNow(id, patch) {
        const custom = await this.readCustom(true);
        const index = custom.findIndex((profile) => profile.id === id);
        if (index === -1)
            throw new Error("Встроенные профили нельзя редактировать — создайте копию");
        const current = custom[index];
        if (!current)
            throw new Error(`Профиль не найден: ${id}`);
        const presets = (0, config_1.loadPresets)(this.projectRoot);
        const basePresetId = typeof patch.basePresetId === "string" && patch.basePresetId.length > 0
            ? patch.basePresetId
            : current.basePresetId;
        const preset = (0, config_1.findPreset)(presets, basePresetId);
        const name = typeof patch.name === "string" ? patch.name.trim() : current.name;
        if (!name)
            throw new Error("Название профиля не может быть пустым");
        if (name.length > 64)
            throw new Error("Название профиля слишком длинное");
        const enabledSource = patch.enabledProfiles ?? (basePresetId !== current.basePresetId
            ? preset.profiles.map((profile) => profile.name)
            : current.enabledProfiles);
        const enabledProfiles = this.filterEnabled(preset, enabledSource);
        if (enabledProfiles.length === 0)
            throw new Error("Выберите хотя бы одну стратегию");
        const updated = {
            ...current,
            name,
            description: patch.description ?? current.description,
            basePresetId,
            enabledProfiles,
            updatedAt: new Date().toISOString(),
        };
        custom[index] = updated;
        await this.persist(custom);
        return { ...updated, builtin: false };
    }
    remove(id) {
        return this.writes.run(() => this.removeNow(id));
    }
    async removeNow(id) {
        const custom = await this.readCustom(true);
        const next = custom.filter((profile) => profile.id !== id);
        if (next.length === custom.length) {
            throw new Error("Встроенные профили нельзя удалить");
        }
        await this.persist(next);
    }
    builtinProfile(preset) {
        return {
            id: preset.id,
            name: preset.name,
            description: "Готовая основа: клонируйте профиль, чтобы изменить набор стратегий",
            basePresetId: preset.id,
            enabledProfiles: preset.profiles.map((profile) => profile.name),
            builtin: true,
            createdAt: "",
            updatedAt: "",
        };
    }
    filterEnabled(preset, enabled) {
        const wanted = new Set(enabled);
        return preset.profiles
            .map((profile) => profile.name)
            .filter((name) => wanted.has(name));
    }
    /**
     * Собирает командную строку движка: глобальные параметры,
     * затем шаблоны и стратегии — каждый блок отделяется «--new».
     * Без разделителей движок не закрывает шаблон и падает с «template 'i' not found».
     */
    buildArgs(preset, enabledProfiles) {
        const wanted = new Set(enabledProfiles);
        const blocks = [
            ...preset.templates.map((template) => template.args),
            ...preset.profiles
                .filter((profile) => wanted.has(profile.name))
                .map((profile) => profile.args),
        ].filter((block) => block.length > 0);
        return [
            ...preset.globalArgs,
            ...blocks.flatMap((block, index) => (index === 0 ? block : ["--new", ...block])),
        ];
    }
    async newId(profiles) {
        const used = new Set(profiles.map((profile) => profile.id));
        for (let attempt = 0; attempt < 20; attempt += 1) {
            const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
            if (!used.has(id))
                return id;
        }
        throw new Error("Не удалось создать идентификатор профиля");
    }
    async readCustom(forWrite = false) {
        try {
            const raw = JSON.parse(await (0, promises_1.readFile)(this.filePath, "utf8"));
            if (!isRecord(raw) || !Array.isArray(raw["profiles"]))
                throw new Error("Некорректный формат profiles.json");
            const result = [];
            for (const item of raw["profiles"]) {
                const profile = parseStoredProfile(item);
                if (profile)
                    result.push(profile);
                else if (forWrite)
                    throw new Error("Повреждён профиль в profiles.json");
            }
            return result;
        }
        catch (error) {
            if (forWrite && error.code !== "ENOENT")
                throw new Error("Не удалось прочитать profiles.json. Восстановите файл из снимка перед изменением профилей.", {cause: error});
            return [];
        }
    }
    async persist(profiles) {
        await (0, promises_1.mkdir)(node_path_1.default.dirname(this.filePath), { recursive: true });
        const tempPath = `${this.filePath}.tmp`;
        await (0, promises_1.writeFile)(tempPath, `${JSON.stringify({ version: 1, profiles }, null, 2)}\n`, "utf8");
        await (0, promises_1.rename)(tempPath, this.filePath);
    }
}
exports.ProfileStore = ProfileStore;
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseStoredProfile(value) {
    if (!isRecord(value))
        return null;
    const { id, name, description, basePresetId, enabledProfiles, createdAt, updatedAt } = value;
    if (typeof id !== "string" ||
        typeof name !== "string" ||
        typeof description !== "string" ||
        typeof basePresetId !== "string" ||
        !Array.isArray(enabledProfiles) ||
        enabledProfiles.some((item) => typeof item !== "string") ||
        typeof createdAt !== "string" ||
        typeof updatedAt !== "string") {
        return null;
    }
    return {
        id,
        name,
        description,
        basePresetId: (0, legacyIds_1.migratePresetId)(basePresetId),
        enabledProfiles: enabledProfiles.filter((item) => typeof item === "string"),
        createdAt,
        updatedAt,
    };
}
