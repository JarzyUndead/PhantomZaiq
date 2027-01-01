"use strict";
// No real engine, Windows proxy, DNS rules, router or user profile in this suite.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const service = name => require(path.join(__dirname, "../app-extracted/dist/electron/electron/services", name));
const { DnsBypass } = service("dnsBypass");
const { TikTokBypass } = service("tiktokBypass");
const { ProcessManager } = service("processManager");
const { StrategyTester } = service("strategyTester");
const { AutoBypass } = service("autoBypass");
const {rankedFor, compatible, scopeFor, RULE_TTL} = service("adaptiveRules");
const {StrategyTestStore} = service("strategyTestStore");
const { AutoReaction } = service("autoReaction");
const { ProfileStore } = service("profileStore");
const { ListManager } = service("listManager");
const { SnapshotManager } = service("snapshotManager");
const { TgWsProxyManager } = service("tgwsProxyManager");
const { HealthCheck } = service("healthCheck");
const { HealthHistory } = service("healthHistory");
const { LogFeed } = service("logFeed");
const {ReleaseWatcher, release, newer} = service("workspace");

function sandbox(t) {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pz-regression-"));
  t.after(() => fs.rmSync(projectRoot, {recursive: true, force: true}));
  fs.mkdirSync(path.join(projectRoot, "core"));
  return {projectRoot, onLog() {}, onState() {}};
}

test("stable release checks pin the project and never follow a URL from the API", async t => {
  const data = {tag_name:"v100.1.0", html_url:"https://example.com/other"};
  t.mock.method(global, "fetch", async (url, opts) => {
    assert.equal(url, "https://api.github.com/repos/JarzyUndead/PhantomZaiq/releases/latest");
    assert.equal(opts.redirect, "error");
    return {ok:true, json:async()=>data};
  });
  const get = () => release(new AbortController().signal);
  const result = await get();
  assert.equal(result.update, true);
  assert.equal(result.url, "https://github.com/JarzyUndead/PhantomZaiq/releases/tag/v100.1.0");
  assert.equal(newer("v3.10","3.9.9"),true);
  assert.equal(newer("v3.1.5","3.1.0"),true);
  assert.equal(newer("v3.1.5","3.1.5"),false);
  assert.equal(newer("v3.1.0","3.1.5"),false);
  assert.equal(newer("v3.1","3.1.0"),false);
  assert.equal(newer("v3.0.99","3.1.0"),false);
  data.prerelease = true;
  await assert.rejects(get());
  data.prerelease = false;
  data.draft = true;
  await assert.rejects(get());
  data.draft = false;
  for (const tag of ["v3.2.0-beta", "../other", ["4.0.0"], null]) {
    data.tag_name = tag;
    await assert.rejects(get());
  }
});

function updateFixture(t) {
  const file = path.join(sandbox(t).projectRoot, "release-notices.json");
  const s = {alerts:[], events:[], errors:[], allowed:true, latest:"v3.2.0", requests:0};
  s.create = () => {
    const watcher = new ReleaseWatcher({
      file, enabled:()=>s.allowed, changed:info=>s.events.push(info?.latest ?? null),
      notify:info=>{s.alerts.push(info.latest)}, log:message=>s.errors.push(message),
      request:async signal=>{
        s.requests++;
        if (s.request) return s.request(signal);
        return {update:newer(s.latest,"3.1.0"), latest:s.latest};
      }
    });
    t.after(()=>watcher.stop());
    return watcher;
  };
  return s;
}

test("one alert per release, including a restart; dismissals never hide a newer release", async t => {
  const s = updateFixture(t), first = s.create();
  await first.start();
  await first.check();
  await first.check();
  await first.stop();
  const second = s.create();
  await second.start();
  await second.check();
  assert.equal(second.notice.latest, "v3.2.0");
  await second.dismiss("v3.2.0");
  await second.stop();
  const third = s.create();
  await third.start();
  await third.check();
  assert.equal(third.notice, null);
  s.latest = "v3.2.1";
  await third.check();
  await third.dismiss("v3.2.0");
  assert.equal(third.notice.latest, "v3.2.1");
  s.latest = "3.1.0";
  await third.check();
  assert.equal(third.notice, null);
  assert.deepEqual(s.alerts, ["v3.2.0","v3.2.1"]);
  assert.deepEqual(s.errors, []);
});

test("paused update checks do not run, queued responses cannot notify on pause or shutdown", async t => {
  const s = updateFixture(t), watcher = s.create();
  s.allowed = false;
  await watcher.start();
  await watcher.check();
  assert.equal(s.requests,0);
  let finish, activeSignal;
  s.request = signal => new Promise(resolve=>{finish=resolve;activeSignal=signal});
  for (const stop of [false,true]) {
    s.allowed = true;
    watcher.sync();
    const pending = watcher.check();
    const manual = watcher.lookup();
    if (stop) await watcher.stop();
    else {s.allowed = false; watcher.sync()}
    assert.equal(activeSignal.aborted,true);
    finish({update:true,latest:s.latest});
    await Promise.all([pending, manual]);
  }
  assert.equal(s.requests,2);
  assert.deepEqual(s.events,[]);
  assert.deepEqual(s.alerts,[]);
});

test("autocheck starts after 15s, retries offline in 30min and repeats after 6h", async t => {
  const s = updateFixture(t), watcher = s.create();
  const desktop = service("desktop");
  assert.equal(desktop.normalize({}).autoUpdates, true);
  assert.equal(desktop.normalize({autoUpdates:false}).autoUpdates, false);
  assert.throws(()=>desktop.normalize({autoUpdates:"false"}));
  s.request=async()=>{throw Error("offline")};
  t.mock.timers.enable({apis:["setTimeout"]});
  const check = t.mock.method(watcher,"check");
  await watcher.start();
  t.mock.timers.tick(14999);
  assert.equal(s.requests,0);
  t.mock.timers.tick(1);
  await check.mock.calls[0].result;
  assert.equal(s.errors.length,1);
  delete s.request;
  t.mock.timers.tick(1800000);
  await check.mock.calls[1].result;
  t.mock.timers.tick(21599999);
  assert.equal(s.requests,2);
  t.mock.timers.tick(1);
  await check.mock.calls[2].result;
  assert.equal(s.requests,3);
  await watcher.stop();
  t.mock.timers.tick(21600000);
  assert.equal(s.requests,3);
});

function dnsFixture(t) {
  const options = sandbox(t);
  const hostsPath = path.join(options.projectRoot, "hosts");
  const dns = new DnsBypass({...options, hostsPath, isEnabled: () => true});
  dns.overrides.set("test.example", ["192.0.2.1"]);
  return {dns, hostsPath};
}

test("DNS restore preserves mixed line endings, blank lines and missing final newline", async t => {
  const {dns, hostsPath} = dnsFixture(t);
  for (const original of ["", "127.0.0.1 localhost", "# user\r\n\n# note\n\n", "# café\r\n"]) {
    fs.writeFileSync(hostsPath, original, "latin1");
    await dns.apply();
    assert.match(fs.readFileSync(hostsPath, "latin1"), /192\.0\.2\.1 test\.example/);
    await dns.refresh();
    await dns.restore();
    assert.equal(fs.readFileSync(hostsPath, "latin1"), original);
  }
});

test("DNS restore never consumes user entries following an incomplete marker", async t => {
  const {dns, hostsPath} = dnsFixture(t);
  const original = "# >>> Zaiq DNS bypass (DoH) >>>\r\n127.0.0.1 my-machine\r\n";
  fs.writeFileSync(hostsPath, original);
  await dns.restore();
  await dns.apply();
  assert.equal(fs.readFileSync(hostsPath, "utf8"), original);
});

test("DNS refresh with no answers removes stale entries only", async t => {
  const {dns, hostsPath} = dnsFixture(t);
  fs.writeFileSync(hostsPath, "# before\n");
  await dns.apply();
  fs.appendFileSync(hostsPath, "# after\n");
  dns.overrides.clear();
  dns.domains = ["test.example"];
  dns.resolveDoh = async () => [];
  await dns.refresh();
  assert.equal(fs.readFileSync(hostsPath, "utf8"), "# before\n# after\n");
});

test("failed PAC restoration keeps the previous proxy for the next launch", async t => {
  const options = sandbox(t);
  const proxy = new TikTokBypass(options);
  const applied = "http://127.0.0.1:12345/tiktok.pac";
  const previous = "https://proxy.example/office.pac";
  Object.assign(proxy.persisted, {appliedPacUrl: applied, previousAutoConfigUrl: previous});
  proxy.savePersisted();
  proxy.queryAutoConfigUrlSync = () => applied;
  proxy.setAutoConfigUrlSync = () => false;
  proxy.notifyWinInetSync = () => {};
  proxy.restoreSystemProxySync();
  const next = new TikTokBypass(options);
  next.loadPersisted();
  assert.equal(next.persisted.previousAutoConfigUrl, previous);
  assert.equal(next.persisted.appliedPacUrl, applied);
  next.queryAutoConfigUrlSync = () => "https://proxy.example/new.pac";
  next.setAutoConfigUrlSync = () => assert.fail("must respect a new proxy");
  next.restoreSystemProxySync();
  assert.equal(next.persisted.appliedPacUrl, null);
});

function comparison(pm, extra = {}) {
  return new StrategyTester({
    processManager: {setHoldCleanup() {}, emitStatus() {}, ...pm},
    profiles: {list: async () => [{id: "p", name: "Test", builtin: true}]},
    loadTargets: () => ({targets: [{key: "x"}]}),
    onLog() {}, onProgress() {}, ...extra
  });
}

test("a failed initial status check releases the comparison lock and cleanup", async () => {
  let hold = false;
  const tester = comparison({
    getStatus: async () => { throw Error("status failed"); },
    setHoldCleanup: value => { hold = value; }
  });
  await assert.rejects(tester.run(), /status failed/);
  assert.equal(tester.isRunning(), false);
  assert.equal(hold, false);
});

test("comparison reserves its slot before reading profiles; early cancel touches no engine", async () => {
  let changes = 0;
  const tester = comparison({
    getStatus: async () => ({state: "running", profileId: "old"}),
    start: async () => { changes++; throw Error("unexpected start"); }
  });
  const first = tester.run();
  const locked = tester.isRunning();
  const second = tester.run().catch(e => e);
  tester.cancel();
  const result = await first;
  assert.ok(await second instanceof Error);
  assert.ok(locked);
  assert.equal(result.cancelled, true);
  assert.equal(changes, 0);
});

test("a failed engine launch cannot get a successful profile score", async () => {
  let checks = 0;
  const tester = comparison({
    getStatus: async () => ({state: "stopped"}),
    start: async () => ({state: "error", error: "launch failed"}),
    stop: async () => {}
  }, {healthCheck: {check: async () => {
    checks++;
    return {results: [{}], passed: 1, total: 1, failed: 0};
  }}});
  const result = await tester.run(undefined, {settleMs: 150});
  assert.equal(checks, 0);
  assert.equal(result.results[0].error, "launch failed");
});

test("automatic checks defer a stopped engine once and release retry timers", async t => {
  let reads = 0;
  const bypass = new AutoBypass({...sandbox(t), options: {startDelayMs: 0, deferRetryMs: 60000},
    paused: () => reads >= 3, processManager: {getStatus: async () => {
      reads++;
      return {state: "stopped"};
    }}});
  bypass.queue.push("test.example");
  await bypass.processQueue();
  bypass.scheduleRetry("another.example");
  bypass.stop();
  assert.equal(reads, 1);
  assert.deepEqual(bypass.queue, ["test.example"]);
  assert.equal(bypass.retryTimers.size, 0);
});

test("stopping automatic response cancels a late restart", async () => {
  let restarts = 0;
  const reaction = new AutoReaction({
    initialSettings: {enabled: true, failureThreshold: 1, action: "restart"},
    onLog() {}, onAction() {}, loadTargets: () => ({}),
    healthCheck: {check: async () => ({failed: 1, total: 1})},
    processManager: {
      getStatus: async () => { reaction.stop(); return {state: "running", profileId: "p"}; },
      start: async () => { restarts++; }
    }
  });
  try { await reaction.checkNow(); } finally { reaction.stop(); }
  assert.equal(restarts, 0);
});

test("Discord UDP prevents a background restart but still allows configured notifications", async () => {
  let busy = true, restarts = 0, notifications = 0;
  const reaction = new AutoReaction({
    initialSettings:{enabled:true, failureThreshold:1, action:"restart-and-notify"},
    onLog(){}, onAction(){}, notify(){notifications++}, discordUdp:async()=>busy,
    loadTargets:()=>({}), healthCheck:{check:async()=>({failed:1,total:1})},
    processManager:{revision:1, getStatus:async()=>({state:"running",profileId:"auto"}),start:async()=>{restarts++}}
  });
  try {
    await reaction.checkNow();
    assert.equal(restarts,0);
    assert.equal(notifications,1);
    busy=false;
    reaction.lastActionAt=null;
    await reaction.checkNow();
    assert.equal(restarts,1);
  } finally { reaction.stop(); }
});

