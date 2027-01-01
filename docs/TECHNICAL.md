# PhantomZaiq — техническая документация

Документ описывает архитектуру PhantomZaiq для Windows 10/11 x64.

## Изменения 3.1.9

- **Классификация сбоев (`healthCheck.js`).** `probeHttps`/`ping`/`checkSite` дополнительно возвращают `failureType` (`dns`, `tcp`, `tls`, `timeout`, `network`, `policy`, `http`, `captive`), `ttfbMs` и `httpStatus`. Политики 401/403/407/429/451 относятся к `policy`, 511 — к `captive`, 5xx и прочие 4xx — к `http`; успешный ответ имеет `failureType: null`. Экспортированы `classifyFailure`, `classifyHttpStatus`, `failure`. Поля `status` (`ok`/`fail`/`timeout`) и прежние поля сохранены.
- **Защита от ложных срабатываний (`autoBypass.js`).** `observeReport` не запускает перебор при сбое контрольных сайтов (Google/Cloudflare), captive portal, массовых сбоях/общей аварии, ошибках 5xx и в окне `settleMs` после запуска движка. Типизированный одиночный сбой (включая `policy`) сначала перепроверяется свежей пробой; подтверждение — второй сбой в окне `failureConfirmWindowMs` (15 мин) или подтверждённая деградация `latencyMs`/`ttfbMs` относительно baseline сервиса (2 замера выше `max(1500 мс, baseline × 2.5)`). Старые отчёты без `failureType` сохраняют мгновенное подтверждение для совместимости. Собственные пробы `AutoBypass` не попадают в отчёты и историю. Отсрочки при голосе Discord, игре/стриме и паузе VPN/сети пишутся в журнал с причиной и временем следующей попытки. Закреплённые правила (`discord`, `youtube`, затем `googlevideo`) и лимиты (10 правил, 6 подборов/час, 10 минут cooldown) не изменены.
- **Жизненный цикл правил (`core/auto-bypass.json`).** Файл получил `schemaVersion: 2`; каждая запись правила содержит `schemaVersion`, `profileId`, `at`, `updatedAt`, `lastVerifiedAt`, `successStreak`, `failureStreak`, `baselineProfileId`, `source` (`report`/`history`/`learned`), `category`, `scope`, `reason`, `attempts`, при необходимости `hosts`, `baselineRate`, `evidence`, `previousRule` и маркер `rolledBackFrom/rolledBackAt/rollbackReason`. Старые записи `{profileId, at}` читаются и мигрируют без потери правил; запись атомарная (`.tmp` + `rename`), прежние `version`, `outcomes`, `services`, `lastSolvedProfileId` сохранены. После сохранения правила `observeReport` ведёт серии успехов/сбоев: два подряд неудачных полных отчёта по сервису при живых контрольных сайтах либо успешность ниже исходной (`baselineRate − 0.25` при ≥6 наблюдениях) запускают откат к предыдущему/базовому правилу, перезапуск «Авто», проверку восстановления и запись `rollbacks`; в журнале — «правило возвращено после деградации». Повторный подбор после отката ограничен cooldown (`rollbackCooldownMs × номер`, максимум 3 попытки за 24 ч). Истечение 7 дней, перезапуск движка, смена `disabledCategories` и смена сети вызывают перепроверку/очистку правил; `resetRules(scope?)` сбрасывает правило или все правила, применяет базовые и сохраняет состояние. `activeRules()` возвращает пустую карту при выключенном `autoTuneRules`.
- **Атомарность применения (`autoBypass.js`, `processManager.js`).** `tuneRules` ловит отказ запуска кандидата/движка, восстанавливает прежние правила через `restoreRules`, проверяет `state === "running"`; ошибка восстановления сохраняется в `lastRestoreError` и показывается в диагностике, а не только в журнале. `setHoldCleanup(false)` и `tuning = false` выполняются в `finally`; отмена по `revision` сохранена. На каждый перезапуск движок получает полный набор активных правил (изменения не применяются частично). Перед запуском движка останавливаются обе службы драйвера; при ошибке запуска очистка повторяется. `driver` в снимке `ProcessManager` содержит `services` и `conflicts` (`both_drivers_running`, `foreign_driver_running`, `windivert_while_stealth`, `stealth_while_original`); `workspace.diagnostics` экспортирует только агрегаты `driverServices/driverConflicts/stealthActive/vpnPaused/networkPaused/adapters` без доменов, логов и секретов. Чужие процессы не завершаются.
- **DNS-обход и самовосстановление (`dohResolver.js`, `dnsBypass.js`).** DoH-резолвер проверяет IP не только TCP:443, но и TLS-сертификат для запрашиваемого имени через HTTPS `HEAD` на фиксированный IP (`servername` + `rejectUnauthorized`), перебирает адреса и провайдеров в порядке AdGuard → Cloudflare → Google; кэш имён учитывает TTL DNS (15 с–1 ч), production-ключ проверки — `hostname|ip`, есть `resetDohCache()`. `DnsBypass.revalidateDynamic()` периодически (а также при смене сети) перепроверяет динамические домены (≤300), удаляет протухшие/недоступные из `core/dns-bypass-dynamic.json`, hosts/NRPT и пишет журнал; `applyNow` не закрепляет прежний IP, если DoH не вернул адресов. При ошибке очистки hosts флаг `hostsNeedsCleanup` сохраняется до следующей остановки/старта; изменяются только собственный блок hosts `# >>> Zaiq DNS bypass (DoH) >>>` и правила NRPT с Comment `Zaiq DNS bypass`. Поддержка IPv6/AAAA в hosts/NRPT **не добавлена** (используются только IPv4 A-записи; IPv6-трафик и системный DNS не ломаются) — это осознанное ограничение.
- **Авто и сервисы (`adaptiveRules.js`, `config/service-domains.json`, `config/targets.json`).** Выученные хосты без категории группируются по registrable domain (eTLD+1, компактная таблица двухуровневых суффиксов вроде `co.uk`, `com.au`, `co.jp`): `www.foo.com` и `cdn.foo.com` занимают один слот `site:foo.com`. В `list-pz-site-N-active.txt` записываются конкретные хосты (`^www.foo.com`, `^cdn.foo.com`), имя слота фиксированное; особые scope `youtube`/`googlevideo` сохранены. `rankedFor` учитывает затухание по времени (7 дней), сглаживание малой выборки, задержку, стабильность и tie-break по длительности/числу наблюдений. `vertex` и `stealth-4` по-прежнему исключены из `compatible` (глобальный IP-кэш и конфликт `zero4`), причина закреплена комментарием и тестом. В `service-domains.json`/`targets.json` добавлены AI, Netflix, Spotify, Prime Video, Disney+, Proton, Microsoft, iCloud, PlayStation, Xbox, Nintendo: теперь **45 категорий и 82 цели**; `disabledCategories` единообразно фильтрует цели, правила «Авто», DNS-обход, активные списки, HealthCheck и StrategyTester. Автоподбор UDP/QUIC не выполняется: HTTPS-проверка не измеряет UDP, голос/медиа Discord закреплены за Nimbus/Stealth III, в диагностике выводится рекомендация.
- **Диагностика и настройки.** IPC `auto-rules:state/check/reset`, API `window.zaiqAPI.autoRules` (`list/checkNow/reset`). В «Система → Диагностика → Правила HTTPS в „Авто“» выводятся сервис/scope, пресет, источник, причина и время применения, последняя проверка, серии успехов/сбоев, признак отката, кнопки «Проверить сейчас», «Сбросить правило» и «Сбросить все правила „Авто“» с подтверждением. В настройках добавлен переключатель «Автоподбор правил „Авто“» (`autoTuneRules`, по умолчанию `true`); при выключении активны только базовые правила, запущенный «Авто» перезапускается. `settingsStore`, `parseSettingsPatch`, IPC, preload и UI обновлены согласованно.
- **Смена сети (P2).** `dohResolver.networkFingerprint()` (адреса активных интерфейсов и DNS-серверы) опрашивается `AutoBypass.poll` не чаще раза в 30 с; при изменении сбрасывается кэш DoH, вызывается `dnsBypass.revalidateDynamic()` и проверка активных правил без полного теста профилей. Раздельные результаты IPv4/IPv6 в диагностике не добавлялись.
- **Тесты.** `scripts/regression.test.js` дополнен детерминированными тестами классификации ошибок, защиты от ложных срабатываний, отсрочек голоса/игры, отката после деградации, миграции старого `auto-bypass.json`, `resetRules`, TLS-проверки DoH и fallback IP, очистки динамического DNS и повтора очистки hosts, группировки eTLD+1, `rankedFor`, переключателя автоподбора, смены сети, экспорта диагностики; все совместимые пресеты с новыми сервисами и site-правилами проверяются через `--dry-run` движка (`zaiq-engine.exe`). Количество целей в тесте полной проверки обновлено с 63 на 82.

