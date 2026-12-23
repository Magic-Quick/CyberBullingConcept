---
name: oscar-ny2027-art
description: Генерация и доводка арта для игры «Новогодний Оскар Playbox» (2027) в каноничном стиле «Голубой огонёк в IT-кибер-подземелье»: портреты лауреатов за банкетным столом, планы ИИ-Лорда, сценки и концовки, с последующей синхронизацией в 3 местах.
---

# Скилл генерации арта: «Новогодний Оскар Playbox» (`oscar-ny2027-art`)

> **Полные правила стиля и реестр лауреатов:** `media/interactive/new_year_2027/ART_GENERATION_RULES.md` (рабочая копия: `.tmp/playbox-visual/media/interactive/new_year_2027/ART_GENERATION_RULES.md`).  
> **Базовый фасад генерации:** `python F:\AI\image-integration\generate.py --engine gemini` ($0 Google AI Pro).

---

## 1. Когда применять
- Генерация портрета любого лауреата персональной премии «Новогоднего Оскара Playbox».
- Генерация/правка общих сцен, вступления, тоста, планов ИИ-Лорда или финальных концовок шоу.
- Точечная доводка лица, костюма, круглого стола, света или пасхалок на существующем кадре.

---

## 2. Пошаговый протокол работы

### Шаг 1. Сбор входных данных
1. Проверить слот и текст реплики в `.tmp/playbox-visual/game-portal/art-brief/script.json`.
2. **ОБЯЗАТЕЛЬНО прочитать соответствующий эскиз `sb_*.svg`** в `.tmp/playbox-visual/game-portal/art-brief/` (или `media/interactive/new_year_2027/storyboards/`): в каждом эскизе уже заложен конкретный персональный прикол, реквизит и композиция кадра — их нужно бережно перенести в финальный арт (без текстовых табличек-приколов, переводя текстовые пометки эскиза в чистый визуал).
3. Найти реальное фото сотрудника в `media/visual/characters/avatars/` или `media/visual/characters/real/` (если фото нет — сначала запросить у пользователя, не выдумывать лицо!).
4. Подобрать 1–2 стилевых эталона из `media/interactive/new_year_2027/graphics/`:
   - Базовый зал/стол: `ny_oscar_gorin.jpg`, `ny_oscar_tolya_table.jpg`, `ny_oscar_egor.jpg`, `ny_oscar_vika.jpg`.
   - Для сцен с Лордом: `ny_oscar_lord_wide.jpg` / `ai_lord_oscar_host_throne_medium_v5.png`.
   - При нехватке сочности: `media/visual/style_refs/vladimir_ny27_cyber_dungeon/04_ram_christmas_tree.jpg`.

### Шаг 2. Сборка промпта (English Master Template)
Использовать строго английский промпт по следующей структуре:

```text
Create a vibrant 16:9 widescreen cinematic scene in the EXACT hyper-vibrant stylized 3D game-art rendering style and festive IT cyber-dungeon banquet hall aesthetic of Image 2, starring the EXACT person from Image 1 seated at a ROUND Goluboy Ogonyok banquet table in the hall.

SUBJECT & LIKENESS (100% locked to Image 1): Natural semi-realistic adult human proportions (NOT Pixar bobblehead, NOT oversized cartoon eyes, NOT comic outlines). Exact facial likeness of the person in Image 1 — preserve face shape, eyes, nose, hairline, facial hair/glasses, and natural skin texture. Expression: <confident warm smile / deadpan regal dignity / amused composure> looking toward the camera.

COSTUME (STRICTLY NO REPEATED TAILCOATS/EPAULETTES — unique era of Goluboy Ogonyok 60s/70s/80s/90s/2000s!): <описание уникального экстравагантного сценического образа конкретной эпохи: советский диско-люрекс 70-х / глэм-кожа и перья 80–90-х / малиновый пиджак и шёлк / бархатный маэстро а-ля Понасенков / ретро-каскадёр и т.д. — БЕЗ штампованных фраков и бабочек!>.

POSE & ROUND TABLE FOREGROUND: Seated in an ornate red or royal-blue velvet banquet chair at a ROUND festive banquet table draped in a crisp white tablecloth with silver tinsel trim along the curved edge. One hand casually holds/rests beside a sparkling crystal champagne flute; the other rests naturally on the tablecloth. On the table: <1–2 персональные пасхалки к номинации>, a warm golden table lamp or brass candelabrum with lit candles, champagne ice bucket, crystal glasses, and bright tangerines/canapes. Leave the lower ~15% clean of face details and ~8–10% headroom above the head/hat.

ENVIRONMENT (IT Cyber-Dungeon Gala Hall): Gothic vaulted stone arches and pillars, glowing dark server racks with cyan, purple, and red LEDs, overhead power cables wrapped in snow-dusted evergreen garlands and multicolor Christmas fairy lights, blazing orange wall torches, crimson banners with a minimalist gold crown emblem (NO text), distant icy electric-blue stone archway, and softly blurred festive guests at round tables in the background.

LIGHTING: Dramatic hyper-vibrant contrast — warm fiery-orange torchlight and golden candlelight on one side contrasted with crisp electric cyan-blue and purple neon rim light on the other. Rich reflections, authentic 35mm cinema depth of field, NO muddy gray-brown shadows.

STRICT NEGATIVE: No text, no letters, no numbers, no logos with words, no Oscar statuette, no speech bubbles, no emojis, no cartoon/Pixar bobblehead proportions, no comic outlines, no rectangular table corner, no watermarks.
```

