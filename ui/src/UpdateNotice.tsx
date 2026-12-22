import {useEffect,useState} from "react";
import {ArrowUpRight,Download,X} from "lucide-react";
import {api,type Release} from "./api";
import {t} from "./language";

export default function UpdateNotice({hidden}:{hidden:boolean}){
  const [info,setInfo]=useState<Release|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  useEffect(()=>{
    // A window recreated from the tray may have missed the original event.
    let pending=true;
    const off=api.app.onUpdate(next=>{pending=false;setInfo(next);setError("")});
    api.app.updateNotice().then(next=>{if(pending)setInfo(next)}).catch(console.warn);
    return ()=>{pending=false;off()};
  },[]);
  if(hidden||!info?.update)return null;
  async function act(release:Release,open:boolean){
    setBusy(true);setError("");
    try {
      if(open)await api.app.openExternal(release.url);
      await api.app.dismissUpdate(release.latest);
    }catch{setError(t("Не удалось выполнить действие. Повторите попытку.","Something went wrong. Please try again."))}
    finally{setBusy(false)}
  }
  return <div className="update-notice" role="status" aria-live="polite">
    <span className="update-icon"><Download size={21}/></span>
    <div>
      <strong>{t("Доступно обновление","Update available")}</strong>
      <p>PhantomZaiq {info.version} → <b>{info.latest}</b></p>
      <button disabled={busy} onClick={()=>act(info,true)}>{t("Открыть релиз","View release")} <ArrowUpRight size={16}/></button>
      {error&&<p role="alert">{error}</p>}
    </div>
    <button className="update-close" disabled={busy} aria-label={t("Скрыть уведомление об этой версии","Dismiss this version")} onClick={()=>act(info,false)}><X size={17}/></button>
  </div>;
}
