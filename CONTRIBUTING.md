# Contributing to PhantomZaiq

Спасибо за интерес к проекту!

## Как помочь

1. Сообщайте об ошибках через Issue-шаблон **Bug report** (приложите отчёт из «Диагностики»).
2. Предлагайте идеи через **Feature request**.
3. Присылайте Pull Request с исправлениями и улучшениями.

## Разработка

```powershell
cd app-extracted
npm install --omit=dev --ignore-scripts
cd ..

# синтаксис + selftest + сборка app.asar + деплой в установленную копию
powershell -ExecutionPolicy Bypass -File scripts\build.ps1

# сборка установщика (нужен NSIS 3.11)
powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1
```

Перед PR убедитесь, что:
- `scripts/selftest.js` проходит;
- не удалены упоминания авторов (JarzyUndead, оригинальный Zaiq — Andrey Morozov / andmz) и оригинальная лицензия;
- секреты, пароли и токены не попали в коммит;
- тяжёлые артефакты (`dist/`, `build/`, `node_modules/`, `backup-original/`) не добавлены в git.

## Лицензия

Отправляя изменения, вы соглашаетесь с условиями оригинальной лицензии Zaiq (`resources/assets/license.txt`) и лицензиями сторонних компонентов (`NOTICE.md`).
