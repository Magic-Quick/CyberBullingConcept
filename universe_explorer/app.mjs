const PLAYER_URL = '../repo/dist-universe-explorer/index.html?v=ue3';

const UNIVERSES = [
  {
    id: 'base-grimdark',
    shortLabel: 'БАЗОВАЯ (ГРИМДАРК)',
    tag: 'БАЗА · LIVE',
    status: 'АКТИВНОЕ ДЕМО',
    isStub: false,
    name: '0. Ковчег «Сыгравший в Ящик»',
    sub: 'Текущая база: ИИ-Лорд + «Куклодинг»',
    desc: 'Базовый референс на движке Хроник: короткое вступление с ИИ-Лордом и один раунд «Поле чудес» с загадкой про куклодинг. Точка сравнения для новых новогодних вселенных.',
    visual: 'Гримдарк WH40K, WebGL2 depth-parallax, неоновые титры.',
    audio: 'Голос ИИ-Лорда (Geremy), музыка вступления и джинглы «Поля чудес».',
  },
  {
    id: 'blue-light',
    shortLabel: 'ГОЛУБОЙ ОГОНЁК',
    tag: 'ВСЕЛЕННАЯ #1',
    status: 'ЗАГЛУШКА',
    isStub: true,
    name: '1. «Голубой огонёк» / Карнавальная ночь',
    sub: 'Новогодний телеэфир, столики и Лорд-конферансье',
    desc: 'Уютная советская телестудия 60–80-х: столики с мандаринами, серпантин, ИИ-Лорд в смокинге («товарищ Огурцов»), добрая ТВ-прожарка и нативные места под рекламу и «А давайте вспомним».',
    visual: 'Тёплая киноплёнка, ёлка, дождик, золотые ретро-титры, Клод-ЭВМ в колпаке.',
    audio: 'Эстрадный новогодний оркестр, звон бокалов, аплодисменты зала.',
  },
  {
    id: 'office-sitcom',
    shortLabel: 'ОФИС · СИТКОМ 90-Х',
    tag: 'ВСЕЛЕННАЯ #2',
    status: 'ЗАГЛУШКА',
    isStub: true,
    name: '2. Офисный ситком 90-х («Офис»)',
    sub: 'Старая ТВ-съёмка + закадровый смех',
    desc: 'Псевдодокументальный американский ситком с новогодней мишурой: неловкие паузы, взгляды в камеру, интервью на фоне жалюзи и закадровый смех в самые неловкие моменты.',
    visual: 'Эффект старой ТВ-съёмки (VHS/Betacam), опенспейс, зум камеры «с руки».',
    audio: 'Закадровый смех (laugh track), фанковые бас-перебивки, гул офиса.',
  },
  {
    id: 'soviet-fairytale',
    shortLabel: 'СКАЗКА × ФЕДОТ-СТРЕЛЕЦ',
    tag: 'ВСЕЛЕННАЯ #3',
    status: 'ЗАГЛУШКА',
    isStub: true,
    name: '3. Советская киносказка × Федот-стрелец',
    sub: 'Бабушка открывает ставни, Кощей и стихотворный сказ',
    desc: 'Телесказка 90-х («В гостях у сказки» + фильмы Роу): бабушка открывает резные ставни избы, старички-боровички, Кощей и бойкий добрый стихотворный сказ в духе Леонида Филатова.',
    visual: 'Киноплёнка «Свема», терем, деревянные ставни, павильонный грим.',
    audio: 'Скрип ставен, гусли, балалайка, колокольчик, народно-сатирический стих.',
  },
  {
    id: 'claude-changes-profession',
    shortLabel: 'КЛОД МЕНЯЕТ ПРОФЕССИЮ',
    tag: 'ВСЕЛЕННАЯ #4',
    status: 'ЗАГЛУШКА',
    isStub: true,
    name: '4. «Клод меняет профессию» (Гайдай)',
    sub: 'Пародия на «Иван Васильевич»: Клод отбирает профессию',
    desc: 'Гайдаевская новогодняя комедия: машина времени Шурика (терминал Антропиков с колбами и искрами), Клод отбирает профессию у команды, а коллектив наблюдает в режиме «куклодинга».',
    visual: 'Яркая советская плёнка, квартира-лаборатория, палаты, динамичный монтаж.',
    audio: 'Задорный гайдаевский оркестр/синт, треск искр, комедийные акценты.',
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

function jumpToRubric() {
  const doc = getIframeDoc();
  const marker = doc?.querySelectorAll('.chronicles-stops .game-marker')[0];
  if (!marker) {
    showToast('Плеер ещё загружается — попробуйте нажать ещё раз через секунду.');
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
document.getElementById('jumpRubricBtn').addEventListener('click', () => jumpToRubric());
document.getElementById('jumpStoryBtn').addEventListener('click', () => jumpToScene('NY-R2-STORY'));
document.getElementById('quickSolveBtn').addEventListener('click', quickSolveKukloding);
document.getElementById('reloadPlayerBtn').addEventListener('click', () => mountPlayer());

renderUniverses();
mountPlayer();
