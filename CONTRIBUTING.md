# Contributing to PhantomZaiq

Спасибо за интерес к проекту!

## Как помочь

1. Сообщайте об ошибках через Issue-шаблон **Bug report** — приложите версию, версию Windows и (если возможно) отчёт из **Система → Диагностика** или **Параметры → Данные и восстановление → Экспорт**.
2. Предлагайте идеи через **Feature request**.
3. Присылайте Pull Request с исправлениями и улучшениями.

## Разработка

Требования: Windows 10/11 x64, Node.js 24+ и npm, Python 3.12+ (для установщика и Portable-тестов), NSIS 3.11, .NET Framework 4.x (`csc.exe`) и папка с готовой Electron-средой (установленный PhantomZaiq/Zaiq) для сборки установщика.

```powershell
# зависимости
cd app-extracted
npm install --omit=dev --ignore-scripts --no-audit --no-fund
cd ..\ui
npm ci
npx playwright install chromium --only-shell
cd ..

# синтаксис, selftest, PzMonitor.exe, integrity.json, app.asar (без развёртывания)
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -NoDeploy

# тесты интерфейса (Playwright)
npm --prefix ui test

# установщик и Portable (+ повторный прогон Playwright)
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -Release -InstalledDir "C:\путь\к\Electron-среде"

# проверка релиза и Portable-обновления
python scripts\check-release.py
cd scripts; python -B test_portable_update.py; cd ..
```

Перед PR убедитесь, что:

- `node scripts/selftest.js` и `node scripts/workspace-test.js` проходят;
- `npm --prefix ui test` — все сценарии Playwright зелёные;
- `python scripts/check-release.py` проходит после сборки релиза;
- не удалены упоминания авторов (JarzyUndead, оригинальный Zaiq — Andrey Morozov / andmz) и оригинальная лицензия (`resources/assets/license.txt`, `NOTICE.md`);
- секреты, пароли, токены и личные данные не попали в коммит;
- тяжёлые артефакты (`dist/`, `build/`, `node_modules/`, `backup-original/`, `installer/stage/`, `app-extracted/dist/renderer/v2/`, `integrity.json`, `resources/assets/PzMonitor.exe`) не добавлены в git.

Подробное устройство проекта и описание сервисов — в [`docs/TECHNICAL.md`](docs/TECHNICAL.md).

## Лицензия

Отправляя изменения, вы соглашаетесь с условиями оригинальной лицензии Zaiq (`resources/assets/license.txt`) и лицензиями сторонних компонентов (`NOTICE.md`).
