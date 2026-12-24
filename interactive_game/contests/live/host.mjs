// The contest on the host page. host.mjs loads this file on the first start
// only and gives it two empty elements: the stage and a strip on the panel.

import { mountHostControls } from '../core/host-controls.mjs?v=px19';
import { mountPixelHost } from '../pixel/host-view.mjs?v=px19';
import { mountStandupHost, createStageState } from '../standup/host-view.mjs?v=px19';
import { createVoice } from '../standup/voice.mjs?v=px19';
import { connectContest } from './link.mjs?v=px19';
import { loadStyles } from './styles.mjs?v=px19';
import { levelOf } from '../core/theme.mjs?v=px19';
import { theme } from './rules.mjs?v=px19';

// kind: 'pixel' | 'standup', or null to pick up a contest saved before a reload.
// isFree: () => false while a film question or its cards are on.
export async function openContest({ room, kind, stageRoot, controlsRoot, teams, isFree, onPixelAward, autoPixel = false }) {
  await loadStyles();
  if (kind && !isFree()) return null;             // a question began while the files were loading
  let unmount = mount(connectContest(room, kind, { autoPixel }));
  return { destroy: () => unmount() };

  function mount(link) {
    const { bridge, view } = link;
    const standup = link.kind === 'standup';
    const reading = standup ? createStageState() : null;
    const voice = standup ? createVoice() : null;
    const options = { getView: view, theme, teams, playerCount: () => room.online().size };

    const stage = standup
      ? mountStandupHost(stageRoot, { ...options, stage: reading })
      : mountPixelHost(stageRoot, { ...options, onPixelAward });
    const controls = mountHostControls(controlsRoot, {
      getView: view, theme, stage: reading,
      bridge: {
        contest: bridge.contest,
        hostAction(action) {
          if (action.type !== 'finish') voice?.stop();
          const res = bridge.hostAction(action);
          if (bridge.contest.phase === 'done') link.end();
          return res;
        },
      },
      onReplay() {
        link.restart();
        unmount();
        unmount = mount(connectContest(room));
      },
      onRead: voice && (entry => voice.speak(entry)),
      onNextLevel: link.hasNextLevel ? () => {
        link.nextLevel();
        unmount();
        const next = connectContest(room);
        unmount = mount(next);
        next.bridge.hostAction({ type: 'open' });
      } : null,
      topics: standup || levelOf(theme, bridge.contest.config.topic).review === 'guess'
        ? null
        : theme.pixel.prompts.map(({ text }, value) => ({ text, value }))
          .slice(...levelOf(theme, bridge.contest.config.topic).topics),
      canAdvance: () => !view().bg || isFree(),
    });
    if (standup && bridge.contest.phase === 'ready') bridge.hostAction({ type: 'open' });

    return () => {
      voice?.dispose();
      controls.destroy();
      stage.destroy();
      link.detach();
    };
  }
}