test("all built-in profiles keep media out of the driver queue and preserve discovery", async t => {
  const options = sandbox(t);
  fs.cpSync(path.join(__dirname, "../resources/config"),path.join(options.projectRoot,"config"),{recursive:true});
  const store = new ProfileStore(options);
  const pm = Object.create(ProcessManager.prototype);
  pm.projectRoot=options.projectRoot;
  for (const {id} of await store.list()) {
    const plan = await store.resolve(id);
    const baseline = [...plan.args];
    const args = pm.buildArgs(plan.args);
    assert.deepEqual(plan.args,baseline);
    assert.equal(args.filter(a=>a.startsWith("--wf-raw-filter=")).length,1,id);
    assert.match(args[0],/outbound and .*udp\.DstPort.*inbound and .*udp\.SrcPort/);
    const start=args.indexOf("--name=Discord Voice");
    const voice=args.slice(start,args.indexOf("--new",start)===-1?undefined:args.indexOf("--new",start));
    assert(start>0 && voice.some(a=>a.includes("discord_ip_discovery")),id);
    if (id!=="lab") assert(voice.indexOf("--out-range=-n4")>0 &&
      voice.indexOf("--out-range=-n4") < voice.findIndex(a=>a.startsWith("--payload=")),id);
    pm.getDisabledCategories=()=>["discord"];
    const off=pm.buildArgs(plan.args);
    assert(!off.includes("--name=Discord Voice") && off.includes(args[0]),id);
    pm.getDisabledCategories=null;
  }
});

test("profile editor gets original base order and names, reloads same-size changes and never shares mutable arrays", async t => {
  const options = sandbox(t);
  const config = path.join(options.projectRoot, "config");
  fs.cpSync(path.join(__dirname, "../resources/config"), config, {recursive:true});
  const file = path.join(config, "presets.json");
  const presets = JSON.parse(fs.readFileSync(file, "utf8"));
  presets.presets[0].name = "Alpha";
  fs.writeFileSync(file, JSON.stringify(presets));
  const stat = fs.statSync(file);
  const store = new ProfileStore(options);
  const original = await store.list();
  const editor = await store.list("editor");
  assert.deepEqual(editor.profiles, original);
  assert.deepEqual(editor.presets, presets.presets.map(({id,name,profiles}) => ({id,name,profiles:profiles.map(({name})=>({name}))})));
  editor.profiles[0].enabledProfiles.length = 0;
  editor.presets[0].profiles[0].name = "changed";
  assert.deepEqual(await store.list(), original);
  presets.presets[0].name = "Bravo";
  fs.writeFileSync(file, JSON.stringify(presets));
  fs.utimesSync(file, stat.atime, stat.mtime);
  assert.equal((await store.list("editor")).presets[0].name, "Bravo");
  fs.writeFileSync(file, "{}");
  await assert.rejects(store.list());
});

test("unchanged lists still honor category changes, replacements and engine restarts", async t => {
  let disabled=false, running=false;
  const watcher = new AutoBypass({...sandbox(t), filterHosts: hosts=>disabled ? hosts.filter(h=>h!=="a.example") : hosts,
    processManager:{currentStatus:()=>({state:running?"running":"stopped"})}});
  const file=watcher.filePath;
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,"a.example\nb.example\n");
  const stat=fs.statSync(file);
  await watcher.tick();
  await watcher.tick();
  assert.deepEqual(watcher.getState().queued,[]);
  disabled=true;
  await watcher.tick();
  assert.deepEqual(watcher.getState().known,["b.example"]);
  disabled=false;
  await watcher.tick();
  assert.deepEqual(watcher.getState().queued,["a.example"]);
  fs.writeFileSync(file,"a.example\nc.example\n");
  fs.utimesSync(file,stat.atime,stat.mtime);
  await watcher.tick();
  assert.deepEqual(watcher.getState().queued,["a.example","c.example"]);
  fs.unlinkSync(file);
  await watcher.tick();
  fs.writeFileSync(file,"a.example\nc.example\n");
  running=true;
  const visited=[];
  watcher.handleHost=async host=>{visited.push(host)};
  await watcher.tick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(visited,["a.example","c.example"]);
  running=false;
  await watcher.tick();
  running=true;
  await watcher.tick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(visited,["a.example","c.example","a.example","c.example"]);
});

test("concurrent profile copies and list additions retain both writes", async t => {
  const options = sandbox(t);
  fs.cpSync(path.join(__dirname, "../resources/config"), path.join(options.projectRoot, "config"), {recursive: true});
  const profiles = new ProfileStore(options);
  const lists = new ListManager(options);
  const writes = await Promise.allSettled(["first", "second"].flatMap(name => [
    profiles.clone("auto", name), lists.add("main", `${name}.example`)
  ]));
  assert.deepEqual(writes.filter(w => w.status === "rejected"), []);
  assert.deepEqual((await profiles.list()).filter(p => !p.builtin).map(p => p.name), ["first", "second"]);
  assert.equal((await lists.read("main")).info.userEntries, 2);
});

test("saving a copy cannot overwrite an unreadable profile file", async t => {
  const options = sandbox(t);
  fs.cpSync(path.join(__dirname, "../resources/config"), path.join(options.projectRoot, "config"), {recursive: true});
  const profiles = new ProfileStore(options);
  fs.writeFileSync(profiles.filePath, "{broken");
  await assert.rejects(profiles.clone("auto", "copy"));
  assert.equal(fs.readFileSync(profiles.filePath, "utf8"), "{broken");
});

test("invalid replacements and malformed IPv6 networks cannot erase lists", async t => {
  const lists = new ListManager(sandbox(t));
  await lists.saveUser("ipset-exclude", "2001:db8::/32");
  await assert.rejects(lists.add("ipset-exclude", "2001:db8::/129\nabcd:::1", {clear: true}));
  assert.match((await lists.read("ipset-exclude")).userText, /2001:db8::\/32/);
  assert.equal((await lists.saveUser("ipset-exclude", "")).restartRequired, true);
});

test("snapshot metadata must match its directory and contain only restorable files", async t => {
  const options = sandbox(t);
  const snapshots = new SnapshotManager(options);
  fs.writeFileSync(path.join(options.projectRoot, "core/settings.json"), "{}");
  const meta = await snapshots.create("test");
  const file = path.join(snapshots.snapshotsDir, meta.id, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const change of [{id: "wrong"}, {files: [{path: "core/router.json", bytes: 0}]}]) {
    fs.writeFileSync(file, JSON.stringify({...manifest, ...change}));
    assert.deepEqual(await snapshots.list(), []);
    await assert.rejects(snapshots.apply(meta.id));
  }
});

test("a truncated snapshot is detected before any live file is replaced", async t => {
  const options = sandbox(t);
  const snapshots = new SnapshotManager(options);
  const settings = path.join(options.projectRoot, "core/settings.json");
  fs.writeFileSync(settings, "{}");
  fs.writeFileSync(path.join(options.projectRoot, "core/profiles.json"), '{"profiles":[]}');
  const meta = await snapshots.create("test");
  fs.writeFileSync(settings, '{"quiet":true}');
  fs.writeFileSync(path.join(snapshots.snapshotsDir, meta.id, "files/core/profiles.json"), "");
  await assert.rejects(snapshots.apply(meta.id));
  assert.equal(fs.readFileSync(settings, "utf8"), '{"quiet":true}');
});

function fakeEngine(t, extra = {}) {
  class TestManager extends ProcessManager {
    async refreshDriver() {}
    async findEnginePids() { return []; }
    async stopWinDivertService() {}
    async killPid() { assert.fail("unexpected taskkill"); }
  }
  const options = sandbox(t);
  const manager = new TestManager({...options, onStatus() {},
    profiles: {resolve: async id => ({profile: {id, name: id}, preset: {id, name: id}, args: []})},
    ...extra
  });
  fs.mkdirSync(manager.binDir, {recursive: true});
  fs.writeFileSync(manager.executable, "");
  return manager;
}

test("shutdown during preparation prevents delayed spawn and competing starts", async t => {
  const cp = require("node:child_process");
  t.mock.method(cp, "spawn", () => assert.fail("unexpected engine launch"));
  let ready, cleaned = 0;
  const entered = new Promise(resolve => { ready = resolve; });
  const pm = fakeEngine(t, {
    onBeforeStart: signal => new Promise(resolve => {
      signal.addEventListener("abort", resolve, {once: true});
      ready();
    }), onAfterStop: () => { cleaned++; }
  });
  const launch = pm.start("first");
  await entered;
  assert.equal(pm.currentStatus().state, "starting");
  await assert.rejects(pm.start("second"));
  await Promise.all([launch, pm.shutdown(), pm.stop()]);
  assert.equal(pm.currentStatus().state, "stopped");
  assert.equal(cleaned, 1);
  await assert.rejects(pm.start("late"));
});

test("failed spawn emits no running state and leaves no process handle", async t => {
  const events = [];
  let cleaned = 0;
  const pm = fakeEngine(t, {onStatus: s => events.push(s.state), onAfterStop: () => { cleaned++; }});
  t.mock.method(require("node:child_process"), "spawn", () => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit("error", Error("cannot launch")));
    return child;
  });
  assert.equal((await pm.start("first")).state, "error");
  assert.equal(pm.hasProcess(), false);
  assert.ok(!events.includes("running"));
  assert.equal(cleaned, 1);
});

test("old process events and unterminated log lines cannot corrupt the new session", async t => {
  const pm = fakeEngine(t);
  const children = [];
  t.mock.method(require("node:child_process"), "spawn", () => {
    const child = Object.assign(new EventEmitter(), {pid: children.length + 1, exitCode: null});
    child.kill = () => { child.exitCode = 0; child.emit("exit", 0); };
    children.push(child);
    queueMicrotask(() => child.emit("spawn"));
    return child;
  });
  await pm.start("first");
  await pm.start("second");
  children[0].emit("exit", 1);
  assert.equal(pm.currentStatus().state, "running");
  assert.equal(pm.currentStatus().profileId, "second");
  assert.ok(pm.consumeLines("x".repeat(100000), "stdout", "info").length <= 8192);
  await pm.shutdown();
});

test("an explicit stop during comparison cannot resurrect the initial profile", async () => {
  const starts = [];
  const tester = comparison({
    getStatus: async () => ({state: "running", profileId: "old"}),
    start: async id => {
      starts.push(id);
      tester.cancel({stopEngine: true});
      return {state: "running", profileId: id};
    }
  });
  assert.equal((await tester.run()).cancelled, true);
  assert.deepEqual(starts, ["p"]);
});

test("DoH cancellation skips outstanding batches and leaves user entries unchanged", async t => {
  const {dns, hostsPath} = dnsFixture(t);
  fs.writeFileSync(hostsPath, "# user");
  let calls = 0, cleanup;
  dns.domains = Array.from({length: 80}, (_, i) => `${i}.example`);
  dns.resolveDoh = async () => {
    calls++;
    cleanup ??= dns.restore();
    return ["192.0.2.1"];
  };
  await dns.apply();
  await cleanup;
  assert.ok(calls > 0 && calls <= 12);
  assert.equal(fs.readFileSync(hostsPath, "utf8"), "# user");
  assert.equal(dns.isApplied(), false);
});

test("DNS trials confirm the tested IP and undo a failed or cancelled change",async t=>{
  const {dns,hostsPath}=dnsFixture(t);
  fs.writeFileSync(hostsPath,"# local settings\r\n");
  await dns.apply();
  const before=fs.readFileSync(hostsPath,"utf8");
  const host="video.example", ip="192.0.2.34";
  dns.resolveDoh=async()=>["192.0.2.77"];
  let observed;
  assert.equal(await dns.tryDynamicDomain(host,ip,async()=>{
    observed=fs.readFileSync(hostsPath,"utf8");
    return false;
  },()=>true),false);
  assert(observed.includes(`${ip} ${host}`));
  assert(!observed.includes("192.0.2.77"));
  assert.deepEqual(dns.getDynamicDomains(),[]);
  assert(!fs.existsSync(dns.dynamicPath));
  assert.equal(fs.readFileSync(hostsPath,"utf8"),before);
  let cleanup;
  assert.equal(await dns.tryDynamicDomain(host,ip,async()=>{
    cleanup=dns.restore();
    return true;
  },()=>true),false);
  await cleanup;
  assert.equal(fs.readFileSync(hostsPath,"utf8"),"# local settings\r\n");
  assert(!fs.existsSync(dns.dynamicPath));
  assert.equal(await dns.tryDynamicDomain(host,ip,async()=>true,()=>true),true);
  assert.deepEqual(JSON.parse(fs.readFileSync(dns.dynamicPath)).domains,[host]);
  assert.equal(dns.getHostAddress(host),ip);
  await dns.restore();
  assert.equal(fs.readFileSync(hostsPath,"utf8"),"# local settings\r\n");
});

test("PAC is never installed without a readable and durable previous value", t => {
  const proxy = new TikTokBypass(sandbox(t));
  proxy.pacUrl = () => "http://127.0.0.1:12345/tiktok.pac";
  proxy.queryAutoConfigUrlSync = () => undefined;
  proxy.setAutoConfigUrlSync = () => assert.fail("unexpected registry write");
  assert.equal(proxy.applySystemProxySync(), false);
  proxy.queryAutoConfigUrlSync = () => "https://proxy.example/office.pac";
  proxy.savePersisted = () => false;
  assert.equal(proxy.applySystemProxySync(), false);
});