## Изменения 3.1.8

- `services/voice.js` (`protectVoice`) вызывается в `ProcessManager.buildArgs` после `filterDisabledStrategyBlocks`. Если у профиля есть `--wf-udp-*` и нет собственного `--wf-raw-filter=`/`--wf-raw=`, в начало аргументов добавляется `--wf-raw-filter=(not udp or ... or ...)`: из очереди WinDivert исключаются UDP-пакеты к удалённым портам 19294–19344 и 50000–65535 с длиной полезной нагрузки 8–9 байт либо с первым байтом 128–191 (RTP/RTCP версии 2). Направление учитывается по `DstPort` для исходящих и `SrcPort` для входящих; диапазоны исходных `--wf-udp-*` не расширяются. В блоке `Discord Voice` перед первым `--payload=` при отсутствии `--out-range=` добавляется `--out-range=-n4` (дополнительные отправки только для первых четырёх исходящих пакетов); у `lab` явные диапазоны сохраняются. Проверка — `scripts/test_voice_filter.py` (600 проверок, 2 варианта фильтра для 25 профилей, `WinDivertHelperCompileFilter`/`WinDivertHelperEvalFilter`, драйвер не запускается).
- `Monitor.cs` обрабатывает команду `discord-udp`: читает UDP-таблицы IPv4/IPv6 через `GetExtendedUdpTable` и проверяет владение сокетом процессами `Discord`, `DiscordPTB`, `DiscordCanary`, `DiscordDevelopment`, `Vesktop`; наружу возвращается только `1`/`0`, без адресов, портов и PID. `desktop.js` предоставляет `services.discordUdp`, `main.js` передаёт его в `AutoBypass` и `AutoReaction`. `AutoBypass` вызывает проверку перед изменением правил и перебором профиля (`deferForVoice`) и откладывает повтор; `AutoReaction` пропускает автоматический перезапуск движка, если сокет открыт, и после ожидания повторно сверяет `revision` и паузу. Ручное управление не ограничивается. [Описание выпуска](RELEASE_NOTES_v3.1.8.md).

## Изменения 3.1.7

