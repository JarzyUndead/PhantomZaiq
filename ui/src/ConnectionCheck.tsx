import {useEffect,useState} from "react";
import {api,type Comparison,type Connection} from "./api";
import {t} from "./language";

const stages={dns:"DNS",tcp:t("IP недоступен","IP unreachable"),tls:"TLS",timeout:t("тайм-аут","timeout"),failed:t("нет ответа","no reply"),http:"HTTP"};
const stamp=(at:number)=>new Date(at).toLocaleTimeString();
function vpn(active:boolean|null){
  return active===null?t("статус неизвестен","unknown status"):active?t("адаптер активен","adapter active"):t("адаптер не обнаружен","no adapter detected");
}
function explain({results}:Comparison){
  const [insta,...controls]=results;
  if(insta.stage==="http"){
    if((insta.code??0)>=400)return t("Instagram ответил с ошибкой HTTP. Проверьте код ответа.","Instagram returned an HTTP error. Check the status code.");
    return t("Instagram ответил. Проверена главная страница, без входа, ленты и видео.","Instagram responded. This checks the home page only, without sign-in, feed or media.");
  }
  if(insta.stage==="tcp"){
    const ip=insta.ip?` ${insta.ip}`:"";
    if(controls.every(r=>r.stage==="http"))return t(`DNS вернул IP${ip}, но TCP-соединение с ним не устанавливается. Похоже на блокировку по IP или проблему DNS: обход DPI не поможет — включите VPN или смените DNS.`,
      `DNS returned IP${ip}, but the TCP connection to it cannot be established. This looks like IP blocking or a DNS problem: DPI bypass cannot help — enable a VPN or change DNS.`);
    return t("Сбои на нескольких сайтах. Сравните время с журналом VPN.","Several sites failed. Compare the times with the VPN log.");
  }
  if(controls.every(r=>r.stage==="http"))return t("Оба контрольных сайта ответили. Сбой затронул запрос к Instagram.","Both control sites responded. The Instagram request failed.");
  if(results.every(r=>r.stage==="dns"))return t("Имена всех трёх сайтов не разрешились. Проверьте DNS.","All three name lookups failed. Check DNS.");
  return t("Сбои на нескольких сайтах. Сравните время с журналом VPN.","Several sites failed. Compare the times with the VPN log.");
}
export default function ConnectionCheck({connection,paused}:{connection?:Connection;paused:boolean}){
  const [runs,setRuns]=useState<Comparison[]>([]),[remaining,setRemaining]=useState(0),[error,setError]=useState("");
  useEffect(()=>{
    if(!remaining)return;
    if(paused||document.hidden){setRemaining(0);return}
    let active=true;
    const stop=()=>{if(document.hidden){active=false;setRemaining(0)}};
    document.addEventListener("visibilitychange",stop);
    const timer=setTimeout(async()=>{
      if(!active)return;
      try{
        const row=await api.desktop.compare();
        if(active){setRuns(old=>[row,...old].slice(0,10));setRemaining(n=>n-1)}
      }catch(e){if(active){setError(String(e));setRemaining(0)}}
    },remaining===5?0:15000);
    return ()=>{active=false;clearTimeout(timer);document.removeEventListener("visibilitychange",stop)};
  },[remaining,paused]);
  return <section className="pz-panel comparison">
    <h2>{t("Обрывы связи и Instagram","Connection drops and Instagram")}</h2>
    {connection&&<details>
      <summary>AmneziaVPN · {vpn(connection.active)}{connection.paused&&t(" · автоматика на паузе"," · automation paused")}</summary>
      <small>{t("Состояние адаптера каждые 5 с, до 40 изменений за сеанс. Первая строка по времени — начальное состояние. Активный адаптер не гарантирует работу VPN.","Adapter status sampled every 5 s. Up to 40 entries this session, starting with the initial state. An active adapter does not prove VPN connectivity.")}</small>
      {connection.events.map(e=><p key={e.at}>{stamp(e.at)} · {vpn(e.active)}</p>)}
    </details>}
    <p>{t("Пять проверок HTTPS с паузой 15 секунд: www.instagram.com, example.com и www.microsoft.com. При скрытии окна или уходе со страницы серия остановится.","Five HTTPS checks 15 seconds apart: www.instagram.com, example.com and www.microsoft.com. Leaving the page or hiding the window stops the series.")}</p>
    <button className="pz-btn" disabled={paused} onClick={()=>{setError("");setRemaining(remaining?0:5)}}>
      {remaining?`${t("Остановить","Stop")} · ${5-remaining}/5`:t("Сравнить доступность","Compare availability")}
    </button>
    {error&&<p role="alert">{error}</p>}
    {runs.length>0&&<>
      <strong>{explain(runs[0])}</strong>
      <table><thead><tr><th>{t("Время","Time")}</th><th>Instagram</th><th>example.com</th><th>Microsoft</th></tr></thead>
        <tbody>{runs.map(row=><tr key={row.at}><td>{stamp(row.at)}</td>{row.results.map(r=><td key={r.host} title={r.stage==="tcp"?r.ip:undefined} className={r.stage==="http"&&(r.code??500)<400?"check-ok":"check-warning"}>
          {r.stage==="http"?`${r.code} · ${r.ms} ms`:stages[r.stage]}
        </td>)}</tr>)}</tbody>
      </table>
    </>}
  </section>;
}
