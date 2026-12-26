import React, {Suspense,lazy,useCallback,useEffect,useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {version} from "../package.json";
import {Activity, AppWindow, Command, GalleryVerticalEnd, House, List, Maximize2, Power, Settings2, SlidersHorizontal, X} from "lucide-react";
import {Commands,Engine,Notifications,Title,Welcome,useEngine,useNotices} from "pz-legacy";
import {t,discard} from "./language";
import Dashboard from "./Dashboard";
import UpdateNotice from "./UpdateNotice";
import {api,type Prefs,type Connection} from "./api";
import "./main.css";

const Network = lazy(()=>import("./Network"));
const Diagnostics = lazy(()=>import("./Diagnostics"));
const Settings = lazy(()=>import("./Settings"));
const Reference = lazy(()=>import("./Reference"));
const Lists = lazy(()=>import("./Lists"));
const Profiles = lazy(()=>import("./Profiles"));
const Preferences = lazy(()=>import("./Preferences"));
const links = [
  ["dashboard",t("Главная","Home"),House],["profiles",t("Профили","Profiles"),GalleryVerticalEnd],["lists",t("Списки","Lists"),List],
  ["system",t("Система","System"),SlidersHorizontal],["network",t("Сеть","Network"),Activity],["preferences",t("Параметры","Preferences"),Settings2]
] as const;
const systemTabs = ["diagnostics","settings","help","about"];
const tabLabels=[t("Диагностика","Diagnostics"),t("Настройки","Settings"),t("Помощь","Help"),t("О приложении","About")];
const classic = () => location.replace("./index.html?classic");
const whatsNewKey=`pz.seen.${version}`;

class Recovery extends React.Component<React.PropsWithChildren,{failed:boolean}> {
  state = {failed:false};
  static getDerivedStateFromError(){return {failed:true}}
  render(){
    return this.state.failed ? <div className="pz-panel recovery">
      <h2>Раздел не удалось открыть</h2><p>Настройки сохранены. Можно открыть прежний интерфейс.</p>
      <button className="pz-btn" onClick={classic}>Открыть интерфейс 1.3</button>
    </div> : this.props.children;
  }
}

function Shell(){
  const engine=useEngine(), notices=useNotices();
  const [page,setPage]=useState(()=>sessionStorage.getItem("pz.return")==="preferences"?"preferences":"dashboard"),[tab,setTab]=useState("diagnostics");
  useEffect(()=>sessionStorage.removeItem("pz.return"),[]);
  const [palette,setPalette]=useState(false),[welcome,setWelcome]=useState(()=>!localStorage.getItem("zaiq.onboarding.done.v1"));
  const [mini,setMini]=useState(false), [prefs,setPrefs]=useState<Prefs>();
  const [automatic,setAutomatic]=useState(false), [safe,setSafe]=useState(false);
  const [connection,setConnection]=useState<Connection>();
  useEffect(()=>{
    api.desktop.connection().then(setConnection).catch(e=>console.warn(e));
    return api.desktop.onConnection(setConnection);
  },[]);
  const [whatsNew,setWhatsNew]=useState(()=>!welcome && !localStorage.getItem(whatsNewKey));
  const [recoveryNote,setRecoveryNote]=useState("");
  useEffect(()=>{
    api.desktop.prefsState().then(state=>{
      if(state==="restored")setRecoveryNote(t("Параметры интерфейса восстановлены из резервной копии.","Desktop preferences recovered from backup."));
      if(state==="defaults")setRecoveryNote(t("Параметры повреждены. Загружены стандартные значения. Проверьте расписание и мониторинг.","Preferences damaged. Defaults loaded. Review schedules and monitoring."));
      if(state==="unsaved")setRecoveryNote(t("Не удалось записать параметры или их копию. Проверьте права на папку данных.","Could not write preferences or backup. Check data folder permissions."));
    }).catch(console.warn);
  },[]);
  const [preview,setPreview]=useState<Prefs>();
  const lastTest=useRef(0), lastState=useRef<string>(), main=useRef<HTMLElement>(null);
  const nav=useCallback((id:string)=>{
    if(main.current?.querySelector("[data-locked=true]"))return;
    if(main.current?.querySelector("[data-dirty=true]")&&!discard())return;
    if(systemTabs.includes(id)){ setTab(id); setPage("system"); }
    else if(links.some(([key])=>key===id))setPage(id);
    else return;
    main.current?.scrollTo(0,0);
  },[]);
  const fail=useCallback((err:unknown)=>notices.push("error","Не удалось выполнить действие",String(err)),[notices]);
  const size=useCallback(async (next:boolean)=>{
    try { await api.desktop.mini(next);setMini(next); }
    catch(e){ fail(e); }
  },[fail]);
  useEffect(()=>{
    api.desktop.get().then(setPrefs).catch(fail);
    api.desktop.automatic().then(setAutomatic).catch(fail);
    api.desktop.recovery().then(setSafe).catch(fail);
    return api.desktop.onGame(setAutomatic);
  },[]);
  useEffect(()=>{
    const off=[
      api.app.onTrayCommand(id=>{ if(mini)void size(false);nav(id.replace("open-page:","")); }),
      api.autoReaction.onAction(msg=>notices.push("warning","Авто-реакция",msg)),
      api.profiles.onTestProgress(()=>lastTest.current=Date.now())
    ];
    function key(e:KeyboardEvent){
      if(!e.ctrlKey || e.altKey || document.querySelector("dialog[open]"))return;
      if(e.code==="KeyM"){ e.preventDefault();void size(!mini);return; }
      if(mini)return;
      if(e.code==="KeyK"){ e.preventDefault();setPalette(p=>!p); }
      if(/^[1-6]$/.test(e.key)) { e.preventDefault();nav(links[+e.key-1][0]); }
    }
    const visibility=()=>document.documentElement.classList.toggle("paused",document.hidden);
    visibility();
    window.addEventListener("keydown",key);
    document.addEventListener("visibilitychange",visibility);
    return ()=>{off.forEach(fn=>fn());window.removeEventListener("keydown",key);document.removeEventListener("visibilitychange",visibility)};
  },[nav,fail,notices,mini,size]);
  useEffect(()=>{
    const root=document.documentElement;
    root.classList.toggle("small-window",mini);
    root.classList.toggle("gaming",automatic || !!engine.settings?.gameMode);
    const style=preview??prefs;
    if(!style)return;
    root.dataset.palette=style.palette;
    root.style.setProperty("--accent2",style.accent);
    root.style.setProperty("--alpha",String(style.opacity/100));
    root.classList.toggle("dense",style.compact);
    root.classList.toggle("eco",style.eco);
  },[prefs,preview,mini,automatic,engine.settings]);
  const status=engine.status;
  useEffect(()=>{
    const prev=lastState.current;
    if(!status)return;
    lastState.current=status.state;
    if(!prev || prev===status.state || Date.now()-lastTest.current<30000)return;
    if(status.state==="running")notices.push("success",t("Защита включена","Protection on"),status.profileName);
    if(status.state==="error")notices.push("error",t("Движок остановился","Engine stopped"),status.error);
    if(status.state==="stopped")notices.push("info",t("Защита выключена","Protection off"));
  },[status,notices]);
  const label=({running:t("Включено","On"),stopped:t("Выключено","Off"),starting:t("Запуск…","Starting…"),stopping:t("Остановка…","Stopping…"),error:t("Ошибка","Error")} as Record<string,string>)[status?.state||""]||t("Проверка…","Checking…");
  const title=links.find(([id])=>id===page)![1];
  const state=<div className="engine-state mt-auto flex items-center gap-3"><span className={engine.active?"running-pulse":"idle-dot"}/>
    <div className="min-w-0"><p>{label}</p><p className="truncate">{status?.profileName||"PhantomZaiq"}</p></div></div>;
  return <>
    <div className="flex h-full flex-col overflow-hidden" style={{display:mini?"none":"flex"}}>
      <Title subtitle={title}/>
      <div className="flex min-h-0 flex-1">
        <aside className="pz-sidebar flex shrink-0 flex-col border-r">
          <button onClick={()=>setPalette(true)} className="flex items-center gap-2 px-3 text-xs"><Command size={15}/>{t("Команды","Commands")}<kbd className="ml-auto">Ctrl K</kbd></button>
          <nav className="flex flex-col">{links.map(([id,text,Icon],i)=>
            <button key={id} title={`Ctrl+${i+1}`} className="flex items-center gap-3 text-slate-400" aria-current={page===id?"page":undefined} onClick={()=>nav(id)}><Icon/>{text}</button>)}</nav>
          <button className="mini-entry" onClick={()=>size(true)} title="Ctrl+M"><AppWindow size={18}/>{t("Мини-режим","Mini mode")}</button>
          {state}
        </aside>
        <main className="min-w-0 flex-1 overflow-y-auto" ref={main}
          data-idle-safe={!!prefs&&!mini&&!palette&&!welcome&&!engine.busy&&page!=="network"&&!(page==="system"&&tab==="diagnostics")}>
          <div className="mx-auto flex w-full flex-col gap-4">
            {safe&&<div className="banner">{t("После неожиданного завершения автозапуск сетевых служб пропущен. Перед запуском проверьте настройки.","Network services did not start automatically after an unexpected shutdown. Check your settings before starting.")}<button onClick={()=>setSafe(false)}>{t("Понятно","Dismiss")}</button></div>}
            {automatic&&<div className="banner">{t("Игра запущена · фоновые проверки и уведомления приостановлены","Game detected · background checks and notifications paused")}</div>}
            {connection?.paused&&page==="dashboard"&&<div className="banner"><span>
              {connection.active===null?t("Статус VPN неизвестен","VPN status unknown"):connection.active?t("Активен адаптер AmneziaVPN","AmneziaVPN adapter active"):t("После отключения VPN","VPN disconnected")}
              {" · "}{t("фоновые смены профиля и авто-реакция на паузе","background profile changes and automatic response paused")}</span>
              <button onClick={()=>nav("network")}>{t("Проверить сеть","Check network")}</button></div>}
            {recoveryNote&&<div className="banner" role="status">{recoveryNote}<button onClick={()=>setRecoveryNote("")}>{t("Понятно","Dismiss")}</button></div>}
            {whatsNew&&page==="dashboard"&&<div className="banner"><span><strong>{t("Версия","Version")} {version}</strong> · {t("«Авто» подбирает правила для сервисов отдельно. В разделе «Сеть» доступен замер частной памяти.","Auto tunes each service separately. Network now shows private RAM usage.")}</span><button aria-label={t("Скрыть нововведения","Dismiss")} onClick={()=>{localStorage.setItem(whatsNewKey,"1");setWhatsNew(false)}}><X size={17}/></button></div>}
            <div className="page-enter flex flex-col gap-4" key={page}>
              {page!=="dashboard"&&<h1 className="font-semibold">{title}</h1>}
              <Suspense fallback={<p>{t("Загрузка…","Loading…")}</p>}>
                {page==="dashboard"&&<Dashboard prefs={prefs} onNavigate={nav} paused={automatic||!!engine.settings?.gameMode} mini={mini}/>}
                {page==="profiles"&&<Profiles paused={automatic||!!engine.settings?.gameMode}/>}
                {page==="lists"&&<Lists/>}
                {page==="system"&&<>
                  <div className="pz-btn-row">{systemTabs.map((key,i)=><button className="pz-btn" key={key} aria-pressed={tab===key} onClick={()=>{if(tab!==key)nav(key)}}>{tabLabels[i]}</button>)}</div>
                  {tab==="diagnostics"&&<Diagnostics mini={mini}/>}{tab==="settings"&&<Settings paused={automatic||!!engine.settings?.gameMode||!!connection?.paused}/>}
                  {(tab==="help"||tab==="about")&&<Reference page={tab} navigate={nav}/>}
                </>}
                {page==="network"&&<Network connection={connection} eco={!!prefs?.eco} paused={automatic||!!engine.settings?.gameMode||mini}/>}
                {page==="preferences"&&prefs&&<Preferences value={prefs} onChange={setPrefs} preview={setPreview} classic={classic}/>}
              </Suspense>
            </div>
          </div>
        </main>
      </div>
    </div>
    {mini&&<div className="mini-window"><button title="Переключить" disabled={engine.busy||!engine.settings} onClick={()=>engine.toggle().catch(fail)}><Power/></button>{state}<button title="Развернуть" onClick={()=>size(false)}><Maximize2 size={17}/></button></div>}
    <UpdateNotice hidden={mini||palette||welcome||automatic||!!engine.settings?.gameMode||!!engine.settings?.quiet||prefs?.autoUpdates!==true}/>
    <Commands open={palette&&!mini} onClose={()=>setPalette(false)} onNavigate={nav} onOpenOnboarding={()=>setWelcome(true)}/>
    <Welcome open={welcome&&!mini} onClose={()=>{setWelcome(false);localStorage.setItem(whatsNewKey,"1")}}/>
  </>;
}
createRoot(document.getElementById("root")!).render(<Recovery><Notifications><Engine><Shell/></Engine></Notifications></Recovery>);