- `bootstrap` загружает историю и удаляет оставшиеся после аварии записи DNS параллельно с созданием интерфейса. Запуск движка и проверка сервисов дожидаются завершения этих операций. `process.status()` сразу возвращает состояние процесса и сведения о файлах; `process.status(true)` в диагностике ждёт параллельного опроса двух служб. При смене состояния старые ответы отбрасываются.
- Для движка и Telegram-прокси `PzMonitor.exe` проверяет имена процессов. Только ответ `0` позволяет пропустить поиск по пути. При совпадении, ошибке, занятости или ожидании дольше 120 мс `findLocalProcesses` вызывает `localPids` для каждого файла. Управление процессами по одному имени исключено.
- `DnsBypass` запускает установку правил NRPT и запросы DoH одновременно. Приоритет ответов — AdGuard, Cloudflare, Google. После выбора доступных адресов резервные запросы прерываются. Домены одного обновления с одинаковым IP могут использовать один TCP-запрос. Кэши приложения, диагностики и автоподбора разделены. При прямой смене профиля действующие правила с прежним набором суффиксов и серверов сохраняются. Явная остановка и ошибка запуска вызывают очистку. После ошибки очистки NRPT следующая остановка повторяет попытку.
- `HealthCheck` использует 16 параллельных задач по умолчанию, максимум 32. В тайм-аут HTTP(S) входит разрешение имени. `fresh:true` при оценке правил открывает новое соединение через системный DNS, кроме явной проверки конкретного IP. Событие `health:progress` содержит количество готовых адресов и только полностью проверенные категории. Обновления группируются с интервалом 80 мс. Порядок адресов в отчёте совпадает с конфигурацией.
- `HealthHistory.checkFull` объединяет одновременные запросы с одинаковым состоянием, тайм-аутом и параллелизмом. После завершения следующий вызов запускает новую проверку. Смена состояния движка, переход на паузу, очистка истории и изменение сети или профиля прерывают замер. При отмене IPC возвращает `null`; в истории нет частичных результатов. Отдельные пробы и тесты стратегий выполняются независимо. Первая фоновая проверка запускается через 1,5 с при отсутствии паузы.

## Изменения 3.1.6

`adaptiveRules.js` формирует план для встроенного `auto` в `ProfileStore.resolve()`. Сначала идут исключения отключённых сервисов и отдельные правила Discord Voice и Media, затем HTTPS для Googlevideo, Discord, YouTube и сохранённых сервисов. Из совместимых пресетов заимствуются только операции для полезной нагрузки. Общие фильтры, файлы и параметры драйвера остаются у исходного профиля. Выученные домены без категории передаются через отдельные `list-pz-site-N-active.txt`. При остановке движка приложение удаляет созданные им файлы с неизменённым содержимым.

`HealthHistory` передаёт `AutoBypass.observeReport` полные отчёты, полученные при работающем двигателе. Вызов `tuneRules` сохраняет `presetId=auto`, меняет одну группу HTTPS, перепроверяет исходно доступные адреса и сохраняет результат только после повторного успешного ответа. Перезапуск или остановка вручную отменяют отложенный откат по счётчику `ProcessManager.revision`. При паузе откат ожидает возобновления автоматики. Ранжирование использует последние семь дней истории по сервисам и последний актуальный отчёт сравнения. Старые отчёты без поля `services` остаются читаемыми. Три адреса Google и Cloudflare добавлены в карту категорий: теперь все 59 целей HTTPS относятся к 33 сервисам.

При загрузке компактного `history.json` используется один буфер 256 КиБ с переносом неполной строки. На странице «Сеть» `PzMonitor.exe` по запросу получает частные рабочие наборы процессов Electron через `GetProcessMemoryInfo` (`PROCESS_MEMORY_COUNTERS_EX2`). При отсутствии хотя бы одного значения отображается полная сумма рабочих наборов с пояснением. По отдельной команде в течение 15 секунд собираются максимумы частной памяти, рабочих наборов и выделенной памяти. Этот замер пропускает опрос сетевых адаптеров. [Инструкция для проверки](RELEASE_NOTES_v3.1.6.md).

## Изменения 3.1.5

Новый мастер установки, фоновая проверка релизов, обработка истории частями и подписка на журнал описаны ниже. Баннер нововведений использует номер из `ui/package.json` и сохраняет закрытие отдельно для каждой версии в `pz.seen.<версия>`. [Описание выпуска](RELEASE_NOTES_v3.1.5.md).

## Изменения 3.1.0 (возможности Zaiq 0.7.1)