test("concurrent Telegram reads share one secret and setup keeps a newly chosen port", async t => {
  const tg = new TgWsProxyManager(sandbox(t));
  const all = await Promise.all(Array.from({length: 12}, () => tg.load()));
  assert.equal(new Set(all.map(s => s.secret)).size, 1);
  tg.settings.port = 4000;
  tg.settings.enabled = false;
  await tg.ensureSetup();
  assert.equal(JSON.parse(fs.readFileSync(tg.configPath)).port, 4000);
  await tg.persistSettings();
  assert.equal(JSON.parse(fs.readFileSync(tg.settingsPath)).enabled, false);
  await assert.rejects(tg.chooseFreePort(65536));
});

test("manual checks handle local HTTP and classify IPv6 addresses without invoking ping", async t => {
  const http = require("node:http");
  const server = http.createServer((_req, res) => res.writeHead(204).end());
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const checker = new HealthCheck();
  checker.ping = async host => ({status: "ok", host});
  const response = await checker.checkSite(`http://127.0.0.1:${server.address().port}/test`);
  assert.equal(response.httpStatus, 204);
  assert.equal((await checker.checkSite("2001:db8::1")).kind, "ping");
  await assert.rejects(checker.checkSite("bad host"));
});

test("log batches require a main-frame subscription and stop on clear, unsubscribe and navigation", t => {
  const feed=new LogFeed(), contents=new EventEmitter(), messages=[];
  contents.ipc=new EventEmitter();
  contents.mainFrame={};
  contents.isDestroyed=()=>false;
  contents.send=(name,rows)=>{assert.equal(name,"logs:entry-event");messages.push(rows)};
  feed.attach(contents);
  const watch=(enabled,frame=contents.mainFrame)=>contents.ipc.emit("logs:watch",{senderFrame:frame},enabled);
  t.mock.timers.enable({apis:["setTimeout"]});
  watch(true,{});
  feed.push({id:0});
  t.mock.timers.tick(100);
  assert.equal(messages.length,0);
  watch(true);
  for(let id=1; id<=300; id++)feed.push({id});
  t.mock.timers.tick(80);
  assert.deepEqual(messages.map(x=>x.length),[128,128,44]);
  assert.deepEqual(messages.flat().map(x=>x.id),Array.from({length:300},(_,i)=>i+1));
  feed.push({id:301});
  feed.reset();
  t.mock.timers.tick(100);
  feed.push({id:302});
  watch(false);
  t.mock.timers.tick(100);
  for (const event of ["did-navigate","render-process-gone","destroyed"]) {
    watch(true);
    feed.push({id:303});
    contents.emit(event);
    feed.push({id:304});
    t.mock.timers.tick(100);
  }
  assert.equal(messages.length,3);
  assert.equal(feed.timer,undefined);
  assert.equal(feed.pending.length,0);
});

test("large history keeps the last 4320 valid points and round-trips the same JSON, including Unicode", async t => {
  const history=new HealthHistory({...sandbox(t),onLog:assert.fail});
  const category={name:"Проверка 🌐", passed:1,total:1,latencyMs:7};
  const rows=Array.from({length:4330},(_,i)=>({
    at:new Date(i*1000).toISOString(),source:"auto",engineRunning:true,profileName:`Тест ${i}`,total:1,
    passed:1,avgLatencyMs:i,categories:[category],
  }));
  const selected=rows.slice(-4320);
  rows.splice(2000,0,null,false,{});
  fs.writeFileSync(history.filePath,JSON.stringify(rows));
  await history.load();
  assert.deepEqual(history.list(),selected);
  await history.persist();
  const saved=fs.readFileSync(history.filePath,"utf8");
  assert.equal(saved,JSON.stringify(selected));
  assert.deepEqual(history.list("dashboard").recent,selected.slice(-72));
  const imported=selected.map(p=>({...p,other:[{ok:1},{at:"extra"}]}));
  fs.writeFileSync(history.filePath,JSON.stringify(imported));
  await history.load();
  assert.deepEqual(history.list(),selected);
  fs.writeFileSync(history.filePath,JSON.stringify(selected,null,2));
  await history.load();
  assert.deepEqual(history.list(),selected);
  fs.writeFileSync(history.filePath,saved.slice(0,-12)+"]");
  await history.load();
  assert.deepEqual(history.list(),[]);
});

test("history keeps per-service latency and stays empty after clearing a pending check", async t => {
  let finish;
  const options = {...sandbox(t), onPoint() {}, getContext: () => ({engineRunning: true, profileName: "p"}),
    runCheck: () => new Promise(resolve => { finish = resolve; })};
  const history = new HealthHistory(options);
  const report = {finishedAt: new Date().toISOString(), total: 2, passed: 2,
    results: [10, 30].map(latencyMs => ({status: "ok", category: "sample", latencyMs}))};
  history.record(report, "manual");
  await history.writeChain;
  const loaded = new HealthHistory(options);
  await loaded.load();
  assert.equal(loaded.list()[0].categories[0].latencyMs, 20);
  const pending = history.tick();
  await history.clear();
  finish(report);
  await pending;
  assert.deepEqual(history.list(), []);
});

test("disabled domains are not queued or checked from a previously filled queue", async t => {
  const bypass = new AutoBypass({...sandbox(t), filterHosts: hosts => hosts.filter(h => h !== "off.example"),
    processManager: {currentStatus: () => ({state: "running"})}});
  bypass.readHosts = async () => ["off.example"];
  let probes = 0;
  bypass.handleHost = async () => { probes++; };
  await bypass.tick();
  bypass.queue.push("off.example");
  await bypass.processQueue();
  assert.equal(probes, 0);
  assert.deepEqual(bypass.queue, []);
});

test("Auto isolates voice, HTTPS and video; manual presets and clones stay untouched", async t => {
  const options = sandbox(t);
  fs.cpSync(path.join(__dirname, "../resources/config"), path.join(options.projectRoot,"config"), {recursive:true});
  const store = new ProfileStore(options);
  const baseline = await store.resolve("auto");
  const names = baseline.preset.profiles.map(p => p.name);
  assert(names.indexOf("Discord Voice") < names.indexOf("Auto QUIC"));
  assert(names.indexOf("Auto HTTPS googlevideo") < names.indexOf("Youtube"));
  assert(names.includes("GameFilter UDP"));
  const find = (plan, name) => plan.preset.profiles.find(row => row.name === name).args;
  assert(find(baseline, "Discord Voice").includes("--filter-l7=discord,stun"));
  assert(find(baseline, "Auto HTTPS discord").some(a => a.includes("discord.gg") && !a.includes("youtube.com")));
  assert(find(baseline, "Auto HTTPS youtube").every(a => !a.includes("googlevideo.com")));
  assert.equal(scopeFor("rr1.googlevideo.com","youtube"),"googlevideo");
  assert.equal(scopeFor("notgooglevideo.com","youtube"),"youtube");
  const choices = new Map([["discord","origin"],["youtube","stealth-2"],["site:local.example","vector"]]);
  const mixed = await store.resolve("auto",{choices});
  assert.equal(mixed.labels.discord,"Origin");
  assert.equal(mixed.labels.youtube,"Stealth II");
  assert(!JSON.stringify(mixed.labels).includes("local.example"));
  assert(!mixed.args.join(" ").includes("local.example"));
  assert.deepEqual(mixed.siteHosts,["local.example"]);
  const lists=path.join(options.projectRoot,"runtime/lists");
  fs.mkdirSync(lists,{recursive:true});
  const {writeSiteLists}=service("adaptiveRules");
  const cleanup=writeSiteLists(options.projectRoot,mixed.siteHosts);
  assert.equal(fs.readFileSync(path.join(lists,"list-pz-site-0-active.txt"),"utf8"),"^local.example\n");
  cleanup();
  assert.deepEqual(fs.readdirSync(lists),[]);
  assert.throws(()=>writeSiteLists(options.projectRoot,["x.example\nextra.example"]));
  assert.deepEqual(find(baseline, "Discord Voice"),find(mixed, "Discord Voice"));
  assert.deepEqual(find(baseline, "Auto HTTPS googlevideo"),find(mixed, "Auto HTTPS googlevideo"));
  assert.deepEqual(find(baseline, "GameFilter UDP"),find(mixed, "GameFilter UDP"));
  assert.equal(mixed.args.filter(a => a.startsWith("--blob=zero4:")).length,1);
  assert(find(mixed, "Auto HTTPS discord").includes("--import=h"));
  assert.deepEqual(await store.resolve("vector",{choices}),await store.resolve("vector"));
  const clone = await store.clone("auto","Test");
  assert(!(await store.resolve(clone.id,{choices})).args.some(a => a.startsWith("--name=Auto HTTPS")));
  const off = await store.resolve("auto",{choices,disabled:["discord","youtube"]});
  assert.deepEqual(off.labels,{});
  assert(!off.args.some(arg => arg.startsWith("--name=Discord")));
  assert(find(off,"Disabled udp").some(arg => arg.includes("discord.media") && arg.includes("googlevideo.com")));
  assert.equal(find(off,"Disabled tcp").some(arg => arg.includes("lua-desync")),false);
  await assert.rejects(store.resolve("auto",{choices,disabled:["discord"],trial:"discord"}));
  assert.deepEqual((await store.resolve("auto")).args,baseline.args);
});

test("all configured HTTPS targets are mapped; only supported donor actions enter Auto", async () => {
  const root=path.join(__dirname,"../resources");
  const {loadServiceDomainMap,matchesAnyRoot}=service("serviceRouting");
  const map=loadServiceDomainMap(root);
  for(const item of require("../resources/config/targets.json").targets.filter(t=>t.kind==="https"))
    assert(matchesAnyRoot(new URL(item.url).hostname,map.get(item.category)),item.key);
  const store = new ProfileStore({projectRoot:root});
  for(const {id} of (await store.list()).filter(p=>p.builtin&&compatible(p.id))){
    const choices=new Map(["discord","googlevideo","youtube","cloudflare"].map(scope=>[scope,id]));
    const plan=await store.resolve("auto",{choices});
    assert.equal(Object.keys(plan.labels).length,4);
    for (const row of plan.preset.profiles.filter(p=>p.name.startsWith("Auto HTTPS"))){
      assert(row.args.includes("--filter-tcp=443"));
      assert.equal(row.args.filter(arg=>arg.startsWith("--hostlist-domains=")).length,1);
      assert(!row.args.some(arg=>/^--(?:filter-udp|applist|wf-|hostlist-auto|lua-init)/.test(arg)));
      if (row.args.some(arg=>arg.includes("zero4"))) assert(plan.args.includes("--blob=zero4:0x00000000"));
    }
  }
});

test("Auto compares distinct HTTPS actions even if several high-scoring profiles share the same ones",async t=>{
  const {watcher,deps}=adaptiveFixture(t);
  deps.profiles=new ProfileStore({projectRoot:path.join(__dirname,"../resources")});
  deps.getRankedProfileIds=()=>["nova","helix","lite-prime","nimbus","lab","lite","origin"];
  const rows=await watcher.pickCandidates("auto","youtube","youtube");
  assert.deepEqual(rows.map(row=>row.id),["helix","nimbus","origin"]);
  const signatures=deps.profiles.ruleSignatures("youtube");
  assert.equal(new Set(["auto",...rows.map(row=>row.id)].map(id=>signatures.get(id))).size,4);
});

test("the real profile store and manager apply per-service choices and clean up learned lists",async t=>{
  const pm=fakeEngine(t);
  const dir=pm.projectRoot;
  for(const name of ["config","runtime/lists"])
    fs.cpSync(path.join(__dirname,"../resources",name),path.join(dir,name),{recursive:true});
  pm.profiles=new ProfileStore({projectRoot:dir});
  pm.prepare=()=>{service("serviceRouting").writeActiveLists(dir,[]);return []};
  pm.getAutoRules=()=>new Map([["discord","origin"],["site:test.example","vector"]]);
  const commands=[];
  t.mock.method(require("node:child_process"),"spawn",(_,args)=>{
    commands.push(args);
    const child=Object.assign(new EventEmitter(),{pid:commands.length,exitCode:null});
    child.kill=()=>{child.exitCode=0;child.emit("exit",0)};
    queueMicrotask(()=>child.emit("spawn"));
    return child;
  });
  const list=path.join(dir,"runtime/lists/list-pz-site-0-active.txt");
  assert.equal((await pm.start("auto")).autoRules.discord,"Origin");
  assert(fs.existsSync(list));
  assert(!commands[0].join(" ").includes("test.example"));
  const before=pm.revision;
  const run=pm.start("auto",{scope:"discord",choices:new Map([["discord","vector"]])});
  assert.equal(pm.revision,before+1);
  assert.equal((await run).autoRules.discord,"Vector");
  assert(!fs.existsSync(list));
  assert.equal((await pm.start("auto")).autoRules.discord,"Origin");
  await pm.stop();
  assert(!fs.existsSync(list));
  assert.equal(pm.currentStatus().autoRules,undefined);
  assert.equal(commands.length,3);
});

