# PhantomZaiq — техническая документация

Документ описывает архитектуру PhantomZaiq 3.0.0 (форк Zaiq для Windows 10/11 x64).

## Обзор

PhantomZaiq состоит из четырёх основных частей:

1. **Electron-приложение** (`app-extracted/`) — главный процесс (`main.js`), `preload.js` с мостом `window.zaiqAPI`, сервисы в `dist/electron/electron/services/` и собранный рендерер (`dist/renderer/`).
2. **Исходники интерфейса** (`ui/`) — React + TypeScript + Vite. Сборка кладётся в `app-extracted/dist/renderer/v2/` (в git не хранится, собирается скриптом `scripts/build.ps1`).
3. **Ресурсы и движок** (`resources/`) — конфигурация (`config/presets.json`, `config/targets.json`), списки (`runtime/lists/`), Lua-скрипты и бинарники движка (`runtime/bin/`), встроенный Telegram-прокси (`tgws/`), иконки и лицензия (`assets/`).
4. **Установщик и вспомогательные скрипты** (`installer/`, `scripts/`, `router/`).

Оригинальный Zaiq и его лицензия сохранены: `resources/assets/license.txt`, `NOTICE.md`. Автор форка — JarzyUndead, автор оригинала — Andrey Morozov (andmz).

## Electron: главный процесс и сервисы

`main.js` при старте:

- определяет `projectRoot` (`resources` в упакованном приложении, корень проекта в разработке) и `portable` (наличие `resources/portable.flag`);
- загружает настройки (`SettingsStore`), профили (`ProfileStore`), историю (`HealthHistory`), менеджер роутера (`RouterManager`);
- создаёт сервисы: `ProcessManager`, `ListManager`, `HealthCheck`, `SnapshotManager`, `AutoReaction`, `AutoBypass`, `TgWsProxyManager`, `StrategyTester`, `desktop.*`, `workspace.*`;
- регистрирует IPC-каналы (`ipcChannels.js`), трей, глобальные горячие клавиши и окно (или запускается только в трей, если так выбрано в параметрах);
- запускает `AutoBypass`, автозапуск Telegram-прокси и движка (если включены), следит за завершением процесса и корректно останавливает движок/прокси.

| Сервис | Назначение |
| --- | --- |
| `processManager.js` | Запуск/остановка `zaiq-engine.exe` или `zaiq-engine-stealth.exe`, абсолютизация `runtime/...` путей, проверка файлов списков, сбор логов (до 2000 записей / 1 048 576 символов, сообщение до 8192 символов), остановка служб `WinDivert` и `NetFltr01`, аварийная очистка |
| `profileStore.js` | 25 встроенных профилей из `presets.json` + пользовательские копии; сборка аргументов движка (`globalArgs` → шаблоны `i`/`h` → профили через `--new`); импорт/экспорт копий |
| `autoBypass.js` | Автоподбор стратегий по `list-auto.txt` (см. ниже) |
| `autoReaction.js` | Таймер проверки целей и действие при сбоях (`notify`, `restart`, `restart-and-notify`); пауза при VPN/обрывах/игре |
| `healthCheck.js` | HTTPS-пробы (GET, редиректы вручную, `AbortSignal.timeout`) и ping для целей из `targets.json`; `checkSite(host)` для произвольных доменов |
| `healthHistory.js` | История проверок (до 4320 точек, компактное JSON без отступов); `list("dashboard")` — последние 72 точки, `list("network")` — сводки за 1/7/30 дней, `list("ranking")` — рейтинг профилей |
| `connectivity.js` | Определение адаптера AmneziaVPN, состояние `ConnectionState` (до 40 событий, пауза на 60 с после отключения), `tcpReachable`, `checkSites` (Instagram + 2 контрольных сайта, стадия `tcp`) |
| `outages.js` | Наблюдение за `example.com` и `www.microsoft.com` (интервалы 0/30/60/300 с), журнал обрывов до 100 событий, сравнение IPv4/IPv6, экспорт JSON |
| `desktop.js`, `maintenance.js`, `trayIdle.js` | Параметры интерфейса (`desktop-v2.json`), монитор `PzMonitor.exe`, мини-режим, расписание, список игр, автовыгрузка окна в трей, восстановление `.bak`/`.previous` |
| `workspace.js` | Проверка последнего релиза на GitHub (таймаут 9 с), диагностический отчёт без секретов, выгрузка окна (`workspace:release`) |
| `routerManager.js` | SSH-подключение к роутеру (`ssh2`), TOFU-проверка ключа, DPAPI-шифрование пароля, автоопределение роутера |
| `tgwsProxyManager.js` | Запуск `TgWsProxy.exe --portable` с локальным конфигом, контроль порта/процесса, ссылка `tg://proxy` |
| `strategyTester.js` | Последовательный тест профилей с возвратом исходного состояния |
| `snapshotManager.js` | Снимки `core/settings.json`, `core/profiles.json`, `config/presets.json`, `config/targets.json`, списков; ежедневная автокопия |
| `settingsStore.js` | Валидация и последовательная атомарная запись `settings.json`, резервная копия `.last-good` |

