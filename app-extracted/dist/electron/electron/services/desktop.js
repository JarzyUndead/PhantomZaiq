"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const {loadPrefs,savePrefs,readPrefs,hashFile,checkPackage,manifest}=require("./maintenance");
const { performance } = require("node:perf_hooks");
const { Resolver } = require("node:dns/promises");
const {detect,ConnectionState,checkSites}=require("./connectivity");
const {Outages,intervals,compareFamilies}=require("./outages");
const defaults = {cards:"history,services,extras",glow:50,cover:"",startInTray:false,softwareRendering:false,palette:"Phantom",accent:"#b49aff",compact:false,eco:false,shortcut:"",games:"",startAt:"",stopAt:"",autoBackup:true,autoUpdates:true,opacity:100,vpnPause:true,watchSeconds:0,idleMinutes:0};

function normalize(input) {
    const p = {...defaults};
    for (const key of Object.keys(p)) {
        if (input?.[key] !== undefined) {
            if (typeof input[key] !== typeof p[key]) throw Error("Неверное значение: "+key);
            p[key] = input[key];
        }
    }
    if(!intervals.includes(p.watchSeconds))throw Error("Недопустимый интервал мониторинга");
    if(![0,5,15,30].includes(p.idleMinutes))throw Error("Недопустимое время выгрузки");
    if(!["Phantom","Ocean","Matrix","Crimson","AMOLED","Arctic","Sakura"].includes(p.palette))throw Error("Неизвестная палитра");
    if(p.cards.length>26||p.cards.split(",").map(key=>key.replace(/^-/,"")).sort().join(",")!=="extras,history,services")
        throw Error("Некорректный порядок карточек");
    if(!Number.isInteger(p.glow)||p.glow<0||p.glow>100)throw Error("Некорректное свечение");
    if(p.cover&&(p.cover.length>180000||!/^data:image\/webp;base64,UklGR[a-zA-Z0-9+/]+={0,2}$/.test(p.cover)))
        throw Error("Некорректная обложка");
    if (!/^#[a-f0-9]{6}$/i.test(p.accent) || !Number.isInteger(p.opacity) || p.opacity<45 || p.opacity>100)
        throw Error("Проверьте цвет и прозрачность");
    if (p.shortcut && !/^Control\+Alt\+[PQJM]$/.test(p.shortcut)) throw Error("Неизвестное сочетание");
    for(const time of [p.startAt,p.stopAt])
        if(time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error("Некорректное время");
    if(p.startAt && p.startAt===p.stopAt)throw Error("Время запуска и остановки совпадает");
    const games = [...new Set(p.games.split(",").map(s=>s.trim().replace(/\.exe$/i,"")).filter(Boolean))];
    if (games.length>12 || games.some(g=>!/^[\w][\w .-]{0,62}$/.test(g)))
        throw Error("Укажите до 12 имён игр латиницей, без пути");
    p.games=games.join(",");
    return p;
}

class Monitor {
    constructor(file,appPath) { this.file=file;this.appPath=appPath;this.queue=[];this.generation=0; }
    async imagesAbsent(images) {
        if (this.queue.length || !images.length || images.some(name=>!(/^[\w-]+\.exe$/i.test(name)))) return false;
        let timer;
        try {
            const names = images.map(name=>name.slice(0,-4)).join(",");
            const result = await Promise.race([
                this.request("games:"+names),
                new Promise(resolve=>{timer=setTimeout(()=>resolve(null),120)})
            ]);
            return result === "0";
        } finally { clearTimeout(timer); }
    }
    async request(command) {
        if(!this.child&&this.appPath){
            const generation=this.generation;
            const hashes=await manifest(this.appPath);
            if(await hashFile(this.file)!==hashes["assets/PzMonitor.exe"])throw Error("PzMonitor.exe: SHA-256");
            if(this.generation!==generation)throw Error("Монитор остановлен");
        }
        if(this.queue.length>4)return Promise.reject(Error("Монитор занят"));
        clearTimeout(this.idle);
        if(!this.child){
            const child = this.child = spawn(this.file,[],{windowsHide:true,stdio:["pipe","pipe","ignore"]});
            const fail=()=>{if(this.child===child)this.close()};
            child.once("error",fail);child.once("exit",fail);child.stdin.on("error",fail);
            createInterface({input:child.stdout}).on("line",line=>{
                if(child!==this.child)return;
                const job=this.queue.shift();
                if(!job)return;
                clearTimeout(job.timer);
                if(line==="error")job.reject(Error("Нет данных Windows"));
                else job.resolve(line);
                if(!this.queue.length)this.idle=setTimeout(()=>this.close(),18000);
            });
        }
        return new Promise((resolve,reject)=>{
            this.queue.push({resolve,reject,timer:setTimeout(()=>this.close(),7000)});
            this.child.stdin.write(command+"\n");
        });
    }
    close(){
        this.generation++;
        clearTimeout(this.idle);
        const child=this.child;
        this.child=null;
        child?.kill();
        for(const job of this.queue.splice(0)){
            clearTimeout(job.timer);
            job.reject(Error("Монитор Windows недоступен"));
        }
    }
}

function difference(row,old){
    if(!old||row.rx<old.rx||row.tx<old.tx||row.dropped<old.dropped)return null;
    return {name:row.name,rx:row.rx-old.rx,tx:row.tx-old.tx,dropped:row.dropped-old.dropped};
}
function sessionSummary(first,last){
    const adapters=last.adapters.map(row=>difference(row,first.adapters.find(a=>a.name===row.name))).filter(Boolean);
    return {start:first.time,end:last.time,adapters,partial:adapters.length!==first.adapters.length||adapters.length!==last.adapters.length};
}
function memorySample(privateBytes,metrics){
    const resident=privateBytes?.split(",").map(Number) ?? [];
    // A renderer can disappear between samples. Never mix private and total
    // working sets, or display a partial value as the application's total.
    const complete=metrics.length>0&&resident.length===metrics.length&&resident.every(n=>Number.isSafeInteger(n)&&n>0);
    const total=key=>Math.round(metrics.reduce((sum,m)=>sum+m.memory[key],0)/1024);
    return {
        memory:total("workingSetSize"),
        commitMiB:metrics.length>0&&metrics.every(m=>Number.isFinite(m.memory.privateBytes))?total("privateBytes"):undefined,
        privateMiB:complete?Math.round(resident.reduce((sum,n)=>sum+n,0)/1048576):undefined,
        processes:metrics.map((m,i)=>({type:m.type,mb:Math.round(m.memory.workingSetSize/1024),
            privateMiB:complete?Math.round(resident[i]/1048576):undefined}))
    };
}
function sample(raw,previous,metrics,now=Date.now()){
    const [rx,tx,drop,count,kind,mtu,details,privateBytes]=raw.split("|");
    const elapsed=previous?(now-previous.time)/1000:0;
    const adapters=details?details.split(";").map(item=>{
        const [encoded,r,s,d]=item.split(",");
        const row={name:Buffer.from(encoded,"base64").toString("utf8"),rx:+r,tx:+s,dropped:+d};
        const delta=difference(row,previous?.adapters?.find(a=>a.name===row.name));
        const scale=delta&&elapsed>0&&elapsed<=20?8/elapsed/1e6:0;
        return {...row,down:(delta?.rx??0)*scale,up:(delta?.tx??0)*scale};
    }):[];
    const seconds=previous && previous.kind===kind ? (now-previous.time)/1000 : 0;
    const speed=(current,old)=>seconds>0?Math.max(0,current-old)*8/seconds/1e6:0;
    const total=key=>adapters.reduce((sum,row)=>sum+row[key],0);
    return {time:now,rx:+rx,tx:+tx,adapters,down:details?total("down"):speed(+rx,previous?.rx),up:details?total("up"):speed(+tx,previous?.tx),
        dropped:+drop,adapterCount:+count,kind:kind||"Нет подключения",connected:+count>0,mtu:mtu||"",
        cpu:metrics.reduce((sum,m)=>sum+Math.max(0,m.cpu.percentCPUUsage),0),
        ...memorySample(privateBytes,metrics)};
}

async function verify(appPath,projectRoot) {
    const hashes=await manifest(appPath);
    const changed=[];
    for(const [name,hash] of Object.entries(hashes)){
        try {
            const root=name==="assets/PzMonitor.exe"?projectRoot:appPath;
            if(await hashFile(path.join(root,name))!==hash)changed.push(name);
        } catch { changed.push(name); }
    }
    return changed;
}

async function register(electron,services,show,refresh) {
    const {app,ipcMain,globalShortcut,BrowserWindow} = electron;
    const dir=app.getPath("userData"), file=path.join(dir,"desktop-v2.json"), marker=path.join(dir,"session-v2");
    await fs.mkdir(dir,{recursive:true});
    const recovery=await fs.access(marker).then(()=>true,()=>false);
    await fs.writeFile(marker,new Date().toISOString());
    const monitor=new Monitor(path.join(services.projectRoot,"assets","PzMonitor.exe"),app.getAppPath());
    services.imagesAbsent=images=>monitor.imagesAbsent(images);
    // Called only when a background rule change or restart is imminent.
    services.discordUdp=async()=>await monitor.request("discord-udp")==="1";
    const log=e=>services.processManager.log("warn",String(e));
    const loaded=await loadPrefs(file,normalize);
    let prefs=loaded.prefs, previous, bounds, automatic=false, lastMinute="", busy=false, exiting=false;
    if(loaded.state!=="ok")log(`desktop-v2.json: ${loaded.state}`);
    const setGame=active=>{
        if(automatic===active)return;
        automatic=active;services.gameActive=active;
        if(active)services.healthHistory.cancel();
        observe();
        for(const w of BrowserWindow.getAllWindows())w.webContents.send("desktop:game",active);
    };
    const shortcut=key=>{if(key&&!globalShortcut.register(key,show))throw Error("Сочетание уже занято")};
    try{shortcut(prefs.shortcut)}catch(e){prefs.shortcut="";log(e)}
    const handle=(name,fn)=>ipcMain.handle("desktop:"+name,fn);
    const connection=new ConnectionState();
    const outages=new Outages(path.join(dir,"outages.json"),state=>{
        const paused=!!state.current||state.last?.replies===0;
        if(paused&&!services.networkPaused)services.healthHistory.cancel();
        services.networkPaused=paused;
        for(const w of BrowserWindow.getAllWindows())w.webContents.send("desktop:outages",state);
    },log);
    await outages.load();
    let comparing;
    handle("outages",()=>outages.status());
    handle("clearOutages",()=>outages.clear());
    handle("families",async()=>{
        await services.ready;
        if(automatic||services.store.get().gameMode)throw Error("Отключите режим «Играю»");
        return comparing??=compareFamilies().finally(()=>{comparing=undefined});
    });
    let lastSign,checkingSites;
    let playing=false,sessionStart,lastSession,sessionTask=Promise.resolve();
    function gameSession(active){
        if(playing===active||exiting)return;
        playing=active;
        if(active)lastSession=undefined;
        sessionTask=sessionTask.then(async()=>{
            if(exiting)return;
            const snapshot=sample(await monitor.request("traffic"),null,[]);
            if(active)sessionStart=snapshot;
            else{
                if(sessionStart&&!playing)lastSession=sessionSummary(sessionStart,snapshot);
                sessionStart=undefined;
            }
        }).catch(e=>{sessionStart=undefined;log(e)});
    }
    function observe(){
        try{connection.update(detect())}catch{connection.update(null)}
        connection.enabled=prefs.vpnPause;
        const state=connection.status();
        outages.vpn=state.active;
        const gaming=automatic||services.store.get().gameMode;
        gameSession(gaming);
        services.updates?.sync();
        outages.set(prefs.watchSeconds,gaming||recovery||exiting);
        const sign=`${state.active}:${state.paused}`;
        if(sign!==lastSign){
            lastSign=sign;
            if(services.vpnPaused&&!state.paused&&services.processManager.currentStatus().state==="running")
                services.healthHistory.scheduleSoon();
            if(!services.vpnPaused&&state.paused)services.healthHistory.cancel();
            services.vpnPaused=state.paused;
            services.processManager.log("info",`AmneziaVPN: ${state.active===null?"нет данных":state.active?"адаптер активен":"адаптер не обнаружен"} · фоновые переключения: ${state.paused?"пауза":"без ограничений VPN"}`);
            for(const w of BrowserWindow.getAllWindows())w.webContents.send("desktop:connection",state);
        }
        return state;
    }
    observe();
    const observer=setInterval(observe,5000);
    services.onGameModeChanged=observe;
    handle("connection",observe);
    handle("compare",async()=>{
        await services.ready;
        if(services.gameActive||services.store.get().gameMode)throw Error("Проверка отключена в режиме «Играю»");
        return checkingSites??=checkSites(services.healthCheck).finally(()=>{checkingSites=undefined});
    });
    handle("get",()=>prefs);
    handle("recovery",()=>recovery);
    handle("automatic",()=>automatic);
    handle("verify",()=>verify(app.getAppPath(),services.projectRoot));
    handle("prefsState",()=>loaded.state);
    handle("previousPrefs",()=>readPrefs(file+".previous",normalize));
    let checkingPackage=false;
    handle("checkPackage",async(event,expected)=>{
        if(checkingPackage||automatic||services.store.get().gameMode)throw Error("Проверка сейчас недоступна");
        const parent=BrowserWindow.fromWebContents(event.sender);
        if(!parent||typeof expected!=="string"||!/^[a-f0-9]{64}$/i.test(expected))throw Error("SHA-256");
        checkingPackage=true;
        try{
            const result=await electron.dialog.showOpenDialog(parent,{properties:["openFile"],filters:[{name:"PhantomZaiq",extensions:["zip","exe"]}]});
            return result.canceled?null:await checkPackage(result.filePaths[0],expected);
        }finally{checkingPackage=false}
    });
    let saving=false;
    services.idleMinutes=()=>prefs.idleMinutes;
    services.autoUpdates=()=>prefs.autoUpdates&&!recovery&&!exiting&&loaded.state!=="defaults";
    services.miniWindow=()=>!!bounds;
    services.desktopBusy=()=>saving||busy||checkingPackage||exiting||!!bounds||!!checkingSites||!!comparing;
    handle("save",async(_,patch)=>{
        if(saving)throw Error("Настройки сохраняются");
        const next=normalize({...prefs,...patch});
        const change=next.shortcut!==prefs.shortcut;
        if(change)shortcut(next.shortcut);
        saving=true;
        try{
            const backedUp=await savePrefs(file,next,normalize);
            loaded.state=backedUp?"ok":"unsaved";
            if(!backedUp)log("Не удалось обновить резервную копию параметров");
            if(change&&prefs.shortcut)globalShortcut.unregister(prefs.shortcut);
            if(next.games!==prefs.games)setGame(false);
            prefs=next;
            observe();
            return prefs;
        }catch(e){if(change&&next.shortcut)globalShortcut.unregister(next.shortcut);throw e}
        finally{saving=false}
    });
    handle("sample",async()=>{
        await sessionTask;
        const metrics=app.getAppMetrics();
        const raw=await monitor.request("traffic:"+metrics.map(m=>m.pid).join(","));
        previous=sample(raw,previous,metrics);
        return {...previous,lastSession};
    });
    // A user-triggered short measurement does not enumerate network adapters
    // or change the timestamps used to compute transfer rates.
    handle("memory",async()=>{
        if(automatic||services.store.get().gameMode)throw Error("Проверка отключена в режиме «Играю»");
        const metrics=app.getAppMetrics();
        const raw=await monitor.request("memory:"+metrics.map(m=>m.pid).join(","));
        const {memory,privateMiB,commitMiB}=memorySample(raw,metrics);
        return {memory,privateMiB,commitMiB};
    });
    handle("ping",async()=>{
        await services.ready;
        if(automatic||services.store.get().gameMode)throw Error("Проверка отключена в режиме «Играю»");
        return Number(await monitor.request("ping"));
    });
    handle("dns",async()=>{
        await services.ready;
        const resolver=new Resolver({timeout:2500,tries:1});
        return Promise.all(["example.com","www.microsoft.com","github.com"].map(async host=>{
            const start=performance.now();
            try{
                const records=await resolver.resolve4(host);
                return {host,ms:Math.round(performance.now()-start),ok:records.length>0};
            }catch{return {host,ms:null,ok:false}}
        }));
    });
    handle("import",async(_,data)=>{
        const count=await services.profiles.importCopies(data);
        await refresh();
        return count;
    });
    handle("mini",(event,on)=>{
        const w=BrowserWindow.fromWebContents(event.sender);
        if(!w)return;
        if(on && !bounds){
            bounds={rect:w.getNormalBounds(),max:w.isMaximized()};
            if(!w.__pzMiniCleanup){
                w.__pzMiniCleanup=true;
                w.once("closed",()=>{bounds=null});
            }
            if(bounds.max)w.unmaximize();
            w.setMinimumSize(320,86);w.setSize(360,90);w.setResizable(false);w.setAlwaysOnTop(true);
        }else if(!on && bounds){
            w.setAlwaysOnTop(false);w.setResizable(true);w.setMinimumSize(1000,680);
            w.setBounds(bounds.rect);
            if(bounds.max)w.maximize();
            bounds=null;
        }
    });
    async function tick(startup=false){
        if(busy||exiting)return;
        busy=true;
        try{
            const games=prefs.games;
            if(games){
                const running=await monitor.request("games:"+games);
                if(games===prefs.games)setGame(running==="1");
            }
            const date=new Date(), now=date.toTimeString().slice(0,5);
            const minute=date.toDateString()+now;
            if(lastMinute===minute||exiting)return;
            lastMinute=minute;
            if(startup)return;
            const settings=services.store.get();
            if(automatic||settings.gameMode||services.strategyTester.isRunning()||recovery)return;
            const state=services.processManager.currentStatus().state;
            if(state==="running" && now===prefs.stopAt)await services.processManager.stop();
            if(state==="stopped" && now===prefs.startAt)await services.processManager.start(settings.presetId);
        }catch(e){if(!exiting)log(e)}
        finally{busy=false}
    }
    if(!recovery&&prefs.autoBackup){
        try {
            const day=new Date().toISOString().slice(0,10), label=`Автокопия ${day}`;
            const copies=await services.snapshotManager.list();
            if(!copies.some(item=>item.label===label))await services.snapshotManager.create(label,services.store.get().presetId);
        } catch(e){log(e)}
    }
    const timer=setInterval(()=>{
        if(prefs.games||prefs.startAt||prefs.stopAt)void tick();
    },10000);
    services.stopOutages=()=>{exiting=true;outages.set(0,false);return outages.write};
    app.once("before-quit",()=>{exiting=true;clearInterval(observer);clearInterval(timer);monitor.close()});
    app.once("will-quit",()=>{try{require("node:fs").unlinkSync(marker)}catch{}});
    return {recovery,startInTray:prefs.startInTray&&!recovery&&loaded.state==="ok",init:()=>tick(true)};
}
module.exports={register,normalize,sample,memorySample,verify,Monitor,sessionSummary};
