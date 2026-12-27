"use strict";
// Самопроверка форка без запуска движка (движок требует прав администратора).
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const FORK = path.join(__dirname, "..");
const SRC = path.join(FORK, "app-extracted", "dist", "electron", "electron");
const { loadPresets, findPreset } = require(path.join(SRC, "config.js"));
const { ListManager } = require(path.join(SRC, "services", "listManager.js"));
const { AutoBypass } = require(path.join(SRC, "services", "autoBypass.js"));
const { ProcessManager } = require(path.join(SRC, "services", "processManager.js"));

const resources = path.join(FORK, "resources");

// 1. Пресеты
const presets = loadPresets(resources);
assert(presets.presets.length >= 25, "должно быть не меньше 25 пресетов");
const auto = findPreset(presets, "auto");
assert.deepStrictEqual(auto.globalArgs.filter((a) => a.startsWith("--wf-tcp-in=")).length, 1);
assert.deepStrictEqual(auto.globalArgs.filter((a) => a.startsWith("--wf-udp-in=")).length, 1);
assert(auto.globalArgs.includes("--wf-tcp-out=1-65535"));
assert(auto.globalArgs.includes("--wf-udp-out=1-65535"));
for (const preset of presets.presets) {
  const applist = preset.globalArgs.find((a) => a.startsWith("--applist=anticheat:"));
  assert(applist, `${preset.id}: нет --applist=anticheat`);
  for (const proc of ["EasyAntiCheat.exe", "BEService.exe", "vgc.exe", "PnkBstrA.exe", "GameGuard.des"]) {
    assert(applist.split(":").slice(1).join(":").split(",").includes(proc), `${preset.id}: в анти-чит списке нет ${proc}`);
  }
  const gameTcp = preset.profiles.find((p) => p.name === "GameFilter TCP");
  const gameUdp = preset.profiles.find((p) => p.name === "GameFilter UDP");
  const anticheat = preset.profiles.find((p) => p.name === "Anti-Cheat (без вмешательства)");
  assert(gameTcp && gameUdp && anticheat, `${preset.id}: нет игровых/анти-чит профилей`);
  assert.strictEqual(anticheat.args.includes("--filter-applist=anticheat"), true, `${preset.id}: анти-чит профиль без фильтра`);
  assert(anticheat.args.every((a) => !a.startsWith("--lua-desync")), `${preset.id}: анти-чит профиль не должен иметь desync`);
  assert(preset.profiles.indexOf(anticheat) < preset.profiles.indexOf(gameTcp), `${preset.id}: анти-чит должен идти до игровых правил`);
  assert(preset.profiles.indexOf(anticheat) < preset.profiles.indexOf(gameUdp), `${preset.id}: анти-чит должен идти до игровых правил`);
  assert(gameTcp.args.includes("--filter-tcp=1024-65535"), `${preset.id}: GameFilter TCP порты`);
  assert(gameUdp.args.includes("--filter-udp=1024-65535"), `${preset.id}: GameFilter UDP порты`);
  assert(gameTcp.args.includes("--filter-app-status=known"), `${preset.id}: GameFilter TCP без фильтра процессов`);
  assert(gameUdp.args.includes("--filter-app-status=known"), `${preset.id}: GameFilter UDP без фильтра процессов`);
  assert(!gameTcp.args.some((a) => a.startsWith("--ipset=runtime/lists/ipset-all.txt")), `${preset.id}: GameFilter TCP всё ещё зависит от пустого ipset-all`);
  assert(gameTcp.args.some((a) => a.includes("tcp_ts=-600000")), `${preset.id}: TCP fake без tcp_ts (анти-чит увидит фейк)`);
  assert(gameUdp.args.some((a) => a.includes("badsum")), `${preset.id}: UDP fake без badsum (анти-чит увидит фейк)`);
  if (preset.id !== "auto" && !preset.id.startsWith("fn_")) {
    for (const name of ["Domain TLS", "Domain Quic"]) {
      const profile = preset.profiles.find((p) => p.name === name);
      assert(profile, `${preset.id}: нет профиля ${name}`);
      assert(profile.args.includes("--hostlist-auto=runtime/lists/list-auto.txt"), `${preset.id}/${name}: нет --hostlist-auto`);
      assert(profile.args.some((a) => a.startsWith("--hostlist-auto-fail-threshold=")), `${preset.id}/${name}: нет fail-threshold`);
    }
    const hasTcpIn = preset.globalArgs.some((a) => a.startsWith("--wf-tcp-in="));
    const hasUdpIn = preset.globalArgs.some((a) => a.startsWith("--wf-udp-in="));
    assert(hasTcpIn && hasUdpIn, `${preset.id}: нет входящего перехвата`);
  }
  assert.deepStrictEqual(preset.args.slice(0, preset.globalArgs.length), preset.globalArgs, `${preset.id}: args не синхронизированы`);
}
const autoProfileNames = auto.profiles.map((p) => p.name);
assert.strictEqual(new Set(autoProfileNames).size, autoProfileNames.length, "имена профилей auto уникальны");
const autoTls = auto.profiles.find((p) => p.name === "Auto TLS");
assert(autoTls.args.includes("--filter-tcp=*"));
assert(autoTls.args.some((a) => a.startsWith("--hostlist-auto=")));
assert(autoProfileNames.includes("Anti-Cheat (без вмешательства)"));
assert(autoProfileNames.includes("GameFilter TCP"));
assert(autoProfileNames.includes("GameFilter UDP"));
assert(autoTls.args.includes("--hostlist=runtime/lists/list-popular.txt"));

// 1a. Список популярных заблокированных доменов (Telegram / X)
const popularPath = path.join(resources, "runtime", "lists", "list-popular.txt");
assert(fs.existsSync(popularPath), "нет list-popular.txt");
const popular = fs.readFileSync(popularPath, "utf8");
for (const domain of ["telegram.org", "t.me", "telegram.me", "telegra.ph", "x.com", "twitter.com", "twimg.com", "t.co"]) {
  assert(popular.split(/\r?\n/).includes(domain), `в list-popular.txt нет ${domain}`);
}
for (const preset of presets.presets) {
  if (preset.id.startsWith("fn_")) continue;
  const tlsProfile = preset.profiles.find((p) => p.name === "Domain TLS") ?? preset.profiles.find((p) => p.name === "Auto TLS");
  assert(tlsProfile.args.includes("--hostlist=runtime/lists/list-popular.txt"), `${preset.id}: Domain/Auto TLS без list-popular.txt`);
}

