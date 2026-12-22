# Сравнение: 2026-12-18 → 2026-12-18

Регрессий: **15**, сломанных инвариантов: **0**, улучшений: 8, без изменений: 41.

## Не выполняются в новом прогоне

- `live-room-10.noHangOnDroppedPlayer`
- `live-room-40.noHangOnDroppedPlayer`
- `live-server-10.noHangOnDroppedPlayer`
- `live-server-10.restartKeepsRoster`
- `live-server-40.noHangOnDroppedPlayer`
- `live-server-40.restartKeepsRoster`

## Метрики

| Точка | Метрика | База | Новое | Δ | Вердикт |
|---|---|---|---|---|---|
| film-previous-cpu1 → film-game-cpu1 | gpu.toDataURLMs | 0 | 2498.9 | +2498.9 | REGRESSION |
| film-previous-cpu1 → film-game-cpu1 | longTasks.totalMs | 500 | 2971 | +2471 | REGRESSION |
| film-previous-cpu1 → film-game-cpu1 | frames.jankMs | 627 | 2606 | +1979 | REGRESSION |
| film-previous-cpu1 → film-game-cpu1 | gpu.texUploadMs | 83 | 1141.1 | +1058.1 | REGRESSION |
| film-previous-cpu1 → film-game-cpu1 | longTasks.totalMsPerMin | 296.3 | 907.8 | +611.5 | REGRESSION |
| film-previous-cpu1 → film-game-cpu1 | frames.jankMsPerMin | 371.6 | 796.3 | +424.7 | REGRESSION |
| film-previous-cpu1 → film-newyear-cpu1 | gpu.toDataURLMs | 0 | 371 | +371 | REGRESSION |
| film-previous-cpu1 → film-game-cpu1 | gpu.toDataURLWorstMs | 0 | 114.4 | +114.4 | REGRESSION |
| film-previous-cpu1 → film-newyear-cpu1 | gpu.toDataURLWorstMs | 0 | 111.3 | +111.3 | REGRESSION |
| film-previous-cpu1 → film-game-cpu1 | gpu.texUploadWorstMs | 7.8 | 103.3 | +95.5 | REGRESSION |
| film-previous-cpu1 → film-game-cpu1 | frames.over50 | 2 | 29 | +27 | REGRESSION |
| film-previous-cpu1 → film-game-cpu1 | longTasks.count | 2 | 28 | +26 | REGRESSION |
| film-previous-cpu1 → film-game-cpu1 | frames.over50PerMin | 1.2 | 8.9 | +7.7 | REGRESSION |
| film-previous-cpu1 → film-game-cpu1 | gpu.contexts | 3 | 6 | +3 | REGRESSION |
| film-previous-cpu1 → film-newyear-cpu1 | gpu.contexts | 3 | 6 | +3 | REGRESSION |
| film-previous-cpu1 → film-newyear-cpu1 | startup.loadLongestTaskMs | 2390 | 313 | -2077 | improved |
| film-previous-cpu1 → film-game-cpu1 | startup.loadLongestTaskMs | 2390 | 398 | -1992 | improved |
| film-previous-cpu1 → film-newyear-cpu1 | frames.max | 450 | 116.8 | -333.2 | improved |
| film-previous-cpu1 → film-newyear-cpu1 | longTasks.worstMs | 422 | 118 | -304 | improved |
| film-previous-cpu1 → film-newyear-cpu1 | frames.jsMax | 414 | 115.9 | -298.1 | improved |
| film-previous-cpu1 → film-game-cpu1 | frames.jsMax | 414 | 119.2 | -294.8 | improved |
| film-previous-cpu1 → film-game-cpu1 | frames.max | 450 | 183.3 | -266.7 | improved |
| film-previous-cpu1 → film-game-cpu1 | memory.texGrowthMB | 40.3 | 19.8 | -20.5 | improved |