`preload.js` предоставляет `window.zaiqAPI` и внедряет плавающую панель быстрых действий в Shadow DOM (`#zaiq-router-widget`, `right: 372px; bottom: 16px; z-index: 70`, левее колонки уведомлений шириной 340 px): круглая кнопка `#zw-fab` раскрывает панель `#zw-panel` со строками Telegram-прокси, роутера и драйвера. WARP-генератор удалён и в коде отсутствует.

## Движок и профили

- Движок: zapret2 **v1.0.9** (`winws2.exe`, переименован в `zaiq-engine.exe`) + WinDivert 2.2.2. Требует прав администратора (манифест `requireAdministrator`).
- `resources/config/presets.json` — 25 пресетов. Базовый `auto` («Авто-обход (сайты и игры)») включает профили:
  - `Auto QUIC` / `Auto TLS` — домены из `list-main.txt`, `list-main-user.txt`, `list-popular.txt` и авто-списка `list-auto.txt` (`--hostlist-auto`, пороги детектора 2 неудачные попытки за 120 с, 2 TCP-ретрансмиссии, 4 UDP-пакета без ответа);
  - `Auto TLS (без SNI)` / `Auto QUIC (без SNI)` — fallback для TLS/QUIC без имени домена;
  - `Youtube`, `Discord Voice`, `Discord Media`, `GameFilter TCP`, `GameFilter UDP`, `Anti-Cheat (без вмешательства)`;
  - общие аргументы: перехват `--wf-tcp/udp-in/out=1-65535`, `--applist=anticheat:...` (EAC, BattlEye, Vanguard, FACEIT, ESEA, PunkBuster, GameGuard, XignCode3, EA AntiCheat, Denuvo, Ricochet, mhyprot, SGuard и др.), `--lua-init` для `blobs.lua`, `net-lib.lua`, `net-antidpi.lua`.
- Шаблоны `i` (исключения подсетей `ipset-exclude*.txt`) и `h` (исключения доменов `list-exclude*.txt`, импорт `i`) подключаются блоками с `--new`; `ProcessManager.buildArgs` заменяет относительные пути `runtime/...` на абсолютные (cwd движка — `runtime/bin`).
- **GameFilter**: только известные процессы (`--filter-app-status=known`), только `unknown`-payload, первые 4–6 пакетов. UDP использует `fake:blob=ACTIVE_GAME:repeats=8:badsum` (неверная контрольная сумма — сервер отбрасывает пакет), TCP — `tcp_ts=-600000`. Профиль `Anti-Cheat (без вмешательства)` стоит перед игровыми правилами и исключает трафик процессов анти-читов из десинка.
- **`list-popular.txt`** (read-only) содержит Telegram, X/Twitter и Instagram/Facebook (Meta): `instagram.com`, `cdninstagram.com`, `facebook.com`, `fbcdn.net` и др. Домены обрабатываются сразу, включая поддомены.
- **`list-auto.txt`** ведётся движком; `ListManager.ensureUserFiles()` создаёт файл с заголовком, если его нет, и не затирает выученные домены.
- **Скрытый драйвер**: `scripts/build-stealth-driver.py` собирает из оригинальных `WinDivert.dll`, `WinDivert64.sys` и `zaiq-engine.exe` комплект `NetFltr01.dll` (переименованы служба, драйвер, mutex, EventLog, 30 экспортов), `NetFltr0164.sys` (байт-в-байт копия подписанного `WinDivert64.sys`) и `zaiq-engine-stealth.exe` (импорт `NetFltr01.dll` и `NetFltr01Open/Close/RecvEx/Send`). Настройка `stealthDriver` (bool, по умолчанию `false`) переключается кнопкой «Драйвер» в панели быстрых действий; `ProcessManager` выбирает нужный exe, останавливает обе службы (`WinDivert`, `NetFltr01`) и ищет зависшие процессы обоих движков. Единственное оставшееся имя `WinDivert` — путь устройства `\\.\WinDivert`, который создаёт подписанный драйвер.

