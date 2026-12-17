"""Обновление интерфейса PhantomZaiq 1.1: широкий dashboard, карточки интеграций, фиолетовые акценты."""
from pathlib import Path

FORK = Path(__file__).resolve().parent.parent
JS_PATH = FORK / "app-extracted" / "dist" / "renderer" / "assets" / "index-DwsBoaAj.js"
CSS_PATH = FORK / "app-extracted" / "dist" / "renderer" / "assets" / "index-BFHPd8ib.css"

js = JS_PATH.read_text(encoding="utf-8")
css = CSS_PATH.read_text(encoding="utf-8")

if "pz-hero-stats" in js:
    print("UI already patched")
    raise SystemExit(0)


def rep(text, old, new, count=1):
    assert text.count(old) >= 1, f"not found: {old[:120]}"
    return text.replace(old, new, count)


# 1. Ширина основного контента и сайдбара
js = rep(
    js,
    '"mx-auto flex w-full max-w-[1040px] flex-col gap-5 px-8 py-7"',
    '"mx-auto flex w-full max-w-[1580px] flex-col gap-5 px-6 py-6 lg:px-8 lg:py-7"',
)
js = rep(
    js,
    '"flex w-52 shrink-0 flex-col border-r border-white/[0.05] px-3 py-4"',
    '"pz-sidebar flex w-60 shrink-0 flex-col border-r border-white/[0.05] px-3.5 py-4"',
)

