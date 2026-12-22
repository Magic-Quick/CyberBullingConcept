import { UNIVERSE_SCRIPTS } from './scripts_data.mjs?v=ue20';

const UNIVERSES = [
  {
    id: 'base-grimdark',
    label: '0. Сыгравший в ящик',
    shortLabel: '0. Сыгравший в ящик',
    badge: 'СЫГРАВШИЙ В ЯЩИК',
    url: '../repo/dist-universe-explorer/index.html?v=ue43',
    summary: 'Оригинальный Ковчег «Сыгравший в ящик» · ИИ-Лорд + видео r2',
  },
  {
    id: 'blue-light',
    label: '1. PlayBox TV',
    shortLabel: '1. PlayBox TV',
    badge: 'PLAYBOX TV',
    url: '../repo/dist-ue-blue-light/index.html?v=ue43',
    summary: 'PlayBox TV ~2007 · Geremy · оркестр Огонька · параллакс камеры',
  },
  {
    id: 'office-sitcom',
    label: '2. Санитарный корпоратив',
    shortLabel: '2. Ситком',
    badge: 'САНИТАРНЫЙ КОРПОРАТИВ',
    url: '../repo/dist-ue-office-sitcom/index.html?v=ue43',
    summary: 'Санитарный корпоратив · Geremy · гитарный джингл v3 · смех зала · параллакс камеры',
  },
  {
    id: 'soviet-fairytale',
    label: '3. Игровой ларец',
    shortLabel: '3. Ларец',
    badge: 'ИГРОВОЙ ЛАРЕЦ',
    url: '../repo/dist-ue-soviet-fairytale/index.html?v=ue43',
    summary: 'Игровой ларец · Geremy по строфам · В гостях у сказки + Три орешка · параллакс камеры',
  },
  {
    id: 'claude-changes-profession',
    label: '4. Клод от Антропиков отменяет профессию',
    shortLabel: '4. Клод',
    badge: 'КЛОД ОТ АНТРОПИКОВ',
    url: '../repo/dist-ue-claude-profession/index.html?v=ue43',
    summary: 'Клод от Антропиков отменяет профессию · Geremy · Зацепин (чистый инструментал) · параллакс камеры',
  },
];

const chroniclesEmbed = document.getElementById('chroniclesEmbed');
const universeButtons = document.getElementById('universeButtons');
const stickyUniverseButtons = document.getElementById('stickyUniverseButtons');
const activeUniverseBadge = document.getElementById('activeUniverseBadge');
const infoSummary = document.getElementById('infoSummary');
const stubToast = document.getElementById('stubToast');
const scriptContent = document.getElementById('scriptContent');
const scriptModeTabs = [...document.querySelectorAll('#scriptModeTabs .ue-mode-tab')];
const playerSection = document.getElementById('playerSection');
const scriptSection = document.getElementById('scriptSection');

const urlParams = new URLSearchParams(location.search);
const isEmbedPlayer = urlParams.get('embed') === 'player';
if (isEmbedPlayer) {
  document.body.classList.add('ue-embed-player');
}

let selectedUniverseId = urlParams.get('u') || UNIVERSES[1].id;
if (!UNIVERSES.some(u => u.id === selectedUniverseId)) selectedUniverseId = UNIVERSES[1].id;
let selectedMode = 'all';
let toastTimer = null;
let pendingSceneJump = null;

