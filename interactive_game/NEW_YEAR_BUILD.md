# Новогодний выпуск

Экран ведущего открывается из `interactive_game/host.html` через локальный сервер проекта. Внутри экрана используется плеер Хроник. Для запуска звука нажмите «Начать просмотр» в плеере.

Исходный текст находится в `docs/guardians_edition/NEW_YEAR_2027_SPECIAL_SCRIPT.md`. Сборщик использует изображения из `media/visual/generated/NewYear2027`, скриншоты из `media/slack_screenshots/new_year_2027` и записи Geremy из `media/interactive/new_year_2027/voice`.

Из корня проекта пересборка существующих материалов выполняется командами

```powershell
node interactive_game/build_chronicles_new_year.mjs
python tools/chronicles/validate_project.py --project repo/src/chronicles/new-year-project.md --manifest repo/src/chronicles/new-year-build-manifest.json
Set-Location repo
npm.cmd run typecheck
npm.cmd exec -- vite build --config vite.new-year.config.ts --configLoader native
```

Если текст изменился, проверка покажет отсутствующие записи. После разрешения на передачу нового текста в ElevenLabs запустите из корня `python interactive_game/record_new_year_voice.py --approved` и повторите сборку. Без флага запись не запускается.

Поменять вопросы без этого сборщика и без новой озвучки: [HOW_TO_CHANGE_QUESTIONS.md](../docs/guardians_edition/HOW_TO_CHANGE_QUESTIONS.md). После каждого запуска `build_chronicles_new_year.mjs` таблицу нужно применить снова.
