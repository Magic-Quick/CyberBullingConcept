const PLAYER_URL = '../repo/dist-universe-explorer/index.html?v=ue1';

const UNIVERSES = [
  {
    id: 'base-grimdark',
    shortLabel: 'БАЗОВАЯ (ГРИМДАРК)',
    tag: 'БАЗА · LIVE',
    status: 'АКТИВНОЕ ДЕМО',
    isStub: false,
    name: '0. Ковчег «Сыгравший в Ящик»',
    sub: 'Текущая база: ИИ-Лорд + «Куклодинг»',
    desc: 'Базовый референс на движке Хроник: вступление с ИИ-Лордом и один раунд «Поле чудес» с загадкой про куклодинг. Используется как точка сравнения для новых вселенных.',
    visual: 'Гримдарк WH40K, WebGL2 depth-parallax, неоновые титры.',
    audio: 'Голос ИИ-Лорда (Geremy), мрачный синт и джинглы «Поля чудес».',
  },
  {
    id: 'office-sitcom',
    shortLabel: 'ОФИС · СИТКОМ 90-Х',
    tag: 'ВСЕЛЕННАЯ #1',
    status: 'ЗАГЛУШКА',
    isStub: true,
    name: '1. Офисный ситком 90-х',
    sub: '«Офис» + закадровый смех + VHS',
    desc: 'Псевдодокументальный американский ситком: неловкие паузы, взгляды в камеру, интервью на фоне жалюзи и закадровый смех в самые безнадёжные моменты.',
    visual: 'Эффект старой ТВ-съёмки (VHS/Betacam), флуоресцентный опенспейс, зум камеры.',
    audio: 'Закадровый смех (laugh track), фанковые бас-перебивки, гул офиса.',
  },
  {
    id: 'soviet-fairytale',
    shortLabel: 'СКАЗКА × ФЕДОТ-СТРЕЛЕЦ',
    tag: 'ВСЕЛЕННАЯ #2',
    status: 'ЗАГЛУШКА',
    isStub: true,
    name: '2. Советская сказка × Федот-стрелец',
    sub: 'Ставни бабушки, Кощей и стихотворный сказ',
    desc: 'Телесказка 90-х («В гостях у сказки»): бабушка открывает резные ставни, старички-боровички, Кощей-Заказчик и едкий стихотворный сказ в духе Леонида Филатова.',
    visual: 'Киноплёнка «Свема», терем, деревянные ставни, павильонный грим.',
    audio: 'Гусли, балалайка, скрип ставен, бойкий народно-сатирический стих.',
  },
  {
    id: 'nature-doc',
    shortLabel: 'BBC EARTH · ПРИРОДА',
    tag: 'ВСЕЛЕННАЯ #3',
    status: 'ЗАГЛУШКА',
    isStub: true,
    name: '3. Документалка про дикую природу',
    sub: 'BBC Earth / шёпот натуралиста',
    desc: 'Благоговейное научное наблюдение за редким видом офисных приматов (Homo Kuklodingus) в естественной среде обитания — экосистеме Playbox.',
    visual: 'Съёмка сквозь листья фикуса (2.5D-глубина), латинские титры видов.',
    audio: 'Шёпотный голос Аттенборо, оркестр и далёкие звуки уведомлений Slack.',
  },
  {
    id: 'noir-1940',
    shortLabel: 'НУАР 1940-Х',
    tag: 'ВСЕЛЕННАЯ #4',
    status: 'ЗАГЛУШКА',
    isStub: true,
    name: '4. Нуарный детектив 1940-х',
    sub: 'Ч/Б кино, дождь, джаз и расследование',
    desc: 'Хриплый монолог частного сыщика, расследующего ноябрьское дело об улике из девяти букв в канале #fun.',
    visual: 'Контрастное ч/б, свет сквозь жалюзи, дождь за окном, сигаретный дым.',
    audio: 'Медленный джазовый саксофон, дождь, печатная машинка.',
  },
];