function adaptiveFixture(t) {
  const options = sandbox(t);
  const ids = ["auto","origin","vector","stealth-3","stealth-2","nimbus","cascade","lab"];
  const targets = [
    ["DiscordGateway","discord","gateway.discord.gg"], ["DiscordCDN","discord","cdn.discordapp.com"],
    ["YouTubeWeb","youtube","www.youtube.com"], ["YouTubeVideoRedirect","youtube","redirector.googlevideo.com"],
    ["GoogleMain","google","www.google.com"]
  ].map(([key,category,host])=>({key,category,url:`https://${host}`,kind:"https"}));
  const initial = {state:"running", profileId:"auto", startedAt:new Date(100).toISOString()};
  const state = {active:initial, calls:[], probes:[], current:new Map(), paused:false, held:false, blocked:[]};
  const pm = {
    revision:1, currentStatus:()=>state.active, setHoldCleanup:v=>state.held=v, emitStatus(){},
    start:async (id, trial)=>{
      assert.equal(id,"auto");
      pm.revision++;
      state.calls.push(trial?.choices.get(trial.scope) ?? "restore");
      state.current=trial?.choices ?? watcher.activeRules();
      state.active=state.launch?.(trial) ?? initial;
      return state.active;
    }
  };
  const deps = {...options, processManager:pm, paused:()=>state.paused,
    loadTargets:()=>({targets:targets.filter(row=>!state.blocked.includes(row.category))}),
    profiles:{list:async()=>ids.map(id=>({id,builtin:true,name:id}))},
    options:{deferWhileGaming:false, startDelayMs:0, settleMs:0, confirmMs:0},
    getRankedProfileIds:()=>["origin","vector","nimbus"],
    categoryForHost:host=>targets.find(row=>new URL(row.url).hostname===host)?.category,
    tcpReachable:async()=>({reachable:true,ips:["192.0.2.1"],open:["192.0.2.1"]}),
    healthCheck:{checkSite:async(host,timeout,options)=>{
      state.probes.push(host);
      assert.equal(options.fresh,true);
      return {status:state.respond(host)?"ok":"timeout"};
    }},
    onProfileSelected:()=>assert.fail("Auto must not save a global donor preset")
  };
  const watcher=new AutoBypass(deps);
  state.respond=host=>host!=="gateway.discord.gg" || state.current.has("discord");
  const report = (...failed)=>({startedAt:new Date().toISOString(),
    results:targets.map(row=>({...row,status:failed.includes(row.key)?"timeout":"ok"}))});
  t.after(async()=>{watcher.stop();await watcher.pendingSave});
  return {watcher,state,pm,report,deps};
}

test("a UDP socket opened by Discord while checking controls defers tuning before any restart",async t=>{
  const {watcher,state,report,deps}=adaptiveFixture(t);
  deps.discordUdp=async()=>state.probes.length>1;
  watcher.observeReport(report("DiscordGateway"));
  await watcher.processQueue();
  assert.deepEqual(state.calls,[]);
  assert.equal(watcher.retryHosts.has("gateway.discord.gg"),true);
  assert.equal(watcher.autoTuneCount,0);
  assert(!state.held && !watcher.isTuning());
});

test("a failed gateway check outside list-auto selects a rule twice verified without losing video",async t=>{
  const {watcher,state,report,deps}=adaptiveFixture(t);
  state.respond=host=>{
    const rule=state.current.get("discord");
    if(host==="gateway.discord.gg")return !!rule;
    if(host==="redirector.googlevideo.com")return rule!=="origin";
    return true;
  };
  watcher.observeReport(report("DiscordGateway","DiscordCDN"));
  assert.equal(watcher.pendingChecks.size,1);
  await watcher.processQueue();
  assert.deepEqual(state.calls,["origin","vector"]);
  assert.equal(watcher.activeRules().get("discord"),"vector");
  assert.equal(state.probes.filter(host=>host==="gateway.discord.gg").length,6);
  assert(!state.held && !watcher.isTuning());
  await watcher.pendingSave;
  const reloaded=new AutoBypass(deps);
  await reloaded.loadState();
  assert.equal(reloaded.activeRules().get("discord"),"vector");
  state.respond=host=>host!=="redirector.googlevideo.com" || state.current.has("googlevideo");
  watcher.observeReport(report("YouTubeVideoRedirect"));
  await watcher.processQueue();
  assert.deepEqual(Object.fromEntries(state.current),{discord:"vector",googlevideo:"origin"});
  assert.equal(state.active.profileId,"auto");
  await watcher.pendingSave;
});

test("unsuccessful checks restore Auto, avoid rapid retries and rotate donors",async t=>{
  const {watcher,state,report}=adaptiveFixture(t);
  state.respond=host=>host!=="gateway.discord.gg";
  watcher.observeReport(report("DiscordGateway"));
  await watcher.processQueue();
  assert.deepEqual(state.calls,["origin","vector","nimbus","restore"]);
  assert.equal(watcher.activeRules().size,0);
  assert.equal(watcher.getState().outcomes["gateway.discord.gg"].failed,true);
  watcher.observeReport(report("DiscordGateway"));
  assert.equal(watcher.pendingChecks.size,0);
  const next=await watcher.pickCandidates("stealth-3","discord","discord");
  assert(next.every(p=>!state.calls.includes(p.id)));
  await watcher.pendingSave;
});

test("an explicit stop or same-profile restart during a rule check wins over rollback",async t=>{
  for(const next of ["stopped","running"]){
    const {watcher,state,report,pm}=adaptiveFixture(t);
    state.respond=host=>{
      if (state.calls.length) {pm.revision++;state.active={state:next,profileId:"auto"}}
      return host!=="gateway.discord.gg";
    };
    watcher.observeReport(report("DiscordGateway"));
    await watcher.processQueue();
    assert.deepEqual(state.calls,["origin"]);
    assert(!state.held && !watcher.isTuning() && !watcher.activeRules().size);
  }
});

test("paused trials roll back only after resuming; engine errors restore immediately",async t=>{
  for (const error of [false,true]) {
    const {watcher,state,report}=adaptiveFixture(t);
    state.launch=trial=>{
      if (!trial) return;
      if(error)return {state:"error",profileId:"auto"};
      state.paused=true;
    };
    watcher.observeReport(report("DiscordGateway"));
    await watcher.processQueue();
    if(!error){
      await watcher.tick();
      assert.deepEqual(state.calls,["origin"]);
      state.paused=false;
      await watcher.tick();
    }
    assert.deepEqual(state.calls,["origin","restore"]);
    assert(!watcher.activeRules().size && !state.held);
  }
});

test("transient, disabled, stale, offline and manually selected checks never switch rules",async t=>{
  const {watcher,state,report}=adaptiveFixture(t);
  const failed=report("DiscordGateway");
  watcher.observeReport({...failed,startedAt:new Date(0).toISOString()});
  state.paused=true;
  watcher.observeReport(failed);
  state.paused=false;
  state.blocked=["discord"];
  watcher.observeReport(failed);
  state.blocked=[];
  watcher.observeReport(report(...failed.results.map(row=>row.key)));
  state.active={state:"running",profileId:"origin"};
  watcher.observeReport(failed);
  assert.equal(watcher.pendingChecks.size,0);
  state.active={state:"running",profileId:"auto"};
  state.respond=()=>true;
  watcher.observeReport(failed);
  await watcher.processQueue();
  assert.equal(state.probes.length,1);
  assert.deepEqual(state.calls,[]);
  await watcher.pendingSave;
});

test("reported outages rotate between services and survive a temporary engine restart",async t=>{
  const {watcher,state,report}=adaptiveFixture(t);
  const outage=report("DiscordGateway","YouTubeWeb","YouTubeVideoRedirect");
  state.respond=()=>true;
  watcher.observeReport(outage);
  assert.deepEqual([...watcher.pendingChecks.keys()],["discord","youtube"]);
  watcher.tuning=true;
  const original=state.active;
  state.active={state:"stopping"};
  await watcher.tick();
  state.active=original;
  watcher.tuning=false;
  assert.equal(watcher.pendingChecks.size,2);
  await watcher.processQueue();
  watcher.observeReport(outage);
  assert.equal([...watcher.pendingChecks.keys()][0],"googlevideo");
  await watcher.pendingSave;
});

test("a game, an excluded host and the hourly limit prevent disruptive changes",async t=>{
  const {watcher,state,report,deps}=adaptiveFixture(t);
  const fail=()=>watcher.observeReport(report("DiscordGateway"));
  const lists=path.dirname(watcher.filePath);
  fs.mkdirSync(lists,{recursive:true});
  const excluded=path.join(lists,"list-exclude-user.txt");
  fs.writeFileSync(excluded,"# user\ndiscord.gg\n");
  let attempts=0;
  watcher.tryDnsFix=async()=>{attempts++;return null};
  fail();
  await watcher.processQueue();
  assert.equal(attempts,0);
  fs.writeFileSync(excluded,"^discord.gg\n");
  assert.equal(await watcher.excluded("gateway.discord.gg"),false);
  watcher.options.deferWhileGaming=true;
  watcher.detectGamingOrStreaming=async()=>"FortniteClient-Win64-Shipping.exe";
  fail();
  await watcher.processQueue();
  assert.equal(watcher.retryTimers.size,1);
  assert.equal(attempts,0);
  assert.deepEqual(state.calls,[]);
  watcher.stop();
  assert.equal(watcher.retryTimers.size,0);
  const next=new AutoBypass(deps);
  next.autoTuneCount=next.options.maxAutoTunePerSession;
  next.observeReport(report("DiscordGateway"));
  await next.processQueue();
  assert.deepEqual(state.calls,[]);
  next.stop();
});

test("Auto expires old rules during long sessions and preserves the ten working choices at capacity",async t=>{
  const {watcher,state,report}=adaptiveFixture(t);
  for(let i=0;i<10;i++)watcher.rules.set(`site:${i}.example`,{profileId:"vector",at:new Date().toISOString()});
  watcher.observeReport(report("DiscordGateway"));
  await watcher.processQueue();
  assert.deepEqual(state.calls,[]);
  watcher.rules.get("site:1.example").at=new Date(Date.now()-RULE_TTL-10).toISOString();
  watcher.observeReport(report("DiscordGateway"));
  await watcher.processQueue();
  assert.equal(watcher.activeRules().size,10);
  assert.equal(watcher.activeRules().get("discord"),"origin");
  assert(!watcher.activeRules().has("site:1.example"));
  await watcher.pendingSave;
});

test("unverified DNS answers and expired or invalid rule entries are not applied",async t=>{
  const {watcher,deps,state}=adaptiveFixture(t);
  const old=new Date(Date.now()-RULE_TTL-10).toISOString();
  const at=new Date().toISOString();
  fs.writeFileSync(watcher.stateFilePath,JSON.stringify({rules:{
    discord:{profileId:"vector",at:old},youtube:{profileId:"stealth-4",at},
    "site:bad,--new":{profileId:"origin",at}, "site:removed.example":{profileId:"origin",at}
  }}));
  await watcher.loadState();
  assert.equal(watcher.activeRules().size,0);
  let additions=0,probes=0;
  deps.dnsBypass={tryDynamicDomain:async()=>{additions++;return false}};
  watcher.resolveDoh=async()=>["192.0.2.2"];
  watcher.checkIps=async list=>list;
  deps.healthCheck.probeHttps=async(url,ms,options)=>{
    assert.equal(options.address,"192.0.2.2");probes++;return {status:"fail"};
  };
  await watcher.tryDnsFix("gateway.discord.gg",state.active);
  assert.equal(probes,1);
  assert.equal(additions,0);
});

test("profile comparison includes gateway and video, stores per-service evidence, ignores skipped probes",async t=>{
  const targets=require("../resources/config/targets.json").targets;
  const seen=new Set();
  const tester=comparison({
    getStatus:async()=>({state:"stopped"}),start:async id=>({state:"running",profileId:id}),stop:async()=>{}
  },{loadTargets:()=>({targets}),healthCheck:{check:async(config,options)=>{
    assert(options.fresh);
    const results=config.targets.filter(row=>row.key!=="DiscordUpdates").map(row=>{
      seen.add(row.key);
      return {...row,status:"ok"};
    });
    return {results,passed:results.length,failed:0,total:results.length};
  }}});
  const report=await tester.run(undefined,{settleMs:150});
  assert(seen.has("DiscordGateway")&&seen.has("YouTubeVideoRedirect"));
  const options=sandbox(t), store=new StrategyTestStore(options);
  await store.save(report);
  const copy=new StrategyTestStore(options);
  await copy.load();
  const result=copy.latest().results[0];
  assert.deepEqual(result.services.discord,{passed:3,total:3});
  assert.deepEqual(result.services.youtube,{passed:4,total:4});
  result.services.discord.total=0;
  assert.equal(copy.latest().results[0].services.discord.total,3);
  const configured=["a","b"].map(id=>({id,name:id,builtin:true}));
  const points=configured.map(({name},i)=>({engineRunning:true,profileName:name,at:new Date().toISOString(),
    categories:[{name:"discord",passed:i?4:1,total:4},{name:"youtube",passed:i?1:4,total:4}]}));
  assert.equal(rankedFor("discord",null,points,configured)[0],"b");
  assert.equal(rankedFor("youtube",null,points,configured)[0],"a");
});

