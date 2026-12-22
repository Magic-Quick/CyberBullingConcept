// Dev harness: the host stage, your own phone (player p1) and bots for the
// other players in one tab, wired through the real host bridge and remote
// clients over an in-memory "network". No server and no relay are used.
// ?contest=pixel|standup  ?players=20  ?speed=1  ?theme=placeholder

import { createContest, hostView } from '../core/contest-core.mjs';
import { loadTheme, themeConfig } from '../core/theme.mjs';
import { simulate } from '../tests/sim.mjs';
import pixel from '../pixel/logic.mjs';
import standup from '../standup/logic.mjs';
import { mountPixelHost } from '../pixel/host-view.mjs';
import { mountPixelRemote } from '../pixel/remote-view.mjs';
import { mountStandupHost, createStageState } from '../standup/host-view.mjs';
import { mountStandupRemote } from '../standup/remote-view.mjs';
import { mountHostControls } from '../core/host-controls.mjs';
import { createVoice } from '../standup/voice.mjs';
import { startBots } from './bots.mjs';

const params = new URLSearchParams(location.search);
const kind = params.get('contest') === 'standup' ? 'standup' : 'pixel';
const count = Math.max(2, Math.min(60, Number(params.get('players')) || 20));
const speed = Math.max(0.25, Math.min(8, Number(params.get('speed')) || 1));
const theme = await loadTheme(params.get('theme') || 'placeholder');
const plugin = kind === 'pixel' ? pixel : standup;

const players = Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: i === 0 ? 'Вы' : `Бот ${i + 1}` }));
const config = { ...themeConfig(theme, kind) };
if (kind === 'pixel') config.topic = Math.floor(Math.random() * theme.pixel.prompts.length);
const contest = createContest(plugin, { seed: Date.now(), config });
const sim = simulate({ plugin, contest, players, time: { now: () => Date.now(), timers: globalThis } });
sim.bridge.start();
window.contest = contest;
window.sim = sim;

const getView = () => hostView(contest);
const stage = createStageState();
const voice = createVoice();

const stageEl = document.getElementById('stage');
const phoneEl = document.getElementById('phoneView');
const controlsEl = document.getElementById('controls');

if (kind === 'pixel') {
  mountPixelHost(stageEl, { getView, theme, playerCount: () => players.length });
  mountPixelRemote(phoneEl, { client: sim.clients.get('p1'), theme });
} else {
  mountStandupHost(stageEl, { getView, theme, stage, playerCount: () => players.length });
  mountStandupRemote(phoneEl, { client: sim.clients.get('p1'), theme });
}
mountHostControls(controlsEl, {
  bridge: sim.bridge, theme, getView,
  stage: kind === 'standup' ? stage : null,
  onRead: kind === 'standup' ? entry => voice.speak(entry) : null,
});

startBots(sim, players.slice(1), { kind, speed, background: theme.pixel.background });

// Traffic per remote, like the perf budget in contests/README.md.
const statsEl = document.getElementById('stats');
setInterval(() => {
  const s = [...sim.stats.values()];
  const max = Math.max(...s.map(x => x.bytes));
  const total = s.reduce((a, x) => a + x.bytes, 0);
  statsEl.textContent = `${kind} · игроков ${count} · трафик на пульт до ${(max / 1024).toFixed(1)} КБ · всего ${(total / 1024).toFixed(0)} КБ · публикаций снимка ${sim.publishes()}`;
}, 500);

for (const a of document.querySelectorAll('[data-switch]')) {
  const next = new URLSearchParams(location.search);
  next.set('contest', a.dataset.switch);
  a.href = `?${next}`;
}
