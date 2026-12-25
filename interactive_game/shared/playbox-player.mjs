import { hostMix } from './host-mix.mjs';
// Playbox player control bar for host.html (ported 1:1 from game-portal/developer.html).
// Connects to the embedded Chronicles iframe (__chroniclesApp) without modifying host.mjs core.

const $ = id => document.getElementById(id);
const cinema = $('cinema');
const stageFrame = $('stageFrame');
const chroniclesEmbed = $('chroniclesEmbed');
const bar = $('bar');
const seek = $('seek');
const rail = $('rail');
const levels = $('levels');

if (cinema && bar && seek && levels && chroniclesEmbed) {
  // Decorative 3D glass progress fill & glowing diamond thumb inside #rail (hidden in fullscreen via CSS)
  let railFill = $('railFill');
  let railThumb = $('railThumb');
  if (rail && !railFill) {
    railFill = document.createElement('span');
    railFill.id = 'railFill';
    railFill.className = 'rail-fill';
    railFill.setAttribute('aria-hidden', 'true');
    rail.insertBefore(railFill, seek);
  }
  if (rail && !railThumb) {
    railThumb = document.createElement('span');
    railThumb.id = 'railThumb';
    railThumb.className = 'rail-thumb';
    railThumb.setAttribute('aria-hidden', 'true');
    rail.insertBefore(railThumb, seek);
  }

  // Smooth gradient palette matching sketch v04 timeline (left purple -> coral -> right gold)
  const MARKER_STOPS = [
    [0.0, [132, 134, 255]],
    [0.25, [198, 126, 255]],
    [0.55, [255, 132, 134]],
    [0.80, [255, 190, 92]],
    [1.0, [255, 224, 130]],
  ];
  const markerColor = (t) => {
    const x = Math.max(0, Math.min(1, t));
    for (let i = 1; i < MARKER_STOPS.length; i++) {
      const [t0, c0] = MARKER_STOPS[i - 1];
      const [t1, c1] = MARKER_STOPS[i];
      if (x <= t1) {
        const k = (x - t0) / (t1 - t0);
        const rgb = c0.map((v, j) => Math.round(v + (c1[j] - v) * k));
        return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
      }
    }
    return 'rgb(255, 224, 130)';
  };

  // Titles are the whole tooltip: one or two words, readable at a glance.
  // Each programme diamond opens either a live handoff or the first question of a block.
  const programme = {
    'NY-OPENING': [{title:'Открытие'}],
    'NY-TOLYA-INTRO': [{title:'Презентация Толи',tolya:true}],
    'NY-R1': [{title:'Новогоднее настроение',game:true}],
    'NY-R5': [{title:'Праздничный стол',game:true}],
    'NY-R9': [{title:'Рисование',drawing:true}, {title:'Будни Playbox',game:true}],
    'NY-MEM-1': [{title:'Архив прожарок',archive:true}],
    'NY-MEM-2': [{title:'Архив прожарок · Часть 2',archive:true}],
    'NY-R13': [{title:'Большое кино',game:true}],
    'NY-R17': [{title:'Киноакадемия',game:true}],
    'NY-R20': [{title:'Итоги года',game:true}],
    'NY-PORTRAIT': [{title:'Общий портрет'}],
    'NY-R21': [{title:'Финальная игра',game:true}],
    'NY-TOAST': [{title:'Слово Лорда'}],
    'NY-TOLYA': [{title:'Тост Толи',tolya:true}],
    'NY-CONCERT': [{title:'Концерт'}],
  };
  const eventsOf = chapter => chapter.id.startsWith('NY-SCORE-')
    ? [{title:'Вручение Оскара'}]
    : programme[chapter.stopId ?? chapter.id] ?? [];

  let movie = null;
  let drag = false;
  let until = 0;
  let markerKey = '';
  let over = false;

  const clock = s => {
    const n = Number.isFinite(s) && s >= 0 ? s : 0;
    return [Math.floor(n / 60), Math.floor(n % 60)].map(v => String(v).padStart(2, '0')).join(':');
  };

  const injectStyle = (doc, css) => {
    if (!doc || doc.getElementById('playbox-hide-transport')) return;
    const s = doc.createElement('style');
    s.id = 'playbox-hide-transport';
    s.textContent = css;
    doc.head.append(s);
  };

  // The host monitor is a scaled 16:9 film, even in a narrow browser.
  // Keep the film's media queries, line breaks and controls at one design size.
  const fitMonitor = () => {
    const frame = chroniclesEmbed.querySelector('iframe');
    const { width, height } = chroniclesEmbed.getBoundingClientRect();
    if (!frame || !width || !height) return;
    const scale = Math.min(width / 1280, height / 720);
    Object.assign(frame.style, {
      position: 'absolute', left: '50%', top: '50%', width: '1280px', height: '720px',
      maxWidth: 'none', maxHeight: 'none', transformOrigin: 'center',
      transform: `translate(-50%, -50%) scale(${scale})`,
    });
    // The film's own buttons shrink with it; give them back the size of the lobby's «Начать» (.intro-splash-continue).
    const ui = Math.min(3, Math.max(1, Math.min(innerWidth / 1600, innerHeight / 850))); // --ui in playbox-host.css
    const buttonFont = Math.min(22 * ui, Math.max(17, innerWidth * 0.0143)) / scale;
    frame.contentDocument?.documentElement?.style.setProperty('--overlay-button-font', `${buttonFont}px`);
  };
  new ResizeObserver(fitMonitor).observe(chroniclesEmbed);
  new MutationObserver(fitMonitor).observe(chroniclesEmbed, { childList: true });

  function wake() {
    until = performance.now() + 2500;
    cinema.classList.remove('quiet');
  }

  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'focusin']) {
    cinema.addEventListener(ev, wake);
  }
  bar.onpointerenter = e => { over = e.pointerType === 'mouse'; wake(); };
  bar.onpointerleave = () => { over = false; wake(); };

  function mixer(mode) {
    levels.hidden = !mode;
    for (const id of ['sound', 'mix']) {
      $(id).setAttribute('aria-expanded', String(mode === id));
    }
    for (const label of levels.children) {
      label.hidden = label.dataset.mode !== mode;
    }
    wake();
  }

  for (const id of ['sound', 'mix']) {
    $(id).onclick = () => {
      mixer($(id).getAttribute('aria-expanded') === 'true' ? false : id);
    };
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') mixer(false); });
  document.addEventListener('pointerdown', e => {
    if (!levels.hidden && !e.target.closest('#levels,#mix,#sound')) mixer(false);
  });

  const channels = [
    ['Голос', 'voiceVolume'],
    ['Музыка', 'musicVolume'],
    ['Эффекты', 'sfxVolume'],
  ];

  function setLevel(key, value) {
    const input = $(key);
    input.value = value;
    input.nextElementSibling.textContent = value + '%';
  }

  let initialized = false;
  function applyLevels() {
    const level = id => $(id).valueAsNumber / 100;
    hostMix.set(level('masterVolume'), level('voiceVolume'), level('musicVolume'), level('sfxVolume'));
    const mute = $('muteBtn');
    if (mute) mute.textContent = hostMix.master ? 'Звук: ВКЛ' : 'Звук: ВЫКЛ';
    hostMix.applyToFilm(movie);
  }

  let previousMaster = 100;
  $('muteBtn')?.addEventListener('click', () => {
    const current = $('masterVolume').valueAsNumber;
    if (current) previousMaster = current;
    setLevel('masterVolume', current ? 0 : previousMaster);
    applyLevels();
  });

  for (const [name, key] of [['Общая', 'masterVolume'], ...channels]) {
    const label = document.createElement('label');
    label.dataset.mode = key === 'masterVolume' ? 'sound' : 'mix';
    label.innerHTML =
      name +
      '<input id="' + key + '" type="range" min="0" max="100" value="100" aria-label="' +
      (key === 'masterVolume' ? 'Общая громкость' : name) +
      '"><output>100%</output>';
    label.querySelector('input').oninput = e => {
      setLevel(key, e.target.value);
      applyLevels();
    };
    levels.append(label);
  }

  function begin() {
    if (!movie) return false;
    if (movie.overlayButton && !movie.overlayButton.disabled && !movie.isPlaying && movie.globalTime?.() === 0) {
      movie.overlayButton.click();
    }
    return true;
  }

  function jump(chapter, story = false) {
    if (!chapter || !begin()) return;
    movie.transport?.options?.onChapter?.(chapter.id, story ? 0 : undefined);
    wake();
  }

  function openEvent(event, chapter) {
    const stop = event.game && movie?.project?.stops.find(s => s.id === chapter.stopId);
    if (!stop) { jump(chapter); return; }
    if (!begin()) return;
    movie.startStop(stop, true);
    wake();
  }

  // Where the event really happens, which is also where a click on its diamond leads.
  const eventTime = (event, chapter) =>
    event.game ? chapter.voteStart ?? chapter.gameStart ?? chapter.start
      : chapter.id === 'NY-TOLYA' || chapter.id === 'NY-TOLYA-INTRO' ? chapter.liveStart ?? chapter.start + chapter.duration
      : event.tolya || event.drawing ? chapter.gameStart ?? chapter.start
      : chapter.start;

  // The rail is true to time. Only events closer than this share of it are moved apart, to stay clickable;
  // the playhead and the seek control follow the same scale, so a diamond is reached exactly at its event.
  const EVENT_GAP = 0.03;
  function spreadEvents(times) {
    const lengths = times.slice(1).map((t, i) => t - times[i]);
    const narrow = new Set();
    for (;;) {
      const free = lengths.reduce((sum, d, i) => narrow.has(i) ? sum : sum + d, 0);
      const scale = free ? (1 - EVENT_GAP * narrow.size) / free : 0;
      const more = lengths.flatMap((d, i) => !narrow.has(i) && d * scale < EVENT_GAP ? [i] : []);
      if (!more.length || !free) {
        let at = 0;
        return [0, ...lengths.map((d, i) => at += narrow.has(i) ? EVENT_GAP : d * scale)];
      }
      for (const i of more) narrow.add(i);
    }
  }
  // The playhead and the seek control use the same stage boundaries in both directions.
  let stageTimes = [], stagePositions = [];
  function railPosition(time) {
    if (!stageTimes.length) return time;
    const i = stageTimes.findIndex(end=>end>time);
    if (i<1) return time;
    const start = stageTimes[i-1];
    return stagePositions[i-1]+(time-start)/(stageTimes[i]-start)*(stagePositions[i]-stagePositions[i-1]);
  }
  function timePosition(position) {
    if (!stageTimes.length || position>=1) return position;
    const i = stagePositions.findIndex(end=>end>position);
    if(i<1)return position;
    const local=(position-stagePositions[i-1])/(stagePositions[i]-stagePositions[i-1]);
    return stageTimes[i-1]+local*(stageTimes[i]-stageTimes[i-1]);
  }

  function marks() {
    const chapters = movie.transportChapters;
    const total = movie.totalDuration?.() || 0;
    const signature = JSON.stringify([chapters, total, movie.extra?.id]);
    if (signature === markerKey) return;
    markerKey = signature;
    $('markers').replaceChildren();
    stageTimes = [];
    if (!total || !Array.isArray(chapters) || movie.extra) return;
    const oscar = movie.project?.title === 'Новогодний Оскар Playbox';
    $('markers').classList.toggle('oscar', oscar);
    const points = [];
    function addEvent(event, chapter) {
      const mark = document.createElement('button');
      mark.type = 'button';
      mark.className = 'question event' + (event.tolya ? ' tolya' : event.archive ? ' archive' : event.drawing ? ' drawing' : '');
      const time = eventTime(event, chapter);
      const stamp = clock(time + 1e-6);
      mark.setAttribute('aria-label', event.title + ' · ' + stamp);
      const tick = document.createElement('span');
      tick.className = 'mark-tick';
      tick.setAttribute('aria-hidden', 'true');
      const tip = document.createElement('span');
      tip.className = 'question-tip';
      tip.setAttribute('aria-hidden', 'true');
      const meta = document.createElement('span');
      meta.textContent = stamp;
      tip.append(event.title, meta);
      if (event.game && chapter.topic) mark.setAttribute('aria-label',event.title+' · '+chapter.title+' · '+stamp);
      mark.append(tick, tip);
      points.push({ mark, at: time / total * 100, diamond: true });
      mark.onclick = () => {
        if (!begin()) return;
        if (event.drawing) movie.openProgrammeEvent('NY-R9', 'drawing');
        else if (event.tolya) movie.openProgrammeEvent(chapter.stopId ?? chapter.id, 'speaker');
        else if (event.game) movie.openProgrammeEvent(chapter.stopId, 'question');
        else movie.transport.options.onChapter(chapter.id);
        wake();
      };
      $('markers').append(mark);
    }
    function add(time, label, chapter, story = false) {
      const mark = document.createElement('button');
      mark.type = 'button';
      const isRound = Boolean(chapter.stopId && !story);
      const isPoll = isRound && (oscar || /опрос/i.test(String(chapter.title || label || '')));
      mark.className = isRound ? (isPoll ? 'question poll' : 'question') : 'chapter';
      const frac = Math.max(0, Math.min(1, time / total));
      const stamp = clock(time + 1e-6);
      mark.setAttribute('aria-label', label + ' · ' + stamp);
      if (isRound && !isPoll) {
        const tick = document.createElement('span');
        tick.className = 'mark-tick';
        tick.setAttribute('aria-hidden', 'true');
        mark.append(tick);
      }
      if (chapter.topic && !story) {
        const tip = document.createElement('span');
        tip.className = 'question-tip';
        tip.setAttribute('aria-hidden', 'true');
        const meta = document.createElement('span');
        meta.textContent = stamp;
        tip.append(chapter.topic, meta);
        mark.append(tip);
      }
      points.push({ mark, at: frac * 100, diamond: isRound && !isPoll });
      mark.onclick = () => oscar && isRound ? openEvent({game:true}, chapter) : jump(chapter, story);
      $('markers').append(mark);
    }
    for (const c of chapters) {
      if (oscar) {
        for (const event of eventsOf(c)) addEvent(event, c);
        if (c.stopId && !eventsOf(c).some(event=>event.game)) add(c.voteStart ?? c.gameStart ?? c.start, c.title, c);
        else if (!eventsOf(c).length) add(c.start, c.title, c);
      } else add(c.start, c.stopId && !c.topic ? 'Начало вопроса' : c.title, c);
      // A question may have no story after it.
      if (c.stopId && c.interactiveDuration && c.duration > c.interactiveDuration) {
        add(c.start + c.interactiveDuration, 'История', c, true);
      }
    }
    if (oscar) {
      const events=points.filter(p=>p.diamond);
      stageTimes=[...new Set([0,...events.map(p=>p.at/100),1])].sort((a,b)=>a-b);
      stagePositions=spreadEvents(stageTimes);
      for (const point of points) point.at=100*railPosition(point.at/100);
    }
    const sorted=points.sort((a,b)=>a.at-b.at);
    sorted.forEach(({mark,at,diamond},i)=>{
        mark.style.left=at+'%';
        mark.style.setProperty('--mc',markerColor(at/100));
        const gap=Math.min(at-(sorted[i-1]?.at??-100),(sorted[i+1]?.at??200)-at);
        mark.style.width='clamp('+(diamond?8:1)+'px, '+gap+'%, 22px)';
        const fitTip=()=>{
          const tip=mark.querySelector('.question-tip');
          if (!tip) return;
          tip.style.marginLeft='0px';
          const box=tip.getBoundingClientRect();
          tip.style.marginLeft=(Math.max(0,8-box.left)+Math.min(0,innerWidth-8-box.right))+'px';
        };
        mark.onpointerenter=mark.onfocus=fitTip;
    });
  }

  function updatePanel(playing) {
    const directed = movie.panel?.isVisible;
    const hide =
      playing &&
      !directed &&
      !drag &&
      !over &&
      levels.hidden &&
      !bar.querySelector(':focus-visible') &&
      performance.now() > until;
    cinema.classList.toggle('quiet', hide);
  }

  $('play').onclick = () => {
    if (!movie) return;
    if (movie.overlayButton && !movie.overlayButton.disabled && !movie.isPlaying && movie.globalTime?.() === 0) {
      movie.overlayButton.click();
    } else {
      movie.togglePlayPause?.();
    }
    wake();
  };
  // A drawing or stand-up contest covers the film: the same buttons lead through its stages.
  // «Вперёд» goes to the next stage, «Назад» starts the contest again (its button asks to confirm).
  function stepContest(actions) {
    if ($('contestStage').classList.contains('hidden')) return false;
    actions.map(a => $('contestControls').querySelector(`[data-action="${a}"]`)).find(b => b && !b.hidden && !b.disabled)?.click();
    return true;
  }
  $('prev').onclick = () => { if (!stepContest(['replay', 'finish'])) movie?.previousPhrase(); wake(); };
  $('next').onclick = () => { if (!stepContest(['open', 'next', 'open_vote', 'finish'])) movie?.nextPhrase(); wake(); };
  $('cc').onclick = () => { movie?.toggleSubtitles?.(); wake(); };
  $('full').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else cinema.requestFullscreen?.();
  };
  seek.oninput = () => { drag = true; sync(); };
  seek.onchange = () => {
    if (begin()) movie?.seekGlobal?.(timePosition(seek.value / 10000));
    drag = false;
  };
  // A mark lies over the handle of the timeline. A press on it is a jump, a drag moves the handle.
  let pressed = null, dragged = false;
  const railValue = e => {
    const box = seek.getBoundingClientRect();
    return Math.round(10000 * Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)));
  };
  // The marks of the chapters cover most of a short insert: there a click on the line itself goes
  // to its place. The diamonds above the line still jump to their events.
  const placeInInsert = e => {
    if (!e.detail || (document.fullscreenElement && !e.target.closest('.chapter, .poll'))) return null;
    const box = seek.getBoundingClientRect();
    if (Math.abs(e.clientY - box.top - box.height / 2) > 6) return null;
    const value = railValue(e), time = timePosition(value / 10000) * (movie?.totalDuration?.() || 0);
    return movie?.transportChapters?.some(c => c.insertStart !== undefined && time >= c.insertStart && time < c.start + c.duration) ? value : null;
  };
  const markers = $('markers');
  markers.addEventListener('pointerdown', e => { dragged = false; pressed = e.button === 0 ? e.clientX : null; });
  document.addEventListener('pointermove', e => {
    if (pressed === null) return;
    if (!dragged) {
      if (Math.abs(e.clientX - pressed) < 4) return;
      dragged = true;
      markers.setPointerCapture(e.pointerId);
    }
    seek.value = railValue(e);
    seek.oninput();
  });
  document.addEventListener('pointerup', () => { if (pressed !== null && dragged) seek.onchange(); pressed = null; });
  document.addEventListener('pointercancel', () => { if (pressed !== null && dragged) drag = false; pressed = null; dragged = false; });
  markers.addEventListener('click', e => {
    const place = dragged ? null : placeInInsert(e);
    if (!dragged && place === null) return;
    e.stopPropagation();
    dragged = false;
    if (place !== null) { seek.value = place; seek.onchange(); }
  }, true);

  let tracks = [];
  function showMusic(app) {
    const status = app?.audio?.musicStatus;
    const asset = status && app.project.assets.find(a => a.id === status.id);
    const label = asset?.label || asset?.path.split('/').pop() || 'Нет трека';
    const title = label.replace(/^Jingle Bells \((.+)\)$/, '$1');
    const state = !status ? 'Музыка' : status.failed ? 'Ошибка звука' : status.paused ? 'Пауза музыки'
      : status.silent ? 'Без звука' : !status.playing ? 'Ожидание' : status.locked ? '♪ Открытие (зафикс.)' : label.startsWith('Jingle Bells') ? '♪ Jingle Bells' : '♪ Играет';
    if ($('musicName').textContent !== title) {
      $('musicName').textContent = title;
      $('musicName').title = label;
    }
    if ($('musicState').textContent !== state) $('musicState').textContent = state;
    const toggle = $('musicToggle');
    const action = status?.locked ? 'Начальная музыка зафиксирована' : status?.paused ? 'Продолжить музыку' : 'Пауза музыки';
    if (toggle.title !== action) {
      toggle.title = action;
      toggle.setAttribute('aria-label', action);
      toggle.textContent = status?.paused ? '▶' : 'Ⅱ';
    }
    toggle.disabled = !status || status.failed || Boolean(status.locked);
    $('musicPrev').disabled = $('musicNext').disabled = !status || Boolean(status.locked) || tracks.length < 2;
  }

  function changeMusic(step) {
    const current = movie?.audio?.musicStatus;
    if (!current || current.locked) return;
    const index = tracks.findIndex(a => a.id === current.id);
    const start = index < 0 && step < 0 ? 0 : index;
    movie.audio.controlMusic(step ? tracks[(start + step + tracks.length) % tracks.length].id : undefined);
    showMusic(movie);
  }
  $('musicPrev').onclick = () => changeMusic(-1);
  $('musicNext').onclick = () => changeMusic(1);
  $('musicToggle').onclick = () => changeMusic(0);

  function sync() {
    const embedVisible =
      !chroniclesEmbed.classList.contains('hidden') &&
      stageFrame.classList.contains('is-embed');
    const iframe = embedVisible ? chroniclesEmbed.querySelector('iframe') : null;
    const w = iframe?.contentWindow;
    const app = w?.__chroniclesApp || null;
    if (app && app !== movie) tracks = app.project.assets.filter(a => a.id.startsWith('audio:ny.jingle-melodic-'));
    showMusic(app);

    if (!embedVisible || !app) {
      bar.hidden = true;
      cinema.classList.remove('has-bar', 'quiet');
      if (!embedVisible) {
        movie = null;
        markerKey = '';
      }
      return;
    }

    bar.hidden = false;
    cinema.classList.add('has-bar');

    if (movie !== app) {
      movie = app;
      // The embedded film may offer replay after the credits. Keep it on the host bar.
      if (app.oscar && app.overlay) {
        const hideReplay = () => {
          if (app.phase === 'end' && !app.overlay.hidden) app.overlay.hidden = true;
        };
        const observer = new MutationObserver(hideReplay);
        observer.observe(app.overlay, { attributeFilter: ['hidden'] });
        hideReplay();
      }
      // Film getters already include the master gain after the first connection.
      if (!initialized) {
        for (const [, key] of channels) {
          setLevel(key, typeof movie[key] === 'number' ? Math.round(movie[key] * 100) : 100);
        }
        initialized = true;
      }
      applyLevels();
      for (const ev of ['pointermove', 'pointerdown', 'keydown']) {
        w.addEventListener(ev, wake);
      }
      w.addEventListener('pointerdown', () => mixer(false));
      markerKey = '';
      injectStyle(
        w.document,
        [
          '.chronicles-transport{display:none!important}',
          '.chronicles-game[data-phase="game_wait"]{padding-bottom:4vh}',
          '.chronicles-game[data-show="pole_chudes"] h2{font:700 32px/1.2 "Segoe UI",sans-serif;text-wrap:balance}',
          '.chronicles-game[data-show="pole_chudes"] .chronicles-answerline .chronicles-action{font-size:23px;padding:12px 24px}',
          // Answers of «Поле чудес» and ЧГК: the same amber button and gold field as the rest of the game.
          '.chronicles-shell{--film-accent:#ffb626;--film-ink:#fff;--film-font:system-ui,-apple-system,Segoe UI,Arial,sans-serif}',
          '.chronicles-shell .chronicles-game:not([data-groups]) .chronicles-answerline .chronicles-action{border-radius:40px;background:linear-gradient(175deg,#ffba18,#ff6200);border:1.5px solid rgba(255,218,140,.72);box-shadow:inset 0 1px 2px rgba(255,255,255,.5),0 6px 26px rgba(255,116,0,.46);font-weight:600;letter-spacing:-.01em;text-transform:none;text-shadow:0 1px 2px rgba(0,0,0,.28)}',
          '.chronicles-shell .chronicles-game:not([data-groups]) .chronicles-answerline .chronicles-action:enabled:hover{background:linear-gradient(175deg,#ffca3a,#ff7314)}',
          '.chronicles-shell .chronicles-game .chronicles-answerline input{border-radius:10px;background:#0a0d18ed;border-color:#b9a26e;color:#f6edd8;box-shadow:none}',
          '.chronicles-shell .chronicles-game .chronicles-answerline input::placeholder{color:#c9bd9d}',
          '.chronicles-game[data-show="pole_chudes"] .chronicles-wordboard button.selected{outline-color:#ffd76a}',
          '.chronicles-overlay{background:radial-gradient(ellipse 65% 65% at 50% 45%,rgba(16,18,34,.82),rgba(6,6,13,.95))!important;backdrop-filter:blur(8px)!important}',
          // The sleigh splash has its own button, the same as in the lobby (chronicles.css).
          '.chronicles-shell .chronicles-overlay:not(.sleigh-splash) button{font-size:var(--overlay-button-font,25px)!important;padding:.64em 1.9em!important}',
          '.chronicles-overlay:not(.sleigh-splash) button,.chronicles-start-btn,.chronicles-game>.primary,.chronicles-game button.primary{font-family:system-ui,-apple-system,Segoe UI,Arial,sans-serif!important;font-weight:600!important;letter-spacing:-.01em!important;border-radius:40px!important;width:auto!important;min-width:168px!important;height:auto!important;padding:13px 28px!important;background:linear-gradient(175deg,#ffba18,#ff6200)!important;color:#fff!important;border:1.5px solid rgba(255,218,140,.72)!important;box-shadow:inset 0 1px 2px rgba(255,255,255,.5),0 6px 26px rgba(255,116,0,.46)!important;text-shadow:0 1px 2px rgba(0,0,0,.28)!important;text-transform:none!important;transition:transform .09s ease,filter .14s ease,box-shadow .16s ease!important}',
          '.chronicles-overlay:not(.sleigh-splash) button:hover:not(:disabled),.chronicles-start-btn:hover:not(:disabled),.chronicles-game>.primary:hover:not(:disabled),.chronicles-game button.primary:hover:not(:disabled){background:linear-gradient(175deg,#ffca3a,#ff7314)!important;box-shadow:inset 0 1px 2px rgba(255,255,255,.65),0 8px 32px rgba(255,126,18,.62)!important}',
          '.chronicles-overlay:not(.sleigh-splash) button:active:not(:disabled),.chronicles-start-btn:active:not(:disabled),.chronicles-game>.primary:active:not(:disabled),.chronicles-game button.primary:active:not(:disabled){transform:scale(0.95)!important}',
          '.chronicles-captions{background:rgba(4,9,18,.86)!important;border:1px solid rgba(64,178,255,.32)!important;border-radius:10px!important;box-shadow:inset 0 0 18px rgba(24,128,255,.12),0 8px 24px rgba(0,0,0,.65)!important;color:#f2f7ff!important;text-shadow:0 1px 4px rgba(0,0,0,.85)!important}',
        ].join('\n'),
      );
      fitMonitor(); // the film's document has just been loaded
      wake();
    }

    const total = movie.totalDuration?.() || 0;
    if (!drag) {
      marks();
      seek.value = total ? Math.round(10000 * railPosition((movie.globalTime?.() || 0) / total)) : 0;
    }
    const pos = seek.value / 100;
    const p = seek.value / 10000;
    seek.style.setProperty('--pos', pos + '%');
    if (rail) {
      rail.style.setProperty('--pos', pos + '%');
      rail.style.setProperty('--p', String(p));
    }
    $('elapsed').textContent = clock(drag ? total*timePosition(p) : movie.globalTime?.() || 0);
    $('duration').textContent = clock(total);
    const voting = movie.votingSeconds;
    $('voteClock').hidden = voting === undefined;
    $('prev').title = movie.slidesOpen ? 'Предыдущий слайд' : movie.insertOpen ? 'Предыдущая часть' : voting === undefined ? 'Предыдущая фраза' : 'Предыдущая фраза. Голосование начнётся заново';
    $('next').title = movie.slidesOpen ? 'Следующий слайд' : movie.insertOpen ? 'Следующая часть' : voting === undefined ? 'Следующая фраза' : 'Закончить голосование без ответа';
    if (voting !== undefined) $('voteClock').textContent = 'Голосование ' + Math.floor(voting / 60) + ':' + String(Math.floor(voting % 60)).padStart(2, '0');

    const playing = Boolean(movie.isPlaying);
    $('play').classList.toggle('pause', playing);
    $('play').title = playing ? 'Пауза' : 'Воспроизвести';
    $('play').setAttribute('aria-label', $('play').title);
    $('sound').classList.toggle('off', Boolean(movie.audio?.muted));
    $('cc').classList.toggle('off', !movie.cc);
    updatePanel(playing);
  }

  sync();
  setInterval(sync, 120);
}
