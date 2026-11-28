# Сценарий референса: Auralnauts — «How To Make A Blockbuster Movie Trailer»

Ссылка: https://www.youtube.com/watch?v=KAOdjqyG37A. Длина 2:30; трейлер заканчивается на 2:10,7, дальше идёт заставка канала.
Авторы по описанию ролика: сценарий — Zak Koonce и Craven M; кавер «You Spin Me Round», монтаж, сведение и звук — Craven M; вокал — Silver Letomi.

## Источники и точность
| Что | Как получено | Точность |
|---|---|---|
| Надписи: появление и исчезновение каждой строки | Покадровый проход видео в Chrome, шаг 0,1 с | ±0,1 с |
| Тексты надписей | Gemini 3.8 Flash (видео со звуком). Сверено с числом, шириной и порядком строк; спорные места прочитаны по пикселям кадра | высокая |
| Реплики | Whisper large-v3-turbo (скилл `local-video-transcriber`), локально, с таймкодами слов, без фильтра VAD. Совпадает с двумя независимыми проходами Gemini | текст — дословно; начало первого слова ±0,5 с |
| Слова песни | Whisper распознал одну строку (0:52,6), остальные — по Gemini | ±1 с |
| Музыка и эффекты | По описанию Gemini; наличие звука в паузах подтверждено замером громкости | описательно |

Звук записан из вкладки Chrome: `scratch/trailer-ref-20261126/v07/audio/auralnauts_trailer_audio.webm`. Слова с таймкодами: `…/v07/transcript/whisper_words.json`.

## Как устроен ролик
- **Надпись объявляет приём**, и звук сразу его исполняет: «LOW BWAAA» — и звучит брэм.
- Следующие строки **дописываются по одной** и обещают, что будет дальше: «FOLLOWED BY PONDEROUS STATEMENT OR QUESTION».
- Обещанное звучит **голосом на чёрном экране**. Реплики нарочно пустые и шаблонные: «эта конкретная вещь», «та вещь, о которой я говорил».
- Часть реплик идёт **поверх надписей**, а не в паузах: злодей на «A SHOT OF SOMEONE OR SOMETHING BAD», сомнение героя на «END MONTAGE…», «Now take my hand!» на «LIGHT BOOJ».
- **Фраза злодея разорвана**: «For every action…» звучит на 1:47, затем 5 секунд надписи про «денежный» VFX-кадр, и только потом «I… am… the reaction».

## Сценарий по секундам
Колонка «Голос»: время — начало фразы, текст дословно, в скобках перевод.

