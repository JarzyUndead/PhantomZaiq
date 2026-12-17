<p align="center">
  <img src="docs/banner.png" alt="PhantomZaiq" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/JarzyUndead/PhantomZaiq/releases/latest"><img src="https://img.shields.io/badge/version-1.1-a06be8?style=for-the-badge" alt="version" /></a>
  <img src="https://img.shields.io/badge/Windows-10%2F11%20x64-a06be8?style=for-the-badge&logo=windows11&logoColor=white" alt="Windows" />
  <a href="https://github.com/zaibat228"><img src="https://img.shields.io/badge/fork%20of-Zaiq-a06be8?style=for-the-badge" alt="fork of Zaiq" /></a>
  <img src="https://img.shields.io/badge/Telegram%20proxy-TgWsProxy%201.12.0-a06be8?style=for-the-badge&logo=telegram&logoColor=white" alt="TgWsProxy" />
  <a href="https://github.com/JarzyUndead"><img src="https://img.shields.io/badge/author-JarzyUndead-a06be8?style=for-the-badge&logo=github&logoColor=white" alt="author" /></a>
</p>

# PhantomZaiq

**PhantomZaiq** — форк приложения **Zaiq** для Windows: авто-обход DPI-блокировок для сайтов и игр, встроенный Telegram-прокси (TgWsProxy) и управление обходом на роутере по SSH.

