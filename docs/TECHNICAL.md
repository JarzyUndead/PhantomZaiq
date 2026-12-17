# PhantomZaiq — форк Zaiq (авто-обход сайтов и игр)

**Разработчик форка:** JarzyUndead — https://github.com/JarzyUndead
**Оригинальный проект:** Zaiq — автор Andrey Morozov (andmz), Telegram-канал: https://t.me/+Jg22yTt0EhwyMjli
PhantomZaiq сделан на базе оригинального Zaiq; оригинальная лицензия и упоминание автора сохранены (см. `resources/assets/license.txt` и раздел «О приложении» в самой программе).

## Ребрендинг

- Название приложения: **PhantomZaiq** (окно, трей, уведомления, ярлык, `PhantomZaiq.exe`, «Приложения и возможности» Windows, страница «О приложении» и лицензия).
- Тема: тёмно-фиолетовая с сиреневыми акцентами (палитра взята из иконки-арта: `#a06be8`, `#c49cf7`, фон `#0b0616` / `#100a1f`).
- Иконка: готовый арт пользователя (`PhantomZaiq_from_original_artwork.png`) заменён во всех местах — `assets/icon.png`, `icon.ico`, `tray.png`, `tray-off.png`, `PhantomZaiq.ico`, логотип в интерфейсе и иконка самого `PhantomZaiq.exe` (через `rcedit`).
- В интерфейсе, лицензии и «О приложении» указаны: разработчик форка **JarzyUndead** и ссылка **https://github.com/JarzyUndead**, а также оригинальный автор **Andrey Morozov (andmz)** и проект **Zaiq**.
- Технические имена внутри (`zaiq-engine.exe`, `zaiq-router`, `zaiqAPI`, папка установки `Desktop\Zaiq`) оставлены для совместимости.

## Что изменено

1. **Авто-детектор блокировок на уровне движка (`--hostlist-auto`)**
   - В `resources/config/presets.json` во все пресеты (и в `Domain TLS`, и в `Domain Quic`) добавлен авто-хостлист `runtime/lists/list-auto.txt`.
   - В глобальные аргументы всех пресетов добавлен входящий перехват (`--wf-tcp-in`, `--wf-udp-in`), без него детектор не видит ответы сервера и не может отличить блокировку от нормальной работы.
   - Порог срабатывания: 2 неудачных попытки за 120 секунд, 2 TCP-ретрансмиссии (или 4 исходящих UDP-пакета без ответа). После этого движок сам дописывает домен в `runtime/lists/list-auto.txt`, и следующие запросы к нему обрабатываются стратегией обхода.

2. **Новый пресет «Авто-обход (любой сайт)» (`auto`)**
   - Идёт первым в списке базовых пресетов и выставлен по умолчанию (`core/settings.json`, `DEFAULT_SETTINGS`).
   - Перехватывает весь TCP и UDP в обе стороны (`1-65535`), а авто-профили `Auto TLS` / `Auto QUIC` работают с любым портом (`--filter-tcp=*`, `--filter-udp=*`), то есть ловят TLS/HTTP/QUIC на нестандартных портах.
   - Исключения (`list-exclude.txt`, `list-exclude-user.txt`, `ipset-exclude*.txt`) продолжают работать.
   - Добавлены fallback-профили `Auto TLS (без SNI)` и `Auto QUIC (без SNI)` — обходят TLS/QUIC без имени домена (ECH, IP-литералы).
   - Сохранены профили Discord/YouTube/GameFilter.

3. **Сервис `AutoBypass` (`dist/electron/electron/services/autoBypass.js`)**
   - Следит за `runtime/lists/list-auto.txt` каждые 2 секунды.
   - Когда движок добавил новый заблокированный домен, пишет об этом в журнал приложения, проверяет доступность сайта через текущую стратегию и, если сайт всё ещё не открывается, автоматически перебирает встроенные профили (`auto`, `origin`, `nimbus`, `cascade`, `lab`, `stealth`, `stealth-4`, `lite-prime`, ...), пока не найдёт рабочий.
   - Найденный профиль сохраняется как активный; при неудаче возвращается исходный профиль. Есть пауза 10 минут на повторный перебор одного домена и лимит 12 автоподборов за сессию.
   - Все действия пишутся в «Журнал» (страница «Журнал» в приложении).