- **DNS-обход** (`services/dnsBypass.js`, `services/dohResolver.js`, `config/dns-bypass.json`): на время работы движка временно изменяет `%SystemRoot%\System32\drivers\etc\hosts` (блок `# >>> Zaiq DNS bypass (DoH) >>>` … `# <<< ... <<<`) и добавляет правила NRPT (`Add-DnsClientNrptRule`, Comment `Zaiq DNS bypass`, серверы из `nrptServers`), затем сбрасывает DNS-кеш и полностью откатывает изменения при остановке. Домены/overrides/суффиксы фильтруются по выключенным сервисам. `dohResolver.resolveViaDoh` параллельно опрашивает Cloudflare DoH (`cloudflare-dns.com`, 1.1.1.1), AdGuard DoH (`dns.adguard-dns.com`, 94.140.14.14) и Google DoH (`dns.google`, 8.8.8.8), но **не смешивает ответы**: приоритет у AdGuard (`DOH_PROVIDER_PRIORITY = [1, 0, 2]`), потому что Cloudflare и Google в РФ могут возвращать региональные IP `157.240.205.x`, блокируемые провайдером (их TCP:443 может отвечать, поэтому одной TCP-проверки недостаточно). Берётся список первого провайдера в порядке приоритета, у которого есть IPv4-ответы; внутри списка адреса проверяются TCP:443 (если доступных нет — остаются все адреса этого провайдера); если провайдер не ответил, берётся следующий. Результаты кешируются на 5 минут. `DNSBypass.writeHosts` повторяет запись `hosts` до 6 раз с паузой 150–900 мс при `EBUSY`. `resolvePublicAddress` используется `HealthCheck` при DNS-подмене (loopback-ответы). Хуки `ProcessManager.onBeforeStart` / `onAfterStop` применяют и снимают обход; `DnsBypass.restore()` вызывается при старте (очистка «зависшего» блока) и при выходе. `addDynamicDomains()` добавляет домены, найденные `AutoBypass` через DoH (например, из `list-auto.txt`), в `core/dns-bypass-dynamic.json`; они участвуют в `effectiveEntries()`/`applyNow()` наравне со статическими, а `getHostAddress()` возвращает рабочий IP динамического домена для `HealthCheck`.
- **Маршрутизация сервисов** (`services/serviceRouting.js`, `config/service-domains.json`, `config/targets.json`): 34 категории и 63 цели проверки. `settings.disabledCategories` (нормализуется в `settingsStore.js`) хранит выключенные сервисы. `writeActiveLists` формирует `runtime/lists/list-main-active.txt` и `list-google-active.txt` (базовые списки за вычетом корневых доменов выключенных категорий; общий домен исключается только если выключены все категории-владельцы). `ProcessManager.buildArgs` подменяет `--hostlist=list-main.txt` / `list-google.txt` на активные файлы и удаляет блоки специальных стратегий (`Discord Voice`, `Discord Media`, `Googlevideo`, `Telegram`) выключенных категорий. `filterTargetsByDisabled` / `activeTargets` в `main.js` исключают выключенные категории из HealthCheck, AutoReaction, StrategyTester и HealthHistory. Изменение `disabledCategories` пересоздаёт активные списки и перезапускает движок (если он запущен и не в игре/тесте); `dnsBypass` применяется/снимается на лету.
- **TikTok-обход** (`services/tiktokBypass.js`, `runtime/bin/xray.exe`, `runtime/bin/XRAY-LICENSE.txt`): self-contained сервис из Zaiq 0.7.1. Загружает публичные списки конфигураций, проверяет кандидатов через локальный Xray (`core/tiktok/batch-*.json`), запускает балансировщик (`core/tiktok/xray.json`), поднимает локальный PAC-сервер и прописывает `AutoConfigURL` в `HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings` только для доменов TikTok; следит за доступностью (5 с, 2 сбоя → переподбор), кэширует серверы в `core/tiktok.json` (12 ч), при выключении/выходе восстанавливает системный прокси. IPC: `tiktok:state/enable/disable/open`, событие `tiktok:state-event`, API `window.zaiqAPI.tiktok`.
- **Быстрый автоподбор**: `services/strategyTester.js` заменён на двухэтапный алгоритм из Zaiq 0.7.1 (этап 1 — 5 ключевых целей с тайм-аутом 1 с и порогом 4 из 5; этап 2 — остальные ключевые цели с `failFast=2` и конкурентностью 16; ping-цели пропускаются). `ProcessManager` получил `setHoldCleanup` / `emitStatus`, `HealthCheck.check` — `failFast`; на время теста DNS-обход удерживается. Отчёты сохраняет `services/strategyTestStore.js` в `core/strategy-tests.json` (до 20 отчётов), IPC `profiles:test-last`, API `profiles.lastTest()`; UI «Профили» показывает последний отчёт.
- **Списки и профили**: `list-main.txt` — 220 доменов, `list-exclude.txt` — 120 (убраны Steam/Twitch/Epic/Riot и др.), добавлен `ipset-telegram.txt` (13 подсетей). Во все 25 пресетов добавлен профиль `Telegram` (`--filter-tcp=80,443 --ipset=runtime/lists/ipset-telegram.txt --import=i --out-range=-n4 --payload=all --lua-desync=multisplit:pos=1:seqovl=568:seqovl_pattern=tls_4pda:payload=all`). В `ListManager` добавлены read-only списки `ipset-telegram` («Telegram (IP-подсети)») и существующие `auto`, `popular`.
- **Настройки**: в `settings.json` добавлены `dnsBypass` (bool, по умолчанию `true`) и `disabledCategories` (string[], до 64 элементов, по умолчанию `[]`); парсятся в `parseSettingsPatch`, валидируются по категориям `targets.json` в обработчике `settings:save`. UI: переключатель DNS-обхода и сетка сервисов в «Система → Настройки», модальное окно «Настроить» в блоке «Сервисы» на главной, карточка TikTok на главной.
- **Прочее**: кнопка «GitHub · Zaiq» в «О приложении» ведёт на `https://github.com/zaibat228/Zaiq`; баннер нововведений — «Версия 3.1» (`pz.seen31`). `TGzaiqfix` из Zaiq 0.7.1 не дублировался: в PhantomZaiq уже есть встроенный Telegram-прокси TgWsProxy v1.12.0.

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
| `autoBypass.js` | Автоподбор стратегий по `list-auto.txt` (DNS-first через DoH, тихий перебор до 3 кандидатов, память сервисов; см. ниже) |
| `autoReaction.js` | Таймер проверки целей и действие при сбоях (`notify`, `restart`, `restart-and-notify`); пауза при VPN/обрывах/игре |
| `healthCheck.js` | HTTPS-пробы (GET, `AbortSignal.timeout`, DoH-фолбэк при DNS-подмене, статический хост для Telegram) и ping для целей из `targets.json`; `checkSite(host)` для произвольных доменов; поддержка `failFast` |
| `dnsBypass.js`, `dohResolver.js` | DNS-обход: временный блок `hosts` (запись с повторами при EBUSY) и правила NRPT, DoH-резолвер (AdGuard в приоритете, Cloudflare/Google — резерв, без смешивания ответов) с проверкой TCP-доступности IP, автооткат |
| `serviceRouting.js` | Карта сервисов, активные списки `list-*-active.txt`, фильтрация стратегий и DNS-записей выключенных сервисов |
| `tiktokBypass.js` | TikTok-обход: подбор серверов, локальный Xray, PAC-сервер и системный `AutoConfigURL` |
| `strategyTestStore.js` | Сохранение отчётов автоподбора (`core/strategy-tests.json`) |
| `healthHistory.js` | История проверок (до 4320 точек, компактное JSON без отступов); `list("dashboard")` — последние 72 точки, `list("network")` — сводки за 1/7/30 дней, `list("ranking")` — рейтинг профилей |
| `connectivity.js` | Определение адаптера AmneziaVPN, состояние `ConnectionState` (до 40 событий, пауза на 60 с после отключения), `tcpReachable`, `checkSites` (Instagram + 2 контрольных сайта, стадия `tcp`) |
| `outages.js` | Наблюдение за `example.com` и `www.microsoft.com` (интервалы 0/30/60/300 с), журнал обрывов до 100 событий, сравнение IPv4/IPv6, экспорт JSON |
| `desktop.js`, `maintenance.js`, `trayIdle.js` | Параметры интерфейса (`desktop-v2.json`), монитор `PzMonitor.exe`, мини-режим, расписание, список игр, автовыгрузка окна в трей, восстановление `.bak`/`.previous` |
| `workspace.js` | Ручная и фоновая проверка стабильного релиза GitHub (таймаут 9 с), состояние уведомления, диагностический отчёт без секретов |
| `routerManager.js` | SSH-подключение к роутеру (`ssh2`), TOFU-проверка ключа, DPAPI-шифрование пароля, автоопределение роутера |
| `tgwsProxyManager.js` | Запуск `TgWsProxy.exe --portable` с локальным конфигом, контроль порта/процесса, ссылка `tg://proxy` |
| `strategyTester.js` | Двухэтапный быстрый автоподбор профилей (`failFast`, удержание DNS-обхода) с возвратом исходного состояния |
| `snapshotManager.js` | Снимки `core/settings.json`, `core/profiles.json`, `config/presets.json`, `config/targets.json`, списков; ежедневная автокопия |
| `settingsStore.js` | Валидация и последовательная атомарная запись `settings.json`, резервная копия `.last-good` |

