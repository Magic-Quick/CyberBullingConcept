// Fixed film scenario for ChroniclesApp builds (game.html v2.x, repo/dist-new-year).
// Real input only: click «Начать просмотр», PageDown between chapters, L (+10 s) to fast-forward
// recorded speech inside interactive stops, A–D / typing + Enter for answers.
// Every route of project.sequence is entered; each scene route plays SEGMENT seconds normally;
// each stop goes handoff → host → game_intro → game_wait → correct answer → next route.
// Reads (never writes) window.__chroniclesApp/__movieApp for waits, coverage and A/V sync samples.

const IN_PAGE_PROBE = () => {
  const app = window.__chroniclesApp || window.__movieApp;
  const S = (window.__sync = { drift: [], pictureLag: [], pictureCuts: 0, flatCuts: 0, captionChanges: 0, routes: {}, stops: {}, phaseLog: [] });
  const img = app.frame, canvas = app.picture?.depth?.canvas;
  let lastSrc = img.getAttribute('src'), pending = null;
  new MutationObserver(() => {
    const src = img.getAttribute('src');
    if (src && src !== lastSrc) { lastSrc = src; pending = { src, at: performance.now() }; S.pictureCuts++; }
  }).observe(img, { attributes: true, attributeFilter: ['src'] });
  new MutationObserver(() => S.captionChanges++).observe(app.captions, { childList: true, characterData: true, subtree: true });
  let lastPhase = '';
  setInterval(() => {
    // Picture: the GPU canvas keeps the previous frame until the next texture pair is uploaded.
    // Newer builds name the picture on screen themselves, with relief or without it.
    if (pending && img.dataset.shown !== undefined) {
      const late = performance.now() - pending.at;
      if (img.dataset.shown === pending.src) { S.pictureLag.push(+late.toFixed(0)); if (canvas?.hidden) S.flatCuts++; pending = null; }
      else if (late > 15000) { S.pictureLag.push(15000); pending = null; }
    } else if (pending && canvas) {
      if (!canvas.hidden && canvas.dataset.depthSource === pending.src) { S.pictureLag.push(+(performance.now() - pending.at).toFixed(0)); pending = null; }
      else if (canvas.hidden && img.dataset.depthActive !== 'true') { S.flatCuts++; pending = null; }
      else if (performance.now() - pending.at > 15000) { S.pictureLag.push(15000); pending = null; }
    }
    // Sound vs film clock: captions, picture and badges are all drawn from app.time.
    const seg = app.segmentId;
    if (app.playing && seg && app.audio?.sounds) {
      for (const s of app.audio.sounds.values()) {
        if (s.clip.kind !== 'voice' || s.clip.utteranceId !== seg) continue;
        if (!s.audio.paused && s.audio.readyState >= 2 && !s.audio.ended) S.drift.push(+((app.time - (s.timelineStart + s.audio.currentTime - (s.clip.sourceIn || 0))) * 1000).toFixed(0));
        break;
      }
    }
    const node = app.project.sequence[app.route];
    if (node) {
      const id = node.kind === 'stop' ? node.stopId : node.sceneId;
      S.routes[id] = (S.routes[id] || 0) + 1;
      if (node.kind === 'stop') (S.stops[id] ||= []).includes(app.phase) || S.stops[id].push(app.phase);
    }
    if (app.phase !== lastPhase) { S.phaseLog.push([Math.round(performance.now()), app.route, app.phase]); lastPhase = app.phase; }
  }, 100);
};

// Real keyDown/keyUp per character (Playwright keyboard.type falls back to insertText for Cyrillic,
// which skips keydown: the tile input then keeps the caret at 0 and the word comes out reversed).
async function typeKeys(t, text) {
  for (const ch of text) {
    await t.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch });
    await t.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
    await t.wait(90);
  }
}

const state = (t) => t.eval(() => {
  const app = window.__chroniclesApp || window.__movieApp;
  const node = app.project.sequence[app.route];
  return { route: app.route, phase: app.phase, playing: app.playing, kind: node?.kind, id: node ? (node.kind === 'stop' ? node.stopId : node.sceneId) : null, overlay: !app.overlay.hidden && !app.overlayButton.disabled, routes: app.project.sequence.length, time: +app.time.toFixed(2) };
});

