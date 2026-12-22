import {useEffect,useState} from "react";
import {useEngine} from "pz-legacy";
import {api,type Prefs,type Release} from "./api";
import {english,t,discard} from "./language";
import HomeEditor from "./HomeEditor";

const palettes={Phantom:"#b49aff",Ocean:"#69cdff",Matrix:"#6befa7",Crimson:"#ff839b",AMOLED:"#e5e5ea",Arctic:"#3666ad",Sakura:"#ff9dd2"};
const modeControl=()=>document.getElementById("theme") as HTMLSelectElement;
const previewMode=(detail?:string)=>document.dispatchEvent(new CustomEvent("pz:preview-mode",{detail}));
export default function Preferences({value,onChange,classic,preview}:{value:Prefs;onChange:(s:Prefs)=>void;classic:()=>void;preview:(s?:Prefs)=>void}){
  const engine=useEngine();
  const [release,setRelease]=useState<Release>();
  const [expected,setExpected]=useState("");
  const [checked,setChecked]=useState<Awaited<ReturnType<typeof api.desktop.checkPackage>>>(null);
  const [language,setLanguage]=useState(english?"en":"ru");
  const languageChanged=language!==(english?"en":"ru");
  const [draft,setDraft]=useState(value),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
  const change=(patch:Partial<Prefs>)=>setDraft(p=>({...p,...patch}));
  const [mode,setMode]=useState<string>();
  useEffect(()=>{
    const control=modeControl();
    const sync=()=>setMode(undefined);
    control.addEventListener("change",sync);
    return ()=>{control.removeEventListener("change",sync);preview();previewMode()};
  },[preview]);
  useEffect(()=>{preview(draft);previewMode(mode)},[draft,mode,preview]);
  async function run(task:()=>Promise<string>){
    setNotice("");setBusy(true);
    try {setNotice(await task())}catch(e){setNotice(String(e))}finally{setBusy(false)}
  }
  const save=()=>run(async()=>{
    const saved=await api.desktop.save(draft);
    if(mode){
      const control=modeControl();
      control.value=mode;
      control.dispatchEvent(new Event("change"));
    }
    onChange(saved);setDraft(saved);
    if(languageChanged){
      localStorage.setItem("pz.language",language);
      sessionStorage.setItem("pz.return","preferences");
      location.reload();
    }
    if(await api.desktop.prefsState()==="unsaved")return t("Параметры сохранены, но копию обновить не удалось.","Preferences saved, but the backup could not be updated.");
    return t("Параметры сохранены","Preferences saved");
  });
  const backup=()=>run(async()=>{
    const profiles=(await api.profiles.list()).filter(p=>!p.builtin);
    if(!profiles.length)return t("Пользовательских профилей пока нет","No custom profiles yet");
    const a=document.createElement("a");
    a.download="PhantomZaiq-profiles.json";
    a.href=URL.createObjectURL(new Blob([JSON.stringify({version:1,profiles},null,2)],{type:"application/json"}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);return t("Профили подготовлены для сохранения","Profiles ready to save");
  });
  const dirty=languageChanged||!!mode||JSON.stringify(value)!==JSON.stringify(draft);
  return <div className="preferences" data-dirty={dirty} data-locked={busy}>
    <div className="split">
      <section className="pz-panel">
        <h2>{t("Внешний вид","Appearance")}</h2>
        <div className="palette-grid" role="group" aria-label={t("Палитра","Palette")}>
          {Object.entries(palettes).map(([palette,accent])=><button key={palette} disabled={busy} aria-pressed={draft.palette===palette} onClick={()=>{
            change({palette,accent});
            const next=palette==="Arctic"?"light":"dark";
            setMode(next===modeControl().value?undefined:next);
          }}><i style={{background:accent}}/>{palette}</button>)}
          <button disabled={busy} onClick={()=>{
            const {palette,accent,compact,eco,opacity}=value;
            change({palette,accent,compact,eco,opacity});setMode(undefined);
          }}>{t("Отменить","Revert")}</button>
        </div>
        <small>{t("Предпросмотр до сохранения. Arctic включает светлый режим, остальные палитры — тёмный. Режим «Как в Windows» можно выбрать в центре управления.","Preview until saved. Arctic selects light mode; other palettes select dark mode. Follow Windows in the control center.")}</small>
        <label>Язык / Language<select value={language} onChange={e=>setLanguage(e.target.value)}><option value="ru">Русский</option><option value="en">English (beta)</option></select></label>
        {languageChanged&&<small>После сохранения окно перезагрузится. / Saving reloads this window. Some sections remain in Russian.</small>}
        <label>{t("Цвет акцента","Accent color")}<input type="color" value={draft.accent} onChange={e=>change({accent:e.target.value})}/></label>
        <label>{t("Непрозрачность карточек","Card opacity")} · {draft.opacity}%<input type="range" min="45" max="100" value={draft.opacity} onChange={e=>change({opacity:+e.target.value})}/></label>
        <label>{t("Компактные карточки","Compact cards")}<input type="checkbox" checked={draft.compact} onChange={e=>change({compact:e.target.checked})}/></label>
        <label>{t("Энергосбережение","Energy saver")}<input type="checkbox" checked={draft.eco} onChange={e=>change({eco:e.target.checked})}/></label>
        <label>{t("Запускать сразу в трей","Start directly in tray")}<input type="checkbox" checked={draft.startInTray} onChange={e=>change({startInTray:e.target.checked})}/></label>
        <small>{t("При следующем запуске окно создастся только по запросу. Откройте его значком в трее или повторным запуском приложения. Автозапуск Windows настраивается отдельно.","The next launch creates a window only on demand. Click the tray icon or launch the app again. Windows startup is configured separately.")}</small>
        <label>{t("Программная отрисовка","Software rendering")}<input type="checkbox" checked={draft.softwareRendering} onChange={e=>change({softwareRendering:e.target.checked})}/></label>
        <small>{t("Отключает аппаратное ускорение после полного выхода и повторного запуска. Может снизить расход памяти в трее, увеличить нагрузку на процессор и замедлить анимации.","Disables hardware acceleration after quitting and restarting. May reduce tray memory use, increase CPU usage and slow animations.")}</small>
        <label>{t("Автовыгрузка в трее","Auto-release in tray")}<select value={draft.idleMinutes} onChange={e=>change({idleMinutes:+e.target.value})}>
          <option value="0">{t("Выключено","Off")}</option>
          {[5,15,30].map(m=><option key={m} value={m}>{m} {t("мин","min")}</option>)}
        </select></label>
        <small>{t("После скрытия в трей окно закроется через выбранное время. При открытых диалогах, черновиках, в мини-режиме и на странице сети окно останется в памяти. Службы продолжат работу. При возврате откроется главная.","Releases the hidden window after the selected delay. Dialogs, drafts, mini mode and the network page keep it in memory. Services continue running. Reopening starts on the dashboard.")}</small>
        <button className="pz-btn" disabled={busy||dirty} onClick={()=>run(async()=>{
          if(confirm(t("Выгрузить окно и временные уведомления из памяти? Службы продолжат работу. Нажмите значок в трее, чтобы открыть окно заново.","Release the window and temporary notifications from memory? Services will keep running. Click the tray icon to reopen.")))await api.app.window.release();
          return "";
        })}>{t("Выгрузить окно в трей","Release window to tray")}</button>
        <button className="pz-btn" onClick={()=>document.getElementById("center-open")?.click()}>{t("Тема, масштаб и уведомления","Theme, zoom and notifications")}</button>
      </section>
      <section className="pz-panel">
        <h2>{t("Игры и расписание","Games and schedule")}</h2>
        <p>{t("Укажите имена игр через запятую, например game.exe. Пока они запущены, приостанавливаются уведомления и фоновые проверки.","Enter game filenames separated by commas, e.g. game.exe. Notifications and background checks pause while you play.")}</p>
        <input aria-label={t("Игры","Games")} placeholder={t("Имена файлов .exe","Game filenames (.exe)")} value={draft.games} onChange={e=>change({games:e.target.value})}/>
        <label>{t("Показать окно","Show window")}<select value={draft.shortcut} onChange={e=>change({shortcut:e.target.value})}>
          <option value="">{t("Без сочетания","No shortcut")}</option>{["P","Q","J","M"].map(key=><option key={key} value={`Control+Alt+${key}`}>Ctrl + Alt + {key}</option>)}</select></label>
        <label>{t("Запуск движка","Start engine")}<input type="time" value={draft.startAt} onChange={e=>change({startAt:e.target.value})}/></label>
        <label>{t("Остановка","Stop engine")}<input type="time" value={draft.stopAt} onChange={e=>change({stopAt:e.target.value})}/></label>
        <small>{t("Ежедневно, пока приложение открыто. Очистите поля для отключения. В режиме «Играю» расписание пропускается.","Runs daily while the app is open. Clear fields to disable. Skipped in game mode.")}</small>
        <HomeEditor draft={draft} change={change} busy={busy} run={run}/>
      </section>
    </div>
    <section className="pz-panel">
      <h2>{t("Контроль соединения","Connection monitoring")}</h2>
      <label>{t("Интервал проверок","Check interval")}<select value={draft.watchSeconds} onChange={e=>change({watchSeconds:+e.target.value})}>
        <option value="0">{t("Выключено","Off")}</option>
        {[30,60,300].map(s=><option key={s} value={s}>{s} {t("секунд","seconds")}</option>)}
      </select></label>
      <small>{t("При включении приложение отправляет HTTPS-запросы к example.com и www.microsoft.com, в том числе в трее. Два подряд сбоя обоих сайтов попадают в локальный журнал. В игровом режиме и после аварийного запуска проверки приостановлены.","When enabled, the app sends HTTPS requests to example.com and www.microsoft.com even in the tray. Two consecutive failures at both sites are logged locally. Paused in game mode and during recovery.")}</small>
    </section>
    <section className="pz-panel">
      <h2>AmneziaVPN</h2>
      <label>{t("Приостанавливать фоновые смены профиля и авто-реакцию","Pause background profile changes and automatic response")}<input type="checkbox" checked={draft.vpnPause} onChange={e=>change({vpnPause:e.target.checked})}/></label>
      <small>{t("Пауза действует, пока виден адаптер AmneziaVPN, и ещё минуту после его отключения. Ручное управление, расписание и автозапуск остаются доступны. Windows и VPN не перенастраиваются.","Pauses while the AmneziaVPN adapter is detected and for one minute after disconnect. Manual controls, scheduling and startup remain available. No Windows or VPN settings are changed.")}</small>
    </section>
    <section className="pz-panel">
      <h2>{t("Данные и восстановление","Data and recovery")}</h2>
      <small>{t("Предыдущие параметры загружаются в редактор. Проверьте оформление, расписание и контроль соединения перед сохранением. Язык и режим светлой темы хранятся отдельно.","Previous preferences open as a draft. Review appearance, schedules and monitoring before saving. Language and light mode are stored separately.")}</small>
      <div className="pz-btn-row">
        <button className="pz-btn" disabled={busy||dirty} onClick={()=>run(async()=>{
          try{
            const previous=await api.desktop.previousPrefs();
            setDraft(previous);
            return t("Предыдущие параметры открыты для проверки","Previous preferences loaded for review");
          }catch{return t("Предыдущая копия отсутствует или повреждена","Previous preferences missing or damaged")}
        })}>{t("Открыть предыдущие параметры","Review previous preferences")}</button>
        <button className="pz-btn" disabled={busy||!dirty} onClick={()=>{setDraft(value);setMode(undefined);setLanguage(english?"en":"ru");setNotice("")}}>{t("Сбросить черновик","Discard draft")}</button>
      </div>
      <label>{t("Снимок при первом запуске за день","Take a snapshot on first launch each day")}<input type="checkbox" checked={draft.autoBackup} onChange={e=>change({autoBackup:e.target.checked})}/></label>
      <div className="pz-btn-row">
        <button className="pz-btn" disabled={busy} onClick={backup}>{t("Экспорт профилей","Export profiles")}</button>
        <label className="pz-btn import">{t("Импорт профилей","Import profiles")}<input type="file" accept=".json" disabled={busy} onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";
          if(file)void run(async()=>{
            if(file.size>512000)throw Error(t("Файл больше 500 КБ","File exceeds 500 KiB"));
            const data=JSON.parse(await file.text());
            if(!Array.isArray(data?.profiles))throw Error(t("Нет списка профилей","Missing profiles array"));
            if(!confirm(t(`Добавить профили (${data.profiles.length}) как новые копии?`,`Import ${data.profiles.length} profiles as copies?`)))return t("Импорт отменён","Import cancelled");
            const count=await api.desktop.importProfiles(data);
            await engine.reloadProfiles();return `${t("Добавлено","Added")}: ${count}`;
          })
        }}/></label>
        <button disabled={busy} className="pz-btn" onClick={()=>run(async()=>{
          const issues=await api.desktop.verify();
          return issues.length?`${t("Изменены или отсутствуют","Changed or missing")}: ${issues.join(", ")}`:t("Контрольные суммы приложения совпадают","Application checksums match");
        })}>{t("Проверить файлы","Verify files")}</button>
        <button className="pz-btn" disabled={busy} onClick={()=>{if(!dirty||discard())classic()}}>{t("Прежний интерфейс","Classic interface")}</button>
      </div>
    </section>
    <section className="pz-panel">
      <h2>{t("Обновления","Updates")}</h2>
      <label>{t("Уведомлять о новых версиях","Notify me about new versions")}<input type="checkbox" disabled={busy} checked={draft.autoUpdates} onChange={e=>change({autoUpdates:e.target.checked})}/></label>
      <small>{t("Проверять стабильные релизы на GitHub после запуска и каждые 6 часов, в том числе в трее. В режимах «Играю», «Не беспокоить» и при аварийном запуске автопроверка приостановлена.","Check stable releases on GitHub after startup and every 6 hours, including in the tray. Paused in game mode, Do Not Disturb and recovery.")}</small>
      <div className="pz-btn-row">
        <button className="pz-btn" disabled={busy} onClick={()=>run(async()=>{
          setRelease(undefined);
          const result=await api.app.release();setRelease(result);
          return result.update?`${t("Доступна версия","Available")}: ${result.latest}`:t("Новых версий нет","Up to date");
        })}>{t("Проверить на GitHub","Check GitHub")}</button>
        {release?.update&&<button className="pz-btn" disabled={busy} onClick={()=>run(async()=>{
          const copy=await api.snapshots.create(`PhantomZaiq ${release.version} → ${release.latest}`);
          await api.app.openExternal(release.url);
          return `${t("Снимок","Snapshot")}: ${copy.label}`;
        })}>{t("Создать снимок и открыть релиз","Take snapshot and open release")}</button>}
      </div>
      <small>{t("Установка вручную. Снимок сохраняет настройки движка, списки и профили.","Manual installation. Snapshots cover engine settings, lists and profiles.")}</small>
      <h2>{t("Проверить скачанный файл","Verify downloaded file")}</h2>
      <small>{t("Вставьте SHA-256 из независимого доверенного источника. Сравнение выполняется локально, без запуска файла. Совпадение не подтверждает личность издателя.","Paste SHA-256 from an independent trusted source. The file is checked locally without execution. A match does not establish publisher identity.")}</small>
      <input aria-label="SHA-256" disabled={busy} placeholder={t("64 шестнадцатеричных символа","64 hexadecimal characters")} value={expected} onChange={e=>{setExpected(e.target.value.trim());setChecked(null)}}/>
      <button className="pz-btn" disabled={busy||!/^[a-f0-9]{64}$/i.test(expected)} onClick={()=>run(async()=>{
        setChecked(null);setChecked(await api.desktop.checkPackage(expected));return "";
      })}>{t("Выбрать EXE или ZIP","Choose EXE or ZIP")}</button>
      {checked&&<div role="status" style={{overflowWrap:"anywhere"}}>
        <strong className={checked.match?"check-ok":"check-warning"}>{checked.match?t("SHA-256 совпадает","SHA-256 matches"):t("SHA-256 не совпадает. Не запускайте файл.","SHA-256 mismatch. Do not run this file.")}</strong>
        <p>{checked.name} · {checked.hash}</p>
      </div>}
    </section>
    <footer><output role="status">{notice}</output><button className="pz-btn primary" disabled={busy} onClick={save}>{t("Сохранить параметры","Save preferences")}</button></footer>
  </div>
}