4. **Режим игр и защита от анти-читов**
   - Движок обновлён до zapret2 **v1.0.9** (`winws2.exe`, переименован в `zaiq-engine.exe`): в нём появились process-фильтры `--applist` / `--filter-applist` / `--filter-app-status` (оригинальный `zaiq-engine.exe` v1.0.7 их не поддерживал, оригинал лежит в `backup-original/zaiq-engine.exe`).
   - Во все пресеты добавлен глобальный список процессов `--applist=anticheat:...` (EasyAntiCheat, EasyAntiCheat_EOS, BEService/BEClient/BEServer, vgc/vgtray (Vanguard), FACEITClient, ESEAClient, PnkBstrA/B/K, GameGuard/GameMon, XignCode3, EAAntiCheat.GameService, DenuvoAntiCheat, Ricochet, BlackCipher, mhyprot2/3, SGuard64 и др.).
   - Перед игровыми правилами стоит пустой профиль `Anti-Cheat (без вмешательства)` с `--filter-applist=anticheat`: трафик процессов анти-читов не изменяется и не десинхронизируется.
   - `GameFilter TCP` и `GameFilter UDP` починены: раньше они фильтровали порт `12` и пустой `ipset-all.txt` (фактически ничего не делали). Теперь:
     - `GameFilter TCP`: TCP `1024-65535`, только известные процессы (`--filter-app-status=known`), только `unknown`-payload, первые 6 пакетов, `fake` с `tcp_ts=-600000` (сервер/анти-чит отбрасывает фейковые TCP-пакеты по timestamp) + `fakedsplit`.
     - `GameFilter UDP`: UDP `1024-65535`, только известные процессы, только `unknown`-payload, первые 4 пакета, `fake:blob=ACTIVE_GAME:badsum` — фейковый UDP-пакет имеет неверную контрольную сумму и отбрасывается ОС сервера, не доходя до игры/анти-чита, но DPI его видит.
     - Исключения `ipset-exclude`/`list-exclude` применяются через `--import=h`.
   - Веб-профили (`Auto TLS`, `Auto QUIC`, `Auto TLS/QUIC без SNI`) продолжают работать как раньше, поэтому в пресете `auto` («Авто-обход (сайты и игры)») игры получают и обход лаунчеров/голоса/авторизации по доменам, и обход игрового трафика по портам.
   - Пресет `auto` теперь называется «Авто-обход (сайты и игры)» и остаётся выбранным по умолчанию.

5. **Список «Авто-список (выученные сайты)»**
   - В `listManager.js` добавлен read-only список `auto` (`list-auto.txt`): его видно на странице «Списки», туда попадают домены, которые движок выучил сам.
   - При старте приложение гарантирует, что `list-auto.txt` существует и непуст (иначе движок не регистрирует `--hostlist-auto`), но не затирает уже выученные домены.

6. **Кнопка «Роутер» в приложении**
   - В правом нижнем углу окна появляется плавающая кнопка состояния роутера и шестерёнка настроек (внедряется из `preload.js` в Shadow DOM, бандл рендерера не менялся).
   - По нажатию приложение подключается по SSH (`ssh2`) к роутеру и запускает команду включения/выключения обхода; статус опрашивается автоматически (`/usr/local/bin/zaiq-router status` или `pidof nfqws2`).
   - Настройки (хост, порт, пользователь, пароль/SSH-ключ, команды) хранятся в `resources/core/router.json`; по умолчанию интеграция выключена. Пароль в UI не показывается и не затирается пустым полем.
   - В папке `router/` лежит helper `zaiq-router` для OpenWrt/Entware (переключает `/etc/init.d/zapret2` / `zapret` / `S99zapret*` или пользовательские хуки `/etc/zaiq-router/{enable,disable,status}`) и инструкция `router/README.md`.
   - Это позволяет держать обход на роутере (без WinDivert на игровом ПК) и переключать его одной кнопкой из Zaiq.
   - Добавлено автоопределение роутера (шлюз, веб-интерфейс, SSH-баннер): модель/производитель и вердикт «SSH доступен» / «не поддерживается» показываются в виджете и в окне настроек; для стокового TP-Link выводится предупреждение, что встроенного SSH/Linux-обхода нет.

