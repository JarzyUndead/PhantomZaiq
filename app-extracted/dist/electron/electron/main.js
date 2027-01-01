"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const node_child_process_1 = require("node:child_process");
const node_fs_1 = require("node:fs");
const node_path_1 = __importDefault(require("node:path"));
const node_util_1 = require("node:util");
const ipcChannels_1 = require("./ipcChannels");
const {LogFeed} = require("./services/logFeed");
const config_1 = require("./config");
const autoReaction_1 = require("./services/autoReaction");
const autoBypass_1 = require("./services/autoBypass");
const {rankedFor} = require("./services/adaptiveRules");
const routerManager_1 = require("./services/routerManager");
const tgwsProxyManager_1 = require("./services/tgwsProxyManager");
const healthCheck_1 = require("./services/healthCheck");
const healthHistory_1 = require("./services/healthHistory");
const listManager_1 = require("./services/listManager");
const processManager_1 = require("./services/processManager");
const profileStore_1 = require("./services/profileStore");
const settingsStore_1 = require("./services/settingsStore");
const snapshotManager_1 = require("./services/snapshotManager");
const strategyTester_1 = require("./services/strategyTester");
const strategyTestStore_1 = require("./services/strategyTestStore");
const serviceRouting_1 = require("./services/serviceRouting");
const dnsBypass_1 = require("./services/dnsBypass");
const dohResolver_1 = require("./services/dohResolver");
const tiktokBypass_1 = require("./services/tiktokBypass");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
let mainWindow = null;
let trayOnly = false;
let tray = null;
let servicesRef = null;
let emergencyHotkeyLabel = "не зарегистрирована";
let quitting = false;
let shutdownStarted = false;
let shutdownComplete = false;
let adminCache = null;
let lastEngineState = "stopped";
let trayIconActive = null;
let trayBusy = false;
function resolveProjectRoot() {
    if (electron_1.app.isPackaged)
        return process.resourcesPath;
    // dist/electron/electron/main.js -> корень проекта
    return node_path_1.default.resolve(__dirname, "..", "..", "..");
}
function resolveAppVersion(projectRoot) {
    try {
        const raw = (0, node_fs_1.readFileSync)(node_path_1.default.join(projectRoot, "package.json"), "utf8");
        const parsed = JSON.parse(raw);
        if (typeof parsed === "object" &&
            parsed !== null &&
            "version" in parsed &&
            typeof parsed.version === "string" &&
            parsed.version.length > 0) {
            return parsed.version;
        }
    }
    catch {
        // В упакованной сборке package.json лежит внутри asar — используем версию Electron.
    }
    return electron_1.app.getVersion();
}
function iconPath(projectRoot) {
    return node_path_1.default.join(projectRoot, "assets", "icon.png");
}
function trayIconPath(projectRoot, active = true) {
    if (!active) {
        const off = node_path_1.default.join(projectRoot, "assets", "tray-off.png");
        if ((0, node_fs_1.existsSync)(off))
            return off;
    }
    const png = node_path_1.default.join(projectRoot, "assets", "tray.png");
    return (0, node_fs_1.existsSync)(png) ? png : node_path_1.default.join(projectRoot, "assets", "icon.png");
}
function loadTrayImage(projectRoot, active) {
    const file = trayIconPath(projectRoot, active);
    return (0, node_fs_1.existsSync)(file)
        ? electron_1.nativeImage.createFromPath(file).resize({ width: 16, height: 16 })
        : electron_1.nativeImage.createEmpty();
}
function formatClock(iso) {
    if (iso === null)
        return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
        return "";
    return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}
