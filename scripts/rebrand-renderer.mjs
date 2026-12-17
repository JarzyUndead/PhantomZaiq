// Ребрендинг рендерера Zaiq -> PhantomZaiq (без изменения структуры React-бандла).
// Запуск: node scripts/rebrand-renderer.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FORK = path.resolve(__dirname, "..");
const RENDERER = path.join(FORK, "app-extracted", "dist", "renderer");
const JS_PATH = path.join(RENDERER, "assets", "index-DwsBoaAj.js");
const CSS_PATH = path.join(RENDERER, "assets", "index-BFHPd8ib.css");
const HTML_PATH = path.join(RENDERER, "index.html");

let js = readFileSync(JS_PATH, "utf8");
let css = readFileSync(CSS_PATH, "utf8");
let html = readFileSync(HTML_PATH, "utf8");

function replaceAll(text, from, to, required = false) {
  if (!text.includes(from)) {
    if (required) throw new Error(`not found: ${from.slice(0, 90)}`);
    return text;
  }
  return text.split(from).join(to);
}

function replaceRegex(text, re, to, required = false) {
  const before = text;
  text = text.replace(re, to);
  if (required && text === before) throw new Error(`regex not matched: ${re}`);
  return text;
}

// ---------------------------------------------------------------------------
// 1. Палитра: зелёный -> фиолетовый (по цветам иконки-арта), фон -> тёмно-фиолетовый
// ---------------------------------------------------------------------------
const ACCENT = "a06be8";      // основной фиолетовый (как #925dde..#a06be8 на иконке)
const ACCENT_HOVER = "c49cf7"; // светлый фиолетовый (как #c49cf7 на иконке)
const ACCENT_TEXT = "f3e8ff";
const ACCENT_DARK = "12081f";

const paletteSubs = [
  ["34d399", ACCENT],
  ["6ee7b7", ACCENT_HOVER],
  ["b5ffd4", ACCENT_TEXT],
  ["04120a", ACCENT_DARK],
];
for (const [from, to] of paletteSubs) {
  js = replaceAll(js, from, to, true);
  css = replaceAll(css, from, to, true);
}

// emerald-* в скомпилированном CSS -> фиолетовые оттенки
css = replaceRegex(css, /--color-emerald-200:oklch\([^)]*\)/g, "--color-emerald-200:#f3e8ff", true);
css = replaceRegex(css, /--color-emerald-300:oklch\([^)]*\)/g, "--color-emerald-300:#d8b4fe", true);
css = replaceRegex(css, /--color-emerald-400:oklch\([^)]*\)/g, "--color-emerald-400:#a06be8", true);
css = replaceRegex(css, /--color-emerald-950:oklch\([^)]*\)/g, "--color-emerald-950:#1a0b2e", true);
css = replaceAll(css, "00d294", ACCENT, true);

// Фоновые оттенки: нейтральный тёмный -> тёмно-фиолетовый
const bgSubs = [
  ["0a0c10", "0b0616"],
  ["090c10", "0a0612"],
  ["0b0f15", "0d0819"],
  ["0b1017", "100a1f"],
  ["0e131b", "120b22"],
  ["0f1319", "130c24"],
  ["11151c", "150e27"],
  ["11161f", "17102b"],
  ["070a0e", "07040d"],
];
for (const [from, to] of bgSubs) {
  js = replaceRegex(js, new RegExp(from, "gi"), to);
  css = replaceRegex(css, new RegExp(from, "gi"), to);
  html = replaceRegex(html, new RegExp(from, "gi"), to);
}
js = replaceAll(js, "rgba(11,16,23,", "rgba(16,10,31,", true);
js = replaceAll(js, "rgba(11, 16, 23,", "rgba(16, 10, 31,");
css = replaceAll(css, "rgba(11,16,23,", "rgba(16,10,31,");
css = replaceAll(css, "#f8fffb", "#f5f3ff");
css = replaceAll(css, "--color-zaiq-bg:#0b0616", "--color-zaiq-bg:#0b0616"); // already replaced via bgSubs

