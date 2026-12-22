"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListManager = void 0;
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const LIST_DEFINITIONS = [
    {
        id: "main",
        title: "Общий список доменов",
        description: "Домены, трафик которых обрабатывается стратегией.",
        kind: "domains",
        fileName: "list-main.txt",
        userFileName: "list-main-user.txt",
    },
    {
        id: "google",
        title: "Google / YouTube",
        description: "Домены YouTube и сервисов Google.",
        kind: "domains",
        fileName: "list-google.txt",
        userFileName: null,
    },
    {
        id: "exclude",
        title: "Исключения доменов",
        description: "Домены, которые не нужно обрабатывать.",
        kind: "domains",
        fileName: "list-exclude.txt",
        userFileName: "list-exclude-user.txt",
    },
    {
        id: "ipset-all",
        title: "IP-подсети",
        description: "IP-адреса и подсети для обработки.",
        kind: "ipset",
        fileName: "ipset-all.txt",
        userFileName: null,
    },
    {
        id: "ipset-exclude",
        title: "Исключения IP",
        description: "IP-адреса и подсети, исключённые из обработки.",
        kind: "ipset",
        fileName: "ipset-exclude.txt",
        userFileName: "ipset-exclude-user.txt",
    },
    {
        // Файл ведёт сам движок (--hostlist-auto): сюда попадают домены,
        // на которых детектор зафиксировал блокировку. Только для чтения.
        id: "auto",
        title: "Авто-список (выученные сайты)",
        description: "Домены, автоматически добавленные движком после обнаружения блокировки.",
        kind: "domains",
        fileName: "list-auto.txt",
        userFileName: null,
    },
    {
        id: "popular",
        title: "Telegram / X (встроенный список)",
        description: "Домены Telegram и X/Twitter, которые обходятся сразу, не дожидаясь автодетектора.",
        kind: "domains",
        fileName: "list-popular.txt",
        userFileName: null,
    },
    {
        id: "ipset-telegram",
        title: "Telegram (IP-подсети)",
        description: "IP-подсети дата-центров Telegram (MTProto), обрабатываются профилем Telegram.",
        kind: "ipset",
        fileName: "ipset-telegram.txt",
        userFileName: null,
    },
];
const AUTO_LIST_FILE_NAME = "list-auto.txt";
const AUTO_LIST_HEADER = "# PhantomZaiq: автоматически добавленные домены (файл ведёт сетевой движок)\n";
const DOMAIN_PATTERN = /^(\^)?[a-z0-9*_](?:[a-z0-9*_.-]*[a-z0-9*_])?$/i;
const IPV4_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?$/;
const { isIPv6 } = require("node:net");
const { WriteQueue } = require("./writeQueue");
/**
 * Движок не принимает пустые файлы списков: при пустом ipset-exclude-user.txt
 * запуск падает с «cannot access ipset file … / failed to register ipset» (код 1).
 * Поэтому в пользовательский файл без записей пишется безопасная заглушка
 * (как в оригинальной сборке): 203.0.113.0/24 — TEST-NET-3, домен .abc не существует.
 */