| Время | Экран (дословно; «+» — строка дописывается) | Голос | Музыка и звуки |
|---|---|---|---|
| 0:00,0 | чёрный | — | тишина |
| 0:00,5 | A SINGLE NOTE | — | одиночная нота |
| 0:02,6 | + OVER ESTABLISHING SHOTS | — | хвост ноты |
| 0:03,7 | верхняя строка гаснет; 0:03,8 — чёрный | — | — |
| 0:04,5 | ANOTHER SINGLE NOTE | — | вторая нота |
| 0:06,6 | + OVER MORE ESTABLISHING SHOTS | — | хвост |
| 0:07,7 | гаснет; 0:07,8 — чёрный | — | — |
| 0:08,6 | LOW *BWAAA* | — | низкий брэм |
| 0:10,5 | + FOLLOWED BY / PONDEROUS STATEMENT OR QUESTION | — | суб-хвост |
| 0:12,7 | **чёрный** | 0:12,5–0:16,2 — мужской, вкрадчиво: «Have you ever wondered about this particular thing?» (Ты когда-нибудь задумывался об этой конкретной вещи?) | тихий гул |
| 0:16,5 | FINISH STATEMENT WITH / MIND BLOWING REVELATION | — | нарастающий гул |
| 0:19,0 | **чёрный** | 0:19,5–0:22,9 — мужской, торжественно: «Because it turns out that that thing is real.» (Потому что оказывается, эта вещь реальна.) | саб-гул |
| 0:24,4 | STUDIO VANITY CARD | — | пэд, пульсирующий гул |
| 0:26,4 | INTRODUCE UNEXPECTED COVER | — | вступает медленный минорный кавер, фортепиано |
| 0:28,5 | + OF A CLASSIC HIT | — | женский вокал: «You spin me right round, baby, right round, like a record, baby…» (≈0:28,5–0:36, по Gemini) |
| 0:33,7 | надпись медленно гаснет; 0:35,8 — чёрный | — | кавер |
| 0:36,5 | BIG VFX SHOT / with *BWAAA* | — | музыка обрывается, оглушительный брэм |
| 0:38,8 | + FOLLOWED BY / DARK TIDINGS | 0:39,7 — низкий хриплый голос: «That thing I referred to earlier, well it's happening, and it will destroy us all!» (Та вещь, о которой я говорил… она происходит, и она уничтожит нас всех!) — «well» на 0:41,7, «destroy us all» на 0:43,4 | гул |
| 0:39,4 | верхние две строки гаснут, остаются FOLLOWED BY / DARK TIDINGS | (реплика продолжается) | — |
| 0:41,1 | **чёрный** | (реплика продолжается до 0:44,4) | — |
| 0:44,5 | INCREASE MUSICAL LAYERS | — | кавер возвращается: + бас, струнные, перкуссия; вокал «You spin me right round…» (по Gemini) |
| 0:47,7 | + FOLLOWED BY A / CALL TO ACTION | — | средняя громкость |
| 0:49,6 | **чёрный** | 0:49,9 — мужской, решительно: «Someone has to stop this thing!» (Кто-то должен остановить эту штуку!) | музыка на заднем плане |
| 0:52,3 | SHOTS OF MAIN CHARACTERS / LOOKING HOPEFUL (на 0:54,0 мигает) | — | вокал: «Like a record, baby, right round, round, round» (0:52,6–0:56,1, распознано Whisper) |
| 0:55,8 | **чёрный** | 0:56,1 — наставник: «And that someone is you.» (И этот кто-то — ты.) | — |
| 0:58,5 | SHOT 1 → SHOT 2 → SHOT 3 → SHOT 4 (смена ≈ каждые 0,3 с) | — | удар на каждый «кадр» |
| 0:59,8 | чёрный | — | — |
| 1:00,5 | A SHOT OF / SOMEONE OR SOMETHING / BAD (средняя строка крупно) | 1:01,1 — злодей, насмешливо: «You didn't think it would be that easy, did you?» (Ты же не думал, что будет так просто?) | зловещий дрон |
| 1:04,0 | QUICK SHOTS | — | серия резких ударов и свушей |
| 1:04,6 | QUICK SHOTS — крупнее | — | удары |
| 1:05,8 | MUSIC BUILDS TO… | — | разгон, барабанная дробь, райзер |
| 1:07,7 | чёрный 0,1 с | — | обрыв перед дропом |
| 1:07,8 | NEXT SUMMER / SPRING / FALL / OR CHRISTMAS (крупно; все строки за 0,1 с) | — | **главный дроп**: полный кавер, боевые барабаны, вокал «You spin me right round…» |
| 1:11,3 | MONTAGE FEATURING / AVAILABLE VFX SHOTS | — | драйв, удар на каждую долю |
| 1:14,1 | FROM VISIONARY DIRECTOR / DIRECTOR | — | громкий кавер |
| 1:15,8 | MUSICAL ARRANGEMENT / OF COVER IS MORE CONFIDENT, / ALMOST DEFIANT | — | вокал напористый, второй куплет «You spin me…» (по Gemini) |
| 1:18,7 | KEEP RAISING STAKES WITH / ANY REMAINING VFX SHOTS | — | накал |
| 1:19,4 | вспышка ALL THE VFX (0,2 с), затем снова KEEP RAISING… | — | — |
| 1:20,5 | ALL THE VFX | — | быстрые удары |
| 1:21,9 | END MONTAGE WITH SCENE / THAT RAISES DOUBT ABOUT / MAIN CHARACTER'S FATE | 1:23,3 — герой, растерянно: «I don't think I'm the one.» (Не думаю, что я тот самый.) | музыка резко обрывается |
| 1:25,0 | **чёрный** | 1:25,2 — «I'm not the person who can stop this thing.» (Я не тот, кто может это остановить.) 1:27,8 — наставник: «You are that person.» (Ты и есть тот человек.) | тихо |
| 1:29,5 | LIGHT BOOJ | 1:29,6 — крик: «Now take my hand!» (А теперь дай руку!) | лёгкий суб-удар |
| 1:31,4 | + TRUE BOOJ | — | мощный суб-удар |
| 1:32,4 | + STRING CLUSTER RISE | 1:33,0 — «Run!» (Беги!) | струнный кластер вверх |
| 1:33,8 | + CHOIR CLUSTER RISE | — | хоровой кластер на максимуме |
| 1:34,9 | ACTOR | — | удар |
| 1:35,4 | + ACTOR | — | удар; женский вокализ без слов (≈1:35,5–1:47) |
| 1:35,8 | + ACTOR | — | удар |
| 1:36,3 | + with B-LIST ACTOR | — | удар |
| 1:36,8 | + and A-LIST ACTOR | — | финальный удар серии |
| 1:38,7 | COVER ARRANGEMENT PEAKS | — | пик кавера: оркестр, хор |
| 1:39,5 | + QUICKLY SHUFFLE THROUGH / HERO SHOTS OF MAIN CHARACTERS | — | удар на каждую долю |
| 1:42,3 | PRETTY MUCH ANYTHING HERE | — | музыка начинает стихать |
| 1:44,2 | STATEMENT OF CAUSALITY / AND/OR FATALISM / (probably from villain) | — | затухающий пэд |
| 1:47,0 | **чёрный** | 1:47,2 — злодей, размеренно: «For every action, there's an equal and opposite reaction.» (На каждое действие есть равное противодействие.) | тишина, низкий фон |
| 1:51,2 | EXTENDED VFX MONEY SHOT | — | хоровой аккорд, высокий вокализ |
| 1:54,4 | + HOLD A LITTLE TOO LONG | — | аккорд тянется |
| 1:56,0 | FINISH PREVIOUS STATEMENT (мелко) | 1:55,8 — злодей: «I…» | пауза |
| 1:57,2 | **чёрный** | 1:57,2 — «…am…», 1:58,2 — «…the reaction.» (Я… и есть… противодействие.) | тишина |
| 1:59,5 | FILM / TITLE (огромно) / with final *BWAAA* (мелко) | — | финальный брэм |
| 2:03,2 | чёрный 0,2 с | — | — |
| 2:03,4 | EXACT RELEASE DATE / #FilmTitle (мелко) | — | «шкатулка» с мотивом «…right round» |
| 2:06,8 | блок мелких титров, 7 строк (студия, компания, режиссёр, продюсеры) | — | тихо |
| 2:08,7 | FINAL CREDIT INFORMATION THAT / APPEARS JUST LONG ENOUGH / TO REGISTER BUT IS TOO / FAST TO ACTUALLY READ (0,8 с) | — | тишина |
| 2:09,5 | чёрный | — | тишина |
| 2:10,7 | синяя заставка канала (подписка, сайт, «Vocals by Silver Letomi») | 2:28,9 — «We'll see you next time.» | фанк-аутро |