// 1c. Оптимизация: в упакованном node_modules нет неиспользуемых React/lucide (рендерер уже собран)
const nmDir = path.join(FORK, "app-extracted", "node_modules");
for (const unused of ["react", "react-dom", "lucide-react", "scheduler"]) {
  assert(!fs.existsSync(path.join(nmDir, unused)), `лишний пакет node_modules/${unused} не удалён`);
}
assert(fs.existsSync(path.join(nmDir, "ssh2")), "ssh2 должен остаться");

// 1b. Новый движок (v1.0.9) с поддержкой process-фильтров
const enginePath = path.join(resources, "runtime", "bin", "zaiq-engine.exe");
const engineStrings = fs.readFileSync(enginePath).toString("latin1");
for (const marker of ["--applist", "--filter-applist", "--filter-app-status", "--hostlist-auto", "v1.0.9"]) {
  assert(engineStrings.includes(marker), `в zaiq-engine.exe нет ${marker}`);
}

// 1b2. Скрытый драйвер (анти-чит): переименованная сборка WinDivert
const binDir = path.join(resources, "runtime", "bin");
const stealthDll = path.join(binDir, "NetFltr01.dll");
const stealthSys = path.join(binDir, "NetFltr0164.sys");
const stealthExe = path.join(binDir, "zaiq-engine-stealth.exe");
assert(fs.existsSync(stealthDll) && fs.existsSync(stealthSys) && fs.existsSync(stealthExe), "нет файлов скрытого драйвера (запустите scripts/build-stealth-driver.py)");
const stealthDllBuf = fs.readFileSync(stealthDll);
assert(stealthDllBuf.includes(Buffer.from("NetFltr0164.sys", "utf16le")), "NetFltr01.dll: нет имени скрытого драйвера");
assert(stealthDllBuf.includes(Buffer.from("NetFltr01", "utf16le")), "NetFltr01.dll: нет имени скрытой службы");
assert(!stealthDllBuf.includes(Buffer.from("WinDivert64.sys", "utf16le")), "NetFltr01.dll: осталось имя WinDivert64.sys");
const stealthExeStr = fs.readFileSync(stealthExe).toString("latin1");
assert(stealthExeStr.includes("NetFltr01.dll"), "zaiq-engine-stealth.exe: нет импорта NetFltr01.dll");
assert(!stealthExeStr.includes("WinDivert.dll"), "zaiq-engine-stealth.exe: остался импорт WinDivert.dll");
assert.strictEqual(stealthExeStr.split("WinDivertOpen").length, 1, "zaiq-engine-stealth.exe: остался импорт WinDivertOpen");
assert(fs.readFileSync(stealthSys).equals(fs.readFileSync(path.join(binDir, "WinDivert64.sys"))), "NetFltr0164.sys должен быть копией подписанного WinDivert64.sys");

// 2. Абсолютизация путей движком
const manager = new ProcessManager({
  projectRoot: resources,
  profiles: { resolve: async () => { throw new Error("unused"); } },
  onStatus: () => {},
  onLog: () => {},
});
const builtArgs = auto.globalArgs.concat(auto.profiles.flatMap((p) => p.args));
const absArgs = builtArgs.map((a) => manager.absolutize(a));
const autoArg = absArgs.find((a) => a.startsWith("--hostlist-auto="));
assert.strictEqual(autoArg, `--hostlist-auto=${path.join(resources, "runtime", "lists", "list-auto.txt")}`);
assert(!absArgs.some((a) => /=(?:@)?runtime[\\/]/.test(a)), "остались относительные runtime-пути");