test("private working sets never mix partial Windows counters with shared pages",()=>{
  const {sample}=service("desktop");
  const metrics=[10,20].map(size=>({type:"GPU",cpu:{percentCPUUsage:0},memory:{workingSetSize:size*1024}}));
  const read=last=>sample("0|0|0|1|Wi-Fi|1500||"+last,null,metrics);
  const result=read("4194304,8388608");
  const {memorySample}=service("desktop");
  const peak=memorySample("4194304,8388608",metrics.map(m=>({...m,memory:{...m.memory,privateBytes:40000}})));
  assert.equal(peak.privateMiB,12);
  assert.equal(peak.memory,30);
  assert.equal(peak.commitMiB,78);
  assert.equal(result.memory,30);
  assert.equal(result.privateMiB,12);
  assert.deepEqual(result.processes.map(p=>p.privateMiB),[4,8]);
  for (const bad of ["","4194304","4,","x,8388608","-1,8388608"]){
    assert.equal(read(bad).privateMiB,undefined);
    assert.equal(read(bad).memory,30);
  }
});

test("process selection requires a matching executable path in the current copy", {skip: process.platform !== "win32"}, async () => {
  const {localPids} = service("localProcesses");
  const exe = path.resolve("Portable A", "helper.exe");
  const tasks = {stdout: '"helper.exe","123"\r\n"helper.exe","456"\r\n'};
  const selected = await localPids(exe, async (command, args, options) => {
    if (command === "tasklist") return tasks;
    assert.equal(options.env.PZ_LOCAL_EXE, exe);
    assert.match(args.at(-1), /Path -eq \$env:PZ_LOCAL_EXE/);
    return {stdout: "456\r\n999\r\n"};
  });
  assert.deepEqual(selected, [456]);
  assert.deepEqual(await localPids(exe, async command => {
    if (command === "tasklist") return tasks;
    throw Error("process path unavailable");
  }), []);
});

test("the fast process check only accepts an explicit absence and falls back when busy", async () => {
  const {Monitor}=service("desktop");
  const monitor=new Monitor("unused");
  let command, answer="0";
  monitor.request=async value=>{command=value;return answer};
  const images=["zaiq-engine.exe","zaiq-engine-stealth.exe"];
  assert.equal(await monitor.imagesAbsent(images),true);
  assert.equal(command,"games:zaiq-engine,zaiq-engine-stealth");
  for(const other of ["1","",null,"error","0,0"]){
    answer=other;
    assert.equal(await monitor.imagesAbsent(images),false);
  }
  monitor.request=()=>assert.fail("no request when busy or invalid");
  assert.equal(await monitor.imagesAbsent(["bad\nname.exe"]),false);
  monitor.queue.push({});
  assert.equal(await monitor.imagesAbsent(images),false);
});

test("a monitor timeout, error or possible match requires path checks for both engine images", async t=>{
  const {findLocalProcesses}=service("localProcesses");
  const {Monitor}=service("desktop");
  const monitor=new Monitor("unused");
  const images=["first.exe","second.exe"], seen=[];
  const lookup=async file=>{seen.push(file);return [13]};
  const find=()=>findLocalProcesses("bin",images,names=>monitor.imagesAbsent(names),lookup);
  monitor.request=async()=>"0";
  assert.deepEqual(await find(),[]);
  assert.deepEqual(seen,[]);
  for(const request of [async()=>"1",async()=>{throw Error("bad hash")},()=>new Promise(()=>{})]){
    monitor.request=request;
    seen.length=0;
    assert.deepEqual(await find(),[13]);
    assert.deepEqual(seen,images.map(name=>path.join("bin",name)));
  }
});

test("an explicit Telegram toggle avoids the extra status query and only looks for its own executable",async t=>{
  const tg=new TgWsProxyManager({...sandbox(t),imagesAbsent:async images=>{
    assert.deepEqual(images,["TgWsProxy.exe"]);
    return true;
  }});
  assert.deepEqual(await tg.findPids(),[]);
  tg.getStatus=()=>assert.fail("unnecessary status query");
  tg.start=async()=>"start";
  tg.stop=async()=>"stop";
  assert.equal(await tg.toggle(true),"start");
  assert.equal(await tg.toggle(false),"stop");
});

test("the dashboard and spawn event never wait for driver diagnostics", async t=>{
  const pm=fakeEngine(t);
  let finish, polls=0;
  pm.refreshDriver=()=>{polls++;return new Promise(resolve=>{finish=resolve})};
  const child=Object.assign(new EventEmitter(),{pid:1,exitCode:null});
  child.kill=()=>{child.exitCode=0;child.emit("exit",0)};
  t.mock.method(require("node:child_process"),"spawn",()=>{
    queueMicrotask(()=>child.emit("spawn"));
    return child;
  });
  assert.equal((await pm.getStatus(false)).state,"stopped");
  assert.equal(polls,0);
  assert.equal((await pm.start("auto")).state,"running");
  assert.equal(polls,1);
  finish();
  const status=pm.getStatus(true);
  assert.equal(polls,2);
  finish();
  assert.equal((await status).state,"running");
  await pm.shutdown();
});

test("a failed profile switch always releases retained DNS settings and temporary files", async t=>{
  const stops=[];
  const pm=fakeEngine(t,{onAfterStop:restarting=>stops.push(restarting)});
  t.mock.method(require("node:child_process"),"spawn",()=>{
    const child=Object.assign(new EventEmitter(),{pid:1,exitCode:null});
    child.kill=()=>{child.exitCode=0;child.emit("exit",0)};
    queueMicrotask(()=>child.emit("spawn"));
    return child;
  });
  await pm.start("original");
  fs.unlinkSync(pm.executable);
  assert.equal((await pm.start("new")).state,"error");
  assert.deepEqual(stops,[true,false]);
  assert.equal(pm.hasProcess(),false);
});

test("starting the selected profile keeps the backup and repairs missing settings",async t=>{
  const {SettingsStore}=service("settingsStore");
  const store=new SettingsStore(sandbox(t));
  await store.load();
  await store.save({presetId:"auto"});
  await store.save({presetId:"vector"});
  await store.save({presetId:"vector"});
  assert.equal(JSON.parse(fs.readFileSync(store.filePath+".last-good")).presetId,"auto");
  fs.unlinkSync(store.filePath);
  await store.save({presetId:"vector"});
  assert.equal(JSON.parse(fs.readFileSync(store.filePath)).presetId,"vector");
});

test("active lists avoid duplicate writes and recognize subdomains without substring matches", t=>{
  const {writeActiveLists}=service("serviceRouting");
  const {projectRoot}=sandbox(t);
  const lists=path.join(projectRoot,"runtime/lists"), config=path.join(projectRoot,"config");
  fs.mkdirSync(lists,{recursive:true});
  fs.mkdirSync(config);
  fs.writeFileSync(path.join(config,"service-domains.json"),JSON.stringify({categories:{off:["site.example"]}}));
  fs.writeFileSync(path.join(lists,"list-main.txt"),"^site.example\ncdn.site.example\nothersite.example\n");
  fs.writeFileSync(path.join(lists,"list-google.txt"),"google.example\n");
  const file=path.join(lists,"list-main-active.txt");
  writeActiveLists(projectRoot,["off"]);
  assert.equal(fs.readFileSync(file,"utf8"),"othersite.example\n");
  fs.utimesSync(file,1000,1000);
  const before=fs.statSync(file).mtimeMs;
  writeActiveLists(projectRoot,["off"]);
  assert.equal(fs.statSync(file).mtimeMs,before);
  fs.writeFileSync(file,"bad\n");
  writeActiveLists(projectRoot,["off"]);
  assert.equal(fs.readFileSync(file,"utf8"),"othersite.example\n");
  writeActiveLists(projectRoot,[]);
  assert.match(fs.readFileSync(file,"utf8"),/cdn\.site\.example/);
});

test("DoH accepts a reachable preferred answer before slow backups and cancels them",async()=>{
  const {createResolver}=service("dohResolver");
  let cancelled=0,queries=0;
  const resolver=createResolver(async (host,provider,ms,signal)=>{
    queries++;
    if(provider.host==="dns.adguard-dns.com")return ["0.0.0.0","127.0.0.1","192.0.2.10","192.0.2.10"];
    return new Promise(resolve=>signal.addEventListener("abort",()=>{cancelled++;resolve([])},{once:true}));
  },async()=>true);
  const result=await resolver("a.example");
  assert.deepEqual(result,["192.0.2.10"]);
  assert.equal(cancelled,2);
  result.length=0;
  assert.deepEqual(await resolver("A.example."),["192.0.2.10"]);
  assert.equal(queries,3);
});

test("provider order survives a slow first answer, TCP failures and cancellation",async()=>{
  const {createResolver}=service("dohResolver");
  const tested=[];
  const resolver=createResolver(async (_,provider)=>{
    if(provider.ip==="94.140.14.14")await new Promise(resolve=>setImmediate(resolve));
    return [provider.ip];
  },async ip=>{tested.push(ip);return ip!=="94.140.14.14"});
  assert.deepEqual(await resolver("cdn.example"),["1.1.1.1"]);
  assert.deepEqual(tested,["94.140.14.14","1.1.1.1"]);
  const stop=new AbortController();
  const slow=createResolver((_,provider,ms,signal)=>new Promise(resolve=>{
    signal.addEventListener("abort",()=>resolve([]),{once:true});
  }));
  const pending=slow("test.example",2500,stop.signal);
  stop.abort();
  await assert.rejects(pending,{name:"AbortError"});
});

test("DNS aliases share TCP probes in the same update, and a cancelled probe never enters the cache",async()=>{
  const {createResolver}=service("dohResolver");
  let probes=0, finish;
  const resolve=createResolver(async()=>["192.0.2.1"],async()=>{
    probes++;
    if(probes===1)return new Promise(done=>{finish=done});
    return true;
  });
  const stop=new AbortController();
  const both=Promise.allSettled(["a.example","b.example"].map(host=>resolve(host,500,stop.signal)));
  await new Promise(done=>setImmediate(done));
  assert.equal(probes,1);
  stop.abort();
  finish(false);
  for(const result of await both)assert.equal(result.reason.name,"AbortError");
  assert.deepEqual(await resolve("a.example"),["192.0.2.1"]);
  assert.equal(probes,2);
});

test("Windows rules and DNS start together, reuse a valid configuration and retry failed cleanup",async t=>{
  const {dns,hostsPath}=dnsFixture(t);
  fs.writeFileSync(hostsPath,"# local\n");
  let reads=0, installs=0, flushes=0, disabled=[];
  dns.removeNrpt=async()=>{if(++reads===1)throw Error("temporary error");return false};
  dns.flushDns=async()=>{flushes++};
  dns.getDisabledCategories=()=>disabled;
  await dns.restore();
  await dns.restore();
  await dns.restore();
  assert.equal(reads,2);
  dns.domains=["a.example"];
  dns.nrptServers=["192.0.2.1"];
  dns.nrptSuffixes=[".example"];
  let finish,started=false;
  dns.applyNrpt=async()=>{installs++;await new Promise(resolve=>{finish=resolve});return true};
  dns.resolveDoh=async()=>{started=true;return ["192.0.2.2"]};
  const pending=dns.apply();
  await new Promise(resolve=>setImmediate(resolve));
  assert(started);
  assert.equal(fs.readFileSync(hostsPath,"utf8"),"# local\n");
  finish();
  await pending;
  assert(dns.canRefreshInPlace());
  await dns.apply();
  assert.equal(installs,1);
  assert.equal(flushes,1);
  disabled=["discord"];
  assert(!dns.canRefreshInPlace());
  await dns.restore();
  assert.equal(reads,3);
  assert.equal(fs.readFileSync(hostsPath,"utf8"),"# local\n");
});

test("a normal HTTP check resolves once, respects the deadline, and a fresh check ignores fallback",async t=>{
  const server=require("node:http").createServer((req,res)=>{res.writeHead(204);res.end()});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>server.close());
  const target=`http://check.example:${server.address().port}/`;
  let lookups=0, fallbacks=0;
  const dns=require("node:dns/promises");
  t.mock.method(dns,"lookup",async()=>{
    lookups++;
    return [{address:"127.0.0.1",family:4}];
  });
  const check=new HealthCheck({resolveDoh:async()=>{fallbacks++;return ["127.0.0.1"]}});
  assert.equal((await check.probeHttps(target,1000)).httpStatus,204);
  assert.equal(lookups,1);
  assert.equal(fallbacks,1);
  assert.equal((await check.probeHttps(target,1000,{fresh:true,address:"127.0.0.1"})).status,"ok");
  assert.equal(lookups,1);
  check.resolveDoh=(_,ms,signal)=>new Promise(resolve=>signal.addEventListener("abort",()=>resolve([])));
  assert.equal((await check.probeHttps(target,100)).status,"timeout");
});

