<p align="center">
  <img src="docs/banner.png" alt="PhantomZaiq" width="100%" />
</p>

<p align="center">
  <a href="docs/RELEASE_NOTES_v3.1.9.md"><img src="https://img.shields.io/badge/version-3.1.9-a06be8?style=for-the-badge" alt="version" /></a>
  <img src="https://img.shields.io/badge/Windows-10%2F11%20x64-a06be8?style=for-the-badge&logo=windows11&logoColor=white" alt="Windows" />
  <a href="https://github.com/zaibat228/Zaiq"><img src="https://img.shields.io/badge/fork%20of-Zaiq-a06be8?style=for-the-badge" alt="fork of Zaiq" /></a>
  <a href="https://github.com/bol-van/zapret2"><img src="https://img.shields.io/badge/zapret2-v1.0.9-a06be8?style=for-the-badge" alt="zapret2" /></a>
  <a href="https://github.com/Flowseal/tg-ws-proxy"><img src="https://img.shields.io/badge/Telegram%20proxy-TgWsProxy%201.12.0-a06be8?style=for-the-badge&logo=telegram&logoColor=white" alt="TgWsProxy" /></a>
  <a href="https://github.com/JarzyUndead"><img src="https://img.shields.io/badge/author-JarzyUndead-a06be8?style=for-the-badge&logo=github&logoColor=white" alt="author" /></a>
</p>

# PhantomZaiq

**PhantomZaiq** — форк приложения **Zaiq** для Windows 10/11 x64: авто-обход DPI-блокировок для сайтов и игр на движке **zapret2 v1.0.9** (winws2 + WinDivert), встроенный **Telegram-прокси** (TgWsProxy), управление обходом на роутере по SSH, современный интерфейс на React + TypeScript и подробная сетевая диагностика.