# 2. Компонент PzExtras (Telegram-прокси, роутер, быстрые действия) перед Kp
pz_extras = r'''
function PzExtras({onNavigate:o}){
  const api=window.zaiqAPI, toast=os();
  const [tg,setTg]=v.useState(null);
  const [rt,setRt]=v.useState(null);
  const [busy,setBusy]=v.useState("");
  const openWidget=id=>{const h=document.getElementById("zaiq-router-widget"),r=h&&h.shadowRoot,b=r&&r.getElementById(id);b&&b.click()};
  v.useEffect(()=>{
    let alive=true;
    const load=async()=>{
      try{const s=await api.tgws.status();if(alive)setTg(s)}catch(e){if(alive)setTg({state:"error",running:false,message:e instanceof Error?e.message:String(e)})}
      try{
        const cfg=await api.router.configGet();
        if(!cfg.enabled){if(alive)setRt({state:"disabled",host:cfg.host});return}
        const s=await api.router.status();if(alive)setRt(s);
      }catch(e){if(alive)setRt({state:"error",message:e instanceof Error?e.message:String(e)})}
    };
    void load();
    const u1=api.tgws.onStatus(s=>{if(alive)setTg(s)});
    const u2=api.router.onStatus(s=>{if(alive)setRt(p=>p&&p.state==="disabled"?p:s)});
    const t=window.setInterval(()=>{if(document.visibilityState==="visible")void load()},30000);
    return()=>{alive=false;u1();u2();window.clearInterval(t)};
  },[api]);
  async function act(name,fn){
    if(busy)return;
    setBusy(name);
    try{const res=await fn();if(res&&typeof res==="object"){if(res.state!==undefined&&res.link!==undefined)setTg(res);else if(res.state!==undefined)setRt(res)}}
    catch(e){toast.push("error",e instanceof Error?e.message:String(e))}
    finally{setBusy("")}
  }
  const tgRunning=tg&&tg.state==="running";
  const tgCls=tg?.state==="running"?"ok":tg?.state==="error"||tg?.state==="port-busy"?"err":"off";
  const tgBadge=tg?.state==="running"?"ВКЛ":tg?.state==="error"||tg?.state==="port-busy"?"Ошибка":tg?.state==="starting"?"Запуск":"ВЫКЛ";
  const tgText=tg?.state==="running"?`TgWsProxy · 127.0.0.1:${tg.port}${tg.linkedAt?"":" · Telegram не подключён"}`:tg?.state==="error"||tg?.state==="port-busy"?tg.message||"Ошибка прокси":"Встроенный MTProto-over-WebSocket прокси для Telegram Desktop";
  const rState=rt?.state??"loading";
  const rBadge=rState==="ok"?(rt.bypassEnabled?"ВКЛ":"ВЫКЛ"):rState==="disabled"?"ВЫКЛ":rState==="error"?"Ошибка":"…";
  const rCls=rState==="ok"?(rt.bypassEnabled?"ok":"off"):rState==="error"?"err":"off";
  const rText=rState==="ok"?`${rt.host} · обход ${rt.bypassEnabled?"включён":"выключен"}`:rState==="disabled"?"Интеграция выключена — настройте SSH-доступ в мастере роутера":rState==="error"?rt.message||"Нет связи с роутером":"Проверка состояния роутера…";
  const quick=[
    {t:"Профили",s:"Стратегии и автоподбор",a:()=>o("profiles")},
    {t:"Списки",s:"Домены и IP-адреса",a:()=>o("lists")},
    {t:"Диагностика",s:"Журнал и проверки",a:()=>o("diagnostics")},
    {t:"Настройки",s:"Трей и автозапуск",a:()=>o("settings")},
    {t:"Папка списков",s:"Открыть проводник",a:()=>void api.app.openFolder("lists")},
    {t:"Команды",s:"Палитра Ctrl+K",a:()=>window.dispatchEvent(new KeyboardEvent("keydown",{key:"k",ctrlKey:true,bubbles:true}))}
  ];
  return l.jsxs("div",{className:"pz-extras",children:[
    l.jsxs("section",{className:"pz-panel",children:[
      l.jsxs("div",{className:"pz-panel-head",children:[
        l.jsxs("div",{children:[l.jsx("h3",{children:"Telegram-прокси"}),l.jsx("p",{children:tgText})]}),
        l.jsx("span",{className:`pz-badge ${tgCls}`,children:tgBadge})
      ]}),
      l.jsxs("div",{className:"pz-btn-row",children:[
        l.jsx("button",{type:"button",className:`pz-btn${tgRunning?"":" primary"}`,disabled:busy!=="",onClick:()=>void act("tg",()=>api.tgws.toggle(!tgRunning)),children:busy==="tg"?"…":tgRunning?"Выключить":"Включить"}),
        l.jsx("button",{type:"button",className:`pz-btn${tgRunning&&!tg.linkedAt?" primary":""}`,disabled:busy!==""||!tgRunning,onClick:()=>void act("link",()=>api.tgws.link()),children:"Подключить Telegram"}),
        l.jsx("button",{type:"button",className:"pz-btn ghost",onClick:()=>openWidget("gear"),children:"Настройки"})
      ]})
    ]}),
    l.jsxs("section",{className:"pz-panel",children:[
      l.jsxs("div",{className:"pz-panel-head",children:[
        l.jsxs("div",{children:[l.jsx("h3",{children:"Роутер"}),l.jsx("p",{children:rText})]}),
        l.jsx("span",{className:`pz-badge ${rCls}`,children:rBadge})
      ]}),
      l.jsxs("div",{className:"pz-btn-row",children:[
        rState==="ok"
          ? l.jsx("button",{type:"button",className:`pz-btn${rt.bypassEnabled?"":" primary"}`,disabled:busy!=="",onClick:()=>void act("rt",()=>api.router.toggle()),children:busy==="rt"?"…":rt.bypassEnabled?"Выключить обход":"Включить обход"})
          : l.jsx("button",{type:"button",className:"pz-btn primary",disabled:busy!=="",onClick:()=>void act("rt",async()=>{const cfg=await api.router.configGet();return cfg.enabled?api.router.test():{state:"disabled",host:cfg.host}}),children:busy==="rt"?"…":rState==="disabled"?"Настроить":"Проверить"}),
        l.jsx("button",{type:"button",className:"pz-btn ghost",onClick:()=>openWidget("gear"),children:"Мастер роутера"})
      ]})
    ]}),
    l.jsxs("section",{className:"pz-panel",children:[
      l.jsxs("div",{className:"pz-panel-head",children:[
        l.jsxs("div",{children:[l.jsx("h3",{children:"Быстрые действия"}),l.jsx("p",{children:"Навигация по разделам и инструментам"})]}),
        l.jsx("span",{className:"pz-badge",children:"Меню"})
      ]}),
      l.jsx("div",{className:"pz-quick-grid",children:quick.map(q=>l.jsxs("button",{type:"button",className:"pz-quick",onClick:q.a,children:[l.jsx("b",{children:q.t}),l.jsx("span",{children:q.s})]},q.t))})
    ]})
  ]});
}
'''
marker_kp = "function Kp({onNavigate:o}){"
assert marker_kp in js
js = js.replace(marker_kp, pz_extras + "\n" + marker_kp, 1)

