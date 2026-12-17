// Ребрендинг Electron-части: Zaiq -> PhantomZaiq, фиолетовая палитра, авторы.
// Запуск: node scripts/rebrand-electron.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FORK = path.resolve(__dirname, "..");
const ROOT = path.join(FORK, "app-extracted");
const EL = path.join(ROOT, "dist", "electron", "electron");

function patchFile(file, edits) {
  let text = readFileSync(file, "utf8");
  for (const [from, to, required = true] of edits) {
    if (!text.includes(from)) {
      if (required) throw new Error(`${path.basename(file)}: not found: ${from.slice(0, 110)}`);
      continue;
    }
    text = text.split(from).join(to);
  }
  writeFileSync(file, text, "utf8");
}

// --- package.json ---
const pkgPath = path.join(ROOT, "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
pkg.name = "phantomzaiq";
pkg.productName = "PhantomZaiq";
pkg.version = "0.4.0";
pkg.author = "JarzyUndead (https://github.com/JarzyUndead) — форк Zaiq";
pkg.description = "PhantomZaiq — форк Zaiq от JarzyUndead (https://github.com/JarzyUndead) на базе оригинального Zaiq Андрея Морозова (andmz): авто-обход сайтов и игр, управление роутером";
pkg.forkAuthor = "JarzyUndead";
pkg.forkAuthorGithub = "https://github.com/JarzyUndead";
pkg.originalAuthor = "Andrey Morozov (andmz)";
pkg.originalProject = "Zaiq";
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

// --- main.js ---
patchFile(path.join(EL, "main.js"), [
  ['title: "Zaiq"', 'title: "PhantomZaiq"'],
  ['backgroundColor: "#0A0C10"', 'backgroundColor: "#0B0616"'],
  ['tray.setToolTip(`Zaiq — ${statusLabel(status)}`)', 'tray.setToolTip(`PhantomZaiq — ${statusLabel(status)}`)'],
  ['showNotification(services.projectRoot, "Zaiq", `Профиль маршрутизации: ${profile?.name ?? profileId}`)', 'showNotification(services.projectRoot, "PhantomZaiq", `Профиль маршрутизации: ${profile?.name ?? profileId}`)'],
  ['showNotification(services.projectRoot, "Zaiq", message)', 'showNotification(services.projectRoot, "PhantomZaiq", message)'],
  ['showNotification(services.projectRoot, "Zaiq", result.actions.length > 0 ? result.actions.join("; ") : "Очистка выполнена")', 'showNotification(services.projectRoot, "PhantomZaiq", result.actions.length > 0 ? result.actions.join("; ") : "Очистка выполнена")'],
  ['{ label: "Открыть Zaiq", click: () => showMainWindow(services) }', '{ label: "Открыть PhantomZaiq", click: () => showMainWindow(services) }'],
  ['node_path_1.default.join(electron_1.app.getPath("desktop"), "Zaiq.lnk")', 'node_path_1.default.join(electron_1.app.getPath("desktop"), "PhantomZaiq.lnk")'],
  ['description: "Zaiq — менеджер сетевых профилей"', 'description: "PhantomZaiq — менеджер сетевых профилей (форк Zaiq, разработчик JarzyUndead)"'],
  ['appUserModelId: "com.zaiq.app"', 'appUserModelId: "com.phantomzaiq.app"'],
  ['electron_1.app.setAppUserModelId("com.zaiq.app")', 'electron_1.app.setAppUserModelId("com.phantomzaiq.app")'],
  ['showNotification(services.projectRoot, "Zaiq", "Сетевой движок уже остановлен")', 'showNotification(services.projectRoot, "PhantomZaiq", "Сетевой движок уже остановлен")'],
  ['showNotification(services.projectRoot, "Zaiq", "Аварийная остановка: сетевой движок остановлен")', 'showNotification(services.projectRoot, "PhantomZaiq", "Аварийная остановка: сетевой движок остановлен")'],
  ['name: "Zaiq",\n            version: resolveAppVersion(services.projectRoot),', 'name: "PhantomZaiq",\n            version: resolveAppVersion(services.projectRoot),\n            author: "JarzyUndead",\n            github: "https://github.com/JarzyUndead",\n            originalAuthor: "Andrey Morozov (andmz)",\n            originalProject: "Zaiq",\n            fork: true,'],
  ['const allowedHosts = new Set(["t.me", "telegram.me", "telegram.org"]);', 'const allowedHosts = new Set(["t.me", "telegram.me", "telegram.org", "github.com", "www.github.com"]);'],
  ['console.error("Zaiq: критическая ошибка запуска", error)', 'console.error("PhantomZaiq: критическая ошибка запуска", error)'],
]);

// --- preload.js (фиолетовая палитра виджета) ---
patchFile(path.join(EL, "preload.js"), [
  ['52,211,153', '160,107,232'],
  ['#34d399', '#a06be8'],
  ['#d1fae5', '#ede9fe'],
  ['#a7f3d0', '#ddd6fe'],
  ['#6ee7b7', '#c4b5fd'],
]);

// --- сервисы ---
patchFile(path.join(EL, "services", "autoReaction.js"), [
  ['this.deps.notify("Zaiq: проблемы с сетью", message)', 'this.deps.notify("PhantomZaiq: проблемы с сетью", message)'],
]);
patchFile(path.join(EL, "services", "healthCheck.js"), [
  ['"user-agent": "Zaiq/0.1"', '"user-agent": "PhantomZaiq/0.4"'],
]);
patchFile(path.join(EL, "services", "listManager.js"), [
  ['"# Zaiq: автоматически добавленные домены (файл ведёт сетевой движок)\\n"', '"# PhantomZaiq: автоматически добавленные домены (файл ведёт сетевой движок)\\n"'],
  ['`# Zaiq: пользовательский список «${definition.title}»\\n`', '`# PhantomZaiq: пользовательский список «${definition.title}»\\n`'],
]);
patchFile(path.join(EL, "services", "processManager.js"), [
  ['Проверьте установку Zaiq.', 'Проверьте установку PhantomZaiq.'],
  ['или переустановите Zaiq.', 'или переустановите PhantomZaiq.'],
  ['Перезапустите Zaiq от имени администратора.', 'Перезапустите PhantomZaiq от имени администратора.'],
]);

// --- license.txt: сохраняем оригинальную лицензию, добавляем шапку форка ---
const licPath = path.join(FORK, "resources", "assets", "license.txt");
let license = readFileSync(licPath, "utf8");
if (!license.startsWith("PhantomZaiq — форк")) {
  const header = [
    "PhantomZaiq — форк приложения Zaiq",
    "",
    "Разработчик форка: JarzyUndead (https://github.com/JarzyUndead)",
    "Проект создан на базе оригинального Zaiq: автор — Andrey Morozov (andmz), Telegram-канал Zaiq: https://t.me/+Jg22yTt0EhwyMjli",
    "Оригинальная лицензия Zaiq сохранена ниже без изменений.",
    "",
    "======================================================================",
    "",
  ].join("\n");
  license = `${header}${license.replace(/^\uFEFF/, "")}`;
  writeFileSync(licPath, license, "utf8");
}

// --- список авто-хостов ---
const autoList = path.join(FORK, "resources", "runtime", "lists", "list-auto.txt");
let autoText = readFileSync(autoList, "utf8");
autoText = autoText.replace(/^# Zaiq:/m, "# PhantomZaiq:");
writeFileSync(autoList, autoText, "utf8");

// --- settingsStore версия/бренд не трогаем, тут только проверка ---
console.log("electron rebranded");