// ---------------------------------------------------------------------------
// 2. Тексты: Zaiq -> PhantomZaiq + упоминание оригинального автора и форка
// ---------------------------------------------------------------------------
js = replaceAll(js, "Zaiq", "PhantomZaiq", true);
js = replaceAll(js, "ZAIQ", "PHANTOMZAIQ", true);

// Лицензия: исправляем юридические формулировки после глобальной замены
js = replaceAll(
  js,
  "Настоящая лицензия определяет условия использования приложения PhantomZaiq (далее — «Приложение») и является соглашением между пользователем и автором — Andrey Morozov (andmz).",
  "Настоящая лицензия определяет условия использования оригинального приложения Zaiq (далее — «Оригинал») и его форка PhantomZaiq (далее — «Приложение»). Оригинал создан Andrey Morozov (andmz), форк PhantomZaiq разработан JarzyUndead (https://github.com/JarzyUndead).",
  true
);
js = replaceAll(
  js,
  "Распространять изменённые сборки под именем и логотипом PhantomZaiq без письменного разрешения автора.",
  "Распространять изменённые сборки под именем и логотипом Zaiq без письменного разрешения автора оригинала.",
  true
);
js = replaceAll(
  js,
  "Вопросы, предложения и сообщения об ошибках принимаются в Telegram-канале автора.",
  "Вопросы по оригинальному Zaiq принимаются в Telegram-канале автора. Исходный код форка PhantomZaiq и сообщения об ошибках форка: https://github.com/JarzyUndead.",
  true
);
js = replaceAll(js, "Telegram-канал PhantomZaiq", "Telegram-канал Zaiq (оригинал)", true);

// Константы подвала/лицензии
js = replaceAll(
  js,
  'const Kc="Andrey Morozov",Zc="andmz",Yc="© 2026 Andrey Morozov (andmz)",Gc="1.0 · 16 декабря 2026 г.",ha="https://t.me/+Jg22yTt0EhwyMjli"',
  'const Kc="Andrey Morozov",Zc="andmz",Yc="© 2026 Andrey Morozov (andmz) · форк PhantomZaiq © 2026 JarzyUndead (github.com/JarzyUndead)",Gc="PhantomZaiq 1.0 · 17 декабря 2026 г.",ha="https://t.me/+Jg22yTt0EhwyMjli",gh="https://github.com/JarzyUndead"',
  true
);
js = replaceAll(
  js,
  '["ЛИЦЕНЗИЯ PHANTOMZAIQ",Gc,`Автор: ${Kc} (${Zc})`,Yc,"",...Xc.flatMap',
  '["ЛИЦЕНЗИЯ PHANTOMZAIQ",Gc,`Оригинал: Zaiq — автор ${Kc} (${Zc})`,`Форк PhantomZaiq — разработчик JarzyUndead (https://github.com/JarzyUndead)`,Yc,"",...Xc.flatMap',
  true
);

// About-страница: шапка карточки
js = replaceAll(js, 'children:"by andmz"', 'children:"fork by JarzyUndead · original by andmz"', true);
js = replaceAll(
  js,
  'children:"Сетевой менеджер профилей маршрутизации для Windows: быстрый запуск, гибкие настройки и понятная диагностика."',
  'children:"Форк Zaiq: сетевой менеджер профилей маршрутизации для Windows с авто-обходом сайтов и игр и управлением обходом на роутере."',
  true
);
js = replaceAll(
  js,
  'l.jsxs("p",{className:"mt-2 text-[12px] text-slate-500",children:["Автор: ",l.jsx("span",{className:"text-slate-300",children:Kc})," ·"," ",l.jsxs("span",{className:"text-slate-400",children:["@",Zc]})]})',
  'l.jsxs("p",{className:"mt-2 text-[12px] text-slate-500",children:["Разработчик форка: ",l.jsx("span",{className:"text-slate-300",children:"JarzyUndead"})," · GitHub: ",l.jsx("button",{type:"button",onClick:()=>void window.zaiqAPI.app.openExternal(gh),className:"text-[#a06be8]/85 underline decoration-[#a06be8]/30 underline-offset-2 transition hover:text-[#c49cf7]",children:"github.com/JarzyUndead"})]}),l.jsxs("p",{className:"mt-1 text-[12px] text-slate-500",children:["Оригинал: Zaiq — ",l.jsx("span",{className:"text-slate-300",children:Kc})," (",l.jsx("span",{className:"text-slate-400",children:["@",Zc]}),")"]})',
  true
);