## Автоподбор стратегий (`AutoBypass`)

`AutoBypass` опрашивает `runtime/lists/list-auto.txt` каждые 2 секунды.

1. **Обнаружение доменов.** При первом тике набор известных доменов инициализируется текущим содержимым файла; новые строки попадают в очередь с записью в журнал.
2. **Перепроверка при запуске движка (3.0.0).** При переходе движка из «не запущен» в «запущен» в очередь добавляются выученные домены, для которых:
   - нет записи в `core/auto-bypass.json` (например, `www.instagram.com`);
   - запись `failed: true` старше 6 часов;
   - запись `unreachable: true` старше 30 минут.
   
   Успешные домены повторно не проверяются. Пока движок выключен, очередь ждёт его запуска.
3. **Проверка домена.** Для каждого хоста: задержка 1,5 с → проверка состояния движка → HTTPS-проба (`checkSite`, 4,5 с).
   - `ok` → сохраняется исход `{profileId, profileName, at, tuned: false}`.
   - DNS-ошибка → хост пропускается.
   - **TCP-проверка (3.0.0):** `tcpReachable(host, 443, 2500)` разрешает все IP домена через системный DNS и пробует TCP-соединение с каждым. Если ни один IP не принимает соединение (и DNS не вернул ошибку), перебор стратегий не запускается, в журнал пишется предупреждение с IP-адресами и пояснением (блокировка по IP или проблема DNS), а в `auto-bypass.json` сохраняется `{unreachable: true}`.
   - Если запущена игра или запись трансляции (список процессов `GAMING_OR_STREAMING_PROCESSES`), перебор откладывается на 5 минут (`deferRetryMs`).
   - Повторный перебор хоста — не чаще раза в 10 минут (`cooldownMs`); лимит 12 автоподборов за сессию.
4. **Перебор кандидатов.** Порядок `CANDIDATE_ORDER`: `auto`, `origin`, `nimbus`, `cascade`, `lab`, `stealth`, `stealth-2`, `stealth-4`, `stealth-3`, `lite-prime`, `lite-2`, `vector`, `lite`, `nova`, `helix`, `flux`, `drift`. За один подбор берётся до 8 встроенных профилей, кроме текущего. Движок последовательно перезапускается с кандидатом (пауза 1,8 с) и проверяет хост. Найденный профиль сохраняется как активный (`settings.presetId`) и фиксируется `{tuned: true}`; если ничего не подошло — возвращается исходный профиль и пишется `{failed: true}`.
5. **Пауза.** Перебор и фоновые проверки не выполняются, если `paused()`: активен адаптер AmneziaVPN (или прошло меньше 60 с после отключения), наблюдение за соединением зафиксировало недоступность обоих контрольных сайтов, включён режим «Играю» или автоматически обнаружена игра.

Исходы хранятся в `resources/core/auto-bypass.json` (атомарная запись через `.tmp` и `rename`).

## Сеть и диагностика

