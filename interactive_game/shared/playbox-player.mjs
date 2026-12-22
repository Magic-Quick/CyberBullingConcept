// Playbox player control bar for host.html (ported 1:1 from game-portal/developer.html).
// Connects to the embedded Chronicles iframe (__chroniclesApp) without modifying host.mjs core.

const $ = id => document.getElementById(id);
const cinema = $('cinema');
const stageFrame = $('stageFrame');
const chroniclesEmbed = $('chroniclesEmbed');
const bar = $('bar');
const seek = $('seek');
const levels = $('levels');

if (cinema && bar && seek && levels && chroniclesEmbed) {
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
    ['Голос', 'voiceVolume', 'voiceVolume'],
    ['Музыка', 'musicVolume', 'musicVolume'],
    ['Эффекты', 'sfxVolume', 'effectsVolume'],
  ];

  function setLevel(key, value) {
    const input = $(key);
    input.value = value;
    input.nextElementSibling.textContent = value + '%';
  }

  function applyLevels() {
    if (!movie?.audio) return;
    const master = $('masterVolume').valueAsNumber / 100;
    for (const [, key, field] of channels) {
      movie.audio[field] = master * ($(key).valueAsNumber / 100);
    }
    movie.audio.muted = master === 0;
    movie.render?.();
  }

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

  function marks() {
    const chapters = movie.transportChapters;
    const total = movie.totalDuration?.() || 0;
    const signature = JSON.stringify([chapters, total, movie.extra?.id]);
    if (signature === markerKey) return;
    markerKey = signature;
    $('markers').replaceChildren();
    if (!total || !Array.isArray(chapters) || movie.extra) return;
    function add(time, label, chapter, story = false) {
      const mark = document.createElement('button');
      mark.type = 'button';
      mark.className = chapter.stopId && !story ? 'question' : 'chapter';
      mark.style.left = (time / total * 100) + '%';
      mark.setAttribute('aria-label', label + ' · ' + clock(Math.round(time)));
      mark.onclick = () => jump(chapter, story);
      $('markers').append(mark);
    }
    for (const c of chapters) {
      add(c.start, c.stopId ? 'Начало вопроса' : c.title, c);
      // A question may have no story after it.
      if (c.stopId && c.interactiveDuration && c.duration > c.interactiveDuration) {
        add(c.start + c.interactiveDuration, 'История', c, true);
      }
    }
  }

  function updatePanel(playing) {
    marks();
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
  $('prev').onclick = () => { if (begin()) movie.previousPhrase?.(); wake(); };
  $('next').onclick = () => { if (begin()) movie.nextPhrase?.(); wake(); };
  $('cc').onclick = () => { movie?.toggleSubtitles?.(); wake(); };
  $('full').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else cinema.requestFullscreen?.();
  };
  seek.oninput = () => { drag = true; sync(); };
  seek.onchange = () => {
    if (begin()) movie?.seekGlobal?.(seek.value / 10000);
    drag = false;
  };

  function sync() {
    const embedVisible =
      !chroniclesEmbed.classList.contains('hidden') &&
      stageFrame.classList.contains('is-embed');
    const iframe = embedVisible ? chroniclesEmbed.querySelector('iframe') : null;
    const w = iframe?.contentWindow;
    const app = w?.__chroniclesApp || null;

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
      for (const [, key] of channels) {
        const val = typeof movie[key] === 'number' ? Math.round(movie[key] * 100) : 100;
        setLevel(key, val);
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
          '.chronicles-overlay{background:radial-gradient(ellipse 60% 60% at 50% 45%,#271e3ecc,#06030df2)!important;backdrop-filter:blur(8px)!important}',
          '.chronicles-overlay button,.chronicles-start-btn{font-family:system-ui,-apple-system,Segoe UI,Arial,sans-serif!important;font-weight:600!important;letter-spacing:-.01em!important;border-radius:40px!important;padding:14px 30px!important;background:linear-gradient(175deg,#ffce03,#ff6200)!important;color:#fff!important;border:1px solid rgba(255,210,120,.65)!important;box-shadow:inset 0 1px 2px rgba(255,255,255,.55),0 6px 28px rgba(255,116,0,.48)!important;text-shadow:0 1px 2px rgba(0,0,0,.25)!important;text-transform:none!important}',
          '.chronicles-overlay button:hover:not(:disabled),.chronicles-start-btn:hover:not(:disabled){background:linear-gradient(175deg,#ffd836,#ff7314)!important;box-shadow:inset 0 1px 2px rgba(255,255,255,.65),0 8px 34px rgba(255,116,0,.62)!important}',
        ].join('\n'),
      );
      wake();
    }

    const total = movie.totalDuration?.() || 0;
    if (!drag) {
      seek.value = total ? Math.round((10000 * (movie.globalTime?.() || 0)) / total) : 0;
    }
    seek.style.setProperty('--pos', seek.value / 100 + '%');
    $('elapsed').textContent = clock((total * seek.value) / 10000);
    $('duration').textContent = clock(total);

    const playing = Boolean(movie.isPlaying);
    $('play').classList.toggle('pause', playing);
    $('play').setAttribute('aria-label', playing ? 'Пауза' : 'Воспроизвести');
    $('sound').classList.toggle('off', Boolean(movie.audio?.muted));
    $('cc').classList.toggle('off', !movie.cc);
    updatePanel(playing);
  }

  sync();
  setInterval(sync, 120);
}
