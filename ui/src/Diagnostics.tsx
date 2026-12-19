import {useEffect,useMemo,useRef,useState} from "react";
import {api,type Check,type EngineStatus,type Info,type LogEntry,type Report} from "./api";
import {t} from "./language";

const limit=400;
const describe=(r:Check)=>[r.key,r.status,r.httpStatus&&`HTTP ${r.httpStatus}`,r.latencyMs!=null&&`${r.latencyMs} ms`,r.error].filter(Boolean).join(" · ");

export default function Diagnostics(){
  const [info,setInfo]=useState<Info>(),[status,setStatus]=useState<EngineStatus>();
  const [targets,setTargets]=useState(0),[lists,setLists]=useState([0,0]);
  const [entries,setEntries]=useState<LogEntry[]>([]),[level,setLevel]=useState("all"),[query,setQuery]=useState("");
  const [follow,setFollow]=useState(true),log=useRef<HTMLPreElement>(null);
  const [host,setHost]=useState(""),[site,setSite]=useState<Check>(),[report,setReport]=useState<Report>();
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  async function run(task:()=>Promise<void>){
    setBusy(true);setMessage("");
    try{await task()}catch(e){setMessage(String(e))}finally{setBusy(false)}
  }
  async function refresh(){
    const [app,state,config,files,history]=await Promise.all([api.app.info(),api.process.status(),api.targets.list(),api.lists.list(),api.logs.list(limit)]);
    setInfo(app);setStatus(state);setTargets(config.targets.length);
    setLists([files.filter(f=>f.exists).length,files.length]);setEntries(history.entries.slice(-limit));
  }
  useEffect(()=>{
    const off=api.process.onStatus(setStatus);
    const unsubscribe=api.logs.onEntry(row=>setEntries(rows=>rows.concat(row).slice(-limit)));
    void run(refresh);
    return ()=>{off();unsubscribe()};
  },[]);
  const lines=useMemo(()=>{
    const search=query.trim().toLowerCase();
    return entries.filter(row=>(level==="all"||row.level===level)&&`${row.stream} ${row.message}`.toLowerCase().includes(search))
      .map(row=>`${new Date(row.timestamp).toLocaleTimeString()}  ${row.level}  ${row.stream}  ${row.message}`).join("\n");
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
  return <div className="editor" data-locked={busy}>
    <section className="pz-panel">
      <h2>{t("Состояние системы","System status")}</h2>
      <p>{[status?.state,status?.profileName,status?.uptimeMs&&`${Math.floor(status.uptimeMs/1000)} s`].filter(Boolean).join(" · ")}</p>
      {status?.error&&<p role="alert">{status.error}</p>}
      {status&&checks.map(([name,ok,detail])=><div key={name} className="editor-row"><span><b className={ok?"check-ok":"check-warning"}>{ok?"✓":"!"}</b> {name}</span>{detail}</div>)}
      <div className="pz-btn-row">
        <button className="pz-btn" disabled={busy} onClick={()=>run(refresh)}>{t("Обновить","Refresh")}</button>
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
        setReport(await api.health.check({timeoutMs:healthTimeoutMs}));
      })}>{t("Проверить сервисы","Check services")}</button>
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
        <button className="pz-btn" disabled={busy} onClick={()=>run(async()=>{await api.logs.clear();setEntries([])})}>{t("Очистить журнал","Clear log")}</button>
      </div>
      <pre ref={log} className="system-log">{lines||t("Нет записей","No entries")}</pre>
    </section>
    {(message||busy)&&<output className="banner">{busy?t("Выполняется…","Working…"):message}</output>}
  </div>;
}
