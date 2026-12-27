// Run with a separate development Electron, never from an installed application.
const {app,BrowserWindow,globalShortcut,Menu}=require("electron");
const {once}=require("node:events");
const path=require("node:path"),fs=require("node:fs"),os=require("node:os");
const assert=require("node:assert/strict");
assert(!app.isPackaged);
if(process.argv.includes("--software"))app.disableHardwareAcceleration();
const benchmark=process.argv.includes("--benchmark");
const speed=process.argv.includes("--speed");
const reference=speed&&process.argv.find(arg=>arg.startsWith("--reference="));
const root=reference?path.resolve(reference.slice("--reference=".length)):path.resolve(__dirname,"..");
const testDns=speed&&process.argv.includes("--mock-dns");
const profile=process.argv.includes("--vector")?"vector":"auto";
const archive=process.argv.includes("--source")?path.join(root,"app-extracted"):path.join(root,"build","app.asar");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"pz-window-"));
const service=name=>require(path.join(archive,"dist/electron/electron/services",name));
const deadline=setTimeout(()=>app.exit(3),40000);
let memory;
// Optional test-only sampling. Production only requests this while Network is open.
function traceMemory(){
  const {Monitor,memorySample}=service("desktop");
  const monitor=new Monitor(path.join(temp,"assets","PzMonitor.exe"),archive);
  let busy=false;
  memory={monitor,count:0,peak:0,workingSetPeak:0};
  memory.timer=setInterval(async()=>{
    if(busy||!app.isReady())return;
    busy=true;
    try{
      const metrics=app.getAppMetrics();
      const raw=await monitor.request("memory:"+metrics.map(item=>item.pid).join(","));
      const result=memorySample(raw,metrics);
      if(result.privateMiB!=null){
        memory.count++;
        memory.peak=Math.max(memory.peak,result.privateMiB);
        memory.workingSetPeak=Math.max(memory.workingSetPeak,result.memory);
        memory.last=result.privateMiB;
      }
    }catch(error){if(memory.timer)console.error(error.message)}
    finally{busy=false}
  },100);
}
const measure=async()=>{
  app.getAppMetrics();
  await new Promise(resolve=>setTimeout(resolve,3000));
  const metrics=app.getAppMetrics();
  const cpu=metrics.reduce((sum,p)=>sum+Math.max(0,p.cpu.percentCPUUsage),0);
  const total=key=>Math.round(metrics.reduce((sum,p)=>sum+p.memory[key],0)/1024);
  return {workingSetMiB:total("workingSetSize"),commitMiB:total("privateBytes"),
    ...(memory?{residentPrivateMiB:memory.last,sampledPrivatePeakMiB:memory.peak}:{}),
    cpuPercent:cpu.toFixed(3),
    processes:metrics.map(p=>`${p.type}:${Math.round(p.memory.workingSetSize/1024)}`).join(", ")};
};
async function open(trigger){
  const created=once(app,"browser-window-created");
  trigger();
  const [,w]=await created;
  const wc=w.webContents;
  wc.on("console-message",(_,level,text)=>{if(level>=3)console.error(text.slice(0,200))});
  await once(wc,"did-finish-load");
  const rendered=await wc.executeJavaScript(`new Promise(done=>{
    const ready=()=>{if(document.querySelector(".power-button")){observer.disconnect();done(document.querySelectorAll("aside nav button").length)}};
    const observer=new MutationObserver(ready);observer.observe(document.body,{subtree:true,childList:true});ready();
  })`);
  assert.equal(rendered,6);
  return w;
}
async function test(){
  for(const name of ["config","assets"])fs.cpSync(path.join(root,"resources",name),path.join(temp,name),{recursive:true});
  fs.cpSync(path.join(root,"resources/runtime/lists"),path.join(temp,"runtime/lists"),{recursive:true});
  fs.mkdirSync(path.join(temp,"core"));
  if(process.argv.includes("--history"))require("./benchmark.cjs").seedHistory(path.join(temp,"core/history.json"));
  fs.writeFileSync(path.join(temp,"portable.flag"),"");
  fs.writeFileSync(path.join(temp,"core/settings.json"),JSON.stringify({autoStart:false,autoStartEngine:false,
    ...(speed?{presetId:profile,dnsBypass:testDns}:{})}));
  Object.defineProperty(app,"isPackaged",{value:true});
  Object.defineProperty(process,"resourcesPath",{value:temp});
  app.getAppPath=()=>archive;
  app.getVersion=()=>require(path.join(archive,"package.json")).version;
  app.setLoginItemSettings=()=>assert.fail("Unexpected login settings change");
  globalShortcut.register=()=>false;
  const pm=service("processManager").ProcessManager.prototype;
  let manager;
  service("autoBypass").AutoBypass.prototype.start=()=>{};
  const dns=service("dnsBypass").DnsBypass.prototype;
  let probes=0, children=0, reads=0, installs=0;
  if(speed){
    // Measure real renderer, IPC, configuration and read-only Windows queries.
    // There is no engine binary here; only the spawn event is simulated.
    const cp=require("node:child_process"), spawn=cp.spawn;
    const executable=path.join(temp,"runtime/bin/zaiq-engine.exe");
    fs.mkdirSync(path.dirname(executable));
    fs.writeFileSync(executable,"");
    cp.spawn=function(file,...args){
      if(file!==executable)return spawn.call(this,file,...args);
      const child=Object.assign(new (require("node:events").EventEmitter)(),{pid:++children,exitCode:null});
      child.kill=()=>{child.exitCode=0;child.emit("exit",0)};
      queueMicrotask(()=>child.emit("spawn"));
      return child;
    };
    pm.stopWinDivertService=async()=>{};
    pm.killPid=()=>assert.fail("unexpected process termination");
    const restore=dns.restore;
    const hosts=path.join(temp,"hosts");
    fs.writeFileSync(hosts,"# sandbox");
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const resolved=new Set();
    dns.restore=function(){
      this.systemDns=false;
      this.hostsPath=hosts;
      this.resolveDoh=async name=>{
        if(!resolved.has(name))await wait(50);
        resolved.add(name);
        return ["192.0.2.1"];
      };
      return restore.call(this);
    };
    dns.removeNrpt=async()=>{
      reads++;
      await require("node:util").promisify(cp.execFile)("powershell.exe",[
        "-NoProfile","-NonInteractive","-Command","Get-DnsClientNrptRule -ErrorAction Stop | Out-Null"
      ],{windowsHide:true,timeout:6000});
      return false;
    };
    dns.applyNrpt=async()=>{installs++;assert(testDns);await wait(300);return true};
    dns.flushDns=async()=>{};
    service("healthCheck").HealthCheck.prototype.checkTarget=async target=>{
      probes++;
      await wait(100);
      return {...target,status:"ok",latencyMs:100};
    };
  }else{
    pm.getStatus=async function(){manager=this;return this.currentStatus()};
    pm.start=()=>assert.fail("Engine must stay stopped");
    dns.restore=async()=>{};
    dns.apply=()=>assert.fail("Unexpected system DNS change");
  }
  service("tiktokBypass").TikTokBypass.prototype.enable=()=>assert.fail("Unexpected proxy startup");
  const tg=service("tgwsProxyManager").TgWsProxyManager.prototype;
  tg.autoStart=tg.shutdown=async()=>{};
  tg.getStatus=async()=>({state:"stopped"});
  const buildMenu=Menu.buildFromTemplate;
  const updates=process.argv.includes("--updates");
  let openProfiles,openRelease,checks=0,wake;
  const notified=new Promise(resolve=>{wake=resolve});
  global.fetch=async url=>{
    assert.equal(url,"https://api.github.com/repos/JarzyUndead/PhantomZaiq/releases/latest");
    checks++;
    return {ok:true,json:async()=>({tag_name:updates?"v100.1.0":"v1.0.0"})};
  };
  if(updates){
    const {Notification,shell}=require("electron");
    Notification.isSupported=()=>true;
    Notification.prototype.show=function(){wake(this.title)};
    Notification.prototype.close=()=>{};
    shell.openExternal=()=>assert.fail("No release should open automatically");
    const watcher=service("workspace").ReleaseWatcher.prototype;
    const schedule=watcher.schedule;
    watcher.schedule=function(ms){return schedule.call(this,ms===15000?250:ms)};
  }
  Menu.buildFromTemplate=function(template){
    const navigation=template.find(item=>item.label==="Перейти");
    if(navigation){
      openRelease=template.find(item=>item.label?.includes("открыть релиз"))?.click;
      openProfiles=navigation.submenu.find(item=>item.label==="Профили").click;
    }
    return buildMenu.call(this,template);
  };
  if(process.argv.includes("--maintenance")){
    const prefs=path.join(temp,"portable-data","desktop-v2.json");
    fs.mkdirSync(path.dirname(prefs),{recursive:true});
    fs.writeFileSync(prefs,"broken");
    fs.writeFileSync(prefs+".bak",JSON.stringify({palette:"Ocean",watchSeconds:0}));
  }
  const trayStart=process.argv.includes("--tray-start");
  const softwareRendering=process.argv.includes("--soft-pref");
  if(trayStart||softwareRendering){
    const dir=path.join(temp,"portable-data");
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,"desktop-v2.json"),JSON.stringify({startInTray:trayStart,softwareRendering}));
    if(process.argv.includes("--recovery"))fs.writeFileSync(path.join(dir,"session-v2"),"test");
  }
  const began=performance.now();
  const start=()=>require(path.join(archive,"dist/electron/electron/main.js"));
  if(process.argv.includes("--memory"))traceMemory();
  let first;
  if(trayStart&&!process.argv.includes("--recovery")){
    let ready;
    const initialized=new Promise(resolve=>{ready=resolve});
    globalShortcut.register=()=>{ready();return false};
    const entered=performance.now();
    start();
    await initialized;
    if(speed){
      assert.equal(BrowserWindow.getAllWindows().length,0);
      console.log("TIMINGS",JSON.stringify({version:app.getVersion(),tray:Math.round(performance.now()-entered)}));
      clearTimeout(deadline);
      app.quit();
      return;
    }
    if(benchmark)console.log("Main to tray (ms)",Math.round(performance.now()-entered));
    else console.log("Tray ready (ms)",Math.round(process.uptime()*1000));
    console.log("Tray startup",await measure());
    assert.equal(BrowserWindow.getAllWindows().length,0);
    if(updates){
      assert.match(await notified,/v100\.1\.0/);
      assert.equal(typeof openRelease,"function");
      assert.equal(checks,1);
    }
    const openedAt=performance.now();
    first=await open(()=>app.emit("second-instance"));
    console.log("Dashboard from tray (ms)",Math.round(performance.now()-openedAt));
  }else first=await open(start);
  if(!trayStart||process.argv.includes("--recovery"))console.log("Dashboard ready (ms)",Math.round(process.uptime()*1000));
  assert.equal((await first.webContents.executeJavaScript("window.zaiqAPI.desktop.outages()")).mode,"off");
  assert.equal(app.getPath("userData"),path.join(temp,"portable-data"));
  if(speed){
    const js=code=>first.webContents.executeJavaScript(code);
    await js(`new Promise(done=>{
      const ready=()=>document.querySelector(".power-button:enabled")?done(true):requestAnimationFrame(ready);
      ready();
    })`);
    const elapsed=from=>Math.round(performance.now()-from);
    const result={version:app.getVersion(),testDns,profile,dashboard:elapsed(began)};
    const next=profile==="auto"?"vector":"auto";
    for (const stage of ["first","repeat"]){
      const before=performance.now();
      const state=await js(`window.zaiqAPI.process.start("${profile}")`);
      assert.equal(state.state,"running");
      assert.equal(state.profileId,profile);
      result[stage]=elapsed(before);
      if(stage==="first"){
        result.fromLaunch=elapsed(began);
        const run=await js(`(async()=>{
          const api=window.zaiqAPI;
          const before=performance.now();
          let partial=null;
          const off=api.health.onProgress?.(p=>{
            if(partial===null&&p?.categories.length)partial=Math.round(performance.now()-before);
          });
          const report=await api.health.check({timeoutMs:4000});
          off?.();
          return {partial,check:report.durationMs,passed:report.passed};
        })()`);
        Object.assign(result,run);
        assert.equal(result.passed,63);
        assert.equal(probes,63);
        const switching=performance.now();
        assert.equal((await js(`window.zaiqAPI.process.start("${next}")`)).profileId,next);
        result.switchProfile=elapsed(switching);
      }
      if(stage==="repeat"&&process.argv.includes("--check-merge")){
        const checks=await js(`(async()=>{
          const api=window.zaiqAPI;
          const count=async()=>(await api.history.list("dashboard")).count;
          const before=await count();
          const reports=await Promise.all([api.health.check(),api.health.check({timeoutMs:4000})]);
          const after=await count();
          const started=new Promise(resolve=>{
            const off=api.health.onProgress(p=>{if(p){off();resolve()}});
          });
          const cancelled=api.health.check().then(report=>report===null);
          await started;
          await api.settings.save({gameMode:true});
          const aborted=await cancelled;
          await api.settings.save({gameMode:false});
          return {before,after,aborted,final:await count(),same:reports[0].startedAt===reports[1].startedAt};
        })()`);
        assert.deepEqual(checks,{before:1,after:2,aborted:true,final:2,same:true});
        assert.equal(probes,2*63+16);
        console.log("Two IPC calls, one history entry; interrupted by game mode OK");
      }
      const stop=performance.now();
      assert.equal((await js("window.zaiqAPI.process.stop()")).state,"stopped");
      if(stage==="first")result.stop=elapsed(stop);
    }
    assert.equal(children,3);
    if(!reference)assert.equal(installs,testDns?2:0);
    assert.equal(fs.readFileSync(path.join(temp,"hosts"),"utf8"),"# sandbox");
    console.log("TIMINGS",JSON.stringify({...result,reads,installs}));
    clearTimeout(deadline);
    app.quit();
    return;
  }
  if(updates){
    const js=code=>first.webContents.executeJavaScript(code);
    assert.equal(await js("window.zaiqAPI.app.updateNotice().then(info=>info.latest)"),"v100.1.0");
    await js("window.zaiqAPI.app.dismissUpdate('v100.1.0')");
    assert.equal(await js("window.zaiqAPI.app.updateNotice()"),null);
    assert.equal(openRelease,undefined);
    assert.equal(await js("window.zaiqAPI.desktop.save({autoUpdates:false}).then(p=>p.autoUpdates)"),false);
    assert.equal(await js("window.zaiqAPI.app.release().then(info=>info.update)"),true);
    assert.equal(checks,2);
    console.log("Update in tray, notification, menu, dismissal and manual release check OK");
  }
  let blocked=false;
  first.webContents.emit("will-navigate",{preventDefault(){blocked=true}},"https://external.example/");
  assert.equal(blocked,true);
  blocked=false;
  first.webContents.emit("will-navigate",{preventDefault(){blocked=true}},first.webContents.getURL()+"?classic");
  assert.equal(blocked,false);
  if(process.argv.includes("--services")){
    const result=await first.webContents.executeJavaScript(`(async()=>{
      const {settings,targets}=window.zaiqAPI;
      const all=[...new Set((await targets.list()).targets.map(t=>t.category))];
      const refused=await settings.save({disabledCategories:all}).then(()=>false,()=>true);
      const saved=await settings.save({disabledCategories:[" Discord ","discord","unknown-category"]});
      const restored=await settings.save({disabledCategories:[]});
      return {refused,disabled:saved.disabledCategories,restored:restored.disabledCategories};
    })()`);
    assert.deepEqual(result,{refused:true,disabled:["discord"],restored:[]});
    console.log("Service toggles, category validation and navigation guard OK");
  }
  if(!benchmark&&!process.argv.includes("--source"))assert.deepEqual(await first.webContents.executeJavaScript("window.zaiqAPI.desktop.verify()"),[]);
  if(process.argv.includes("--maintenance")){
    const exec=code=>first.webContents.executeJavaScript("window.zaiqAPI.desktop."+code);
    assert.equal(await exec("prefsState()"),"restored");
    assert.equal((await exec("get()")).palette,"Ocean");
    const monitor=path.join(temp,"assets","PzMonitor.exe");
    const original=fs.readFileSync(monitor);
    try{
      fs.writeFileSync(monitor,"invalid");
      assert.deepEqual(await exec("verify()"),["assets/PzMonitor.exe"]);
      await assert.rejects(exec("sample()"),/SHA-256/);
    }finally{fs.writeFileSync(monitor,original)}
    const dialog=require("electron").dialog;
    const choose=dialog.showOpenDialog;
    try{
      dialog.showOpenDialog=async()=>({canceled:false,filePaths:[monitor]});
      const digest=require("node:crypto").createHash("sha256").update(original).digest("hex");
      assert.equal((await exec(`checkPackage("${digest}")`)).match,true);
    }finally{dialog.showOpenDialog=choose}
    console.log("Settings recovery, monitor integrity and file verification OK");
  }
  console.log("Open",await measure());
  console.log("Idle",await measure());
  if(memory){
    const sample=await first.webContents.executeJavaScript("window.zaiqAPI.desktop.memory()");
    assert(sample.privateMiB>0&&sample.commitMiB>0&&sample.privateMiB<=sample.memory);
    console.log("Windows memory via IPC",sample);
  }
  if(process.argv.includes("--layout")){
    await first.webContents.executeJavaScript(`(async()=>{
      const canvas=document.createElement("canvas");
      const cover=canvas.toDataURL("image/webp");
      await window.zaiqAPI.desktop.save({cover,glow:0,cards:"services,history,-extras"});
    })()`);
  }
  const closed=once(first,"closed");
  await first.webContents.executeJavaScript("void window.zaiqAPI.app.window.release()");
  await closed;
  assert.equal(BrowserWindow.getAllWindows().length,0);
  console.log("Tray",await measure());
  if(memory){
    clearInterval(memory.timer);
    memory.timer=null;
    memory.monitor.close();
    console.log("Memory samples",memory.count,"peak resident private MiB",memory.peak,"peak summed working sets MiB",memory.workingSetPeak);
    assert(memory.count>10&&memory.peak>0&&memory.peak<=memory.workingSetPeak);
  }
  const second=await open(()=>app.emit("second-instance"));
  assert.notEqual(first,second);
  console.log("Reopened",await second.webContents.executeJavaScript("window.zaiqAPI.app.info().then(i=>i.version)"));
  if(process.argv.includes("--peak")){
    const result=await second.webContents.executeJavaScript(`(async()=>{
      const wait=fn=>new Promise(resolve=>{
        const check=()=>{const hit=fn();if(hit)resolve(hit);else requestAnimationFrame(check)};
        check();
      });
      document.querySelector("aside nav button:nth-child(5)").click();
      const details=await wait(()=>document.querySelector(".memory-details"));
      details.open=true;
      const button=await wait(()=>details.querySelector(".memory-peak button:enabled"));
      const text=button.textContent;
      button.click();
      await wait(()=>button.textContent!==text);
      await wait(()=>button.textContent===text);
      const result=details.querySelector(".memory-peak p")?.textContent;
      document.querySelector("aside nav button:first-child").click();
      return result;
    })()`);
    console.log("15 s memory capture",result);
    assert(Number(result?.match(/\((\d+)\)/)?.[1])>70);
  }
  if(benchmark&&!process.argv.includes("--source"))assert.deepEqual(await second.webContents.executeJavaScript("window.zaiqAPI.desktop.verify()"),[]);
  if(process.argv.includes("--history")){
    const history=new (service("healthHistory").HealthHistory)({projectRoot:temp,onLog:assert.fail});
    const before=fs.readFileSync(history.filePath);
    await history.load();
    assert.equal(history.list().length,4320);
    await history.persist();
    assert(before.equals(fs.readFileSync(history.filePath)));
    assert.equal(await second.webContents.executeJavaScript('window.zaiqAPI.history.list("dashboard").then(view=>view.count)'),4320);
    console.log("Full history in Electron: read, IPC and byte-for-byte save OK");
  }
  if(process.argv.includes("--logs")){
    const wc=second.webContents;
    const exec=js=>wc.executeJavaScript(js);
    const watch=async (enabled,action)=>{
      const event=once(wc.ipc,"logs:watch");
      await action();
      assert.equal((await event)[1],enabled);
    };
    const displayed=async text=>exec(`new Promise(done=>{
      const ready=()=>{
        const log=document.querySelector(".system-log");
        if(log?.textContent.includes(${JSON.stringify(text)})){observer.disconnect();done(log.textContent.split("\\n").length)}
      };
      const observer=new MutationObserver(ready);
      observer.observe(document.body,{subtree:true,childList:true,characterData:true});ready();
    })`);
    const api="window.zaiqAPI";
    const editor=await exec(`${api}.profiles.editor()`);
    assert.deepEqual(editor.profiles,await exec(`${api}.profiles.list()`));
    assert(editor.presets.length>0&&editor.presets[0].profiles.length>0&&!editor.presets[0].args);
    assert.deepEqual(await exec(`Promise.all([${api}.settings.get(),${api}.settings.get()]).then(([a,b])=>[a.presetId,b.presetId])`),
      Array(2).fill(await exec(`${api}.settings.get().then(s=>s.presetId)`)));
    await watch(true,()=>exec('document.querySelector("aside nav button:nth-child(4)").click()'));
    await exec(`${api}.logs.list(1)`);
    for(let i=1;i<=600;i++)manager.log("info",`load-${i}-end`);
    assert.equal(await displayed("load-600-end"),400);
    await watch(false,()=>second.hide());
    manager.log("info","while-hidden");
    const visible=watch(true,()=>second.show());
    await visible;
    assert.equal(await displayed("while-hidden"),400);
    await exec('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("Очистить журнал")).click()');
    await displayed("Нет записей");
    await watch(false,()=>exec('document.querySelector("aside nav button:first-child").click()'));
    await watch(true,()=>exec(`window.rows=[];window.unsubscribe=${api}.logs.onEntry(row=>window.rows.push(row.message));void 0`));
    const received=exec(`new Promise(done=>{const off=${api}.logs.onBatch(batch=>{off();done(batch.map(row=>row.message))})})`);
    await exec(`${api}.logs.list(1)`);
    manager.log("info","legacy-1");
    manager.log("info","legacy-2");
    assert.deepEqual(await received,["legacy-1","legacy-2"]);
    assert.deepEqual(await exec("window.rows"),["legacy-1","legacy-2"]);
    await watch(false,()=>exec("window.unsubscribe();window.unsubscribe()"));
    console.log("Profile editor, batched and legacy logs, 400 row cap, visibility, clear and unsubscribe OK");
  }
  if(process.argv.includes("--layout")){
    await second.webContents.executeJavaScript(`new Promise(done=>{
      const check=()=>{
        const hero=document.querySelector('.pz-hero[data-cover="true"]');
        if(hero&&getComputedStyle(hero).backgroundImage.includes("data:image/webp")&&
           hero.style.getPropertyValue("--glow")==="0"&&!document.querySelector(".pz-extras")&&
           document.querySelector(".pz-dash-services:first-child"))done(true);
        else requestAnimationFrame(check);
      };check();
    })`);
    console.log("Cover, glow and layout restored OK");
  }
  if(process.argv.includes("--game")){
    const result=await second.webContents.executeJavaScript(`(async()=>{
      const {settings,desktop}=window.zaiqAPI;
      await settings.save({gameMode:true});
      const paused=await desktop.ping().then(()=>false,()=>true);
      await settings.save({gameMode:false});
      const sample=await desktop.sample();
      return {paused,count:sample.adapters.length,summary:!!sample.lastSession};
    })()`);
    assert(result.paused&&result.summary);
    console.log("Game mode",result);
  }
  if(process.argv.includes("--idle")){
    const wc=second.webContents;
    await wc.executeJavaScript(`(async()=>{
      await window.zaiqAPI.desktop.save({idleMinutes:5});
      localStorage.setItem("zaiq.onboarding.done.v1","1");
    })()`);
    const loaded=once(wc,"did-finish-load");
    wc.reload();
    await loaded;
    await wc.executeJavaScript(`new Promise(done=>{
      const check=()=>document.querySelector('main[data-idle-safe="true"]')?done(true):requestAnimationFrame(check);
      check();
    })`);
    const hide=()=>{
      const original=global.setTimeout;
      global.setTimeout=(fn,ms,...args)=>original(fn,ms===300000?250:ms,...args);
      try{second.hide()}finally{global.setTimeout=original}
    };
    await wc.executeJavaScript("document.body.dataset.dirty='true'");
    hide();
    await new Promise(resolve=>setTimeout(resolve,700));
    assert(!second.isDestroyed());
    second.show();
    await wc.executeJavaScript("delete document.body.dataset.dirty");
    const released=once(second,"closed");
    hide();
    await released;
    console.log("Automatic release and draft guard OK");
    assert.equal(typeof openProfiles,"function");
    const next=once(app,"browser-window-created");
    openProfiles();
    const [,third]=await next;
    await once(third.webContents,"did-finish-load");
    await third.webContents.executeJavaScript(`new Promise(done=>{
      const check=()=>document.querySelector('aside nav button:nth-child(2)[aria-current="page"]')?done(true):requestAnimationFrame(check);
      check();
    })`);
    console.log("Tray navigation OK");
  }
  clearTimeout(deadline);
  app.quit();
}
test().catch(error=>{console.error(error);app.exit(1)});
