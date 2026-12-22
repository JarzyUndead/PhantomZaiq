"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RouterManager = exports.DEFAULT_ROUTER_CONFIG = void 0;
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const node_child_process_1 = require("node:child_process");
const node_http_1 = require("node:http");
const node_https_1 = require("node:https");
const node_net_1 = require("node:net");
const node_util_1 = require("node:util");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);

function isValidIpv4(value) {
    return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(value);
}

function fetchLocal(url, timeoutMs) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (result) => {
            if (settled)
                return;
            settled = true;
            resolve(result);
        };
        try {
            const client = url.startsWith("https:") ? node_https_1 : node_http_1;
            const request = client.get(url, {
                timeout: timeoutMs,
                rejectUnauthorized: false,
                headers: { "user-agent": "Mozilla/5.0 PhantomZaiq", accept: "text/html,*/*" },
            }, (response) => {
                let body = "";
                response.setEncoding("utf8");
                response.on("data", (chunk) => {
                    if (body.length < 200000)
                        body += chunk;
                });
                response.on("end", () => finish({
                    ok: true,
                    status: response.statusCode ?? 0,
                    headers: response.headers ?? {},
                    body,
                }));
                response.on("error", (error) => finish({ ok: false, error: error.message }));
            });
            request.on("timeout", () => {
                request.destroy(new Error("timeout"));
            });
            request.on("error", (error) => finish({ ok: false, error: error.message }));
        }
        catch (error) {
            finish({ ok: false, error: error instanceof Error ? error.message : String(error) });
        }
    });
}

function probeSshBanner(host, port, timeoutMs) {
    return new Promise((resolve) => {
        let settled = false;
        let banner = "";
        const socket = node_net_1.createConnection({ host, port });
        const finish = (open) => {
            if (settled)
                return;
            settled = true;
            try {
                socket.destroy();
            }
            catch {
                // ignore
            }
            resolve({ open, banner: banner.trim() });
        };
        socket.setTimeout(timeoutMs, () => finish(false));
        socket.on("connect", () => {
            // SSH-сервер сам присылает баннер; подождём немного.
            setTimeout(() => finish(true), Math.min(700, timeoutMs));
        });
        socket.on("data", (chunk) => {
            banner += chunk.toString("utf8");
            if (banner.includes("\n") || banner.length > 80)
                finish(true);
        });
        socket.on("error", () => finish(false));
        socket.on("close", () => finish(Boolean(banner)));
    });
}