// 3. ListManager: авто-файл создаётся непустым и не затирает домены
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "zaiq-test-"));
const listsDir = path.join(tmp, "runtime", "lists");
fs.mkdirSync(listsDir, { recursive: true });
fs.writeFileSync(path.join(listsDir, "list-main-user.txt"), "example.com\n", "utf8");
fs.writeFileSync(path.join(listsDir, "list-exclude-user.txt"), "example.org\n", "utf8");
fs.writeFileSync(path.join(listsDir, "ipset-exclude-user.txt"), "203.0.113.113/32\n", "utf8");
const lm = new ListManager({ projectRoot: tmp });
const autoPath = path.join(listsDir, "list-auto.txt");
assert(fs.statSync(autoPath).size > 0, "list-auto.txt должен быть непустым");
assert.strictEqual(fs.readFileSync(autoPath, "utf8"), "# PhantomZaiq: автоматически добавленные домены (файл ведёт сетевой движок)\n");
fs.writeFileSync(autoPath, "# header\nblocked.example\n", "utf8");
lm.ensureUserFiles();
assert(fs.readFileSync(autoPath, "utf8").includes("blocked.example"), "ensureUserFiles не должен затирать выученные домены");
(async () => {
  const listInfo = await lm.list();
  const autoInfo = listInfo.find((i) => i.id === "auto");
  assert(autoInfo && autoInfo.fileName === "list-auto.txt" && autoInfo.editable === false);
  const read = await lm.read("auto");
  assert(read.text.includes("blocked.example"));

  // 4. AutoBypass: новый домен -> проба -> автоподбор профиля
  fs.writeFileSync(autoPath, "# header\n", "utf8");
  const profiles = {
    list: async () => [
      { id: "origin", name: "Origin", builtin: true },
      { id: "auto", name: "Авто-обход", builtin: true },
      { id: "nimbus", name: "Nimbus", builtin: true },
    ],
  };
  let state = { state: "running", profileId: "origin", profileName: "Origin" };
  const started = [];
  const pm = {
    getStatus: async () => ({ ...state }),
    start: async (id) => {
      started.push(id);
      const all = await profiles.list();
      const p = all.find((x) => x.id === id);
      state = { state: "running", profileId: id, profileName: p.name };
      return { ...state };
    },
  };
  const logs = [];
  let selected = null;
  let okProfile = "auto";
  const hc = {
    checkSite: async (host) => ({ status: state.profileId === okProfile ? "ok" : "fail", error: state.profileId === okProfile ? null : "timeout" }),
  };
  const bypass = new AutoBypass({
    projectRoot: tmp,
    processManager: pm,
    profiles,
    healthCheck: hc,
    tcpReachable: async () => ({ reachable: true, dnsError: false, ips: ["203.0.113.10"], open: ["203.0.113.10"] }),
    onLog: (level, msg) => logs.push(`${level}: ${msg}`),
    onProfileSelected: async (id) => { selected = id; },
    options: { startDelayMs: 5, settleMs: 5, probeTimeoutMs: 5, pollIntervalMs: 5, deferWhileGaming: false },
  });
  await bypass.tick(); // baseline
  fs.appendFileSync(autoPath, "blocked.example\n", "utf8");
  await bypass.tick();
  await new Promise((r) => setTimeout(r, 150));
  assert.deepStrictEqual(started, ["auto"], `ожидался перебор auto, получено ${JSON.stringify(started)}`);
  assert.strictEqual(selected, "auto");
  assert.strictEqual(bypass.getState().outcomes["blocked.example"].profileId, "auto");
  assert(logs.some((l) => l.includes("подобрана рабочая стратегия")), "нет лога об успехе");

  // 5. Случай: текущая стратегия сразу работает — движок не перезапускается
  started.length = 0;
  state = { state: "running", profileId: "origin", profileName: "Origin" };
  okProfile = "origin";
  fs.appendFileSync(autoPath, "working.example\n", "utf8");
  await bypass.tick();
  await new Promise((r) => setTimeout(r, 100));
  assert.deepStrictEqual(started, [], "не должно быть перезапусков, если сайт уже открылся");
  assert.strictEqual(bypass.getState().outcomes["working.example"].tuned, false);

  // 6. Ни одна стратегия не подошла — возврат исходного профиля
  started.length = 0;
  selected = null;
  state = { state: "running", profileId: "origin", profileName: "Origin" };
  okProfile = "none";
  fs.appendFileSync(autoPath, "dead.example\n", "utf8");
  await bypass.tick();
  await new Promise((r) => setTimeout(r, 150));
  assert.deepStrictEqual(started, ["auto", "nimbus", "origin"], `ожидался перебор и возврат, получено ${JSON.stringify(started)}`);
  assert.strictEqual(selected, null);
  assert.strictEqual(bypass.getState().outcomes["dead.example"].failed, true);

  bypass.stop();

  // 6b. При запуске перепроверяются выученные домены без записи в outcomes
  const statePath = path.join(tmp, "core", "auto-bypass.json");
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(autoPath, "# header\nold.example\n", "utf8");
  fs.writeFileSync(statePath, JSON.stringify({ version: 1, outcomes: {} }), "utf8");
  const startedOld = [];
  let stateOld = { state: "running", profileId: "auto", profileName: "Авто-обход" };
  let okOld = "stealth-2";
  const profilesOld = {
    list: async () => [
      { id: "auto", name: "Авто-обход", builtin: true },
      { id: "origin", name: "Origin", builtin: true },
      { id: "nimbus", name: "Nimbus", builtin: true },
      { id: "stealth-2", name: "Stealth II", builtin: true },
    ],
  };
  const pmOld = {
    getStatus: async () => ({ ...stateOld }),
    start: async (id) => {
      startedOld.push(id);
      const p = (await profilesOld.list()).find((x) => x.id === id);
      stateOld = { state: "running", profileId: id, profileName: p.name };
      return { ...stateOld };
    },
  };
  let selectedOld = null;
  const logsOld = [];
  const bypassOld = new AutoBypass({
    projectRoot: tmp,
    processManager: pmOld,
    profiles: profilesOld,
    healthCheck: { checkSite: async () => ({ status: stateOld.profileId === okOld ? "ok" : "fail", error: stateOld.profileId === okOld ? null : "timeout" }) },
    tcpReachable: async () => ({ reachable: true, dnsError: false, ips: ["203.0.113.10"], open: ["203.0.113.10"] }),
    onLog: (level, msg) => logsOld.push(`${level}: ${msg}`),
    onProfileSelected: async (id) => { selectedOld = id; },
    options: { startDelayMs: 5, settleMs: 5, probeTimeoutMs: 5, pollIntervalMs: 5, deferWhileGaming: false },
  });
  await bypassOld.tick();
  await new Promise((r) => setTimeout(r, 150));
  assert.deepStrictEqual(startedOld, ["origin", "nimbus", "stealth-2"], `ожидался перебор до Stealth II, получено ${JSON.stringify(startedOld)}`);
  assert.strictEqual(selectedOld, "stealth-2");
  assert.strictEqual(bypassOld.getState().outcomes["old.example"].tuned, true);
  assert(logsOld.some((l) => l.includes("перепроверю выученные домены")));
  bypassOld.stop();

  // 6c. Недоступный IP: перебор стратегий не запускается
  fs.writeFileSync(autoPath, "# header\nunreachable.example\n", "utf8");
  fs.writeFileSync(statePath, JSON.stringify({ version: 1, outcomes: {} }), "utf8");
  let unreachableRestarts = 0;
  const unreachableLogs = [];
  const bypassUnreachable = new AutoBypass({
    projectRoot: tmp,
    processManager: { getStatus: async () => ({ state: "running", profileId: "auto", profileName: "Авто-обход" }), start: async () => { unreachableRestarts += 1; } },
    profiles: profilesOld,
    healthCheck: { checkSite: async () => ({ status: "timeout", error: "timeout" }) },
    tcpReachable: async () => ({ reachable: false, dnsError: false, ips: ["203.0.113.7"], open: [] }),
    onLog: (level, msg) => unreachableLogs.push(`${level}: ${msg}`),
    options: { startDelayMs: 5, settleMs: 5, probeTimeoutMs: 5, pollIntervalMs: 5, deferWhileGaming: false },
  });
  await bypassUnreachable.tick();
  await new Promise((r) => setTimeout(r, 80));
  assert.strictEqual(unreachableRestarts, 0, "недоступный IP не должен приводить к перезапускам движка");
  assert.strictEqual(bypassUnreachable.getState().outcomes["unreachable.example"].unreachable, true);
  assert(unreachableLogs.some((l) => l.includes("TCP-соединение не устанавливается") && l.includes("203.0.113.7")));
  bypassUnreachable.stop();

  // 6d. Движок выключен: домен ждёт в очереди до запуска движка
  fs.writeFileSync(autoPath, "# header\nlater.example\n", "utf8");
  fs.writeFileSync(statePath, JSON.stringify({ version: 1, outcomes: {} }), "utf8");
  let engineState = { state: "stopped" };
  const bypassLater = new AutoBypass({
    projectRoot: tmp,
    processManager: { getStatus: async () => ({ ...engineState }), start: async () => {} },
    profiles: profilesOld,
    healthCheck: { checkSite: async () => ({ status: "timeout", error: "timeout" }) },
    tcpReachable: async () => ({ reachable: false, dnsError: false, ips: ["203.0.113.8"], open: [] }),
    onLog: () => {},
    options: { startDelayMs: 5, settleMs: 5, probeTimeoutMs: 5, pollIntervalMs: 5, deferWhileGaming: false },
  });
  await bypassLater.tick();
  await new Promise((r) => setTimeout(r, 30));
  assert.deepStrictEqual(bypassLater.getState().queued, []);
  assert.strictEqual(bypassLater.getState().outcomes["later.example"], undefined);
  engineState = { state: "running", profileId: "auto", profileName: "Авто-обход" };
  await bypassLater.tick();
  await new Promise((r) => setTimeout(r, 80));
  assert.deepStrictEqual(bypassLater.getState().queued, []);
  assert.strictEqual(bypassLater.getState().outcomes["later.example"].unreachable, true);
  bypassLater.stop();

  // 7. RouterManager: конфиг, статус, переключение через SSH-клиент (мок)
  const { RouterManager } = require(path.join(SRC, "services", "routerManager.js"));
  const { EventEmitter } = require("node:events");
  const routerDir = path.join(tmp, "core");
  fs.mkdirSync(routerDir, { recursive: true });
  let routerEnabled = false;
  const executed = [];
  const makeClient = () => {
    const client = new EventEmitter();
    client.end = () => {};
    client.connect = () => {
      setImmediate(() => client.emit("ready"));
    };
    client.exec = (command, cb) => {
      executed.push(command);
      const stream = new EventEmitter();
      stream.stderr = new EventEmitter();
      cb(null, stream);
      let out = "";
      let code = 0;
      if (command === "/bin/status") {
        out = routerEnabled ? "enabled\n" : "disabled\n";
      } else if (command === "/bin/enable") {
        routerEnabled = true;
        out = "enabled\n";
      } else if (command === "/bin/disable") {
        routerEnabled = false;
        out = "disabled\n";
      } else {
        code = 127;
        stream.stderr.emit("data", Buffer.from("not found"));
      }
      setImmediate(() => {
        if (out) stream.emit("data", Buffer.from(out));
        stream.emit("close", code);
      });
    };
    return client;
  };
  const routerLogs = [];
  const routerStatuses = [];
  const router = new RouterManager({
    projectRoot: tmp,
    createClient: makeClient,
    onLog: (level, text) => routerLogs.push(`${level}: ${text}`),
    onStatus: (s) => routerStatuses.push(s),
  });
  const initialRouterConfig = {
    enabled: true,
    host: "192.168.1.1",
    port: 22,
    username: "root",
    password: "secret",
    privateKeyPath: "",
    passphrase: "",
    connectTimeoutMs: 2000,
    commandTimeoutMs: 5000,
    enableCommand: "/bin/enable",
    disableCommand: "/bin/disable",
    statusCommand: "/bin/status",
  };
  fs.writeFileSync(path.join(routerDir, "router.json"), JSON.stringify(initialRouterConfig), "utf8");
  const st1 = await router.getStatus({ force: true });
  assert.strictEqual(st1.state, "ok");
  assert.strictEqual(st1.bypassEnabled, false);
  const toggled = await router.toggle();
  assert.strictEqual(toggled.bypassEnabled, true);
  assert(executed.includes("/bin/enable"));
  const toggledOff = await router.toggle();
  assert.strictEqual(toggledOff.bypassEnabled, false);
  assert(executed.includes("/bin/disable"));
  const pub = router.getPublicConfig();
  assert.strictEqual(pub.password, "");
  assert.strictEqual(pub.hasPassword, true);
  await router.configure({ host: "10.0.0.1", port: 2222, password: "" });
  assert.strictEqual(router.getConfig().host, "10.0.0.1");
  assert.strictEqual(router.getConfig().port, 2222);
  assert.strictEqual(router.getConfig().password, "secret", "пустой пароль из UI не должен затирать сохранённый");
  const savedRouter = JSON.parse(fs.readFileSync(path.join(routerDir, "router.json"), "utf8"));
  assert.strictEqual(savedRouter.host, "10.0.0.1");
  assert(routerLogs.some((l) => l.includes("Роутер: обход включён")));
  assert(routerStatuses.length >= 2);

  // 8. Проверка реального SSH-подключения через ssh2 к локальному тестовому серверу
  const crypto = require("node:crypto");
  const { Server: SshServer } = require(path.join(FORK, "app-extracted", "node_modules", "ssh2"));
  const { privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
    publicKeyEncoding: { type: "pkcs1", format: "pem" },
  });
  let sshState = false;
  const sshServer = new SshServer({ hostKeys: [privateKey] }, (client) => {
    client.on("authentication", (ctx) => {
      if (ctx.method === "password" && ctx.username === "root" && ctx.password === "secret")
        ctx.accept();
      else
        ctx.reject();
    });
    client.on("ready", () => {
      client.on("session", (accept) => {
        const session = accept();
        session.on("exec", (acceptExec, _reject, info) => {
          const stream = acceptExec();
          const cmd = info.command;
          let out = "";
          let code = 0;
          if (cmd === "/bin/status")
            out = sshState ? "enabled\n" : "disabled\n";
          else if (cmd === "/bin/enable") {
            sshState = true;
            out = "enabled\n";
          } else if (cmd === "/bin/disable") {
            sshState = false;
            out = "disabled\n";
          } else
            code = 127;
          stream.exit(code);
          stream.end(out);
        });
      });
    });
  });
  await new Promise((resolve) => sshServer.listen(0, "127.0.0.1", resolve));
  const sshPort = sshServer.address().port;
  fs.writeFileSync(path.join(routerDir, "router.json"), JSON.stringify({ ...initialRouterConfig, host: "127.0.0.1", port: sshPort }), "utf8");
  const realRouter = new RouterManager({ projectRoot: tmp, onLog: () => {} });
  const rs1 = await realRouter.getStatus({ force: true });
  assert.strictEqual(rs1.state, "ok", `реальный SSH status: ${rs1.message}`);
  assert.strictEqual(rs1.bypassEnabled, false);
  const rt = await realRouter.toggle();
  assert.strictEqual(rt.bypassEnabled, true, `реальный SSH toggle: ${rt.message}`);
  assert.strictEqual(sshState, true);
  const rt2 = await realRouter.toggle();
  assert.strictEqual(rt2.bypassEnabled, false);
  assert(realRouter.getConfig().hostKey.length > 0, "SSH host key (TOFU) должен сохраниться после первого подключения");
  await realRouter.configure({ clearPassword: true, clearHostKey: true });
  assert.strictEqual(realRouter.getConfig().password, "");
  assert.strictEqual(realRouter.getConfig().hostKey, "");
  assert.strictEqual(realRouter.getPublicConfig().hasPassword, false);
  assert.strictEqual(realRouter.getPublicConfig().hasHostKey, false);
  await new Promise((resolve) => sshServer.close(resolve));

  // 8b. Определение роутера: TP-Link без SSH и с SSH, а также другие вендоры
  const http = require("node:http");
  const net = require("node:net");
  let fakeRouterPage = `<html><head><title>TP-Link</title></head><body><script>var modelName="Archer C5";</script>TP-Link Corporation Limited</body></html>`;
  const webServer = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(fakeRouterPage);
  });
  await new Promise((resolve) => webServer.listen(0, "127.0.0.1", resolve));
  const webPort = webServer.address().port;
  const detectNoSsh = await realRouter.detectRouter({ host: "127.0.0.1", httpPort: webPort, port: 1 });
  assert.strictEqual(detectNoSsh.vendor, "TP-Link");
  assert.strictEqual(detectNoSsh.model, "Archer C5");
  assert.strictEqual(detectNoSsh.sshOpen, false);
  assert.strictEqual(detectNoSsh.supported, false);
  assert.strictEqual(detectNoSsh.capability, "web-only");
  assert(detectNoSsh.reason.includes("TP-Link Archer C5"));
  const bannerServer = net.createServer((socket) => {
    socket.write("SSH-2.0-dropbear_2022.83\r\n");
  });
  await new Promise((resolve) => bannerServer.listen(0, "127.0.0.1", resolve));
  const bannerPort = bannerServer.address().port;
  const detectWithSsh = await realRouter.detectRouter({ host: "127.0.0.1", httpPort: webPort, port: bannerPort });
  assert.strictEqual(detectWithSsh.sshOpen, true);
  assert.strictEqual(detectWithSsh.supported, true);
  assert.strictEqual(detectWithSsh.capability, "ssh");
  assert(detectWithSsh.sshBanner.includes("dropbear"));
  await new Promise((resolve) => bannerServer.close(resolve));
  const fingerprintCases = [
    { html: "<html><head><title>Keenetic</title></head><body>Keenetic Giga KN-1010 NDMS</body></html>", vendor: "Keenetic" },
    { html: "<html><head><title>OpenWrt</title></head><body>LuCI - OpenWrt</body></html>", vendor: "OpenWrt", model: "OpenWrt" },
    { html: "<html><head><title>ASUS</title></head><body>ASUSWRT router</body></html>", vendor: "ASUS" },
    { html: "<html><head><title>MikroTik</title></head><body>RouterOS WebFig</body></html>", vendor: "MikroTik", model: "RouterOS" },
    { html: "<html><head><title>D-Link</title></head><body>D-Link router</body></html>", vendor: "D-Link" },
  ];
  for (const item of fingerprintCases) {
    fakeRouterPage = item.html;
    const detected = await realRouter.detectRouter({ host: "127.0.0.1", httpPort: webPort, port: 1 });
    assert.strictEqual(detected.vendor, item.vendor, `fingerprint ${item.vendor}`);
    if (item.model)
      assert.strictEqual(detected.model, item.model, `model ${item.vendor}`);
    assert.strictEqual(detected.supported, false);
    assert.strictEqual(detected.capability, "web-only");
  }
  await new Promise((resolve) => webServer.close(resolve));

  // 8c. Встроенный Telegram-прокси (TgWsProxy): настройки, ссылка, файлы
  const { TgWsProxyManager } = require(path.join(SRC, "services", "tgwsProxyManager.js"));
  const tg = new TgWsProxyManager({ projectRoot: tmp, onLog: () => {}, onStatus: () => {}, openExternal: async () => {} });
  const tgState = await tg.load();
  assert.strictEqual(tgState.enabled, true);
  assert.strictEqual(tgState.port, 1443);
  assert(/^[0-9a-f]{32}$/.test(tgState.secret), "секрет TgWsProxy должен быть 32 hex-символа");
  await tg.ensureSetup();
  const tgConfigFile = path.join(tmp, "tgws", "TgWsProxy_data", "config.json");
  const tgConfig = JSON.parse(fs.readFileSync(tgConfigFile, "utf8"));
  assert.strictEqual(tgConfig.port, 1443);
  assert.strictEqual(tgConfig.host, "127.0.0.1");
  assert.strictEqual(tgConfig.secret, tgState.secret);
  assert.strictEqual(tgConfig.check_updates, false);
  assert(fs.existsSync(path.join(tmp, "tgws", "TgWsProxy_data", ".first_run_done_mtproto")));
  assert(fs.existsSync(path.join(tmp, "tgws", "TgWsProxy_data", ".ipv6_warned")));
  const tgLink = tg.getLink();
  assert.strictEqual(tgLink, `tg://proxy?server=127.0.0.1&port=1443&secret=dd${tgState.secret}`);
  const tgStatus = await tg.getStatus();
  assert(tgStatus.link.startsWith("tg://proxy?"));
  assert.strictEqual(tgStatus.exePresent, false);
  const tgPublic = await tg.getPublicSettings();
  assert.strictEqual(tgPublic.enabled, true);
  assert.strictEqual(tgPublic.port, 1443);
  assert.strictEqual(tgPublic.link, tgLink);
  assert(fs.existsSync(path.join(resources, "tgws", "TgWsProxy.exe")), "в resources/tgws нет TgWsProxy.exe");
  assert(fs.existsSync(path.join(resources, "tgws", "LICENSE.txt")), "нет лицензии TgWsProxy");

  // 9. Проверка preload/main на наличие router-каналов
  const mainSrc = fs.readFileSync(path.join(SRC, "main.js"), "utf8");
  const preloadSrc = fs.readFileSync(path.join(SRC, "preload.js"), "utf8");
  const channelsSrc = fs.readFileSync(path.join(SRC, "ipcChannels.js"), "utf8");
  assert(preloadSrc.includes("injectRouterWidget"));
  assert(preloadSrc.includes("zaiq-router-widget"));
  assert(preloadSrc.includes("routerDetect"));
  assert(preloadSrc.includes("tgws"));
  assert(preloadSrc.includes("tg-pill"));
  assert(preloadSrc.includes("sd-pill"));
  assert(preloadSrc.includes("stealthDriver"));
  assert(preloadSrc.includes("zw-fab"));
  assert(preloadSrc.includes("zw-panel"));
  assert(!/warp-pill|warpBuildConf|warp-zaiq/i.test(preloadSrc), "WARP-метод должен быть удалён");
  const presetsJson = JSON.parse(fs.readFileSync(path.join(resources, "config", "presets.json"), "utf8"));
  assert(!presetsJson.presets.some((p) => p.id === "fn_nogf" || p.id === "fn_udp"), "тестовые профили Fortnite должны быть удалены");
  const pmSrc = fs.readFileSync(path.join(SRC, "services", "processManager.js"), "utf8");
  assert(pmSrc.includes("zaiq-engine-stealth.exe"));
  assert(pmSrc.includes("NetFltr01"));
  assert(mainSrc.includes('value["stealthDriver"]'));
  assert(mainSrc.includes("RouterManager"));
  assert(mainSrc.includes("routerDetect"));
  assert(mainSrc.includes("TgWsProxyManager"));
  assert(mainSrc.includes("tgwsLink"));
  assert(mainSrc.includes("tgwsConfigSave"));
  assert(channelsSrc.includes("routerToggle"));
  assert(channelsSrc.includes("routerDetect"));
  assert(channelsSrc.includes("tgwsToggle"));
  assert(channelsSrc.includes("tgwsConfigSave"));
  assert(channelsSrc.includes("tgwsCopyLink"));

  // 10. Ребрендинг PhantomZaiq
  const pkg = JSON.parse(fs.readFileSync(path.join(FORK, "app-extracted", "package.json"), "utf8"));
  assert.strictEqual(pkg.name, "phantomzaiq");
  assert.strictEqual(pkg.productName, "PhantomZaiq");
  assert.strictEqual(pkg.version, require("../ui/package.json").version);
  assert.match(pkg.version,/^\d+\.\d+\.\d+$/);
  await require("./workspace-test.js")();
  assert.strictEqual(pkg.forkAuthor, "JarzyUndead");
  assert.strictEqual(pkg.forkAuthorGithub, "https://github.com/JarzyUndead");
  assert.strictEqual(pkg.originalAuthor, "Andrey Morozov (andmz)");
  assert(mainSrc.includes('title: "PhantomZaiq"'));
  assert(mainSrc.includes('name: "PhantomZaiq"'));
  assert(mainSrc.includes('author: "JarzyUndead"'));
  assert(mainSrc.includes('"github.com", "www.github.com"'));
  assert(mainSrc.includes('com.phantomzaiq.app'));
  const rendererJs = fs.readFileSync(path.join(FORK, "app-extracted", "dist", "renderer", "assets", "index-DwsBoaAj.js"), "utf8");
  const rendererCss = fs.readFileSync(path.join(FORK, "app-extracted", "dist", "renderer", "assets", "index-BFHPd8ib.css"), "utf8");
  const rendererHtml = fs.readFileSync(path.join(FORK, "app-extracted", "dist", "renderer", "index.html"), "utf8");
  assert(rendererJs.includes("PhantomZaiq"));
  assert(rendererJs.includes("JarzyUndead"));
  assert(rendererJs.includes("https://github.com/JarzyUndead"));
  assert(rendererJs.includes("Оригинал: Zaiq"));
  assert(rendererJs.includes("github.com/JarzyUndead"));
  assert(!rendererJs.includes("34d399") && !rendererJs.includes("6ee7b7") && !rendererJs.includes("b5ffd4") && !rendererJs.includes("04120a"));
  assert(!rendererCss.includes("34d399") && !rendererCss.includes("00d294") && !rendererCss.includes("6ee7b7") && !rendererCss.includes("b5ffd4") && !rendererCss.includes("04120a"));
  assert(rendererCss.includes("--color-zaiq-bg:#0b0616"));
  assert(rendererCss.includes("--color-emerald-400:#a06be8"));
  assert(rendererHtml.includes("<title>PhantomZaiq</title>"));
  assert(preloadSrc.includes("#a06be8"));
  const licenseText = fs.readFileSync(path.join(resources, "assets", "license.txt"), "utf8");
  assert(licenseText.includes("PhantomZaiq — форк приложения Zaiq"));
  assert(licenseText.includes("JarzyUndead"));
  assert(licenseText.includes("Andrey Morozov (andmz)"));

  // 11. Возможности Zaiq 0.7.1: маршрутизация сервисов, DNS-обход, TikTok, отчёты автоподбора
  const { writeActiveLists, filterDisabledStrategyBlocks, rewriteActiveListArg, loadServiceDomainMap, collectDisabledRoots } = require(path.join(SRC, "services", "serviceRouting.js"));
  const { isIpLiteral, isPoisonedAddress } = require(path.join(SRC, "services", "dohResolver.js"));
  const { DnsBypass } = require(path.join(SRC, "services", "dnsBypass.js"));
  const { HealthCheck } = require(path.join(SRC, "services", "healthCheck.js"));
  assert.strictEqual(typeof DnsBypass, "function", "DnsBypass должен экспортироваться");
  assert.strictEqual(typeof HealthCheck, "function", "HealthCheck должен экспортироваться");
  for (const name of ["dohResolver.js", "dnsBypass.js", "healthCheck.js"]) {
    const src = fs.readFileSync(path.join(SRC, "services", name), "utf8");
    if (name === "dohResolver.js")
      assert(src.includes("DOH_PROVIDER_PRIORITY = [1, 0, 2]"), "AdGuard DoH должен иметь приоритет над Cloudflare/Google");
    else assert(src.includes('require("./dohResolver")') && src.includes("createResolver()"), `${name}: используйте общий модуль DoH`);
    assert(src.includes("hosts write failed") || name !== "dnsBypass.js", "dnsBypass.js: нет повторов записи hosts");
  }
  const { StrategyTestStore } = require(path.join(SRC, "services", "strategyTestStore.js"));
  const { TikTokBypass } = require(path.join(SRC, "services", "tiktokBypass.js"));
  assert.strictEqual(isIpLiteral("1.1.1.1"), true);
  assert.strictEqual(isPoisonedAddress("127.0.0.1"), true);
  assert.strictEqual(isPoisonedAddress("8.8.8.8"), false);
  assert(fs.existsSync(path.join(resources, "config", "dns-bypass.json")), "нет config/dns-bypass.json");
  assert(fs.existsSync(path.join(resources, "config", "service-domains.json")), "нет config/service-domains.json");
  assert(fs.existsSync(path.join(resources, "runtime", "bin", "xray.exe")), "нет runtime/bin/xray.exe");
  assert(fs.existsSync(path.join(resources, "runtime", "bin", "XRAY-LICENSE.txt")), "нет лицензии Xray");
  const targetsNew = JSON.parse(fs.readFileSync(path.join(resources, "config", "targets.json"), "utf8"));
  assert(targetsNew.targets.length >= 60, "в targets.json должно быть не меньше 60 целей");
  assert(targetsNew.targets.some((t) => t.category === "instagram"), "нет целей Instagram");
  assert(targetsNew.targets.some((t) => t.category === "steam"), "нет целей Steam");
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), "zaiq-new-"));
  try {
    fs.cpSync(path.join(resources, "config"), path.join(tmp2, "config"), { recursive: true });
    fs.cpSync(path.join(resources, "runtime", "lists"), path.join(tmp2, "runtime", "lists"), { recursive: true });
    fs.mkdirSync(path.join(tmp2, "core"), { recursive: true });
    const all = writeActiveLists(tmp2, []);
    assert.strictEqual(all.mainEntries, 220, "база list-main должна содержать 220 доменов");
    assert.strictEqual(all.googleEntries, 22);
    const off = writeActiveLists(tmp2, ["instagram"]);
    assert(off.mainEntries < all.mainEntries, "выключение Instagram должно уменьшать активный список");
    const activeMain = fs.readFileSync(path.join(tmp2, "runtime", "lists", "list-main-active.txt"), "utf8");
    assert(!/^instagram\.com$/m.test(activeMain), "instagram.com должен исключаться из активного списка");
    assert(/^discord\.com$/m.test(activeMain), "discord.com должен оставаться в активном списке");
    assert.strictEqual(rewriteActiveListArg("--hostlist=runtime/lists/list-main.txt"), "--hostlist=runtime/lists/list-main-active.txt");
    assert.strictEqual(rewriteActiveListArg("--hostlist=runtime/lists/list-google.txt"), "--hostlist=runtime/lists/list-google-active.txt");
    assert.strictEqual(rewriteActiveListArg("--hostlist=runtime/lists/list-popular.txt"), "--hostlist=runtime/lists/list-popular.txt");
    const blocks = ["--name=Telegram", "--filter-tcp=443", "--new", "--name=Domain TLS", "--filter-tcp=443"];
    assert.deepStrictEqual(filterDisabledStrategyBlocks(blocks, ["telegram"]), ["--name=Domain TLS", "--filter-tcp=443"]);
    const roots = collectDisabledRoots(loadServiceDomainMap(tmp2), ["instagram"]);
    assert(roots.includes("instagram.com") && roots.includes("cdninstagram.com"));
    const hb = JSON.parse(fs.readFileSync(path.join(tmp2, "config", "dns-bypass.json"), "utf8"));
    hb.domains = []; hb.nrptSuffixes = []; hb.nrptServers = []; hb.overrides = { "t.me": ["149.154.167.220"] };
    fs.writeFileSync(path.join(tmp2, "config", "dns-bypass.json"), JSON.stringify(hb), "utf8");
    const hosts = path.join(tmp2, "hosts");
    fs.writeFileSync(hosts, "127.0.0.1 localhost\r\n", "latin1");
    const dnsLogs = [];
    const dns = new DnsBypass({ projectRoot: tmp2, hostsPath: hosts, isEnabled: () => true, getDisabledCategories: () => [], onLog: (level, message) => dnsLogs.push(`${level}: ${message}`) });
    await dns.load();
    assert.strictEqual(dns.getOverrideAddress("t.me"), "149.154.167.220");
    await dns.apply();
    const hostsApplied = fs.readFileSync(hosts, "utf8");
    assert(hostsApplied.includes("# >>> Zaiq DNS bypass (DoH) >>>") && hostsApplied.includes("149.154.167.220 t.me"), "hosts должен получить временный блок DNS-обхода");
    assert(dnsLogs.some((line) => line.includes("DNS-обход: применено")));
    await dns.restore();
    assert.strictEqual(fs.readFileSync(hosts, "utf8"), "127.0.0.1 localhost\r\n");
    const testStore = new StrategyTestStore({ projectRoot: tmp2, onLog() {} });
    await testStore.load();
    assert.strictEqual(testStore.latest(), null);
    await testStore.save({ startedAt: "2026-12-21T00:00:00.000Z", finishedAt: "2026-12-21T00:00:01.000Z", cancelled: false, results: [{ profileId: "auto", profileName: "Авто-обход", passed: 18, failed: 0, total: 18, durationMs: 1000, score: 100, error: null }] });
    const testStore2 = new StrategyTestStore({ projectRoot: tmp2, onLog() {} });
    await testStore2.load();
    assert.strictEqual(testStore2.latest().results[0].profileId, "auto");
    const tiktok = new TikTokBypass({ projectRoot: tmp2, onLog() {}, onState() {} });
    await tiktok.init();
    assert.strictEqual(tiktok.getState().phase, "off");
    assert.strictEqual(tiktok.shouldAutoStart(), false);
    tiktok.shutdownSync();

    // 11b. Динамический DNS-обход: домены, найденные авто-обходом, сохраняются и попадают в hosts
    const dnsDyn = new DnsBypass({ projectRoot: tmp2, hostsPath: hosts, isEnabled: () => true, getDisabledCategories: () => [], resolveDoh: async (name) => name === "dyn.example" ? ["198.51.100.10"] : [], onLog: () => {} });
    await dnsDyn.load();
    assert.deepStrictEqual(await dnsDyn.addDynamicDomains(["dyn.example", "dyn.example", "bad host"]), ["dyn.example"]);
    assert.deepStrictEqual(await dnsDyn.addDynamicDomains(["dyn.example"]), []);
    await dnsDyn.apply();
    assert(fs.readFileSync(hosts, "utf8").includes("198.51.100.10 dyn.example"), "динамический домен должен попасть в hosts");
    assert.strictEqual(dnsDyn.getHostAddress("dyn.example"), "198.51.100.10");
    await dnsDyn.restore();
    assert.strictEqual(fs.readFileSync(hosts, "utf8"), "127.0.0.1 localhost\r\n");
    const dnsDyn2 = new DnsBypass({ projectRoot: tmp2, hostsPath: hosts, isEnabled: () => true, getDisabledCategories: () => ["instagram"], resolveDoh: async () => ["198.51.100.11"], onLog: () => {} });
    await dnsDyn2.load();
    assert(dnsDyn2.getDynamicDomains().includes("dyn.example"), "динамический домен должен сохраняться между запусками");
    assert.deepStrictEqual(await dnsDyn2.addDynamicDomains(["cdninstagram.com"]), [], "домены выключенных сервисов не добавляются в DNS-обход");
    await dnsDyn2.apply();
    assert(fs.readFileSync(hosts, "utf8").includes("198.51.100.11 dyn.example"));
    await dnsDyn2.restore();
  } finally { fs.rmSync(tmp2, { recursive: true, force: true }); }

  // 12. Быстрый авто-обход: DNS-first, тихий перебор (до 3 кандидатов), ранжирование и память сервисов
  const tmp3 = fs.mkdtempSync(path.join(os.tmpdir(), "zaiq-fast-"));
  try {
    fs.mkdirSync(path.join(tmp3, "runtime", "lists"), { recursive: true });
    fs.mkdirSync(path.join(tmp3, "core"), { recursive: true });
    const auto3 = path.join(tmp3, "runtime", "lists", "list-auto.txt");
    fs.writeFileSync(auto3, "# header\n", "utf8");
    const profilesFast = { list: async () => ["auto", "origin", "nimbus", "cascade", "stealth-2", "stealth-3"].map((id) => ({ id, name: id, builtin: true })) };
    let state3 = { state: "running", profileId: "auto", profileName: "auto" };
    let okProfile3 = null;
    let dnsFixed = false;
    const restartLog = [];
    const holdCalls = [];
    const tuningDuringStart = [];
    let emitCount = 0;
    const pm3 = {
      getStatus: async () => ({ ...state3 }),
      start: async (id) => { tuningDuringStart.push(bypassFast.isTuning()); restartLog.push(id); state3 = { state: "running", profileId: id, profileName: id }; return { ...state3 }; },
      setHoldCleanup: (value) => holdCalls.push(value),
      emitStatus: () => { emitCount += 1; },
      stop: async () => { state3 = { state: "stopped" }; return { ...state3 }; },
    };
    const dynamicAdded = [];
    let refreshCount = 0;
    const fakeDnsBypass = {
      getHostAddress: () => null,
      getDynamicDomains: () => [...dynamicAdded],
      tryDynamicDomain: async (host, address, confirm, active) => {
        if (!active() || address !== "198.51.100.20") return false;
        refreshCount += 1;
        dnsFixed = true;
        if (!await confirm()) return false;
        dynamicAdded.push(host);
        return true;
      },
    };
    const logsFast = [];
    const healthFast = { checkSite: async (host) => host === "dns.example" ? { status: dnsFixed ? "ok" : "timeout", error: dnsFixed ? null : "timeout" } : { status: state3.profileId === okProfile3 ? "ok" : "fail", error: state3.profileId === okProfile3 ? null : "timeout" } };
    const bypassFast = new AutoBypass({
      projectRoot: tmp3, processManager: pm3, profiles: profilesFast, healthCheck: healthFast,
      tcpReachable: async (host) => host === "dns.example" ? { reachable: false, dnsError: false, ips: ["203.0.113.99"], open: [] } : { reachable: true, dnsError: false, ips: ["203.0.113.10"], open: ["203.0.113.10"] },
      dnsBypass: fakeDnsBypass, dnsBypassEnabled: () => true,
      resolveDoh: async (host) => host === "dns.example" ? ["198.51.100.20"] : [],
      checkIps: async (ips) => [...ips],
      categoryForHost: (host) => host.endsWith("instagram.com") ? "instagram" : null,
      getRankedProfileIds: () => ["stealth-3", "cascade"],
      onLog: (level, msg) => logsFast.push(`${level}: ${msg}`),
      options: { startDelayMs: 5, settleMs: 5, probeTimeoutMs: 5, pollIntervalMs: 5, dnsFixWaitMs: 5, deferWhileGaming: false },
    });
    const waitIdle = async () => { for (let i = 0; i < 60; i += 1) { if (!bypassFast.getState().processing && bypassFast.getState().queued.length === 0) return; await new Promise((r) => setTimeout(r, 10)); } };
    await bypassFast.tick();
    // 12a. DNS-first: движок не перезапускается, домен уходит в динамический DNS-обход
    healthFast.probeHttps = async (url, timeout, {address}) => ({status:address==="198.51.100.20"?"ok":"fail"});
    fs.appendFileSync(auto3, "dns.example\n", "utf8");
    await bypassFast.tick();
    await new Promise((r) => setTimeout(r, 120));
    assert.deepStrictEqual(restartLog, [], "DNS-first не должен перезапускать движок");
    assert.deepStrictEqual(dynamicAdded, ["dns.example"]);
    assert(refreshCount >= 1, "DNS-обход должен обновиться");
    assert.strictEqual(bypassFast.getState().outcomes["dns.example"].dnsFix, true);
    assert(logsFast.some((line) => line.includes("DNS-обход") && line.includes("198.51.100.20")));
    // 12b. Тихий перебор: ranked-порядок, до 3 кандидатов, isTuning/holdCleanup, память сервиса
    okProfile3 = "cascade";
    fs.appendFileSync(auto3, "www.instagram.com\n", "utf8");
    await bypassFast.tick();
    await waitIdle();
    assert.deepStrictEqual(restartLog, ["stealth-3", "cascade"], `ранжированный перебор должен идти [stealth-3, cascade], получено ${JSON.stringify(restartLog)}`);
    assert.deepStrictEqual(tuningDuringStart, [true, true], "на время перебора isTuning должен быть true");
    assert.deepStrictEqual(holdCalls, [true, false], "holdCleanup должен удерживаться на время перебора");
    assert(emitCount >= 1, "после перебора статус должен быть отправлен один раз");
    assert.strictEqual(bypassFast.isTuning(), false);
    assert.strictEqual(bypassFast.getState().outcomes["www.instagram.com"].profileId, "cascade");
    await new Promise((r) => setTimeout(r, 20));
    const savedFast = JSON.parse(fs.readFileSync(path.join(tmp3, "core", "auto-bypass.json"), "utf8"));
    assert.strictEqual(savedFast.services.instagram.profileId, "cascade");
    // 12c. Второй домен того же сервиса сразу пробует сохранённый профиль
    restartLog.length = 0; tuningDuringStart.length = 0; holdCalls.length = 0;
    state3 = { state: "running", profileId: "auto", profileName: "auto" };
    fs.appendFileSync(auto3, "i.instagram.com\n", "utf8");
    await bypassFast.tick();
    await waitIdle();
    assert.deepStrictEqual(restartLog, ["cascade"], `для сервиса должен сразу использоваться сохранённый профиль, получено ${JSON.stringify(restartLog)}`);
    // 12d. Другой домен: первый кандидат из рейтинга последнего теста
    restartLog.length = 0; okProfile3 = "stealth-3";
    state3 = { state: "running", profileId: "auto", profileName: "auto" };
    fs.appendFileSync(auto3, "other.example\n", "utf8");
    await bypassFast.tick();
    await waitIdle();
    assert.deepStrictEqual(restartLog, ["stealth-3"], `ranked-профиль должен пробоваться первым, получено ${JSON.stringify(restartLog)}`);
    // 12e. Ничего не подошло: не больше 3 кандидатов и возврат исходного профиля
    restartLog.length = 0; tuningDuringStart.length = 0; holdCalls.length = 0; okProfile3 = "none";
    state3 = { state: "running", profileId: "auto", profileName: "auto" };
    fs.appendFileSync(auto3, "bad.example\n", "utf8");
    await bypassFast.tick();
    await waitIdle();
    assert.deepStrictEqual(restartLog, ["stealth-3", "cascade", "origin", "auto"], `должно быть не больше 3 кандидатов и возврат, получено ${JSON.stringify(restartLog)}`);
    assert.deepStrictEqual(holdCalls, [true, false]);
    assert.strictEqual(bypassFast.isTuning(), false);
    assert.strictEqual(bypassFast.getState().outcomes["bad.example"].failed, true);
    bypassFast.stop();
  } finally { fs.rmSync(tmp3, { recursive: true, force: true }); }

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("SELFTEST OK");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