const chroniclesEmbed = document.getElementById('chroniclesEmbed');
const universeButtons = document.getElementById('universeButtons');
const activeUniverseBadge = document.getElementById('activeUniverseBadge');
const stubToast = document.getElementById('stubToast');
const infoTag = document.getElementById('infoTag');
const infoStatus = document.getElementById('infoStatus');
const infoTitle = document.getElementById('infoTitle');
const infoDesc = document.getElementById('infoDesc');
const infoVisual = document.getElementById('infoVisual');
const infoAudio = document.getElementById('infoAudio');

let selectedUniverseId = UNIVERSES[0].id;
let toastTimer = null;
let pendingSceneJump = null;

function getIframeDoc() {
  return chroniclesEmbed.querySelector('iframe')?.contentDocument ?? null;
}

function mountPlayer() {
  chroniclesEmbed.innerHTML = '';
  const iframe = document.createElement('iframe');
  iframe.src = PLAYER_URL;
  iframe.title = 'Укороченная игра: Вступление + Куклодинг';
  iframe.allow = 'autoplay; fullscreen';
  iframe.addEventListener('load', () => {
    if (pendingSceneJump) {
      const target = pendingSceneJump;
      pendingSceneJump = null;
      setTimeout(() => jumpToScene(target), 250);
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

function quickSolveKukloding() {
  const doc = getIframeDoc();
  if (!doc) return;
  const wordInput = doc.querySelector('.chronicles-game input[type="text"], .chronicles-game input:not([type])');
  const submitBtn = doc.querySelector('.chronicles-game button[type="submit"], .chronicles-game .chronicles-game-submit');
  if (!wordInput) {
    showToast('Сначала перейдите в рубрику «Куклодинг» и дождитесь появления табло.');
    return;
  }
  wordInput.value = 'КУКЛОДИНГ';
  wordInput.dispatchEvent(new doc.defaultView.Event('input', { bubbles: true }));
  if (submitBtn) {
    submitBtn.click();
  } else {
    wordInput.form?.requestSubmit?.();
  }
}

function showToast(message) {
  if (toastTimer) clearTimeout(toastTimer);
  stubToast.textContent = message;
  stubToast.classList.remove('hidden');
  toastTimer = setTimeout(() => {
    stubToast.classList.add('hidden');
  }, 4200);
}

function renderUniverses() {
  universeButtons.innerHTML = '';
  for (const u of UNIVERSES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ue-universe-btn';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(u.id === selectedUniverseId));
    btn.innerHTML = `
      <span class="ue-universe-btn-top">
        <span class="ue-universe-name">${u.name}</span>
        <span class="ue-pill ${u.isStub ? 'ue-pill-stub' : 'ue-pill-live'}">${u.isStub ? 'Заглушка' : 'База'}</span>
      </span>
      <span class="ue-universe-sub">${u.sub}</span>
    `;
    btn.addEventListener('click', () => selectUniverse(u.id));
    universeButtons.appendChild(btn);
  }

  const active = UNIVERSES.find(u => u.id === selectedUniverseId) || UNIVERSES[0];
  activeUniverseBadge.textContent = `ВСЕЛЕННАЯ: ${active.shortLabel}`;
  infoTag.textContent = active.tag;
  infoStatus.textContent = active.status;
  infoTitle.textContent = active.name;
  infoDesc.textContent = active.desc;
  infoVisual.textContent = active.visual;
  infoAudio.textContent = active.audio;
}

function selectUniverse(id) {
  selectedUniverseId = id;
  renderUniverses();
  const active = UNIVERSES.find(u => u.id === id);
  if (active?.isStub) {
    showToast(`Заглушка «${active.shortLabel}»: ассеты и сценарий этой вселенной ещё не подключены — работает базовая укороченная версия.`);
  } else {
    showToast('Активна базовая укороченная версия: Вступление (ИИ-Лорд) + Рубрика «Куклодинг».');
  }
}

document.getElementById('jumpIntroBtn').addEventListener('click', () => jumpToScene('NY-LORD'));
document.getElementById('jumpRubricBtn').addEventListener('click', () => jumpToScene('NY-R2-HAND'));
document.getElementById('jumpStoryBtn').addEventListener('click', () => jumpToScene('NY-R2-STORY'));
document.getElementById('quickSolveBtn').addEventListener('click', quickSolveKukloding);
document.getElementById('reloadPlayerBtn').addEventListener('click', () => mountPlayer());

renderUniverses();
mountPlayer();