function notifyParent() {
  if (!isEmbedPlayer || window.parent === window) return;
  const active = getActive();
  window.parent.postMessage({
    type: 'ue-universe-change',
    id: active.id,
    label: active.label,
    badge: active.badge,
  }, '*');
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function getIframeDoc() {
  return chroniclesEmbed.querySelector('iframe')?.contentDocument ?? null;
}

function getActiveIndex() {
  const idx = UNIVERSES.findIndex(u => u.id === selectedUniverseId);
  return idx >= 0 ? idx : 0;
}

function getActive() {
  return UNIVERSES[getActiveIndex()];
}

function mountPlayer() {
  const active = getActive();
  chroniclesEmbed.innerHTML = '';
  const iframe = document.createElement('iframe');
  iframe.src = active.url;
  iframe.title = `Chronicles · ${active.label}`;
  iframe.allow = 'autoplay; fullscreen';
  iframe.addEventListener('load', () => {
    if (pendingSceneJump) {
      const target = pendingSceneJump;
      pendingSceneJump = null;
      setTimeout(() => jumpToScene(target), 280);
    }
  });
  chroniclesEmbed.appendChild(iframe);
}

function jumpToScene(sceneId) {
  const doc = getIframeDoc();
  if (!doc || !doc.defaultView) {
    pendingSceneJump = sceneId;
    return;
  }
  doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-jump-scene', { detail: { sceneId } }));
}

function jumpToRubric() {
  const doc = getIframeDoc();
  const marker = doc?.querySelectorAll('.chronicles-stops .game-marker')[0];
  if (!marker) {
    showToast('Плеер ещё загружается — нажмите ещё раз через секунду.');
    return;
  }
  marker.click();
}

function quickSolveKukloding() {
  const doc = getIframeDoc();
  if (!doc || !doc.defaultView) return;
  doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-solve-game'));
}

function showToast(message) {
  if (toastTimer) clearTimeout(toastTimer);
  stubToast.textContent = message;
  stubToast.classList.remove('hidden');
  toastTimer = setTimeout(() => stubToast.classList.add('hidden'), 2600);
}

function countSpeechBlocks(act) {
  return act.items.reduce((sum, item) => {
    if (item.type === 'speech') return sum + 1;
    if (item.type === 'reactionGroup') return sum + item.items.length;
    return sum;
  }, 0);
}

function pluralLines(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} реплика`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} реплики`;
  return `${n} реплик`;
}

function renderSpeech(item) {
  const card = el('article', 'ue-speech');
  const head = el('div', 'ue-speech-head');
  head.append(
    el('span', 'ue-speech-speaker', 'ГОЛОС ЛОРДА'),
    el('span', 'ue-speech-id', item.id),
  );
  const text = el('p', 'ue-speech-text', item.text);
  card.append(head, text);
  return card;
}

function renderScriptItem(item) {
  if (item.type === 'speech') {
    return renderSpeech(item);
  }
  if (item.type === 'sound') {
    const cue = el('div', 'ue-cue ue-cue-sound');
    cue.append(el('span', 'ue-cue-tag', 'ЗВУК'), el('span', '', item.text));
    return cue;
  }
  if (item.type === 'shot') {
    const cue = el('div', 'ue-cue ue-cue-shot');
    cue.append(el('span', 'ue-cue-tag', 'КАДР'), el('span', '', item.text));
    return cue;
  }
  if (item.type === 'screen') {
    const cue = el('div', 'ue-cue ue-cue-screen');
    cue.append(el('span', 'ue-cue-tag', item.label || 'ЭКРАН'), el('span', '', item.text));
    return cue;
  }
  if (item.type === 'tolya') {
    const box = el('aside', 'ue-tolya');
    box.append(el('span', 'ue-tolya-label', item.label), document.createTextNode(item.text));
    return box;
  }
  if (item.type === 'reactionGroup') {
    const group = el('div', 'ue-reaction-group');
    group.append(el('h4', '', item.title));
    for (const sub of item.items) {
      group.append(renderSpeech(sub));
    }
    return group;
  }
  return el('p', 'ue-meta-row', item.text || '');
}

function syncToggleAllLabel(btn) {
  const visibleActs = [...scriptContent.querySelectorAll('.ue-act')].filter(d => !d.hidden);
  btn.textContent = visibleActs.some(d => d.open) ? 'Свернуть всё' : 'Раскрыть всё';
}

function applyModeFilter() {
  for (const tab of scriptModeTabs) {
    tab.setAttribute('aria-selected', String(tab.dataset.mode === selectedMode));
  }
  const acts = [...scriptContent.querySelectorAll('.ue-act')];
  for (const d of acts) {
    const match = selectedMode === 'all' || d.dataset.kind === selectedMode;
    d.hidden = !match;
    if (match) {
      // Keep reaction bank folded by default in "all" view so Act I -> Act II -> Story read cleanly.
      d.open = selectedMode === 'all' ? d.dataset.kind !== 'reactions' : true;
    }
  }
  const toggleBtn = scriptContent.querySelector('[data-role="toggle-all"]');
  if (toggleBtn) syncToggleAllLabel(toggleBtn);
}