- **Цели проверки** (`resources/config/targets.json`): 16 целей — Discord (4), YouTube (4), Google (2), Cloudflare (2), публичные DNS 1.1.1.1/1.0.0.1/8.8.8.8/8.8.4.4 (ping). Проверка «Проверить всё» на главной не включает Instagram.
- **Обрывы связи и Instagram** (`services/connectivity.js`, `ui/src/ConnectionCheck.tsx`): по нажатию выполняются 5 серий HTTPS-проверок `www.instagram.com`, `example.com`, `www.microsoft.com` с паузой 15 с; серия останавливается при скрытии окна, уходе со страницы или игровом режиме. Результат содержит `stage`:
  - `http` — получен HTTP-ответ (включая 3xx/4xx/5xx);
  - `dns` — ошибка разрешения имени;
  - `timeout` — тайм-аут HTTPS-запроса (6 с);
  - `tls` — ошибка TLS;
  - `failed` — прочая ошибка;
  - **`tcp` (3.0.0)** — HTTPS-запрос не прошёл, а TCP-соединение ни с одним IP домена не устанавливается; в результат добавляется `ip` (первый открытый или первый разрешённый адрес). В интерфейсе выводится «IP недоступен», а в пояснении — адрес и рекомендация включить VPN или сменить DNS.
  
  `checkSites(health, options)` принимает необязательный `options.tcpReachable` для тестов.
- **Состояние AmneziaVPN** (`ConnectionState`): определение по имени интерфейса (`amnezia`, `amneziavpn`, `amneziawg`, `amnezia0` и т. п.) с не-internal адресом; опрос каждые 5 с; хранятся только факт наличия и до 40 событий (без адресов). При активном адаптере и 60 с после отключения `vpnPaused = true`; опция `vpnPause` в параметрах (по умолчанию включена).
- **Контроль соединения** (`services/outages.js`): по умолчанию выключен. При включении каждые 30/60/300 с делает два HTTPS HEAD-запроса (`example.com`, `www.microsoft.com`, тайм-аут 6 с). Событие обрыва начинается после двух подряд неудачных проверок; любой HTTP-ответ завершает событие. В `outages.json` хранятся до 100 завершённых событий; экспорт JSON включает время, состояние наблюдения, историю, результат сравнения IPv4/IPv6 и MTU.
- **IPv4 / IPv6**: отдельные HTTPS-запросы к `example.com` и `www.microsoft.com` с `family: 4|6`; MTU берётся из настроек активных IPv4-адаптеров (`PzMonitor.exe`).
- **Монитор `PzMonitor.exe`** (`scripts/Monitor.cs`, сборка `csc.exe` .NET Framework 4.x): построчный обмен через stdio — `traffic` (суммарные и по-адаптерные счётчики, имена в base64, MTU), `ping` (1.1.1.1, 2 с), `games:<список>` (проверка процессов). Завершается через 18 с простоя; перед запуском сверяется SHA-256 с `integrity.json`.
- **Скорость/пинг/джиттер**: `desktop.js` рассчитывает скорость по дельтам счётчиков (масштаб 8 бит/с в Мбит/с), джиттер — средняя абсолютная разница соседних ответов с ответом, пропуски разрывают пару.

## Интерфейс (`ui/`)

- Точка входа — `ui/src/main.tsx`; Vite собирает `app.js` и чанки в `app-extracted/dist/renderer/v2/`. `vite.config.mjs` извлекает из классического бандла `assets/index-DwsBoaAj.js` общие компоненты (`pz-legacy`: уведомления, провайдер движка, команды, приветствие, историю, интеграции, заголовок). Классический интерфейс доступен по `?classic` и используется как запасной при ошибке загрузки модуля (`start.js`) или рендера (`Recovery`).
- Разделы (`Ctrl+1…6`): Главная, Профили, Списки, Система (вкладки: Диагностика, Настройки, Помощь, О приложении), Сеть, Параметры. Тяжёлые разделы загружаются лениво (`React.lazy`).
- **Параметры** (`ui/src/Preferences.tsx`): внешний вид (7 палитр Phantom/Ocean/Matrix/Crimson/AMOLED/Arctic/Sakura, акцент, прозрачность, компактность, энергосбережение, язык RU/EN, масштаб, «Как в Windows»), трей и окно (`startInTray`, `softwareRendering`, `idleMinutes`, выгрузка окна), игры и расписание (`games`, `startAt`, `stopAt`), контроль соединения (`watchSeconds`), AmneziaVPN (`vpnPause`), данные и восстановление (снимки, `.previous`, «Проверить файлы»), обновления (GitHub + снимок перед переходом), проверка SHA-256 скачанного файла.
- **Главная** (`Dashboard.tsx`, `HomeEditor.tsx`): кнопка питания, выбор профиля, статистика истории, сервисы, интеграции; настройка порядка/видимости блоков, локальная обложка (WebP в `desktop-v2.json`, до ~180 КБ), свечение 0–100%, анимации появления. Параметры интерфейса нормализуются в `desktop.js` (`normalize`).
- **Центр управления** (`Ctrl+,`, кнопка «Центр»): уведомления за сеанс, темы, масштаб, быстрые действия, рейтинг профилей, экспорт отчёта.
- **Командная палитра** (`Ctrl+K`), мини-режим (`Ctrl+M`, окно 360×90 поверх остальных), уведомления (до 50 записей в памяти окна, тосты в контейнере 340 px).
- **Локализация**: `t(русскаяСтрока, английскаяСтрока)` в `language.ts`; выбор языка сохраняется в `localStorage` и применяется после перезагрузки окна. Английский — бета.
- **Уведомление о новом в 3.0**: баннер на главной (`pz.seen30`) с описанием изменений 3.0.0.

