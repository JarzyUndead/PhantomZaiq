"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SnapshotManager = void 0;
const promises_1 = require("node:fs/promises");
const node_fs_1 = require("node:fs");
const node_path_1 = __importDefault(require("node:path"));
const legacyIds_1 = require("../legacyIds");
const { randomUUID } = require("node:crypto");
const SNAPSHOT_ID_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?$/;
const MAX_SNAPSHOTS = 20;
const SNAPSHOT_FILES = new Set([
    "config/presets.json", "config/targets.json", "config/profile-names.json",
    "config/service-domains.json", "config/dns-bypass.json",
    "core/settings.json", "core/profiles.json",
]);
function isSnapshotFile(name) {
    return SNAPSHOT_FILES.has(name) || /^runtime\/lists\/[^\\/:*?"<>|\x00-\x1f]+\.txt$/i.test(name);
}
async function checkPath(root, relative) {
    let current = root;
    for (const part of relative.split("/")) {
        current = node_path_1.default.join(current, part);
        try {
            const stat = await (0, promises_1.lstat)(current);
            if (stat.isSymbolicLink()) throw new Error(`Ссылка в пути снимка: ${relative}`);
        } catch (error) {
            if (error.code === "ENOENT") return false;
            throw error;
        }
    }
    return true;
}
class SnapshotManager {
    projectRoot;
    snapshotsDir;
    constructor(options) {
        this.projectRoot = options.projectRoot;
        this.snapshotsDir = node_path_1.default.join(options.projectRoot, "core", "snapshots");
    }
    async list() {
        await this.ensureDir();
        const entries = await (0, promises_1.readdir)(this.snapshotsDir, { withFileTypes: true });
        const snapshots = [];
        for (const entry of entries) {
            if (!entry.isDirectory() || !SNAPSHOT_ID_PATTERN.test(entry.name))
                continue;
            const manifest = await this.readManifest(entry.name);
            if (manifest)
                snapshots.push(stripVersion(manifest));
        }
        return snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    async create(label, presetId = null) {
        await this.ensureDir();
        const createdAt = new Date().toISOString();
        const id = `${createdAt.replace(/[:.]/g, "-")}-${randomSuffix()}`;
        const snapshotDir = node_path_1.default.join(this.snapshotsDir, id);
        const files = await this.collectFiles();
        const copied = [];
        for (const relativePath of files) {
            const source = node_path_1.default.join(this.projectRoot, relativePath);
            const destination = node_path_1.default.join(snapshotDir, "files", relativePath);
            if (!await checkPath(this.projectRoot, relativePath)) continue;
            await (0, promises_1.mkdir)(node_path_1.default.dirname(destination), { recursive: true });
            await (0, promises_1.copyFile)(source, destination);
            const { size } = await (0, promises_1.stat)(destination);
            copied.push({ path: relativePath, bytes: size });
        }
        if (!copied.length) throw new Error("Нет файлов для создания снимка");
        const manifest = {
            version: 1,
            id,
            label: label?.trim() || `Снапшот ${createdAt}`,
            createdAt,
            presetId,
            files: copied,
            totalBytes: copied.reduce((sum, file) => sum + file.bytes, 0),
        };
        await (0, promises_1.writeFile)(node_path_1.default.join(snapshotDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
        await this.prune();
        return stripVersion(manifest);
    }
    async apply(id) {
        this.assertId(id);
        const snapshotDir = node_path_1.default.join(this.snapshotsDir, id);
        const manifest = await this.readManifest(id);
        if (!manifest)
            throw new Error(`Снапшот не найден: ${id}`);
        const restored = [];
        const missing = [];
        const plan = [];
        for (const file of manifest.files) {
            const source = node_path_1.default.join(snapshotDir, "files", file.path);
            const relative = (0, legacyIds_1.migrateProjectPath)(file.path);
            const destination = node_path_1.default.join(this.projectRoot, relative);
            if (!isInside(this.projectRoot, destination) || !await checkPath(snapshotDir, `files/${file.path}`)) {
                missing.push(file.path);
                continue;
            }
            await checkPath(this.projectRoot, relative);
            const stat = await (0, promises_1.stat)(source);
            if (!stat.isFile() || stat.size !== file.bytes)
                throw new Error(`Повреждён файл снимка: ${file.path}`);
            plan.push({source, destination, file});
        }
        for (const {source, destination, file} of plan) {
            await (0, promises_1.mkdir)(node_path_1.default.dirname(destination), { recursive: true });
            const temporary = `${destination}.${randomUUID()}.tmp`;
            try {
                await (0, promises_1.copyFile)(source, temporary, node_fs_1.constants.COPYFILE_EXCL);
                await (0, promises_1.rename)(temporary, destination);
            } finally {
                await (0, promises_1.unlink)(temporary).catch(() => {});
            }
            restored.push(file.path);
        }
        return { meta: stripVersion(manifest), restored, missing, restartRequired: restored.length > 0 };
    }
    async remove(id) {
        this.assertId(id);
        await checkPath(this.projectRoot, `core/snapshots/${id}`);
        await (0, promises_1.rm)(node_path_1.default.join(this.snapshotsDir, id), { recursive: true, force: true });
    }
    async prune() {
        const snapshots = await this.list();
        for (const snapshot of snapshots.slice(MAX_SNAPSHOTS)) {
            await this.remove(snapshot.id);
        }
    }
    async collectFiles() {
        const files = [...SNAPSHOT_FILES].filter((relative) => (0, node_fs_1.existsSync)(node_path_1.default.join(this.projectRoot, relative)));
        const listsDir = node_path_1.default.join(this.projectRoot, "runtime", "lists");
        if ((0, node_fs_1.existsSync)(listsDir)) {
            const entries = await (0, promises_1.readdir)(listsDir, { withFileTypes: true });
            for (const entry of entries) {
                if (!entry.isFile() || !/\.txt$/i.test(entry.name) || /-active\.txt$/i.test(entry.name))
                    continue;
                files.push(node_path_1.default.posix.join("runtime", "lists", entry.name));
            }
        }
        return files;
    }
    async readManifest(id) {
        this.assertId(id);
        try {
            if (!await checkPath(this.projectRoot, `core/snapshots/${id}/manifest.json`)) return null;
            const raw = JSON.parse(await (0, promises_1.readFile)(node_path_1.default.join(this.snapshotsDir, id, "manifest.json"), "utf8"));
            return raw?.id === id ? parseManifest(raw) : null;
        }
        catch {
            return null;
        }
    }
    async ensureDir() {
        await checkPath(this.projectRoot, "core/snapshots");
        await (0, promises_1.mkdir)(this.snapshotsDir, { recursive: true });
    }
    assertId(id) {
        if (typeof id !== "string" || !SNAPSHOT_ID_PATTERN.test(id))
            throw new Error("Некорректный идентификатор снапшота");
    }
}
exports.SnapshotManager = SnapshotManager;
function stripVersion(manifest) {
    return {
        id: manifest.id,
        label: manifest.label,
        createdAt: manifest.createdAt,
        presetId: manifest.presetId,
        files: manifest.files,
        totalBytes: manifest.totalBytes,
    };
}
function randomSuffix() {
    return Math.random().toString(16).slice(2, 6).padEnd(4, "0");
}
function isInside(parent, child) {
    const relative = node_path_1.default.relative(parent, child);
    return relative.length > 0 && !relative.startsWith("..") && !node_path_1.default.isAbsolute(relative);
}
function parseManifest(value) {
    if (typeof value !== "object" || value === null)
        return null;
    const record = value;
    const { id, label, createdAt, files, totalBytes } = record;
    if (typeof id !== "string" || typeof label !== "string" || typeof createdAt !== "string") {
        return null;
    }
    if (!Array.isArray(files) || typeof totalBytes !== "number")
        return null;
    const parsedFiles = [];
    for (const item of files) {
        if (typeof item !== "object" || item === null)
            return null;
        const file = item;
        if (typeof file.path !== "string" || !isSnapshotFile(file.path) ||
            !Number.isSafeInteger(file.bytes) || file.bytes < 0)
            return null;
        parsedFiles.push({ path: file["path"], bytes: file["bytes"] });
    }
    const presetId = record["presetId"];
    return {
        version: 1,
        id,
        label,
        createdAt,
        presetId: typeof presetId === "string" ? (0, legacyIds_1.migratePresetId)(presetId) : null,
        files: parsedFiles,
        totalBytes,
    };
}