# 3. Hero-секция и статистика
js = rep(
    js,
    'return l.jsxs("div",{className:"flex flex-col gap-4",children:[l.jsxs("section",{className:"flex flex-col items-center gap-6 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-6 py-10 md:flex-row md:gap-10 md:px-10",',
    'return l.jsxs("div",{className:"flex flex-col gap-5",children:[l.jsxs("section",{className:"pz-hero flex flex-col items-center gap-6 rounded-3xl border border-white/[0.07] bg-white/[0.02] px-6 py-8 md:flex-row md:gap-8 md:px-9",',
)

hero_mark = "Открыть журнал"
i = js.index(hero_mark, js.index(marker_kp))
j = js.index(",Ce.length>0", i)
segment = js[i + len(hero_mark):j]
assert segment.endswith("]})"), f"unexpected hero end: {segment!r}"
insert_at = j - 3
stats = ',l.jsxs("div",{className:"pz-hero-stats",children:[l.jsxs("div",{className:"pz-stat",children:[l.jsx("span",{className:"pz-stat-label",children:"Профилей"}),l.jsx("span",{className:"pz-stat-value",children:H.length}),l.jsx("span",{className:"pz-stat-hint",children:`${he.length} встроенных · ${me.length} своих`})]}),l.jsxs("div",{className:"pz-stat",children:[l.jsx("span",{className:"pz-stat-label",children:"Замеров"}),l.jsx("span",{className:"pz-stat-value",children:j.length}),l.jsx("span",{className:"pz-stat-hint",children:ne?`последний ${la(ne.at)}`:"пока нет"})]}),l.jsxs("div",{className:"pz-stat",children:[l.jsx("span",{className:"pz-stat-label",children:"Версия"}),l.jsx("span",{className:"pz-stat-value",children:(U==null?void 0:U.version)??"—"}),l.jsx("span",{className:"pz-stat-hint",children:U==null?"—":U.isAdmin?"администратор":"без прав админа"})]})]})'
js = js[:insert_at] + stats + js[insert_at:]

# 4. Перекомпоновка карточек Сервисы + История + PzExtras в сетку
i_kp = js.index(marker_kp)
i_end = js.index("}function Ur(", i_kp) + 1  # include closing brace of Kp
kp = js[i_kp:i_end]
assert kp.endswith("]})}"), repr(kp[-20:])
services_start = kp.index('l.jsxs(Ee,{title:"Сервисы"')
history_start = kp.index('l.jsx(Ee,{title:"История доступности"', services_start)
services_expr = kp[services_start:history_start].rstrip(",")
history_expr = kp[history_start:-4]  # drop trailing ]})}
assert history_expr.endswith("})"), repr(history_expr[-40:])
history_expr = history_expr.replace(
    'title:"История доступности",children',
    'title:"История доступности",subtitle:"Доступность сервисов за последние 24 часа",className:"pz-dash-history",children',
)
services_expr = services_expr.replace(
    'title:"Сервисы",actions',
    'title:"Сервисы",subtitle:"Быстрая проверка ключевых направлений",className:"pz-dash-services",actions',
)
new_tail = (
    'l.jsxs("div",{className:"pz-dash-grid",children:['
    + history_expr
    + ","
    + services_expr
    + ',l.jsx(PzExtras,{onNavigate:o})]})'
    + "]})}"
)
new_kp = kp[:services_start] + new_tail
assert new_kp.endswith("]})}")
js = js[:i_kp] + new_kp + js[i_end:]