## Данные и надёжность

| Файл | Расположение | Примечание |
| --- | --- | --- |
| `settings.json`, `settings.json.last-good` | `resources/core/` | Настройки движка; запись через `.tmp` + `rename`, резервная копия предыдущего состояния |
| `profiles.json` | `resources/core/` | Пользовательские профили |
| `auto-bypass.json` | `resources/core/` | Исходы автоподбора (`solved`, `tuned`, `failed`, `unreachable`) |
| `history.json` | `resources/core/` | История проверок (до 4320 точек) |
| `snapshots/<id>/` | `resources/core/` | Снимки настроек/профилей/списков; ежедневная автокопия |
| `router.json` | `resources/core/` | Настройки роутера, пароль — DPAPI (`safeStorage`), отпечаток SSH-ключа |
| `tgws.json`, `tgws/TgWsProxy_data/` | `resources/` | Настройки и portable-конфиг TgWsProxy |
| `desktop-v2.json`, `.bak`, `.previous`, `outages.json` | Electron userData (`%APPDATA%\PhantomZaiq`) | В Portable — `resources/portable-data/` |
| `list-*.txt` | `resources/runtime/lists/` | Пользовательские списки сохраняются установщиком |

- `maintenance.loadPrefs` при повреждении `desktop-v2.json` сохраняет его как `.damaged` и восстанавливает из `.bak`; при отсутствии пригодной копии — значения по умолчанию.
- `integrity.json` (создаётся `scripts/integrity.js`) содержит SHA-256 `package.json`, файлов `dist/**` и `assets/PzMonitor.exe`; `workspace.verify` и проверка монитора используют его.
- `scripts/portable_update.py` проверяет SHA-256 ZIP, структуру, отсутствие выхода за пределы каталога, блокировку сеанса (`session-v2`), распаковывает во временную папку, переносит пользовательские данные (`core/profiles.json`, пользовательские списки, `portable-data/*`, `tgws/TgWsProxy_data/config.json`), поддерживает `--check` (пробный прогон) и `--update` с откатом.
- Установщик NSIS при обновлении останавливает `PhantomZaiq.exe`, оба движка, `TgWsProxy.exe`, службы `WinDivert*` и `NetFltr01`, переименовывает занятые драйверы с удалением после перезагрузки, сохраняет пользовательские файлы из `stage\user` (перезаписываются только если файлов ещё нет).

## Сборка, тесты и релиз

Требования: Windows x64, Node.js 24+, npm, Python 3.12+ (Pillow), NSIS 3.11, .NET Framework 4.x (`csc.exe`), папка готовой Electron-среды (установленный PhantomZaiq/Zaiq) для упаковки установщика.

```powershell
# зависимости
cd app-extracted; npm install --omit=dev --ignore-scripts --no-audit --no-fund; cd ..
cd ui; npm ci; npx playwright install chromium --only-shell; cd ..

# сборка: UI -> PzMonitor.exe -> integrity.json -> node --check -> selftest -> app.asar
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -NoDeploy

# тесты интерфейса
npm --prefix ui test

# -Release: плюс Playwright и build-installer.ps1 (NSIS + Portable ZIP + .sha256)
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -Release -InstalledDir "<Electron-среда>"

# проверка релиза
python scripts\check-release.py
cd scripts; python -B test_portable_update.py; cd ..
```

