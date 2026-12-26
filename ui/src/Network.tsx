import {useEffect,useState} from "react";
import {ArrowDown,ArrowUp,Cpu,MemoryStick,Wifi} from "lucide-react";
import {api,type Sample,type MemorySample,type Period,type Connection} from "./api";
import ConnectionCheck from "./ConnectionCheck";
import Outages from "./Outages";
import {useNotices} from "pz-legacy";
import {t} from "./language";

function line(values:number[],max:number) {
  return values.map((n,i)=>`${i?"L":"M"}${600*i/Math.max(1,values.length-1)},${142-n*132/max}`).join(" ");
}
const rate=(value:number)=>value>=1?`${value.toFixed(2)} ${t("Мбит/с","Mbps")}`:`${Math.round(value*1000)} ${t("Кбит/с","Kbps")}`;
const activity=(n:number)=>`${n.toFixed(1)}%`;
const amount=(bytes:number)=>bytes<1048576?`${Math.round(bytes/1024)} ${t("КиБ","KiB")}`:`${(bytes/1048576).toFixed(2)} ${t("МиБ","MiB")}`;

function MemoryPeak({paused}:{paused:boolean}){
  const [running,setRunning]=useState(false);
  const [peak,setPeak]=useState<(MemorySample&{count:number;elapsed:number})>();
  const [error,setError]=useState("");
  useEffect(()=>{
    if(!running)return;
    if(paused||document.hidden){setRunning(false);return}
    const start=performance.now();
    let timer:number|undefined,disposed=false;
    const max:MemorySample&{count:number;elapsed:number}={memory:0,count:0,elapsed:0};
    function stop(){
      if(disposed)return;
      disposed=true;
      clearTimeout(timer);
      if(max.count)setPeak({...max});
      setRunning(false);
    }
    async function read(){
      if(disposed)return;
      if(document.hidden||performance.now()-start>=15000){stop();return}
      const before=performance.now();
      try{
        const row=await api.desktop.memory();
        if(disposed)return;
        const elapsed=Math.floor((performance.now()-start)/1000);
        const changed=!max.count||elapsed!==max.elapsed||row.memory>max.memory||
          (row.privateMiB??0)>(max.privateMiB??0)||(row.commitMiB??0)>(max.commitMiB??0);
        if(row.privateMiB!=null)max.privateMiB=Math.max(max.privateMiB??0,row.privateMiB);
        if(row.commitMiB!=null)max.commitMiB=Math.max(max.commitMiB??0,row.commitMiB);
        max.memory=Math.max(max.memory,row.memory);
        max.count++;
        max.elapsed=elapsed;
        if(changed)setPeak({...max});
        timer=window.setTimeout(read,Math.max(0,100-(performance.now()-before)));
      }catch(e){if(!disposed){setError(String(e));stop()}}
    }
    const hide=()=>{if(document.hidden)stop()};
    document.addEventListener("visibilitychange",hide);
    void read();
    return ()=>{disposed=true;clearTimeout(timer);document.removeEventListener("visibilitychange",hide)};
  },[running,paused]);
  const mib=(n?:number)=>n==null?"—":`${n} ${t("МиБ","MiB")}`;
  return <div className="memory-peak">
    <div className="pz-btn-row">
      <button className="pz-btn" disabled={paused} onClick={()=>{
        if(!running){setPeak(undefined);setError("")}
        setRunning(!running);
      }}>{running?t("Остановить замер","Stop sampling"):t("Измерить пик за 15 с","Measure peak for 15 s")}</button>
      {running&&<span>{Math.max(0,15-(peak?.elapsed??0))} {t("с · Откройте Диспетчер задач рядом с этим окном.","s · Open Task Manager beside this window.")}</span>}
    </div>
    {peak&&<p>{t("Пики за быстрый замер","Sampled peaks")} ({peak.count}): {t("частная ОЗУ","private RAM")} {mib(peak.privateMiB)} · {t("с общими страницами","including shared pages")} {mib(peak.memory)} · {t("выделено","committed")} {mib(peak.commitMiB)}</p>}
    <small>{t("Интервал около 100 мс. «Выделено» включает память, которую Windows может хранить вне ОЗУ.","About 100 ms between samples. Committed memory can include pages outside physical RAM.")}</small>
    {error&&<p role="alert">{error}</p>}
  </div>;
}

