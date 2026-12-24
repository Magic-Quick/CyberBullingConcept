// The contest on the host page. host.mjs loads this file on the first start
// only and gives it two empty elements: the stage and a strip on the panel.

import { mountHostControls } from '../core/host-controls.mjs?v=replay1';
import { mountPixelHost } from '../pixel/host-view.mjs?v=px4';
import { mountStandupHost, createStageState } from '../standup/host-view.mjs?v=ny51';
import { createVoice } from '../standup/voice.mjs?v=ny51';
import { connectContest } from './link.mjs?v=oscar137';
import { loadStyles } from './styles.mjs?v=px4';
import { theme } from './rules.mjs?v=px4';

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
      topics: standup ? null : theme.pixel.prompts,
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
