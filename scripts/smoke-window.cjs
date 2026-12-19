// Run with a separate development Electron, never from an installed application.
const {app,BrowserWindow,globalShortcut,Menu}=require("electron");
const {once}=require("node:events");
const path=require("node:path"),fs=require("node:fs"),os=require("node:os");
const assert=require("node:assert/strict");
assert(!app.isPackaged);
if(process.argv.includes("--software"))app.disableHardwareAcceleration();
const root=path.resolve(__dirname,"..");
const archive=process.argv.includes("--source")?path.join(root,"app-extracted"):path.join(root,"build","app.asar");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"pz-window-"));
const service=name=>require(path.join(archive,"dist/electron/electron/services",name));
const deadline=setTimeout(()=>app.exit(3),40000);
const measure=async()=>{
  app.getAppMetrics();
  await new Promise(resolve=>setTimeout(resolve,3000));
  const metrics=app.getAppMetrics();
  const cpu=metrics.reduce((sum,p)=>sum+Math.max(0,p.cpu.percentCPUUsage),0);
  const total=key=>Math.round(metrics.reduce((sum,p)=>sum+p.memory[key],0)/1024);
  return {workingSetMiB:total("workingSetSize"),privateMiB:total("privateBytes"),cpuPercent:cpu.toFixed(3),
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
  fs.mkdirSync(path.join(temp,"core"));
  fs.writeFileSync(path.join(temp,"portable.flag"),"");
  fs.writeFileSync(path.join(temp,"core/settings.json"),JSON.stringify({autoStart:false,autoStartEngine:false}));
  Object.defineProperty(app,"isPackaged",{value:true});
  Object.defineProperty(process,"resourcesPath",{value:temp});
  app.getAppPath=()=>archive;
  app.getVersion=()=>require(path.join(archive,"package.json")).version;
  app.setLoginItemSettings=()=>assert.fail("Unexpected login settings change");
  globalShortcut.register=()=>false;
  const pm=service("processManager").ProcessManager.prototype;
  pm.getStatus=async function(){return this.currentStatus()};
  pm.start=()=>assert.fail("Engine must stay stopped");
  service("autoBypass").AutoBypass.prototype.start=()=>{};
  const tg=service("tgwsProxyManager").TgWsProxyManager.prototype;
  tg.autoStart=tg.shutdown=async()=>{};
  tg.getStatus=async()=>({state:"stopped"});
  const buildMenu=Menu.buildFromTemplate;
  let openProfiles;
  Menu.buildFromTemplate=function(template){
    const navigation=template.find(item=>item.label==="Перейти");
    if(navigation)openProfiles=navigation.submenu.find(item=>item.label==="Профили").click;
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
  const start=()=>require(path.join(archive,"dist/electron/electron/main.js"));
  let first;
  if(trayStart&&!process.argv.includes("--recovery")){
    let ready;
    const initialized=new Promise(resolve=>{ready=resolve});
    globalShortcut.register=()=>{ready();return false};
    start();
    await initialized;
    console.log("Tray ready (ms)",Math.round(process.uptime()*1000));
    console.log("Tray startup",await measure());
    assert.equal(BrowserWindow.getAllWindows().length,0);
    const openedAt=performance.now();
    first=await open(()=>app.emit("second-instance"));
    console.log("Dashboard from tray (ms)",Math.round(performance.now()-openedAt));
  }else first=await open(start);
  if(!trayStart||process.argv.includes("--recovery"))console.log("Dashboard ready (ms)",Math.round(process.uptime()*1000));
  assert.equal((await first.webContents.executeJavaScript("window.zaiqAPI.desktop.outages()")).mode,"off");
  assert.equal(app.getPath("userData"),path.join(temp,"portable-data"));
  if(!process.argv.includes("--source"))assert.deepEqual(await first.webContents.executeJavaScript("window.zaiqAPI.desktop.verify()"),[]);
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
  const second=await open(()=>app.emit("second-instance"));
  assert.notEqual(first,second);
  console.log("Reopened",await second.webContents.executeJavaScript("window.zaiqAPI.app.info().then(i=>i.version)"));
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
