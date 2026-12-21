import {useEffect,useState} from "react";
import {faq,github,license,telegram} from "pz-legacy";
import {api,type Info} from "./api";
import {english,t} from "./language";

const translations:Record<string,[string,string,string]>={
  "admin-rights":["Startup","The engine reports missing administrator rights","Exit from the tray. If you trust this installation, reopen as administrator and check the privileges row in Diagnostics."],
  "profile-on-no-internet":["Network","Sites fail to open with a profile active","Check your connection with the engine stopped. Compare service checks in Diagnostics. Restore the last working profile if needed."],
  "driver-missing":["Startup","Driver missing or stopped","Open Diagnostics and check driver files. The service can be stopped when the engine is off. Restore missing files from a trusted installer."],
  "antivirus":["Security","Windows Security reports a threat","Keep protection enabled. Stop the app, review the alert and verify the source of the package before continuing."],
  "vpn-conflict":["Network","Conflicts with VPN, proxy or firewall","Compare connectivity with PhantomZaiq stopped. Consult your network administrator before making changes to managed connections."],
  "windows-update":["Startup","Connectivity changed after a Windows update","Restart Windows, inspect Diagnostics and compare the log with the last working configuration."],
  "emergency-stop":["Settings","How can I stop the engine immediately?","Use Emergency stop in Diagnostics. The registered shortcut is shown in Settings under Quick access."],
  "logs-report":["Support","Where are the logs?","Open Diagnostics. Filter the log by level or text. Check the report for private information before sharing it."],
  "settings-not-applied":["Settings","Profile changes are missing","Save your changes, check the selected profile on Home and restart the engine when it is safe to interrupt the connection."],
  "shortcut":["Settings","Create a desktop shortcut","Go to Settings, then Quick access. Choose Create desktop shortcut."],
  "profiles-vs-snapshots":["Settings","Profiles, presets and snapshots","A preset is a built-in template. A custom profile stores your selection. A snapshot saves settings, profiles and lists for recovery."],
  "own-domains":["Network","Where do I edit my lists?","Open Lists and select an editable list. Put one entry per line and save. The base file remains read-only."],
  "tray-behavior":["Settings","The window disappears into the tray","Click the tray icon to reopen. Change Close to tray or Minimize to tray in Settings. Use Exit in the tray menu to quit."],
  "uninstall":["Support","Uninstall the app","Back up your data and quit from the tray. Use Windows Installed apps for the installed version. For Portable, remove its dedicated folder after closing the app."]
};

export default function Reference({page,navigate}:{page:"help"|"about";navigate:(key:string)=>void}){
  const [query,setQuery]=useState(""),[tag,setTag]=useState(""),[info,setInfo]=useState<Info>();
  const [message,setMessage]=useState("");
  const error=(e:unknown)=>setMessage(String(e));
  useEffect(()=>{
    setMessage("");
    if(page==="about")api.app.info().then(setInfo).catch(error);
  },[page]);
  const entries=faq.map(item=>{
    const text=english&&translations[item.id];
    return text?{id:item.id,tag:text[0],question:text[1],answer:text[2],steps:[]}:item;
  });
  const visible=entries.filter(item=>(!tag||item.tag===tag)&&[item.question,item.answer,item.tag,...item.steps].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="editor reference">
    {page==="help"?<section className="pz-panel">
      <h2>{t("Вопросы и решения","Troubleshooting")}</h2>
      <div className="pz-btn-row">
        <input type="search" placeholder={t("Поиск по справке","Search help")} value={query} onChange={e=>setQuery(e.target.value)}/>
        <select aria-label={t("Тема вопроса","Topic")} value={tag} onChange={e=>setTag(e.target.value)}>
          <option value="">{t("Все темы","All topics")}</option>
          {[...new Set(entries.map(i=>i.tag))].map(name=><option key={name}>{name}</option>)}
        </select>
      </div>
      {!visible.length&&<p>{t("Ничего не найдено","No matches")}</p>}
      {visible.map(item=><details key={item.id}>
        <summary>{item.question}</summary><p>{item.answer}</p>
        {item.steps.map((step,i)=><p key={i}>{i+1}. {step}</p>)}
      </details>)}
      <div className="pz-btn-row">
        <button className="pz-btn" onClick={()=>navigate("diagnostics")}>{t("Диагностика","Diagnostics")}</button>
        <button className="pz-btn" onClick={()=>navigate("settings")}>{t("Настройки","Settings")}</button>
      </div>
    </section>:<>
      <section className="pz-panel">
        <h2>PhantomZaiq {info?.version}</h2>
        <p>{t("Автор форка","Fork by")}: JarzyUndead · {t("Оригинал","Original")}: Zaiq — Andrey Morozov (andmz)</p>
        <p>{info?.platform} · {info?.portable?"Portable":info?.isPackaged?t("Установленная версия","Installed"):t("Разработка","Development")} · {info?.isAdmin?t("Администратор","Administrator"):t("Пользователь","User")}</p>
        <p>{t("Движок","Engine")}: {info?.engineReady?t("готов","ready"):t("проверьте файлы","check files")} · {info?.engineDir}</p>
        <p>{t("Аварийная остановка","Emergency stop")}: {info?.emergencyHotkey}</p>
        <div className="pz-btn-row">
          <button className="pz-btn" onClick={()=>api.app.openFolder("project").catch(error)}>{t("Папка приложения","Application folder")}</button>
          <button className="pz-btn" onClick={()=>api.app.openExternal(github).catch(error)}>GitHub · JarzyUndead</button>
          <button className="pz-btn" onClick={()=>api.app.openExternal("https://github.com/zaibat228/Zaiq").catch(error)}>GitHub · Zaiq</button>
        </div>
      </section>
      <section className="pz-panel">
        <h2>{t("Лицензия","License (Russian original)")}</h2>
        <pre className="system-log">{license}</pre>
        <button className="pz-btn" onClick={()=>navigator.clipboard.writeText(license).then(()=>setMessage(t("Лицензия скопирована","License copied"))).catch(error)}>{t("Скопировать лицензию","Copy license")}</button>
      </section>
    </>}
    <button className="pz-btn" onClick={()=>api.app.openExternal(telegram).catch(error)}>Telegram · Zaiq</button>
    {message&&<output className="banner">{message}</output>}
  </div>;
}
