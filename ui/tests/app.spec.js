import {test,expect} from "@playwright/test";
import {readFileSync} from "node:fs";
const dist=new URL("../../app-extracted/dist/",import.meta.url);
const url=new URL("renderer/index.html",dist).href;
const {version}=JSON.parse(readFileSync(new URL("../package.json",import.meta.url),"utf8"));
const preload=readFileSync(new URL("electron/electron/preload.js",dist),"utf8");
test.beforeEach(async({page})=>{
  page.on("pageerror",err=>{throw err});
  await page.addInitScript(version=>{
    localStorage.setItem("zaiq.onboarding.done.v1","1");
    const categories=["YouTube","Discord","Telegram","Steam","Другие"].map(name=>({name,total:4,passed:4}));
    const status={state:"running",driver:{filePresent:true},duplicatePids:[],profileName:"Автоматический",autoRules:{discord:"Stealth III",googlevideo:"Vector"},startedAt:new Date(Date.now()-7432000).toISOString()};
    const settings={presetId:"1",closeToTray:true,autoStart:false,autoStartEngine:false,minimizeToTray:false,stealthDriver:false,dnsBypass:true,disabledCategories:[],healthTimeoutMs:4000};
    const reaction={settings:{enabled:false,action:"notify",intervalMs:60000,cooldownMs:300000,failureThreshold:3},running:false,consecutiveFailures:0};
    const profiles=[{name:"Автоматический",builtin:true,id:"1",basePresetId:"1",enabledProfiles:["Base"],description:"Основной профиль"}];
    const snapshots=[];
    let userText="one.example\ntwo.example";
    const info={id:"main",title:"Основной",editable:true,entries:1,userEntries:2,userExists:true,userFileName:"list-main-user.txt",fileName:"list-main.txt"};
    window.events=[];
    let sample=0,ping=0;
    const prefs={cards:"history,services,extras",glow:50,cover:"",startInTray:false,softwareRendering:false,palette:"Phantom",accent:"#b49aff",compact:false,eco:false,shortcut:"",games:"",startAt:"",stopAt:"",autoBackup:true,opacity:100,vpnPause:true,watchSeconds:0,idleMinutes:0};
    prefs.autoUpdates=true;
    window.logRows=[];
    window.zaiqAPI=new Proxy({}, {get:(_,group)=>new Proxy({}, {get:(_,key)=>
      key==="onUpdate"?fn=>{window.showUpdate=fn;return ()=>delete window.showUpdate}:
      group==="health"&&key==="onProgress"?fn=>{window.healthProgress=fn;return ()=>delete window.healthProgress}:
      key==="onBatch"?fn=>{window.logBatch=fn;return ()=>delete window.logBatch}:
      key.startsWith("on")?()=>()=>{}:async(arg,second)=>{
      if(key==="updateNotice")return null;
      if(key==="dismissUpdate"){window.events.push("dismiss:"+arg);window.showUpdate(null);return}
      if(key==="get")return group==="desktop"?prefs:settings;
      if(key==="save")return Object.assign(group==="desktop"?prefs:settings,arg);
      if(group==="tiktok"){
        const off={phase:"off",enabled:false,country:null,countryName:null,latencyMs:null,poolSize:0,checked:0,error:null,updatedAt:new Date().toISOString()};
        if(key==="state")return window.__proxyState??off;
        if(key==="disable")return off;
        if(key==="enable"||key==="open")return {phase:"connected",enabled:true,country:"DE",countryName:"Германия",latencyMs:120,poolSize:2,checked:12,error:null,updatedAt:new Date().toISOString()};
      }
      if(group==="profiles"&&key==="lastTest")return window.__scores??null;
      if(group==="desktop"){
        if(key==="memory"){
          window.__measurements=(window.__measurements??0)+1;
          return {memory:420,privateMiB:window.__measurements===2?164:118,commitMiB:660};
        }
        if(key==="outages")return {mode:"off",last:null,current:null,history:[]};
        if(key==="families")return [4,6].map(family=>({family,host:"example.com",stage:family===4?"http":"timeout",code:200,ms:100}));
        if(key==="connection")return {active:true,paused:prefs.vpnPause,events:[{at:Date.now(),active:true}]};
        if(key==="compare")return window.__compare?window.__compare():{at:Date.now(),results:["www.instagram.com","example.com","www.microsoft.com"].map((host,i)=>({host,stage:i?"http":"timeout",code:i?200:null,ms:i?120:null}))};
        if(key==="sample"){
          const adapters=[{name:"Wi-Fi",rx:1048576,tx:2048,dropped:2,down:2+Math.sin(++sample),up:.5},{name:"AmneziaVPN",rx:4096,tx:0,dropped:0,down:1.25,up:.1}];
          return {time:Date.now(),down:adapters[0].down+1.25,up:.6,cpu:.3,memory:103,processes:[{type:"GPU",mb:51},{type:"Tab",mb:52}],...window.__ram,kind:"Wi-Fi",connected:true,adapterCount:2,adapters,lastSession:{start:Date.now()-120000,end:Date.now(),partial:false,adapters}};
        }
        if(key==="ping")return [20,24,-1,50,52][ping++%5];
        if(key==="verify")return [];
        if(key==="prefsState")return "ok";
        if(key==="previousPrefs")return {...prefs,palette:"Matrix",watchSeconds:60};
        if(key==="checkPackage")return {match:arg==="a".repeat(64),hash:"a".repeat(64),name:"test.zip"};
        return false;
      }
      if(key==="status")return group==="process"?status:{state:"stopped"};
      if(key==="configGet")return {enabled:false,host:"192.168.1.1",port:1080};
      if(key==="info")return {version,isAdmin:true,engineReady:true};
      if(key==="list"&&group==="history"){
        const recent=Array.from({length:64},(_,i)=>({at:new Date(Date.now()-(64-i)*600000).toISOString(),engineRunning:true,total:20,passed:i%17?20:14,avgLatencyMs:32,categories}));
        if(arg==="dashboard")return {count:64,recent};
        if(arg==="ranking")return [{name:"Test profile",passed:3,total:4}];
        if(arg==="network")return [1,7,30].map(days=>({days,count:64,total:1280,passed:1256,avgLatencyMs:32}));
        return recent;
      }
      if(group==="autoReaction"&&key==="state")return reaction;
      if(group==="autoReaction"&&key==="configure")return {...reaction,settings:arg,running:arg.enabled};
      if(group==="health"&&key==="checkSite")return {key:arg,status:"ok",latencyMs:32,httpStatus:200};
      if(group==="health"&&key==="check")return window.fullCheck();
      if(key==="list"&&group==="presets")return {presets:[{id:"1",name:"Base",profiles:[{name:"Base"}]}]};
      if(key==="editor"&&group==="profiles")return {profiles,presets:[{id:"1",name:"Base",profiles:[{name:"Base"}]}]};
      if(group==="lists"){
        if(key==="list")return [info];
        if(key==="read")return {info,text:"base.example",userText};
        if(key==="saveUser"){userText=second;return {warnings:[]}}
      }
      if(group==="snapshots"){
        if(key==="list")return snapshots;
        if(key==="create"){window.events.push("snapshot");const c={id:"a",label:arg,files:[],totalBytes:0,createdAt:new Date().toISOString()};snapshots.push(c);return c}
        if(key==="apply")return {restored:["core/settings.json"],missing:[]};
      }
      if(key==="release")return {version,latest:"v3.0.0",update:true,url:"https://github.com/JarzyUndead/PhantomZaiq/releases/latest"};
      if(key==="openExternal")window.events.push(arg);
      if(key==="list"&&group==="targets")return {targets:[]};
      if(key==="list"&&group==="logs")return {entries:window.logRows.slice(-arg)};
      if(key==="clear"&&group==="logs"){window.logRows=[];return}
      if(key==="list"&&group==="profiles")return profiles;
      if(key==="clone"){const p={...profiles[0],name:second,id:"2",builtin:false};profiles.push(p);return p}
      if(key==="stop")return {...status,state:"stopped"};
      if(key==="list")return [];
      return {};
    }})});
  },version);
  await page.goto(url);
  await page.evaluate('const api=window.zaiqAPI,electron_1={ipcRenderer:{on(){},invoke:async()=>({})}},ipcChannels_1={IpcChannels:{}};'+preload.slice(preload.indexOf("function injectRouterWidget")));
});
test("the release banner shows the packaged version and remembers dismissal",async({page})=>{
  const title=page.getByText(`Версия ${version}`,{exact:true});
  await expect(title).toBeVisible();
  await page.getByRole("button",{name:"Скрыть нововведения"}).click();
  await expect(title).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".power-button")).toBeVisible();
  await expect(title).toHaveCount(0);
});
test("service check displays finished groups first, then the complete result and duration",async({page})=>{
  const card=page.locator(".pz-dash-services");
  await expect(card.getByText("Проверить",{exact:true})).toBeEnabled();
  await page.evaluate(()=>{
    window.fullCheck=()=>new Promise(resolve=>{
      window.healthProgress({completed:2,total:3,categories:[{name:"Discord",passed:2,total:2,latencyMs:94}]});
      window.completeCheck=()=>{
        window.healthProgress(null);
        resolve({durationMs:644,total:3,passed:2,failed:1,results:[
          {category:"Discord",status:"ok",latencyMs:92},{category:"Discord",status:"ok",latencyMs:96},
          {category:"YouTube",status:"timeout",latencyMs:null}
        ]});
      };
    });
  });
  await card.getByText("Проверить",{exact:true}).click();
  await expect(card.getByRole("progressbar")).toHaveAttribute("value","2");
  await expect(card.getByRole("progressbar")).toHaveAttribute("max","3");
  await expect(card.getByText("Проверка…")).toBeDisabled();
  await expect(card).toContainText("94 мс");
  await expect(card).not.toContainText("YouTube");
  await page.evaluate(()=>window.completeCheck());
  await expect(card.getByRole("progressbar")).toHaveCount(0);
  await expect(card).toContainText("644 мс");
  await expect(card).toContainText("YouTube");
  await expect(card.locator(".service-dot.bad")).toHaveCount(1);
  await expect(card.getByText("Проверить",{exact:true})).toBeEnabled();
});
test("automatic checks release the service progress indicator on cancellation and navigation",async({page})=>{
  await expect(page.locator(".power-button")).toBeEnabled();
  const card=page.locator(".pz-dash-services");
  await page.evaluate(()=>window.healthProgress({completed:0,total:63,categories:[]}));
  await expect(card.getByRole("progressbar")).toBeVisible();
  await page.evaluate(()=>window.healthProgress(null));
  await expect(card.getByText("Проверить",{exact:true})).toBeEnabled();
  await page.getByRole("button",{name:"Профили",exact:true}).click();
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(()=>!!window.healthProgress)).toBe(false);
});
test("an interrupted check is not reported as an error or as zero reachable services",async({page})=>{
  const card=page.locator(".pz-dash-services");
  await page.evaluate(()=>{window.fullCheck=async()=>null});
  await card.getByText("Проверить",{exact:true}).click();
  await expect(page.getByText("Проверка отменена: состояние изменилось").filter({visible:true})).toHaveCount(1);
  await expect(card.getByText("Проверить",{exact:true})).toBeEnabled();
  await expect(page.getByText("Не удалось выполнить действие")).toHaveCount(0);
  await expect(page.getByText("Доступно: 0/0")).toHaveCount(0);
});
test("release notification opens the release only on click; automatic checks are optional",async({page})=>{
  const url="https://github.com/JarzyUndead/PhantomZaiq/releases/tag/v3.2.0";
  const notify=()=>page.evaluate(data=>window.showUpdate(data),{version,latest:"v3.2.0",update:true,url});
  await expect(page.locator(".power-button")).toBeVisible();
  await notify();
  const notice=page.locator(".update-notice");
  await expect(notice).toContainText("v3.2.0");
  await notice.screenshot({path:`../build/update-notice-${version}.png`,animations:"disabled"});
  await notice.getByLabel("Скрыть уведомление об этой версии").click();
  await expect(notice).toHaveCount(0);
  expect(await page.evaluate(()=>window.events)).toEqual(["dismiss:v3.2.0"]);
  await notify();
  await notice.getByText("Открыть релиз").click();
  await expect(notice).toHaveCount(0);
  expect(await page.evaluate(()=>window.events)).toEqual(["dismiss:v3.2.0",url,"dismiss:v3.2.0"]);
  await page.keyboard.press("Control+6");
  const pref=page.getByLabel("Уведомлять о новых версиях");
  await expect(pref).toBeChecked();
  await pref.uncheck();
  await page.getByText("Сохранить параметры").click();
  await expect(page.locator("footer output")).toContainText("сохранены");
  await notify();
  await expect(notice).toHaveCount(0);
  await page.getByText("Проверить на GitHub").click();
  await expect(page.getByText("Создать снимок и открыть релиз")).toBeVisible();
});
test("VPN state, partial outage and manual cancellation",async({page})=>{
  await page.getByText("Проверить сеть",{exact:true}).click();
  await page.locator(".comparison summary").click();
  await expect(page.locator(".comparison details")).toContainText("адаптер активен");
  await page.getByText("Сравнить доступность").click();
  await expect(page.locator(".comparison strong")).toContainText("Оба контрольных сайта ответили");
  await expect(page.locator(".comparison td").nth(1)).toHaveText("тайм-аут");
  await page.locator(".comparison button").click();
  await expect(page.locator(".comparison button")).toHaveText("Сравнить доступность");
  await page.locator(".comparison").screenshot({path:`../build/connection-${version}.png`,animations:"disabled"});
});
test("unreachable Instagram IP is explained",async({page})=>{
  await page.evaluate(()=>{
    window.__compare=()=>({at:Date.now(),results:[
      {host:"www.instagram.com",stage:"tcp",code:null,ms:null,ip:"157.240.205.174"},
      {host:"example.com",stage:"http",code:200,ms:120},
      {host:"www.microsoft.com",stage:"http",code:200,ms:130}
    ]});
  });
  await page.getByText("Проверить сеть",{exact:true}).click();
  await page.getByText("Сравнить доступность").click();
  await expect(page.locator(".comparison strong")).toContainText("157.240.205.174");
  await expect(page.locator(".comparison strong")).toContainText("обход DPI не поможет");
  await expect(page.locator(".comparison td").nth(1)).toHaveText("IP недоступен");
  await page.locator(".comparison button").click();
  await expect(page.locator(".comparison button")).toHaveText("Сравнить доступность");
});
test("service visibility, DNS bypass and TikTok controls",async({page})=>{
  const card=page.locator(".tiktok-card");
  await expect(card).toContainText("Обход TikTok через локальный Xray");
  await card.getByText("Включить TikTok").click();
  await expect(card).toContainText("Подключено: Германия");
  await card.getByText("Выключить",{exact:true}).click();
  await expect(card).toContainText("Обход TikTok через локальный Xray");
  await page.locator(".pz-dash-services").getByText("Настроить",{exact:true}).click();
  const modal=page.locator(".svc-modal");
  await expect(modal).toContainText("Сервисы на главной");
  await modal.getByLabel("Discord: включён").uncheck();
  await expect.poll(async()=>page.evaluate(async()=>(await window.zaiqAPI.settings.get()).disabledCategories)).toContain("discord");
  await modal.getByText("Готово",{exact:true}).click();
  await expect(modal).toHaveCount(0);
  const main=page.locator("main");
  await page.locator("aside nav").getByText("Система").click();
  await main.getByText("Настройки",{exact:true}).click();
  const dns=main.getByLabel("Обходить DNS-подмену через DoH/NRPT");
  await expect(dns).toBeChecked();
  await expect(main.getByLabel("Discord: выключен")).toBeVisible();
  await dns.uncheck();
  await main.getByText("Сохранить настройки").click();
  await expect(main.locator("output")).toHaveText("Настройки сохранены");
  expect(await page.evaluate(async()=>(await window.zaiqAPI.settings.get()).dnsBypass)).toBe(false);
});
test("the services dialog keeps keyboard focus and returns it on Escape",async({page})=>{
  const button=page.locator(".svc-tune");
  await button.click();
  const modal=page.getByRole("dialog",{name:"Сервисы на главной"});
  const close=modal.getByLabel("Закрыть окно сервисов");
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(modal.getByText("Готово")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(button).toBeFocused();
});
test("a proxy connection in progress can be cancelled",async({page})=>{
  await page.addInitScript(()=>{window.__proxyState={phase:"starting",enabled:true}});
  await page.reload();
  const card=page.locator(".tiktok-card");
  await card.getByText("Отменить",{exact:true}).click();
  await expect(card).toContainText("Включить TikTok");
});
test("saving list edits keeps the pending bulk import",async({page})=>{
  await page.locator("aside nav").getByText("Списки").click();
  const bulk=page.getByPlaceholder("По одной записи в строке");
  await bulk.fill("third.example");
  await page.getByLabel("list-main-user.txt").fill("one.example");
  await page.locator(".editor").getByText("Сохранить",{exact:true}).click();
  await expect(page.locator(".editor output")).toHaveText("Список сохранён");
  await expect(bulk).toHaveValue("third.example");
  await expect(page.locator(".editor")).toHaveAttribute("data-dirty","true");
});
test("connection monitoring is opt-in and IP families are distinguished",async({page})=>{
  await page.locator("aside nav").getByText("Сеть").click();
  await expect(page.locator(".outages")).toContainText("Наблюдение выключено");
  await page.getByText("Сравнить IPv4 и IPv6").click();
  await expect(page.locator(".outages")).toContainText("Ответы только по IPv4");
  await page.locator(".outages").screenshot({path:`../build/outages-${version}.png`,animations:"disabled"});
  await page.keyboard.press("Control+6");
  await page.getByLabel("Интервал проверок").selectOption("60");
  await page.getByLabel("Автовыгрузка в трее").selectOption("15");
  await page.getByText("Сохранить параметры").click();
  await expect(page.locator("footer output")).toContainText("сохранены");
  expect(await page.evaluate(async()=>(await window.zaiqAPI.desktop.get()).watchSeconds)).toBe(60);
  expect(await page.evaluate(async()=>(await window.zaiqAPI.desktop.get()).idleMinutes)).toBe(15);
});
test("tray and software rendering opt-in, memory detail",async({page})=>{
  await page.locator("aside nav").getByText("Параметры").click();
  for(const name of ["Запускать сразу в трей","Программная отрисовка"]){
    const field=page.getByLabel(name,{exact:true});
    await expect(field).not.toBeChecked();
    await field.check();
  }
  await page.getByText("Сохранить параметры").click();
  await expect(page.locator("footer output")).toContainText("сохранены");
  expect(await page.evaluate(()=>window.zaiqAPI.desktop.get())).toMatchObject({startInTray:true,softwareRendering:true});
  await page.keyboard.press("Control+5");
  await page.locator(".memory-details summary").click();
  await expect(page.getByText("Графика · 51 МиБ")).toBeVisible();
  await expect(page.getByText("Windows не передала размер частной памяти.")).toBeVisible();
});
test("private working sets are distinct from shared pages and Auto rules are visible",async({page})=>{
  await page.evaluate(()=>window.__ram={privateMiB:62,processes:[{type:"GPU",mb:51,privateMiB:26},{type:"Tab",mb:52,privateMiB:36}]});
  await page.getByRole("navigation").getByRole("button",{name:"Сеть",exact:true}).click();
  await expect(page.locator(".numbers")).toContainText("62 МиБ");
  await page.locator(".memory-details summary").click();
  await expect(page.getByText("Графика · 26 МиБ")).toBeVisible();
  await expect(page.getByText("С общими страницами: 103 МиБ")).toBeVisible();
  await expect(page.getByText(/Максимум частной памяти по замерам: 62 МиБ/)).toBeVisible();
  await page.keyboard.press("Control+4");
  await page.getByText("Правила HTTPS в «Авто»").click();
  await expect(page.getByText("Stealth III")).toBeVisible();
  await expect(page.getByText("Googlevideo (YouTube)")).toBeVisible();
});
test("comparison displays measured service scores alongside older reports",async({page})=>{
  await page.evaluate(()=>window.__scores={results:[
    {profileId:"1",profileName:"Auto",score:90,passed:9,failed:1,durationMs:1000,services:{discord:{passed:3,total:4},youtube:{passed:4,total:4}}},
    {profileId:"2",profileName:"Legacy",score:80,passed:8,failed:2,durationMs:1200}
  ]});
  await page.getByRole("navigation").getByRole("button",{name:"Профили",exact:true}).click();
  await expect(page.getByText("Discord 3/4")).toBeVisible();
  await expect(page.getByText("YouTube 4/4")).toBeVisible();
  await expect(page.getByText("Legacy · 80%")).toBeVisible();
});
test("short memory capture keeps a transient peak and stops when the details close",async({page})=>{
  await page.getByRole("navigation").getByRole("button",{name:"Сеть",exact:true}).click();
  const details=page.locator(".memory-details");
  await details.locator("summary").click();
  expect(await page.evaluate(()=>window.__measurements)).toBeUndefined();
  await details.getByText("Измерить пик за 15 с").click();
  await expect(details).toContainText("частная ОЗУ 164 МиБ");
  await expect(details).toContainText("выделено 660 МиБ");
  await expect.poll(()=>page.evaluate(()=>window.__measurements)).toBeGreaterThan(2);
  await details.locator("summary").click();
  await expect(details.getByText("Остановить замер")).toHaveCount(0);
  const count=await page.evaluate(()=>window.__measurements);
  await details.locator("summary").click();
  await expect(details).toContainText("частная ОЗУ 164 МиБ");
  await page.getByRole("navigation").getByRole("button",{name:"Главная",exact:true}).click();
  await expect(page.locator(".power-button")).toBeVisible();
  expect(await page.evaluate(()=>window.__measurements)).toEqual(count);
});
test("restore is a draft and checksum results never launch files",async({page})=>{
  await page.locator("aside nav").getByText("Параметры").click();
  await page.getByText("Открыть предыдущие параметры").click();
  await expect(page.getByLabel("Интервал проверок")).toHaveValue("60");
  expect(await page.evaluate(async()=>(await window.zaiqAPI.desktop.get()).watchSeconds)).toBe(0);
  await page.getByText("Сбросить черновик").click();
  await expect(page.getByLabel("Интервал проверок")).toHaveValue("0");
  const field=page.getByLabel("SHA-256",{exact:true}),button=page.getByText("Выбрать EXE или ZIP");
  await field.fill("abc");
  await expect(button).toBeDisabled();
  await field.fill("b".repeat(64));
  await button.click();
  await expect(page.getByText(/SHA-256 не совпадает/)).toBeVisible();
  await field.fill("a".repeat(64));
  await button.click();
  await expect(page.getByText("SHA-256 совпадает")).toBeVisible();
  expect(await page.evaluate(()=>window.events)).toEqual([]);
});
test("language persists, release opens after snapshot",async({page})=>{
  await page.locator("aside nav").getByText("Параметры").click();
  await page.getByLabel("Язык / Language").selectOption("en");
  await page.getByText("Сохранить параметры").click();
  await expect(page.locator("main h1")).toHaveText("Preferences");
  await page.getByText("Check GitHub").click();
  await page.getByText("Take snapshot and open release").click();
  expect(await page.evaluate(()=>window.events)).toEqual(["snapshot","https://github.com/JarzyUndead/PhantomZaiq/releases/latest"]);
  await page.reload();
  await expect(page.locator(".status-text")).toHaveText("Protection on");
  await page.click("#center-open");
  await expect(page.locator("#center-title")).toHaveText("Control center");
  await page.locator('[data-section="tools"]').click();
  await expect(page.locator("#ranking")).toContainText("Test profile · 75% (3/4)");
  await page.keyboard.press("Escape");
  await page.locator("aside nav").getByText("System").click();
  await page.locator("main").getByText("Help",{exact:true}).click();
  await expect(page.locator(".reference details")).toHaveCount(14);
  await page.getByPlaceholder("Search help").fill("desktop shortcut");
  await expect(page.locator(".reference details")).toHaveCount(1);
  await page.locator("aside nav").getByText("Network").click();
  await expect(page.getByText("Measure ping")).toBeVisible();
});
test("log batches, filtering, mini mode, catch-up and clearing",async({page})=>{
  await page.locator("aside nav").getByText("Система").click();
  const log=page.locator(".system-log");
  await expect(log).toHaveText("Нет записей");
  await page.evaluate(()=>{
    const make=(id,level,message)=>({id,level,stream:"system",message,timestamp:new Date().toISOString()});
    window.logRows=[make(1,"warn","Warning line"),make(2,"info","Ready")];
    window.logBatch(window.logRows);
    window.logBatch(window.logRows);
  });
  await expect(log).toContainText("Ready");
  await expect(page.getByText("Журнал · 2/400")).toBeVisible();
  await page.getByLabel("Уровень").selectOption("warn");
  await expect(log).not.toContainText("Ready");
  await page.getByPlaceholder("Поиск по журналу").fill("LINE");
  await expect(log).toContainText("Warning line");
  await page.keyboard.press("Control+m");
  await expect(page.locator(".mini-window")).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>!!window.logBatch)).toBe(false);
  await page.evaluate(()=>window.logRows.push({...window.logRows[0],id:3,message:"New line"}));
  await page.locator(".mini-window button").last().click();
  await expect(log).toContainText("New line");
  await page.getByText("Очистить журнал",{exact:true}).click();
  await expect(log).toHaveText("Нет записей");
  await page.locator("aside nav").getByText("Главная").click();
  await expect.poll(()=>page.evaluate(()=>!!window.logBatch)).toBe(false);
});
test("system checks, settings, draft guard and license",async({page})=>{
  const main=page.locator("main");
  await page.locator("aside nav").getByText("Система").click();
  await main.getByLabel("Домен или IP").fill("example.com");
  await main.getByText("Проверить адрес").click();
  await expect(main.getByText(/HTTP 200/)).toBeVisible();
  await main.getByText("Настройки",{exact:true}).click();
  const input=main.getByLabel("Тайм-аут проверки, с");
  await input.fill("6");
  page.once("dialog",d=>d.dismiss());
  await main.getByText("Помощь",{exact:true}).click();
  await expect(input).toHaveValue("6");
  await main.getByText("Сохранить настройки").click();
  await expect(main.locator("output")).toHaveText("Настройки сохранены");
  await main.getByLabel("Проверять доступность по таймеру").check();
  await main.getByText("Применить",{exact:true}).click();
  await expect(main.locator("output")).toHaveText("Авто-реакция настроена");
  await main.getByText("О приложении",{exact:true}).click();
  await expect(main.locator("pre")).toContainText("JarzyUndead");
  await expect(main.locator("pre")).toContainText("andmz");
  await main.getByText("Настройки",{exact:true}).click();
  await expect(input).toHaveValue("6");
  await page.screenshot({path:`../build/system-${version}.png`,animations:"disabled"});
});
test("draft protection, list save, cloning and snapshot restore",async({page})=>{
  await page.locator("aside nav").getByText("Списки").click();
  const text=page.getByLabel("list-main-user.txt");
  await expect(text).toHaveValue("one.example\ntwo.example");
  await page.getByText("Удалить",{exact:true}).first().click();
  page.once("dialog",d=>d.dismiss());
  await page.keyboard.press("Control+2");
  await expect(text).toHaveValue("two.example");
  await page.locator(".editor").getByText("Сохранить",{exact:true}).click();
  await expect(page.locator(".editor output")).toHaveText("Список сохранён");
  await expect(text).toHaveValue("two.example");
  await page.keyboard.press("Control+2");
  await page.getByPlaceholder("Название копии").fill("Copy");
  await page.getByText("Создать копию").click();
  await expect(page.getByLabel("Название",{exact:true})).toHaveValue("Copy");
  await page.getByPlaceholder("Название снимка").fill("Test");
  await page.getByText("Создать",{exact:true}).click();
  page.once("dialog",d=>d.accept());
  await page.getByText("Откатить").click();
  await expect(page.locator(".editor output")).toContainText("Восстановлено: 1");
});
test("dashboard drag, keyboard reorder, visibility, local cover and reset",async({page})=>{
  await page.locator("aside nav").getByText("Параметры").click();
  const editor=page.locator(".home-editor");
  const row=key=>editor.locator(`[data-card="${key}"]`);
  const save=async()=>{
    await page.getByText("Сохранить параметры").click();
    await expect(page.locator("footer output")).toContainText("сохранены");
    await page.keyboard.press("Control+1");
    await expect(page.locator(".power-button")).toBeVisible();
  };
  await editor.scrollIntoViewIfNeeded();
  await row("services").dragTo(row("history"));
  await expect(editor.locator(".layout-row").first()).toHaveAttribute("data-card","services");
  await row("extras").locator("input").uncheck();
  await editor.locator("input[type=range]").fill("75");
  await editor.locator("input[type=file]").setInputFiles({name:"local.png",mimeType:"image/png",buffer:readFileSync(new URL("renderer/assets/logo-mark-B9eUfk3-.png",dist))});
  await expect(editor.getByText("Убрать")).toBeEnabled();
  await editor.evaluate(el=>el.scrollIntoView({block:"center"}));
  await editor.screenshot({path:`../build/editor-${version}.png`,animations:"disabled"});
  await save();
  await expect(page.locator(".pz-extras")).toHaveCount(0);
  await expect(page.locator(".pz-hero")).toHaveAttribute("data-cover","true");
  expect(await page.locator(".pz-hero").evaluate(el=>getComputedStyle(el).backgroundImage)).toContain("data:image/webp");
  await expect(page.locator(".pz-dash-grid>:first-child")).toHaveClass(/pz-dash-services/);
  await page.screenshot({path:`../build/custom-${version}.png`,animations:"disabled"});
  await page.keyboard.press("Control+6");
  await row("history").getByRole("button",{name:/↑/}).press("Enter");
  await expect(editor.locator(".layout-row").first()).toHaveAttribute("data-card","history");
  await editor.getByText("Сбросить вид главной").click();
  await save();
  await expect(page.locator(".pz-hero")).toHaveAttribute("data-cover","false");
  await expect(page.locator(".pz-extras")).toBeVisible();
});
test("palette preview, revert, commit and navigation",async({page})=>{
  await page.locator("aside nav").getByText("Параметры").click();
  const root=page.locator("html");
  const choose=name=>page.locator(".palette-grid").getByText(name,{exact:true}).click();
  for(const name of ["Ocean","Crimson","Matrix","AMOLED","Sakura","Arctic"]){
    await choose(name);
    await expect(root).toHaveAttribute("data-palette",name);
  }
  await expect(root).toHaveAttribute("data-theme","light");
  expect(await page.evaluate(()=>localStorage.getItem("pz.theme"))).toBeNull();
  await page.screenshot({path:`../build/arctic-${version}.png`,animations:"disabled"});
  await choose("Отменить");
  await expect(root).toHaveAttribute("data-theme","dark");
  await expect(root).toHaveAttribute("data-palette","Phantom");
  await choose("Ocean");
  await page.getByText("Сохранить параметры").click();
  await expect(page.locator("footer output")).toContainText("сохранены");
  await choose("Arctic");
  page.once("dialog",d=>d.accept());
  await page.keyboard.press("Control+1");
  await expect(page.locator(".power-button")).toBeVisible();
  await expect(root).toHaveAttribute("data-palette","Ocean");
  await expect(root).toHaveAttribute("data-theme","dark");
  await page.screenshot({path:`../build/ocean-${version}.png`,animations:"disabled"});
  await page.keyboard.press("Control+6");
  await choose("Arctic");
  await page.getByText("Сохранить параметры").click();
  await expect(page.locator("footer output")).toContainText("сохранены");
  expect(await page.evaluate(()=>localStorage.getItem("pz.theme"))).toBe("light");
  await page.keyboard.press("Control+1");
  await expect(root).toHaveAttribute("data-theme","light");
  await page.click("#center-open");
  await page.locator("#theme").selectOption("system");
  expect(await page.evaluate(()=>localStorage.getItem("pz.theme"))).toBe("system");
});
test("legacy controls, navigation, compact layout",async({page})=>{
  await expect(page.locator("aside nav button")).toHaveCount(6);
  await expect(page.locator(".pz-stat-value").last()).toHaveText(version);
  await page.screenshot({path:`../build/dashboard-${version}.png`,animations:"disabled"});
  await page.setViewportSize({width:1000,height:680});
  await page.click("#center-open");
  await expect(page.locator("#center")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.click("#zw-fab");
  await expect(page.locator("#zw-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.click(".power-button");
  await expect(page.locator(".pz-hero h2")).toContainText("выключена");
  await expect(page.locator("#events")).toHaveCount(1);
  for(const name of ["Профили","Списки","Система","Сеть","Параметры"]){
    await page.locator("aside nav").getByText(name,{exact:true}).click();
    await expect(page.locator("main h1")).toHaveText(name);
    await expect(page.locator("main section").first()).toBeVisible();
    expect(await page.locator("main").evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  }
  await page.getByText("Прежний интерфейс").click();
  await expect(page.locator("aside nav button")).toHaveCount(4);
});
test("adapter selection, game totals and ICMP gaps",async({page})=>{
  await page.locator("aside nav").getByText("Сеть").click();
  await page.locator(".adapter-select select").selectOption("AmneziaVPN");
  await expect(page.locator(".numbers")).toContainText("1.25 Мбит/с");
  await expect(page.locator(".game-report")).toContainText("120 с");
  await page.getByText("Измерить пинг").click();
  await expect(page.locator(".ping-chart i")).toHaveCount(5);
  await expect(page.locator(".ping-chart .miss")).toHaveCount(1);
  await expect(page.getByText(/Джиттер 3 мс · Без ответа 20.0%/)).toBeVisible();
  await page.locator(".ping-chart").locator("..").screenshot({path:`../build/ping-${version}.png`,animations:"disabled"});
  await page.getByText("20 запросов").click();
  await page.getByText("Измерить пинг").click();
  await page.getByRole("button",{name:/^Стоп /}).click();
  await expect(page.getByText("Измерить пинг")).toBeEnabled();
});
test("monitor, settings and mini mode",async({page})=>{
  await page.getByText("Сеть",{exact:true}).click();
  await expect(page.locator(".net-heading")).toContainText("Wi-Fi");
  await page.getByText("Измерить пинг").click();
  await expect(page.locator(".ping-chart")).toBeVisible();
  await expect(page.locator(".traffic path")).toHaveCount(3);
  await page.screenshot({path:`../build/network-${version}.png`,animations:"disabled"});
  await page.keyboard.press("Control+m");
  await expect(page.locator(".mini-window")).toBeVisible();
  await page.locator(".mini-window button").last().click();
  await page.getByText("Параметры",{exact:true}).first().click();
  await page.getByLabel("Игры",{exact:true}).fill("Game.exe");
  await page.getByText("Сохранить параметры").click();
  await expect(page.locator("footer output")).toContainText("сохранены");
  await page.getByText("Проверить файлы").click();
  await expect(page.locator("footer output")).toContainText("совпадают");
});
