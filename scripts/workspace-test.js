const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const base = path.join(__dirname, "../app-extracted/dist/electron/electron");
const {SettingsStore} = require(path.join(base,"services/settingsStore"));
const {ProcessManager} = require(path.join(base,"services/processManager"));
const workspace = require(path.join(base,"services/workspace"));
const desktop = require(path.join(base,"services/desktop"));
const {HealthHistory} = require(path.join(base,"services/healthHistory"));
const {AutoReaction} = require(path.join(base,"services/autoReaction"));
const {detect,ConnectionState,classify,checkSites}=require(path.join(base,"services/connectivity"));
const {ProfileStore} = require(path.join(base,"services/profileStore"));
const {SnapshotManager} = require(path.join(base,"services/snapshotManager"));
const {RouterManager} = require(path.join(base,"services/routerManager"));

module.exports = async function testWorkspace() {
  require("./test-tray")();
  const buffer=Object.assign(Object.create(ProcessManager.prototype),{logSequence:0,onLog(){}});
  buffer.clearLogs();
  for(let i=0;i<140;i++)buffer.log("info","a".repeat(9000));
  assert.equal(buffer.getLogs().total,128);
  assert.equal(buffer.getLogs().entries[0].message.length,8192);
  buffer.clearLogs();
  assert.equal(buffer.logChars,0);
  assert.equal(desktop.normalize({}).idleMinutes,0);
  assert.equal(desktop.normalize({}).palette,"Phantom");
  assert.equal(desktop.normalize({}).cards,"history,services,extras");
  assert.equal(desktop.normalize({cards:"-history,-services,-extras"}).glow,50);
  assert.throws(()=>desktop.normalize({cards:"history,history,extras"}));
  assert.throws(()=>desktop.normalize({glow:101}));
  assert.throws(()=>desktop.normalize({cover:"https://example.com/image.jpg"}));
  assert.equal(desktop.normalize({palette:"Ocean"}).palette,"Ocean");
  assert.throws(()=>desktop.normalize({palette:"invalid"}));
  assert.throws(()=>desktop.normalize({idleMinutes:1}));
  const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(),"pz-settings-"));
  try {
    const store = new SettingsStore({projectRoot});
    await fs.mkdir(path.join(projectRoot,"core"));
    const maintenance=require(path.join(base,"services/maintenance"));
    const prefFile=path.join(projectRoot,"desktop-v2.json");
    const beforePrefs=desktop.normalize({palette:"Ocean",watchSeconds:60});
    const afterPrefs=desktop.normalize({palette:"Matrix",watchSeconds:0});
    assert.equal((await maintenance.loadPrefs(prefFile,desktop.normalize)).state,"ok");
    await maintenance.savePrefs(prefFile,beforePrefs,desktop.normalize);
    await maintenance.savePrefs(prefFile,afterPrefs,desktop.normalize);
    await fs.writeFile(prefFile,"broken");
    assert.deepEqual(await maintenance.loadPrefs(prefFile,desktop.normalize),{state:"restored",prefs:afterPrefs});
    assert.deepEqual(await maintenance.readPrefs(prefFile+".previous",desktop.normalize),beforePrefs);
    assert.equal(await fs.readFile(prefFile+".damaged","utf8"),"broken");
    await fs.writeFile(prefFile,"null");
    await fs.writeFile(prefFile+".bak","{}");
    assert.equal((await maintenance.loadPrefs(prefFile,desktop.normalize)).state,"defaults");
    const pkgFile=path.join(projectRoot,"test.zip");
    await fs.writeFile(pkgFile,"abc");
    const digest="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    assert.equal((await maintenance.checkPackage(pkgFile,digest.toUpperCase())).match,true);
    assert.equal((await maintenance.checkPackage(pkgFile,"0".repeat(64))).match,false);
    await assert.rejects(maintenance.checkPackage(pkgFile,"wrong"));
    await assert.rejects(maintenance.checkPackage(prefFile,digest));
    await fs.writeFile(path.join(projectRoot,"integrity.json"),"{}");
    await assert.rejects(maintenance.manifest(projectRoot));
    const {Outages}=require(path.join(base,"services/outages"));
    const outageFile=path.join(projectRoot,"outages.json");
    const watcher=new Outages(outageFile,()=>{},assert.fail);
    const failures=[{stage:"dns"},{stage:"dns"}], replies=[{stage:"http"},{stage:"timeout"}];
    watcher.interval=30;
    watcher.record(failures,1000,true);
    watcher.record(replies,31000,true);
    assert.equal(watcher.history.length,0);
    watcher.record(failures,61000,true);
    watcher.record(failures,91000,true);
    assert.equal(watcher.current.start,61000);
    watcher.record(replies,121000,false);
    await watcher.write;
    const restoredWatch=new Outages(outageFile,()=>{},assert.fail);
    await restoredWatch.load();
    assert.deepEqual(restoredWatch.history,[{start:61000,end:121000,vpn:true,reason:"dns",interrupted:false}]);
    watcher.record(failures,151000,false);watcher.record(failures,181000,false);
    watcher.record(replies,800000,false);
    assert.equal(watcher.history[0].interrupted,true);
    assert.equal(watcher.history[0].end,181000);
    await watcher.clear();
    assert.equal(await fs.readFile(outageFile,"utf8"),"[]");
    assert.throws(()=>desktop.normalize({watchSeconds:1}));
    assert.equal(desktop.normalize({}).watchSeconds,0);
    assert.equal(detect({AmneziaVPN:[{internal:false}]}),true);
    assert.equal(detect({Ethernet:[{internal:false}],AmneziaVPN:[]}),false);
    const vpn=new ConnectionState();
    vpn.update(false,0);assert.equal(vpn.paused(0),false);
    vpn.update(true,10);assert.equal(vpn.paused(11),true);
    vpn.update(false,100);assert.equal(vpn.paused(60099),true);
    assert.equal(vpn.paused(60100),false);
    vpn.update(true,61000);vpn.enabled=false;
    assert.equal(vpn.paused(61001),false);
    assert.equal(classify({error:"getaddrinfo ENOTFOUND"}),"dns");
    assert.equal(classify({httpStatus:403}),"http");
    assert.equal(classify({status:"timeout"}),"timeout");
    const series=await checkSites({checkSite:async()=>({httpStatus:200,latencyMs:1})});
    assert.equal(series.results.length,3);
    assert.equal(series.results[0].host,"www.instagram.com");
    const unreachable=await checkSites({checkSite:async()=>({status:"timeout",error:"timeout"})},{tcpReachable:async()=>({reachable:false,dnsError:false,ips:["203.0.113.7"],open:[]})});
    assert.equal(unreachable.results[0].stage,"tcp");
    assert.equal(unreachable.results[0].ip,"203.0.113.7");
    const reachable=await checkSites({checkSite:async()=>({status:"timeout",error:"timeout"})},{tcpReachable:async()=>({reachable:true,dnsError:false,ips:["203.0.113.7"],open:["203.0.113.7"]})});
    assert.equal(reachable.results[0].stage,"timeout");
    assert.equal(reachable.results[0].ip,"203.0.113.7");
    const history=new HealthHistory({projectRoot});
    const now=Date.now();
    const point=(days,ms,active=true)=>({at:new Date(now-days*86400000).toISOString(),engineRunning:active,avgLatencyMs:ms,passed:3,total:4});
    history.points=[point(31,2),point(30,40),point(7,null),point(1,20),point(0,200,false)];
    assert.deepEqual(history.list("network",now),[
      {days:1,count:1,passed:3,total:4,avgLatencyMs:20},
      {days:7,count:2,passed:6,total:8,avgLatencyMs:20},
      {days:30,count:3,passed:9,total:12,avgLatencyMs:30}
    ]);
    history.points=[{...point(1,1),profileName:"A"},{...point(0,1),profileName:"A"},
      {...point(0,2),profileName:"B",passed:4},{...point(2,1),profileName:"C"},
      {...point(0,1,false),profileName:"D"}];
    assert.deepEqual(history.list("ranking",now),[{name:"B",passed:4,total:4},{name:"A",passed:6,total:8}]);
    history.points=Array.from({length:4320},(_,i)=>point(0,i));
    const compact=history.list("dashboard");
    assert.equal(compact.count,4320);
    assert.equal(compact.recent.length,72);
    assert.equal(compact.recent.at(-1).avgLatencyMs,4319);
    assert.equal(history.list().length,4320);
    const pendingHistory=history.persist();
    assert.equal(history.persist(),pendingHistory);
    await pendingHistory;
    assert.equal(JSON.parse(await fs.readFile(history.filePath,"utf8")).length,4320);
    await history.clear();
    assert.equal(await fs.readFile(history.filePath,"utf8"),"[]");
    assert.equal(desktop.normalize({}).startInTray,false);
    assert.equal(desktop.normalize({}).softwareRendering,false);
    assert.throws(()=>desktop.normalize({startInTray:"yes"}));
    const reaction=new AutoReaction({onLog(){},initialSettings:{enabled:true}});
    const timer=reaction.timer;
    reaction.configure({intervalMs:15000});
    assert.notEqual(reaction.timer,timer);
    reaction.stop();
    let restarts=0;
    const gated=new AutoReaction({
      initialSettings:{enabled:true,action:"restart",failureThreshold:1},
      paused:()=>true,onLog(){},loadTargets:()=>[],
      healthCheck:{check:async()=>({failed:1,total:1})},
      processManager:{getStatus:async()=>({state:"running",profileId:"auto"}),start:async()=>restarts++}
    });
    try {await gated.checkNow();assert.equal(restarts,0)}
    finally {gated.stop()}
    await fs.writeFile(store.filePath, JSON.stringify({healthTimeoutMs:5500,quiet:"false"}));
    assert.equal((await store.load()).quiet,false);
    assert.equal(store.get().gameMode,false);
    await Promise.all([store.save({gameMode:true}),store.save({quiet:true})]);
    const restored = await new SettingsStore({projectRoot}).load();
    assert.ok(restored.gameMode && restored.quiet);
    assert.equal(restored.healthTimeoutMs,5500);
    await fs.writeFile(store.filePath,"{broken");
    const recovered=await new SettingsStore({projectRoot}).load();
    assert.equal(recovered.healthTimeoutMs,5500);
    assert.ok(recovered.gameMode);
    assert.equal(desktop.normalize({games:" A.exe , A, B.exe"}).games,"A,B");
    assert.throws(()=>desktop.normalize({games:"C:\\temp\\test.exe"}));
    assert.throws(()=>desktop.normalize({startAt:"29:61"}));
    assert.throws(()=>desktop.normalize({shortcut:"Ctrl+Delete"}));
    const first=desktop.sample("20|10|0|1|Wi-Fi",undefined,[],1000);
    const second=desktop.sample("1000020|500010|0|1|Wi-Fi",first,[],3000);
    assert.equal(second.down,4);
    assert.equal(second.up,2);
    assert.equal(desktop.sample("1000021|500020|0|1|Ethernet",second,[],4000).up,0);
    const nic=Buffer.from("Сеть|1").toString("base64");
    const start=desktop.sample(`20|10|0|1|Wi-Fi|1500|${nic},20,10,0`,null,[],1000);
    const end=desktop.sample(`9000000|999|2|2|Wi-Fi + Virtual|1280, 1500|${nic},1000020,10,2;VlBO,7999980,989,0`,start,[],3000);
    assert.equal(end.down,4);
    assert.equal(end.adapters[1].down,0);
    assert.deepEqual(desktop.sessionSummary(start,end),{start:1000,end:3000,partial:true,adapters:[{name:"Сеть|1",rx:1000000,tx:0,dropped:2}]});
    const reset=desktop.sample(`1|0|0|1|Wi-Fi|1500|${nic},1,0,0`,end,[],4000);
    assert.equal(reset.down,0);
    assert.deepEqual(desktop.sessionSummary(end,reset).adapters,[]);
    await fs.cp(path.resolve(__dirname,"../resources/config"),path.join(projectRoot,"config"),{recursive:true});
    const profiles=new ProfileStore({projectRoot});
    const original=(await profiles.list())[0];
    await profiles.importCopies({version:1,profiles:[original]});
    const before=await profiles.list();
    await assert.rejects(profiles.importCopies({version:1,profiles:[original,{...original,enabledProfiles:[]}]}));
    assert.deepEqual(await profiles.list(),before);
    const custom=before.find(p=>!p.builtin);
    const alternative=before.find(p=>p.builtin&&p.id!==custom.basePresetId&&p.enabledProfiles.length>1);
    const subset=alternative.enabledProfiles.slice(0,1);
    await profiles.update(custom.id,{basePresetId:alternative.id,enabledProfiles:subset});
    assert.deepEqual((await profiles.list()).find(p=>p.id===custom.id).enabledProfiles,subset);
    const snapshot=await new SnapshotManager({projectRoot}).create("test");
    assert.ok(snapshot.files.some(f=>f.path==="core/profiles.json"));
    const safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
    const router=new RouterManager({projectRoot,safeStorage,onLog:()=>{}});
    await router.configure({password:"test-only",passphrase:"test-passphrase"});
    assert.ok(!(await fs.readFile(router.filePath,"utf8")).includes("test-only"));
    const reread=new RouterManager({projectRoot,safeStorage,onLog:()=>{}});
    await reread.load();
    assert.equal(reread.getPublicConfig().password,"");
    assert.equal(reread.getConfig().password,"test-only");
    assert.equal(reread.getConfig().passphrase,"test-passphrase");
    const handlers = {};
    const processManager = {
      child: {}, getSettings:()=>store.get(), currentStatus:()=>({state:"running"}),
      getLogs:()=>({entries:[{level:"info", message:"sensitive"}]})
    };
    await assert.rejects(ProcessManager.prototype.start.call(processManager,"auto"),/Играю/);
    workspace.register({handle:(id,fn)=>handlers[id]=fn},{store,processManager});
    const preload = await fs.readFile(path.join(base,"preload.js"),"utf8");
    for (const name of Object.keys(handlers)) {
      const args = name === "workspace:dismiss" ? ", tag" : "";
      assert.ok(preload.includes(`invoke("${name}"${args})`), name);
    }
    assert.ok(preload.includes('subscribe("workspace:noticeChanged", callback)'));
    assert.equal(handlers["workspace:notice"](), null);
    assert.throws(handlers["workspace:release"],/Играю/);
    assert.ok(!JSON.stringify(handlers["workspace:diagnostics"]()).includes("sensitive"));
    assert.ok(workspace.newer("v1.10.0","1.3.0"));
    assert.ok(!workspace.newer("v1.2","1.3.0"));
    assert.throws(()=>workspace.newer("latest","1.3.0"));
    store.persist = async()=>{ throw new Error("disk"); };
    await assert.rejects(store.save({quiet:false}),/disk/);
    assert.equal(store.get().quiet,true);
  } finally { await fs.rm(projectRoot,{recursive:true,force:true}); }
};
