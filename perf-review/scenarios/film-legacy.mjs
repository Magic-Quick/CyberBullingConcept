// Film scenario for the v1.0 build (game-previous.html, MovieApp engine on PixiJS).
// v1.0 autoplays after load; PageDown moves to the next act and keeps playback running.
// Same timing as film-chronicles: opening ≥ 12 s, then SEGMENT seconds of normal playback per act.
// Interactive blocks of v1.0 are not driven (different UI); coverage = acts reached.
export default async function legacy(t) {
  const SEGMENT = Number(t.opt('--segment', '8')) * 1000;
  await t.step('ready');
  await t.waitFn(() => window.__movieAppReady === true && window.__movieApp?._actStartTimes?.length > 0, null, 90000);
  t.results.readyMs = Math.round(await t.eval(() => performance.now()));
  await t.wait(1500);
  t.results.memAfterReady = await t.gcAndMeasure();
  const acts = await t.eval(() => window.__movieApp._actStartTimes.length);
  const reached = new Set([0]);
  await t.step('opening');
  await t.wait(Math.max(SEGMENT, 12000));
  for (let act = 1; act < acts; act++) {
    await t.key('PageDown');
    await t.waitFn((a) => window.__movieApp.currentActIndex >= a, act, 15000).catch(() => {});
    const now = await t.eval(() => window.__movieApp.currentActIndex);
    reached.add(now);
    await t.step('act:' + now);
    await t.wait(SEGMENT);
  }
  await t.step('tail');
  await t.wait(SEGMENT);
  const missing = Array.from({ length: acts }, (_, i) => i).filter((i) => !reached.has(i)).map(String);
  t.results.coverage = { project: 'movieapp-v1', routes: acts, reached: reached.size, emptyRoutes: [], missingRoutes: missing, games: [] };
}
