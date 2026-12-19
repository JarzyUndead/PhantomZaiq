import {useEffect,useState} from "react";
import {api,type Watch,type FamilyCheck} from "./api";
import {t} from "./language";

const reason={timeout:t("тайм-аут","timeout"),network:t("нет ответа","no reply"),dns:"DNS",tls:"TLS"};
const date=(at:number)=>new Date(at).toLocaleString();
const vpn=(active:boolean|null)=>active===null?"—":active?t("да","yes"):t("нет","no");
export default function Outages({paused,mtu}:{paused:boolean;mtu?:string}){
  const [watch,setWatch]=useState<Watch>(),[rows,setRows]=useState<FamilyCheck[]>([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  useEffect(()=>{
    const off=api.desktop.onOutages(setWatch);
    api.desktop.outages().then(setWatch).catch(e=>setError(String(e)));
    return off;
  },[]);
  const exportReport=()=>{
    const data={created:new Date().toISOString(),watch,rows,mtu};
    const link=document.createElement("a");
    link.download="PhantomZaiq-connectivity.json";
    link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
  const replied=(family:number)=>rows.some(row=>row.family===family&&row.stage==="http");
  return <section className="pz-panel outages">
    <h2>{t("Журнал обрывов","Connection history")}</h2>
    {watch&&<>
      <p>{watch.mode==="off"?t("Наблюдение выключено. Для включения откройте Параметры → Контроль соединения.","Monitoring is off. Enable it in Preferences → Connection monitoring."):
        watch.mode==="paused"?t("Наблюдение приостановлено","Monitoring paused"):
        watch.current?`${t("Оба сайта недоступны с","Both sites unreachable since")} ${date(watch.current.start)} · ${reason[watch.current.reason]}`:
        watch.last?`${date(watch.last.at)} · ${t("Ответили","Replies")}: ${watch.last.replies}/2`:t("Первая проверка…","First check…")}</p>
      {watch.last?.replies===0&&<strong>{t("Фоновые смены профиля и авто-реакция приостановлены до следующего ответа.","Background profile changes and automatic response paused until a site replies.")}</strong>}
      <details>
        <summary>{t("Последние события","Recent events")} · {watch.history.length}/100</summary>
        <table><thead><tr><th>{t("Начало","Start")}</th><th>{t("Длительность","Duration")}</th><th>{t("Сбой","Failure")}</th><th>AmneziaVPN</th></tr></thead>
          <tbody>{watch.history.map((item,i)=><tr key={i}><td>{date(item.start)}</td><td>{item.interrupted?"≥ ":"≈ "}{Math.round((item.end-item.start)/1000)} {t("с","s")}</td><td>{reason[item.reason]}</td><td>{vpn(item.vpn)}</td></tr>)}</tbody>
        </table>
        <small>{t("≥ — наблюдение прервано. Время оценочное. Сбой двух сайтов не доказывает потерю всего соединения.","≥ means observation stopped. Times are estimates. Two failed sites do not prove a complete outage.")}</small>
      </details>
    </>}
    <h2>IPv4 / IPv6</h2>
    <p>{t("Отдельные HTTPS-запросы к example.com и www.microsoft.com через системные маршруты каждого протокола.","Separate HTTPS requests to example.com and www.microsoft.com using each protocol’s system routes.")}</p>
    {mtu&&<small>{t("MTU активных IPv4-адаптеров, байт","Active IPv4 adapter MTUs in bytes")}: {mtu}. {t("Разные значения у туннеля и Ethernet допустимы.","Different tunnel and Ethernet values are normal.")}</small>}
    <div className="pz-btn-row">
      <button className="pz-btn" disabled={busy||paused} onClick={async()=>{
        setBusy(true);setError("");setRows([]);
        try{setRows(await api.desktop.families())}catch(e){setError(String(e))}finally{setBusy(false)}
      }}>{busy?t("Проверка…","Checking…"):t("Сравнить IPv4 и IPv6","Compare IPv4 and IPv6")}</button>
      <button className="pz-btn" disabled={!watch||busy} onClick={exportReport}>{t("Сохранить JSON","Save JSON")}</button>
      <button className="pz-btn" disabled={!watch?.history.length} onClick={()=>{
        if(confirm(t("Удалить завершённые события?","Clear completed events?")))api.desktop.clearOutages().catch(e=>setError(String(e)));
      }}>{t("Очистить события","Clear events")}</button>
    </div>
    {rows.map(r=><p key={r.host+r.family}>{r.host} · IPv{r.family} · {r.stage==="http"?`HTTP ${r.code} · ${r.ms} ms`:reason[r.stage]}</p>)}
    {!!rows.length&&replied(4)!==replied(6)&&<strong>{t("Ответы только по","Replies only over")} IPv{replied(4)?4:6}. {t("Второй протокол может не поддерживаться сетью.","The network may not support the other protocol.")}</strong>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
