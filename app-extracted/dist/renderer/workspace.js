"use strict";
(() => {
  const api = window.zaiqAPI;
  const $ = id => document.getElementById(id);
  const dialog = $("center");
  const open = $("center-open");
  const badge = open.querySelector("b");
  const root = document.documentElement;
  const en = localStorage.getItem("pz.language")==="en" && !location.search.includes("classic");
  if(en){
    const labels={
      "Центр управления":"Control center","Параметры":"Preferences","Уведомления":"Notifications","Проверки":"Checks",
      "Играю":"Game mode","Блокирует перезапуск и тест профилей. Остановка доступна.":"Blocks restarts and profile tests. You can still stop the engine.",
      "Сворачивать в трей":"Minimize to tray","При закрытии скрывать в трей":"Close to tray","Оформление":"Theme",
      "Тёмное":"Dark","Светлое":"Light","Как в Windows":"Use Windows setting","Масштаб":"Zoom","Анимации":"Animations",
      "Ctrl+1…6 — разделы · Ctrl+K — команды · Ctrl+, — центр · Esc — закрыть":"Ctrl+1…6 sections · Ctrl+K commands · Ctrl+, control center · Esc close",
      "Не беспокоить":"Do not disturb","Звук уведомлений в окне":"Notification sounds","Позиция":"Position","Внизу справа":"Bottom right","Вверху справа":"Top right",
      "Длительность":"Duration","Стандартная":"Default","3 секунды":"3 seconds","6 секунд":"6 seconds","10 секунд":"10 seconds",
      "За этот сеанс":"This session","Очистить":"Clear","Доступность сайтов":"Website availability",
      "Проверяется ответ HTTPS. Результат не показывает доступность игровых серверов.":"Checks HTTPS responses. Game servers may have different availability.",
      "Проверить":"Check","Доступность по профилям":"Availability by profile",
      "Доля успешных запросов за последние 24 часа работы. Новых тестов не запускает.":"Success rate over the past 24 hours. Uses existing results.",
      "Диагностика":"Diagnostics","JSON: версия Windows, память основного процесса, число адаптеров, состояние службы, события без текста и результаты проверок.":"JSON: Windows version, main process memory, adapter count, service status, events without message text and check results.",
      "Сохранить отчёт":"Save report","Обновления PhantomZaiq":"PhantomZaiq updates",
      "По запросу проверяет последний опубликованный релиз на GitHub. Установка вручную.":"Check the latest release on GitHub on demand. Manual installation.",
      "Проверить версию":"Check for updates","Открыть релиз ↗":"Open release ↗"
    };
    const walker=document.createTreeWalker(dialog,NodeFilter.SHOW_TEXT);
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      const key=node.data.trim();
      if(Object.hasOwn(labels,key))node.data=labels[key];
    }
    open.title="Control center (Ctrl+,)";
    $("dismiss").setAttribute("aria-label","Close");
    $("target").setAttribute("aria-label","Service");
    dialog.querySelector("nav").setAttribute("aria-label","Control center sections");
  }
  const prefs = ["theme","scale","motion","sound","corner","duration"];
  const events = [];
  const checks = new Map();
  let unread = 0, settings = {}, audio, releaseURL;
  const error = e => { $("center-error").textContent = e?.message || String(e); };

  let previewMode;
  document.addEventListener("pz:preview-mode",event=>{
    previewMode=event.detail;
    apply();
  });
  function apply() {
    const system = matchMedia("(prefers-color-scheme: light)").matches;
    const mode=previewMode||$("theme").value;
    root.dataset.theme = mode === "system" ? (system ? "light" : "dark") : mode;
    root.dataset.corner = $("corner").value;
    root.classList.toggle("no-motion", !$("motion").checked);
    root.style.zoom = $("scale").value;
  }
  for (const id of prefs) {
    const node = $(id);
    const saved = localStorage.getItem("pz." + id);
    if (node.type === "checkbox") node.checked = saved === null ? id === "motion" : saved === "true";
    else {
      if (id === "scale") node.value = "100%";
      if ([...node.options].some(o => o.value === saved)) node.value = saved;
    }
    node.onchange = () => {
      if(id==="theme")previewMode=null;
      localStorage.setItem("pz." + id, node.type === "checkbox" ? node.checked : node.value);
      apply();
      if (id === "sound" && node.checked) chime();
    };
  }
  apply();
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", apply);
  const switches = dialog.querySelectorAll("[data-setting]");
  function sync(next) {
    settings = next;
    switches.forEach(input => input.checked = !!next[input.dataset.setting]);
    open.querySelector("span").textContent = en ? (next.gameMode?"Center · Gaming":"Center") : (next.gameMode ? "Центр · Играю" : "Центр");
    root.classList.toggle("quiet", !!next.quiet);
    $("release").disabled = !!next.gameMode;
    $("download").hidden = next.gameMode || !releaseURL;
    if (next.gameMode) $("release-info").textContent = en?"Updates are disabled in game mode.":"Проверка отключена в режиме «Играю».";
    else if (!releaseURL) $("release-info").textContent = "";
  }
  api.settings.onChange(sync);
  api.settings.get().then(sync).catch(error);
  for (const input of switches) {
    input.onchange = async () => {
      input.disabled = true;
      $("center-error").textContent = "";
      try { sync(await api.settings.save({[input.dataset.setting]:input.checked})); }
      catch (e) { sync(settings); error(e); }
      finally { input.disabled = false; }
    };
  }
  function renderHistory() {
    unread = 0;
    badge.hidden = true;
    $("events").replaceChildren(...events.map(({at,text}) => {
      const item = document.createElement("li");
      item.textContent = `${at}  ·  ${text}`;
      return item;
    }));
  }
  function select(id) {
    if (id === "tools") renderRanking().catch(error);
    dialog.querySelectorAll("section").forEach(s => s.hidden = s.id !== id);
    dialog.querySelectorAll("[data-section]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.section === id)));
    if (id === "inbox") renderHistory();
    dialog.scrollTop = 0;
  }
  async function renderRanking() {
    const rows=await api.history.list("ranking");
    $("ranking").replaceChildren(...rows.map(({name,passed,total})=>{
      const item = document.createElement("li");
      item.textContent = `${name} · ${Math.round(100*passed/total)}% (${passed}/${total})`;
      return item;
    }));
  }
  dialog.querySelectorAll("[data-section]").forEach(b => b.onclick = () => select(b.dataset.section));
  open.onclick = () => {
    select(unread ? "inbox" : "preferences");
    dialog.showModal();
  };
  $("dismiss").onclick = () => dialog.close();
  $("clear-inbox").onclick = () => { events.length = 0; renderHistory(); };
  window.addEventListener("keydown", e => {
    if (e.ctrlKey && e.code === "Comma" && !$("zaiq-router-widget")?.shadowRoot?.querySelector(".modal:not([hidden])")) {
      e.preventDefault();
      dialog.open ? dialog.close() : open.click();
    }
    if (dialog.open && e.ctrlKey && /^[kл1-4]$/i.test(e.key)) e.stopPropagation();
  },true);

  function chime() {
    if (settings.quiet || root.classList.contains("gaming") || !window.AudioContext) return;
    audio ??= new AudioContext();
    const note = audio.createOscillator(), gain = audio.createGain();
    note.frequency.value = 700;
    gain.gain.value = 0.045;
    gain.gain.exponentialRampToValueAtTime(0.0001,audio.currentTime + 0.18);
    note.connect(gain).connect(audio.destination);
    note.start();
    note.stop(audio.currentTime + 0.2);
  }
  function observeToasts() {
    const region = $("root").querySelector('[class*="w-[340px]"].pointer-events-none');
    if (!region) return;
    region.classList.add("pz-notices");
    const stack = document.createElement("div");
    stack.id = "notice-stack";
    document.body.append(stack);
    const collect = node => {
      if (!node.matches?.(".toast-enter")) return;
      const text = [...node.querySelectorAll("p")].map(p=>p.textContent).join(" · ");
      events.unshift({text:text.slice(0,800),at:new Date().toLocaleTimeString("ru-RU")});
      if (events.length > 50) events.pop();
      if (dialog.open && !$("inbox").hidden) renderHistory();
      else {
        badge.hidden = false;
        badge.textContent = String(unread = Math.min(50,unread+1));
      }
      if (settings.quiet) return;
      const notice = node.cloneNode(true);
      stack.append(notice);
      if (stack.children.length > 4) stack.firstElementChild.remove();
      notice.querySelector("button").onclick = () => notice.remove();
      const duration = Number($("duration").value) * 1000;
      setTimeout(()=>notice.remove(),duration || (node.querySelector('[class*="rose"]') ? 9000 : 4500));
      if ($("sound").checked) chime();
    };
    region.querySelectorAll(".toast-enter").forEach(collect);
    new MutationObserver(records => records.forEach(r=>r.addedNodes.forEach(collect)))
      .observe(region,{childList:true});
  }
  function attach() {
    const mount = () => {
      const nav = document.querySelector(".pz-sidebar nav");
      if (!nav) return;
      nav.after(open);
      watch.disconnect();
      observeToasts();
    };
    const watch = new MutationObserver(mount);
    watch.observe($("root"),{childList:true,subtree:true});
    mount();
  }
  if (document.readyState === "complete") attach();
  else window.addEventListener("load",attach);
  function action(id, run) {
    $(id).onclick = async () => {
      $(id).disabled = true;
      $("center-error").textContent = "";
      try { await run(); } catch (e) { error(e); }
      finally { $(id).disabled = id === "release" && settings.gameMode; }
    };
  }
  action("probe", async () => {
    const host = $("target").value;
    $("result").textContent = "";
    const {status,latencyMs,httpStatus} = await api.health.checkSite(host,5000);
    checks.set(host,{at:new Date().toISOString(),status,latencyMs,httpStatus});
    $("result").textContent = `${host}: ` + (status === "ok" ? `HTTP ${httpStatus} · ${latencyMs} ${en?"ms":"мс"}` : en?"no reply":"нет ответа");
  });
  action("export-report", async () => {
    const report = await api.app.diagnostics();
    report.checks = Object.fromEntries(checks);
    const link = document.createElement("a");
    link.download = "PhantomZaiq-report.json";
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  });
  action("release", async () => {
    releaseURL = null;
    $("download").hidden = true;
    $("release-info").textContent = "";
    const result = await api.app.release();
    if (settings.gameMode) return;
    $("release-info").textContent = `${en?"Installed":"Установлена"} ${result.version} · GitHub: ${result.latest}. ` +
      (result.update ? (en?"Update available.":"Есть обновление.") : (en?"Up to date.":"Новых версий нет."));
    if (result.update) { releaseURL = result.url; $("download").hidden = false; }
  });
  action("download", () => api.app.openExternal(releaseURL));
})();