`preload.js` предоставляет `window.zaiqAPI` и внедряет плавающую панель быстрых действий в Shadow DOM (`#zaiq-router-widget`, `right: 372px; bottom: 16px; z-index: 70`, левее колонки уведомлений шириной 340 px): круглая кнопка `#zw-fab` раскрывает панель `#zw-panel` со строками Telegram-прокси, роутера и драйвера. WARP-генератор удалён и в коде отсутствует.

## Движок и профили

- Движок: zapret2 **v1.0.9** (`winws2.exe`, переименован в `zaiq-engine.exe`) + WinDivert 2.2.2. Требует прав администратора (манифест `requireAdministrator`).
- `resources/config/presets.json` — 25 пресетов. Базовый `auto` («Авто-обход (сайты и игры)») включает профили:
  - `Auto QUIC` / `Auto TLS` — домены из `list-main.txt`, `list-main-user.txt`, `list-popular.txt` и авто-списка `list-auto.txt` (`--hostlist-auto`, пороги детектора 2 неудачные попытки за 120 с, 2 TCP-ретрансмиссии, 4 UDP-пакета без ответа);
  - `Auto TLS (без SNI)` / `Auto QUIC (без SNI)` — fallback для TLS/QUIC без имени домена;
  - `Youtube`, `Discord Voice`, `Discord Media`, `GameFilter TCP`, `GameFilter UDP`, `Anti-Cheat (без вмешательства)`, `Telegram` (ipset `ipset-telegram.txt`);
  - общие аргументы: перехват `--wf-tcp/udp-in/out=1-65535`, `--applist=anticheat:...` (EAC, BattlEye, Vanguard, FACEIT, ESEA, PunkBuster, GameGuard, XignCode3, EA AntiCheat, Denuvo, Ricochet, mhyprot, SGuard и др.), `--lua-init` для `blobs.lua`, `net-lib.lua`, `net-antidpi.lua`.
