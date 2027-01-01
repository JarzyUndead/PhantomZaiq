"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const ipcChannels_1 = require("./ipcChannels");
const {canRelease}=require("./services/trayIdle");
electron_1.ipcRenderer.on("tray:check",(_,token)=>{
    if(canRelease(document))electron_1.ipcRenderer.send("tray:idle",token);
});
let pendingTrayCommand;
const trayCallbacks=new Set();
electron_1.ipcRenderer.on(ipcChannels_1.IpcChannels.trayCommandEvent,(_,command)=>{
    if(!trayCallbacks.size)pendingTrayCommand=command;
    else for(const callback of trayCallbacks)callback(command);
});
async function invoke(channel, ...args) {
    const result = await electron_1.ipcRenderer.invoke(channel, ...args);
    return result;
}
async function checkReport(channel, ...args) {
    const report = await invoke(channel, ...args);
    // The fallback UI predates cancellation and always expects a complete report.
    if (report === null && new URLSearchParams(location.search).has("classic"))
        throw Error("Проверка отменена: состояние изменилось");
    return report;
}
function subscribe(channel, callback) {
    const listener = (_event, payload) => {
        callback(payload);
    };
    electron_1.ipcRenderer.on(channel, listener);
    return () => {
        electron_1.ipcRenderer.removeListener(channel, listener);
    };
}
let logReaders = 0;
// Several components request the same data in one React commit. Share only
// synchronous reads in this turn, never a result across an awaited edit.
const reads = new Map();
function readOnce(channel) {
    if (!reads.has(channel)) {
        reads.set(channel, invoke(channel));
        queueMicrotask(() => reads.delete(channel));
    }
    return reads.get(channel);
}
function onLogBatch(callback) {
    const off = subscribe(ipcChannels_1.IpcChannels.logsEntryEvent, callback);
    if (++logReaders === 1) electron_1.ipcRenderer.send(ipcChannels_1.IpcChannels.logsWatch, true);
    let active = true;
    return () => {
        if (!active) return;
        active = false;
        off();
        if (--logReaders === 0) electron_1.ipcRenderer.send(ipcChannels_1.IpcChannels.logsWatch, false);
    };
}
const api = {
    desktop: {
        get: () => invoke("desktop:get"),
        save: patch => invoke("desktop:save", patch),
        sample: () => invoke("desktop:sample"),
        memory: () => invoke("desktop:memory"),
        ping: () => invoke("desktop:ping"),
        dns: () => invoke("desktop:dns"),
        connection: () => invoke("desktop:connection"),
        compare: () => invoke("desktop:compare"),
        families: () => invoke("desktop:families"),
        outages: () => invoke("desktop:outages"),
        clearOutages: () => invoke("desktop:clearOutages"),
        onOutages: callback => subscribe("desktop:outages",callback),
        onConnection: callback => subscribe("desktop:connection",callback),
        mini: on => invoke("desktop:mini", on),
        verify: () => invoke("desktop:verify"),
        prefsState: () => invoke("desktop:prefsState"),
        previousPrefs: () => invoke("desktop:previousPrefs"),
        checkPackage: expected => invoke("desktop:checkPackage",expected),
        importProfiles: data => invoke("desktop:import", data),
        recovery: () => invoke("desktop:recovery"),
        automatic: () => invoke("desktop:automatic"),
        onGame: callback => subscribe("desktop:game",callback),
    },
    platform: process.platform,
    app: {
        release: () => invoke("workspace:release"),
        updateNotice: () => invoke("workspace:notice"),
        onUpdate: callback => subscribe("workspace:noticeChanged", callback),
        dismissUpdate: tag => invoke("workspace:dismiss", tag),
        diagnostics: () => invoke("workspace:diagnostics"),
        info: () => invoke(ipcChannels_1.IpcChannels.appInfo),
        openFolder: (folder) => invoke(ipcChannels_1.IpcChannels.appOpenFolder, folder),
        openExternal: (url) => invoke(ipcChannels_1.IpcChannels.appOpenExternal, url),
        createShortcut: () => invoke(ipcChannels_1.IpcChannels.appCreateShortcut),
        window: {
            release: () => invoke("window:release"),
            minimize: () => invoke(ipcChannels_1.IpcChannels.windowMinimize),
            toggleMaximize: () => invoke(ipcChannels_1.IpcChannels.windowToggleMaximize),
            hide: () => invoke(ipcChannels_1.IpcChannels.windowHide),
        },
        onTrayCommand: callback => {
            trayCallbacks.add(callback);
            if(pendingTrayCommand){
                const command=pendingTrayCommand;
                pendingTrayCommand=undefined;
                callback(command);
            }
            return ()=>trayCallbacks.delete(callback);
        },
    },
    presets: {
        list: () => invoke(ipcChannels_1.IpcChannels.presetsList),
    },
    targets: {
        list: () => invoke(ipcChannels_1.IpcChannels.targetsList),
    },
    settings: {
        get: () => readOnce(ipcChannels_1.IpcChannels.settingsGet),
        save: (patch) => invoke(ipcChannels_1.IpcChannels.settingsSave, patch),
        onChange: (callback) => subscribe(ipcChannels_1.IpcChannels.settingsChangedEvent, callback),
    },
    process: {
        start: (profileId) => invoke(ipcChannels_1.IpcChannels.processStart, profileId),
        stop: () => invoke(ipcChannels_1.IpcChannels.processStop),
        status: (waitForDriver) => invoke(ipcChannels_1.IpcChannels.processStatus, waitForDriver === true),
        cleanup: () => invoke(ipcChannels_1.IpcChannels.processCleanup),
        onStatus: (callback) => subscribe(ipcChannels_1.IpcChannels.processStatusEvent, callback),
    },
    profiles: {
        list: () => readOnce(ipcChannels_1.IpcChannels.profilesList),
        editor: () => invoke(ipcChannels_1.IpcChannels.profilesList, "editor"),
        clone: (id, name) => invoke(ipcChannels_1.IpcChannels.profilesClone, id, name),
        update: (id, patch) => invoke(ipcChannels_1.IpcChannels.profilesUpdate, id, patch),
        remove: (id) => invoke(ipcChannels_1.IpcChannels.profilesRemove, id),
        test: (profileIds, options) => invoke(ipcChannels_1.IpcChannels.profilesTest, profileIds, options),
        cancelTest: () => invoke(ipcChannels_1.IpcChannels.profilesTestCancel),
        lastTest: () => invoke(ipcChannels_1.IpcChannels.profilesTestLast),
        onTestProgress: (callback) => subscribe(ipcChannels_1.IpcChannels.profilesTestProgress, callback),
    },
    tiktok: {
        state: () => invoke(ipcChannels_1.IpcChannels.tiktokState),
        enable: () => invoke(ipcChannels_1.IpcChannels.tiktokEnable),
        disable: () => invoke(ipcChannels_1.IpcChannels.tiktokDisable),
        open: () => invoke(ipcChannels_1.IpcChannels.tiktokOpen),
        onState: (callback) => subscribe(ipcChannels_1.IpcChannels.tiktokStateEvent, callback),
    },
    logs: {
        list: (limit) => invoke(ipcChannels_1.IpcChannels.logsList, limit),
        clear: () => invoke(ipcChannels_1.IpcChannels.logsClear),
        onBatch: onLogBatch,
        onEntry: callback => onLogBatch(rows => { for (const row of rows) callback(row); }),
    },
    lists: {
        list: () => invoke(ipcChannels_1.IpcChannels.listsList),
        read: (id) => invoke(ipcChannels_1.IpcChannels.listsRead, id),
        saveUser: (id, content) => invoke(ipcChannels_1.IpcChannels.listsSaveUser, id, content),
        add: (id, content, options) => invoke(ipcChannels_1.IpcChannels.listsAdd, id, content, options),
    },
    health: {
        onProgress: callback => subscribe("health:progress", callback),
        check: (options) => checkReport(ipcChannels_1.IpcChannels.healthCheck, options),
        checkSite: (host, timeoutMs) => invoke(ipcChannels_1.IpcChannels.healthCheckSite, host, timeoutMs),
    },
    history: {
        list: view => invoke(ipcChannels_1.IpcChannels.historyList,view),
        clear: () => invoke(ipcChannels_1.IpcChannels.historyClear),
        onPoint: (callback) => subscribe(ipcChannels_1.IpcChannels.historyPointEvent, callback),
    },
    snapshots: {
        list: () => invoke(ipcChannels_1.IpcChannels.snapshotsList),
        create: (label) => invoke(ipcChannels_1.IpcChannels.snapshotsCreate, label),
        apply: (id) => invoke(ipcChannels_1.IpcChannels.snapshotsApply, id),
        remove: (id) => invoke(ipcChannels_1.IpcChannels.snapshotsRemove, id),
    },
    autoReaction: {
        state: () => invoke(ipcChannels_1.IpcChannels.autoReactionState),
        configure: (patch) => invoke(ipcChannels_1.IpcChannels.autoReactionConfigure, patch),
        checkNow: () => checkReport(ipcChannels_1.IpcChannels.autoReactionCheckNow),
        onAction: (callback) => subscribe(ipcChannels_1.IpcChannels.autoReactionEvent, callback),
    },
    autoRules: {
        list: () => invoke(ipcChannels_1.IpcChannels.autoRulesState),
        checkNow: () => invoke(ipcChannels_1.IpcChannels.autoRulesCheck),
        reset: (scope) => invoke(ipcChannels_1.IpcChannels.autoRulesReset, scope),
    },
    router: {
        status: () => invoke(ipcChannels_1.IpcChannels.routerStatus),
        test: () => invoke(ipcChannels_1.IpcChannels.routerTest),
        toggle: (desired) => invoke(ipcChannels_1.IpcChannels.routerToggle, desired),
        configGet: () => invoke(ipcChannels_1.IpcChannels.routerConfigGet),
        configSave: (patch) => invoke(ipcChannels_1.IpcChannels.routerConfigSave, patch),
        detect: (host) => invoke(ipcChannels_1.IpcChannels.routerDetect, host),
        onStatus: (callback) => subscribe(ipcChannels_1.IpcChannels.routerStatusEvent, callback),
    },
    tgws: {
        status: () => invoke(ipcChannels_1.IpcChannels.tgwsStatus),
        toggle: (desired) => invoke(ipcChannels_1.IpcChannels.tgwsToggle, desired),
        start: () => invoke(ipcChannels_1.IpcChannels.tgwsStart),
        stop: () => invoke(ipcChannels_1.IpcChannels.tgwsStop),
        link: () => invoke(ipcChannels_1.IpcChannels.tgwsLink),
        restart: () => invoke(ipcChannels_1.IpcChannels.tgwsRestart),
        configGet: () => invoke(ipcChannels_1.IpcChannels.tgwsConfigGet),
        configSave: (patch) => invoke(ipcChannels_1.IpcChannels.tgwsConfigSave, patch),
        copyLink: () => invoke(ipcChannels_1.IpcChannels.tgwsCopyLink),
        onStatus: (callback) => subscribe(ipcChannels_1.IpcChannels.tgwsStatusEvent, callback),
    },
};
electron_1.contextBridge.exposeInMainWorld("zaiqAPI", api);