> **Разработчик форка:** [JarzyUndead](https://github.com/JarzyUndead)
> **Оригинальный проект:** Zaiq — автор [Andrey Morozov (andmz)](https://github.com/zaibat228) · [GitHub](https://github.com/zaibat228) · [Telegram-канал Zaiq](https://t.me/+Jg22yTt0EhwyMjli). PhantomZaiq сделан на базе оригинального Zaiq; авторство и оригинальная лицензия сохранены.

---

## ✨ Возможности

- 🚀 **Авто-обход сайтов**: движок zapret2 v1.0.9 сам определяет заблокированные домены через `--hostlist-auto` и подбирает рабочую стратегию обхода.
- 🎮 **Игры и анти-читы**: игровые TCP/UDP-правила, исключение процессов популярных анти-читов (EAC, BattlEye, Vanguard, FACEIT и др.), безопасные фейковые пакеты (`badsum`, `tcp_ts`).
- ✈️ **Встроенный Telegram-прокси**: [TgWsProxy v1.12.0](https://github.com/Flowseal/tg-ws-proxy) (Flowseal, MIT) запускается вместе с приложением; в настройках ⚙ можно менять порт, автозапуск, копировать ссылку и перезапускать прокси.
- 🌐 **Готовый список Telegram / X (Twitter)**: `telegram.org`, `t.me`, `x.com`, `twitter.com`, `twimg.com`, `t.co` и их поддомены обходятся сразу, не дожидаясь автодетектора.
- 🛠 **Кнопка «Роутер»**: управление обходом на роутере по SSH, автоопределение модели роутера и проверка наличия SSH. Для OpenWrt/Entware — готовый помощник `zaiq-router`.
- 🎨 **Фиолетовая тема и иконка-призрак**: полностью обновлённый интерфейс, иконки, установщик и страница «О приложении».
- 🖥 **Обновлённый dashboard (1.1)**: широкий экран без пустого пространства, hero-карточка со статистикой, сетка «История + Сервисы», карточки Telegram-прокси, роутера и быстрых действий.
- ⚡ **Оптимизация**: `app.asar` уменьшен с ~29 МБ до ~2.6 МБ, ускорен запуск и снижена фоновая нагрузка.
- 📦 **Красивый установщик**: `PhantomZaiq-Setup-1.1.exe` в фиолетовом стиле (NSIS MUI2) с ярлыками, деинсталлятором и сохранением пользовательских списков при обновлении.

---

## 📥 Установка

1. Скачайте **`PhantomZaiq-Setup-1.1.exe`** со страницы [**Releases**](https://github.com/JarzyUndead/PhantomZaiq/releases/latest).
2. Запустите установщик, подтвердите UAC, примите лицензию и выберите папку установки (по умолчанию `C:\Program Files\PhantomZaiq`).
3. Запустите **PhantomZaiq** от имени администратора.

> Требования: Windows 10/11 x64, права администратора (нужны сетевому движку с WinDivert).

<p align="center">
  <img src="docs/installer-preview.png" alt="Установщик PhantomZaiq" width="86%" />
</p>

---

## 🚀 Быстрый старт

1. Запустите **PhantomZaiq** от имени администратора.
2. На главной странице выберите профиль **«Авто-обход (сайты и игры)»** (он уже выбран по умолчанию) и нажмите **«Включить»**.
3. Откройте нужный сайт. Первое обращение к заблокированному домену может завершиться ошибкой — движку нужно увидеть неудачную попытку, чтобы выучить домен. Обновите страницу — домен появится в `Списки → Авто-список`, и обход применится.
4. Для **Telegram Desktop**:
   - в плавающем виджете справа внизу убедитесь, что горит **«Telegram: прокси ВКЛ»**;
   - нажмите **🔗** рядом — откроется Telegram с предложением подключить прокси `127.0.0.1:1443`, подтвердите.
   - Если хотите настроить вручную: Настройки → Продвинутые → Прокси → MTProto, сервер `127.0.0.1`, порт `1443`, secret — из ссылки, которую открывает 🔗.
5. Для **роутера** нажмите шестерёнку ⚙ в виджете: PhantomZaiq сам определит модель роутера и проверит SSH. Инструкция — в [`router/README.md`](router/README.md).

---

## 🖥 Скриншоты и интерфейс

| Главная страница | Списки | О приложении |
| --- | --- | --- |
| Тёмно-фиолетовая тема, профили, статус движка | Авто-список, Telegram / X, пользовательские списки | Авторы, лицензия, TgWsProxy, GitHub |

*(Скриншоты основного окна можно добавить в `docs/screenshots/` после первой публикации.)*

В правом нижнем углу окна находится плавающий виджет:

- **Telegram: прокси ВКЛ/ВЫКЛ** + кнопка **🔗** — управление встроенным TgWsProxy и подключение Telegram;
- **Роутер: ...** + кнопка **⚙** — состояние роутера, определение модели и настройка SSH.

---

## 🧩 Что внутри

| Компонент | Описание |
| --- | --- |
| `PhantomZaiq.exe` | Electron-приложение с фиолетовой темой и иконкой-призраком |
| `resources/runtime/bin/zaiq-engine.exe` | zapret2 v1.0.9 (winws2) + WinDivert — DPI-обход |
| `resources/config/presets.json` | 25 пресетов, включая «Авто-обход (сайты и игры)» |
| `resources/runtime/lists/list-popular.txt` | Встроенный список Telegram / X (Twitter) |
| `resources/tgws/TgWsProxy.exe` | Telegram MTProto-over-WebSocket прокси v1.12.0 |
| `resources/router/zaiq-router` | Помощник переключения обхода на OpenWrt/Entware |
| `installer/` | Исходник установщика NSIS + графика |

Подробное техническое описание изменений форка — в [`docs/TECHNICAL.md`](docs/TECHNICAL.md).

---

## 🛠 Сборка из исходников

> Для сборки нужны Node.js, Python 3 + Pillow, NSIS 3.11 и уже установленная рабочая копия приложения (Electron runtime берётся из неё).

```powershell
cd app-extracted
npm install --omit=dev        # ssh2 (рендерер уже собран в dist/renderer)
cd ..

# Проверка и упаковка app.asar + обновление установленной копии
powershell -ExecutionPolicy Bypass -File scripts\build.ps1

# Сборка установщика PhantomZaiq-Setup-1.1.exe
powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1
```

Полезные скрипты:

- `scripts/patch-presets.mjs` — генерация/патч пресетов (авто-хостлист, игры, анти-читы, `list-popular`);
- `scripts/rebrand-renderer.mjs`, `scripts/rebrand-electron.mjs` — ребрендинг и фиолетовая палитра;
- `scripts/apply_icons.py` — установка иконки-арта во все форматы;
- `scripts/make_installer_assets.py`, `scripts/make_docs_assets.py` — графика установщика и документации;
- `scripts/selftest.js` — самопроверка логики без запуска движка.

Структура репозитория:

```
app-extracted/        исходники Electron-части (dist/electron, dist/renderer)
resources/            конфиги, списки, Lua-скрипты движка, TgWsProxy, иконки
router/               zaiq-router и инструкция для кнопки «Роутер»
installer/            installer.nsi, welcome.bmp, header.bmp, license.rtf
scripts/              сборка, ребрендинг, генерация ассетов, self-test
docs/                 баннеры, TECHNICAL.md, CHANGELOG.md, RELEASE_NOTES
NOTICE.md             авторы и сторонние компоненты
```

---

## 🙏 Авторы и благодарности

- **JarzyUndead** — разработчик форка PhantomZaiq — [github.com/JarzyUndead](https://github.com/JarzyUndead)
- **Andrey Morozov (andmz)** — автор оригинального Zaiq — [GitHub](https://github.com/zaibat228) · [Telegram-канал Zaiq](https://t.me/+Jg22yTt0EhwyMjli)
- **Flowseal** — автор [TgWsProxy](https://github.com/Flowseal/tg-ws-proxy) (MIT)
- **bol-van** — автор [zapret2](https://github.com/bol-van/zapret2)
- Сообществу zapret и разработчикам WinDivert/Electron/ssh2

Полный список — в [`NOTICE.md`](NOTICE.md).

---

## 📄 Лицензия

Проект является форком Zaiq и распространяется на условиях оригинальной лицензии Zaiq, сохранённой в [`resources/assets/license.txt`](resources/assets/license.txt) и на странице «О приложении». Оригинальный автор — **Andrey Morozov (andmz)**; форк **PhantomZaiq** разработан **JarzyUndead** и использует собственное имя, логотип и оформление. Условия лицензий сторонних компонентов (TgWsProxy — MIT, zapret2, WinDivert, Electron и др.) сохраняются в силе.

## ⚠️ Ограничения

- PhantomZaiq обходит **DPI/SNI-блокировки**. Блокировки по IP-адресу или на стороне сервера DPI-обходом не решаются — нужен прокси/VPN/шлюз.
- Ядровые анти-читы могут реагировать на драйвер WinDivert; для игр с такими анти-читами используйте отдельный шлюз/роутер с обходом.
- Приложение и движок не подписаны — Windows SmartScreen может показать предупреждение.
- Используйте приложение ответственно и в соответствии с законодательством вашей страны.

---

<details>
<summary><b>English summary</b></summary>

**PhantomZaiq** is a fork of **Zaiq** by [JarzyUndead](https://github.com/JarzyUndead), based on the original Zaiq by Andrey Morozov (andmz). It provides automatic DPI bypass for websites and games (zapret2 v1.0.9), a built-in Telegram MTProto-over-WebSocket proxy ([TgWsProxy](https://github.com/Flowseal/tg-ws-proxy) v1.12.0, MIT), a Telegram/X domain preset, SSH-based router toggle with router auto-detection, a purple ghost-themed UI, and a custom NSIS installer.

Download the installer from [Releases](https://github.com/JarzyUndead/PhantomZaiq/releases/latest).

</details>
