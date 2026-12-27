import {memo,useCallback,useEffect,useRef,useState} from "react";
import {t} from "./language";
import {ChevronDown,Music2,Power,RefreshCw,RotateCw} from "lucide-react";
import {History,Integrations,useEngine,useNotices} from "pz-legacy";
import {api,type Category,type CheckProgress,type Info,type Point,type Prefs,type TikTokState} from "./api";
import {ServicesModal} from "./ServiceVisibility";
import {categoriesFromTargets,type ServiceCategoryVisual} from "./services";

// Up to 72 samples × all service categories. Proxy progress, settings and
// unrelated status changes do not change the chart.
const HistoryChart=memo(History);

function Uptime({start,mini}:{start:string;mini:boolean}){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(mini)return;
    let timer:number;
    const change=()=>{
      clearInterval(timer);
      if(!document.hidden){setNow(Date.now());timer=window.setInterval(()=>setNow(Date.now()),1000)}
    };
    change();document.addEventListener("visibilitychange",change);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",change)};
  },[mini]);
  const sec=Math.max(0,Math.floor((now-Date.parse(start))/1000));
  return <> · {t("работает","uptime")} {[Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,"0")).join(":")}</>;
}
function Stat({value,label,hint}:{value:string|number;label:string;hint:string}){
  return <div className="pz-stat"><span className="pz-stat-label">{label}</span>
    <span className="pz-stat-value">{value}</span><span className="pz-stat-hint">{hint}</span></div>;
}
export default function Dashboard({onNavigate,paused,mini,prefs}:{onNavigate:(id:string)=>void;paused:boolean;mini:boolean;prefs?:Prefs}){
  const engine=useEngine(),{profiles,busy,status,active,settings}=engine;
  const notices=useNotices();
  const [points,setPoints]=useState<Point[]>([]),[info,setInfo]=useState<Info>(),[checking,setChecking]=useState(false);
  const [manual,setManual]=useState<Category[]>();
  const [progress,setProgress]=useState<CheckProgress|null>(null);
  const [duration,setDuration]=useState<number>();
  const [count,setCount]=useState(0);
  const [disabled,setDisabled]=useState<string[]>([]);
  const [categories,setCategories]=useState<ServiceCategoryVisual[]>(()=>categoriesFromTargets([]));
  const [servicesOpen,setServicesOpen]=useState(false),[servicesBusy,setServicesBusy]=useState(false);
  const [tiktok,setTiktok]=useState<TikTokState>(),[tiktokBusy,setTiktokBusy]=useState<"open"|"disable">();
  const proxyRequest=useRef(0);
  const fail=useCallback((e:unknown)=>notices.push("error",t("Не удалось выполнить действие","Action failed"),String(e)),[notices]);
  const clearHistory=useCallback(()=>{
    if(confirm(t("Очистить историю доступности?","Clear availability history?")))
      api.history.clear().then(()=>{setPoints([]);setCount(0);setManual(undefined)}).catch(fail);
  },[fail]);
  useEffect(()=>{
    let mounted=true;
    let revision=0;
    const refresh=()=>{
      if(document.hidden)return;
      const request=++revision;
      api.history.list("dashboard").then(rows=>{
        if(mounted&&request===revision){setPoints(rows.recent);setCount(rows.count)}
      }).catch(fail);
    };
    const off=api.history.onPoint(()=>{refresh();setManual(undefined);setDuration(undefined)});
    const offProgress=api.health.onProgress(setProgress);
    let settingsChanged=false, proxyChanged=false;
    const offSettings=api.settings.onChange(s=>{
      settingsChanged=true;
      setDisabled(Array.isArray(s?.disabledCategories)?s.disabledCategories:[]);
    });
    const offTikTok=api.tiktok.onState(s=>{
      proxyChanged=true;
      if(s&&typeof s==="object")setTiktok(s);
    });
    document.addEventListener("visibilitychange",refresh);
    refresh();
    api.app.info().then(data=>{if(mounted)setInfo(data)}).catch(fail);
    api.targets.list().then(r=>{if(mounted)setCategories(categoriesFromTargets(r?.targets))}).catch(()=>{});
    api.settings.get().then(s=>{if(mounted&&!settingsChanged)setDisabled(Array.isArray(s?.disabledCategories)?s.disabledCategories:[])}).catch(fail);
    api.tiktok.state().then(s=>{if(mounted&&!proxyChanged&&s&&typeof s==="object")setTiktok(s)}).catch(fail);
    engine.reloadProfiles().catch(fail);
    return ()=>{mounted=false;off();offProgress();offSettings();offTikTok();document.removeEventListener("visibilitychange",refresh)};
  },[]);
  async function updateServices(next:string[]){
    if(servicesBusy)return;
    setServicesBusy(true);
    try{
      const saved=await api.settings.save({disabledCategories:next});
      setDisabled(Array.isArray(saved?.disabledCategories)?saved.disabledCategories:next);
    }catch(e){fail(e)}finally{setServicesBusy(false)}
  }
  async function tiktokAction(action:"open"|"disable"){
    if(tiktokBusy==="disable"||tiktokBusy===action)return;
    const request=++proxyRequest.current;
    setTiktokBusy(action);
    try{
      const next=action==="open"?await api.tiktok.open():await api.tiktok.disable();
      if(request!==proxyRequest.current)return;
      if(next&&typeof next==="object")setTiktok(next);
      if(action==="open"&&next?.phase==="error")notices.push("error",t("TikTok не подключился","TikTok did not connect"),next.error??"");
    }catch(e){if(request===proxyRequest.current)fail(e)}
    finally{if(request===proxyRequest.current)setTiktokBusy(undefined)}
  }
  async function check(){
    setChecking(true);
    try {
      const report=await api.health.check({timeoutMs:settings?.healthTimeoutMs||4000});
      if(!report){
        notices.push("info",t("Проверка отменена: состояние изменилось","Check cancelled because the state changed"));
        return;
      }
      const groups=new Map<string,Category & {ms:number[]}>();
      for(const row of report.results){
        const c=groups.get(row.category)??{name:row.category,total:0,passed:0,ms:[] as number[]};
        c.total++;
        if(row.status==="ok"){
          c.passed++;
          if(row.latencyMs!==null)c.ms.push(row.latencyMs);
        }
        groups.set(row.category,c);
      }
      setManual([...groups.values()].map(c=>({...c,latencyMs:c.ms.length?Math.round(c.ms.reduce((s,n)=>s+n,0)/c.ms.length):null})));
      setDuration(report.durationMs);
      notices.push(report.passed===report.total?"success":"warning",`${t("Доступно","Reachable")}: ${report.passed}/${report.total}`);
    }catch(e){fail(e)}finally{setChecking(false)}
  }
  const last=points.at(-1), allServices=progress?.categories??manual??last?.categories??[];
  const testing=checking||!!progress;
  const services=allServices.filter(c=>!disabled.includes(c.name.toLowerCase()));
  const time=last?new Date(last.at).toLocaleTimeString("ru-RU"):"";
  const state=status?.state??"loading";
  const title=({running:t("Защита включена","Protection on"),starting:t("Включение…","Starting…"),stopping:t("Остановка…","Stopping…"),stopped:t("Защита выключена","Protection off"),error:t("Ошибка запуска","Start failed")} as Record<string,string>)[state]??t("Проверка…","Checking…");
  const wait=busy||servicesBusy||!settings||!status||state==="starting"||state==="stopping";
  const own=profiles.filter(p=>!p.builtin).length;
  const warnings=[
    info&&!info.isAdmin&&t("Для запуска драйвера могут потребоваться права администратора.","The driver may require administrator privileges."),
    info&&!info.engineReady&&t("Проверьте файлы движка и конфигурацию.","Check engine files and configuration."),
    status&&!status.driver.filePresent&&t("Файлы драйвера не найдены.","Driver files missing."),
    !!status?.duplicatePids.length&&`${t("Другие экземпляры движка","Other engine instances")}: ${status?.duplicatePids.join(", ")}.`
  ].filter(Boolean);
  const visible=(prefs?.cards??"history,services,extras").split(",").filter(key=>!key.startsWith("-"));
  const pair=visible.filter(key=>key!=="extras");
  const paired=pair.length===2&&visible[1]!=="extras";
  const glow=prefs?.glow??50;
  return <div className="flex flex-col gap-4" data-idle-blocked={checking||wait||servicesOpen||!!tiktokBusy} data-locked={servicesBusy}>
    <section className="pz-hero relative overflow-hidden" data-cover={!!prefs?.cover} style={{"--glow":glow/100,"--cover":prefs?.cover?`url("${prefs.cover}")`:"none"} as React.CSSProperties}>
      <button className="power-button" data-active={active} disabled={wait} aria-label={active?t("Выключить","Turn off"):t("Включить","Turn on")} onClick={()=>engine.toggle().catch(fail)}>
        {wait?<RefreshCw className="animate-spin"/>:<Power strokeWidth={1.6}/>}
      </button>
      <div className="hero-info">
        <div><h2 className="status-text" aria-live="polite">{title}</h2>
          <p>{active?<>{status?.profileName}{status?.startedAt&&<Uptime start={status.startedAt} mini={mini}/>}</>: t("Выберите профиль и нажмите кнопку включения","Choose a profile and press the power button")}</p></div>
        <div className="hero-controls">
          <label><select aria-label={t("Профиль","Profile")} value={settings?.presetId||""} disabled={wait||(paused&&active)}
            onChange={e=>engine.selectProfile(e.target.value).catch(fail)}>
            {[false,true].map(builtin=><optgroup key={String(builtin)} label={builtin?t("Встроенные","Built-in"):t("Мои профили","My profiles")}>
              {profiles.filter(p=>p.builtin===builtin).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
            </optgroup>)}
          </select><ChevronDown size={16}/></label>
          {active&&<button disabled={wait||paused} onClick={()=>engine.restart().catch(fail)}><RotateCw size={15}/>{t("Перезапустить","Restart")}</button>}
        </div>
        {status?.error&&<button className="hero-error" onClick={()=>onNavigate("diagnostics")}>{status.error} · {t("Открыть журнал","Open log")}</button>}
      </div>
      <div className="pz-hero-stats">
        <Stat label={t("Профилей","Profiles")} value={profiles.length} hint={`${t("своих","custom")}: ${own}`}/>
        <Stat label={t("Замеров","Checks")} value={count} hint={last?`${t("последний","last")} ${time}`:t("пока нет","none yet")}/>
        <Stat label={t("Версия","Version")} value={info?.version||"—"} hint={info?.isAdmin?t("администратор","administrator"):t("обычный режим","standard user")}/>
      </div>
    </section>
    {!!warnings.length&&<div className="banner">{warnings.join(" ")}</div>}
    {(()=>{
      const phase=tiktok?.phase??"off", starting=phase==="starting", connected=phase==="connected", failed=phase==="error";
      const statusText=connected
        ?t(`Подключено: ${tiktok?.countryName??"зарубежный сервер"}${tiktok?.latencyMs!=null?` · ${tiktok.latencyMs} мс`:""} · через прокси идёт только трафик TikTok`,
            `Connected: ${tiktok?.countryName??"foreign server"}${tiktok?.latencyMs!=null?` · ${tiktok.latencyMs} ms`:""} · only TikTok traffic goes through the proxy`)
        :starting
          ?t(`Подбираем рабочий сервер… проверено ${tiktok?.checked??0}${tiktok?.poolSize?` · готово серверов: ${tiktok.poolSize}`:""}`,
              `Looking for a working server… checked ${tiktok?.checked??0}${tiktok?.poolSize?` · ready servers: ${tiktok.poolSize}`:""}`)
          :failed
            ?tiktok?.error??t("Не удалось подключиться. Нажмите «Повторить».","Connection failed. Press Retry.")
            :t("Обход TikTok через локальный Xray: автоподбор зарубежного сервера и системный PAC только для TikTok.","TikTok bypass via local Xray: automatic foreign server selection and a system PAC for TikTok only.");
      return <section className="pz-panel tiktok-card" aria-label="TikTok">
        <span className="tiktok-ico"><Music2 size={19} strokeWidth={1.8} aria-hidden/></span>
        <div className="tiktok-meta">
          <b><span className={`dot ${connected?"ok":starting?"busy":failed?"err":""}`}/>TikTok</b>
          <small>{statusText}</small>
        </div>
        <div className="tiktok-actions">
          {(connected||starting||failed)&&<button className="pz-btn" disabled={tiktokBusy==="disable"} onClick={()=>tiktokAction("disable")}>
            {starting?t("Отменить","Cancel"):t("Выключить","Disable")}</button>}
          <button className="pz-btn primary" disabled={!!tiktokBusy||starting||paused} onClick={()=>tiktokAction("open")}>
            {starting?t("Подбор сервера…","Picking server…"):connected?t("Открыть TikTok","Open TikTok"):failed?t("Повторить","Retry"):t("Включить TikTok","Enable TikTok")}
          </button>
        </div>
      </section>;
    })()}
    {!!visible.length&&<div className="pz-dash-grid custom-layout" data-layout={paired?pair[0]:"stack"}>
      {visible.map(key=>key==="history"?
      <section key={key} className="rounded-2xl pz-dash-history">
        <header><h2>{t("История доступности","Availability history")}</h2></header>
        <HistoryChart points={points} onClear={clearHistory}/>
      </section>:key==="services"?
      <section key={key} className="rounded-2xl pz-dash-services">
        <header><h2>{t("Сервисы","Services")}</h2><div className="pz-btn-row">
          <button className="svc-tune" type="button" disabled={wait||checking||(active&&paused)} onClick={()=>setServicesOpen(true)}>{t("Настроить","Configure")}</button>
          <button disabled={testing||paused||wait} onClick={check}><RefreshCw size={14} className={testing?"animate-spin":""}/>{testing?t("Проверка…","Checking…"):t("Проверить","Check")}</button>
        </div></header>
        {progress&&<div className="check-progress"><progress aria-label={t("Проверено адресов","Addresses checked")} value={progress.completed} max={progress.total||1}/><span>{progress.completed}/{progress.total}</span></div>}
        {!services.length?<p>{testing?t("Ожидаем ответы…","Waiting for responses…"):t("Нажмите «Проверить», чтобы узнать доступность сервисов.","Press Check to test service availability.")}</p>:<div className="flex">
          {services.map(c=><span key={c.name} className="inline-flex items-center" title={`${c.passed}/${c.total}`}>
            <i className={`service-dot ${c.passed===c.total?"good":c.passed?"partial":"bad"}`}/>{c.name}
            <span className="tabular-nums text-slate-500">{c.latencyMs!=null?`${c.latencyMs} ${t("мс","ms")}`:`${c.passed}/${c.total}`}</span>
          </span>)}
        </div>}
        {!testing&&last&&!manual&&<p>{t("Последний замер","Last check")}: {time}</p>}
        {!testing&&manual&&duration!=null&&<p>{t("Время проверки","Check duration")}: {duration} {t("мс","ms")}</p>}
      </section>:
      <Integrations key={key} onNavigate={onNavigate}/>)}
    </div>}
    <ServicesModal open={servicesOpen} categories={categories} disabled={disabled} busy={servicesBusy} onChange={updateServices} onClose={()=>setServicesOpen(false)}/>
  </div>;
}