// Плавающая кнопка «Роутер» + окно настроек SSH.
// Внедряется из preload в изолированном Shadow DOM, чтобы не менять
// минифицированный React-бандл рендерера.
function injectRouterWidget() {
    if (window.top !== window || document.getElementById("zaiq-router-widget"))
        return;
    const host = document.createElement("div");
    host.id = "zaiq-router-widget";
    host.style.cssText = "position:fixed;bottom:16px;z-index:70;pointer-events:auto;-webkit-app-region:no-drag;";
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
<style>
  :host { all: initial; }
  * { box-sizing: border-box; }
  .wrap { position: relative; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; font-family: "Segoe UI", system-ui, sans-serif; -webkit-app-region: no-drag; }
  .fab { width: 44px; height: 44px; border-radius: 999px; border: 1px solid rgba(160,107,232,.55); background: rgba(13,9,22,.96); color: #c4b5fd; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; box-shadow: 0 10px 26px rgba(0,0,0,.5); backdrop-filter: blur(8px); transition: border-color .15s, background .15s, color .15s, transform .1s; }
  .fab:hover { border-color: rgba(160,107,232,.95); background: rgba(24,16,40,.98); color: #ede9fe; }
  .fab:active { transform: translateY(1px); }
  .panel { position: absolute; right: 0; bottom: 54px; width: 318px; padding: 10px; border-radius: 14px; border: 1px solid rgba(160,107,232,.32); background: rgba(12,8,21,.98); box-shadow: 0 18px 44px rgba(0,0,0,.6); backdrop-filter: blur(10px); display: flex; flex-direction: column; gap: 6px; }
  .panel[hidden] { display: none; }
  .panel-head { display: flex; align-items: center; justify-content: space-between; padding: 2px 4px 4px; font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #9d8ec4; }
  .xbtn { width: 22px; height: 22px; border-radius: 6px; border: 0; background: transparent; color: #7c8ba1; font-size: 11px; cursor: pointer; }
  .xbtn:hover { background: rgba(148,163,184,.12); color: #e2e8f0; }
  .prow { display: flex; align-items: center; gap: 6px; }
  .rowbtn { flex: 1 1 auto; min-width: 0; display: inline-flex; align-items: center; gap: 9px; padding: 8px 10px; border-radius: 9px; border: 1px solid rgba(148,163,184,.16); background: rgba(20,14,34,.75); color: #ede9fe; font-size: 12px; font-weight: 600; text-align: left; cursor: pointer; transition: border-color .15s, background .15s; }
  .rowbtn:hover { border-color: rgba(160,107,232,.6); background: rgba(28,20,46,.9); }
  .rowbtn:disabled { opacity: .65; cursor: progress; }
  .rtxt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .icobtn { flex: none; width: 32px; height: 32px; border-radius: 9px; border: 1px solid rgba(148,163,184,.2); background: rgba(20,14,34,.75); color: #cbd5e1; font-size: 13px; line-height: 1; cursor: pointer; }
  .icobtn:hover { border-color: rgba(160,107,232,.6); color: #ede9fe; }
  .icobtn.hot { border-color: rgba(160,107,232,.9); color: #ede9fe; }
  .dot { width: 8px; height: 8px; border-radius: 999px; background: #64748b; box-shadow: 0 0 0 3px rgba(100,116,139,.2); flex: none; }
  .dot.ok { background: #a06be8; box-shadow: 0 0 0 3px rgba(160,107,232,.24); }
  .dot.off { background: #fbbf24; box-shadow: 0 0 0 3px rgba(251,191,36,.18); }
  .dot.err { background: #fb7185; box-shadow: 0 0 0 3px rgba(251,113,133,.2); }
  .dot.busy { background: #60a5fa; box-shadow: 0 0 0 3px rgba(96,165,250,.2); }
  .toast { position: absolute; right: 0; bottom: 60px; max-width: 360px; padding: 8px 11px; border-radius: 10px; border: 1px solid rgba(148,163,184,.25); background: rgba(11,8,20,.97); color: #e2e8f0; font-size: 12px; line-height: 1.35; box-shadow: 0 10px 28px rgba(0,0,0,.5); }
  .toast.err { border-color: rgba(251,113,133,.5); color: #fecdd3; }
  .modal { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(2,6,12,.62); backdrop-filter: blur(3px); -webkit-app-region: no-drag; }
  .modal[hidden] { display: none; }
  .card { width: 430px; max-width: calc(100vw - 40px); max-height: calc(100vh - 60px); overflow: auto; padding: 18px; border-radius: 16px; border: 1px solid rgba(148,163,184,.22); background: #0c121b; color: #e2e8f0; box-shadow: 0 24px 60px rgba(0,0,0,.6); font-family: "Segoe UI", system-ui, sans-serif; }
  .card h3 { margin: 0 0 4px; font-size: 15px; font-weight: 650; color: #f1f5f9; }
  .hint { margin: 0 0 12px; font-size: 11.5px; line-height: 1.45; color: #7c8ba1; }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 9px; font-size: 12px; color: #94a3b8; }
  .field input, .field textarea { width: 100%; padding: 7px 9px; border-radius: 8px; border: 1px solid rgba(148,163,184,.22); background: rgba(15,23,34,.9); color: #e2e8f0; font: 12px "Segoe UI", system-ui, sans-serif; outline: none; }
  .field input:focus, .field textarea:focus { border-color: rgba(160,107,232,.65); }
  .field textarea { resize: vertical; min-height: 44px; font-family: Consolas, monospace; font-size: 11px; }
  .check { display: flex; align-items: center; gap: 8px; margin: 4px 0 10px; font-size: 12px; color: #cbd5e1; }
  .check input { accent-color: #a06be8; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
  .btn { padding: 7px 12px; border-radius: 8px; border: 1px solid rgba(148,163,184,.25); background: rgba(15,23,34,.9); color: #cbd5e1; font-size: 12px; cursor: pointer; }
  .btn:hover { border-color: rgba(160,107,232,.55); color: #ede9fe; }
  .btn.primary { background: rgba(160,107,232,.16); border-color: rgba(160,107,232,.5); color: #ddd6fe; }
  .btn:disabled { opacity: .6; cursor: progress; }
  .msg { min-height: 16px; margin-top: 8px; font-size: 11.5px; color: #94a3b8; white-space: pre-wrap; word-break: break-word; }
  .msg.err { color: #fda4af; }
  .msg.ok { color: #c4b5fd; }
  .detect { display: flex; flex-direction: column; gap: 5px; margin: 0 0 11px; padding: 9px 10px; border-radius: 10px; border: 1px solid rgba(148,163,184,.2); background: rgba(15,23,34,.6); font-size: 11.5px; line-height: 1.45; color: #cbd5e1; }
  .detect.ok { border-color: rgba(160,107,232,.55); background: rgba(160,107,232,.09); }
  .detect.warn { border-color: rgba(251,191,36,.4); background: rgba(251,191,36,.06); }
  .detect-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 650; color: #e2e8f0; }
  .detect-text { color: #9aa8bd; }
  .btn.small { padding: 4px 8px; font-size: 11px; border-radius: 7px; }
  .section-title { margin: 2px 0 8px; font-size: 12px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #c4b5fd; }
  .sep { height: 1px; margin: 14px 0 12px; background: rgba(148,163,184,.16); }
  .inline-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 2px; }
  .field input[readonly] { color: #a5b4fc; font-family: Consolas, monospace; font-size: 10.5px; }
  .check.sub { margin-top: -4px; font-size: 11px; color: #94a3b8; }
  .wrap .fab { width: 100%; gap: 8px; border-radius: 12px; background: #222431; color: #dad3ff; border-color: #ffffff19; box-shadow: none; }
  .fab::after { content: "Быстрые действия"; font: 500 12px "Segoe UI",sans-serif; }
  .fab svg { width: 17px; height: 17px; }
  .wrap .panel, .wrap .toast { left: 0; right: auto; }
  .wrap .toast { width: 300px; overflow-wrap: anywhere; }
  :host-context(.quiet) .wrap .toast { display: none; }
  :host-context(.gaming) .wrap .toast { display: none; }
  :host-context(.no-motion) * { animation: none !important; transition: none !important; }
  :host-context([data-theme=light]) .wrap .fab { color: #50368c; background:#ece7ff; border-color:#cfc7ee; }
  .panel, .modal .card { background: #1b1c28; border-color: #ffffff1f; border-radius: 18px; }
  button:focus-visible { outline: 2px solid #b6a3ff; outline-offset: 2px; }
  @media (prefers-reduced-motion:no-preference) {
    .panel, .modal .card { animation: reveal .22s ease-out; }
    @keyframes reveal { from { opacity: 0; transform: translateY(6px) } }
  }
</style>
<div class="wrap">
  <div class="toast" id="toast" hidden></div>
  <div class="panel" id="zw-panel" hidden>
    <div class="panel-head"><span>Быстрые действия</span><button class="xbtn" id="zw-close" type="button" title="Закрыть">✕</button></div>
    <div class="prow">
      <button class="rowbtn" id="tg-pill" type="button"><span class="dot" id="tg-dot"></span><span class="rtxt" id="tg-label">Telegram: проверка…</span></button>
      <button class="icobtn" id="tg-link" type="button" title="Подключить прокси в Telegram">🔗</button>
    </div>
    <div class="prow">
      <button class="rowbtn" id="pill" type="button"><span class="dot" id="dot"></span><span class="rtxt" id="label">Роутер: проверка…</span></button>
      <button class="icobtn" id="gear" type="button" title="Настройки роутера">⚙</button>
    </div>
    <div class="prow">
      <button class="rowbtn" id="sd-pill" type="button"><span class="dot" id="sd-dot"></span><span class="rtxt" id="sd-label">Драйвер: …</span></button>
    </div>
  </div>
  <button class="fab" id="zw-fab" type="button" title="Быстрые действия: Telegram-прокси, роутер, драйвер"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg></button>
</div>
<div class="modal" id="modal" role="dialog" aria-modal="true" aria-labelledby="modal-heading" hidden>
  <div class="card">
    <h3 id="modal-heading" tabindex="-1">Настройки PhantomZaiq</h3>
    <div class="section-title">Telegram-прокси (TgWsProxy)</div>
    <div class="msg" id="tg-modal-status">Проверка статуса…</div>
    <label class="check"><input type="checkbox" id="tg-f-enabled"> Запускать Telegram-прокси вместе с приложением</label>
    <div class="row">
      <label class="field">Порт прокси<input id="tg-f-port" type="number" min="1024" max="65535"></label>
      <label class="field">Ссылка для Telegram<input id="tg-f-link" readonly></label>
    </div>
    <div class="inline-actions">
      <button class="btn small" id="tg-btn-copy" type="button">Копировать ссылку</button>
      <button class="btn small" id="tg-btn-connect" type="button">Подключить Telegram</button>
      <button class="btn small" id="tg-btn-restart" type="button">Перезапустить прокси</button>
    </div>
    <div class="sep"></div>
    <div class="section-title">Роутер (SSH)</div>
    <p class="hint">Подключение по SSH (OpenWrt/dropbear, Keenetic с Entware, Asus Merlin). Порт SSH обычно <b>22</b>, а не 80 (80 — это веб-интерфейс роутера). На стоковых прошивках TP-Link/D-Link и т. п. SSH обычно нет. На роутере должен быть установлен helper <b>/usr/local/bin/zaiq-router</b> (см. папку router в форке) или свои команды.</p>
    <div class="detect" id="detect-box">
      <div class="detect-head"><span id="detect-title">Определение роутера…</span><button class="btn small" id="btn-detect" type="button">Определить</button></div>
      <div class="detect-text" id="detect-text">Проверяю шлюз, веб-интерфейс и SSH-порт 22…</div>
    </div>
    <label class="check"><input type="checkbox" id="f-enabled"> Интеграция с роутером включена</label>
    <div class="row">
      <label class="field">Адрес роутера<input id="f-host" placeholder="192.168.1.1"></label>
      <label class="field">Порт<input id="f-port" type="number" min="1" max="65535" placeholder="22"></label>
    </div>
    <div class="row">
      <label class="field">Пользователь<input id="f-username" placeholder="root"></label>
      <label class="field">Пароль<input id="f-password" type="password" autocomplete="off" placeholder="не задан"></label>
    </div>
    <label class="check sub"><input type="checkbox" id="f-clear-password"> Очистить сохранённый пароль</label>
    <label class="check sub"><input type="checkbox" id="f-clear-hostkey"> Забыть сохранённый SSH-ключ роутера</label>
    <label class="field">Путь к приватному SSH-ключу (необязательно)<input id="f-key" placeholder="C:\\Users\\you\\.ssh\\id_ed25519"></label>
    <label class="field">Команда включения обхода<textarea id="f-enable"></textarea></label>
    <label class="field">Команда выключения обхода<textarea id="f-disable"></textarea></label>
    <label class="field">Команда проверки статуса<textarea id="f-status"></textarea></label>
    <div class="msg" id="msg"></div>
    <div class="actions">
      <button class="btn" id="btn-cancel" type="button">Отмена</button>
      <button class="btn" id="btn-test" type="button">Проверить</button>
      <button class="btn primary" id="btn-save" type="button">Сохранить</button>
    </div>
  </div>
</div>`;
    document.body.appendChild(host);
    const $ = (id) => shadow.getElementById(id);
    const pill = $("pill");
    const dot = $("dot");
    const label = $("label");
    const gear = $("gear");
    const tgPill = $("tg-pill");
    const tgDot = $("tg-dot");
    const tgLabel = $("tg-label");
    const tgLinkBtn = $("tg-link");
    const modal = $("modal");
    const toast = $("toast");
    const msg = $("msg");
    const detectBox = $("detect-box");
    const detectTitle = $("detect-title");
    const detectText = $("detect-text");
    const tgModalStatus = $("tg-modal-status");
    const tgFields = {
        enabled: $("tg-f-enabled"),
        port: $("tg-f-port"),
        link: $("tg-f-link"),
    };
    const fields = {
        enabled: $("f-enabled"),
        host: $("f-host"),
        port: $("f-port"),
        username: $("f-username"),
        password: $("f-password"),
        clearPassword: $("f-clear-password"),
        clearHostKey: $("f-clear-hostkey"),
        key: $("f-key"),
        enable: $("f-enable"),
        disable: $("f-disable"),
        status: $("f-status"),
    };
    let status = null;
    let busy = false;
    let toastTimer = null;
    let config = null;
    let pollTimer = null;
    let detection = null;
    let detecting = false;
    let tgStatus = null;
    let tgBusy = false;
    function showToast(text, isError = false) {
        toast.textContent = text;
        toast.className = isError ? "toast err" : "toast";
        toast.hidden = false;
        if (toastTimer)
            clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { toast.hidden = true; }, 5000);
    }
    function render() {
        const state = status?.state ?? "loading";
        pill.disabled = busy;
        dot.className = "dot";
        if (busy) {
            dot.classList.add("busy");
            label.textContent = "Роутер: выполняется…";
            pill.title = "Идёт подключение к роутеру";
            return;
        }
        if (state === "loading" || state === "unknown") {
            label.textContent = "Роутер: проверка…";
            pill.title = "Проверка состояния роутера";
        }
        else if (state === "disabled") {
            if (detection) {
                if (detection.supported) {
                    dot.classList.add("off");
                    label.textContent = `Роутер: ${detection.model || detection.vendor || "SSH"} — SSH есть`;
                }
                else {
                    dot.classList.add("err");
                    label.textContent = `Роутер: ${detection.model || detection.vendor || "не найден"} — не поддерживается`;
                }
                pill.title = `${detection.label || detection.host}: ${detection.reason} Нажмите, чтобы открыть настройки.`;
            }
            else {
                dot.classList.add("off");
                label.textContent = "Роутер: не настроен";
                pill.title = "Нажмите, чтобы открыть настройки и определить роутер";
            }
        }
        else if (state === "error") {
            dot.classList.add("err");
            label.textContent = "Роутер: ошибка";
            pill.title = status.message || "Нет связи с роутером";
        }
        else if (status.bypassEnabled) {
            dot.classList.add("ok");
            label.textContent = "Роутер: обход ВКЛ";
            pill.title = `${status.host}: обход включён. Нажмите, чтобы выключить`;
        }
        else {
            dot.classList.add("off");
            label.textContent = "Роутер: обход ВЫКЛ";
            pill.title = `${status.host}: обход выключен. Нажмите, чтобы включить`;
        }
    }
    function applyDetection(info) {
        if (!info) {
            detectBox.className = "detect warn";
            detectTitle.textContent = "Роутер не определён";
            detectText.textContent = "Не удалось получить данные о роутере.";
            return;
        }
        detectBox.className = info.supported ? "detect ok" : "detect warn";
        const shown = info.label || "Роутер";
        if (info.supported) {
            detectTitle.textContent = `${shown} — SSH доступен`;
        }
        else if (info.capability === "unreachable") {
            detectTitle.textContent = `${shown} — не отвечает`;
        }
        else {
            detectTitle.textContent = `${shown} — управление по SSH недоступно`;
        }
        detectText.textContent = info.reason || "";
    }
    async function detectRouter(manual = false) {
        if (detecting)
            return;
        detecting = true;
        const btn = $("btn-detect");
        if (btn)
            btn.disabled = true;
        if (manual || !detection) {
            detectBox.className = "detect";
            detectTitle.textContent = "Определение роутера…";
            detectText.textContent = "Проверяю шлюз, веб-интерфейс и SSH-порт 22…";
        }
        try {
            const host = fields.host.value.trim();
            detection = await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.routerDetect, manual && host ? host : undefined);
            applyDetection(detection);
            if (manual && detection?.host) {
                fields.host.value = detection.host;
                if (detection.supported && (!fields.port.value.trim() || fields.port.value.trim() === "80")) {
                    fields.port.value = "22";
                }
                if (detection.supported && (!fields.username.value.trim() || fields.username.value.trim() === "admin")) {
                    fields.username.value = detection.vendor === "OpenWrt" ? "root" : fields.username.value.trim() || "admin";
                }
            }
        }
        catch (error) {
            detection = null;
            applyDetection(null);
            detectText.textContent = error instanceof Error ? error.message : String(error);
        }
        finally {
            detecting = false;
            if (btn)
                btn.disabled = false;
            render();
        }
    }
    function renderTg() {
        const state = tgStatus?.state ?? "loading";
        tgPill.disabled = tgBusy;
        tgDot.className = "dot";
        if (tgBusy) {
            tgDot.classList.add("busy");
            tgLabel.textContent = "Telegram: выполняется…";
            tgPill.title = "Управление Telegram-прокси";
            return;
        }
        if (state === "loading") {
            tgLabel.textContent = "Telegram: проверка…";
            tgPill.title = "Проверка Telegram-прокси";
        }
        else if (state === "running") {
            tgDot.classList.add("ok");
            tgLabel.textContent = "Telegram: прокси ВКЛ";
            tgPill.title = `TgWsProxy слушает 127.0.0.1:${tgStatus.port}. Нажмите, чтобы выключить`;
        }
        else if (state === "starting") {
            tgDot.classList.add("busy");
            tgLabel.textContent = "Telegram: запуск…";
            tgPill.title = "Telegram-прокси запускается";
        }
        else if (state === "port-busy") {
            tgDot.classList.add("err");
            tgLabel.textContent = "Telegram: порт занят";
            tgPill.title = tgStatus.message || "Порт 1443 занят другим приложением";
        }
        else if (state === "error") {
            tgDot.classList.add("err");
            tgLabel.textContent = "Telegram: ошибка";
            tgPill.title = tgStatus.message || "Ошибка Telegram-прокси. Нажмите, чтобы перезапустить";
        }
        else {
            tgDot.classList.add("off");
            tgLabel.textContent = "Telegram: прокси ВЫКЛ";
            tgPill.title = "Нажмите, чтобы включить встроенный Telegram-прокси (TgWsProxy)";
        }
        updateTgModal();
        const hot = Boolean(tgStatus?.running && !tgStatus?.linkedAt);
        tgLinkBtn.classList.toggle("hot", hot);
        tgLinkBtn.title = hot
            ? "Подключить прокси в Telegram Desktop (откроет ссылку tg://proxy)"
            : "Подключить / переподключить прокси в Telegram Desktop";
    }
    function updateTgModal() {
        if (!tgModalStatus)
            return;
        const st = tgStatus?.state ?? "loading";
        if (st === "running") {
            tgModalStatus.className = "msg ok";
            tgModalStatus.textContent = `Прокси работает на 127.0.0.1:${tgStatus.port}${tgStatus.linkedAt ? " · Telegram подключался" : " · Telegram ещё не подключён — нажмите «Подключить Telegram»"}`;
        }
        else if (st === "error" || st === "port-busy") {
            tgModalStatus.className = "msg err";
            tgModalStatus.textContent = tgStatus.message || "Ошибка Telegram-прокси";
        }
        else if (st === "starting") {
            tgModalStatus.className = "msg";
            tgModalStatus.textContent = "Прокси запускается…";
        }
        else {
            tgModalStatus.className = "msg";
            tgModalStatus.textContent = "Прокси выключен";
        }
        if (tgStatus?.link && tgFields.link && document.activeElement !== tgFields.link) {
            tgFields.link.value = tgStatus.link;
        }
    }
    async function refreshTg() {
        if (tgBusy)
            return;
        try {
            tgStatus = await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.tgwsStatus);
        }
        catch (error) {
            tgStatus = { state: "error", running: false, message: error instanceof Error ? error.message : String(error) };
        }
        renderTg();
    }
    async function toggleTg() {
        if (tgBusy)
            return;
        tgBusy = true;
        renderTg();
        try {
            tgStatus = await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.tgwsToggle);
            if (tgStatus.running) {
                showToast(tgStatus.linkedAt
                    ? "Telegram-прокси включён"
                    : "Telegram-прокси включён. Нажмите 🔗, чтобы подключить Telegram");
            }
            else if (tgStatus.state === "port-busy") {
                showToast(tgStatus.message || "Порт занят", true);
            }
            else {
                showToast("Telegram-прокси выключен");
            }
        }
        catch (error) {
            showToast(error instanceof Error ? error.message : String(error), true);
            await refreshTg();
        }
        finally {
            tgBusy = false;
            renderTg();
        }
    }
    async function linkTelegram() {
        if (tgBusy)
            return;
        tgBusy = true;
        renderTg();
        try {
            tgStatus = await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.tgwsLink);
            showToast("Открываю Telegram — подтвердите подключение прокси");
        }
        catch (error) {
            showToast(error instanceof Error ? error.message : String(error), true);
            await refreshTg();
        }
        finally {
            tgBusy = false;
            renderTg();
        }
    }
    async function refresh(force = false) {
        if (busy)
            return;
        try {
            status = force
                ? await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.routerTest)
                : await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.routerStatus);
        }
        catch (error) {
            status = { state: "error", connected: false, bypassEnabled: false, message: error instanceof Error ? error.message : String(error) };
        }
        render();
    }
    async function toggle() {
        if (busy)
            return;
        if (status?.state === "disabled") {
            openSettings();
            return;
        }
        if (status?.state === "error") {
            busy = true;
            render();
            await refresh(true);
            busy = false;
            render();
            if (status?.state === "error")
                showToast(status.message || "Нет связи с роутером", true);
            return;
        }
        busy = true;
        render();
        try {
            status = await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.routerToggle);
            showToast(status.bypassEnabled ? "Обход на роутере включён" : "Обход на роутере выключен");
        }
        catch (error) {
            showToast(error instanceof Error ? error.message : String(error), true);
            try {
                status = await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.routerStatus);
            }
            catch { /* ignore */ }
        }
        finally {
            busy = false;
            render();
        }
    }
    async function openSettings() {
        let tgConfig = null;
        try {
            [config, tgConfig] = await Promise.all([
                electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.routerConfigGet),
                electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.tgwsConfigGet).catch(() => null),
            ]);
        }
        catch (error) {
            showToast(error instanceof Error ? error.message : String(error), true);
            return;
        }
        if (tgConfig) {
            tgFields.enabled.checked = tgConfig.enabled !== false;
            tgFields.port.value = String(tgConfig.port || 1443);
            tgFields.link.value = tgConfig.link || "";
            updateTgModal();
        }
        fields.enabled.checked = config.enabled !== false;
        fields.host.value = config.host || "";
        fields.port.value = String(config.port || 22);
        fields.username.value = config.username || "";
        fields.password.value = "";
        fields.password.placeholder = config.hasPassword ? "сохранён — оставьте пустым" : "не задан";
        fields.clearPassword.checked = false;
        fields.clearHostKey.checked = false;
        fields.key.value = config.privateKeyPath || "";
        fields.enable.value = config.enableCommand || "";
        fields.disable.value = config.disableCommand || "";
        fields.status.value = config.statusCommand || "";
        msg.textContent = "";
        msg.className = "msg";
        returnFocus = document.activeElement === host ? zwFab : document.activeElement;
        modal.hidden = false;
        $("modal-heading").focus();
        if (detection) {
            applyDetection(detection);
            if (detection.host && (!fields.host.value || fields.host.value === "192.168.1.1"))
                fields.host.value = detection.host;
        }
        else if (!detecting) {
            void detectRouter(false);
        }
    }
    function collectPatch() {
        const patch = {
            enabled: fields.enabled.checked,
            host: fields.host.value.trim(),
            port: Number.parseInt(fields.port.value, 10) || 22,
            username: fields.username.value.trim(),
            privateKeyPath: fields.key.value.trim(),
            enableCommand: fields.enable.value.trim(),
            disableCommand: fields.disable.value.trim(),
            statusCommand: fields.status.value.trim(),
        };
        if (fields.password.value)
            patch.password = fields.password.value;
        if (fields.clearPassword.checked)
            patch.clearPassword = true;
        if (fields.clearHostKey.checked)
            patch.clearHostKey = true;
        return patch;
    }
    async function saveSettings(keepOpen) {
        const btnSave = $("btn-save");
        const btnTest = $("btn-test");
        btnSave.disabled = true;
        btnTest.disabled = true;
        msg.textContent = "Сохранение…";
        msg.className = "msg";
        try {
            try {
                const tgPort = Number.parseInt(tgFields.port.value, 10) || 1443;
                tgStatus = await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.tgwsConfigSave, {
                    enabled: tgFields.enabled.checked,
                    port: tgPort,
                });
                renderTg();
            }
            catch (error) {
                tgModalStatus.className = "msg err";
                tgModalStatus.textContent = `Ошибка Telegram-прокси: ${error instanceof Error ? error.message : String(error)}`;
            }
            config = await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.routerConfigSave, collectPatch());
            msg.textContent = "Сохранено. Проверяю связь…";
            status = await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.routerTest);
            render();
            if (status.state === "ok") {
                msg.className = "msg ok";
                msg.textContent = `Связь есть: ${status.message}`;
                if (!keepOpen) {
                    modal.hidden = true;
                    showToast(status.bypassEnabled ? "Обход на роутере включён" : "Обход на роутере выключен");
                }
            }
            else if (status.state === "disabled") {
                msg.className = "msg";
                msg.textContent = "Настройки сохранены (интеграция с роутером выключена).";
                if (!keepOpen) {
                    modal.hidden = true;
                    showToast("Настройки сохранены");
                }
            }
            else {
                msg.className = "msg err";
                msg.textContent = `Ошибка: ${status.message || "нет связи"}`;
                if (detection && !detection.supported)
                    msg.textContent += ` · ${detection.label}: SSH/встроенное управление не обнаружено`;
            }
        }
        catch (error) {
            msg.className = "msg err";
            msg.textContent = `Ошибка: ${error instanceof Error ? error.message : String(error)}`;
        }
        finally {
            btnSave.disabled = false;
            btnTest.disabled = false;
        }
    }
    pill.addEventListener("click", () => { void toggle(); });
    gear.addEventListener("click", () => { void openSettings(); });
    tgPill.addEventListener("click", () => { void toggleTg(); });
    tgLinkBtn.addEventListener("click", () => { void linkTelegram(); });
    $("tg-btn-connect").addEventListener("click", () => { void linkTelegram(); });
    $("tg-btn-copy").addEventListener("click", async () => {
        try {
            tgStatus = await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.tgwsCopyLink);
            tgFields.link.value = tgStatus.link || "";
            renderTg();
            showToast("Ссылка tg://proxy скопирована в буфер обмена");
        }
        catch (error) {
            showToast(error instanceof Error ? error.message : String(error), true);
        }
    });
    $("tg-btn-restart").addEventListener("click", async () => {
        if (tgBusy)
            return;
        tgBusy = true;
        renderTg();
        try {
            tgStatus = await electron_1.ipcRenderer.invoke(ipcChannels_1.IpcChannels.tgwsRestart);
            showToast(tgStatus.state === "running" ? "Telegram-прокси перезапущен" : (tgStatus.message || "Прокси не запустился"), tgStatus.state !== "running");
        }
        catch (error) {
            showToast(error instanceof Error ? error.message : String(error), true);
            await refreshTg();
        }
        finally {
            tgBusy = false;
            renderTg();
        }
    });
    $("btn-detect").addEventListener("click", () => { void detectRouter(true); });
    $("btn-cancel").addEventListener("click", () => { modal.hidden = true; });
    $("btn-save").addEventListener("click", () => { void saveSettings(false); });
    $("btn-test").addEventListener("click", () => { void saveSettings(true); });
    modal.addEventListener("click", (event) => {
        if (event.target === modal)
            modal.hidden = true;
    });
    electron_1.ipcRenderer.on(ipcChannels_1.IpcChannels.routerStatusEvent, (_event, next) => {
        status = next;
        render();
    });
    electron_1.ipcRenderer.on(ipcChannels_1.IpcChannels.tgwsStatusEvent, (_event, next) => {
        tgStatus = next;
        renderTg();
    });
    // --- Скрытый драйвер (анти-чит): переключатель службы/файла драйвера ---
    const sdPill = $("sd-pill");
    const sdDot = $("sd-dot");
    const sdLabel = $("sd-label");
    let sdStealth = false;
    let sdBusy = false;
    function renderStealth() {
        sdPill.disabled = sdBusy;
        sdDot.className = "dot";
        if (sdBusy) {
            sdDot.classList.add("busy");
            sdLabel.textContent = "Драйвер: переключение…";
            return;
        }
        if (sdStealth) {
            sdDot.classList.add("ok");
            sdLabel.textContent = "Драйвер: скрытый (анти-чит)";
            sdPill.title = "Скрытый драйвер включён: служба и файл драйвера переименованы, анти-чит не видит WinDivert по имени. Нажмите, чтобы вернуть обычный режим.";
        }
        else {
            sdDot.classList.add("off");
            sdLabel.textContent = "Драйвер: обычный";
            sdPill.title = "Обычный WinDivert. Нажмите, чтобы включить скрытый драйвер для игр с анти-читом (EAC / BattlEye).";
        }
    }
    async function refreshStealth() {
        try {
            const st = await api.settings.get();
            sdStealth = !!(st && st.stealthDriver);
        }
        catch { /* ignore */ }
        renderStealth();
    }
    sdPill.addEventListener("click", async () => {
        if (sdBusy)
            return;
        sdBusy = true;
        renderStealth();
        try {
            const saved = await api.settings.save({ stealthDriver: !sdStealth });
            sdStealth = !!(saved && saved.stealthDriver);
            let restarted = false;
            try {
                const ps = await api.process.status();
                if (ps && (ps.state === "running" || ps.state === "starting")) {
                    await api.process.start(saved.presetId);
                    restarted = true;
                }
            }
            catch (err) {
                showToast("Драйвер переключён, но движок не перезапустился: " + (err instanceof Error ? err.message : String(err)), true);
            }
            if (restarted)
                showToast(sdStealth ? "Скрытый драйвер включён — движок перезапущен." : "Обычный драйвер включён — движок перезапущен.");
            else
                showToast(sdStealth ? "Скрытый драйвер включён." : "Обычный драйвер включён.");
        }
        catch (err) {
            showToast("Не удалось переключить драйвер: " + (err instanceof Error ? err.message : String(err)), true);
        }
        finally {
            sdBusy = false;
            renderStealth();
        }
    });
    electron_1.ipcRenderer.on(ipcChannels_1.IpcChannels.settingsChangedEvent, (_event, next) => {
        if (next && typeof next.stealthDriver === "boolean") {
            sdStealth = next.stealthDriver;
            renderStealth();
        }
    });
    // --- Компактная панель быстрых действий (не перекрывает уведомления приложения) ---
    const zwFab = $("zw-fab");
    const zwPanel = $("zw-panel");
    let returnFocus;
    new MutationObserver(() => {
        if (modal.hidden)
            (returnFocus?.isConnected ? returnFocus : zwFab).focus({ preventScroll: true });
    }).observe(modal, { attributes: true, attributeFilter: ["hidden"] });
    zwFab.setAttribute("aria-controls", "zw-panel");
    zwFab.setAttribute("aria-expanded", "false");
    new MutationObserver(() => {
        zwFab.setAttribute("aria-expanded", String(!zwPanel.hidden));
    }).observe(zwPanel, { attributes: true, attributeFilter: ["hidden"] });
    zwFab.addEventListener("click", (ev) => {
        ev.stopPropagation();
        zwPanel.hidden = !zwPanel.hidden;
        if (!zwPanel.hidden) {
            void refreshTg();
            void refresh();
            $("zw-close").focus();
        }
    });
    $("zw-close").addEventListener("click", () => { zwPanel.hidden = true; });
    document.addEventListener("pointerdown", (ev) => {
        if (zwPanel.hidden)
            return;
        const path = ev.composedPath ? ev.composedPath() : [];
        if (!path.includes(host))
            zwPanel.hidden = true;
    }, true);
    window.addEventListener("keydown", (ev) => {
        if (!modal.hidden) {
            if (ev.key === "Escape") {
                ev.stopPropagation();
                $("btn-cancel").click();
            } else if (ev.key === "Tab") {
                const items = [...modal.querySelectorAll("button:enabled,input:enabled,select:enabled,textarea:enabled")]
                    .filter(item => item.getClientRects().length);
                const index = items.indexOf(shadow.activeElement);
                if (index < 0 || (ev.shiftKey ? index === 0 : index === items.length - 1)) {
                    ev.preventDefault();
                    items.at(ev.shiftKey ? -1 : 0)?.focus();
                }
            } else if (ev.ctrlKey && /^[kл1-4]$/i.test(ev.key)) {
                ev.stopPropagation();
            }
        } else if (ev.key === "Escape" && !zwPanel.hidden) {
            zwPanel.hidden = true;
            zwFab.focus();
        }
    }, true);
    pill.addEventListener("click", () => { zwPanel.hidden = true; });
    gear.addEventListener("click", () => { zwPanel.hidden = true; });
    render();
    renderTg();
    renderStealth();
    void refreshStealth();
    pollTimer = setInterval(() => {
        if (document.visibilityState === "visible" && !zwPanel.hidden && modal.hidden) {
            void refresh();
            void refreshTg();
        }
    }, 60000);
    window.addEventListener("beforeunload", () => {
        if (pollTimer)
            clearInterval(pollTimer);
    });
}
if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", injectRouterWidget, { once: true });
}
else {
    injectRouterWidget();
}