7. **Встроенный Telegram-прокси (TgWsProxy v1.12.0)**
   - В `resources/tgws/` встроен `TgWsProxy.exe` (Flowseal, MIT, https://github.com/Flowseal/tg-ws-proxy/releases/tag/v1.12.0, SHA256 проверен) и его лицензия.
   - В плавающем виджете появилась кнопка **«Telegram: прокси ВКЛ/ВЫКЛ»** и кнопка 🔗 **«Подключить прокси в Telegram»**: она открывает ссылку `tg://proxy?server=127.0.0.1&port=1443&secret=dd…`, после подтверждения в Telegram Desktop весь трафик Telegram идёт через локальный MTProto-over-WebSocket прокси (помогает, когда DPI блокирует Telegram по SNI/IP).
   - `services/tgwsProxyManager.js` сам создаёт portable-конфиг `resources/tgws/TgWsProxy_data/config.json` (случайный secret, порт 1443, без окна первого запуска и проверки обновлений), запускает `TgWsProxy.exe --portable` при старте PhantomZaiq (по умолчанию включён), следит за процессом/портом, переключает по кнопке, останавливает при выходе из приложения и не трогает уже запущенный внешний экземпляр. При занятом порте автоматически берёт следующий свободный (1444…).
   - В «О приложении» добавлена строка об TgWsProxy и авторе Flowseal (MIT).

8. **Красивый установщик `PhantomZaiq-Setup-0.4.0.exe`**
   - Собран на NSIS 3.11 (MUI2, Unicode, LZMA-solid), файл: `zaiq-fork\dist\PhantomZaiq-Setup-0.4.0.exe` (~103 МБ), скрипт — `installer\installer.nsi`, сборка — `scripts\build-installer.ps1`.
   - Фиолетовый стиль PhantomZaiq: иконка-призрак, фиолетовые welcome/header BMP, приветствие с упоминанием JarzyUndead (github.com/JarzyUndead) и оригинала Zaiq — Andrey Morozov (andmz), лицензия в RTF с сохранённой оригинальной лицензией.
   - Страницы: приветствие → лицензия → доп. параметры (ярлык на рабочем столе / в меню «Пуск», состав сборки) → выбор папки (по умолчанию `C:\Program Files\PhantomZaiq`) → установка → финиш с запуском и ссылкой на GitHub.
   - Установщик сохраняет пользовательские данные при обновлении (`settings.json`, `profiles.json`, `list-auto.txt`, `list-*-user.txt`, `ipset-exclude-user.txt`), создаёт ярлыки, запись в «Установка и удаление программ» и собственный деинсталлятор.

9. **Список Telegram / X и оптимизация**
   - Добавлен встроенный `runtime/lists/list-popular.txt` (Telegram: `telegram.org`, `t.me`, `telegram.me`, `telegra.ph`, `graph.org`, `telesco.pe`, `fragment.com`, `tg.dev`, CDN-домены; X/Twitter: `x.com`, `twitter.com`, `t.co`, `twimg.com`, `twttr.com`, `twttr.net`, `ads-twitter.com`, `twvideo.com` и др.). Он подключён к TLS/QUIC-профилям всех пресетов и к `auto`, поэтому эти домены (и поддомены) обходятся сразу, не дожидаясь автодетектора; на странице «Списки» он виден как read-only «Telegram / X (встроенный список)».
   - Удалены неиспользуемые пакеты `node_modules` (`lucide-react`, `react`, `react-dom`, `scheduler` и их зависимости): рендерер уже собран в `dist/renderer`, а main-процессу нужен только `ssh2`. Размер `app.asar` уменьшился с ~29 МБ до ~2.6 МБ, ускорились запуск и установка.
   - Опрос статуса роутера в виджете снижен до раза в минуту; конфиг роутера не перечитывается лишний раз; авторизация SSH стала устойчивее (ключ + пароль одновременно).

## Структура форка

```
zaiq-fork/
  app-extracted/            исходники asar (распакованный dist/electron, dist/renderer, node_modules)
  resources/                изменённые ресурсы (config/presets.json, core/settings.json, runtime/lists/list-auto.txt)
  scripts/patch-presets.mjs генератор presets.json из исходных пресетов
  scripts/selftest.js       самопроверка без движка
  scripts/build.ps1/.cmd    сборка app.asar и установка в C:\Users\egorv\Desktop\Zaiq
  router/                   zaiq-router helper и инструкция для кнопки «Роутер»
  backup-original/          оригинальные app.asar, presets.json, settings.json, zaiq-engine.exe
  build/app.asar            собранный архив
```

## Сборка и установка

```powershell
cd C:\Users\egorv\Desktop\work\zaiq-fork
scripts\build.cmd
```

Скрипт проверяет синтаксис, запускает `selftest.js`, пакует `app-extracted` в `build/app.asar` и копирует:
- `resources/app.asar`
- `resources/config/presets.json`
- `resources/config/targets.json`
- `resources/core/settings.json`
- `resources/runtime/lists/list-auto.txt` (только если файла нет или он пуст)

Пользовательские списки (`list-main-user.txt` и т.д.) не перезаписываются. Перед обновлением закройте Zaiq.

## Как это работает

```
приложение/браузер подключается к заблокированному сайту
        │
        ▼
zaiq-engine (WinDivert) видит TLS ClientHello / HTTP Host / QUIC Initial
        │  домен не в белом/чёрном списке → стратегия пока не применяется
        ▼
детектор фиксирует 2 неудачные попытки за 120 с
        │
        ▼
домен дописывается в runtime/lists/list-auto.txt
        │
        ▼
следующий запрос к домену → применяется стратегия пресета (Auto TLS/Auto QUIC)
        │
        ▼
AutoBypass проверяет сайт; если не помогло — перебирает другие пресеты
и оставляет тот, через который сайт открылся
```

## Ограничения

- Движок `zaiq-engine.exe` требует прав администратора (манифест `requireAdministrator`), поэтому в этой среде его нельзя было запустить и проверить «вживую»; проверены синтаксис, сборка asar, конфигурация, наличие нужных опций в новом движке и логика `AutoBypass`/`ListManager` на моках.
- Анти-чит: трафик известных процессов анти-читов исключён, а фейковые пакеты игровых профилей не доходят до сервера (`badsum` для UDP, `tcp_ts=-600000` для TCP). Но полностью скрыть сам драйвер WinDivert от ядровых анти-читов (Vanguard, EAC, BattlEye) невозможно — если конкретный анти-чит блокирует WinDivert, игру придётся запускать без Zaiq либо обходить блокировку на уровне роутера/провайдера. Список процессов анти-читов можно расширить вручную в `scripts/patch-presets.mjs` (`ANTICHEAT_PROCESSES`) и пересобрать.
- Авто-детектор работает для протоколов, где видно имя домена: TLS (SNI), HTTP (Host), QUIC (SNI), XMPP. Для приложений без имени домена (например, Telegram MTProto по IP, ECH на нестандартном порту, игры) остаются fallback-профили TLS/QUIC без SNI и GameFilter; полностью «слепой» трафик по произвольному IP автоматически обойти нельзя.
- Режим `auto` перехватывает весь TCP/UDP в обе стороны — это выше нагрузка на CPU, чем у обычных пресетов. При проблемах с производительностью можно выбрать обычный пресет: авто-детектор и автоподбор в нём тоже работают (для стандартных портов).
- Первое обращение к заблокированному сайту всё равно завершится ошибкой (движку нужно увидеть неудачные попытки, чтобы выучить домен). После добавления в авто-список сайт открывается при повторном запросе/обновлении страницы.
- Windows SmartScreen/UAC: приложение и движок не подписаны, запускайте от имени администратора.

## Откат

Оригинальные файлы лежат в `backup-original/`. Достаточно скопировать `app.asar` в `C:\Users\egorv\Desktop\Zaiq\resources\app.asar`, `zaiq-engine.exe` — в `resources\runtime\bin\`, а `presets.json`/`settings.json` — обратно в `resources\config` и `resources\core`.
