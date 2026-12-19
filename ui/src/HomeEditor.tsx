import {useState} from "react";
import {ArrowDown,ArrowUp,GripVertical,ImagePlus,Power} from "lucide-react";
import {t} from "./language";
import type {Prefs} from "./api";

const names:Record<string,string>={
  history:t("История доступности","Availability history"),
  services:t("Сервисы","Services"),
  extras:t("Интеграции и быстрые действия","Integrations and shortcuts")
};
async function image(file:File){
  if(file.size>10*1024*1024||!["image/png","image/jpeg","image/webp"].includes(file.type))
    throw Error(t("Выберите PNG, JPEG или WebP до 10 МиБ.","Select a PNG, JPEG or WebP up to 10 MiB."));
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement("canvas");
    const ctx=canvas.getContext("2d")!;
    const scale=Math.min(1,1440/bitmap.width,720/bitmap.height);
    for(const factor of [1,.75,.5,.3]){
      canvas.width=Math.max(1,Math.round(bitmap.width*scale*factor));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale*factor));
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const url=canvas.toDataURL("image/webp",.82);
      if(url.length<=180000)return url;
    }
    throw Error(t("Не удалось сжать изображение","Could not compress image"));
  }finally{bitmap.close()}
}

export default function HomeEditor({draft,change,busy,run}:{draft:Prefs;change:(p:Partial<Prefs>)=>void;busy:boolean;run:(task:()=>Promise<string>)=>Promise<void>}){
  const [drag,setDrag]=useState<number>();
  const rows=draft.cards.split(",");
  const move=(from:number,to:number)=>{
    if(from===to||to<0||to>=rows.length)return;
    const next=rows.slice();
    next.splice(to,0,...next.splice(from,1));
    change({cards:next.join(",")});
  };
  return <fieldset className="home-editor" disabled={busy}>
    <legend>{t("Главная страница","Dashboard")}</legend>
    <div className="cover-preview" style={draft.cover?{backgroundImage:`linear-gradient(100deg,#080916db,#08091666),url("${draft.cover}")`}:undefined}>
      <strong>PhantomZaiq</strong><span style={{boxShadow:`0 0 ${draft.glow*.55}px ${draft.glow*.06}px var(--accent2)`}}><Power/></span>
    </div>
    <div className="pz-btn-row">
      <label className="pz-btn import"><ImagePlus size={16}/>{t("Выбрать обложку","Choose cover")}
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";
          if(file)void run(async()=>{change({cover:await image(file)});return t("Обложка готова к сохранению","Cover ready to save")});
        }}/>
      </label>
      <button className="pz-btn" disabled={!draft.cover} onClick={()=>change({cover:""})}>{t("Убрать","Remove")}</button>
    </div>
    <small>{t("PNG, JPEG или WebP до 10 МиБ. Сжатая копия хранится локально вместе с параметрами.","PNG, JPEG or WebP up to 10 MiB. A compressed copy is stored locally with preferences.")}</small>
    <label>{t("Свечение","Glow")} · {draft.glow}%<input aria-label={t("Свечение","Glow")} type="range" min="0" max="100" value={draft.glow} onChange={e=>change({glow:+e.target.value})}/></label>
    <small>{t("Перетащите блок или используйте стрелки. Снимите флажок, чтобы скрыть его.","Drag blocks or use arrows. Uncheck to hide.")}</small>
    {rows.map((entry,i)=>{
      const key=entry.replace(/^-/,""),name=names[key];
      return <div key={key} className="layout-row" draggable={!busy} data-card={key}
        onDragStart={e=>{setDrag(i);e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",key)}}
        onDragOver={e=>{if(drag!==undefined)e.preventDefault()}} onDragEnd={()=>setDrag(undefined)}
        onDrop={e=>{e.preventDefault();if(drag!==undefined)move(drag,i);setDrag(undefined)}}>
        <GripVertical size={16}/>
        <label><input type="checkbox" checked={key===entry} onChange={e=>change({cards:rows.map((v,j)=>j===i?(e.target.checked?key:"-"+key):v).join(",")})}/>{name}</label>
        <button aria-label={`${name} ↑`} disabled={i===0} onClick={()=>move(i,i-1)}><ArrowUp size={16}/></button>
        <button aria-label={`${name} ↓`} disabled={i===rows.length-1} onClick={()=>move(i,i+1)}><ArrowDown size={16}/></button>
      </div>;
    })}
    <button className="pz-btn" onClick={()=>change({cards:"history,services,extras",cover:"",glow:50})}>{t("Сбросить вид главной","Reset dashboard")}</button>
  </fieldset>;
}