- `build.ps1` без флагов разворачивает собранное в `-InstalledDir` (по умолчанию `%USERPROFILE%\Desktop\Zaiq`) и пытается обновить `Program Files\PhantomZaiq` (при занятых файлах предупреждает).
- `build-installer.ps1` параметры: `-SourceInstallDir`, `-Makensis`, `-CertificateThumbprint` (подпись через `Set-AuthenticodeSignature`, без сертификата пропускается). Сначала собирается установщик из чистого staging, затем Portable-архив с `portable.flag` и перенесёнными `core/` и пользовательскими списками.
- `ui/version.mjs` обновляет версию ресурсов `PhantomZaiq.exe` через `rcedit`; версия берётся из `app-extracted/package.json` и должна совпадать с `ui/package.json`.
- **CI** (`.github/workflows/windows.yml`): на `push`/`pull_request` — `windows-latest`, Node 24, `npm install --omit=dev` в `app-extracted`, `scripts/build.ps1 -NoDeploy`, установка Chromium и `npm test` в `ui`, выгрузка `build/app.asar` и `PzMonitor.exe`. Ручной запуск (`workflow_dispatch`, `installer=true`) — job `installer` на self-hosted runner `phantomzaiq-build` с окружением `windows-release` и переменной `PZ_RUNTIME`.
- **Тесты**: `scripts/selftest.js` (пресеты, списки, скрытый драйвер, `AutoBypass` включая перепроверку/недоступный IP/ожидание движка, TgWsProxy, роутер, preload/main, ребрендинг, версии, вызов `workspace-test.js`), `scripts/workspace-test.js` (desktop/prefs/outages/connectivity/история/профили/снимки/DPAPI), `ui/tests/app.spec.js` (13 сценариев Playwright с мок-API), `test_portable_update.py` (6 тестов, включая 2.9.0 → 3.0.0 → 2.9.0), `check-release.py`.
- **Артефакты релиза**: `dist/PhantomZaiq-Setup-<version>.exe`, `PhantomZaiq-Portable-<version>.zip` и `.sha256` для каждого. Каталоги `dist/`, `build/`, `backup-original/`, `installer/stage/`, `node_modules/`, `ui/test-results/`, `app-extracted/dist/renderer/v2/`, `integrity.json`, `resources/assets/PzMonitor.exe` и пользовательские данные исключены из git (`.gitignore`).

## Безопасность и ограничения

- Движок и приложение требуют прав администратора (драйвер WinDivert). Установщик и файлы не подписаны; SHA-256 публикуется рядом с релизом.
- Пароль роутера хранится только в зашифрованном виде (Windows DPAPI через `safeStorage`); в UI и логах не показывается. Поддерживается SSH-ключ и TOFU-проверка отпечатка.
- Диагностические отчёты не включают пароли, ключи, адреса интерфейсов и тексты сообщений; перед публикацией отчёта его содержимое стоит проверить.
- Обход DPI не помогает при блокировке по IP-адресу или недоступности сервера: проверка TCP:443 и стадия `tcp` в диагностике Instagram показывают этот случай явно.
- Полностью скрыть драйвер WinDivert от ядровых анти-читов невозможно; скрытый режим меняет только имена службы/файла/DLL/экспортов. Для игр с ядровыми анти-читами используйте отдельный шлюз/роутер.
- Авто-детектор работает для протоколов с видимым именем домена (TLS SNI, HTTP Host, QUIC SNI); для «слепого» трафика остаются fallback-профили без SNI и `GameFilter`.

## Лицензия и авторы

- **JarzyUndead** — разработчик форка PhantomZaiq (https://github.com/JarzyUndead).
- **Andrey Morozov (andmz)** — автор оригинального Zaiq (https://github.com/zaibat228, https://t.me/+Jg22yTt0EhwyMjli).
- Оригинальная лицензия Zaiq — `resources/assets/license.txt`; сторонние компоненты — `NOTICE.md` (TgWsProxy — MIT, zapret2, WinDivert, Electron, React, ssh2 и др.).
