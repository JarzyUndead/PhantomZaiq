import {useEffect,useMemo,useRef,useState} from "react";
import {api,type AutoRulesDiagnostics,type Check,type CheckProgress,type EngineStatus,type Info,type LogEntry,type Report} from "./api";
import {t} from "./language";

const limit=400;
const timestamps=new WeakMap<LogEntry,string>();
function logTime(row:LogEntry){
  let time=timestamps.get(row);
  if(time===undefined){
    time=new Date(row.timestamp).toLocaleTimeString();
    timestamps.set(row,time);
  }
  return time;
}
const describe=(r:Check)=>[r.key,r.status,r.httpStatus&&`HTTP ${r.httpStatus}`,r.latencyMs!=null&&`${r.latencyMs} ms`,r.error].filter(Boolean).join(" · ");
function appendNew(rows:LogEntry[],batch:LogEntry[]){
  // A snapshot requested while a batch was pending may already include some of it.
  const last=rows.at(-1)?.id??0;
  const fresh=batch.filter(entry=>entry.id>last);
  return fresh.length?rows.concat(fresh).slice(-limit):rows;
}

export default function Diagnostics({mini}:{mini:boolean}){
  const [info,setInfo]=useState<Info>(),[status,setStatus]=useState<EngineStatus>();
  const [targets,setTargets]=useState(0),[lists,setLists]=useState([0,0]);
  const [entries,setEntries]=useState<LogEntry[]>([]),[level,setLevel]=useState("all"),[query,setQuery]=useState("");
  const logRequest=useRef(0);
  const [follow,setFollow]=useState(true),log=useRef<HTMLPreElement>(null);
  const [host,setHost]=useState(""),[site,setSite]=useState<Check>(),[report,setReport]=useState<Report>();
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const [progress,setProgress]=useState<CheckProgress|null>(null);
  const [autoRules,setAutoRules]=useState<AutoRulesDiagnostics>();
  async function run(task:()=>Promise<void>){
    setBusy(true);setMessage("");
    try{await task()}catch(e){setMessage(String(e))}finally{setBusy(false)}
  }
  async function refresh(){
    const [app,state,config,files,rules]=await Promise.all([api.app.info(),api.process.status(true),api.targets.list(),api.lists.list(),api.autoRules.list().catch(()=>undefined)]);
    setInfo(app);setStatus(state);setTargets(config.targets.length);
    setLists([files.filter(f=>f.exists).length,files.length]);
    if(rules&&typeof rules==="object"&&Array.isArray(rules.rules))setAutoRules(rules);
  }
  async function refreshLog(){
    const id=++logRequest.current;
    const history=await api.logs.list(limit);
    if(id===logRequest.current)setEntries(rows=>appendNew(history.entries.slice(-limit),rows));
  }
  useEffect(()=>{
    const off=api.process.onStatus(setStatus);
    const stop=api.health.onProgress(setProgress);
    void run(refresh);
    return ()=>{off();stop()};
  },[]);
  useEffect(()=>{
    if(mini)return;
    let unsubscribe:(()=>void)|undefined;
    const stop=()=>{logRequest.current++;unsubscribe?.();unsubscribe=undefined};
    const change=()=>{
      if(document.hidden){stop();return}
      if(unsubscribe)return;
      unsubscribe=api.logs.onBatch(batch=>setEntries(rows=>appendNew(rows,batch)));
      refreshLog().catch(e=>setMessage(String(e)));
    };
    document.addEventListener("visibilitychange",change);
    change();
    return ()=>{stop();document.removeEventListener("visibilitychange",change)};
  },[mini]);
  const lines=useMemo(()=>{
    const search=query.trim().toLowerCase();
    return entries.filter(row=>(level==="all"||row.level===level)&&(!search||`${row.stream} ${row.message}`.toLowerCase().includes(search)))
      .map(row=>`${logTime(row)}  ${row.level}  ${row.stream}  ${row.message}`).join("\n");
  },[entries,query,level]);
  useEffect(()=>{if(follow&&log.current)log.current.scrollTop=log.current.scrollHeight},[follow,lines]);
  const checks:[string,boolean,string?][]=[
    [t("Права администратора","Administrator privileges"),!!info?.isAdmin],
    [t("Файлы движка и конфигурация","Engine files and configuration"),!!info?.engineReady],
    [t("Файлы драйвера","Driver files"),!!status?.driver.filePresent],
    [t("Служба драйвера","Driver service"),status?.driver.serviceState==="running",status?.driver.serviceState??"—"],
    [t("Цели проверки","Check targets"),targets>0,String(targets)],
    [t("Списки","Lists"),lists[0]>0&&lists[0]===lists[1],lists.join("/")],
    [t("Дубли процессов","Duplicate processes"),status?.duplicatePids.length===0,status?.duplicatePids.join(", ")||"0"]
  ];
  const copy=()=>run(async()=>{
    const text=[`PhantomZaiq ${info?.version} · ${info?.platform} · ${new Date().toISOString()}`,
      ...checks.map(([name,ok,detail])=>`${ok?"[ok]":"[!]"} ${name} ${detail??""}`),
      ...(report?[`${report.passed}/${report.total}`,...report.results.map(r=>describe({...r,error:undefined}))]:[])];
    await navigator.clipboard.writeText(text.join("\r\n"));
    setMessage(t("Отчёт скопирован","Report copied"));
  });
  const rules=Array.isArray(autoRules?.rules)?autoRules.rules:[];
  const rollbacks=Array.isArray(autoRules?.rollbacks)?autoRules.rollbacks:[];
  const scopeLabel=(key:string)=>({discord:"Discord",youtube:"YouTube",googlevideo:"Googlevideo (YouTube)"} as Record<string,string>)[key]??key;
  const applyDiagnostics=(next?:AutoRulesDiagnostics|null)=>{if(next&&Array.isArray(next.rules))setAutoRules(next)};
  const when=(value?:string)=>value?new Date(value).toLocaleString():"—";
  const refreshRules=async()=>{applyDiagnostics(await api.autoRules.list());await refresh();await refreshLog()};
  return <div className="editor" data-locked={busy}>
    <section className="pz-panel">
      <h2>{t("Состояние системы","System status")}</h2>
      <p>{[status?.state,status?.profileName,status?.uptimeMs&&`${Math.floor(status.uptimeMs/1000)} s`].filter(Boolean).join(" · ")}</p>
      {(status?.state==="running"&&status.autoRules&&Object.keys(status.autoRules).length>0||rules.length>0)&&<details>
        <summary>{t("Правила HTTPS в «Авто»","Auto HTTPS rules")}</summary>
        {rules.length>0?rules.map(rule=><div className="editor-row" key={rule.scope}>
          <span>{rule.scope.startsWith("site:")?rule.scope:scopeLabel(rule.scope)} · {rule.profileName}{rule.rolledBack?` · ${t("откат","rolled back")}`:""}</span>
          <span>{rule.source} · {t("проверено","verified")}: {when(rule.lastVerifiedAt)} · ✓{rule.successStreak} ✗{rule.failureStreak}</span>
          <small>{rule.reason} · {t("применено","applied")}: {when(rule.at)}{rule.rolledBackFrom?` · ${t("возвращено с","reverted from")} ${rule.rolledBackFrom}`:""}</small>
          <button className="pz-btn" disabled={busy} onClick={()=>run(async()=>{
            if(!confirm(t("Сбросить правило и вернуть базовый пресет?","Reset this rule and restore the base preset?")))return;
            applyDiagnostics(await api.autoRules.reset(rule.scope));await refreshRules();
          })}>{t("Сбросить правило","Reset rule")}</button>
        </div>):Object.entries(status?.autoRules??{}).map(([key,name])=><div className="editor-row" key={key}>
          <span>{scopeLabel(key)}</span>
          <span>{name}</span>
        </div>)}
        {rules.length>0&&<div className="pz-btn-row">
          <button className="pz-btn" disabled={busy} onClick={()=>run(async()=>{
            applyDiagnostics(await api.autoRules.checkNow());await refreshRules();
          })}>{t("Проверить сейчас","Check now")}</button>
          <button className="pz-btn" disabled={busy} onClick={()=>run(async()=>{
            if(!confirm(t("Сбросить все правила «Авто» и вернуть базовые пресеты?","Reset all Auto rules and restore the base presets?")))return;
            applyDiagnostics(await api.autoRules.reset());await refreshRules();
          })}>{t("Сбросить все правила „Авто“","Reset all Auto rules")}</button>
        </div>}
        {rollbacks.map(row=><small key={`rollback-${row.scope}-${row.at}`}>{t("Откат","Rollback")}: {row.scope} · {row.profileId} → {row.restoredProfileId} · {when(row.at)} · {row.reason}{row.recovered?` · ${t("сервис восстановлен","service recovered")}`:""}</small>)}
        {autoRules?.lastRestoreError&&<p role="alert">{t("Ошибка применения правил","Rule apply error")}: {autoRules.lastRestoreError.message}</p>}
        {autoRules?.udp&&<small>{autoRules.udp.recommendation}</small>}
        <small>{t("Проверяется ответ HTTPS. Голос Discord и воспроизведение видео нужно проверить в самих сервисах.","Checks HTTPS responses. Test Discord voice and video playback in the apps.")}</small>
      </details>}
      {status?.error&&<p role="alert">{status.error}</p>}
      {status&&checks.map(([name,ok,detail])=><div key={name} className="editor-row"><span><b className={ok?"check-ok":"check-warning"}>{ok?"✓":"!"}</b> {name}</span>{detail}</div>)}
      <div className="pz-btn-row">
        <button className="pz-btn" disabled={busy} onClick={()=>run(async()=>{await Promise.all([refresh(),refreshLog()])})}>{t("Обновить","Refresh")}</button>
        <button className="pz-btn" disabled={busy||!info} onClick={copy}>{t("Копировать отчёт","Copy report")}</button>
        <button className="pz-btn" disabled={busy} onClick={()=>run(()=>api.app.openFolder("engine"))}>{t("Папка движка","Engine folder")}</button>
        <button className="pz-btn" disabled={busy} onClick={()=>{
          if(confirm(t("Остановить движок и службу драйвера? Текущий профиль отключится.","Stop the engine and driver service? The current profile will disconnect.")))void run(async()=>{
            const result=await api.process.cleanup();setStatus(result.status);setMessage(result.actions.join("\n"));
          });
        }}>{t("Аварийная остановка","Emergency stop")}</button>
      </div>
    </section>
    <section className="pz-panel">
      <h2>{t("Доступность сервисов","Service availability")}</h2>
      <button className="pz-btn" disabled={busy} onClick={()=>run(async()=>{
        const {healthTimeoutMs}=await api.settings.get();
        const next=await api.health.check({timeoutMs:healthTimeoutMs});
        setReport(next??undefined);
        if(!next)setMessage(t("Проверка отменена: состояние изменилось","Check cancelled because the state changed"));
      })}>{t("Проверить сервисы","Check services")}</button>
      {progress&&<p>{t("Проверено адресов","Addresses checked")}: {progress.completed}/{progress.total}</p>}
      {report&&<>
        <p>{report.passed}/{report.total} · {report.durationMs} ms</p>
        {[...report.results].sort((a,b)=>Number(a.status==="ok")-Number(b.status==="ok")).map((r,i)=><p key={i}>{r.category} · {describe(r)}</p>)}
      </>}
      <form className="pz-btn-row" onSubmit={e=>{e.preventDefault();if(!busy&&host.trim())void run(async()=>{
        setSite(undefined);setSite(await api.health.checkSite(host.trim(),(await api.settings.get()).healthTimeoutMs));
      })}}>
        <input aria-label={t("Домен или IP","Domain or IP")} placeholder="example.com" value={host} onChange={e=>setHost(e.target.value)}/>
        <button className="pz-btn" disabled={busy||!host.trim()}>{t("Проверить адрес","Check address")}</button>
      </form>
      {site&&<p>{describe(site)}</p>}
    </section>
    <section className="pz-panel">
      <h2>{t("Журнал","Log")} · {entries.length}/{limit}</h2>
      <div className="pz-btn-row">
        <input placeholder={t("Поиск по журналу","Search log")} value={query} onChange={e=>setQuery(e.target.value)}/>
        <select aria-label={t("Уровень","Level")} value={level} onChange={e=>setLevel(e.target.value)}>
          {["all","info","warn","error"].map(v=><option key={v} value={v}>{v==="all"?t("Все","All"):v}</option>)}
        </select>
        <label><input type="checkbox" checked={follow} onChange={e=>setFollow(e.target.checked)}/> {t("Автопрокрутка","Follow log")}</label>
        <button className="pz-btn" disabled={busy} onClick={()=>run(async()=>{
          logRequest.current++;
          await api.logs.clear();setEntries([]);await refreshLog();
        })}>{t("Очистить журнал","Clear log")}</button>
      </div>
      <pre ref={log} className="system-log">{lines||t("Нет записей","No entries")}</pre>
    </section>
    {(message||busy)&&<output className="banner">{busy?t("Выполняется…","Working…"):message}</output>}
  </div>;
}
