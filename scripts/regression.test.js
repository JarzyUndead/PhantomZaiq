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