test("full checks bound concurrency, keep configured order and include the last failures",async()=>{
  const targets=require("../resources/config/targets.json").targets;
  const checker=new HealthCheck();
  let busy=0, peak=0;
  checker.checkTarget=async target=>{
    peak=Math.max(peak,++busy);
    await new Promise(resolve=>setImmediate(resolve));
    busy--;
    return {...target,status:target===targets.at(-1)?"timeout":"ok",latencyMs:1};
  };
  const report=await checker.check({targets});
  assert.equal(peak,16);
  assert.equal(report.total,82);
  assert.equal(report.passed,81);
  assert.deepEqual(report.results.map(r=>r.key),targets.map(t=>t.key));
  peak=0;
  const subset=await checker.check({targets},{targetKeys:targets.slice(0,5).map(t=>t.key),concurrency:2});
  assert.equal(peak,2);
  assert.equal(subset.total,5);
});

test("progress only includes completed services; abort stops the remaining queue",async t=>{
  const checker=new HealthCheck(), controller=new AbortController(), updates=[];
  const targets=["discord","youtube","discord","last"].map((category,i)=>({category,key:String(i)}));
  let finish,calls=0;
  checker.checkTarget=async target=>{
    calls++;
    if(target.key==="2")await new Promise(resolve=>{finish=resolve});
    return {...target,status:"ok",latencyMs:20};
  };
  t.mock.timers.enable({apis:["setTimeout"]});
  const pending=checker.check({targets},{concurrency:1,signal:controller.signal,onProgress:p=>updates.push(p)});
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(80);
  assert.equal(updates[1].completed,2);
  assert.deepEqual(updates[1].categories.map(c=>c.name),["youtube"]);
  controller.abort();
  finish();
  await assert.rejects(pending,{name:"AbortError"});
  assert.equal(calls,3);
  t.mock.timers.tick(120);
  assert.equal(updates.length,2);
});

test("identical scheduled, manual and reaction checks share one report and one history entry",async t=>{
  let calls=0,finish,revision=1;
  const history=new HealthHistory({...sandbox(t),getContext:()=>({revision,profileName:"Auto",engineRunning:true}),
    onPoint(){},runCheck:()=>{calls++;return new Promise(resolve=>{finish=resolve})}});
  const report={finishedAt:new Date().toISOString(),results:[],passed:0,total:0};
  const scheduled=history.tick(), tray=history.checkFull("manual"), dashboard=history.checkFull("manual");
  assert.equal(tray,dashboard);
  assert.equal(history.checkFull("reaction"),tray);
  finish(report);
  await Promise.all([scheduled,tray,dashboard]);
  assert.equal(calls,1);
  assert.deepEqual(history.list().map(p=>p.source),["manual"]);
  const next=history.checkFull("manual");
  revision++;
  finish(report);
  await assert.rejects(next,{name:"AbortError"});
  assert.equal(calls,2);
  assert.equal(history.list().length,1);
  await history.writeChain;
});

test("the first background check is scheduled at 1.5 seconds and respects a pause",async t=>{
  let running=false,calls=0;
  const history=new HealthHistory({...sandbox(t),getContext:()=>({engineRunning:running}),onPoint(){},
    runCheck:async()=>{calls++;return {finishedAt:new Date().toISOString(),total:0,passed:0,results:[]}}});
  t.mock.timers.enable({apis:["setTimeout"]});
  history.scheduleSoon();
  t.mock.timers.tick(1500);
  assert.equal(calls,0);
  running=true;
  history.scheduleSoon();
  t.mock.timers.tick(1499);
  assert.equal(calls,0);
  t.mock.timers.tick(1);
  assert.equal(calls,1);
  await history.active.promise;
  await history.writeChain;
  history.stop();
});

