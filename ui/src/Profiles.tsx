import {useEffect,useState} from "react";
import {useEngine} from "pz-legacy";
import {api,type Profile,type Preset,type Snapshot,type Score,type Progress} from "./api";
import {discard,t} from "./language";

export default function Profiles({paused}:{paused:boolean}){
  const engine=useEngine();
  const [items,setItems]=useState<Profile[]>([]),[draft,setDraft]=useState<Profile>();
  const [presets,setPresets]=useState<Preset[]>([]),[copies,setCopies]=useState<Snapshot[]>([]);
  const [name,setName]=useState(""),[label,setLabel]=useState(""),[message,setMessage]=useState("");
  const [busy,setBusy]=useState(false),[testing,setTesting]=useState(false);
  const [progress,setProgress]=useState<Progress>(),[scores,setScores]=useState<Score[]>([]);
  const selected=items.find(p=>p.id===draft?.id);
  const dirty=draft!==selected||!!name;
  const preset=presets.find(p=>p.id===draft?.basePresetId);
  const edit=(patch:Partial<Profile>)=>setDraft(p=>p&&{...p,...patch});
  async function run(task:()=>Promise<string>){
    setBusy(true);setMessage("");
    try{setMessage(await task())}catch(e){setMessage(String(e))}finally{setBusy(false)}
  }
  async function reload(id?:string){
    const [{profiles:all,presets},snapshots]=await Promise.all([api.profiles.editor(),api.snapshots.list()]);
    setItems(all);setPresets(presets);setCopies(snapshots);
    setDraft(all.find(p=>p.id===id)??all[0]);setName("");
    await engine.reloadProfiles();
    return "";
  }
  useEffect(()=>{
    void run(()=>reload(engine.settings?.presetId));
    api.profiles.lastTest().then(report=>{
      if(report&&Array.isArray(report.results)&&report.results.length)setScores([...report.results].sort((a,b)=>b.score-a.score||a.durationMs-b.durationMs));
    }).catch(()=>{});
    return api.profiles.onTestProgress(setProgress);
  },[]);
  const test=()=>run(async()=>{
    setTesting(true);setScores([]);setProgress(undefined);
    try{
      const report=await api.profiles.test(items.map(p=>p.id),{timeoutMs:3000,settleMs:1200});
      setScores([...report.results].sort((a,b)=>b.score-a.score||a.durationMs-b.durationMs));
      return report.cancelled?t("Тест отменён","Test cancelled"):t("Тест завершён","Test complete");
    }finally{setTesting(false)}
  });
  return <div className="editor" data-dirty={dirty||!!label} data-locked={busy}>
    <section className="pz-panel">
      <select aria-label={t("Профиль","Profile")} value={draft?.id??""} disabled={busy} onChange={e=>{
        if(dirty&&!discard())return;
        setDraft(items.find(p=>p.id===e.target.value));setName("");setMessage("");
      }}>
        {[true,false].map(b=><optgroup key={String(b)} label={b?t("Встроенные","Built-in"):t("Мои профили","My profiles")}>
          {items.filter(p=>p.builtin===b).map(p=><option key={p.id} value={p.id}>{p.name}{engine.settings?.presetId===p.id?" ✓":""}</option>)}
        </optgroup>)}
      </select>
      {draft&&<>
        {draft.builtin?<p>{t("Встроенный профиль. Создайте копию для редактирования.","Create a copy to edit this built-in profile.")}</p>:<>
          <label>{t("Название","Name")} <input disabled={busy} value={draft.name} onChange={e=>edit({name:e.target.value})}/></label>
          <label>{t("Описание","Description")} <input disabled={busy} value={draft.description} onChange={e=>edit({description:e.target.value})}/></label>
          <label>{t("Базовый шаблон","Base preset")} <select disabled={busy} value={draft.basePresetId} onChange={e=>{
            const base=presets.find(p=>p.id===e.target.value);
            if(base)edit({basePresetId:base.id,enabledProfiles:base.profiles.map(p=>p.name)});
          }}>{presets.map(p=><option key={p.id} value={p.id}>{p.name||p.id}</option>)}</select></label>
        </>}
        <details open={!draft.builtin}><summary>{t("Стратегии","Strategies")} · {draft.enabledProfiles.length}</summary>
          {preset?.profiles.map(({name})=><label key={name}><input type="checkbox" disabled={busy||draft.builtin} checked={draft.enabledProfiles.includes(name)}
            onChange={e=>edit({enabledProfiles:e.target.checked?[...draft.enabledProfiles,name]:draft.enabledProfiles.filter(n=>n!==name)})}/> {name}</label>)}
        </details>
        {!draft.builtin&&<div className="pz-btn-row">
          <button className="pz-btn primary" disabled={busy||!draft.name.trim()||!draft.enabledProfiles.length} onClick={()=>run(async()=>{
            const {name,description,basePresetId,enabledProfiles}=draft;
            await api.profiles.update(draft.id,{name,description,basePresetId,enabledProfiles});
            await reload(draft.id);return t("Профиль сохранён","Profile saved");
          })}>{t("Сохранить","Save")}</button>
          <button className="pz-btn" disabled={busy||engine.settings?.presetId===draft.id} onClick={()=>{
            if(confirm(t("Удалить профиль?","Delete profile?")))void run(async()=>{await api.profiles.remove(draft.id);return reload(engine.settings?.presetId)});
          }}>{t("Удалить","Delete")}</button>
        </div>}
        <div className="pz-btn-row">
          <input disabled={busy||draft!==selected} placeholder={t("Название копии","Copy name")} value={name} onChange={e=>setName(e.target.value)}/>
          <button className="pz-btn" disabled={busy||!name.trim()||draft!==selected} onClick={()=>run(async()=>{
            const copy=await api.profiles.clone(draft.id,name.trim());return reload(copy.id);
          })}>{t("Создать копию","Create copy")}</button>
        </div>
      </>}
    </section>
    <section className="pz-panel">
      <h2>{t("Автоподбор стратегий","Profile comparison")}</h2>
      <p>{t("Тест временно прерывает подключение и по очереди проверяет сохранённые профили.","Testing interrupts the connection while each saved profile is checked.")}</p>
      {testing?<div className="editor-row">
        <span>{progress&&`${progress.index+1}/${progress.totalProfiles} · ${progress.profileName}`}</span>
        <button className="pz-btn" onClick={()=>api.profiles.cancelTest().catch(e=>setMessage(String(e)))}>{t("Остановить","Stop")}</button>
      </div>:<button className="pz-btn" disabled={busy||dirty||paused||!items.length} onClick={test}>{t("Запустить тест","Run test")}</button>}
      {scores.map(s=><div className="editor-row" key={s.profileId}>
        <span>{s.profileName} · {s.error||`${s.score}%`}</span>
        {!s.error&&["Discord","YouTube"].map(label=>{
          const row=s.services?.[label.toLowerCase()];
          return row&&<small key={label}>{label} {row.passed}/{row.total}</small>;
        })}
        <small>✓ {s.passed} · × {s.failed} · {s.durationMs} ms</small>
      </div>)}
    </section>
    <section className="pz-panel">
      <h2>{t("Снимки","Snapshots")}</h2>
      <div className="pz-btn-row">
        <input disabled={busy} placeholder={t("Название снимка","Snapshot name")} value={label} onChange={e=>setLabel(e.target.value)}/>
        <button className="pz-btn" disabled={busy||dirty} onClick={()=>run(async()=>{
          await api.snapshots.create(label.trim()||undefined);setCopies(await api.snapshots.list());setLabel("");return t("Снимок создан","Snapshot created");
        })}>{t("Создать","Create")}</button>
      </div>
      {copies.map(c=><div key={c.id} className="editor-row">
        <span>{c.label}<br/><small>{new Date(c.createdAt).toLocaleString()} · {c.files.length} {t("файлов","files")} · {Math.ceil(c.totalBytes/1024)} KiB</small></span>
        <button className="pz-btn" disabled={busy||dirty||paused} onClick={()=>{
          if(confirm(t("Заменить настройки, профили и списки из снимка?","Restore settings, profiles and lists from this snapshot?")))void run(async()=>{
            const r=await api.snapshots.apply(c.id);await reload(draft?.id);setScores([]);
            const restart=engine.active&&r.restored.length?t(" Перезапустите движок, чтобы применить изменения."," Restart the engine to apply the changes."):"";
            return `${t("Восстановлено","Restored")}: ${r.restored.length} · ${t("Пропущено","Skipped")}: ${r.missing.length}${restart}`;
          });
        }}>{t("Откатить","Restore")}</button>
        <button className="pz-btn" disabled={busy} onClick={()=>{
          if(confirm(t("Удалить снимок?","Delete snapshot?")))void run(async()=>{await api.snapshots.remove(c.id);setCopies(await api.snapshots.list());return ""});
        }}>{t("Удалить","Delete")}</button>
      </div>)}
    </section>
    {message&&<output role="status" className="banner">{message}</output>}
  </div>;
}