[**Скачать последнюю версию**](https://github.com/JarzyUndead/PhantomZaiq/releases/latest) · [Что нового в 3.1.9](docs/RELEASE_NOTES_v3.1.9.md) · [Changelog](docs/CHANGELOG.md) · [Техническая документация](docs/TECHNICAL.md) · [Участие](CONTRIBUTING.md)

> **Разработчик форка:** [JarzyUndead](https://github.com/JarzyUndead)
> **Оригинальный проект:** Zaiq — автор [Andrey Morozov (andmz)](https://github.com/zaibat228) · [GitHub](https://github.com/zaibat228/Zaiq) · [Telegram-канал Zaiq](https://t.me/+Jg22yTt0EhwyMjli)
> PhantomZaiq сделан на базе оригинального Zaiq; авторство, оригинальная лицензия и упоминание автора сохранены.

---

## 🆕 Что нового в 3.1.9

- **Точные триггеры автоподбора.** Сбои делятся на DNS, TCP, TLS, тайм-аут, HTTP-политику (403/429/451), 5xx и captive portal. Одиночный сбой перепроверяется, а сбои контрольных сайтов, 5xx и общая сетевая авария не запускают перебор. В журнале появились понятные причины отсрочек и время следующей попытки.
- **Правила «Авто» с историей и откатом.** Выбранные правила хранят источник, причину, серии успехов/сбоев и последнюю проверку. При деградации сервиса правило автоматически возвращается к предыдущему/базовому с проверкой восстановления и защитой от повторного цикла. Сбросить правило или все правила и запустить проверку можно в **Система → Диагностика**.
- **DNS-обход стал строже.** Адреса из DoH проверяются по TLS-сертификату для нужного имени через фиксированный IP, учитывается TTL DNS, а протухшие динамические домены периодически удаляются из hosts/NRPT и `dns-bypass-dynamic.json`. При смене сети кэш DoH сбрасывается.
- **Больше сервисов и удобнее настройки.** Добавлены AI-сервисы, Netflix, Spotify, Prime Video, Disney+, Proton, Microsoft/Outlook/Teams, iCloud, PlayStation, Xbox и Nintendo — всего **45 сервисов и 82 цели**. Выученные поддомены группируются по базовому домену. В настройках появился переключатель «Автоподбор правил „Авто“» (по умолчанию включён), а в диагностике — детали правил и конфликты драйвера/VPN.

<details>
<summary>Что было в 3.1.8</summary>

- **Голос Discord без лишней нагрузки.** WinDivert больше не ставит в очередь пакеты RTP/RTCP и короткие служебные UDP-пакеты, идущие к голосовым и медиапортам Discord. Запросы определения IP и STUN обрабатываются как раньше.
- **Меньше лишних пакетов в голосовых правилах.** Дополнительные отправки ограничены первыми четырьмя исходящими пакетами; у профиля `lab` сохранены его явные диапазоны.
- **Фоновые переключения не мешают разговору.** Перед подбором правил и автоматическим перезапуском приложение проверяет, открыт ли UDP-сокет у Discord (PTB, Canary, Development, Vesktop). При активном сокете подбор откладывается, перезапуск пропускается; вручную профиль переключить можно.

</details>

В 3.1.5 и новее приложение само сообщает о новой стабильной версии; проверить вручную можно в **Параметры → Обновления → Проверить на GitHub**.

<details>
<summary>Что было в 3.1.7</summary>

- **Быстрее открываются окно и трей.** Приложение загружает историю и проверяет временные записи DNS в фоне. При переключении профиля не приходится заново устанавливать неизменившиеся правила DNS.
- **Проверка сервисов с прогрессом.** Теперь приложение проверяет до 16 адресов одновременно и показывает результат каждого сервиса по мере готовности. Совпадающие проверки дают одну запись в истории.
- **Быстрее начинаются проверки.** Первая фоновая проверка запланирована через 1,5 с после включения движка. В тесте профилей пауза перед проверкой каждого профиля сократилась с 1,2 до 0,5 с.

</details>

<details>
<summary>Что было в 3.1.6</summary>

- **Раздельный подбор правил в «Авто».** Встроенный «Авто-обход (сайты и игры)» комбинирует стратегии отдельных профилей для Discord, YouTube, Googlevideo и других сервисов. Перед сохранением проверяются проблемный адрес и контрольные сайты, а неудачная комбинация откатывается; выбранный профиль остаётся «Авто».
- **Голос Discord и тест профилей.** Правила Discord Voice и медиасерверов применяются раньше общего QUIC. В результатах теста профилей видны отдельные показатели HTTPS для Discord и YouTube, а в **Система → Диагностика** — список HTTPS-правил «Авто».
- **Память и скорость.** На странице «Сеть» показаны частная память процессов Electron, максимум по замерам и сумма рабочих наборов, доступен быстрый замер пика за 15 секунд. История проверок загружается буфером 256 КиБ, при остановленном движке файлы читаются реже.

</details>

<details>
<summary>Что было в 3.1.5</summary>

- **Новый мастер установки** с выбором папки и ярлыков, проверкой свободного места и целостности файлов. При обновлении сохраняются профили, настройки и пользовательские списки.
- **Уведомления о новых версиях** в окне приложения и в трее. Нажмите «Открыть релиз», чтобы перейти к загрузке. Управление проверкой — в разделе **Параметры → Обновления**.
- **Оптимизация:** меньше расход памяти при большой истории проверок, быстрее открывается список профилей. Журнал обновляется группами и приостанавливает передачу строк скрытому окну.
- **Исправления:** восстановление сетевых настроек после остановки, сохранение профилей и списков, проверка снимков и обновление Portable.

</details>

<details>
<summary>Что было в 3.1.0</summary>

Крупное обновление: в PhantomZaiq перенесены лучшие возможности оригинального **Zaiq 0.7.1** и добавлены улучшения.

- **DNS-обход (DoH + NRPT + hosts).** Пока движок запущен, для доменов из `config/dns-bypass.json` (Instagram, Facebook, Threads, X, TikTok, Steam, Twitch, Epic, Riot, мессенджеры, соцсети, рабочие сервисы) временно подставляются рабочие IP: в приоритете AdGuard DoH (`94.140.14.14`), а Cloudflare и Google DoH используются как резерв (в РФ они могут отдавать региональные IP `157.240.205.x`, которые режет провайдер); ответы провайдеров не смешиваются, а выбранные адреса дополнительно проверяются по TCP:443. Для всех поддоменов (динамические CDN вроде `*.cdninstagram.com`, `*.fbcdn.net`, `*.ttwcdn.com`, `*.steamstatic.com`) добавляются правила NRPT. При остановке движка hosts и NRPT откатываются. Это лечит ситуацию «DNS вернул недоступный IP», из-за которой Instagram не открывался даже с обходом DPI.
- **34 сервиса и 63 цели проверки.** Добавлены Instagram, Threads, X, TikTok, Telegram, Steam, Twitch, Epic Games, Riot Games, League of Legends, Valorant, GOG, Battle.net, EA App, Ubisoft Connect, Rockstar Games, WhatsApp, Signal, Element, Matrix, Reddit, Bluesky, Pinterest, Tumblr, SoundCloud, GitHub, Notion, Figma, Canva и др. В блоке «Сервисы» на главной появилась кнопка **«Настроить»**: каждый сервис включается и выключается отдельно. Выключенные сервисы скрыты из проверок, истории, авто-реакции и автоподбора, а их домены исключаются из активных списков движка и DNS-обхода — трафик идёт напрямую.
- **TikTok в один клик (Xray).** Карточка **TikTok** на главной: приложение само подбирает рабочий зарубежный сервер из публичных списков, поднимает локальный Xray, проверяет доступность TikTok и прописывает системный PAC — через прокси идёт только трафик TikTok, остальные сайты открываются напрямую. При потере соединения сервер подбирается заново, при выключении настройки прокси восстанавливаются.
- **Профиль Telegram по IP-подсетям** добавлен во все 25 пресетов (`ipset-telegram.txt`), список «Telegram (IP-подсети)» виден в «Списках».
- **Обновлённые списки и цели:** `list-main.txt` расширен с 60 до 220 доменов, из `list-exclude.txt` убраны Steam/Twitch/Epic/Riot и другие сервисы, чтобы они обрабатывались, обновлены цели проверки.
- **Быстрый автоподбор** (двухэтапный отбор с ранним отсечением слабых профилей) и сохранение последнего отчёта в `core/strategy-tests.json` — результаты теста профилей видны после перезапуска.
- **Мгновенный авто-обход без серии переключений:** при блокировке нового домена из `list-auto.txt` сначала ищется рабочий IP через DoH (AdGuard в приоритете, Cloudflare/Google — резерв) и применяется динамический DNS-обход (`core/dns-bypass-dynamic.json`) без перезапуска движка; если нужен другой профиль — перебираются максимум 3 кандидата (сначала уже сработавший для сервиса профиль, затем лучшие по последнему тесту), DNS-обход удерживается, а промежуточные «Защита выключена/включена» не попадают в уведомления.
- **Улучшенная проверка доступности:** HealthCheck использует DoH при DNS-подмене (loopback-ответы) и статические IP для Telegram, поддерживает `failFast` для быстрого автоподбора.
- **Исправлено в 3.1.0:** DoH-резолвер больше не смешивает ответы Cloudflare/Google (с блокируемыми IP `157.240.205.x`) с рабочими IP AdGuard — из-за этого в первом тесте Threads/Instagram/WhatsApp не открывались без VPN; запись `hosts` повторяется при занятости файла (EBUSY), чтобы временный блок гарантированно удалялся после остановки движка; пересобран модуль `healthCheck.js` без дублирования кода.

</details>

<details>
<summary>Что было в 3.0.0</summary>

- **Автоподбор перепроверяет выученные домены.** При каждом запуске движка `AutoBypass` проверяет домены из `list-auto.txt`, для которых нет записи в `auto-bypass.json` (например, `www.instagram.com`), и домены с давней ошибкой. Успешные домены зря не дёргаются, а очередь ждёт запуска движка, если он ещё выключен.
- **Проверка TCP-доступности IP перед перебором стратегий.** Если ни один IP домена не принимает TCP-соединение на порту 443, движок не перезапускается: в журнал пишется понятная причина (блокировка по IP или проблема DNS), а в `auto-bypass.json` сохраняется признак `unreachable`. В списке кандидатов `Stealth II` и `Stealth III` подняты выше.
- **Диагностика Instagram различает «IP недоступен».** В `Сеть → Обрывы связи и Instagram` при недоступном IP показывается адрес из DNS и пояснение, что обход DPI не поможет и нужен VPN или другой DNS.
- **Домены Instagram / Facebook (Meta)** (`instagram.com`, `cdninstagram.com`, `facebook.com`, `fbcdn.net`) добавлены в `list-popular.txt` и обходятся сразу, не дожидаясь автодетектора.

</details>

Подробности — в [описании выпуска 3.1.8](docs/RELEASE_NOTES_v3.1.8.md) и [истории изменений](docs/CHANGELOG.md).

---

## ✨ Возможности

### 🚀 Обход DPI и автоподбор стратегий

- **Движок zapret2 v1.0.9** (`winws2` + WinDivert 2.2.2), 25 встроенных пресетов, включая «Авто-обход (сайты и игры)» (выбран по умолчанию).
- **Авто-детектор блокировок (`--hostlist-auto`)**: движок сам определяет заблокированный домен и дописывает его в `list-auto.txt`, после чего применяет стратегию обхода.
- **AutoBypass** следит за авто-списком и проверяет доступность новых и выученных доменов. Начиная с 3.1.6 встроенный профиль «Авто» дополнительно учитывает полные проверки сервисов. За один подбор проверяются до трёх разных правил HTTPS. Пауза между подборами одного правила — 10 минут, общий лимит — шесть подборов в час. При обнаружении игры или программы для трансляции подбор откладывается на пять минут.
- **Защита от ложного перебора**: проверка TCP:443 по всем IP домена (2,5 с) — при недоступном IP перебор стратегий не запускается, а в журнал пишется причина. Сбои классифицируются (DNS/TCP/TLS/тайм-аут/HTTP-политика/captive portal), одиночный сбой перепроверяется, а сбои контрольных сайтов, 5xx и общая сетевая авария не запускают подбор. Правила «Авто» хранят историю проверок и автоматически возвращаются к предыдущему/базовому при деградации; сбросить правило или все правила и запустить проверку можно в **Система → Диагностика**. В настройках появился переключатель «Автоподбор правил „Авто“» (по умолчанию включён; при выключении остаются только базовые правила).
- **Голос Discord:** очередь WinDivert не загружается пакетами RTP/RTCP и короткими UDP-пакетами к голосовым и медиапортам; в голосовых правилах дополнительные отправки ограничены первыми четырьмя исходящими пакетами. Перед фоновым подбором и авто-перезапуском приложение проверяет UDP-сокет Discord (PTB, Canary, Development, Vesktop) и откладывает изменение, пока сокет открыт.
- **Игровые профили**: `GameFilter TCP` / `GameFilter UDP` (известные процессы, `badsum` для UDP и `tcp_ts` для TCP) и пустой профиль `Anti-Cheat (без вмешательства)` для процессов популярных анти-читов (EAC, BattlEye, Vanguard, FACEIT, ESEA, PunkBuster, GameGuard, XignCode3, EA AntiCheat, Denuvo, Ricochet и др.).
- **Пауза при AmneziaVPN и обрывах**: фоновые переключения профиля и авто-реакция приостанавливаются, пока активен адаптер AmneziaVPN (и минуту после отключения) или пока не отвечают оба контрольных сайта.
- **DNS-обход (DoH + NRPT + hosts)**: при запущенном движке для доменов из `config/dns-bypass.json` временно подставляются рабочие IP (AdGuard DoH в приоритете, Cloudflare/Google — резерв; адрес проверяется по TLS-сертификату для нужного имени через фиксированный IP, учитывается TTL DNS) и правила NRPT для всех поддоменов, включая динамические CDN Instagram, Facebook, TikTok, Steam и др. Протухшие динамические домены периодически удаляются, кэш DoH сбрасывается при смене сети. Откат автоматический при остановке движка; переключатель — в **Система → Настройки**. IPv6/AAAA в hosts/NRPT не добавляются (используется IPv4).
- **TikTok в один клик**: карточка TikTok на главной подбирает зарубежный сервер через локальный Xray, проверяет доступность TikTok и включает системный PAC только для TikTok; при обрыве сервер подбирается заново.
- **45 сервисов и 82 цели проверки**: Instagram, Threads, X, TikTok, Telegram, Steam, Twitch, Epic Games, Riot Games, League of Legends, Valorant, GOG, Battle.net, EA App, Ubisoft Connect, Rockstar, WhatsApp, Signal, Element, Matrix, Reddit, Bluesky, Pinterest, Tumblr, SoundCloud, GitHub, Notion, Figma, Canva, AI-сервисы (ChatGPT, Claude, Perplexity, Gemini), Netflix, Spotify, Prime Video, Disney+, Proton, Microsoft/Outlook/Teams, iCloud, PlayStation, Xbox, Nintendo и публичные DNS. Кнопка **«Настроить»** в блоке «Сервисы» позволяет выключить любой сервис — его трафик пойдёт напрямую, мимо движка и DNS-обхода.

### 🛡 Скрытый драйвер

- Режим **«Драйвер: обычный / скрытый»** переключает движок на переименованную сборку WinDivert: служба `NetFltr01`, файл `NetFltr0164.sys`, DLL `NetFltr01.dll`, движок `zaiq-engine-stealth.exe`. Подписанный драйвер остаётся оригинальным (байт-в-байт), меняются только имена службы/файла/DLL и экспортов; при остановке движка служба скрытого драйвера останавливается.
- Помогает, когда анти-чит или другая программа блокирует WinDivert по имени службы/файла/DLL. Это не обход ядровых проверок анти-читов — для игр с ядровыми анти-читами используйте отдельный шлюз/роутер.

### 🌐 Списки доменов

- `list-popular.txt` — готовый встроенный список **Telegram / X (Twitter) / Instagram / Facebook (Meta)**: домены и поддомены обходятся сразу, не дожидаясь автодетектора.
- `list-main.txt` (220 доменов), `list-google.txt`, `list-exclude.txt`, `ipset-telegram.txt` и пользовательские списки `*-user.txt`, редактируемые прямо в приложении (`Списки`). В базовые пресеты добавлен профиль **Telegram** по IP-подсетям дата-центров Telegram.
- Авто-список `list-auto.txt` — read-only, ведётся движком; приложение гарантирует его существование и не затирает выученные домены.

### 📡 Сеть и диагностика

- **Обрывы связи и Instagram** (`Сеть`, `Ctrl+5`): серия из 5 HTTPS-проверок `www.instagram.com`, `example.com` и `www.microsoft.com` с паузой 15 секунд. Стадии: `HTTP`, `DNS`, `IP недоступен` (TCP не устанавливается), `TLS`, `тайм-аут`, `нет ответа`. Журнал состояния адаптера AmneziaVPN — до 40 изменений за сеанс.
- **Контроль соединения** (по желанию): наблюдение за `example.com` и `www.microsoft.com` с интервалом 30/60/300 с, журнал до 100 событий обрывов, экспорт JSON.
- **IPv4 / IPv6**: раздельные HTTPS-проверки по каждому протоколу, показ MTU активных адаптеров.
- **Трафик и качество связи**: счётчики Windows по адаптерам (Ethernet, Wi-Fi, VPN), график скорости, пинг до `1.1.1.1` (5 или 20 запросов), джиттер, процент пропусков, сводка последнего игрового сеанса, память по процессам Electron.
- **Проверка доступности сервисов**: 63 цели по 34 категориям (Discord, YouTube, Google, Cloudflare, Instagram, Telegram, Threads, X, TikTok, Steam, Twitch, Epic Games, Riot Games, League of Legends, Valorant, GOG, Battle.net, EA App, Ubisoft Connect, Rockstar, WhatsApp, Signal, Element, Matrix, Reddit, Bluesky, Pinterest, Tumblr, SoundCloud, GitHub, Notion, Figma, Canva, публичные DNS) с историей, категориями и рейтингом профилей за 1/7/30 дней. Выключенные сервисы не участвуют в проверках, истории, авто-реакции и автоподборе.
- **Диагностика**: журнал движка (до 2000 записей), сведения о драйвере и правах, аварийная остановка движка (`Ctrl+Alt+Z`), экспорт отчёта без секретов.

### 🎨 Интерфейс

- Современный интерфейс на **React + TypeScript** (Vite) с прежним классическим интерфейсом в качестве запасного (`?classic`).
- Разделы: **Главная**, **Профили**, **Списки**, **Система** (Диагностика, Настройки, Помощь, О приложении), **Сеть**, **Параметры**. Переключение — `Ctrl+1…6`; командная палитра — `Ctrl+K`; центр управления — `Ctrl+,` / кнопка «Центр»; мини-режим — `Ctrl+M`.
- **Семь палитр**: Phantom, Ocean, Matrix, Crimson, AMOLED, Arctic, Sakura — с предпросмотром и отменой, акцентный цвет, прозрачность, плотность карточек, энергосбережение, светлая/тёмная тема «как в Windows».
- **Настройка главной**: перетаскивание и скрытие блоков, собственная обложка (PNG/JPEG/WebP до 10 МиБ, хранится локально), свечение кнопки питания, анимации появления.
- **Русский и английский (бета)** языки интерфейса.
- **Трей и окно**: запуск сразу в трей, программная отрисовка, автовыгрузка скрытого окна через 5/15/30 минут, явная выгрузка окна в трей, защита несохранённых черновиков.
- **Режим «Играю»**: ручной или автоматический (по списку процессов игр) — блокирует перезапуск движка и фоновые проверки, отключает анимации и уведомления, показывает сводку трафика после выхода.
- **Центр уведомлений** с историей, звуком и режимом «не беспокоить», проверка новой версии через GitHub, экспорт диагностического отчёта.

### ✈️ Telegram-прокси и роутер

- **TgWsProxy v1.12.0** (Flowseal, MIT) встроен в приложение: локальный MTProto-over-WebSocket прокси на `127.0.0.1:1443`, кнопка «Подключить Telegram» (ссылка `tg://proxy?...`), настройка порта и автозапуска, перезапуск, копирование ссылки. Быстрый доступ — в панели быстрых действий (плавающая кнопка слева от колонки уведомлений).
- **Роутер по SSH**: переключение обхода на OpenWrt/Entware (`zaiq-router`), TOFU-проверка SSH-ключа, автоопределение модели роутера по веб-интерфейсу/SSH-баннеру/MAC (TP-Link, Keenetic, OpenWrt, ASUS, MikroTik, Zyxel, D-Link и др.), хранение пароля через Windows DPAPI. Инструкция — в [`router/README.md`](router/README.md).

### 🛡 Надёжность, данные и обновления

- Настройки пишутся последовательно и атомарно; при повреждении `settings.json` используется `.last-good`, параметры интерфейса — из `desktop-v2.json.bak`.
- Снимки настроек, профилей и списков: ручные и ежедневная автокопия; восстановление из снимка.
- Проверка целостности файлов по `integrity.json` и SHA-256 `PzMonitor.exe` перед запуском монитора.
- Проверка SHA-256 скачанного установщика/архива без запуска файла.
- **Параметры → Обновления → Уведомлять о новых версиях.** По умолчанию PhantomZaiq проверяет стабильные релизы на GitHub через 15 секунд после запуска и каждые 6 часов, включая работу в трее. При ошибке подключения повторяет запрос через 30 минут. Фоновые проверки приостановлены при аварийном запуске и в режимах «Играю» и «Не беспокоить».
- В открытом окне появляется карточка новой версии, в трее — уведомление Windows и пункт меню. Закрытие карточки скрывает эту версию. Кнопка «Открыть релиз» ведёт на страницу версии. Скачивание и установка выполняются вручную. В параметрах можно создать снимок перед переходом к релизу.
- **Portable-версия**: обновление и откат скриптом [`scripts/portable_update.py`](scripts/portable_update.py) с сохранением пользовательских данных.
- Мастер установки сохраняет при обновлении `settings.json`, `profiles.json`, `list-auto.txt`, `list-*-user.txt`, `ipset-exclude-user.txt`. После распаковки он проверяет контрольные суммы установленных файлов приложения.

---

## 🖼 Скриншоты

| Главная | Сеть и диагностика |
| --- | --- |
| ![Главная](docs/screenshots/dashboard-3.1.5.png) | ![Сеть](docs/screenshots/network-3.1.5.png) |

| Обрывы связи и Instagram | Журнал обрывов и IPv4/IPv6 |
| --- | --- |
| ![Проверка Instagram](docs/screenshots/connection-3.1.5.png) | ![Журнал обрывов](docs/screenshots/outages-3.1.5.png) |

| Система и настройки | Настройка главной страницы |
| --- | --- |
| ![Система](docs/screenshots/system-3.1.5.png) | ![Редактор главной](docs/screenshots/editor-3.1.5.png) |

| Своя обложка на главной | Светлая палитра Arctic |
| --- | --- |
| ![Обложка](docs/screenshots/custom-3.1.5.png) | ![Arctic](docs/screenshots/arctic-3.1.5.png) |

> Скриншоты сделаны автоматическими тестами интерфейса с тестовыми данными (без запуска сетевого движка).

---

## 📥 Установка

Уже пользуетесь PhantomZaiq? См. [как обновить установленную или Portable-версию с сохранением данных](docs/RELEASE_NOTES_v3.1.9.md#как-обновиться).

1. Скачайте последние файлы из [Releases](https://github.com/JarzyUndead/PhantomZaiq/releases/latest):
   - [**`PhantomZaiq-Setup-3.1.9.exe`**](https://github.com/JarzyUndead/PhantomZaiq/releases/download/v3.1.9/PhantomZaiq-Setup-3.1.9.exe) — установщик (WPF и NSIS, ~114 МиБ);
   - [**`PhantomZaiq-Portable-3.1.9.zip`**](https://github.com/JarzyUndead/PhantomZaiq/releases/download/v3.1.9/PhantomZaiq-Portable-3.1.9.zip) — Portable-версия (~147 МиБ);
   - файлы **`.sha256`** — контрольные суммы для проверки.
2. Запустите установщик, подтвердите UAC, примите лицензию и выберите папку (по умолчанию `C:\Program Files\PhantomZaiq`). Portable распакуйте в отдельную папку с правами записи.
3. Запустите **PhantomZaiq** (приложение само запросит права администратора — они нужны сетевому движку и драйверу).

> **Требования:** Windows 10/11 x64, для мастера установки — .NET Framework 4.8 и права администратора. Сборка не подписана — SmartScreen может показать предупреждение.

<p align="center">
  <img src="docs/installer-preview.png" alt="Установщик PhantomZaiq" width="86%" />
</p>

---

## 🚀 Быстрый старт

1. Запустите **PhantomZaiq** от имени администратора. На главной выберите профиль **«Авто-обход (сайты и игры)»** и нажмите кнопку питания.
2. Откройте нужный сайт. Первое обращение к неизвестному заблокированному домену может завершиться ошибкой — движок добавит домен в `Списки → Авто-список`, после чего обход применится. Обновите страницу.
3. Если сайт не открывается через «Авто-обход», нажмите **Сервисы → Проверить**. Начиная с 3.1.6 встроенный «Авто» сохраняет проверенное правило для проблемного сервиса. Ход подбора виден в **Система → Диагностика → Журнал**.
4. Если в `Сеть → Обрывы связи и Instagram` проверка показывает **«IP недоступен»** при выключенном движке, значит DNS вернул недоступный IP. При запущенном движке **DNS-обход** (по умолчанию включён) сам подставляет рабочие IP из DoH и правила NRPT; если он отключён в **Система → Настройки** — включите его, используйте AmneziaVPN или смените DNS.
5. **TikTok**: на главной нажмите **«Включить TikTok»** в карточке TikTok — приложение подберёт зарубежный сервер, поднимет локальный Xray и откроет TikTok в браузере; через прокси идёт только трафик TikTok. Кнопка «Выключить» вернёт системные настройки прокси.
6. **Telegram**: в панели быстрых действий (кнопка внизу справа, левее уведомлений) убедитесь, что прокси включён, и нажмите кнопку подключения — Telegram откроет ссылку `tg://proxy`. Порт и автозапуск настраиваются в **Параметры → Telegram-прокси**.
7. **Роутер**: нажмите шестерёнку в панели быстрых действий — приложение определит роутер и проверит SSH. Инструкция — в [`router/README.md`](router/README.md).

---

## ⌨️ Горячие клавиши

| Клавиши | Действие |
| --- | --- |
| `Ctrl+1` … `Ctrl+6` | Главная, Профили, Списки, Система, Сеть, Параметры |
| `Ctrl+K` | Командная палитра |
| `Ctrl+M` | Мини-режим (компактное окно поверх других) |
| `Ctrl+,` | Центр управления |
| `Ctrl+Alt+Z` (резерв: `Ctrl+Shift+Z`, `Ctrl+Alt+Shift+Z`) | Аварийная остановка сетевого движка |
| `Ctrl+Alt+P/Q/J/M` | Настраиваемое сочетание для показа окна (Параметры → Внешний вид) |

---

## 📂 Где хранятся данные

| Что | Где |
| --- | --- |
| Настройки движка | `resources\core\settings.json` (+ `.last-good`) |
| Пользовательские профили | `resources\core\profiles.json` |
| Изученные домены и исходы автоподбора | `resources\runtime\lists\list-auto.txt`, `resources\core\auto-bypass.json` |
| История проверок | `resources\core\history.json` |
| Снимки настроек и списков | `resources\core\snapshots\` |
| Настройки роутера (пароль зашифрован DPAPI) | `resources\core\router.json` |
| Настройки Telegram-прокси | `resources\core\tgws.json`, `resources\tgws\TgWsProxy_data\` |
| Параметры интерфейса (темы, трей, язык, обложка) | `%APPDATA%\PhantomZaiq\desktop-v2.json` (+ `.bak`, `.previous`) |
| Журнал обрывов | `%APPDATA%\PhantomZaiq\outages.json` |
| Portable-данные | `resources\portable-data\` |

Установщик сохраняет пользовательские файлы (`settings.json`, `profiles.json`, `list-auto.txt`, `list-*-user.txt`, `ipset-exclude-user.txt`) при обновлении. Перед экспериментами полезно сделать снимок в **Параметры → Данные и восстановление**.

---

## 🛠 Сборка из исходников

**Что нужно:** Windows 10/11 x64, .NET Framework 4.8, Node.js 24+ и npm, Python 3.12+ с Pillow, NSIS 3 (для этого выпуска использовалась 3.13; путь к `makensis.exe` можно передать параметром `-Makensis`), папка с готовой средой Electron (например, установленная копия PhantomZaiq) для упаковки установщика.

```powershell
# 1. Зависимости
cd app-extracted
npm install --omit=dev --ignore-scripts --no-audit --no-fund
cd ..\ui
npm ci
npx playwright install chromium --only-shell
cd ..

# 2. Сборка интерфейса, PzMonitor.exe, манифеста целостности, selftest и app.asar
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -NoDeploy

# 3. Тесты интерфейса (26 сценариев Playwright)
npm --prefix ui test

# 4. Установщик и Portable (режим -Release дополнительно запускает Playwright)
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -Release -InstalledDir "C:\путь\к\Electron-среде"

# 5. Проверка релиза и тесты Portable-обновления
python scripts\check-release.py
python -B scripts\test_portable_update.py

# Альтернатива: только пересобрать установщик из готового build\app.asar
powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1 -SourceInstallDir "C:\путь\к\Electron-среде"
```

- `scripts\build.ps1` без `-NoDeploy`/`-Release` дополнительно копирует собранные файлы в `-InstalledDir` (по умолчанию `%USERPROFILE%\Desktop\Zaiq`). Для `Program Files` используйте установщик.
- Для подписи установщика можно передать `-CertificateThumbprint <отпечаток>` в `build-installer.ps1`; без него сборка не подписана, SHA-256 считается после сборки.
- Скрытый комплект драйвера пересобирается скриптом `python scripts\build-stealth-driver.py` (в репозитории уже лежат готовые `NetFltr01.dll`, `NetFltr0164.sys`, `zaiq-engine-stealth.exe`).
- **CI:** [`.github/workflows/windows.yml`](.github/workflows/windows.yml) на каждый push/PR собирает интерфейс, `PzMonitor.exe`, манифест целостности, запускает `selftest` и Playwright, упаковывает `app.asar`. Ручной запуск с `installer=true` собирает установщик на self-hosted runner `phantomzaiq-build` (нужна переменная `PZ_RUNTIME`).

### Тесты

| Команда | Что проверяет |
| --- | --- |
| `node scripts/selftest.js` | Пресеты и списки, скрытый драйвер, `AutoBypass` (3.0.0), DNS-обход (включая динамические домены), маршрутизация сервисов, быстрый `AutoBypass` (DNS-first, тихий перебор, память сервисов), TikTok, `StrategyTestStore`, роутер, TgWsProxy, preload/main, ребрендинг, версии |
| `node scripts/workspace-test.js` | Сервисы рабочего стола, настройки, история, обрывы, `connectivity` (стадия `tcp`), профили, снимки, DPAPI |
| `node --test scripts/regression.test.js` | Регрессионные тесты обновлений, сетевых компонентов, журнала, истории и сохранения данных |
| `npm --prefix ui test` | Сценарии Playwright с моделью IPC, включая уведомления, настройки и журнал |
| `python scripts\check-release.py` | SHA-256 установщика и Portable, CRC ZIP, совпадение `app.asar`, `integrity.json` |
| `python -B scripts\test_voice_filter.py` | Фильтр голоса Discord для 25 профилей: RTP/RTCP, короткие пакеты, STUN и определение IP (без запуска драйвера) |
| `python -B scripts\test_portable_update.py` | Обновление с 3.1.0 и 3.1.6 до текущей сборки Portable и откат с проверкой данных |

---

## 🗂 Структура репозитория

```
app-extracted/        Electron-часть: main.js, preload.js, services/*, собранный рендерер (classic + v2)
ui/                   Исходники нового интерфейса (React + TypeScript + Vite) и Playwright-тесты
resources/            Конфигурация (presets.json, targets.json, service-domains.json, dns-bypass.json), списки, Lua-скрипты, движок, драйверы, Xray (TikTok), TgWsProxy, иконки
router/               zaiq-router (OpenWrt/Entware) и инструкция для кнопки «Роутер»
installer/            Мастер установки WPF (C# и XAML), сценарий NSIS и графика
scripts/              Сборка, тесты, Portable-обновление, генерация ассетов, скрытый драйвер
docs/                 README-графика, скриншоты, CHANGELOG, TECHNICAL, RELEASE_NOTES
.github/              Workflow CI и шаблоны Issue
NOTICE.md             Авторы и сторонние компоненты
CONTRIBUTING.md       Правила участия и разработки
SECURITY.md           Политика безопасности
```

---

## ⚠️ Ограничения

- PhantomZaiq обходит **DPI/SNI-блокировки** (TLS/QUIC/HTTP). Блокировки по IP-адресу решаются DNS-обходом (DoH/NRPT), если провайдер не режет сам IP; при полной недоступности адреса нужен прокси/VPN/шлюз. Если проверка Instagram показывает «IP недоступен» даже с включённым DNS-обходом — включите AmneziaVPN.
- **DNS-обход** изменяет системный `hosts` и добавляет правила NRPT только на время работы движка (нужны права администратора) и откатывает их при остановке; при аварийном завершении временный блок удаляется при следующем запуске.
- **TikTok-обход** использует локальный Xray и публичные бесплатные серверы из сторонних списков: соединение с TikTok идёт через сторонний выходной сервер, скорость и доступность зависят от него. При выключении системные настройки прокси восстанавливаются.
- Первое обращение к неизвестному заблокированному домену может завершиться ошибкой: движку нужно увидеть неудачную попытку, чтобы выучить домен (или домен должен быть в `list-main` / `list-popular`).
- Режим «Авто-обход» перехватывает весь TCP/UDP в обе стороны — нагрузка на CPU выше, чем у обычных пресетов.
- Ядровые анти-читы (Vanguard, EAC, BattlEye и др.) могут реагировать на драйвер WinDivert; скрытый драйвер меняет только имена службы/файла/DLL и не является обходом ядровых проверок. Для игр с такими анти-читами используйте отдельный шлюз/роутер.
- Приложение и движок не подписаны — Windows SmartScreen/UAC может показать предупреждение.
- Используйте приложение ответственно и в соответствии с законодательством вашей страны.

---

## 🙏 Авторы и благодарности

- **JarzyUndead** — разработчик форка PhantomZaiq — [github.com/JarzyUndead](https://github.com/JarzyUndead)
- **Andrey Morozov (andmz)** — автор оригинального Zaiq — [GitHub](https://github.com/zaibat228) · [Telegram-канал Zaiq](https://t.me/+Jg22yTt0EhwyMjli)
- **Flowseal** — автор [TgWsProxy](https://github.com/Flowseal/tg-ws-proxy) (MIT)
- **bol-van** — автор [zapret2](https://github.com/bol-van/zapret2)
- **XTLS / Xray-core** — авторы [Xray-core](https://github.com/XTLS/Xray-core) (MPL-2.0), используется для TikTok-обхода
- **Andrey Morozov (andmz)** — автор оригинального Zaiq 0.7.1: DNS-обход DoH/NRPT, сервисы и переключатели, TikTok-обход, TGzaiqfix, быстрый автоподбор — возможности перенесены и доработаны в PhantomZaiq 3.1.0
- Сообществу zapret и разработчикам WinDivert, Electron, React, ssh2

Полный список — в [`NOTICE.md`](NOTICE.md).

## 📄 Лицензия

Проект является форком Zaiq и распространяется на условиях оригинальной лицензии Zaiq, сохранённой в [`LICENSE`](LICENSE) и [`resources/assets/license.txt`](resources/assets/license.txt), а также на странице «О приложении». Оригинальный автор — **Andrey Morozov (andmz)**; форк **PhantomZaiq** разработан **JarzyUndead** и использует собственное имя, логотип и оформление. Условия лицензий сторонних компонентов (TgWsProxy — MIT, Xray-core — MPL-2.0, zapret2, WinDivert, Electron, React, ssh2 и др.) сохраняются в силе.

---

<details>
<summary><b>English summary</b></summary>

**PhantomZaiq** is a fork of **Zaiq** by [JarzyUndead](https://github.com/JarzyUndead), based on the original Zaiq by Andrey Morozov (andmz). It provides automatic DPI bypass for websites and games (zapret2 v1.0.9, 25 presets, 17 profiles in the auto-tune candidate order, per-domain auto-hostlist), a hidden WinDivert driver build (`NetFltr01`), a built-in Telegram MTProto-over-WebSocket proxy ([TgWsProxy](https://github.com/Flowseal/tg-ws-proxy) v1.12.0, MIT), a Telegram / X / Instagram domain preset, SSH-based router toggle with router auto-detection, a React + TypeScript UI with seven palettes, and detailed network diagnostics.

**3.1.9 highlights:** Failure classification and false-positive guards for Auto tuning, saved rule lifecycle with automatic rollback and reset/check controls in Diagnostics, TLS-validated DoH addresses with TTL-aware cache and stale dynamic DNS cleanup, eTLD+1 grouping for learned sites, 45 services / 82 targets, and an “Auto-tune Auto rules” setting.

**3.1.8 highlights:** Discord voice traffic skips the WinDivert queue for RTP/RTCP and short keepalive UDP packets, voice desync bursts are limited to the first four outgoing packets, and background rule changes or restarts are postponed while a Discord UDP socket is open.

**3.1.7 highlights:** Faster dashboard and tray startup, quicker profile switching and up to 16 concurrent service checks. The dashboard shows progress and completed services as results arrive.

**3.1.6 highlights:** Auto combines per-service HTTPS rules for Discord, YouTube and Googlevideo, verifies and rolls back changes, shows per-service HTTPS results in the profile test, and adds private Electron RAM figures with a 15-second peak sampler.

**3.1.5 highlights:** a redesigned installer, notifications for stable releases, faster profile loading, lower memory use with large histories, and fixes for settings recovery and Portable upgrades. Downloads and installation remain manual.

**3.0.0 highlights:** auto-tune rechecks previously learned domains on every engine start and skips strategy search when no resolved IP accepts TCP:443; the Instagram comparison check reports an "IP unreachable" stage; Instagram/Facebook (Meta) domains were added to `list-popular.txt`.

Download the installer or Portable archive from [Releases](https://github.com/JarzyUndead/PhantomZaiq/releases/latest). Build instructions and tests are in the Russian section above and in [`docs/TECHNICAL.md`](docs/TECHNICAL.md).

</details>