test("a paused full check stops the active HTTP requests and never writes an incomplete sample",async t=>{
  const http=require("node:http");
  let connected,closed;
  const ready=new Promise(done=>{connected=done});
  const disconnected=new Promise(done=>{closed=done});
  const server=http.createServer((_,response)=>{
    response.on("close",closed);
    connected();
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>{server.closeAllConnections();server.close()});
  const target={url:`http://127.0.0.1:${server.address().port}/`,key:"local",kind:"https",category:"local"};
  const health=new HealthCheck(),updates=[];
  const history=new HealthHistory({...sandbox(t),getContext:()=>({engineRunning:true}),onPoint:assert.fail,
    onProgress:p=>updates.push(p),runCheck:opts=>health.check({targets:[target]},{...opts,fresh:true})});
  const reaction=history.checkFull("reaction");
  await ready;
  assert.deepEqual(updates,[]);
  const manual=history.checkFull("manual");
  assert.equal(manual,reaction);
  assert.deepEqual(updates,[{completed:0,total:1,categories:[]}]);
  history.cancel();
  await assert.rejects(manual,{name:"AbortError"});
  await disconnected;
  assert.equal(updates.at(-1),null);
  assert.deepEqual(history.list(),[]);
});

test("cancelling a profile test aborts its network checks and restores the previous profile",async()=>{
  const starts=[];
  let ready;
  const checking=new Promise(resolve=>{ready=resolve});
  const tester=comparison({
    getStatus:async()=>({state:"running",profileId:"old"}),
    start:async profileId=>{starts.push(profileId);return {state:"running",profileId}}
  },{healthCheck:{check:(_,options)=>new Promise((resolve,reject)=>{
    options.signal.addEventListener("abort",()=>reject(options.signal.reason));
    ready();
  })}});
  const run=tester.run(undefined,{settleMs:150});
  await checking;
  tester.cancel();
  const report=await run;
  assert.equal(report.cancelled,true);
  assert.deepEqual(report.results,[]);
  assert.deepEqual(starts,["p","old"]);
});

test("a foreign PAC address in stored state never triggers a registry change", async t => {
  const proxy = new TikTokBypass(sandbox(t));
  fs.writeFileSync(proxy.stateFile, JSON.stringify({appliedPacUrl: "https://proxy.example/office.pac"}));
  proxy.queryAutoConfigUrlSync = () => assert.fail("unexpected registry access");
  await proxy.init();
  assert.equal(proxy.persisted.appliedPacUrl, null);
});

test("router settings saved at the same time keep both edits", async t => {
  const { RouterManager } = service("routerManager");
  const options = sandbox(t);
  const router = new RouterManager(options);
  await Promise.all([router.configure({host: "router.example"}), router.configure({port: 2222})]);
  const loaded = new RouterManager(options);
  await loaded.load();
  assert.equal(loaded.getPublicConfig().host, "router.example");
  assert.equal(loaded.getPublicConfig().port, 2222);
});

test("health checks classify DNS, TCP, TLS, timeout, policy, captive and HTTP failures", async t => {
  const {classifyFailure, classifyHttpStatus, failure, HealthCheck} = service("healthCheck");
  assert.equal(classifyFailure(Object.assign(Error("x"), {code:"ENOTFOUND"})), "dns");
  assert.equal(classifyFailure(Object.assign(Error("x"), {code:"EAI_AGAIN"})), "dns");
  assert.equal(classifyFailure(Object.assign(Error("x"), {code:"ECONNRESET"})), "tcp");
  assert.equal(classifyFailure(Object.assign(Error("x"), {code:"ERR_SSL_WRONG_VERSION_NUMBER"})), "tls");
  assert.equal(classifyFailure(Object.assign(Error("x"), {name:"AbortError"})), "timeout");
  assert.equal(classifyFailure(Object.assign(Error("x"), {code:"ENETUNREACH"})), "network");
  assert.equal(classifyHttpStatus(403), "policy");
  assert.equal(classifyHttpStatus(429), "policy");
  assert.equal(classifyHttpStatus(451), "policy");
  assert.equal(classifyHttpStatus(503), "http");
  assert.equal(classifyHttpStatus(511), "captive");
  assert.equal(classifyHttpStatus(204), null);
  assert.equal(classifyHttpStatus(404), null);
  const timedOut = failure(Object.assign(Error("x"), {name:"AbortError"}));
  assert.equal(timedOut.status, "timeout");
  assert.equal(timedOut.failureType, "timeout");
  assert.equal(timedOut.ttfbMs, null);
  const server = require("node:http").createServer((req, res) => {
    const code = Number(req.url.slice(1)) || 204;
    res.writeHead(code, {"content-type":"text/plain"});
    res.end("ok");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const check = new HealthCheck();
  const ok = await check.probeHttps(`${base}/204`, 1000, {fresh:true, address:"127.0.0.1"});
  assert.equal(ok.status, "ok");
  assert.equal(ok.failureType, null);
  assert.equal(ok.httpStatus, 204);
  assert(Number.isFinite(ok.ttfbMs));
  const policy = await check.probeHttps(`${base}/403`, 1000, {fresh:true, address:"127.0.0.1"});
  assert.equal(policy.status, "fail");
  assert.equal(policy.failureType, "policy");
  assert.equal(policy.httpStatus, 403);
  const http = await check.probeHttps(`${base}/503`, 1000, {fresh:true, address:"127.0.0.1"});
  assert.equal(http.status, "fail");
  assert.equal(http.failureType, "http");
  const captive = await check.probeHttps(`${base}/511`, 1000, {fresh:true, address:"127.0.0.1"});
  assert.equal(captive.failureType, "captive");
});

test("false-positive guards: single typed failures, policy codes, captive portals, controls and settle", async t => {
  const {watcher,state,report,deps}=adaptiveFixture(t);
  const logs=[];
  watcher.deps.onLog=(level,message)=>logs.push(message);
  const typed=(key,type,extra={})=>{
    const value=report(key);
    value.results=value.results.map(row=>row.key===key?{...row,status:"fail",failureType:type,...extra}:row);
    return value;
  };
  state.respond=()=>true;
  watcher.observeReport(typed("DiscordGateway","tls"));
  assert.equal(watcher.pendingChecks.size,1);
  assert(logs.some(line=>line.includes("одиночный сбой DiscordGateway")&&line.includes("tls")));
  await watcher.processQueue();
  assert.deepEqual(state.calls,[]);
  assert.equal(state.probes.length,1);
  assert.equal(watcher.failureSignals.has("discord"),false);
  assert.equal(watcher.autoTuneCount,0);

  // Captive portal and HTTP server errors are never treated as DPI blocks.
  watcher.observeReport(typed("DiscordGateway","captive",{httpStatus:511}));
  assert.equal(watcher.pendingChecks.size,0);
  assert(logs.some(line=>line.includes("captive portal")));
  watcher.observeReport(typed("DiscordGateway","http",{httpStatus:503}));
  assert.equal(watcher.pendingChecks.size,0);
  assert(logs.some(line=>line.includes("ошибки HTTP/сервера")));

  // A failed control target means a general outage.
  const control=report("DiscordGateway","GoogleMain");
  watcher.observeReport(control);
  assert.equal(watcher.pendingChecks.size,0);
  assert(logs.some(line=>line.includes("контрольных сайтах")));

  // Reports started inside the settle window after engine start are ignored.
  state.active={state:"running",profileId:"auto",startedAt:new Date().toISOString()};
  watcher.options.settleMs=5000;
  watcher.observeReport(report("DiscordGateway"));
  assert.equal(watcher.pendingChecks.size,0);
  watcher.options.settleMs=0;
  state.active={state:"running",profileId:"auto",startedAt:new Date(100).toISOString()};

  // Confirmation: two typed observations inside the window queue the check;
  // a working re-probe clears the signal without spending the tune budget.
  state.respond=()=>true;
  const policy=typed("DiscordGateway","policy",{httpStatus:403});
  watcher.observeReport(policy);
  watcher.observeReport(policy);
  assert.equal(watcher.pendingChecks.size,1);
  assert(logs.some(line=>line.includes("подтверждённый сбой DiscordGateway")));
  await watcher.processQueue();
  assert.deepEqual(state.calls,[]);
  assert.equal(watcher.autoTuneCount,0);
  // A single policy failure alone does not tune even if the probe fails once:
  // report (1) + probe (2) is the required confirmation threshold.
  watcher.failureSignals.clear();
  state.respond=host=>host!=="gateway.discord.gg";
  watcher.observeReport(typed("DiscordGateway","policy",{httpStatus:403}));
  assert.equal(watcher.pendingChecks.size,1);
  assert.equal(watcher.autoTuneCount,0);
  await watcher.pendingSave;
});

test("voice and game deferral log a clear reason with the next attempt time", async t => {
  for (const mode of ["voice","game"]) {
    const {watcher,state,report,deps}=adaptiveFixture(t);
    const logs=[];
    watcher.deps.onLog=(level,message)=>logs.push(message);
    state.respond=host=>host!=="gateway.discord.gg";
    if (mode==="voice") deps.discordUdp=async()=>true;
    else {
      watcher.options.deferWhileGaming=true;
      watcher.detectGamingOrStreaming=async()=>"FortniteClient-Win64-Shipping.exe";
    }
    watcher.observeReport(report("DiscordGateway"));
    await watcher.processQueue();
    assert.deepEqual(state.calls,[]);
    assert.equal(watcher.autoTuneCount,0);
    assert.equal(watcher.retryTimers.size,1);
    assert(logs.some(line=>line.includes("отложено:")&&line.includes("следующая попытка в")&&
      (mode==="voice"?line.includes("активен голос Discord"):line.includes("запущена игра"))),logs.join("\n"));
    watcher.stop();
    assert.equal(watcher.retryTimers.size,0);
  }
});

test("a saved rule is rolled back after two failed reports with live controls and its cooldown blocks retuning", async t => {
  const {watcher,state,report,deps}=adaptiveFixture(t);
  const logs=[];
  watcher.deps.onLog=(level,message)=>logs.push(message);
  const at=new Date().toISOString();
  watcher.rules.set("discord",watcher.ruleRecord("discord",{profileId:"vector",at},{
    baselineProfileId:"origin", previousRule:watcher.ruleRecord("discord",{profileId:"origin",at}),
    source:"report", reason:"проверка gateway.discord.gg (отчёт проверки)",
  }));
  state.current=new Map([["discord","vector"]]);
  state.respond=host=>{
    const rule=state.current.get("discord");
    if (host==="gateway.discord.gg"||host==="cdn.discordapp.com") return rule==="origin";
    return true;
  };
  watcher.observeReport(report("DiscordGateway","DiscordCDN"));
  assert.equal(watcher.rollbackQueue.length,0);
  watcher.observeReport(report("DiscordGateway","DiscordCDN"));
  assert.equal(watcher.rollbackQueue.length,1);
  assert.equal(watcher.rules.get("discord").failureStreak,2);
  await watcher.processQueue();
  assert.deepEqual(state.calls,["restore"]);
  assert.equal(watcher.activeRules().get("discord"),"origin");
  const restored=watcher.rules.get("discord");
  assert.equal(restored.rolledBackFrom,"vector");
  assert(restored.rolledBackAt);
  const rollback=watcher.ruleRollbacks.get("discord");
  assert.equal(rollback.profileId,"vector");
  assert.equal(rollback.restoredProfileId,"origin");
  assert.equal(rollback.recovered,true);
  assert(rollback.until>Date.now());
  assert(logs.some(line=>line.includes("правило возвращено после деградации")));
  assert(logs.some(line=>line.includes("восстановлен после возврата правила")));
  const details=await watcher.getRuleDetails();
  assert(details.some(row=>row.scope==="discord"&&row.rolledBack===true));
  const diagnostics=await watcher.getRuleDiagnostics();
  assert.equal(diagnostics.rollbacks.length,1);
  assert.equal(diagnostics.udp.voice,"nimbus");
  assert.equal(diagnostics.udp.adaptive,false);
  // Retune attempts right after rollback are blocked by cooldown.
  watcher.failureSignals.clear();
  state.respond=host=>host!=="gateway.discord.gg";
  watcher.observeReport(report("DiscordGateway"));
  await watcher.processQueue();
  assert(logs.some(line=>line.includes("повторный подбор после отката приостановлен")));
  assert.deepEqual(state.calls,["restore"]);
  await watcher.pendingSave;
});

test("rollback and rule changes are deferred while Discord voice is active", async t => {
  const {watcher,state,report,deps}=adaptiveFixture(t);
  let voice=true;
  deps.discordUdp=async()=>voice;
  const at=new Date().toISOString();
  watcher.rules.set("discord",watcher.ruleRecord("discord",{profileId:"vector",at},{
    baselineProfileId:"stealth-3", source:"report", reason:"test",
  }));
  state.current=new Map([["discord","vector"]]);
  state.respond=host=>host==="gateway.discord.gg"?false:true;
  watcher.observeReport(report("DiscordGateway"));
  watcher.observeReport(report("DiscordGateway"));
  assert.equal(watcher.rollbackQueue.length,1);
  await watcher.processQueue();
  assert.deepEqual(state.calls,[]);
  assert.equal(watcher.rules.get("discord").profileId,"vector");
  assert.equal(watcher.rollbackQueue.length,1);
  assert(watcher.retryTimers.size>=1);
  voice=false;
  await watcher.processQueue();
  assert.notEqual(watcher.rules.get("discord")?.profileId,"vector");
  assert.deepEqual(state.calls,["restore"]);
  await watcher.pendingSave;
});

test("old auto-bypass.json rules migrate with metadata and resetRules restores base Auto", async t => {
  const {watcher,state,deps}=adaptiveFixture(t);
  const at=new Date().toISOString();
  fs.writeFileSync(watcher.stateFilePath, JSON.stringify({version:1,rules:{discord:{profileId:"vector",at}}}));
  const migrated=new AutoBypass(deps);
  await migrated.loadState();
  assert.equal(migrated.activeRules().get("discord"),"vector");
  const detail=(await migrated.getRuleDetails()).find(row=>row.scope==="discord");
  assert.equal(detail.schemaVersion,2);
  assert.equal(detail.profileId,"vector");
  assert.equal(detail.at,at);
  assert.equal(detail.source,"report");
  assert.equal(detail.baselineProfileId,"stealth-3");
  assert.equal(detail.attempts,1);
  assert.equal(detail.updatedAt,at);
  assert.equal(detail.lastVerifiedAt,at);
  await migrated.queueSave();
  const saved=JSON.parse(fs.readFileSync(watcher.stateFilePath,"utf8"));
  assert.equal(saved.schemaVersion,2);
  assert.equal(saved.version,1);
  assert.equal(saved.rules.discord.schemaVersion,2);
  assert.equal(saved.rules.discord.profileId,"vector");
  assert.equal(saved.rules.discord.reason,"правило из прежней версии");
  const reloaded=new AutoBypass(deps);
  await reloaded.loadState();
  assert.equal(reloaded.activeRules().get("discord"),"vector");
  const logs=[]; let changed=0;
  migrated.deps.onLog=(level,message)=>logs.push(message);
  migrated.deps.onRulesChanged=()=>{changed++};
  const result=await migrated.resetRules("discord");
  assert.deepEqual(result.rules,[]);
  assert.deepEqual(state.calls,["restore"]);
  assert.equal(changed,1);
  assert(logs.some(line=>line.includes("сброшено пользователем")));
  assert.equal(JSON.parse(fs.readFileSync(watcher.stateFilePath,"utf8")).rules.discord,undefined);
  await assert.rejects(migrated.resetRules("site:bad,--new"),/Неверное правило/);
  await migrated.pendingSave;
});

test("failed rule restoration is reported in diagnostics without leaking holdCleanup or tuning state", async t => {
  const {watcher,state,report,pm}=adaptiveFixture(t);
  const logs=[];
  watcher.deps.onLog=(level,message)=>logs.push(`${level}: ${message}`);
  state.respond=host=>host!=="gateway.discord.gg";
  const original=pm.start;
  pm.start=async(id,trial)=>{
    const result=await original(id,trial);
    if(!trial)return {state:"error",profileId:"auto",error:"restore failed"};
    return result;
  };
  watcher.observeReport(report("DiscordGateway"));
  await watcher.processQueue();
  assert.deepEqual(state.calls,["origin","vector","nimbus","restore"]);
  assert(!state.held&&!watcher.isTuning());
  const error=watcher.getState().lastRestoreError;
  assert.equal(error.message,"restore failed");
  assert.equal(error.action,"restore");
  const diagnostics=await watcher.getRuleDiagnostics();
  assert.equal(diagnostics.lastRestoreError.message,"restore failed");
  assert(logs.some(line=>line.startsWith("error:")&&line.includes("не удалось вернуть правила")));
  await watcher.pendingSave;
});

test("rule launch rejection restores previous Auto and revalidateRules prunes removed site hosts", async t => {
  const {watcher,state,report,pm}=adaptiveFixture(t);
  state.respond=host=>host!=="gateway.discord.gg";
  const original=pm.start;
  let failedOnce=false;
  pm.start=async(id,trial)=>{
    if(trial&&!failedOnce){failedOnce=true;pm.revision++;throw Error("launch failed");}
    return original(id,trial);
  };
  watcher.observeReport(report("DiscordGateway"));
  await watcher.processQueue();
  assert.deepEqual(state.calls,["restore"]);
  assert(!state.held&&!watcher.isTuning());
  const logs=[];
  watcher.deps.onLog=(level,message)=>logs.push(message);
  fs.mkdirSync(path.dirname(watcher.filePath),{recursive:true});
  fs.writeFileSync(watcher.filePath,"www.foo.com\n");
  watcher.rules.set("site:foo.com",{profileId:"vector",at:new Date().toISOString()});
  const kept=await watcher.revalidateRules("тест");
  assert.equal(kept.pruned,0);
  assert(watcher.activeRules().has("site:foo.com"));
  fs.writeFileSync(watcher.filePath,"other.example\n");
  const pruned=await watcher.revalidateRules("тест");
  assert.equal(pruned.pruned,1);
  assert(!watcher.activeRules().has("site:foo.com"));
  assert(logs.some(line=>line.includes("удалены правила для исчезнувших доменов")));
  await watcher.pendingSave;
});

test("DoH validates TLS for the requested hostname through a fixed IP and falls back to the next IP", async t => {
  const {httpsProbe,createResolver}=service("dohResolver");
  const https=require("node:https");
  const {EventEmitter}=require("node:events");
  let mode="fail", captured=null, probes=[];
  t.mock.method(https,"request",(options,callback)=>{
    captured=options;
    const request=new EventEmitter();
    request.destroy=()=>{};
    if(options.method==="HEAD"){
      const address=options.lookup?awaitLookup(options.lookup):null;
      probes.push({host:options.host,servername:options.servername,address,method:options.method});
      request.end=()=>{
        if(mode==="fail"||address==="192.0.2.1"){
          queueMicrotask(()=>request.emit("error",Object.assign(Error("certificate"),{code:"ERR_TLS_CERT_ALTNAME_INVALID"})));
        }else{
          const response=new EventEmitter();
          response.resume=()=>{};
          response.destroy=()=>{};
          queueMicrotask(()=>callback(response));
        }
      };
      return request;
    }
    // DoH JSON response for the production query path.
    const query=String(options.path??"");
    const payload=query.includes("name=secure.example")
      ? {Answer:[{type:1,data:"192.0.2.1",TTL:300},{type:1,data:"192.0.2.2",TTL:300}]}
      : {Answer:[]};
    request.end=()=>{
      queueMicrotask(()=>{
        const response=new EventEmitter();
        response.statusCode=200;
        response.destroy=()=>{};
        callback(response);
        response.emit("data",Buffer.from(JSON.stringify(payload)));
        response.emit("end");
      });
    };
    return request;
  });
  function awaitLookup(lookup){
    let result=null;
    try{lookup("ignored",{},(error,address)=>{
      if(!error)result=address;
    });}catch{}
    return result;
  }
  assert.equal(await httpsProbe("192.0.2.10",500,undefined,"api.example.com"),false);
  assert.equal(captured.host,"api.example.com");
  assert.equal(captured.servername,"api.example.com");
  assert.equal(captured.rejectUnauthorized,true);
  assert.equal(captured.method,"HEAD");
  assert(probes.some(row=>row.host==="api.example.com"&&row.address==="192.0.2.10"));
  mode="ok";
  assert.equal(await httpsProbe("192.0.2.2",500,undefined,"api.example.com"),true);
  // Default production resolver uses the TLS-validating probe: the first IP
  // has a foreign certificate and the second one is accepted.
  probes=[];
  const resolver=createResolver();
  assert.deepEqual(await resolver("secure.example"),["192.0.2.2"]);
  assert(probes.some(row=>row.address==="192.0.2.1"&&row.servername==="secure.example"));
  assert(probes.some(row=>row.address==="192.0.2.2"&&row.host==="secure.example"));
  // The secure cache is bound to the hostname: the same IP is probed again
  // for a different certificate name.
  const before=probes.length;
  assert.deepEqual(await resolver("other.example"),[]);
  assert.deepEqual(await resolver("secure.example"),["192.0.2.2"]);
});

test("dynamic DNS revalidation removes stale entries from JSON and hosts and logs the change", async t => {
  const options=sandbox(t);
  const hostsPath=path.join(options.projectRoot,"hosts");
  const dynamicPath=path.join(options.projectRoot,"core","dns-bypass-dynamic.json");
  fs.writeFileSync(dynamicPath,JSON.stringify({version:1,domains:["stale.example","good.example"]}));
  fs.writeFileSync(hostsPath,"127.0.0.1 localhost\n");
  const logs=[];
  const dns=new DnsBypass({...options,hostsPath,isEnabled:()=>true,onLog:(level,message)=>logs.push(`${level}: ${message}`),
    resolveDoh:async host=>host==="good.example"?["198.51.100.10"]:[]});
  await dns.load();
  await dns.apply();
  assert(fs.readFileSync(hostsPath,"utf8").includes("198.51.100.10 good.example"));
  const result=await dns.revalidateDynamic();
  assert.deepEqual(result.removed,["stale.example"]);
  const saved=JSON.parse(fs.readFileSync(dynamicPath,"utf8"));
  assert.deepEqual(saved.domains,["good.example"]);
  assert(!fs.readFileSync(hostsPath,"utf8").includes("stale.example"));
  assert(logs.some(line=>line.includes("удалены недоступные динамические домены")));
});

test("failed hosts cleanup stays pending and is retried on the next stop", async t => {
  const {dns,hostsPath}=dnsFixture(t);
  fs.writeFileSync(hostsPath,"# local\n");
  await dns.apply();
  assert(fs.readFileSync(hostsPath,"utf8").includes("Zaiq DNS bypass"));
  let writes=0;
  const originalWrite=dns.writeHosts.bind(dns);
  const logs=[];
  dns.onLog=(level,message)=>logs.push(`${level}: ${message}`);
  dns.writeHosts=async(...args)=>{
    if(++writes===1)throw Error("hosts write failed: EBUSY");
    return originalWrite(...args);
  };
  await dns.restore();
  assert(fs.readFileSync(hostsPath,"utf8").includes("Zaiq DNS bypass"));
  assert.equal(dns.hostsNeedsCleanup,true);
  assert(logs.some(line=>line.includes("не удалось очистить hosts")));
  await dns.restore();
  assert.equal(fs.readFileSync(hostsPath,"utf8"),"# local\n");
  assert.equal(dns.hostsNeedsCleanup,false);
});

test("learned site rules group by registrable domain and write concrete hosts", async t => {
  const {registrableDomain,scopeFor,composeAuto,writeSiteLists}=service("adaptiveRules");
  assert.equal(registrableDomain("www.foo.com"),"foo.com");
  assert.equal(registrableDomain("a.b.foo.co.uk"),"foo.co.uk");
  assert.equal(registrableDomain("cdn.foo.com.au"),"foo.com.au");
  assert.equal(scopeFor("www.foo.com"),"site:foo.com");
  assert.equal(scopeFor("cdn.foo.com"),scopeFor("www.foo.com"));
  assert.equal(scopeFor("api.foo.co.uk"),"site:foo.co.uk");
  const root=path.join(__dirname,"../resources");
  const presets=JSON.parse(fs.readFileSync(path.join(root,"config/presets.json"),"utf8")).presets;
  const domains=service("serviceRouting").loadServiceDomainMap(root);
  const choices=new Map([["site:foo.com","vector"]]);
  const plan=composeAuto(presets,{choices,domains,disabled:[],
    hostsByScope:new Map([["site:foo.com",["www.foo.com","cdn.foo.com"]]])});
  assert.deepEqual(plan.siteHosts,["www.foo.com","cdn.foo.com"]);
  assert(plan.preset.profiles.some(row=>row.name==="Auto HTTPS site 1"&&row.args.some(arg=>arg.includes("list-pz-site-0-active.txt"))));
  assert(!JSON.stringify(plan.labels).includes("foo.com"));
  assert(!plan.args?.join(" ").includes("www.foo.com"));
  const projectRoot=sandbox(t).projectRoot;
  const lists=path.join(projectRoot,"runtime","lists");
  fs.mkdirSync(lists,{recursive:true});
  const cleanup=writeSiteLists(projectRoot,plan.siteHosts);
  assert.equal(fs.readFileSync(path.join(lists,"list-pz-site-0-active.txt"),"utf8"),"^www.foo.com\n");
  assert.equal(fs.readFileSync(path.join(lists,"list-pz-site-1-active.txt"),"utf8"),"^cdn.foo.com\n");
  cleanup();
  const {watcher}=adaptiveFixture(t);
  watcher.known=new Set(["www.foo.com","cdn.foo.com","api.foo.co.uk","sub.foo.co.uk"]);
  assert.deepEqual(watcher.siteHostsFor("site:foo.com"),["www.foo.com","cdn.foo.com"]);
  assert.deepEqual(watcher.siteHostsFor("site:foo.co.uk"),["api.foo.co.uk","sub.foo.co.uk"]);
});

test("Auto ranking decays old evidence, smooths small samples, values latency and stability", () => {
  const configured=["a","b","c"].map(id=>({id,name:id,builtin:true}));
  const now=Date.now();
  const point=(name,ageDays,passed,total,latencyMs=null)=>({engineRunning:true,profileName:name,
    at:new Date(now-ageDays*86400000).toISOString(),categories:[{name:"discord",passed,total,latencyMs}]});
  assert.equal(rankedFor("discord",null,[point("a",6.5,4,4),point("b",0.01,4,4)],configured,now)[0],"b");
  assert.equal(rankedFor("discord",null,[point("a",0,1,1),point("b",0,8,10)],configured,now)[0],"b");
  assert.equal(rankedFor("discord",null,[point("a",0,4,4,5000),point("b",0,4,4,100)],configured,now)[0],"b");
  const report={finishedAt:new Date(now).toISOString(),results:[
    {profileId:"a",error:null,total:4,score:100,durationMs:5000,services:{discord:{passed:4,total:4}}},
    {profileId:"b",error:null,total:4,score:100,durationMs:1000,services:{discord:{passed:4,total:4}}},
  ]};
  assert.equal(rankedFor("discord",report,[],configured,now)[0],"b");
  assert.equal(compatible("vertex"),false);
  assert.equal(compatible("stealth-4"),false);
  assert.equal(compatible("vector"),true);
});

test("new service categories filter through Auto and all compatible donors produce valid rules", async () => {
  const root=path.join(__dirname,"../resources");
  const store=new ProfileStore({projectRoot:root});
  const categories=["ai","microsoft","proton","netflix","spotify","playstation"];
  const presets=JSON.parse(fs.readFileSync(path.join(root,"config/presets.json"),"utf8")).presets;
  const nameOf=id=>presets.find(p=>p.id===id)?.name;
  for(const {id} of (await store.list()).filter(p=>p.builtin&&compatible(p.id))){
    const choices=new Map(categories.map(scope=>[scope,id]));
    const plan=await store.resolve("auto",{choices});
    for(const category of categories)assert(plan.labels[category],`${id}: missing label ${category}`);
    for(const category of categories){
      const row=plan.preset.profiles.find(p=>p.name===`Auto HTTPS ${category}`);
      assert(row,`${id}: missing ${category}`);
      assert(row.args.includes("--filter-tcp=443"));
      assert.equal(row.args.filter(arg=>arg.startsWith("--hostlist-domains=")).length,1);
      assert(!row.args.some(arg=>/^--(?:filter-udp|applist|wf-|hostlist-auto|lua-init)/.test(arg)));
      if(row.args.some(arg=>arg.includes("zero4")))assert(plan.args.includes("--blob=zero4:0x00000000"));
    }
  }
  const choices=new Map([["ai","vector"],["netflix","origin"]]);
  const plan=await store.resolve("auto",{choices,disabled:["ai"]});
  assert(!plan.labels.ai);
  assert.equal(plan.labels.netflix,"Origin");
  assert(plan.preset.profiles.some(p=>p.name==="Disabled tcp"&&p.args.some(arg=>arg.includes("chatgpt.com"))));
  const invalid=await store.resolve("auto",{choices:new Map([["discord","vertex"]])});
  const invalid2=await store.resolve("auto",{choices:new Map([["discord","stealth-4"]])});
  assert.notEqual(invalid.labels.discord,nameOf("vertex"));
  assert.notEqual(invalid2.labels.discord,nameOf("stealth-4"));
});

test("all compatible Auto donors and new service rules pass the engine --dry-run check", {skip: process.platform !== "win32"}, async t => {
  const root=path.join(__dirname,"../resources");
  const engine=path.join(root,"runtime","bin","zaiq-engine.exe");
  if(!fs.existsSync(engine))return;
  const tmp=sandbox(t).projectRoot;
  fs.cpSync(path.join(root,"config"),path.join(tmp,"config"),{recursive:true});
  fs.cpSync(path.join(root,"runtime","lists"),path.join(tmp,"runtime","lists"),{recursive:true});
  fs.cpSync(path.join(root,"runtime","lua"),path.join(tmp,"runtime","lua"),{recursive:true});
  fs.mkdirSync(path.join(tmp,"runtime","bin"),{recursive:true});
  for(const name of fs.readdirSync(path.join(root,"runtime","bin"))){
    if(name.endsWith(".bin")||name==="cygwin1.dll")
      fs.copyFileSync(path.join(root,"runtime","bin",name),path.join(tmp,"runtime","bin",name));
  }
  service("serviceRouting").writeActiveLists(tmp,[]);
  class DryManager extends ProcessManager {
    async refreshDriver() {}
  }
  const profiles=new ProfileStore({projectRoot:tmp});
  const manager=new DryManager({projectRoot:tmp,profiles,onStatus(){},onLog(){}});
  const categories=["ai","microsoft","proton","netflix","spotify","playstation"];
  const donors=(await profiles.list()).filter(p=>p.builtin&&compatible(p.id));
  let checked=0;
  for(const {id} of donors){
    const choices=new Map(categories.map(scope=>[scope,id]));
    choices.set("site:foo.com",id);
    const plan=await profiles.resolve("auto",{choices,hostsByScope:new Map([["site:foo.com",["www.foo.com","cdn.foo.com"]]])});
    const cleanup=service("adaptiveRules").writeSiteLists(tmp,plan.siteHosts);
    try{
      const args=["--dry-run",...manager.buildArgs(plan.args)];
      let result;
      // A parallel Electron/UI run can transiently make Windows report
      // STATUS_DLL_INIT_FAILED (0xC0000142); retry that infrastructure error.
      for(let attempt=0;attempt<3;attempt++){
        result=require("node:child_process").spawnSync(engine,args,{
          cwd:path.join(root,"runtime","bin"),windowsHide:true,timeout:15000,encoding:"utf8",
        });
        if(result.status===0||result.status!==3221225794&&!result.error)break;
      }
      assert.equal(result.status,0,`${id}: ${result.error?.message??""} ${result.stderr||result.stdout}`);
      checked++;
    }finally{cleanup()}
  }
  assert.equal(checked,donors.length);
});

test("auto-tune setting is persisted and disabling it keeps only base Auto rules", async t => {
  const {SettingsStore}=service("settingsStore");
  const options=sandbox(t);
  const store=new SettingsStore(options);
  await store.load();
  assert.equal(store.get().autoTuneRules,true);
  await store.save({autoTuneRules:false});
  assert.equal(JSON.parse(fs.readFileSync(store.filePath,"utf8")).autoTuneRules,false);
  const reloaded=new SettingsStore(options);
  await reloaded.load();
  assert.equal(reloaded.get().autoTuneRules,false);
  await store.save({autoTuneRules:"invalid"});
  assert.equal(store.get().autoTuneRules,false);
  const {watcher,state,report,deps}=adaptiveFixture(t);
  let enabled=true;
  watcher.deps.isAutoTuneEnabled=()=>enabled;
  watcher.rules.set("discord",{profileId:"vector",at:new Date().toISOString()});
  assert.equal(watcher.activeRules().get("discord"),"vector");
  enabled=false;
  assert.equal(watcher.activeRules().size,0);
  watcher.observeReport(report("DiscordGateway"));
  assert.equal(watcher.pendingChecks.size,0);
  enabled=true;
  assert.equal(watcher.activeRules().get("discord"),"vector");
});

test("network change resets the DoH cache and revalidates dynamic DNS without a full profile test", async t => {
  const {watcher,state,deps}=adaptiveFixture(t);
  const logs=[];
  watcher.deps.onLog=(level,message)=>logs.push(message);
  let cacheResets=0, dynamicChecks=0, fingerprint="net-a", revalidateCalls=0;
  watcher.deps.resetDohCache=()=>{cacheResets++};
  watcher.deps.networkFingerprint=()=>fingerprint;
  watcher.deps.dnsBypass={revalidateDynamic:async()=>{dynamicChecks++;return {removed:[]}}};
  watcher.options.networkCheckMs=1;
  watcher.lastNetworkCheckAt=0;
  watcher.networkFp=null;
  await watcher.tick();
  assert.equal(cacheResets,0);
  assert.equal(watcher.networkFp,"net-a");
  fingerprint="net-b";
  watcher.lastNetworkCheckAt=0;
  await watcher.tick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(cacheResets,1);
  assert.equal(dynamicChecks,1);
  assert(logs.some(line=>line.includes("смена сети")));
});

test("diagnostics export stays aggregate and lists driver conflicts without private data", t => {
  const {diagnostics}=service("workspace");
  const output=diagnostics({
    processManager:{
      currentStatus:()=>({state:"stopped",driver:{serviceState:"running",stealthActive:false,
        services:[{name:"WinDivert",state:"running"}],conflicts:["foreign_driver_running"]}}),
      getLogs:()=>({entries:[{level:"warn",stream:"system",timestamp:"2026-01-01T00:00:00.000Z",
        message:"secret.example sensitive-token"}]}),
    },
    vpnPaused:true,
    networkPaused:false,
  });
  assert.deepEqual(output.driverConflicts,["foreign_driver_running"]);
  assert.deepEqual(output.driverServices,[{name:"WinDivert",state:"running"}]);
  assert.equal(output.vpnPaused,true);
  assert.equal(output.networkPaused,false);
  assert(!JSON.stringify(output).includes("secret.example"));
  assert(!JSON.stringify(output).includes("sensitive-token"));
});