export default async function film(t) {
  const SEGMENT = Number(t.opt('--segment', '8')) * 1000;
  const QUICK = t.flag('--quick');
  await t.step('ready');
  await t.waitFn(() => {
    const app = window.__chroniclesApp || window.__movieApp;
    return window.__movieAppReady === true && app?.overlayButton && !app.overlayButton.disabled && !app.overlay.hidden;
  }, null, 90000);
  t.results.readyMs = Math.round(await t.eval(() => performance.now()));
  await t.wait(1500);
  t.results.memAfterReady = await t.gcAndMeasure();
  const project = await t.eval(() => { const p = (window.__chroniclesApp || window.__movieApp).project; return { id: p.id, sequence: p.sequence.map((n) => (n.kind === 'stop' ? { kind: 'stop', id: n.stopId } : { kind: 'scene', id: n.sceneId })), games: Object.fromEntries(p.stops.map((s) => [s.id, { kind: s.game.kind, answer: s.game.kind === 'choice' ? (s.game.options || []).find((o) => o.correct)?.id || 'A' : s.game.answer }])) }; });
  await t.eval(IN_PAGE_PROBE);

  // 1) Opening: real click on the overlay, the title sequence plays at normal speed.
  await t.step('opening');
  await t.page.click('.chronicles-overlay button');
  await t.wait(Math.max(SEGMENT, 12000));

  const games = [];
  const lastRoute = QUICK ? Math.min(6, project.sequence.length) : project.sequence.length;
  let visited = 0;
  for (let guard = 0; guard < 400; guard++) {
    let s = await state(t);
    if (s.phase === 'end' || s.route >= lastRoute) break;
    if (s.route <= visited) {
      await t.key('PageDown'); await t.wait(400); s = await state(t);
      if (s.phase === 'end' || s.route >= lastRoute) break;
      if (s.route <= visited) { await t.wait(600); continue; }
    }
    visited = s.route;
    const node = project.sequence[s.route];
    if (node.kind === 'scene') {
      // 2) Chapter jump, then normal playback on the segment.
      await t.step('scene:' + node.id);
      await t.wait(SEGMENT);
      continue;
    }
    // 3) Interactive stop: handoff → host → game intro → wait → answer → reaction → next route.
    const game = project.games[node.id];
    const g = { id: node.id, kind: game.kind, reachedWait: false, answered: false, finished: false, waitMs: null };
    games.push(g);
    await t.step('stop:' + node.id);
    const started = Date.now();
    let lastFf = 0;
    while (Date.now() - started < 180000) {
      s = await state(t);
      if (s.route !== visited || s.phase === 'end') { g.finished = true; break; }
      if (s.phase === 'game_wait' && !g.answered) {
        g.reachedWait = true; g.waitMs = Date.now() - started;
        await t.step('game:' + node.id);
        await t.wait(1500); // a real viewer reads the question; the think bed starts
        if (game.kind === 'choice') await t.key(game.answer);
        else { await typeKeys(t, String(game.answer)); await t.key('Enter'); }
        g.answered = true;
        await t.step('reaction:' + node.id);
        continue;
      }
      if ((s.phase === 'host' || s.phase === 'game_done') && s.overlay) { await t.page.click('.chronicles-overlay button'); await t.wait(500); continue; }
      if (['handoff', 'game_intro', 'reaction'].includes(s.phase) && Date.now() - lastFf > 2500) { await t.key('l'); lastFf = Date.now(); }
      await t.wait(300);
    }
    g.finished = g.finished || (await t.eval((id) => (window.__chroniclesApp || window.__movieApp).stopState.get(id) === 'Пройдено', node.id));
  }
  await t.step('tail');
  await t.wait(SEGMENT);

  const S = await t.eval(() => { const s = window.__sync; return { ...s, drift: s.drift, pictureLag: s.pictureLag }; });
  const abs = S.drift.map(Math.abs).sort((a, b) => a - b);
  const pick = (a, p) => (a.length ? a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))] : null);
  const lags = [...S.pictureLag].sort((a, b) => a - b);
  const reached = new Set(Object.keys(S.routes));
  t.results.sync = {
    driftSamples: abs.length, driftMs: { p50: pick(abs, 0.5), p95: pick(abs, 0.95), max: abs.at(-1) ?? null, over100: abs.filter((x) => x > 100).length },
    pictureCuts: S.pictureCuts, flatCuts: S.flatCuts, pictureLagMs: { n: lags.length, p50: pick(lags, 0.5), p95: pick(lags, 0.95), max: lags.at(-1) ?? null, over250: lags.filter((x) => x > 250).length },
    captionChanges: S.captionChanges,
  };
  // A route with zero recorded duration is skipped by the player itself; it is reported, not failed.
  const durations = await t.eval(() => (window.__chroniclesApp || window.__movieApp).routeDurations);
  const expected = project.sequence.slice(0, lastRoute).map((n, i) => ({ id: n.id, empty: !(durations[i] > 0) }));
  t.results.coverage = { project: project.id, routes: expected.length, reached: expected.filter((r) => reached.has(r.id)).length, emptyRoutes: expected.filter((r) => r.empty).map((r) => r.id), missingRoutes: expected.filter((r) => !r.empty && !reached.has(r.id)).map((r) => r.id), games, stopPhases: S.stops };
}