// About-страница: кнопка GitHub в блоке поддержки рядом с Telegram
js = replaceAll(
  js,
  'const U=async()=>{f("telegram"),b(null);try{await window.zaiqAPI.app.openExternal(ha)}catch(z){b(ls(z))}finally{f(null)}},D=',
  'const U=async()=>{f("telegram"),b(null);try{await window.zaiqAPI.app.openExternal(ha)}catch(z){b(ls(z))}finally{f(null)}},GH=async()=>{f("github"),b(null);try{await window.zaiqAPI.app.openExternal(gh)}catch(z){b(ls(z))}finally{f(null)}},D=',
  true
);
js = replaceAll(
  js,
  'children:[l.jsx(oa,{className:"size-3.5","aria-hidden":!0}),"Telegram-канал Zaiq (оригинал)"]}),l.jsx("p",{className:"break-all text-[11px] text-slate-600",children:ha})',
  'children:[l.jsx(oa,{className:"size-3.5","aria-hidden":!0}),"Telegram-канал Zaiq (оригинал)"]}),l.jsxs("button",{type:"button",onClick:()=>void GH(),disabled:c!==null,className:"inline-flex items-center justify-center gap-2 rounded-lg border border-[#a06be8]/25 bg-[#a06be8]/[0.07] px-3 py-2 text-[12px] font-medium text-[#a06be8] transition hover:bg-[#a06be8]/[0.12] disabled:opacity-50",children:[c==="github"?l.jsx(Ve,{className:"size-3.5 animate-spin","aria-hidden":!0}):l.jsx(as,{className:"size-3.5","aria-hidden":!0}),"GitHub JarzyUndead"]}),l.jsx("p",{className:"break-all text-[11px] text-slate-600",children:ha}),l.jsx("p",{className:"break-all text-[11px] text-slate-600",children:gh})',
  true
);

// About-страница: сведения о сборке — добавляем разработчиков
js = replaceAll(
  js,
  'l.jsx(Xn,{label:"Приложение",value:`PhantomZaiq ${o?`v${o.version}`:""}`.trim()}),l.jsx(Xn,{label:"Платформа"',
  'l.jsx(Xn,{label:"Приложение",value:`PhantomZaiq ${o?`v${o.version}`:""}`.trim()}),l.jsx(Xn,{label:"Разработчик форка",value:"JarzyUndead"}),l.jsx(Xn,{label:"GitHub",value:"github.com/JarzyUndead",title:"https://github.com/JarzyUndead"}),l.jsx(Xn,{label:"Оригинал",value:"Zaiq — Andrey Morozov (andmz)"}),l.jsx(Xn,{label:"Платформа"',
  true
);
js = replaceAll(
  js,
  'title:"Поддержка",subtitle:"Связь с автором и полезные ссылки"',
  'title:"Поддержка",subtitle:"Связь с разработчиком форка и оригинальным автором"',
  true
);

// Иконка/альт: после глобальной замены alt="Логотип PhantomZaiq" уже корректен.

// ---------------------------------------------------------------------------
// 3. HTML
// ---------------------------------------------------------------------------
html = replaceAll(html, "<title>Zaiq</title>", "<title>PhantomZaiq</title>", true);

writeFileSync(JS_PATH, js, "utf8");
writeFileSync(CSS_PATH, css, "utf8");
writeFileSync(HTML_PATH, html, "utf8");
console.log("renderer rebranded");