- Шаблоны `i` (исключения подсетей `ipset-exclude*.txt`) и `h` (исключения доменов `list-exclude*.txt`, импорт `i`) подключаются блоками с `--new`; `ProcessManager.buildArgs` заменяет относительные пути `runtime/...` на абсолютные (cwd движка — `runtime/bin`).
- **GameFilter**: только известные процессы (`--filter-app-status=known`), только `unknown`-payload, первые 4–6 пакетов. UDP использует `fake:blob=ACTIVE_GAME:repeats=8:badsum` (неверная контрольная сумма — сервер отбрасывает пакет), TCP — `tcp_ts=-600000`. Профиль `Anti-Cheat (без вмешательства)` стоит перед игровыми правилами и исключает трафик процессов анти-читов из десинка.
- **`list-popular.txt`** (read-only) содержит Telegram, X/Twitter и Instagram/Facebook (Meta): `instagram.com`, `cdninstagram.com`, `facebook.com`, `fbcdn.net` и др. Домены обрабатываются сразу, включая поддомены.
- **`list-auto.txt`** ведётся движком; `ListManager.ensureUserFiles()` создаёт файл с заголовком, если его нет, и не затирает выученные домены.
- **Скрытый драйвер**: `scripts/build-stealth-driver.py` собирает из оригинальных `WinDivert.dll`, `WinDivert64.sys` и `zaiq-engine.exe` комплект `NetFltr01.dll` (переименованы служба, драйвер, mutex, EventLog, 30 экспортов), `NetFltr0164.sys` (байт-в-байт копия подписанного `WinDivert64.sys`) и `zaiq-engine-stealth.exe` (импорт `NetFltr01.dll` и `NetFltr01Open/Close/RecvEx/Send`). Настройка `stealthDriver` (bool, по умолчанию `false`) переключается кнопкой «Драйвер» в панели быстрых действий; `ProcessManager` выбирает нужный exe, останавливает обе службы (`WinDivert`, `NetFltr01`) и ищет зависшие процессы обоих движков. Единственное оставшееся имя `WinDivert` — путь устройства `\\.\WinDivert`, который создаёт подписанный драйвер.

## Автоподбор стратегий (`AutoBypass`)

`AutoBypass` опрашивает `runtime/lists/list-auto.txt` каждую секунду при работающем движке. Ниже описан исходный механизм 3.1.5; в 3.1.6 для встроенного «Авто» действует раздельный подбор, описанный выше.

1. **Обнаружение доменов.** При первом тике набор известных доменов инициализируется текущим содержимым файла; новые строки попадают в очередь с записью в журнал.
2. **Перепроверка при запуске движка (3.0.0).** При переходе движка из «не запущен» в «запущен» в очередь добавляются выученные домены, для которых:
   - нет записи в `core/auto-bypass.json` (например, `www.instagram.com`);
   - запись `failed: true` старше 6 часов;
   - запись `unreachable: true` старше 30 минут.
   
   Успешные домены повторно не проверяются. Пока движок выключен, очередь ждёт его запуска.
3. **Проверка домена.** Для каждого хоста: задержка 250 мс → проверка состояния движка → HTTPS-проба (`checkSite`).
   - `ok` → сохраняется исход `{profileId, profileName, at, tuned: false}`.
   - **DNS-first (3.1.0):** если проба не прошла (включая DNS-ошибку), `AutoBypass` спрашивает DoH (`resolveViaDoh`: AdGuard в приоритете, Cloudflare/Google — резерв, без смешивания ответов, с проверкой TCP:443), сравнивает доступные IP с системным DNS и, если DoH нашёл TCP-доступный адрес, которого нет у системного DNS, добавляет хост в динамический DNS-обход (`DnsBypass.addDynamicDomains`) и обновляет hosts/NRPT без перезапуска движка. Повторная проба `ok` → исход `{dnsFix: true, tuned: false, ip}`. Профиль не переключается, уведомления не показываются. Домены выключенных сервисов не добавляются.
   - DNS-ошибка без рабочего DoH-адреса → хост пропускается.
   - **TCP-проверка (3.0.0):** `tcpReachable(host, 443, 2500)` разрешает все IP домена через системный DNS и пробует TCP-соединение с каждым. Если ни один IP не принимает соединение (и DNS не вернул ошибку), перебор стратегий не запускается, в журнал пишется предупреждение с IP-адресами и пояснением (блокировка по IP или проблема DNS), а в `auto-bypass.json` сохраняется `{unreachable: true}`.
   - Если запущена игра или запись трансляции (список процессов `GAMING_OR_STREAMING_PROCESSES`), перебор откладывается на 5 минут (`deferRetryMs`).
   - Повторный перебор хоста — не чаще раза в 10 минут (`cooldownMs`); лимит 6 автоподборов за сессию.
4. **Быстрый тихий перебор кандидатов (3.1.0).** Порядок формирования кандидатов: сохранённый профиль сервиса (`services[категория]` из `service-domains.json`), затем профили из рейтинга последнего отчёта автоподбора (`strategy-tests.json`, по убыванию score), затем последний успешный профиль и базовый `CANDIDATE_ORDER`: `auto`, `origin`, `nimbus`, `cascade`, `lab`, `stealth`, `stealth-2`, `stealth-4`, `stealth-3`, `lite-prime`, `lite-2`, `vector`, `lite`, `nova`, `helix`, `flux`, `drift`. Берётся не больше 3 кандидатов (`maxCandidates: 3`), кроме текущего; пауза после запуска 700 мс. На время перебора `ProcessManager.setHoldCleanup(true)` удерживает DNS-обход и не откатывает его на каждом перезапуске, а `AutoBypass.isTuning()` заставляет `main.js` не рассылать промежуточные статусы «выключено/включено» в UI и уведомления (в «Уведомлениях» не появляется серия переключений). После перебора статус отправляется один раз (`emitStatus`). Найденный профиль сохраняется как активный (`settings.presetId`), записывается в `services[категория]` и `lastSolvedProfileId` (для однотипных доменов сервиса сразу пробуется первым) и фиксируется `{tuned: true}`; если ничего не подошло — возвращается исходный профиль и пишется `{failed: true}`.
5. **Пауза.** Перебор и фоновые проверки не выполняются, если `paused()`: активен адаптер AmneziaVPN (или прошло меньше 60 с после отключения), наблюдение за соединением зафиксировало недоступность обоих контрольных сайтов, включён режим «Играю», автоматически обнаружена игра или запущен `StrategyTester`. `AutoReaction` также приостанавливается, пока `AutoBypass` выполняет проверку/перебор.