function renderScript() {
  const active = getActive();
  const activeIdx = getActiveIndex();
  const script = UNIVERSE_SCRIPTS[active.id];
  scriptContent.innerHTML = '';

  if (!script) {
    scriptContent.append(el('p', 'ue-meta-row', 'Сценарий для этой вселенной пока не добавлен.'));
    return;
  }

  // Header
  const header = el('header', 'ue-script-header');
  const eyebrow = el('div', 'ue-script-eyebrow');
  eyebrow.append(
    el('span', 'ue-script-badge', active.badge),
    el('span', 'ue-script-source', 'Принцип вселенной и сценарий выпуска'),
  );
  header.append(eyebrow, el('h1', 'ue-script-title', script.title));

  if (script.meta?.length) {
    const metaBox = el('div', 'ue-script-meta');
    for (const row of script.meta) {
      const p = el('div', 'ue-meta-row');
      p.append(el('strong', '', `${row.label}:`), document.createTextNode(row.value));
      metaBox.append(p);
    }
    header.append(metaBox);
  }

  const toolbar = el('div', 'ue-script-toolbar');
  const jumps = el('div', 'ue-script-jumps');

  const btnIntro = el('button', 'ue-script-link-btn', '▶ Вступление в плеере');
  btnIntro.type = 'button';
  btnIntro.addEventListener('click', () => {
    playerSection.scrollIntoView({ behavior: 'smooth' });
    jumpToScene('NY-LORD');
  });

  const btnRubric = el('button', 'ue-script-toggle-all', '🎯 Куклодинг');
  btnRubric.type = 'button';
  btnRubric.addEventListener('click', () => {
    playerSection.scrollIntoView({ behavior: 'smooth' });
    jumpToRubric();
  });

  const btnStory = el('button', 'ue-script-toggle-all', '📖 История (A+B)');
  btnStory.type = 'button';
  btnStory.addEventListener('click', () => {
    playerSection.scrollIntoView({ behavior: 'smooth' });
    jumpToScene('NY-R2-STORY');
  });

  jumps.append(btnIntro, btnRubric, btnStory);

  if (script.fullScriptHref) {
    const fullLink = el('a', 'ue-script-toggle-all', script.fullScriptLabel || 'Полный сценарий →');
    fullLink.href = script.fullScriptHref;
    jumps.append(fullLink);
  }

  const toggleAllBtn = el('button', 'ue-script-toggle-all', 'Свернуть всё');
  toggleAllBtn.type = 'button';
  toggleAllBtn.dataset.role = 'toggle-all';
  toggleAllBtn.addEventListener('click', () => {
    const visibleActs = [...scriptContent.querySelectorAll('.ue-act')].filter(d => !d.hidden);
    const shouldOpen = !visibleActs.some(d => d.open);
    for (const d of visibleActs) d.open = shouldOpen;
    syncToggleAllLabel(toggleAllBtn);
  });

  toolbar.append(jumps, toggleAllBtn);
  header.append(toolbar);
  scriptContent.append(header);

  // Acts
  for (const act of script.acts) {
    const details = el('details', 'ue-act');
    details.dataset.kind = act.kind;
    details.id = act.id;
    details.open = act.kind !== 'reactions';

    const summary = el('summary');
    summary.append(
      el('span', 'ue-act-title', act.title),
      el('span', 'ue-act-count', pluralLines(countSpeechBlocks(act))),
    );
    details.append(summary);

    const body = el('div', 'ue-act-body');
    for (const item of act.items) {
      body.append(renderScriptItem(item));
    }
    details.append(body);
    details.addEventListener('toggle', () => syncToggleAllLabel(toggleAllBtn));
    scriptContent.append(details);
  }

  // Prev / Next Universe Pager
  const prev = UNIVERSES[(activeIdx - 1 + UNIVERSES.length) % UNIVERSES.length];
  const next = UNIVERSES[(activeIdx + 1) % UNIVERSES.length];

  const pager = el('nav', 'ue-pager');
  pager.setAttribute('aria-label', 'Переход между вселенными');

  const prevBtn = el('button', 'ue-pager-btn');
  prevBtn.type = 'button';
  prevBtn.append(el('span', 'ue-pager-sub', '← Предыдущая вселенная'), document.createTextNode(prev.label));
  prevBtn.addEventListener('click', () => selectUniverse(prev.id, { scrollTo: 'script' }));

  const topBtn = el('a', 'btn btn-sm', '↑ К пульту');
  topBtn.href = '#playerSection';

  const nextBtn = el('button', 'ue-pager-btn next');
  nextBtn.type = 'button';
  nextBtn.append(el('span', 'ue-pager-sub', 'Следующая вселенная →'), document.createTextNode(next.label));
  nextBtn.addEventListener('click', () => selectUniverse(next.id, { scrollTo: 'script' }));

  pager.append(prevBtn, topBtn, nextBtn);
  scriptContent.append(pager);

  applyModeFilter();
}