export default function Network({eco,paused,connection}:{eco:boolean;paused:boolean;connection?:Connection}) {
  const notices=useNotices();
  const [dns,setDns]=useState<Awaited<ReturnType<typeof api.desktop.dns>>>([]);
  const [checking,setChecking]=useState(false);
  const [data,setData]=useState<Sample[]>([]),[history,setHistory]=useState<Period[]>([]);
  const [memoryOpen,setMemoryOpen]=useState(false);
  const [days,setDays]=useState(1),[error,setError]=useState(""),[change,setChange]=useState("");
  const [pings,setPings]=useState<(number|null)[]>([]),[pending,setPending]=useState(false);
  const last=data.at(-1);
  const privateSamples=data.flatMap(row=>row.privateMiB==null?[]:[row.privateMiB]);
  const [adapter,setAdapter]=useState("");
  const selected=adapter?last?.adapters.find(row=>row.name===adapter):last;
  const session=last?.lastSession;
  const [attempts,setAttempts]=useState(5);
  useEffect(()=>{
    const stop=()=>{if(document.hidden)setPending(false)};
    document.addEventListener("visibilitychange",stop);
    return ()=>document.removeEventListener("visibilitychange",stop);
  },[]);
  useEffect(()=>{
    let revision=0;
    const refresh=()=>{
      if(document.hidden||paused)return;
      const request=++revision;
      api.history.list("network").then(rows=>{if(request===revision)setHistory(rows)}).catch(e=>setError(String(e)));
    };
    refresh();
    const off=api.history.onPoint(refresh);
    document.addEventListener("visibilitychange",refresh);
    const timer=window.setInterval(refresh,60000);
    return ()=>{revision++;off();clearInterval(timer);document.removeEventListener("visibilitychange",refresh)};
  },[paused]);
  useEffect(()=>{
    if(paused)return;
    let disposed=false,running=false,timer:number|undefined,previous:Sample|undefined;
    async function read(){
      clearTimeout(timer);
      if(running||document.hidden||disposed)return;
      running=true;
      try{
        const sample=await api.desktop.sample();
        if(disposed)return;
        if(previous && (previous.kind!==sample.kind||previous.connected!==sample.connected)){
          setChange(`${new Date().toLocaleTimeString()} · ${previous.kind} → ${sample.kind}`);
          notices.push(sample.connected?"info":"warning",t("Изменилось подключение","Connection changed"),sample.kind);
        }
        previous=sample;
        setData(rows=>rows.concat(sample).slice(-60)); setError("");
      }catch(e){if(!disposed)setError(String(e))}
      finally{running=false;if(!disposed&&!document.hidden)timer=window.setTimeout(read,eco?10000:2000)}
    }
    void read();
    document.addEventListener("visibilitychange",read);
    return ()=>{disposed=true;clearTimeout(timer);document.removeEventListener("visibilitychange",read)};
  },[eco,paused,notices]);
  useEffect(()=>{
    if(!pending||paused||pings.length>=attempts){setPending(false);return}
    let cancelled=false;
    const timer=setTimeout(()=>{
      if(document.hidden){setPending(false);return}
      api.desktop.ping().then(ms=>{
        if(!cancelled)setPings(items=>items.concat(ms>=0?ms:null));
      }).catch(e=>{if(!cancelled){setError(String(e));setPending(false)}});
    },400);
    return ()=>{cancelled=true;clearTimeout(timer)};
  },[pings,pending,paused,attempts]);
  const points:(Pick<Sample,"up"|"down">|undefined)[]=adapter?data.map(s=>s.adapters.find(row=>row.name===adapter)):data;
  const series=points.slice(points.lastIndexOf(undefined)+1);
  const up=series.map(s=>s!.up),down=series.map(s=>s!.down),max=Math.max(.01,...up,...down);
  const selection=history.find(p=>p.days===days);
  const answers=pings.filter((n):n is number=>n!==null);
  const variation=pings.flatMap((v,i)=>v!==null&&i>0&&pings[i-1]!==null?[Math.abs(v-pings[i-1]!)]:[]);
  const peak=Math.max(1,...answers);
  const mean=(values:number[])=>values.length?`${Math.round(values.reduce((sum,n)=>sum+n,0)/values.length)} ${t("мс","ms")}`:"—";
  return <div className="network-page">
    {error&&<p role="alert">{error}</p>}
    <section className="pz-panel">
      <div className="net-heading"><h2><Wifi size={19}/>{paused?t("Мониторинг приостановлен","Monitoring paused"):last&&!last.connected?t("Нет подключения","Disconnected"):last?.kind||t("Определяем подключение…","Detecting connection…")}</h2><small>{t("Замер каждые","Sampling every")} {eco?10:2} {t("с","s")}</small></div>
      <label className="adapter-select">{t("Адаптер","Adapter")}
        <select value={adapter} onChange={e=>setAdapter(e.target.value)}>
          <option value="">{t("Все активные","All active")}</option>
          {adapter&&!selected&&<option value={adapter}>{adapter} · {t("отключён","offline")}</option>}
          {last?.adapters.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}
        </select>
      </label>
      <div className="numbers">
        <div><span><ArrowDown/>{t("Получено","Download")}</span><strong>{selected?rate(selected.down):"—"}</strong></div>
        <div><span><ArrowUp/>{t("Отправлено","Upload")}</span><strong>{selected?rate(selected.up):"—"}</strong></div>
        <div><span><Cpu/>{t("CPU приложения","App CPU")}</span><strong>{last?activity(last.cpu):"—"}</strong></div>
        <div><span><MemoryStick/>{last?.privateMiB!=null?t("Частная память","Private RAM"):t("Рабочий набор","Working set")}</span><strong>{last?`${last.privateMiB??last.memory} ${t("МиБ","MiB")}`:"—"}</strong></div>
      </div>
      {last&&last.processes.length>0&&<details className="memory-details" onToggle={e=>setMemoryOpen(e.currentTarget.open)}>
        <summary>{t("Память по процессам Electron","Electron memory by process")}</summary>
        {last.processes.map((item,i)=><p key={i}>{({Browser:t("Основной процесс","Main process"),GPU:t("Графика","Graphics"),Utility:t("Служебный процесс","Utility"),Tab:t("Интерфейс","Renderer")} as Record<string,string>)[item.type]??item.type} · {item.privateMiB??item.mb} {t("МиБ","MiB")}</p>)}
        {last.privateMiB!=null?<><p>{t("С общими страницами","Including shared pages")}: {last.memory} {t("МиБ","MiB")}</p>
          <p>{t("Максимум частной памяти по замерам","Highest sampled private RAM")}: {Math.max(...privateSamples)} {t("МиБ","MiB")} · {t("замеров","samples")}: {privateSamples.length}</p></>:
          <p>{t("Windows не передала размер частной памяти.","Private working sets are unavailable.")}</p>}
        <small>{t("В сумме рабочих наборов общие страницы могут учитываться несколько раз. Сетевой движок в эти цифры не входит.","Summed working sets may count shared pages more than once. These figures exclude the network engine.")}</small>
        <MemoryPeak paused={paused||!memoryOpen}/>
      </details>}
      <svg className="traffic" viewBox="0 0 600 150" preserveAspectRatio="none" role="img" aria-label="Трафик активных сетевых адаптеров">
        <defs><linearGradient id="area" x2="0" y2="1"><stop stopColor="var(--accent2)" stopOpacity=".4"/><stop offset="1" stopColor="var(--accent2)" stopOpacity=".01"/></linearGradient></defs>
        {series.length>=2&&<>
          <path d={line(down,max)+" L600,150 L0,150 Z"} fill="url(#area)"/>
          <path d={line(down,max)} fill="none" stroke="var(--accent2)" strokeWidth="2"/>
          <path d={line(up,max)} fill="none" stroke="var(--mint)" strokeWidth="2"/>
        </>}
      </svg>
      {change&&<small>{change}</small>}
      {adapter? <small>{selected&&"rx" in selected?`${t("Счётчики Windows","Windows counters")} · ↓ ${amount(selected.rx)} · ↑ ${amount(selected.tx)} · ${t("Отброшено пакетов","Discarded packets")}: ${selected.dropped}`:t("Адаптер недоступен","Adapter unavailable")}</small>:
        <small>{last?.connected?t(`Активных адаптеров: ${last.adapterCount}. При включённом VPN сумма может учитывать одни и те же данные дважды.`,`Active adapters: ${last.adapterCount}. VPN traffic may be counted twice in the total.`):t("Ожидание подключения","Waiting for connection")}</small>}
    </section>
    {session&&!paused&&<section className="pz-panel game-report">
      <h2>{t("Последний игровой сеанс","Last game session")}</h2>
      <p>{new Date(session.start).toLocaleString()} · {Math.round((session.end-session.start)/1000)} {t("с","s")}</p>
      {session.adapters.map(a=><p key={a.name}>{a.name} · ↓ {amount(a.rx)} · ↑ {amount(a.tx)} · {t("Отброшено пакетов","Discarded packets")}: {a.dropped}</p>)}
      <small>{t("Трафик всего ПК за время игрового режима. Счётчики адаптеров могут пересекаться.","All PC traffic during game mode. Adapter counters can overlap.")} {session.partial&&t("Часть счётчиков изменилась или сбросилась и исключена.","Changed or reset counters were omitted.")}</small>
    </section>}
    <div className="split">
      <section className="pz-panel"><h2>{t("Качество соединения","Connection quality")}</h2>
        <p>{t("ICMP к 1.1.1.1 по маршруту Windows. Выбор адаптера меняет только график трафика.","ICMP to 1.1.1.1 via the Windows route. Adapter selection only affects traffic statistics.")}</p>
        <div className="pz-btn-row">
          {[5,20].map(n=><button key={n} className="pz-btn" disabled={pending} aria-pressed={attempts===n} onClick={()=>setAttempts(n)}>{n} {t("запросов","requests")}</button>)}
          <button className="pz-btn" disabled={paused} onClick={()=>{if(pending)setPending(false);else{setPings([]);setPending(true)}}}>{pending?`${t("Стоп","Stop")} ${pings.length}/${attempts}`:t("Измерить пинг","Measure ping")}</button>
        </div>
        {!!pings.length&&<div className="ping-chart" role="img" aria-label={t("Задержка по запросам","Latency by request")}>
          {pings.map((ms,i)=><div key={i} title={`#${i+1}: ${ms===null?t("без ответа","no reply"):ms+" ms"}`}>
            <span>{ms??"×"}</span><i className={ms===null?"miss":""} style={{height:ms===null?5:Math.max(4,ms*62/peak)}}/>
          </div>)}
        </div>}
        {!!pings.length&&<p>{t("Пинг","Ping")} {mean(answers)} · {t("Джиттер","Jitter")} {mean(variation)} · {t("Без ответа","No reply")} {activity(100*(1-answers.length/pings.length))}</p>}
        <small>{t("Джиттер — средняя разница соседних ответов. Пропуски ICMP возможны при фильтрации и не доказывают потерю игровых пакетов.","Jitter is the mean absolute difference between consecutive replies. ICMP filtering can cause missed replies even when game packets arrive.")}</small>
      </section>
      <section className="pz-panel"><h2>{t("История доступности","Availability history")}</h2>
        <div>{[1,7,30].map(n=><button className="pz-btn" key={n} aria-pressed={days===n} onClick={()=>setDays(n)}>{n} {t("дн.",n===1?"day":"days")}</button>)}</div>
        <p>{selection?.total?`${activity(100*selection.passed/selection.total)} ${t("успешно","successful")} · ${selection.count} ${t("замеров","checks")} · ${mean(selection.avgLatencyMs===null?[]:[selection.avgLatencyMs])}`:t("Нет замеров за этот период","No checks for this period")}</p>
        <small>{t("История накапливается во время работы движка.","History is recorded while the engine is running.")}</small>
      </section>
    </div>
    <ConnectionCheck paused={paused} connection={connection}/>
    <Outages paused={paused} mtu={last?.mtu}/>
    <section className="pz-panel"><h2>{t("Проверка DNS","DNS test")}</h2>
      <p>{t("Проверка времени ответа для example.com, www.microsoft.com и github.com без изменения DNS Windows.","Measure response times for example.com, www.microsoft.com and github.com without changing Windows DNS settings.")}</p>
      <button className="pz-btn" disabled={checking||paused} onClick={async()=>{
        setChecking(true);
        try{setDns(await api.desktop.dns())}catch(e){setError(String(e))}finally{setChecking(false)}
      }}>{checking?t("Проверка…","Checking…"):t("Проверить DNS","Test DNS")}</button>
      {dns.map(item=><p key={item.host}>{item.host} · {item.ok?`${item.ms} ${t("мс","ms")}`:t("нет ответа","no reply")}</p>)}
      {dns.some(item=>!item.ok)&&<small>{t("Проверьте доступность интернета и настройки DNS на адаптере. Один пропущенный ответ не доказывает сбой DNS.","Check your connection and adapter DNS settings. A single missed reply is inconclusive.")}</small>}
    </section>
  </div>;
}