const USER_PLACEHOLDERS = {
    domains: "domain.example.abc",
    ipset: "203.0.113.113/32",
};
const PLACEHOLDER_VALUES = new Set(Object.values(USER_PLACEHOLDERS));
function rawEntries(text) {
    return text
        .replace(/^\uFEFF/, "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("#"));
}
function normalizeLines(text) {
    return rawEntries(text).filter((line) => !PLACEHOLDER_VALUES.has(line));
}
/** Текст пользовательского файла без служебной заглушки — для показа в редакторе. */
function visibleUserText(text) {
    return text
        .replace(/^\uFEFF/, "")
        .split(/\r?\n/)
        .filter((line) => !PLACEHOLDER_VALUES.has(line.trim()))
        .join("\n");
}
function userFileContent(definition, lines) {
    const header = definition.kind === "domains"
        ? `# PhantomZaiq: пользовательский список «${definition.title}»\n`
        : "";
    const body = lines.length > 0 ? lines : [USER_PLACEHOLDERS[definition.kind]];
    return `${header}${body.join("\n")}\n`;
}
function countEntries(text) {
    return normalizeLines(text).length;
}
function isDefinitionId(value) {
    return LIST_DEFINITIONS.some((definition) => definition.id === value);
}
function definitionById(id) {
    const definition = LIST_DEFINITIONS.find((item) => item.id === id);
    if (!definition)
        throw new Error(`Неизвестный список: ${id}`);
    return definition;
}
function validateIp(entry) {
    if (IPV4_PATTERN.test(entry)) {
        const [address, mask] = entry.split("/");
        if (mask !== undefined) {
            const bits = Number.parseInt(mask, 10);
            if (!Number.isInteger(bits) || bits < 0 || bits > 32)
                return "маска IPv4 вне диапазона 0-32";
        }
        if (address !== undefined) {
            for (const part of address.split(".")) {
                const octet = Number.parseInt(part, 10);
                if (octet < 0 || octet > 255)
                    return "октет IPv4 вне диапазона 0-255";
            }
        }
        return null;
    }
    const [address, mask, extra] = entry.split("/");
    if (extra === undefined && !address.includes("%") && isIPv6(address)) {
        if (mask !== undefined && (!/^\d{1,3}$/.test(mask) || Number(mask) > 128))
            return "маска IPv6 вне диапазона 0-128";
        return null;
    }
    return "не похоже на IP-адрес или подсеть";
}
function validateDomain(entry) {
    if (entry.length > 253)
        return "домен длиннее 253 символов";
    if (!DOMAIN_PATTERN.test(entry))
        return "недопустимые символы в домене";
    return null;
}
class ListManager {
    writes = new WriteQueue();
    listsDir;
    constructor(options) {
        this.listsDir = node_path_1.default.join(options.projectRoot, "runtime", "lists");
        this.ensureUserFiles();
    }
    /**
     * Движок требует, чтобы пользовательские файлы списков существовали и были
     * непустыми. Отсутствующие или пустые файлы восстанавливаются с заглушкой.
     * Вызывается при старте приложения и перед каждым запуском движка.
     * @returns имена восстановленных файлов
     */
    ensureUserFiles() {
        const repaired = [];
        try {
            (0, node_fs_1.mkdirSync)(this.listsDir, { recursive: true });
            migrateLegacyListFiles(this.listsDir);
            for (const definition of LIST_DEFINITIONS) {
                if (definition.userFileName === null)
                    continue;
                const userPath = node_path_1.default.join(this.listsDir, definition.userFileName);
                if ((0, node_fs_1.existsSync)(userPath) && rawEntries((0, node_fs_1.readFileSync)(userPath, "utf8")).length > 0)
                    continue;
                (0, node_fs_1.writeFileSync)(userPath, userFileContent(definition, []), "utf8");
                repaired.push(definition.userFileName);
            }
            // Авто-список ведёт движок, но файл должен существовать и быть
            // непустым: иначе --hostlist-auto не регистрируется при старте.
            const autoPath = node_path_1.default.join(this.listsDir, AUTO_LIST_FILE_NAME);
            let needAutoFile = true;
            if ((0, node_fs_1.existsSync)(autoPath)) {
                try {
                    needAutoFile = (0, node_fs_1.statSync)(autoPath).size === 0;
                }
                catch {
                    needAutoFile = true;
                }
            }
            if (needAutoFile) {
                (0, node_fs_1.writeFileSync)(autoPath, AUTO_LIST_HEADER, "utf8");
                repaired.push(AUTO_LIST_FILE_NAME);
            }
        }
        catch {
            // Ошибка доступа к папке проявится при сохранении или запуске профиля.
        }
        return repaired;
    }
    isListId(value) {
        return isDefinitionId(value);
    }
    async list() {
        const infos = [];
        for (const definition of LIST_DEFINITIONS) {
            infos.push(await this.buildInfo(definition));
        }
        return infos;
    }
    async read(id) {
        const definition = definitionById(id);
        const info = await this.buildInfo(definition);
        const text = await this.readText(info.path);
        const userText = info.userPath === null ? "" : visibleUserText(await this.readText(info.userPath));
        return { info, text, userText };
    }
    saveUser(id, content) {
        return this.writes.run(() => this.saveUserNow(id, content));
    }
    async saveUserNow(id, content) {
        const definition = definitionById(id);
        if (definition.userFileName === null) {
            throw new Error(`Список «${definition.title}» нельзя редактировать`);
        }
        const result = this.validateEntries(definition.kind, content);
        if (!result.lines.length && result.warnings.length)
            throw new Error(`Нет корректных записей. Список сохранён без изменений: ${result.warnings[0]}`);
        const previous = await this.readText(node_path_1.default.join(this.listsDir, definition.userFileName));
        await this.writeUser(definition, result.lines);
        const info = await this.buildInfo(definition);
        return { info, warnings: result.warnings, restartRequired: normalizeLines(previous).join("\n") !== result.lines.join("\n") };
    }
    add(id, rawContent, options = {}) {
        return this.writes.run(() => this.addNow(id, rawContent, options));
    }
    async addNow(id, rawContent, options) {
        const definition = definitionById(id);
        if (definition.userFileName === null) {
            throw new Error(`Список «${definition.title}» нельзя редактировать`);
        }
        const userPath = node_path_1.default.join(this.listsDir, definition.userFileName);
        const existing = normalizeLines(await this.readText(userPath));
        const keyOf = (entry) => definition.kind === "domains" ? entry.toLowerCase() : entry;
        const existingKeys = options.clear === true ? new Set() : new Set(existing.map(keyOf));
        const seen = new Set();
        const accepted = [];
        const invalidExamples = [];
        let invalid = 0;
        let duplicates = 0;
        for (const entry of normalizeLines(rawContent)) {
            const problem = definition.kind === "ipset" ? validateIp(entry) : validateDomain(entry);
            if (problem !== null) {
                invalid += 1;
                if (invalidExamples.length < 20)
                    invalidExamples.push(`${entry}: ${problem}`);
                continue;
            }
            const key = keyOf(entry);
            if (existingKeys.has(key) || seen.has(key)) {
                duplicates += 1;
                continue;
            }
            seen.add(key);
            accepted.push(entry);
        }
        if (options.clear === true && !accepted.length)
            throw new Error("Нет корректных записей для замены. Список оставлен без изменений.");
        const lines = options.clear === true ? accepted : [...existing, ...accepted];
        if (accepted.length) await this.writeUser(definition, lines);
        const info = await this.buildInfo(definition);
        return {
            added: accepted.length,
            duplicates,
            invalid,
            cleared: options.clear === true ? existing.length : 0,
            invalidEntries: invalidExamples,
            info,
            userText: lines.length > 0 ? `${lines.join("\n")}\n` : "",
            restartRequired: existing.join("\n") !== lines.join("\n"),
        };
    }
    async writeUser(definition, lines) {
        if (definition.userFileName === null) {
            throw new Error(`Список «${definition.title}» нельзя редактировать`);
        }
        const userPath = node_path_1.default.join(this.listsDir, definition.userFileName);
        await (0, promises_1.mkdir)(this.listsDir, { recursive: true });
        const tempPath = `${userPath}.tmp`;
        await (0, promises_1.writeFile)(tempPath, userFileContent(definition, lines), "utf8");
        await (0, promises_1.rename)(tempPath, userPath);
    }
    validateEntries(kind, content) {
        const lines = [];
        const warnings = [];
        for (const entry of normalizeLines(content)) {
            const problem = kind === "ipset" ? validateIp(entry) : validateDomain(entry);
            if (problem === null)
                lines.push(entry);
            else
                warnings.push(`${entry}: ${problem}`);
        }
        return { lines, warnings };
    }
    async buildInfo(definition) {
        const filePath = node_path_1.default.join(this.listsDir, definition.fileName);
        const userPath = definition.userFileName === null ? null : node_path_1.default.join(this.listsDir, definition.userFileName);
        const exists = (0, node_fs_1.existsSync)(filePath);
        const userExists = userPath !== null && (0, node_fs_1.existsSync)(userPath);
        const text = exists ? await this.readText(filePath) : "";
        const userText = userExists && userPath !== null ? await this.readText(userPath) : "";
        return {
            id: definition.id,
            title: definition.title,
            description: definition.description,
            kind: definition.kind,
            fileName: definition.fileName,
            path: filePath,
            exists,
            entries: countEntries(text),
            userFileName: definition.userFileName,
            userPath,
            userExists,
            userEntries: countEntries(userText),
            editable: definition.userFileName !== null,
        };
    }
    async readText(filePath) {
        try {
            return await (0, promises_1.readFile)(filePath, "utf8");
        }
        catch (error) {
            if (error.code === "ENOENT") return "";
            throw error;
        }
    }
}
exports.ListManager = ListManager;
/** Старые имена файлов списков (до 0.3.0) → новые. Переносит пользовательские правки. */
const LEGACY_LIST_FILES = [
    ["list-general-user.txt", "list-main-user.txt"],
];
function migrateLegacyListFiles(listsDir) {
    for (const [oldName, newName] of LEGACY_LIST_FILES) {
        const oldPath = node_path_1.default.join(listsDir, oldName);
        const newPath = node_path_1.default.join(listsDir, newName);
        if ((0, node_fs_1.existsSync)(oldPath) && !(0, node_fs_1.existsSync)(newPath))
            (0, node_fs_1.renameSync)(oldPath, newPath);
    }
}