function fingerprintRouter(httpInfo) {
    const headers = httpInfo.headers ?? {};
    const body = httpInfo.body ?? "";
    const server = String(headers.server ?? "");
    const text = `${server}\n${body}`;
    const lower = text.toLowerCase();
    const titleMatch = /<title[^>]*>([^<]{1,120})<\/title>/i.exec(body);
    const title = titleMatch ? titleMatch[1].trim() : "";
    const tpModel = /var\s+modelName\s*=\s*["']([^"']{1,80})["']/i.exec(body)?.[1] ?? "";
    if (/tp-link|tp_link|tplink|archer|tl-wr|tl-wa|td-w/.test(lower)) {
        return {
            vendor: "TP-Link",
            model: tpModel || "TP-Link",
            hint: "На стоковой прошивке TP-Link нет SSH и Linux-обхода. Нужно перепрошить совместимую ревизию в OpenWrt (риск кирпича) или использовать отдельный роутер/шлюз с OpenWrt, Keenetic+Entware, Asus Merlin или Raspberry Pi/мини-ПК.",
        };
    }
    if (/keenetic|ndms/.test(lower)) {
        const model = /keenetic\s+([a-z0-9_-]{2,24})/i.exec(text)?.[1];
        return {
            vendor: "Keenetic",
            model: model ? `Keenetic ${model.toUpperCase()}` : "Keenetic",
            hint: "Включите SSH в веб-интерфейсе Keenetic (Управление → Общие настройки → SSH), установите Entware и zapret2 с helper zaiq-router.",
        };
    }
    if (/openwrt|luci|dropbear/.test(lower)) {
        return {
            vendor: "OpenWrt",
            model: "OpenWrt",
            hint: "OpenWrt поддерживает SSH (порт 22, пользователь root). Установите zapret2/nfqws2 и helper /usr/local/bin/zaiq-router.",
        };
    }
    if (/asuswrt|asusrouter|asus/.test(lower)) {
        return {
            vendor: "ASUS",
            model: title || "ASUS",
            hint: "Включите SSH в веб-интерфейсе ASUS/Merlin (Администрирование → Система → Включить SSH), затем укажите admin и пароль и установите zapret2 + zaiq-router.",
        };
    }
    if (/mikrotik|routeros|webfig/.test(lower)) {
        return {
            vendor: "MikroTik",
            model: "RouterOS",
            hint: "RouterOS не является Linux-роутером в привычном смысле; для zapret2 потребуется контейнер/отдельный шлюз либо свои команды.",
        };
    }
    if (/zyxel/.test(lower))
        return { vendor: "Zyxel", model: title || "Zyxel", hint: "Проверьте наличие SSH/Entware или используйте отдельный шлюз." };
    if (/d-link|dlink/.test(lower))
        return { vendor: "D-Link", model: title || "D-Link", hint: "На стоковой прошивке D-Link SSH обычно отсутствует; нужен OpenWrt/отдельный шлюз." };
    if (/huawei|zxhn|zte/.test(lower))
        return { vendor: /zte|zxhn/.test(lower) ? "ZTE" : "Huawei", model: title || "", hint: "На стоковой прошивке операторских роутеров SSH обычно закрыт; нужен OpenWrt/отдельный шлюз." };
    if (/tenda/.test(lower))
        return { vendor: "Tenda", model: title || "Tenda", hint: "На стоковой прошивке Tenda SSH обычно отсутствует; нужен OpenWrt/отдельный шлюз." };
    if (/ubiquiti|unifi|edgeos/.test(lower))
        return { vendor: "Ubiquiti", model: title || "Ubiquiti", hint: "SSH/EdgeOS обычно доступен; установите zapret2 и helper или задайте свои команды." };
    if (/netgear/.test(lower))
        return { vendor: "NETGEAR", model: title || "NETGEAR", hint: "Проверьте включение SSH в настройках; на стоковой прошивке Linux-обход обычно недоступен." };
    if (title || server)
        return { vendor: title || server, model: "", hint: "Не удалось точно определить прошивку. Если SSH-порт 22 открыт — установите zapret2 и helper zaiq-router." };
    return null;
}
const DEFAULT_ROUTER_CONFIG = {
    enabled: false,
    host: "192.168.1.1",
    port: 22,
    username: "root",
    password: "",
    privateKeyPath: "",
    passphrase: "",
    connectTimeoutMs: 8000,
    commandTimeoutMs: 20000,
    enableCommand: "/usr/local/bin/zaiq-router enable",
    disableCommand: "/usr/local/bin/zaiq-router disable",
    statusCommand: "/usr/local/bin/zaiq-router status",
    hostKey: "",
};
const MAC_OUI_VENDORS = {
    "50:C7:BF": "TP-Link", "98:DA:C4": "TP-Link", "14:CC:20": "TP-Link", "60:32:B1": "TP-Link",
    "A4:2B:B0": "TP-Link", "74:DA:88": "TP-Link", "1C:61:B4": "TP-Link", "34:60:F9": "TP-Link",
    "AC:84:C6": "TP-Link", "B4:4C:3B": "TP-Link", "18:A6:AC": "TP-Link", "28:2C:B2": "TP-Link",
    "30:DE:4B": "TP-Link", "3C:46:D8": "TP-Link", "5C:63:BF": "TP-Link", "64:56:01": "TP-Link",
    "68:FF:7B": "TP-Link", "70:4F:57": "TP-Link", "90:F6:52": "TP-Link", "C0:25:E9": "TP-Link",
    "C4:E9:84": "TP-Link", "E8:48:B8": "TP-Link", "EC:08:6B": "TP-Link", "F4:F2:6D": "TP-Link",
    "F8:D1:11": "TP-Link", "9C:53:22": "TP-Link", "BC:46:99": "TP-Link", "D8:0D:17": "TP-Link",
    "2C:56:DC": "ASUS", "AC:9E:17": "ASUS", "04:D4:C4": "ASUS", "08:60:6E": "ASUS",
    "1C:87:2C": "ASUS", "38:2C:4A": "ASUS", "50:46:5D": "ASUS", "60:A4:4C": "ASUS",
    "74:D0:2B": "ASUS", "B0:6E:BF": "ASUS", "D8:50:E6": "ASUS", "E0:3F:49": "ASUS",
    "F8:32:E4": "ASUS", "38:D5:47": "ASUS", "88:D7:F6": "ASUS", "04:92:26": "ASUS", "9C:5C:8E": "ASUS",
    "5C:F4:AB": "Zyxel/Keenetic", "4C:9E:FF": "Zyxel/Keenetic", "40:4A:03": "Zyxel/Keenetic",
    "90:EF:68": "Zyxel/Keenetic", "B0:B2:DC": "Zyxel/Keenetic", "50:FF:20": "Zyxel/Keenetic",
    "00:1E:58": "D-Link", "14:D6:4D": "D-Link", "1C:7E:E5": "D-Link", "28:10:7B": "D-Link",
    "34:08:04": "D-Link", "5C:D9:98": "D-Link", "78:54:2E": "D-Link", "84:C9:B2": "D-Link",
    "B8:A3:86": "D-Link", "C8:BE:19": "D-Link", "F0:7D:68": "D-Link", "FC:75:16": "D-Link",
    "00:0C:42": "MikroTik", "2C:C8:1B": "MikroTik", "48:8F:5A": "MikroTik", "4C:5E:0C": "MikroTik",
    "64:D1:54": "MikroTik", "6C:3B:6B": "MikroTik", "78:9A:18": "MikroTik", "B8:69:F4": "MikroTik",
    "CC:2D:E0": "MikroTik", "D4:CA:6D": "MikroTik", "DC:2C:6E": "MikroTik", "E4:8D:8C": "MikroTik",
};
function vendorFromMac(mac) {
    if (!mac)
        return "";
    const prefix = mac.slice(0, 8).toUpperCase();
    return MAC_OUI_VENDORS[prefix] ?? "";
}
function macHint(vendor) {
    if (vendor === "TP-Link")
        return "На стоковой прошивке TP-Link нет SSH и Linux-обхода. Нужен OpenWrt-совместимый роутер или отдельный шлюз (Raspberry Pi/мини-ПК).";
    if (vendor === "ASUS")
        return "Включите SSH в веб-интерфейсе ASUS/Merlin (Администрирование → Система → Включить SSH), затем установите zapret2 и helper zaiq-router.";
    if (vendor === "Zyxel/Keenetic")
        return "Включите SSH в веб-интерфейсе Keenetic (Управление → Общие настройки) или установите Entware + zapret2 + zaiq-router.";
    if (vendor === "MikroTik")
        return "RouterOS не Linux-роутер для zapret2 — потребуется контейнер/отдельный шлюз или свои команды.";
    return "Проверьте, включён ли SSH на роутере, или используйте отдельный шлюз с OpenWrt/Keenetic+Entware/Raspberry Pi.";
}
exports.DEFAULT_ROUTER_CONFIG = DEFAULT_ROUTER_CONFIG;
function clamp(value, min, max, fallback) {
    if (typeof value !== "number" || !Number.isFinite(value))
        return fallback;
    return Math.min(max, Math.max(min, Math.round(value)));
}
function cleanString(value, fallback) {
    return typeof value === "string" ? value : fallback;
}
function normalizeConfig(raw) {
    const value = typeof raw === "object" && raw !== null ? raw : {};
    return {
        enabled: typeof value.enabled === "boolean" ? value.enabled : DEFAULT_ROUTER_CONFIG.enabled,
        host: cleanString(value.host, DEFAULT_ROUTER_CONFIG.host).trim(),
        port: clamp(value.port, 1, 65535, DEFAULT_ROUTER_CONFIG.port),
        username: cleanString(value.username, DEFAULT_ROUTER_CONFIG.username).trim(),
        password: cleanString(value.password, DEFAULT_ROUTER_CONFIG.password),
        privateKeyPath: cleanString(value.privateKeyPath, DEFAULT_ROUTER_CONFIG.privateKeyPath).trim(),
        passphrase: cleanString(value.passphrase, DEFAULT_ROUTER_CONFIG.passphrase),
        connectTimeoutMs: clamp(value.connectTimeoutMs, 1000, 60000, DEFAULT_ROUTER_CONFIG.connectTimeoutMs),
        commandTimeoutMs: clamp(value.commandTimeoutMs, 1000, 120000, DEFAULT_ROUTER_CONFIG.commandTimeoutMs),
        enableCommand: cleanString(value.enableCommand, DEFAULT_ROUTER_CONFIG.enableCommand).trim(),
        disableCommand: cleanString(value.disableCommand, DEFAULT_ROUTER_CONFIG.disableCommand).trim(),
        statusCommand: cleanString(value.statusCommand, DEFAULT_ROUTER_CONFIG.statusCommand).trim(),
        hostKey: cleanString(value.hostKey, DEFAULT_ROUTER_CONFIG.hostKey).trim(),
    };
}
function parseBypassState(stdout) {
    const text = stdout.trim().toLowerCase();
    if (!text)
        return null;
    if (/(^|\W)(enabled|enable|on|running|active|1)(\W|$)/i.test(text))
        return true;
    if (/(^|\W)(disabled|disable|off|stopped|inactive|0)(\W|$)/i.test(text))
        return false;
    if (text.includes("включ"))
        return true;
    if (text.includes("выключ"))
        return false;
    return null;
}
const { WriteQueue } = require("./writeQueue");
class RouterManager {
    writes = new WriteQueue();
    deps;
    filePath;
    config;
    lastStatus = null;
    loaded = false;
    loadedMtime = -1;
    constructor(deps) {
        this.deps = deps;
        this.filePath = node_path_1.default.join(deps.projectRoot, "core", "router.json");
        this.config = { ...DEFAULT_ROUTER_CONFIG };
    }
    async detectGateway() {
        if (process.platform === "win32") {
            try {
                const command = "Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Where-Object { $_.NextHop -and $_.NextHop -ne '0.0.0.0' } | Sort-Object RouteMetric,InterfaceMetric | Select-Object -First 1 -ExpandProperty NextHop";
                const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { windowsHide: true, timeout: 4000 });
                const candidate = stdout.trim().split(/\s+/)[0] ?? "";
                if (isValidIpv4(candidate))
                    return candidate;
            }
            catch {
                // fallback ниже
            }
        }
        return "192.168.1.1";
    }
    async getMacAddress(host) {
        if (process.platform !== "win32" || !host)
            return "";
        try {
            const { stdout } = await execFileAsync("arp", ["-a", host], { windowsHide: true, timeout: 3000 });
            const match = /([0-9a-f]{2}(?:[-:][0-9a-f]{2}){5})/i.exec(stdout);
            if (match) {
                const mac = match[1].replace(/-/g, ":").toUpperCase();
                if (mac !== "FF:FF:FF:FF:FF:FF" && mac !== "00:00:00:00:00:00")
                    return mac;
            }
        }
        catch {
            // arp недоступен — пробуем PowerShell
        }
        try {
            const command = `(Get-NetNeighbor -IPAddress '${host.replace(/[^0-9a-fA-F:.]/g, "")}' -ErrorAction SilentlyContinue | Where-Object { $_.LinkLayerAddress -and $_.LinkLayerAddress -ne '' } | Select-Object -First 1 -ExpandProperty LinkLayerAddress)`;
            const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { windowsHide: true, timeout: 3000 });
            const value = stdout.trim();
            if (/^[0-9a-f]{2}(?:-[0-9a-f]{2}){5}$/i.test(value))
                return value.replace(/-/g, ":").toUpperCase();
        }
        catch {
            // ignore
        }
        return "";
    }
    async detectRouter(options = {}) {
        const host = (typeof options.host === "string" && options.host.trim()) || await this.detectGateway();
        const httpPort = Number(options.httpPort) || 80;
        const httpBase = httpPort === 80 ? `http://${host}` : `http://${host}:${httpPort}`;
        let httpInfo = await fetchLocal(`${httpBase}/`, 2500);
        if (!httpInfo.ok && !options.httpPort)
            httpInfo = await fetchLocal(`https://${host}/`, 2000);
        const ssh = await probeSshBanner(host, Number(options.port) || 22, 1600);
        const mac = (options.skipMac || host === "127.0.0.1") ? "" : await this.getMacAddress(host);
        const macVendor = vendorFromMac(mac);
        let fingerprint = (httpInfo.ok || httpInfo.headers || httpInfo.body) ? fingerprintRouter(httpInfo) : null;
        if (!fingerprint && macVendor) {
            fingerprint = { vendor: macVendor, model: "", hint: macHint(macVendor) };
        }
        const vendor = fingerprint?.vendor ?? "";
        const model = fingerprint?.model ?? "";
        const label = [vendor, model].filter(Boolean).join(" ").trim();
        let supported = ssh.open;
        let capability;
        let reason;
        if (supported) {
            capability = "ssh";
            reason = `SSH доступен${ssh.banner ? ` (${ssh.banner})` : " на порту 22"}. ${fingerprint?.hint || "Установите на роутер zapret2/nfqws2 и helper /usr/local/bin/zaiq-router, затем укажите логин и пароль."}`;
        }
        else if (fingerprint) {
            capability = "web-only";
            reason = `${label || "Роутер"}: SSH-порт 22 закрыт — встроенного SSH/Linux-обхода нет или SSH выключен. ${fingerprint.hint}`;
        }
        else {
            capability = "unreachable";
            reason = `Не удалось определить роутер по адресу ${host}: веб-интерфейс и SSH (порт 22) не отвечают. Проверьте адрес роутера.`;
        }
        const result = {
            host,
            mac,
            vendor,
            model,
            label: label || (host ? "Роутер" : ""),
            httpOpen: Boolean(httpInfo.ok),
            httpStatus: httpInfo.ok ? httpInfo.status ?? null : null,
            sshOpen: Boolean(ssh.open),
            sshBanner: ssh.banner || "",
            supported,
            capability,
            reason,
            detectedAt: new Date().toISOString(),
        };
        this.deps.onLog(ssh.open ? "info" : "warn", `Роутер: определено «${result.label}» (${host}), SSH ${ssh.open ? "доступен" : "недоступен"}${result.supported ? "" : " — управление роутером недоступно"}`);
        return result;
    }
    async load() {
        try {
            if ((0, node_fs_1.existsSync)(this.filePath)) {
                const mtime = (0, node_fs_1.statSync)(this.filePath).mtimeMs;
                if (this.loaded && mtime === this.loadedMtime)
                    return this.config;
                const raw = JSON.parse(await (0, promises_1.readFile)(this.filePath, "utf8"));
                if (raw.protectedCredentials) {
                    if(!this.deps.safeStorage?.isEncryptionAvailable())throw Error("DPAPI unavailable");
                    const decrypted=JSON.parse(this.deps.safeStorage.decryptString(Buffer.from(raw.protectedCredentials,"base64")));
                    raw.password=decrypted.password;
                    raw.passphrase=decrypted.passphrase;
                }
                this.config = normalizeConfig(raw);
                this.locked=false;
                this.loadedMtime = mtime;
                this.loaded = true;
                if(!raw.protectedCredentials && (this.config.password||this.config.passphrase) &&
                    this.deps.safeStorage?.isEncryptionAvailable())await this.persist();
            }
            else {
                if (!this.loaded)
                    this.config = { ...DEFAULT_ROUTER_CONFIG };
                this.loaded = true;
                this.loadedMtime = -1;
                this.locked=false;
            }
        }
        catch {
            this.locked=true;
            this.config = { ...DEFAULT_ROUTER_CONFIG,enabled:false };
            this.deps.onLog("warn","Не удалось прочитать настройки роутера. Проверьте учётную запись Windows.");
        }
        return this.config;
    }
    getConfig() {
        return { ...this.config };
    }
    getPublicConfig() {
        return {
            ...this.config,
            hostKey: "",
            password: "",
            passphrase: "",
            hasPassword: this.config.password.length > 0,
            hasPassphrase: this.config.passphrase.length > 0,
            hasHostKey: this.config.hostKey.length > 0,
        };
    }
    configure(patch) {
        return this.writes.run(() => this.configureNow(patch));
    }
    async configureNow(patch) {
        if(this.locked)throw Error("Настройки роутера заблокированы. Откройте приложение под исходной учётной записью Windows.");
        const current = this.getConfig();
        const record = typeof patch === "object" && patch !== null ? patch : {};
        const merged = { ...current };
        for (const key of ["enabled"]) {
            if (typeof record[key] === "boolean")
                merged[key] = record[key];
        }
        for (const key of ["host", "username", "password", "privateKeyPath", "passphrase", "enableCommand", "disableCommand", "statusCommand"]) {
            if (typeof record[key] === "string") {
                // Пустой пароль/парольная фраза из UI означает «не менять сохранённый».
                if ((key === "password" || key === "passphrase") && record[key] === "")
                    continue;
                merged[key] = record[key];
            }
        }
        for (const key of ["port", "connectTimeoutMs", "commandTimeoutMs"]) {
            if (typeof record[key] === "number")
                merged[key] = record[key];
        }
        if (record.clearPassword === true)
            merged.password = "";
        if (record.clearPassphrase === true)
            merged.passphrase = "";
        if (record.clearHostKey === true)
            merged.hostKey = "";
        this.config = normalizeConfig(merged);
        try { await this.persist(); }
        catch(e){ this.config=current;throw e; }
        this.lastStatus = null;
        this.deps.onLog("info", `Роутер: настройки сохранены (${this.config.username}@${this.config.host}:${this.config.port})`);
        return this.getPublicConfig();
    }
    async persist() {
        await (0, promises_1.mkdir)(node_path_1.default.dirname(this.filePath), { recursive: true });
        const tempPath = `${this.filePath}.tmp`;
        const saved={...this.config};
        if(this.deps.safeStorage && (saved.password||saved.passphrase)){
            if(!this.deps.safeStorage.isEncryptionAvailable())throw Error("Windows DPAPI недоступен");
            saved.protectedCredentials=this.deps.safeStorage.encryptString(JSON.stringify({
                password:saved.password,passphrase:saved.passphrase
            })).toString("base64");
            delete saved.password;
            delete saved.passphrase;
        }
        await (0, promises_1.writeFile)(tempPath, `${JSON.stringify(saved, null, 2)}\n`, "utf8");
        await (0, promises_1.rename)(tempPath, this.filePath);
        try {
            this.loadedMtime = (0, node_fs_1.statSync)(this.filePath).mtimeMs;
            this.loaded = true;
        }
        catch {
            // ignore
        }
    }
    async runCommand(command) {
        const config = this.config;
        if (!command)
            throw new Error("Не задана команда для роутера");
        if (!config.host)
            throw new Error("Не указан адрес роутера");
        if (!config.username)
            throw new Error("Не указан пользователь роутера");
        let privateKey;
        if (config.privateKeyPath) {
            try {
                privateKey = await (0, promises_1.readFile)(config.privateKeyPath);
            }
            catch (error) {
                if (!config.password) {
                    throw new Error(`Не удалось прочитать ключ ${config.privateKeyPath}: ${error instanceof Error ? error.message : String(error)}`);
                }
                // Ключ не найден, но есть пароль — пробуем войти по паролю.
            }
        }
        const connectConfig = {
            host: config.host,
            port: config.port,
            username: config.username,
            readyTimeout: config.connectTimeoutMs,
            keepaliveInterval: 0,
        };
        let presentedHash = "";
        connectConfig.hostHash = "sha256";
        connectConfig.hostVerifier = (hash) => {
            presentedHash = hash;
            if (config.hostKey && config.hostKey !== hash)
                return false;
            return true;
        };
        if (privateKey) {
            connectConfig.privateKey = privateKey;
            if (config.passphrase)
                connectConfig.passphrase = config.passphrase;
        }
        // Пароль можно указывать вместе с ключом: ssh2 попробует ключ, затем пароль.
        if (config.password)
            connectConfig.password = config.password;
        if (config.password)
            connectConfig.tryKeyboard = true;
        const client = this.deps.createClient ? this.deps.createClient() : new (require("ssh2").Client)();
        const result = await new Promise((resolve, reject) => {
            let settled = false;
            let timer = null;
            const finish = (fn, value) => {
                if (settled)
                    return;
                settled = true;
                if (timer)
                    clearTimeout(timer);
                try {
                    client.end();
                }
                catch {
                    // ignore
                }
                fn(value);
            };
            timer = setTimeout(() => {
                finish(reject, new Error(`Роутер ${config.host} не ответил за ${config.commandTimeoutMs} мс`));
            }, config.commandTimeoutMs + 1000);
            if (typeof timer.unref === "function")
                timer.unref();
            client.on("keyboard-interactive", (_name, _instructions, _lang, prompts, done) => {
                done(prompts.map(() => config.password || ""));
            });
            client.on("ready", () => {
                client.exec(command, (error, stream) => {
                    if (error) {
                        finish(reject, new Error(`Ошибка выполнения команды: ${error.message}`));
                        return;
                    }
                    let stdout = "";
                    let stderr = "";
                    stream.on("data", (chunk) => {
                        stdout += chunk.toString("utf8");
                    });
                    stream.stderr.on("data", (chunk) => {
                        stderr += chunk.toString("utf8");
                    });
                    stream.on("close", (code) => {
                        finish(resolve, { code: typeof code === "number" ? code : 0, stdout, stderr });
                    });
                });
            });
            client.on("error", (error) => {
                if (/verification failed|host denied/i.test(error.message)) {
                    finish(reject, new Error(`SSH-ключ роутера ${config.host} не совпадает с сохранённым (защита от MITM). Если вы переустановили прошивку роутера, сбросьте сохранённый ключ в настройках.`));
                    return;
                }
                finish(reject, new Error(`SSH ${config.host}: ${error.message}`));
            });
            client.on("timeout", () => {
                finish(reject, new Error(`SSH ${config.host}: таймаут подключения`));
            });
            try {
                client.connect(connectConfig);
            }
            catch (error) {
                finish(reject, error instanceof Error ? error : new Error(String(error)));
            }
        });
        if (!config.hostKey && presentedHash) await this.writes.run(async () => {
            if (this.locked || this.config.host !== config.host || this.config.port !== config.port) return;
            if (this.config.hostKey) {
                if (this.config.hostKey !== presentedHash) throw new Error("SSH-ключ роутера изменился");
                return;
            }
            this.config.hostKey = presentedHash;
            try { await this.persist(); }
            catch (error) { this.config.hostKey = ""; throw error; }
            this.deps.onLog("info", `Роутер: SSH-ключ ${config.host} сохранён (${presentedHash.slice(0, 16)}…)`);
        });
        return result;
    }
    async getStatus(options = {}) {
        await this.load();
        const config = this.config;
        if (!config.enabled) {
            const status = {
                state: "disabled",
                connected: false,
                bypassEnabled: false,
                host: config.host,
                username: config.username,
                message: "Интеграция с роутером выключена",
                checkedAt: new Date().toISOString(),
            };
            this.lastStatus = status;
            return status;
        }
        if (!options.force && this.lastStatus && Date.now() - Date.parse(this.lastStatus.checkedAt) < 3000) {
            return { ...this.lastStatus };
        }
        try {
            const result = await this.runCommand(config.statusCommand);
            const stdout = result.stdout.trim();
            const stderr = result.stderr.trim();
            let bypassEnabled = parseBypassState(stdout);
            if (bypassEnabled === null && result.code !== 0 && /unknown|not found|no such/i.test(stderr)) {
                // Fallback: если helper не установлен, пробуем понять состояние по процессу nfqws2.
                const fallback = await this.runCommand("pidof nfqws2 >/dev/null 2>&1 && echo enabled || echo disabled");
                if (fallback.code === 0)
                    bypassEnabled = parseBypassState(fallback.stdout);
            }
            const ok = result.code === 0 && bypassEnabled !== null;
            const status = {
                state: ok ? "ok" : "error",
                connected: true,
                bypassEnabled: bypassEnabled === true,
                host: config.host,
                username: config.username,
                message: ok
                    ? (bypassEnabled ? "Обход на роутере включён" : "Обход на роутере выключен")
                    : (stderr || stdout || `Команда статуса вернула код ${result.code}`),
                checkedAt: new Date().toISOString(),
            };
            this.lastStatus = status;
            this.deps.onStatus?.(status);
            return status;
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const status = {
                state: "error",
                connected: false,
                bypassEnabled: false,
                host: config.host,
                username: config.username,
                message,
                checkedAt: new Date().toISOString(),
            };
            this.lastStatus = status;
            this.deps.onStatus?.(status);
            return status;
        }
    }
    async toggle(desired) {
        await this.load();
        const config = this.config;
        if (!config.enabled) {
            throw new Error("Интеграция с роутером выключена в настройках");
        }
        const current = await this.getStatus({ force: true });
        if (current.state === "error") {
            throw new Error(current.message);
        }
        const target = typeof desired === "boolean" ? desired : !current.bypassEnabled;
        const command = target ? config.enableCommand : config.disableCommand;
        this.deps.onLog("info", `Роутер: переключаю обход → ${target ? "включить" : "выключить"} (${config.host})`);
        const result = await this.runCommand(command);
        if (result.code !== 0) {
            const stderr = result.stderr.trim() || result.stdout.trim() || `код ${result.code}`;
            throw new Error(`Команда на роутере завершилась с ошибкой: ${stderr}`);
        }
        const next = await this.getStatus({ force: true });
        if (next.state === "ok" && next.bypassEnabled === target) {
            this.deps.onLog("info", `Роутер: обход ${target ? "включён" : "выключен"}`);
        }
        else {
            this.deps.onLog("warn", `Роутер: команда выполнена, но статус не подтвердился — ${next.message}`);
        }
        return next;
    }
}
exports.RouterManager = RouterManager;