function applyAutoStart(enabled) {
    if (process.platform !== "win32" && process.platform !== "darwin")
        return;
    if (electron_1.app.isPackaged) {
        electron_1.app.setLoginItemSettings({ openAtLogin: enabled });
        return;
    }
    const script = node_path_1.default.resolve(process.argv[1] ?? node_path_1.default.join("dist", "electron", "electron", "main.js"));
    electron_1.app.setLoginItemSettings({
        openAtLogin: enabled,
        path: process.execPath,
        args: [script],
    });
}
function sendToWindows(channel, payload) {
    for (const window of electron_1.BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed())
            window.webContents.send(channel, payload);
    }
}
function showNotification(projectRoot, title, body) {
    if (servicesRef?.store.get().quiet || servicesRef?.gameActive || servicesRef?.store.get().gameMode)
        return;
    if (!electron_1.Notification.isSupported())
        return;
    const icon = iconPath(projectRoot);
    const notification = new electron_1.Notification({
        title,
        body,
        icon: (0, node_fs_1.existsSync)(icon) ? icon : undefined,
    });
    notification.show();
}
function openRelease(services, info) {
    if (quitting || services.updates.notice !== info) return;
    void electron_1.shell.openExternal(info.url)
        .then(() => services.updates.dismiss(info.latest))
        .catch(() => showNotification(services.projectRoot, "PhantomZaiq", "Не удалось открыть страницу релиза"));
}
function notifyUpdate(services, info) {
    // The full-size React window already displays the actionable notice.
    if (mainWindow?.isFocused() && !services.miniWindow() && !mainWindow.webContents.getURL().includes("?classic")) return;
    const title = `Доступно обновление PhantomZaiq ${info.latest}`;
    const body = `Установлена версия ${info.version}. Нажмите, чтобы открыть страницу релиза.`;
    const click = () => openRelease(services, info);
    let notification, balloon = false;
    const fallback = () => {
        if (balloon || quitting || services.updates.notice !== info || !tray || tray.isDestroyed() || process.platform !== "win32") return;
        balloon = true;
        tray.once("balloon-click", click);
        tray.displayBalloon({title, content: body});
    };
    try {
        if (electron_1.Notification.isSupported()) {
            notification = new electron_1.Notification({title, body, icon: iconPath(services.projectRoot)});
            notification.once("click", click);
            notification.once("failed", fallback);
            notification.show();
        } else fallback();
    } catch { fallback(); }
    return () => {
        notification?.removeListener("failed", fallback);
        notification?.close();
        if (balloon && tray && !tray.isDestroyed()) {
            tray.removeListener("balloon-click", click);
            tray.removeBalloon();
        }
    };
}
function statusLabel(status) {
    switch (status.state) {
        case "running":
            return `Работает${status.profileName ? `: ${status.profileName}` : ""}`;
        case "starting":
            return "Запуск…";
        case "stopping":
            return "Остановка…";
        case "error":
            return "Ошибка";
        case "stopped":
        default:
            return "Остановлен";
    }
}
function createMainWindow(services) {
    trayOnly = false;
    const window = new electron_1.BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 1000,
        minHeight: 680,
        frame: false,
        show: false,
        title: "PhantomZaiq",
        backgroundColor: "#0B0616",
        icon: (0, node_fs_1.existsSync)(iconPath(services.projectRoot)) ? iconPath(services.projectRoot) : undefined,
        webPreferences: {
            preload: node_path_1.default.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
        },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    services.logFeed.attach(window.webContents);
    require("./services/trayIdle").manageTray(window,services.idleMinutes,
        ()=>mainWindow===window&&!quitting&&tray&&!tray.isDestroyed()&&!services.desktopBusy()&&!services.strategyTester.isRunning(),
        ()=>{trayOnly=true;window.destroy()});
    window.once("ready-to-show", () => {
        window.show();
    });
    window.on("close", (event) => {
        if (!quitting && services.store.get().closeToTray) {
            event.preventDefault();
            window.hide();
        }
    });
    window.on("minimize", () => {
        if (services.store.get().minimizeToTray)
            window.hide();
    });
    window.on("closed", () => {
        if (mainWindow === window)
            mainWindow = null;
    });
    const devServerUrl = !electron_1.app.isPackaged && process.env["VITE_DEV_SERVER_URL"];
    const rendererFile = node_path_1.default.join(__dirname, "..", "..", "renderer", "index.html");
    const rendererUrl = require("node:url").pathToFileURL(rendererFile).href;
    window.webContents.on("will-navigate", (event, url) => {
        const target = new URL(url);
        const allowed = devServerUrl
            ? target.origin === new URL(devServerUrl).origin
            : target.href.split(/[?#]/, 1)[0] === rendererUrl;
        if (!allowed) event.preventDefault();
    });
    if (devServerUrl) {
        void window.loadURL(devServerUrl);
    }
    else {
        void window.loadFile(rendererFile);
    }
    mainWindow = window;
    return window;
}
function showMainWindow(services) {
    if (mainWindow === null || mainWindow.isDestroyed()) {
        createMainWindow(services);
        return;
    }
    if (mainWindow.isMinimized())
        mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
}
function refreshTray(services) {
    if (tray === null)
        return;
    const status = services.processManager.currentStatus();
    const active = status.state === "running";
    if (trayIconActive !== active) {
        trayIconActive = active;
        try {
            tray.setImage(loadTrayImage(services.projectRoot, active));
        }
        catch {
            // Значок не критичен — оставляем прежний.
        }
    }
    tray.setToolTip(`PhantomZaiq — ${statusLabel(status)}`);
    tray.setContextMenu(electron_1.Menu.buildFromTemplate(buildTrayMenu(services, status)));
}
function filterTargetsByDisabled(config, disabledCategories) {
    if (!disabledCategories || disabledCategories.length === 0)
        return config;
    const disabled = new Set(disabledCategories.map((category) => category.toLowerCase()));
    const targets = config.targets.filter((target) => !disabled.has(target.category.toLowerCase()));
    return targets.length === config.targets.length ? config : { ...config, targets };
}
function activeTargets(services) {
    return filterTargetsByDisabled((0, config_1.loadTargets)(services.projectRoot), services.store.get().disabledCategories);
}
function stopEngine(services, cleanup = false) {
    // Explicit stops (including the emergency hotkey) override profile restoration.
    services.strategyTester.cancel({stopEngine: true});
    services.processManager.setHoldCleanup(false);
    return cleanup ? services.processManager.cleanup() : services.processManager.stop();
}
async function persistSettings(services, patch) {
    const current = services.store.get();
    if (quitting) throw new Error("Приложение завершает работу");
    if (patch.dnsBypass === current.dnsBypass) delete patch.dnsBypass;
    if (patch.autoTuneRules !== undefined && patch.autoTuneRules === current.autoTuneRules) delete patch.autoTuneRules;
    if (patch.disabledCategories && JSON.stringify(patch.disabledCategories) === JSON.stringify(current.disabledCategories))
        delete patch.disabledCategories;
    const rulesToggle = patch.autoTuneRules !== undefined && patch.autoTuneRules !== current.autoTuneRules;
    const networkChange = patch.disabledCategories !== undefined || patch.dnsBypass !== undefined || rulesToggle;
    if ((networkChange || patch.presetId !== undefined) &&
        (services.strategyTester.isRunning() || services.autoBypass.isTuning()))
        throw new Error("Дождитесь окончания автоподбора профиля");
    if (networkChange && (services.gameActive || current.gameMode) && services.processManager.hasProcess())
        throw new Error("Сначала отключите режим «Играю»");
    if (networkChange && ["starting", "stopping"].includes(services.processManager.currentStatus().state))
        throw new Error("Дождитесь завершения запуска или остановки движка");
    if(services.portable && patch.autoStart)throw Error("Автозапуск Windows недоступен в Portable");
    if (patch.gameMode && services.strategyTester.isRunning())
        throw new Error("Дождитесь окончания теста профилей");
    if ((services.gameActive || current.gameMode) && patch.stealthDriver !== undefined && services.processManager.hasProcess())
        throw new Error("Сначала отключите режим «Играю»");
    if ((services.gameActive || current.gameMode) && patch.presetId && patch.presetId !== current.presetId &&
        services.processManager.currentStatus().state !== "stopped")
        throw new Error("Смена активного профиля заблокирована режимом «Играю»");
    const saved = await services.store.save(patch);
    const profileChanged = current.presetId !== saved.presetId;
    if (networkChange || profileChanged || current.gameMode !== saved.gameMode) services.healthHistory.cancel();
    if (!profileChanged && patch.presetId !== undefined && Object.keys(patch).length === 1) return saved;
    if(patch.gameMode!==undefined)services.onGameModeChanged?.();
    if(patch.quiet!==undefined)services.updates?.sync();
    if (patch.autoReaction !== undefined)
        services.autoReaction.configure(saved.autoReaction);
    if (!services.portable && patch.autoStart !== undefined)
        applyAutoStart(saved.autoStart);
    if (patch.disabledCategories !== undefined) {
        try {
            const info = (0, serviceRouting_1.writeActiveLists)(services.projectRoot, saved.disabledCategories);
            services.processManager.log("info", `Активные списки обновлены: ${info.mainEntries} доменов в main, ${info.googleEntries} в google`);
        }
        catch (error) {
            services.processManager.log("warn", `Не удалось обновить активные списки: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    const status = services.processManager.currentStatus();
    if (patch.autoTuneRules !== undefined)
        services.autoBypass?.onAutoTuneSetting?.(saved.autoTuneRules);
    if (patch.disabledCategories !== undefined)
        void Promise.resolve(services.autoBypass?.revalidateRules?.("настройки сервисов")).catch(() => undefined);
    const restartForServices = (patch.disabledCategories !== undefined || rulesToggle) &&
        status.state === "running" && !services.strategyTester.isRunning() &&
        !current.gameMode && !services.gameActive &&
        (patch.disabledCategories !== undefined || status.profileId === "auto");
    if (restartForServices) {
        const profileId = status.profileId ?? saved.presetId;
        try {
            const result = await services.processManager.start(profileId);
            if (result.state !== "running") throw Error(result.error || "Движок не запустился");
            services.processManager.log("info", rulesToggle
                ? "Движок перезапущен для применения настройки автоподбора правил"
                : "Движок перезапущен для применения выбранных сервисов");
        }
        catch (error) {
            services.processManager.log("warn", `Не удалось перезапустить движок после смены сервисов: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    else if (patch.dnsBypass !== undefined && services.dnsBypass) {
        if (status.state === "running") {
            if (saved.dnsBypass)
                await services.dnsBypass.apply();
            else
                await services.dnsBypass.restore();
        }
    }
    const latest = services.store.get();
    sendToWindows(ipcChannels_1.IpcChannels.settingsChangedEvent, latest);
    refreshTray(services);
    return latest;
}
async function refreshProfileCache(services) {
    services.profileList = await services.profiles.list();
    refreshTray(services);
}
async function switchProfileFromTray(services, profileId) {
    try {
        await persistSettings(services, { presetId: profileId });
        const state = services.processManager.currentStatus().state;
        if (state === "running" || state === "starting") {
            await services.processManager.start(profileId);
        }
        const profile = services.profileList.find((item) => item.id === profileId);
        showNotification(services.projectRoot, "PhantomZaiq", `Профиль маршрутизации: ${profile?.name ?? profileId}`);
    }
    catch (error) {
        services.processManager.log("error", `Не удалось переключить профиль: ${error instanceof Error ? error.message : String(error)}`);
    }
    finally {
        refreshTray(services);
    }
}
function sendTrayCommand(services, command) {
    const existed = mainWindow !== null && !mainWindow.isDestroyed();
    showMainWindow(services);
    const window = mainWindow;
    if (window === null || window.isDestroyed())
        return;
    if (existed && !window.webContents.isLoading()) {
        window.webContents.send(ipcChannels_1.IpcChannels.trayCommandEvent, command);
    }
    else {
        window.webContents.once("did-finish-load", () => {
            window.webContents.send(ipcChannels_1.IpcChannels.trayCommandEvent, command);
        });
    }
}
async function runTrayAction(services, action) {
    if (trayBusy)
        return;
    trayBusy = true;
    try {
        await action();
    }
    catch (error) {
        if (error?.name === "AbortError") return;
        const message = error instanceof Error ? error.message : String(error);
        services.processManager.log("error", message);
        showNotification(services.projectRoot, "PhantomZaiq", message);
    }
    finally {
        trayBusy = false;
        refreshTray(services);
    }
}
async function checkFromTray(services) {
    const report = await services.checkFull("manual");
    const failed = report.results
        .filter((result) => result.status !== "ok")
        .map((result) => result.category);
    const uniqueFailed = [...new Set(failed)];
    showNotification(services.projectRoot, `Доступно ${report.passed} из ${report.total}`, uniqueFailed.length === 0
        ? "Все сервисы отвечают"
        : `Не отвечают: ${uniqueFailed.slice(0, 5).join(", ")}`);
}
function buildTrayMenu(services, status) {
    const settings = services.store.get();
    const isRunning = status.state === "running" || status.state === "starting";
    const toProfileItem = (profile) => ({
        label: profile.name,
        type: "radio",
        checked: settings.presetId === profile.id,
        enabled: !services.strategyTester.isRunning() && (!(settings.gameMode || services.gameActive) || !isRunning),
        click: () => {
            void switchProfileFromTray(services, profile.id);
        },
    });
    const own = services.profileList.filter((profile) => !profile.builtin);
    const builtin = services.profileList.filter((profile) => profile.builtin);
    const profileItems = [];
    if (own.length > 0) {
        profileItems.push({ label: "Мои профили", enabled: false }, ...own.map(toProfileItem));
        if (builtin.length > 0)
            profileItems.push({ type: "separator" });
    }
    if (builtin.length > 0) {
        profileItems.push({ label: "Встроенные", enabled: false }, ...builtin.map(toProfileItem));
    }
    if (profileItems.length === 0)
        profileItems.push({ label: "Профили не найдены", enabled: false });
    const current = services.profileList.find((profile) => profile.id === settings.presetId);
    const since = status.state === "running" ? formatClock(status.startedAt) : "";
    const statusLine = `${statusLabel(status)}${since ? ` · с ${since}` : ""}`;
    const release = services.updates?.notice;
    return [
        { label: statusLine, enabled: false },
        { label: "Играю", type: "checkbox", checked: settings.gameMode,
          enabled: !services.strategyTester.isRunning(),
          click: () => void persistSettings(services,{gameMode:!settings.gameMode})
              .catch(error => { refreshTray(services); showNotification(services.projectRoot,"PhantomZaiq",error.message); }) },
        { label: `Профиль: ${current?.name ?? settings.presetId}`, enabled: false },
        { type: "separator" },
        {
            label: isRunning ? "Выключить" : "Включить",
            enabled: !trayBusy && status.state !== "stopping",
            click: () => {
                void runTrayAction(services, async () => {
                    if (isRunning)
                        await stopEngine(services);
                    else
                        await services.processManager.start(settings.presetId);
                });
            },
        },
        {
            label: "Перезапустить",
            enabled: !trayBusy && !settings.gameMode && !services.gameActive && !services.strategyTester.isRunning() && status.state === "running",
            click: () => {
                void runTrayAction(services, async () => {
                    await services.processManager.start(settings.presetId);
                });
            },
        },
        { label: "Профиль", submenu: profileItems },
        { type: "separator" },
        {
            label: "Проверить доступность",
            enabled: !trayBusy,
            click: () => {
                void runTrayAction(services, () => checkFromTray(services));
            },
        },
        {
            label: "Аварийная очистка драйвера",
            enabled: !trayBusy,
            click: () => {
                void runTrayAction(services, async () => {
                    const result = await stopEngine(services, true);
                    showNotification(services.projectRoot, "PhantomZaiq", result.actions.length > 0 ? result.actions.join("; ") : "Очистка выполнена");
                });
            },
        },
        { type: "separator" },
        { label: "Открыть PhantomZaiq", click: () => showMainWindow(services) },
        ...(release ? [{label: `Обновление ${release.latest} · открыть релиз`, click: () => openRelease(services, release)}] : []),
        {
            label: "Перейти",
            submenu: [
                { label: "Главная", click: () => sendTrayCommand(services, "open-page:dashboard") },
                { label: "Профили", click: () => sendTrayCommand(services, "open-page:profiles") },
                { label: "Списки", click: () => sendTrayCommand(services, "open-page:lists") },
                { label: "Система", click: () => sendTrayCommand(services, "open-page:system") },
            ],
        },
        { type: "separator" },
        {
            label: "Выход",
            click: () => {
                quitting = true;
                electron_1.app.quit();
            },
        },
    ];
}
function createTray(services) {
    try {
        const active = services.processManager.currentStatus().state === "running";
        trayIconActive = active;
        tray = new electron_1.Tray(loadTrayImage(services.projectRoot, active));
    }
    catch (error) {
        services.processManager.log("warn", `Не удалось создать значок трея: ${error instanceof Error ? error.message : String(error)}`);
        return;
    }
    tray.on("click", () => showMainWindow(services));
    tray.on("double-click", () => showMainWindow(services));
    refreshTray(services);
}
function createDesktopShortcut(services) {
    const shortcutPath = node_path_1.default.join(electron_1.app.getPath("desktop"), "PhantomZaiq.lnk");
    const ico = node_path_1.default.join(services.projectRoot, "assets", "icon.ico");
    const icon = (0, node_fs_1.existsSync)(ico) ? ico : iconPath(services.projectRoot);
    if (!(0, node_fs_1.existsSync)(icon))
        throw new Error("Не найдена иконка приложения");
    const script = node_path_1.default.resolve(process.argv[1] ?? node_path_1.default.join("dist", "electron", "electron", "main.js"));
    const target = process.execPath;
    const args = electron_1.app.isPackaged ? "" : `"${script}"`;
    const cwd = electron_1.app.isPackaged ? node_path_1.default.dirname(process.execPath) : services.projectRoot;
    const created = electron_1.shell.writeShortcutLink(shortcutPath, "create", {
        target,
        args,
        cwd,
        description: "PhantomZaiq — менеджер сетевых профилей (форк Zaiq, разработчик JarzyUndead)",
        icon,
        iconIndex: 0,
        appUserModelId: "com.phantomzaiq.app",
    });
    if (!created)
        throw new Error("Не удалось создать ярлык на рабочем столе");
    return { path: shortcutPath, exists: (0, node_fs_1.existsSync)(shortcutPath) };
}
function registerEmergencyHotkey(services) {
    const candidates = [
        { accelerator: "Control+Alt+Z", label: "Ctrl + Alt + Z" },
        { accelerator: "Control+Shift+Z", label: "Ctrl + Shift + Z" },
        { accelerator: "Control+Alt+Shift+Z", label: "Ctrl + Alt + Shift + Z" },
    ];
    const action = () => {
        const status = services.processManager.currentStatus();
        const active = services.strategyTester.isRunning() || services.processManager.hasProcess() ||
            status.state === "running" || status.state === "starting";
        if (!active) {
            showNotification(services.projectRoot, "PhantomZaiq", "Сетевой движок уже остановлен");
            return;
        }
        void stopEngine(services).then(() => {
            showNotification(services.projectRoot, "PhantomZaiq", "Аварийная остановка: сетевой движок остановлен");
            refreshTray(services);
        }).catch(error => showNotification(services.projectRoot, "PhantomZaiq", error.message));
    };
    for (const candidate of candidates) {
        if (electron_1.globalShortcut.register(candidate.accelerator, action)) {
            emergencyHotkeyLabel = candidate.label;
            return;
        }
    }
    emergencyHotkeyLabel = "не зарегистрирована";
    services.processManager.log("warn", "Аварийная горячая клавиша недоступна: все варианты заняты другими приложениями");
}
async function isAdmin() {
    if (adminCache !== null)
        return adminCache;
    if (process.platform !== "win32") {
        adminCache = false;
        return adminCache;
    }
    try {
        await execFileAsync("net", ["session"], { windowsHide: true });
        adminCache = true;
    }
    catch {
        adminCache = false;
    }
    return adminCache;
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function requireString(value, what) {
    if (typeof value !== "string" || value.length === 0) {
        throw new Error(`${what} должен быть непустой строкой`);
    }
    return value;
}
function parseAutoReactionPatch(value) {
    if (!isRecord(value))
        throw new Error("Некорректные настройки авто-реакции");
    const patch = {};
    if (typeof value["enabled"] === "boolean")
        patch.enabled = value["enabled"];
    if (typeof value["intervalMs"] === "number")
        patch.intervalMs = value["intervalMs"];
    if (typeof value["failureThreshold"] === "number") {
        patch.failureThreshold = value["failureThreshold"];
    }
    if (value["action"] === "notify" ||
        value["action"] === "restart" ||
        value["action"] === "restart-and-notify") {
        patch.action = value["action"];
    }
    if (typeof value["cooldownMs"] === "number")
        patch.cooldownMs = value["cooldownMs"];
    return patch;
}
function parseSettingsPatch(value) {
    if (!isRecord(value))
        throw new Error("Некорректные настройки");
    const patch = {};
    if (typeof value["presetId"] === "string" && value["presetId"].length > 0) {
        patch.presetId = value["presetId"];
    }
    if (typeof value["minimizeToTray"] === "boolean") {
        patch.minimizeToTray = value["minimizeToTray"];
    }
    if (typeof value["closeToTray"] === "boolean")
        patch.closeToTray = value["closeToTray"];
    if (typeof value["autoStart"] === "boolean")
        patch.autoStart = value["autoStart"];
    for (const key of ["gameMode", "quiet"])
        if (typeof value[key] === "boolean") patch[key] = value[key];
    if (typeof value["autoStartEngine"] === "boolean") {
        patch.autoStartEngine = value["autoStartEngine"];
    }
    if (typeof value["stealthDriver"] === "boolean") {
        patch.stealthDriver = value["stealthDriver"];
    }
    if (typeof value["dnsBypass"] === "boolean")
        patch.dnsBypass = value["dnsBypass"];
    if (typeof value["autoTuneRules"] === "boolean")
        patch.autoTuneRules = value["autoTuneRules"];
    if (Array.isArray(value["disabledCategories"])) {
        patch.disabledCategories = value["disabledCategories"].filter((category) => typeof category === "string");
    }
    if (typeof value["healthTimeoutMs"] === "number") {
        patch.healthTimeoutMs = value["healthTimeoutMs"];
    }
    if (value["autoReaction"] !== undefined) {
        patch.autoReaction = parseAutoReactionPatch(value["autoReaction"]);
    }
    return patch;
}
function parseHealthOptions(value) {
    if (value === undefined)
        return {};
    if (!isRecord(value))
        throw new Error("Некорректные параметры проверки");
    const options = {};
    if (typeof value["timeoutMs"] === "number")
        options.timeoutMs = value["timeoutMs"];
    if (typeof value["concurrency"] === "number")
        options.concurrency = value["concurrency"];
    if (Array.isArray(value["targetKeys"])) {
        options.targetKeys = value["targetKeys"].filter((key) => typeof key === "string");
    }
    return options;
}
// An interrupted measurement has no report. Keep expected cancellations out
// of Electron's IPC error log, while propagating actual failures.
function interruptedCheck(error) {
    if (error?.name === "AbortError") return null;
    throw error;
}
function assertListId(value, listManager) {
    const id = requireString(value, "Идентификатор списка");
    if (!listManager.isListId(id))
        throw new Error(`Неизвестный список: ${id}`);
    return id;
}
function parseAppFolder(value) {
    if (value === "project" || value === "engine" || value === "lists" || value === "core") {
        return value;
    }
    throw new Error("Неизвестная папка");
}
function parseProfilePatch(value) {
    if (!isRecord(value))
        throw new Error("Некорректные данные профиля");
    const patch = {};
    if (typeof value["name"] === "string")
        patch.name = value["name"];
    if (typeof value["description"] === "string")
        patch.description = value["description"];
    if (typeof value["basePresetId"] === "string")
        patch.basePresetId = value["basePresetId"];
    if (Array.isArray(value["enabledProfiles"])) {
        patch.enabledProfiles = value["enabledProfiles"].filter((name) => typeof name === "string");
    }
    return patch;
}
function parseStrategyOptions(value) {
    if (value === undefined)
        return {};
    if (!isRecord(value))
        throw new Error("Некорректные параметры автоподбора");
    const options = {};
    if (typeof value["timeoutMs"] === "number")
        options.timeoutMs = value["timeoutMs"];
    if (typeof value["settleMs"] === "number")
        options.settleMs = value["settleMs"];
    if (Array.isArray(value["targetKeys"])) {
        options.targetKeys = value["targetKeys"].filter((key) => typeof key === "string");
    }
    return options;
}
function getSenderWindow(event) {
    return electron_1.BrowserWindow.fromWebContents(event.sender);
}
function registerIpc(services) {
    require("./services/workspace").register(electron_1.ipcMain, services, {
        file: node_path_1.default.join(electron_1.app.getPath("userData"), "release-notices.json"),
        enabled: () => !quitting && services.autoUpdates() && !services.gameActive &&
            !services.store.get().gameMode && !services.store.get().quiet,
        changed: info => {
            if (quitting) return;
            sendToWindows("workspace:noticeChanged", info);
            refreshTray(services);
        },
        notify: info => notifyUpdate(services, info),
        log: message => services.processManager.log("warn", message),
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.appInfo, async () => {
        const executable = node_path_1.default.join(services.projectRoot, "runtime", "bin", "zaiq-engine.exe");
        const presetsFile = node_path_1.default.join(services.projectRoot, "config", "presets.json");
        const targetsFile = node_path_1.default.join(services.projectRoot, "config", "targets.json");
        return {
            name: "PhantomZaiq",
            version: resolveAppVersion(services.projectRoot),
            author: "JarzyUndead",
            github: "https://github.com/JarzyUndead",
            originalAuthor: "Andrey Morozov (andmz)",
            originalProject: "Zaiq",
            fork: true,
            platform: process.platform,
            isAdmin: await isAdmin(),
            projectRoot: services.projectRoot,
            engineDir: node_path_1.default.join(services.projectRoot, "runtime"),
            isPackaged: electron_1.app.isPackaged,
            portable: services.portable,
            engineReady: (0, node_fs_1.existsSync)(executable) && (0, node_fs_1.existsSync)(presetsFile) && (0, node_fs_1.existsSync)(targetsFile),
            emergencyHotkey: emergencyHotkeyLabel,
        };
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.appOpenFolder, async (_event, rawFolder) => {
        const folder = parseAppFolder(rawFolder);
        const target = folder === "project"
            ? services.projectRoot
            : folder === "engine"
                ? node_path_1.default.join(services.projectRoot, "runtime")
                : folder === "lists"
                    ? node_path_1.default.join(services.projectRoot, "runtime", "lists")
                    : node_path_1.default.join(services.projectRoot, "core");
        const problem = await electron_1.shell.openPath(target);
        if (problem)
            throw new Error(problem);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.appOpenExternal, async (_event, rawUrl) => {
        if (typeof rawUrl !== "string" || rawUrl.length > 2048) {
            throw new Error("Некорректная ссылка");
        }
        let parsed;
        try {
            parsed = new URL(rawUrl);
        }
        catch {
            throw new Error("Некорректная ссылка");
        }
        const allowedHosts = new Set(["t.me", "telegram.me", "telegram.org", "github.com", "www.github.com"]);
        if (parsed.protocol !== "https:" || !allowedHosts.has(parsed.hostname)) {
            throw new Error("Ссылка недоступна для открытия");
        }
        await electron_1.shell.openExternal(parsed.toString());
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.appCreateShortcut, () => {
        const shortcut = createDesktopShortcut(services);
        services.processManager.log("info", `Ярлык создан: ${shortcut.path}`);
        return shortcut;
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.windowMinimize, (event) => {
        getSenderWindow(event)?.minimize();
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.windowToggleMaximize, (event) => {
        const window = getSenderWindow(event);
        if (window === null)
            return false;
        if (window.isMaximized())
            window.unmaximize();
        else
            window.maximize();
        return window.isMaximized();
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.windowHide, (event) => {
        getSenderWindow(event)?.close();
    });
    electron_1.ipcMain.handle("window:release", event => {
        const w=getSenderWindow(event);
        if(!w || w!==mainWindow || quitting || !tray || tray.isDestroyed() || services.strategyTester.isRunning())
            throw Error("Сейчас нельзя выгрузить окно. Проверьте значок трея и завершите тест профилей.");
        setImmediate(()=>{
            if(w!==mainWindow || w.isDestroyed() || quitting || !tray || tray.isDestroyed())return;
            trayOnly=true;
            w.destroy();
        });
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.presetsList, () => (0, config_1.loadPresets)(services.projectRoot));
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.targetsList, () => (0, config_1.loadTargets)(services.projectRoot));
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.settingsGet, () => services.store.get());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.settingsSave, async (_event, rawPatch) => {
        const patch = parseSettingsPatch(rawPatch);
        if (patch.presetId !== undefined && !(await services.profiles.has(patch.presetId))) {
            throw new Error(`Профиль не найден: ${patch.presetId}`);
        }
        if (patch.disabledCategories !== undefined) {
            const known = new Set((0, config_1.loadTargets)(services.projectRoot).targets.map((target) => target.category.toLowerCase()));
            const kept = patch.disabledCategories.map((category) => category.trim().toLowerCase()).filter((category) => known.has(category));
            patch.disabledCategories = [...new Set(kept)];
            if (known.size && patch.disabledCategories.length === known.size)
                throw new Error("Оставьте включённым хотя бы один сервис");
        }
        const saved = await persistSettings(services, patch);
        if (patch.disabledCategories !== undefined) {
            services.processManager.log("info", saved.disabledCategories.length === 0
                ? "Все сервисы включены"
                : `Выключены сервисы: ${saved.disabledCategories.join(", ")}`);
        }
        return saved;
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.processStart, async (_event, rawProfileId) => {
        const profileId = requireString(rawProfileId, "Идентификатор профиля");
        const revision = services.processManager.revision;
        if (profileId !== services.store.get().presetId) await services.profiles.resolve(profileId);
        await persistSettings(services, { presetId: profileId });
        if (revision !== services.processManager.revision) return services.processManager.currentStatus();
        return services.processManager.start(profileId);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.processStop, () => {
        return stopEngine(services);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.processStatus, (_, waitForDriver) => {
        return services.processManager.getStatus(waitForDriver === true);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.processCleanup, () => stopEngine(services, true));
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.logsList, (_event, rawLimit) => {
        const limit = typeof rawLimit === "number" ? rawLimit : undefined;
        return services.processManager.getLogs(limit);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.logsClear, () => {
        services.logFeed.reset();
        services.processManager.clearLogs();
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.profilesList, (_, view) => services.profiles.list(view));
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.profilesClone, async (_event, rawId, rawName) => {
        const id = requireString(rawId, "Идентификатор профиля");
        const name = requireString(rawName, "Название профиля");
        const created = await services.profiles.clone(id, name);
        await refreshProfileCache(services);
        return created;
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.profilesUpdate, async (_event, rawId, rawPatch) => {
        const id = requireString(rawId, "Идентификатор профиля");
        const updated = await services.profiles.update(id, parseProfilePatch(rawPatch));
        await refreshProfileCache(services);
        return updated;
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.profilesRemove, async (_event, rawId) => {
        const id = requireString(rawId, "Идентификатор профиля");
        if (services.store.get().presetId === id) {
            throw new Error("Нельзя удалить профиль, выбранный для запуска");
        }
        await services.profiles.remove(id);
        await refreshProfileCache(services);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.profilesTest, async (_event, rawIds, rawOptions) => {
        if (quitting || services.autoBypass.isTuning())
            throw new Error("Дождитесь завершения фонового автоподбора");
        if (services.gameActive || services.store.get().gameMode)
            throw new Error("Тест профилей недоступен в режиме «Играю»");
        const ids = Array.isArray(rawIds)
            ? rawIds.filter((id) => typeof id === "string")
            : undefined;
        const task = services.strategyTester.run(ids, parseStrategyOptions(rawOptions));
        refreshTray(services);
        const report = await task;
        try {
            await services.strategyTestStore?.save(report);
        }
        catch (error) {
            services.processManager.log("warn", `Не удалось сохранить результаты автоподбора: ${error instanceof Error ? error.message : String(error)}`);
        }
        return report;
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.profilesTestCancel, () => {
        services.strategyTester.cancel();
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.profilesTestLast, () => {
        return services.strategyTestStore?.latest() ?? null;
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tiktokState, () => services.tiktok.getState());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tiktokEnable, () => services.tiktok.enable());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tiktokDisable, () => services.tiktok.disable());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tiktokOpen, async () => {
        const state = await services.tiktok.enable();
        if (!quitting && state.phase === "connected")
            await electron_1.shell.openExternal("https://www.tiktok.com/explore");
        return state;
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.listsList, () => services.listManager.list());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.listsRead, (_event, rawId) => {
        return services.listManager.read(assertListId(rawId, services.listManager));
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.listsSaveUser, async (_event, rawId, rawContent) => {
        const id = assertListId(rawId, services.listManager);
        if (typeof rawContent !== "string") throw new Error("Ожидается текст списка");
        const result = await services.listManager.saveUser(id, rawContent);
        services.processManager.log("info", `Список «${result.info.title}» сохранён (${result.info.userEntries} записей)`);
        return result;
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.listsAdd, async (_event, rawId, rawContent, rawOptions) => {
        const id = assertListId(rawId, services.listManager);
        if (typeof rawContent !== "string") throw new Error("Ожидается текст списка");
        const clear = isRecord(rawOptions) && rawOptions["clear"] === true;
        const result = await services.listManager.add(id, rawContent, { clear });
        services.processManager.log("info", `Список «${result.info.title}»: добавлено ${result.added}, дублей ${result.duplicates}, отклонено ${result.invalid}`);
        return result;
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.healthCheck, async (_event, rawOptions) => {
        const options = parseHealthOptions(rawOptions);
        if (!options.targetKeys?.length) return services.checkFull("manual", options).catch(interruptedCheck);
        await services.ready;
        return services.healthCheck.check(activeTargets(services), {
            ...options, fresh:services.processManager.currentStatus().profileId === "auto"
        });
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.historyList, async (_,view) => {
        await services.historyReady;
        return services.healthHistory.list(view);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.historyClear, async () => {
        await services.historyReady;
        await services.healthHistory.clear();
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.healthCheckSite, async (_event, rawHost, rawTimeout) => {
        const host = requireString(rawHost, "Адрес для проверки");
        const timeoutMs = typeof rawTimeout === "number" ? rawTimeout : undefined;
        await services.ready;
        return services.healthCheck.checkSite(host, timeoutMs);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.snapshotsList, () => services.snapshotManager.list());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.snapshotsCreate, (_event, rawLabel) => {
        const label = typeof rawLabel === "string" ? rawLabel : undefined;
        return services.snapshotManager.create(label, services.store.get().presetId);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.snapshotsApply, async (_event, rawId) => {
        if (services.strategyTester.isRunning() || services.autoBypass.isTuning())
            throw new Error("Дождитесь окончания автоподбора профиля");
        const id = requireString(rawId, "Идентификатор снапшота");
        const result = await services.snapshotManager.apply(id);
        services.healthHistory.cancel();
        if (result.restored.some(name => name === "config/dns-bypass.json" || name === "config/service-domains.json"))
            await services.reloadServiceConfig();
        if(result.restored.includes("core/settings.json")){
            const restored = await services.store.load();
            services.autoReaction.configure(restored.autoReaction);
            if (!services.portable) applyAutoStart(restored.autoStart);
            services.onGameModeChanged?.();
            sendToWindows(ipcChannels_1.IpcChannels.settingsChangedEvent,restored);
        }
        await refreshProfileCache(services);
        services.processManager.log("info", `Снапшот ${id} восстановлен (${result.restored.length} файлов)`);
        return result;
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.snapshotsRemove, async (_event, rawId) => {
        const id = requireString(rawId, "Идентификатор снапшота");
        await services.snapshotManager.remove(id);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.autoReactionState, () => services.autoReaction.getState());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.autoReactionConfigure, async (_event, rawPatch) => {
        const patch = parseAutoReactionPatch(rawPatch);
        await persistSettings(services,{autoReaction:patch});
        return services.autoReaction.getState();
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.autoReactionCheckNow, () => services.autoReaction.checkNow().catch(interruptedCheck));
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.autoRulesState, () => services.autoBypass.getRuleDiagnostics());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.autoRulesCheck, async () => {
        if (services.autoBypass.isTuning())
            throw new Error("Дождитесь завершения автоподбора правил");
        const report = await services.checkFull("manual", {}).catch(interruptedCheck);
        return { ...(await services.autoBypass.getRuleDiagnostics()), checked: report ? {passed: report.passed, total: report.total} : null };
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.autoRulesReset, async (_event, rawScope) => {
        const scope = rawScope === undefined || rawScope === null ? undefined : requireString(rawScope, "Неверное правило");
        return services.autoBypass.resetRules(scope);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.routerStatus, () => services.routerManager.getStatus());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.routerTest, () => services.routerManager.getStatus({ force: true }));
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.routerToggle, (_event, desired) => {
        const target = typeof desired === "boolean" ? desired : undefined;
        return services.routerManager.toggle(target);
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.routerConfigGet, () => services.routerManager.getPublicConfig());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.routerDetect, (_event, rawHost) => {
        const host = typeof rawHost === "string" && rawHost.trim() ? rawHost.trim() : undefined;
        return services.routerManager.detectRouter({ host });
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.routerConfigSave, async (_event, rawPatch) => {
        const patch = isRecord(rawPatch) ? rawPatch : {};
        const saved = await services.routerManager.configure(patch);
        services.routerManager.getStatus({ force: true }).catch(() => undefined);
        return saved;
    });
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tgwsStatus, () => services.tgws.getStatus());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tgwsToggle, (_event, desired) => services.tgws.toggle(typeof desired === "boolean" ? desired : undefined));
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tgwsStart, () => services.tgws.start());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tgwsStop, () => services.tgws.stop());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tgwsLink, () => services.tgws.openTelegramLink());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tgwsRestart, () => services.tgws.restart());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tgwsConfigGet, () => services.tgws.getPublicSettings());
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tgwsConfigSave, (_event, rawPatch) => services.tgws.configure(isRecord(rawPatch) ? rawPatch : {}));
    electron_1.ipcMain.handle(ipcChannels_1.IpcChannels.tgwsCopyLink, async () => {
        const status = await services.tgws.getStatus();
        electron_1.clipboard.writeText(status.link);
        return status;
    });
}
async function bootstrap() {
    const projectRoot = resolveProjectRoot();
    const store = new settingsStore_1.SettingsStore({ projectRoot });
    const settings = await store.load();
    if(!portable)applyAutoStart(settings.autoStart);
    const profiles = new profileStore_1.ProfileStore({ projectRoot });
    const listManager = new listManager_1.ListManager({ projectRoot });
    const logFeed = new LogFeed();
    let dnsBypass = null;
    const processManager = new processManager_1.ProcessManager({
        projectRoot,
        profiles,
        imagesAbsent: images => servicesRef?.imagesAbsent?.(images),
        getSettings: () => servicesRef?.gameActive ? {...store.get(),gameMode:true} : store.get(),
        getAutoRules: () => servicesRef?.autoBypass.activeRules(),
        getAutoRuleHosts: (choices, trialScope) => servicesRef?.autoBypass?.siteHostsByScope(choices, trialScope),
        getDisabledCategories: () => store.get().disabledCategories,
        prepare: () => {
            const repaired = listManager.ensureUserFiles();
            try {
                (0, serviceRouting_1.writeActiveLists)(projectRoot, store.get().disabledCategories);
            }
            catch (error) {
                processManager.log("warn", `Не удалось обновить активные списки: ${error instanceof Error ? error.message : String(error)}`);
            }
            return repaired;
        },
        onBeforeStart: async signal => {
            await ready;
            if (signal.aborted) return;
            if (!dnsBypass || !store.get().dnsBypass || (processManager.holdCleanup && dnsBypass.isApplied())) return;
            const cancel = () => dnsBypass.cancelPending();
            signal.addEventListener("abort", cancel, {once: true});
            try { await dnsBypass.apply(); }
            finally { signal.removeEventListener("abort", cancel); }
        },
        onAfterStop: restarting => {
            // The next profile revalidates hosts and resolutions before spawn.
            // Keep unchanged Windows rules only for a direct, in-app switch.
            if (restarting && !quitting && dnsBypass?.canRefreshInPlace()) return;
            return dnsBypass?.restore();
        },
        onStatus: (status) => {
            if (lastEngineState !== status.state) servicesRef?.healthHistory.cancel();
            if (servicesRef?.strategyTester.isRunning() === true || servicesRef?.autoBypass?.isTuning?.() === true) {
                lastEngineState = status.state;
                return;
            }
            sendToWindows(ipcChannels_1.IpcChannels.processStatusEvent, status);
            if (status.state === "running" && lastEngineState !== "running") {
                servicesRef?.healthHistory.scheduleSoon();
            }
            lastEngineState = status.state;
            if (servicesRef)
                refreshTray(servicesRef);
        },
        onLog: entry => logFeed.push(entry),
    });
    dnsBypass = new dnsBypass_1.DnsBypass({
        projectRoot,
        isEnabled: () => store.get().dnsBypass,
        getDisabledCategories: () => store.get().disabledCategories,
        onLog: (level, message) => processManager.log(level, message),
    });
    // Recover previous DNS changes while the window loads. No launch or
    // service check may run against DNS left over from a failed session.
    const dnsReady = dnsBypass.restore();
    const tiktok = new tiktokBypass_1.TikTokBypass({
        projectRoot,
        onLog: (level, message) => processManager.log(level, message),
        onState: (state) => sendToWindows(ipcChannels_1.IpcChannels.tiktokStateEvent, state),
    });
    const healthCheck = new healthCheck_1.HealthCheck({
        getStaticHost: (hostname) => dnsBypass.isApplied() && store.get().dnsBypass ? dnsBypass.getHostAddress(hostname) : null,
    });
    const snapshotManager = new snapshotManager_1.SnapshotManager({ projectRoot });
    const loadEnabledTargets = () => filterTargetsByDisabled((0, config_1.loadTargets)(projectRoot), store.get().disabledCategories);
    const defaults = () => ({timeoutMs:store.get().healthTimeoutMs, concurrency:healthCheck_1.DEFAULT_CONCURRENCY});
    const checkFull = async (source, options) => {
        await ready;
        if (quitting || strategyTester.isRunning() || autoBypass.isTuning() ||
            ["starting", "stopping"].includes(processManager.currentStatus().state))
            throw Error("Дождитесь завершения переключения профиля");
        return healthHistory.checkFull(source, {...defaults(), ...options});
    };
    const discordUdp = () => servicesRef?.discordUdp?.();
    const autoReaction = new autoReaction_1.AutoReaction({
        discordUdp,
        paused: () => quitting || !servicesRef || servicesRef.strategyTester.isRunning() || servicesRef.networkPaused || servicesRef.vpnPaused || servicesRef.gameActive || store.get().gameMode || servicesRef.autoBypass.isProcessing(),
        healthCheck,
        checkFull: () => checkFull("reaction"),
        processManager,
        loadTargets: loadEnabledTargets,
        getFallbackPresetId: () => store.get().presetId,
        initialSettings: settings.autoReaction,
        onAction: (message) => sendToWindows(ipcChannels_1.IpcChannels.autoReactionEvent, message),
        notify: (title, body) => showNotification(projectRoot, title, body),
        onLog: (level, message) => processManager.log(level, message),
    });
    const strategyTester = new strategyTester_1.StrategyTester({
        processManager,
        healthCheck,
        profiles,
        loadTargets: loadEnabledTargets,
        onProgress: (progress) => sendToWindows(ipcChannels_1.IpcChannels.profilesTestProgress, progress),
        onLog: (level, message) => processManager.log(level, message),
    });
    const strategyTestStore = new strategyTestStore_1.StrategyTestStore({
        projectRoot,
        onLog: (level, message) => processManager.log(level, message),
    });
    const healthHistory = new healthHistory_1.HealthHistory({
        projectRoot,
        defaults,
        onProgress: progress => sendToWindows("health:progress", progress),
        runCheck: options => healthCheck.check(loadEnabledTargets(), {
            ...options, fresh:processManager.currentStatus().profileId === "auto"
        }),
        getContext: () => {
            const status = processManager.currentStatus();
            const current = store.get();
            return {
                // Во время автоподбора движок перезапускается — такие замеры не пишем.
                engineRunning: !quitting && status.state === "running" && !strategyTester.isRunning() && !servicesRef?.autoBypass.isTuning() &&
                    !servicesRef?.gameActive && !store.get().gameMode && !servicesRef?.vpnPaused && !servicesRef?.networkPaused,
                revision:processManager.revision,
                state:status.state,
                disabled:current.disabledCategories,
                dns:current.dnsBypass,
                profileName: status.profileName,
            };
        },
        onPoint: (point, report) => {
            sendToWindows(ipcChannels_1.IpcChannels.historyPointEvent, point);
            if (point.engineRunning) servicesRef?.autoBypass.observeReport(report);
        },
        onLog: (level, message) => processManager.log(level, message),
    });
    let serviceMap = (0, serviceRouting_1.loadServiceDomainMap)(projectRoot);
    let disabledKey, disabledRoots, lastHosts, filteredHosts;
    const filterHosts = hosts => {
        const disabled = store.get().disabledCategories;
        if (!disabled.length) return hosts;
        const key = JSON.stringify(disabled);
        if (key !== disabledKey) {
            disabledRoots = serviceRouting_1.collectDisabledRoots(serviceMap, disabled);
            disabledKey = key;
            lastHosts = undefined;
        }
        if (hosts === lastHosts) return filteredHosts;
        const filtered = hosts.filter(host => !serviceRouting_1.matchesAnyRoot(host, disabledRoots));
        if (hosts.length > 1) {
            lastHosts = hosts;
            filteredHosts = filtered;
        }
        return filtered;
    };
    const categoryForHost = (host) => {
        for (const [category, roots] of serviceMap) {
            if ((0, serviceRouting_1.matchesAnyRoot)(host, roots))
                return category;
        }
        return null;
    };
    const autoBypass = new autoBypass_1.AutoBypass({
        discordUdp,
        filterHosts,
        paused: () => quitting || !servicesRef || servicesRef.networkPaused || servicesRef.vpnPaused || servicesRef.gameActive || store.get().gameMode || servicesRef.strategyTester.isRunning(),
        projectRoot,
        processManager,
        profiles,
        healthCheck,
        dnsBypass,
        dnsBypassEnabled: () => store.get().dnsBypass,
        isAutoTuneEnabled: () => store.get().autoTuneRules !== false,
        resolveDoh: (host, timeoutMs) => (0, dohResolver_1.resolveViaDoh)(host, timeoutMs),
        categoryForHost,
        loadTargets: loadEnabledTargets,
        onRulesChanged: () => healthHistory.scheduleSoon(),
        getRankedProfileIds: (category, builtin) =>
            rankedFor(category, strategyTestStore.latest(), healthHistory.list(), builtin),
        onLog: (level, message) => processManager.log(level, message),
        onProfileSelected: async (profileId) => {
            const saved = await store.save({ presetId: profileId });
            sendToWindows(ipcChannels_1.IpcChannels.settingsChangedEvent, saved);
            if (servicesRef)
                refreshTray(servicesRef);
        },
    });
    const routerManager = new routerManager_1.RouterManager({
        safeStorage: electron_1.safeStorage,
        projectRoot,
        onLog: (level, message) => processManager.log(level, message),
        onStatus: (status) => sendToWindows(ipcChannels_1.IpcChannels.routerStatusEvent, status),
    });
    const historyReady = healthHistory.load();
    const ready = Promise.all([historyReady, dnsReady]);
    const [profileList] = await Promise.all([
        profiles.list(), routerManager.load(), autoBypass.loadState(), dnsBypass.load(), tiktok.init(), strategyTestStore.load()
    ]);
    healthHistory.start();
    const tgws = new tgwsProxyManager_1.TgWsProxyManager({
        projectRoot,
        imagesAbsent: images => servicesRef?.imagesAbsent?.(images),
        onLog: (level, message) => processManager.log(level, message),
        onStatus: (status) => sendToWindows(ipcChannels_1.IpcChannels.tgwsStatusEvent, status),
        openExternal: (url) => electron_1.shell.openExternal(url),
    });
    const services = {
        vpnPaused:true,
        portable,
        projectRoot,
        store,
        profiles,
        profileList,
        logFeed,
        processManager,
        listManager,
        healthCheck,
        ready, historyReady, checkFull,
        snapshotManager,
        autoReaction,
        autoBypass,
        routerManager,
        tgws,
        strategyTester,
        strategyTestStore,
        healthHistory,
        dnsBypass,
        tiktok,
        reloadServiceConfig: async () => {
            serviceMap = serviceRouting_1.loadServiceDomainMap(projectRoot);
            disabledKey = undefined;
            await dnsBypass.enqueue(() => dnsBypass.load());
        },
    };
    servicesRef = services;
    const desktop = await require("./services/desktop").register(electron_1,services,
        ()=>showMainWindow(services),()=>refreshProfileCache(services));
    registerIpc(services);
    createTray(services);
    windowReady=true;
    if(desktop.startInTray&&tray&&!tray.isDestroyed()&&!requestedWindow&&!mainWindow)trayOnly=true;
    else if(!mainWindow)createMainWindow(services);
    registerEmergencyHotkey(services);
    await Promise.all([desktop.init(), ready]);
    if (quitting) return;
    void services.updates.start();
    autoBypass.start();
    if (!desktop.recovery) {
        void tgws.autoStart().catch((error) => {
            processManager.log("warn", `Telegram-прокси: автозапуск не удался — ${error instanceof Error ? error.message : String(error)}`);
        });
        if (tiktok.shouldAutoStart()) {
            void tiktok.startIfEnabled().catch((error) => {
                processManager.log("warn", `TikTok-обход: автозапуск не удался — ${error instanceof Error ? error.message : String(error)}`);
            });
        }
        const current = store.get();
        if (settings.autoStartEngine && current.autoStartEngine && !current.gameMode && !services.gameActive &&
            processManager.revision === 0 && !strategyTester.isRunning()) {
            void processManager.start(current.presetId).catch((error) => {
                processManager.log("error", `Автозапуск профиля не удался: ${error instanceof Error ? error.message : String(error)}`);
            });
        }
    }
    electron_1.app.on("activate", () => {
        if (electron_1.BrowserWindow.getAllWindows().length === 0)
            createMainWindow(services);
        else
            showMainWindow(services);
    });
}
const portable = (0,node_fs_1.existsSync)(node_path_1.default.join(resolveProjectRoot(),"portable.flag"));
if(portable){
    const local = node_path_1.default.join(resolveProjectRoot(),"portable-data");
    require("node:fs").mkdirSync(local,{recursive:true});
    electron_1.app.setPath("userData",local);
    electron_1.app.setPath("sessionData",local);
}
// Electron requires graphics configuration before the ready event.
try{
    const file=node_path_1.default.join(electron_1.app.getPath("userData"),"desktop-v2.json");
    const saved=JSON.parse((0,node_fs_1.readFileSync)(file,"utf8"));
    if(saved?.softwareRendering===true)electron_1.app.disableHardwareAcceleration();
}catch{ /* First launch or damaged preferences: keep the default renderer. */ }
let requestedWindow=false,windowReady=false;
const hasSingleInstanceLock = electron_1.app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
    electron_1.app.quit();
}
else {
    electron_1.app.setAppUserModelId("com.phantomzaiq.app");
    electron_1.app.on("second-instance", () => {
        requestedWindow=true;
        if (servicesRef&&windowReady)
            showMainWindow(servicesRef);
    });
    electron_1.app.on("window-all-closed", () => {
        if (trayOnly && tray && !tray.isDestroyed() && !quitting)return;
        if (process.platform !== "darwin")
            electron_1.app.quit();
    });
    electron_1.app.on("before-quit", (event) => {
        quitting = true;
        if (shutdownComplete || !servicesRef) return;
        event.preventDefault();
        if (shutdownStarted) return;
        shutdownStarted = true;
        const s = servicesRef;
        s.strategyTester.cancel({stopEngine: true});
        s.autoReaction.stop();
        s.autoBypass.stop();
        s.healthHistory.stop();
        s.tiktok.shutdownSync();
        // processManager.shutdown waits for startup and runs the DNS cleanup hook.
        const tasks = [
            s.processManager.shutdown().catch(async error => {
                s.processManager.log("error", error.message);
                await s.dnsBypass.restore();
            }),
            s.tgws.shutdown(), s.stopOutages?.(), s.updates?.stop(), s.healthHistory.writeChain,
            s.autoBypass.pendingSave, s.strategyTestStore.writeChain,
            s.store.pending, s.profiles.writes.pending, s.listManager.writes.pending, s.routerManager.writes.pending,
        ];
        Promise.allSettled(tasks).finally(() => {
            shutdownComplete = true;
            electron_1.app.quit();
        });
    });
    electron_1.app.on("will-quit", () => {
        electron_1.globalShortcut.unregisterAll();
        tray?.destroy();
        tray = null;
    });
    void electron_1.app
        .whenReady()
        .then(bootstrap)
        .catch((error) => {
        console.error("PhantomZaiq: критическая ошибка запуска", error);
        electron_1.app.quit();
    });
}
