import {useEffect,useState} from "react";
import {useEngine} from "pz-legacy";
import {api,type ListInfo,type ListData} from "./api";
import {discard,english,t} from "./language";

const names:Record<string,string>={main:"Main",exclude:"Excluded domains",google:"Google","ipset-all":"IP ranges","ipset-exclude":"Excluded IPs",auto:"Automatic",popular:"Popular"};
const clean=(text:string)=>text.replace(/^\uFEFF/,"").split(/\r?\n/).filter(s=>!s.trim().startsWith("#")).join("\n").trim();

export default function Lists(){
  const engine=useEngine();
  const [items,setItems]=useState<ListInfo[]>([]),[data,setData]=useState<ListData>();
  const [draft,setDraft]=useState(""),[bulk,setBulk]=useState(""),[clear,setClear]=useState(false);
  const [query,setQuery]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const info=data?.info, dirty=!!data&&draft!==clean(data.userText);
  async function run(task:()=>Promise<string>){
    setBusy(true);setMessage("");
    try{setMessage(await task())}catch(e){setMessage(String(e))}finally{setBusy(false)}
  }
  async function load(id?:string,keepBulk=false){
    const all=await api.lists.list();
    const selected=id??all.find(i=>i.editable)?.id??all[0]?.id;
    if(!selected)return t("Списков нет","No lists available");
    const next=await api.lists.read(selected);
    setItems(all);setData(next);setDraft(clean(next.userText));setQuery("");
    if(!keepBulk){setBulk("");setClear(false)}
    return "";
  }
  useEffect(()=>{void run(()=>load())},[]);
  const save=(restart:boolean)=>run(async()=>{
    if(!info)return "";
    const result=await api.lists.saveUser(info.id,draft);
    await load(info.id,true);
    let text=t("Список сохранён","List saved");
    if(result.warnings.length)text+=`\n${t("Пропущено","Skipped")}: ${result.warnings.length}\n${result.warnings.slice(0,10).join("\n")}`;
    if(restart){
      try{await engine.start(engine.status?.profileId)}catch(e){text+=`\n${e}`}
    }
    return text;
  });
  const add=()=>run(async()=>{
    if(!info||clear&&!confirm(t("Заменить текущие записи новыми?","Replace current entries?")))return "";
    const r=await api.lists.add(info.id,bulk,{clear});
    await load(info.id);
    return `${t("Добавлено","Added")}: ${r.added} · ${t("Дубликаты","Duplicates")}: ${r.duplicates} · ${t("Отклонено","Rejected")}: ${r.invalid} · ${t("Удалено","Removed")}: ${r.cleared}\n${r.invalidEntries.join("\n")}`;
  });
  const rows=(info?.editable?draft:data?.text??"").split(/\r?\n/);
  const matches=rows.map((value,index)=>({value,index})).filter(row=>row.value.trim()&&row.value.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="editor" data-dirty={dirty||!!bulk} data-locked={busy}>
    <section className="pz-panel">
      <div className="pz-btn-row">
        <select aria-label={t("Список","List")} disabled={busy} value={info?.id??""} onChange={e=>{
          const id=e.target.value;if(!(dirty||bulk)||discard())void run(()=>load(id));
        }}>{items.map(i=><option key={i.id} value={i.id}>{english?names[i.id]??i.fileName:i.title} · {i.entries} {i.editable?`+ ${i.userEntries}`:t("· чтение","· read only")}</option>)}</select>
        <button className="pz-btn" disabled={busy} onClick={()=>api.app.openFolder("lists").catch(e=>setMessage(String(e)))}>{t("Папка","Open folder")}</button>
      </div>
      <output role="status">{message}</output>
      {info&&<>
        <p>{english?info.fileName:info.description} · {engine.status?.profileName||t("Профиль не выбран","No profile selected")}</p>
        <details open={!info.editable}><summary>{t("Базовый список","Base list")} · {info.fileName} ({info.entries})</summary>
          <textarea readOnly value={data?.text} aria-label={info.fileName}/></details>
        {info.editable&&<>
          <label>{info.userFileName}<textarea disabled={busy} spellCheck={false} value={draft} onChange={e=>setDraft(e.target.value)}/></label>
          <div className="pz-btn-row">
            <button disabled={busy} className="pz-btn primary" onClick={()=>save(false)}>{info.userExists?t("Сохранить","Save"):t("Создать .txt","Create .txt")}</button>
            <button disabled={busy||engine.busy||!engine.settings} className="pz-btn" onClick={()=>save(true)}>{t("Сохранить и перезапустить","Save and restart")}</button>
          </div>
        </>}
      </>}
    </section>
    {info?.editable&&<section className="pz-panel">
      <h2>{t("Массовое добавление","Bulk add")}</h2>
      <textarea disabled={busy} placeholder={t("По одной записи в строке","One entry per line")} value={bulk} onChange={e=>setBulk(e.target.value)}/>
      <label><input type="checkbox" checked={clear} disabled={busy} onChange={e=>setClear(e.target.checked)}/> {t("Очистить перед добавлением","Clear before adding")}</label>
      {dirty&&<p>{t("Сначала сохраните правки выше.","Save the edits above first.")}</p>}
      <button className="pz-btn" disabled={busy||dirty||!bulk.trim()} onClick={add}>{t("Добавить в список","Add to list")}</button>
    </section>}
    {info&&<section className="pz-panel">
      <h2>{t("Записи","Entries")} · {matches.length}</h2>
      <input placeholder={t("Поиск по списку","Search list")} value={query} onChange={e=>setQuery(e.target.value)}/>
      {matches.length>100&&<small>{t("Показаны первые 100. Уточните поиск.","Showing the first 100. Refine your search.")}</small>}
      {matches.slice(0,100).map(row=><div className="editor-row" key={row.index}><code>{row.value}</code>
        {info.editable&&<button className="pz-btn" disabled={busy} onClick={()=>setDraft(rows.filter((_,i)=>i!==row.index).join("\n"))}>{t("Удалить","Remove")}</button>}</div>)}
    </section>}
  </div>;
}
