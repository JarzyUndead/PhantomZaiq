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
const SNAPSHOT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MAX_SNAPSHOTS = 20;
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
            try {
                await (0, promises_1.mkdir)(node_path_1.default.dirname(destination), { recursive: true });
                await (0, promises_1.cp)(source, destination, { force: true });
                const data = await (0, promises_1.readFile)(source);
                copied.push({ path: relativePath, bytes: data.byteLength });
            }
            catch {
                // Файл мог исчезнуть между сканированием и копированием — пропускаем.
            }
        }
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
        for (const file of manifest.files) {
            const source = node_path_1.default.join(snapshotDir, "files", file.path);
            const destination = node_path_1.default.join(this.projectRoot, (0, legacyIds_1.migrateProjectPath)(file.path));
            if (!isInside(this.projectRoot, destination) || !(0, node_fs_1.existsSync)(source)) {
                missing.push(file.path);
                continue;
            }
            await (0, promises_1.mkdir)(node_path_1.default.dirname(destination), { recursive: true });
            await (0, promises_1.cp)(source, destination, { force: true });
            restored.push(file.path);
        }
        return { meta: stripVersion(manifest), restored, missing, restartRequired: restored.length > 0 };
    }
    async remove(id) {
        this.assertId(id);
        await (0, promises_1.rm)(node_path_1.default.join(this.snapshotsDir, id), { recursive: true, force: true });
    }
    async prune() {
        const snapshots = await this.list();
        for (const snapshot of snapshots.slice(MAX_SNAPSHOTS)) {
            await (0, promises_1.rm)(node_path_1.default.join(this.snapshotsDir, snapshot.id), { recursive: true, force: true });
        }
    }
    async collectFiles() {
        const relativeCandidates = [
            "config/presets.json",
            "config/targets.json",
            "core/settings.json",
            "core/profiles.json",
        ];
        const files = relativeCandidates.filter((relative) => (0, node_fs_1.existsSync)(node_path_1.default.join(this.projectRoot, relative)));
        const listsDir = node_path_1.default.join(this.projectRoot, "runtime", "lists");
        if ((0, node_fs_1.existsSync)(listsDir)) {
            const entries = await (0, promises_1.readdir)(listsDir, { withFileTypes: true });
            for (const entry of entries) {
                if (!entry.isFile() || !/\.txt$/i.test(entry.name))
                    continue;
                files.push(node_path_1.default.posix.join("runtime", "lists", entry.name));
            }
        }
        return files;
    }
    async readManifest(id) {
        this.assertId(id);
        try {
            const raw = JSON.parse(await (0, promises_1.readFile)(node_path_1.default.join(this.snapshotsDir, id, "manifest.json"), "utf8"));
            return parseManifest(raw);
        }
        catch {
            return null;
        }
    }
    async ensureDir() {
        await (0, promises_1.mkdir)(this.snapshotsDir, { recursive: true });
    }
    assertId(id) {
        if (!SNAPSHOT_ID_PATTERN.test(id))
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
        if (typeof file["path"] !== "string" || typeof file["bytes"] !== "number")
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