## Реплики подряд (для озвучки)
| # | Начало | Кто | Текст | Перевод | Где звучит |
|---|---|---|---|---|---|
| 1 | 0:12,5 | герой, вкрадчиво | Have you ever wondered about this particular thing? | Ты когда-нибудь задумывался об этой конкретной вещи? | чёрный после «PONDEROUS STATEMENT OR QUESTION» |
| 2 | 0:19,5 | герой, торжественно | Because it turns out that that thing is real. | Потому что оказывается, эта вещь реальна. | чёрный после «MIND BLOWING REVELATION» |
| 3 | 0:39,7 | злодей или чудовище, хрипло | That thing I referred to earlier, well it's happening, and it will destroy us all! | Та вещь, о которой я говорил… она происходит, и она уничтожит нас всех! | начинается на «DARK TIDINGS», дальше на чёрном |
| 4 | 0:49,9 | герой, решительно | Someone has to stop this thing! | Кто-то должен остановить эту штуку! | чёрный после «CALL TO ACTION» |
| 5 | 0:56,1 | наставник | And that someone is you. | И этот кто-то — ты. | чёрный после «LOOKING HOPEFUL» |
| 6 | 1:01,1 | злодей, насмешливо | You didn't think it would be that easy, did you? | Ты же не думал, что будет так просто? | поверх «A SHOT OF SOMEONE OR SOMETHING BAD» |
| 7 | 1:23,3 | герой, растерянно | I don't think I'm the one. I'm not the person who can stop this thing. | Не думаю, что я тот самый. Я не тот, кто может это остановить. | поверх «END MONTAGE…», дальше на чёрном |
| 8 | 1:27,8 | наставник | You are that person. | Ты и есть тот человек. | чёрный |
| 9 | 1:29,6 | герой, крик | Now take my hand! | А теперь дай руку! | на «LIGHT BOOJ» |
| 10 | 1:33,0 | крик | Run! | Беги! | на «STRING CLUSTER RISE» |
| 11 | 1:47,2 | злодей | For every action, there's an equal and opposite reaction. | На каждое действие есть равное противодействие. | чёрный после «STATEMENT OF CAUSALITY…» |
| 12 | 1:55,8 | злодей, с паузами | I… am… the reaction. | Я… и есть… противодействие. | «I» на «FINISH PREVIOUS STATEMENT», остальное на чёрном |

## Драматургия громкости
1. **0:00–0:26 — тихо.** Две ноты, брэм, две реплики в темноте.
2. **0:26–0:36 — призрачный кавер**, тихий.
3. **0:36 — внезапный брэм**, затем мрачные вести.
4. **0:44–1:07 — разгон слоями**: призыв к действию, «SHOT 1–4» на ударах, злодей, райзер.
5. **1:07,7 — обрыв на 0,1 с.**
6. **1:07,8–1:22 — главный дроп**, максимальная громкость.
7. **1:22–1:29 — стоп**, тихая сцена сомнения.
8. **1:29–1:34 — ступени нарастания**: лёгкий бум, настоящий бум, струнные, хор, а поверх — «Now take my hand!» и «Run!».
9. **1:35–1:44 — удары на актёров**, пик кавера, карусель героев.
10. **1:44–2:10 — развязка.** Затухание, фраза злодея, затянутый VFX-кадр, окончание фразы, финальный брэм, «шкатулка», титры.