Исходы, память сервисов и `lastSolvedProfileId` хранятся в `resources/core/auto-bypass.json` (атомарная запись через `.tmp` и `rename`); динамические домены DNS-обхода — в `resources/core/dns-bypass-dynamic.json` (до 300 доменов).

## Сеть и диагностика

- **Цели проверки** (`resources/config/targets.json`): 63 цели по 34 категориям — Discord, YouTube, Google, Cloudflare, публичные DNS (ping 1.1.1.1/1.0.0.1/8.8.8.8/8.8.4.4), Instagram, Telegram, Threads, X, TikTok, Steam, Twitch, Epic Games, Riot Games, League of Legends, Valorant, GOG, Battle.net, EA App, Ubisoft Connect, Rockstar Games, WhatsApp, Signal, Element, Matrix, Reddit, Bluesky, Pinterest, Tumblr, SoundCloud, GitHub, Notion, Figma, Canva. Цели выключенных категорий исключаются из проверок (`activeTargets`). Кнопка «Проверить» на главной проверяет все включённые цели; для Instagram остаётся отдельная серия «Обрывы связи и Instagram».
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

### Работа под нагрузкой

- `ProfileStore` сверяет содержимое `presets.json` с последней прочитанной копией. При совпадении повторно использует названия, порядок и состав встроенных профилей. Пользовательские профили читаются заново. При открытии редактора `profiles.list("editor")` передаёт только нужные для интерфейса поля. Для запуска движка конфигурация читается и проверяется отдельно.
- Проверка `list-auto.txt` сохраняет прежний интервал. Сравнение байтов позволяет пропустить повторный разбор неизменившегося файла и обнаружить правки с тем же размером и временем записи. Фильтр выключенных сервисов и перепроверка после запуска движка остаются активны. Кэш ограничен файлами до 1 МиБ.
- `HealthHistory` обрабатывает большой `history.json` частями. При нестандартном форматировании доступен обычный разбор JSON. Хранятся последние 4320 корректных точек. Одинаковые результаты категорий при чтении используют общие неизменяемые объекты. Сохранение идёт через временный файл и переименование; формат JSON совместим с предыдущей версией.
- `LogFeed` отправляет записи подписанному окну группами до 128 строк с ожиданием до 80 мс. Раздел диагностики снимает подписку при скрытии или переходе в мини-режим. При возвращении он запрашивает последние 400 записей. Буфер основного процесса и `logs.onEntry` для прежнего интерфейса сохранены.
- **Локализация**: `t(русскаяСтрока, английскаяСтрока)` в `language.ts`; выбор языка сохраняется в `localStorage` и применяется после перезагрузки окна. Английский — бета.
- **Уведомление о новом в 3.0**: баннер на главной (`pz.seen30`) с описанием изменений 3.0.0.

## Данные и надёжность

| Файл | Расположение | Примечание |
| --- | --- | --- |
| `settings.json`, `settings.json.last-good` | `resources/core/` | Настройки движка; запись через `.tmp` + `rename`, резервная копия предыдущего состояния |
| `profiles.json` | `resources/core/` | Пользовательские профили |
| `auto-bypass.json` | `resources/core/` | `schemaVersion: 2`: исходы автоподбора (`tuned`, `failed`, `unreachable`, `dnsFix`), память сервисов (`services`), правила «Авто» с метаданными/историей проверок, `rollbacks` и `lastSolvedProfileId`; старые записи мигрируют |
| `dns-bypass-dynamic.json` | `resources/core/` | Динамические домены DNS-обхода, найденные `AutoBypass` через DoH (до 300); протухшие удаляются при перепроверке |
| `history.json` | `resources/core/` | История проверок (до 4320 точек) |
| `snapshots/<id>/` | `resources/core/` | Снимки настроек/профилей/списков; ежедневная автокопия |
| `router.json` | `resources/core/` | Настройки роутера, пароль — DPAPI (`safeStorage`), отпечаток SSH-ключа |
| `tgws.json`, `tgws/TgWsProxy_data/` | `resources/` | Настройки и portable-конфиг TgWsProxy |
| `desktop-v2.json`, `.bak`, `.previous`, `outages.json` | Electron userData (`%APPDATA%\PhantomZaiq`) | В Portable — `resources/portable-data/` |
| `list-*.txt` | `resources/runtime/lists/` | Пользовательские списки сохраняются установщиком |