# 5. CSS для новых элементов
extra_css = r'''
/* PhantomZaiq 1.1 UI polish */
.pz-sidebar{background:linear-gradient(180deg,rgba(160,107,232,.09),rgba(160,107,232,0) 42%);}
.pz-hero{position:relative;overflow:hidden;background:linear-gradient(135deg,rgba(160,107,232,.16) 0%,rgba(18,10,32,.72) 44%,rgba(11,6,22,.86) 100%)!important;box-shadow:0 28px 80px -46px rgba(0,0,0,.95),inset 0 1px 0 rgba(255,255,255,.06);}
.pz-hero:before{content:"";position:absolute;width:460px;height:460px;left:-150px;top:-210px;border-radius:999px;background:radial-gradient(circle,rgba(160,107,232,.3),rgba(160,107,232,0) 65%);pointer-events:none;}
.pz-hero>*{position:relative;z-index:1;}
.pz-hero-stats{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;}
.pz-stat{min-width:122px;padding:12px 14px;border-radius:14px;border:1px solid rgba(255,255,255,.07);background:rgba(255,255,255,.035);display:flex;flex-direction:column;gap:3px;}
.pz-stat-label{font-size:10.5px;letter-spacing:.09em;text-transform:uppercase;color:#9a89ba;}
.pz-stat-value{font-size:22px;line-height:1.1;font-weight:650;color:#f5f3ff;}
.pz-stat-hint{font-size:11px;color:#8375a1;white-space:nowrap;}
.pz-dash-grid{display:grid;gap:16px;grid-template-columns:minmax(0,1fr);align-items:start;}
@media(min-width:1180px){.pz-dash-grid{grid-template-columns:minmax(0,1.35fr) minmax(0,.85fr);}.pz-dash-history{grid-column:1;grid-row:1 / span 2;}.pz-dash-services{grid-column:2;grid-row:1;}.pz-extras{grid-column:2;grid-row:2;}}
.pz-extras{display:flex;flex-direction:column;gap:16px;}
.pz-panel{border-radius:16px;border:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.02);padding:18px;}
.pz-panel-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px;}
.pz-panel-head h3{margin:4px 0 0;font-size:14px;font-weight:600;color:#f1f5f9;}
.pz-panel-head p{margin:4px 0 0;font-size:12px;line-height:1.45;color:#9184aa;word-break:break-word;}
.pz-badge{flex:none;padding:3px 8px;border-radius:999px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);font-size:10px;font-weight:700;letter-spacing:.08em;color:#cbd5e1;white-space:nowrap;}
.pz-badge.ok{color:#ede9fe;border-color:rgba(160,107,232,.45);background:rgba(160,107,232,.16);}
.pz-badge.err{color:#fecdd3;border-color:rgba(251,113,133,.4);background:rgba(251,113,133,.1);}
.pz-btn-row{display:flex;flex-wrap:wrap;gap:8px;}
.pz-btn{height:32px;padding:0 12px;border-radius:9px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03);color:#dbe3ee;font-size:12px;font-weight:500;cursor:pointer;transition:border-color .15s,background .15s,color .15s;}
.pz-btn:hover:not(:disabled){border-color:rgba(160,107,232,.55);color:#f5f3ff;}
.pz-btn.primary{background:rgba(160,107,232,.2);border-color:rgba(160,107,232,.55);color:#ede9fe;}
.pz-btn.primary:hover:not(:disabled){background:rgba(160,107,232,.3);}
.pz-btn.ghost{background:transparent;color:#a99bc2;}
.pz-btn:disabled{opacity:.45;cursor:default;}
.pz-quick-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;}
.pz-quick{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.07);background:rgba(255,255,255,.025);color:#dbe3ee;font-size:12px;text-align:left;cursor:pointer;transition:border-color .15s,background .15s;}
.pz-quick:hover{border-color:rgba(160,107,232,.5);background:rgba(160,107,232,.08);}
.pz-quick b{font-weight:600;color:#f1f5f9;}
.pz-quick span{font-size:11px;color:#9184aa;}
main{background-image:radial-gradient(1100px 520px at 78% -10%,rgba(160,107,232,.09),rgba(160,107,232,0) 60%);}
.power-button[data-active="true"]{box-shadow:0 0 0 10px rgba(160,107,232,.08),0 0 54px rgba(160,107,232,.3);}
</style>'''
# CSS bundle has no literal </style>; append raw CSS to end of file.
if "/* PhantomZaiq 1.1 UI polish */" not in css:
    css = css + "\n" + extra_css.replace("</style>", "")

JS_PATH.write_text(js, encoding="utf-8")
CSS_PATH.write_text(css, encoding="utf-8")
print("UI patched")