function renderUniverses() {
  document.body.dataset.universe = selectedUniverseId;

  universeButtons.innerHTML = '';
  stickyUniverseButtons.innerHTML = '';

  for (const u of UNIVERSES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ue-universe-btn';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(u.id === selectedUniverseId));
    btn.title = u.summary;
    btn.textContent = u.label;
    btn.addEventListener('click', () => selectUniverse(u.id));
    universeButtons.appendChild(btn);

    const mini = document.createElement('button');
    mini.type = 'button';
    mini.className = 'ue-mini-btn';
    mini.setAttribute('role', 'radio');
    mini.setAttribute('aria-checked', String(u.id === selectedUniverseId));
    mini.title = u.label;
    mini.textContent = u.shortLabel;
    mini.addEventListener('click', () => selectUniverse(u.id));
    stickyUniverseButtons.appendChild(mini);
  }

  const active = getActive();
  activeUniverseBadge.textContent = active.badge;
  infoSummary.textContent = active.summary;
  document.title = `${active.badge} · Вселенные · Прототип и сценарий`;
}

function selectUniverse(id, options = {}) {
  if (id === selectedUniverseId && chroniclesEmbed.querySelector('iframe')) return;
  selectedUniverseId = id;
  pendingSceneJump = null;
  const u = new URL(location.href);
  u.searchParams.set('u', id);
  history.replaceState(null, '', u.toString());
  renderUniverses();
  mountPlayer();
  if (!isEmbedPlayer) {
    renderScript();
  }
  notifyParent();
  const active = getActive();
  showToast(`Загружена вселенная: ${active.badge}`);
  if (options.scrollTo === 'script' && !isEmbedPlayer) {
    scriptSection.scrollIntoView({ behavior: 'smooth' });
  } else if (options.scrollTo === 'player' && !isEmbedPlayer) {
    playerSection.scrollIntoView({ behavior: 'smooth' });
  }
}

window.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'ue-set-universe' && UNIVERSES.some(u => u.id === data.id)) {
    selectUniverse(data.id);
  }
});

for (const tab of scriptModeTabs) {
  tab.addEventListener('click', () => {
    selectedMode = tab.dataset.mode;
    applyModeFilter();
  });
}

document.getElementById('jumpIntroBtn').addEventListener('click', () => jumpToScene('NY-LORD'));
document.getElementById('jumpRubricBtn').addEventListener('click', () => jumpToRubric());
document.getElementById('jumpStoryBtn').addEventListener('click', () => jumpToScene('NY-R2-STORY'));
document.getElementById('quickSolveBtn').addEventListener('click', quickSolveKukloding);
document.getElementById('reloadPlayerBtn').addEventListener('click', () => mountPlayer());

renderUniverses();
mountPlayer();
if (!isEmbedPlayer) {
  renderScript();
}
notifyParent();