### Шаг 3. Генерация и сохранение (Zero-Touch `Fin/`)
1. Запустить генерацию через `$0 Google AI Pro`:
   ```powershell
   python F:\AI\image-integration\generate.py --engine gemini `
     --image "<путь_к_фото_лица>" `
     --image "<путь_к_эталону_стола>" `
     --prompt "<промпт>" `
     --out "H:\PLBX\CyberBullingConcept\media\visual\generated\NewYear2027\<slug>_oscar_dungeon_table_v1.png"
   ```
2. При ошибке квоты/таймауте автоматически пробовать `--account 0..3`. Не переключаться на OpenAI без явного разрешения пользователя.
3. Сохранить промпт в `media/visual/prompts/<slug>_oscar_dungeon_table_v1_prompt.md`.
4. **Никогда** не писать в `Fin/`.

### Шаг 4. Визуальная проверка и точечная доводка
Обязательно открыть сгенерированный файл (`read_file`) и проверить по чек-листу:
- [ ] Лицо на 100% узнаваемо (сравнить с исходным фото).
- [ ] Стол круглый, с белой скатертью и серебристой мишурой.
- [ ] Свет сочный (оранжевый факел + electric cyan-blue), без тусклой серости.
- [ ] Пропорции естественные (не мультяшные), 5 пальцев на руках.
- [ ] Нет текста, цифр, смайликов, спойлеров (Оскара/печеньки/дилдо).
- [ ] Голова/шляпа не обрезаны сверху, нижние 15% свободны под субтитры.

Если не прошёл 1–2 пункта — не начинать с нуля, а сделать **точечный Edit Pass**:
```text
Edit ONLY <конкретный элемент: face likeness / round tablecloth / lighting vibrancy / single prop> in Image 1 while keeping 100 PERCENT EVERYTHING ELSE IDENTICAL (do NOT change pose, costume, background hall, torches, server racks, or composition). <Точное описание одной правки>. STRICT NEGATIVE: ...
```

### Шаг 5. Интеграция и синхронизация в 3 местах (только после апрува пользователя)
1. **Локальная копия:**
   - Конвертировать/сохранить в `.tmp/playbox-visual/media/interactive/new_year_2027/graphics/ny_oscar_<slug>.jpg` (16:9).
   - Подключить слот в `.tmp/playbox-visual/tools/chronicles/build_oscar.mjs`.
   - Выполнить из `.tmp/playbox-visual/repo/`: `npm run build:oscar`.
   - Выполнить из `.tmp/playbox-visual/`: `python tools/package_site.py`.
2. **Арт-бриф:**
   - Пересобрать `node tools/art_brief/build.mjs` (если не вызван в `build:oscar`) и прогнать `node --test tools/art_brief/art_brief.test.mjs`.
3. **Глобальная копия (GitHub Pages):**
   - Закоммитить `media/interactive/new_year_2027/graphics/`, `repo/dist-new-year/`, `game-portal/art-brief/` и `repo/src/chronicles/ChroniclesApp.ts`.
   - `git push origin HEAD:master`.