- `maintenance.loadPrefs` при повреждении `desktop-v2.json` сохраняет его как `.damaged` и восстанавливает из `.bak`; при отсутствии пригодной копии — значения по умолчанию.
- `integrity.json` (создаётся `scripts/integrity.js`) содержит SHA-256 `package.json`, файлов `dist/**` и `assets/PzMonitor.exe`; `workspace.verify` и проверка монитора используют его.
- `scripts/portable_update.py` проверяет SHA-256 ZIP, структуру, отсутствие выхода за пределы каталога, блокировку сеанса (`session-v2`), распаковывает во временную папку, переносит пользовательские данные (`core/profiles.json`, пользовательские списки, `portable-data/*`, `tgws/TgWsProxy_data/config.json`), поддерживает `--check` (пробный прогон) и `--update` с откатом.
- `ReleaseWatcher` в основном процессе делает запрос к GitHub Releases через 15 с после запуска и каждые 6 ч. При сетевой ошибке повтор через 30 мин. Флаг `autoUpdates` в `desktop-v2.json` управляет автопроверкой. Режимы игры, тишины и восстановления приостанавливают её. `release-notices.json` в `userData` хранит номер последней показанной версии и отметку о закрытии. Загружаются только сведения о релизе. Ссылка строится из постоянного имени репозитория и проверенного номера версии.
- `installer/Wizard.xaml` и `Wizard.cs` задают интерфейс WPF. `Setup.cs` проверяет папку, извлекает вложенный пакет NSIS во временную папку в Program Files, сверяет SHA-256 и передаёт выбранные параметры. NSIS проверяет занятость файлов выбранной копии и создаёт файлы из `stage\user`, только если они отсутствуют. При обновлении закройте приложение через трей. После установки мастер проверяет SHA-256 файлов из `stage\app`. Ключи `/S` и `/D=` поддерживаются, `/D=` должен быть последним.
- `powershell -ExecutionPolicy Bypass -File scripts\build-wizard.ps1 -PreviewOnly` собирает отдельный тестовый EXE без запроса повышения прав, проверяет навигацию и создаёт PNG экранов в `installer\stage` без установки.

## Сборка, тесты и релиз

Требования: Windows x64, Node.js 24+, npm, Python 3.12+ (Pillow), NSIS 3 (в выпусках 3.1.5–3.1.8 использована версия 3.13), .NET Framework 4.8 (`csc.exe`, WPF), папка готовой Electron-среды для упаковки установщика.

```powershell
# зависимости
cd app-extracted; npm install --omit=dev --ignore-scripts --no-audit --no-fund; cd ..
cd ui; npm ci; npx playwright install chromium --only-shell; cd ..

# сборка: UI -> PzMonitor.exe -> integrity.json -> node --check -> selftest -> регрессионные тесты -> app.asar
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -NoDeploy

# тесты интерфейса
npm --prefix ui test

# Синтетическая нагрузка во временной папке, без запуска сетевого движка
node --expose-gc scripts/benchmark.cjs

# Для отдельной копии Electron, после сборки с -NoDeploy
electron.exe scripts/smoke-window.cjs --tray-start --benchmark --history
electron.exe scripts/smoke-window.cjs --tray-start --logs --idle --updates --game
electron.exe scripts/smoke-window.cjs --speed --mock-dns --check-merge

# Доверенная эталонная папка: исходники 3.1.6 с app-extracted, resources и build/app.asar.
# В resources/assets должен быть PzMonitor.exe из соответствующей сборки.
node scripts/benchmark.cjs --http "<папка эталона>"
python -B scripts/compare-startup.py "<путь к electron.exe>" "<папка эталона>" --runs 3

# -Release: плюс Playwright и build-installer.ps1 (WPF с вложенным NSIS + Portable ZIP + .sha256)
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -Release -InstalledDir "<Electron-среда>"

# проверка релиза
python scripts\check-release.py
python -B scripts\test_portable_update.py
```

- `build.ps1` без флагов разворачивает собранное в `-InstalledDir` (по умолчанию `%USERPROFILE%\Desktop\Zaiq`). Для `Program Files` требуется установщик. Для локальных проверок используйте `-NoDeploy`.
- `build-installer.ps1` параметры: `-SourceInstallDir`, `-Makensis`, `-CertificateThumbprint` (подпись через `Set-AuthenticodeSignature`, без сертификата пропускается). Сначала скрипт собирает пакет NSIS и встраивает его в мастер WPF. Затем добавляет `portable.flag`, исходные настройки и списки из репозитория и создаёт Portable-архив.
- `ui/version.mjs` обновляет версию ресурсов `PhantomZaiq.exe` через `rcedit`; версия берётся из `app-extracted/package.json` и должна совпадать с `ui/package.json`.
- **CI** (`.github/workflows/windows.yml`): на `push`/`pull_request` — `windows-latest`, Node 24, `npm install --omit=dev` в `app-extracted`, `scripts/build.ps1 -NoDeploy`, установка Chromium и `npm test` в `ui`, выгрузка `build/app.asar` и `PzMonitor.exe`. Ручной запуск (`workflow_dispatch`, `installer=true`) — job `installer` на self-hosted runner `phantomzaiq-build` с окружением `windows-release` и переменной `PZ_RUNTIME`.
- **Тесты**: `scripts/selftest.js` и `scripts/workspace-test.js` (конфигурация, сетевые компоненты, настройки, снимки, DPAPI), `scripts/regression.test.js` (регрессионные проверки), `ui/tests/app.spec.js` (Playwright с тестовым API), `test_voice_filter.py` (фильтр голоса Discord для 25 профилей), `test_portable_update.py` (обновление с 3.1.0 и 3.1.6 и возврат к каждой из них), `check-release.py`.
- **Сравнение скорости**: `compare-startup.py` меняет порядок версий в каждом следующем прогоне. Проверяются старт в трей, Vector с отключённым DNS-обходом и «Авто» с имитацией DNS. Запрос текущих правил Windows выполняется только для чтения. Файл hosts временный, запуск движка, изменение правил и ответы 63 адресов имитируются. `benchmark.cjs --http` отдельно проверяет сетевой клиент через локальный HTTP-сервер с задержкой 100 мс.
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
