# Авторы и сторонние компоненты PhantomZaiq

## PhantomZaiq

PhantomZaiq — форк приложения **Zaiq**.

- **Разработчик форка:** JarzyUndead — https://github.com/JarzyUndead
- **Оригинальный проект:** Zaiq — автор **Andrey Morozov (andmz)**, GitHub: https://github.com/zaibat228, Telegram-канал: https://t.me/+Jg22yTt0EhwyMjli

PhantomZaiq создан на базе оригинального Zaiq с сохранением авторства, оригинальной лицензии и упоминания автора. Оригинальный текст лицензии Zaiq находится в [`resources/assets/license.txt`](resources/assets/license.txt) (в начало добавлена шапка форка, остальной текст не изменён).

## Встроенный Telegram-прокси

- **TgWsProxy v1.12.0** — © Flowseal, лицензия MIT
  - Репозиторий: https://github.com/Flowseal/tg-ws-proxy
  - Релиз: https://github.com/Flowseal/tg-ws-proxy/releases/tag/v1.12.0
  - Бинарный файл: `resources/tgws/TgWsProxy.exe` (SHA256 `859575ced24c65fadfa189bef8c75611f3f0a149633e553320434625fa84d67a`)
  - Текст лицензии: [`resources/tgws/LICENSE.txt`](resources/tgws/LICENSE.txt)

## Сетевой движок и драйверы

- **zapret2 / nfqws2 v1.0.9** — https://github.com/bol-van/zapret2 (в сборке: `resources/runtime/bin/zaiq-engine.exe`, переименованный `winws2.exe`; Lua-скрипты `resources/runtime/lua/`)
- **WinDivert** — https://reqrypt.org/windivert.html (в сборке: `WinDivert.dll`, `WinDivert64.sys`)
- **Cygwin1.dll** — Red Hat / Cygwin (в составе Windows-сборки zapret2)
- **Xray-core** — © XTLS, лицензия MPL-2.0 (https://github.com/XTLS/Xray-core); бинарный файл `resources/runtime/bin/xray.exe`, текст лицензии — [`resources/runtime/bin/XRAY-LICENSE.txt`](resources/runtime/bin/XRAY-LICENSE.txt). Используется для TikTok-обхода (локальный прокси и PAC только для доменов TikTok).

## Благодарности оригинальному Zaiq

PhantomZaiq 3.1.0 включает возможности, впервые реализованные в оригинальном Zaiq 0.7.1 (автор — Andrey Morozov / andmz): DNS-обход DoH/NRPT, карту сервисов и их выключение, TikTok-обход через Xray, быстрый автоподбор и сохранение отчётов, расширенные списки и цели проверки. Реализация перенесена в архитектуру PhantomZaiq и доработана (например, DNS-обход опрашивает несколько DoH-провайдеров и выбирает TCP-доступные IP).

## Прочие компоненты

- **Electron** — MIT License (https://www.electronjs.org)
- **ssh2** — MIT License (https://github.com/mscdex/ssh2)
- **React / React DOM / lucide-react** — MIT License (исходники интерфейса в `ui/`, собранный рендерер в `app-extracted/dist/renderer/v2/`)
- **TypeScript / Vite / Playwright** — лицензии MIT / ISC / Apache-2.0 (инструменты сборки и тестов интерфейса)
- **PzMonitor.exe** — локальный помощник для счётчиков Windows, собирается из `scripts/Monitor.cs` компилятором .NET Framework 4.x

Условия лицензий сторонних компонентов сохраняются в силе и не отменяются лицензией PhantomZaiq/Zaiq. Полный текст оригинальной лицензии Zaiq — в [`resources/assets/license.txt`](resources/assets/license.txt).
