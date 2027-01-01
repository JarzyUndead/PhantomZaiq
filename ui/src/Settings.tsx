import {useEffect,useState} from "react";
import {api,type Info,type SettingsData,type ReactionState,type Reaction} from "./api";
import {useEngine} from "pz-legacy";
import {t} from "./language";
import {ServiceVisibilityGrid} from "./ServiceVisibility";
import {categoriesFromTargets,type ServiceCategoryVisual} from "./services";

const switches=[
  ["minimizeToTray",t("Сворачивать в трей","Minimize to tray")],
  ["closeToTray",t("Закрывать в трей","Close to tray")],
  ["autoStart",t("Запускать вместе с Windows","Start with Windows")],
  ["autoStartEngine",t("Включать движок при запуске","Start engine on launch")],
  ["autoTuneRules",t("Автоподбор правил „Авто“","Auto-tune “Auto” rules")],
  ["dnsBypass",t("Обходить DNS-подмену через DoH/NRPT","Bypass DNS spoofing via DoH/NRPT")]
] as const;
const time=(value:string|null)=>value?new Date(value).toLocaleString():"—";

export default function Settings({paused}:{paused:boolean}){
  const {profiles}=useEngine();
  const [base,setBase]=useState<SettingsData>(),[patch,setPatch]=useState<Partial<SettingsData>>({});
  const [state,setState]=useState<ReactionState>(),[changes,setChanges]=useState<Partial<Reaction>>({});
  const [info,setInfo]=useState<Info>(),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [categories,setCategories]=useState<ServiceCategoryVisual[]>(()=>categoriesFromTargets([]));
  const draft=base&&{...base,...patch,disabledCategories:patch.disabledCategories??base.disabledCategories??[]}, reaction=state&&{...state.settings,...changes};
  const changed=Object.keys(patch).length>0, reactionChanged=Object.keys(changes).length>0;
  async function run(task:()=>Promise<string>){
    setBusy(true);setMessage("");
    try{setMessage(await task())}catch(e){setMessage(String(e))}finally{setBusy(false)}
  }
  useEffect(()=>{
    const off=api.settings.onChange(setBase);
    const refresh=()=>api.autoReaction.state().then(setState).catch(e=>setMessage(String(e)));
    const stop=api.autoReaction.onAction(refresh);
    void run(async()=>{
      const [s,r,i,tg]=await Promise.all([api.settings.get(),api.autoReaction.state(),api.app.info(),api.targets.list()]);
      setBase(s);setState(r);setInfo(i);setCategories(categoriesFromTargets(tg?.targets));return "";
    });
    return ()=>{off();stop()};
  },[]);
  return <div className="preferences" data-locked={busy} data-dirty={changed||reactionChanged}>
    {draft&&<form className="pz-panel" onSubmit={e=>{
      e.preventDefault();void run(async()=>{
        setBase(await api.settings.save(patch));setPatch({});return t("Настройки сохранены","Settings saved");
      });
    }}>
      <h2>{t("Запуск и окно","Startup and window")}</h2>
      <label>{t("Профиль запуска","Startup profile")}<select disabled={busy||paused} value={draft.presetId} onChange={e=>setPatch({...patch,presetId:e.target.value})}>
        {profiles.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}
      </select></label>
      {switches.map(([key,title])=><label key={key}>{title}<input type="checkbox" checked={!!draft[key]} disabled={busy||key==="autoStart"&&info?.portable} onChange={e=>setPatch({...patch,[key]:e.target.checked})}/></label>)}
      <small>{t("При выключенном автоподборе профиль «Авто» использует только базовые правила.","When off, the Auto profile uses only the base rules.")}</small>
      <small>{t("Для доменов из config/dns-bypass.json движок временно добавляет записи в hosts и правила NRPT. Адреса запрашиваются через AdGuard, Cloudflare и Google DoH. При остановке движка приложение удаляет временные записи.","For domains in config/dns-bypass.json, the engine adds temporary hosts entries and NRPT rules. Addresses are requested through AdGuard, Cloudflare and Google DoH. The app removes these entries when the engine stops.")}</small>
      <label>{t("Тайм-аут проверки, с","Check timeout, s")}<input type="number" disabled={busy} required min={1} max={30} step={0.001} value={draft.healthTimeoutMs/1000} onChange={e=>setPatch({...patch,healthTimeoutMs:Math.round(+e.target.value*1000)})}/></label>
      <h2>{t("Сервисы на главной","Services on the home page")}</h2>
      <small>{t("Выключенные сервисы скрыты из проверок, истории, авто-реакции и автоподбора, а их трафик идёт напрямую — без движка и DNS-обхода. При запущенном движке он перезапустится.","Disabled services are hidden from checks, history, automatic response and autopick; their traffic goes directly, without the engine and DNS bypass. A running engine restarts automatically.")}</small>
      <ServiceVisibilityGrid categories={categories} disabled={draft.disabledCategories} onChange={next=>setPatch({...patch,disabledCategories:next})} busy={busy}/>
      <button className="pz-btn primary" disabled={busy||!changed}>{t("Сохранить настройки","Save settings")}</button>
    </form>}
    {reaction&&state&&<form className="pz-panel" onSubmit={e=>{
      e.preventDefault();void run(async()=>{
        setState(await api.autoReaction.configure(reaction));setChanges({});return t("Авто-реакция настроена","Automatic response saved");
      });
    }}>
      <h2>{t("Авто-реакция","Automatic response")}</h2>
      <label>{t("Проверять доступность по таймеру","Check availability periodically")}<input type="checkbox" disabled={busy} checked={reaction.enabled} onChange={e=>setChanges({...changes,enabled:e.target.checked})}/></label>
      <label>{t("Действие","Action")}<select disabled={busy} value={reaction.action} onChange={e=>setChanges({...changes,action:e.target.value as Reaction["action"]})}>
        <option value="notify">{t("Уведомить","Notify")}</option><option value="restart">{t("Перезапустить","Restart")}</option>
        <option value="restart-and-notify">{t("Перезапустить и уведомить","Restart and notify")}</option>
      </select></label>
      {([["intervalMs",t("Интервал, с","Interval, s"),5,900,1000],["failureThreshold",t("Сбоев подряд","Consecutive failures"),1,10,1],["cooldownMs",t("Пауза между действиями, с","Cooldown, s"),30,3600,1000]] as const).map(([key,title,min,max,unit])=>
        <label key={key}>{title}<input type="number" disabled={busy} required min={min} max={max} step={1/unit} value={reaction[key]/unit} onChange={e=>setChanges({...changes,[key]:Math.round(+e.target.value*unit)})}/></label>)}
      <p>{paused?t("Приостановлено","Paused"):state.running?t("Включено","Enabled"):t("Выключено","Disabled")} · {t("Последняя проверка","Last check")}: {time(state.lastCheckAt)} · {t("Сбоев подряд","Failures")}: {state.consecutiveFailures}</p>
      <small>{t("Последнее действие","Last action")}: {time(state.lastActionAt)} {state.lastAction}</small>
      <div className="pz-btn-row">
        <button className="pz-btn primary" disabled={busy||!reactionChanged}>{t("Применить","Apply")}</button>
        <button type="button" className="pz-btn" disabled={busy||paused||reactionChanged} onClick={()=>run(async()=>{
          const result=await api.autoReaction.checkNow();setState(await api.autoReaction.state());
          if(!result)return t("Проверка отменена: состояние изменилось","Check cancelled because the state changed");
          return `${t("Доступно","Reachable")}: ${result.passed}/${result.total}`;
        })}>{t("Проверить сейчас","Check now")}</button>
      </div>
    </form>}
    <section className="pz-panel">
      <h2>{t("Быстрый доступ","Quick access")}</h2>
      <p>{t("Аварийная остановка","Emergency stop")}: {info?.emergencyHotkey||"—"}</p>
      <button className="pz-btn" disabled={busy} onClick={()=>run(async()=>{
        const result=await api.app.createShortcut();
        return result.exists?result.path:t("Ярлык не найден","Shortcut not found");
      })}>{t("Создать ярлык на рабочем столе","Create desktop shortcut")}</button>
    </section>
    {(message||busy)&&<footer><output>{busy?t("Выполняется…","Working…"):message}</output></footer>}
  </div>;
}
