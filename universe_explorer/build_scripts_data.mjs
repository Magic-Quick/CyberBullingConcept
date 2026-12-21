import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ueDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(ueDir, '..');
const outPath = path.join(ueDir, 'scripts_data.mjs');

function cleanInlineMd(s) {
  return String(s || '')
    .replace(/`?\[ЗАДАЧА ГЕНЕРАЦИИ:\s*[^\]]+\]`?\s*[—–-]*\s*/gi, '')
    .replace(/`universe_explorer\/[^`]+`\s*[—–-]*\s*/gi, '')
    .replace(/`([a-z0-9_./-]+\.(?:png|webp|jpg|mp3|mp4))`\s*[—–-]*\s*/gi, '')
    .replace(/``+/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[—–-]+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanCueText(s) {
  const out = cleanInlineMd(s)
    .replace(/\s*\(≤\s*[\d.,]+\s*с\)/gi, '')
    .replace(/\s*\(ответ и тред (?:скрыты|закрыты)\)/gi, '')
    .replace(/Табло исчезает\.\s*Чистая экспозиция\s*\([\d.,]+\s*с\)\s*/gi, 'Табло сменяется показом ')
    .replace(/Табло сменяется\s+чистой экспозицией\s*\([\d.,]+\s*с\)\s+распечатки/gi, 'Табло сменяется распечаткой')
    .replace(/\s*Чистая экспозиция\s*\([\d.,]+\s*с\)\s*/gi, ' ')
    .replace(/\s*чистой экспозицией\s*\([\d.,]+\s*с\)\s*/gi, ' ')
    .replace(/\s*Чистая экспозиция\s*[\d.,]+\s*с\s*(?:до речи)?\.?/gi, '')
    .replace(/\s*Чистая экспозиция\s*[\d.,]+\s*с,\s*/gi, ' ')
    .replace(/,\s*чтобы зритель мгновенно считал то же лицо\.?/gi, '.')
    .replace(/\s+\./g, '.')
    .replace(/\.\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .replace(/^,\s*/, '')
    .trim();
  return out ? out[0].toUpperCase() + out.slice(1) : out;
}

function isInternalMeta(label) {
  return /^(статус|факты\s+раунда)/i.test(label.trim());
}

function cleanMetaLabel(label) {
  return label
    .replace(/\s*\(универсальная под любые вопросы\)/gi, '')
    .trim();
}

function cleanSpeechText(s) {
  return s
    .split('\n')
    .map(line => line.trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && idx < arr.length - 1))
    .join('\n')
    .replace(/`+/g, '')
    .trim();
}

function parseUniverseMarkdown(mdPath, universeId) {
  const raw = fs.readFileSync(mdPath, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = raw.split('\n');

  let title = '';
  const meta = [];
  const acts = []; // { id, title, kind: 'act1'|'act2'|'reactions'|'story', items: [] }
  let currentAct = null;
  let currentGroup = null;
  let inReactions = false;
  let inHeader = true;

  const ensureAct = (actTitle, kind) => {
    const act = {
      id: `${universeId}-${acts.length + 1}`,
      title: cleanInlineMd(actTitle),
      kind,
      items: [],
    };
    acts.push(act);
    currentAct = act;
    currentGroup = null;
    return act;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed || trimmed === '---') {
      continue;
    }

    if (trimmed.startsWith('# ')) {
      title = cleanInlineMd(trimmed.slice(2));
      continue;
    }

    // Header metadata blockquotes before first ##
    if (inHeader && trimmed.startsWith('>')) {
      const content = trimmed.replace(/^>\s*/, '');
      const m = content.match(/^\*\*([^:*]+):\*\*\s*(.+)$/);
      if (m) {
        const label = cleanMetaLabel(cleanInlineMd(m[1]));
        if (!isInternalMeta(label)) {
          meta.push({ label, value: cleanInlineMd(m[2]) });
        }
      }
      continue;
    }

    // Act heading (##)
    if (trimmed.startsWith('## ')) {
      inHeader = false;
      inReactions = false;
      const heading = trimmed.slice(3).trim();
      const kind = /АКТ\s*I\b/i.test(heading) && !/АКТ\s*II\b/i.test(heading)
        ? 'act1'
        : /АКТ\s*II\b/i.test(heading)
          ? 'act2'
          : 'other';
      ensureAct(heading, kind);
      continue;
    }

    // Subsection heading (###)
    if (trimmed.startsWith('### ')) {
      const heading = trimmed.slice(4).trim();
      if (/банк\s+реакц/i.test(heading)) {
        inReactions = true;
        ensureAct(heading, 'reactions');
      } else if (/общее\s+продолжение/i.test(heading)) {
        inReactions = false;
        ensureAct(heading, 'story');
      } else {
        inReactions = false;
        ensureAct(heading, 'other');
      }
      continue;
    }

    if (!currentAct) {
      ensureAct('Сценарий', 'act1');
    }

    // Tolya block callout
    if (trimmed.startsWith('>')) {
      const content = trimmed.replace(/^>\s*/, '');
      const tm = content.match(/^\*\*\[([^\]]+)\]:?\*\*:?\s*(.+)$/);
      if (tm) {
        currentAct.items.push({
          type: 'tolya',
          label: cleanInlineMd(tm[1]),
          text: cleanInlineMd(tm[2]),
        });
      } else {
        currentAct.items.push({
          type: 'note',
          text: cleanInlineMd(content),
        });
      }
      continue;
    }

    // Reaction group heading (**1. Верная буква:**)
    const gm = trimmed.match(/^\*\*(\d+\.\s*[^*]+?):?\*\*$/);
    if (gm) {
      currentGroup = {
        type: 'reactionGroup',
        title: cleanInlineMd(gm[1]).replace(/:$/, ''),
        items: [],
      };
      currentAct.items.push(currentGroup);
      continue;
    }

    // Standalone or bullet voice line
    const vm = trimmed.match(/^(?:-\s*)?`?\[ГОЛОС ЛОРДА ([^\]]+)\]`?$/);
    if (vm) {
      const id = vm[1].trim();
      const bodyLines = [];
      i++;
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (/^`?\[КОНЕЦ РЕПЛИКИ\]`?$/.test(cur)) {
          break;
        }
        bodyLines.push(lines[i]);
        i++;
      }
      const speech = {
        type: 'speech',
        id,
        text: cleanSpeechText(bodyLines.join('\n')),
      };
      if (inReactions && currentGroup) {
        currentGroup.items.push(speech);
      } else {
        currentAct.items.push(speech);
      }
      continue;
    }

    // Director tags: [ЗВУК: ...], [КАДР: ...], [ЭКРАН ...: ...]
    const tagMatch = trimmed.match(/^\[(ЗВУК|КАДР|ЭКРАН[^\]]*):\s*([\s\S]+)\]$/);
    if (tagMatch) {
      const rawKind = tagMatch[1].trim();
      const val = tagMatch[2].trim();
      if (rawKind === 'ЗВУК') {
        currentAct.items.push({ type: 'sound', text: cleanInlineMd(val) });
      } else if (rawKind === 'КАДР') {
        currentAct.items.push({ type: 'shot', text: cleanCueText(val) });
      } else {
        currentAct.items.push({ type: 'screen', label: cleanInlineMd(rawKind), text: cleanCueText(val) });
      }
      continue;
    }

    // Fallback paragraph
    currentAct.items.push({ type: 'note', text: cleanInlineMd(trimmed) });
  }

  return {
    id: universeId,
    title,
    meta,
    acts,
  };
}

function parseBaseGrimdark(projectMdPath) {
  const raw = fs.readFileSync(projectMdPath, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const speechMap = new Map();
  for (const m of raw.matchAll(/\[ГОЛОС ЛОРДА ([^\]]+)\]\n([\s\S]*?)\n\[КОНЕЦ РЕПЛИКИ\]/g)) {
    speechMap.set(m[1].trim(), cleanSpeechText(m[2]));
  }

  const pick = ids =>
    ids
      .filter(id => speechMap.has(id))
      .map(id => ({ type: 'speech', id, text: speechMap.get(id) }));

  const groups = [
    { title: '1. Верная буква', ids: ['R2.БУКВА.ВЕРНО.1', 'R2.БУКВА.ВЕРНО.2', 'R2.БУКВА.ВЕРНО.3'] },
    { title: '2. Верная буква, но не в той клетке', ids: ['R2.БУКВА.ДРУГОЕ_МЕСТО.1', 'R2.БУКВА.ДРУГОЕ_МЕСТО.2', 'R2.БУКВА.ДРУГОЕ_МЕСТО.3'] },
    { title: '3. Неверная буква (сжигает попытку)', ids: ['R2.БУКВА.НЕВЕРНО.1', 'R2.БУКВА.НЕВЕРНО.2', 'R2.БУКВА.НЕВЕРНО.3', 'R2.БУКВА.НЕВЕРНО.4', 'R2.БУКВА.НЕВЕРНО.5'] },
    { title: '4. Неверные слова целиком', ids: ['R2.СЛОВО.НЕВЕРНО.1', 'R2.СЛОВО.НЕВЕРНО.2', 'R2.СЛОВО.НЕВЕРНО.3'] },
    { title: '5. Повтор / технический ввод (не штрафует)', ids: ['R2.ПОВТОР.1', 'R2.ПОВТОР.2', 'R2.ПОВТОР.3', 'R2.ВВОД.ПУСТО.1', 'R2.ВВОД.ПУСТО.2', 'R2.ВВОД.НЕКОРРЕКТНО', 'R2.ВВОД.ДЛИНА.1', 'R2.ВВОД.ДЛИНА.2', 'R2.ВВОД.ДЛИНА.3', 'R2.РАЗДЕЛЕНИЕ'] },
    { title: '6. Исходы раунда', ids: ['R2.ВЕРНО', 'R2.ЛИМИТ'] },
  ];

  return {
    id: 'base-grimdark',
    title: 'ВСЕЛЕННАЯ 0: «СЫГРАВШИЙ В ЯЩИК»',
    fullScriptHref: '../game-portal/developer.html',
    fullScriptLabel: 'Полный сценарий всех 3 раундов (Разработчик) →',
    meta: [
      { label: 'Сеттинг и тон', value: 'Офлайн Продакшен-Ковчег «Сыгравший в ящик», мрачный sci-fi гримдарк, серьёзный визуал против невозмутимого сарказма (Dread Contrast)' },
      { label: 'Сквозная механика', value: 'Заблокированные шестерни Курантов (23:59:59) — пока команда не пройдёт раунды, Новый год не наступит' },
    ],
    acts: [
      {
        id: 'base-grimdark-1',
        title: 'АКТ I. ВЫХОД ИИ-ЛОРДА: ЗАМОРОЗКА КУРАНТОВ',
        kind: 'act1',
        items: [
          { type: 'sound', text: 'Новогодний хоррор-вальс на фоне эмбиента тронного зала Ковчега.' },
          { type: 'shot', text: 'Тронный зал Лорда. Над троном горит промышленный хронометр 23:59:59, стрелка мертва.' },
          ...pick(['INTRO.01', 'INTRO.02', 'INTRO.03', 'INTRO.05']),
        ],
      },
      {
        id: 'base-grimdark-2',
        title: 'АКТ II. РУБРИКА «ПОЛЕ ЧУДЕС»: ВТОРАЯ ШЕСТЕРНЯ',
        kind: 'act2',
        items: [
          { type: 'sound', text: 'Джингл «Поля чудес» и холодный щелчок промышленного табло.' },
          { type: 'shot', text: 'Карточка Виктории Фесенко, затем синее табло на 9 закрытых ячеек и заблюренный скриншот #fun.' },
          ...pick(['R2.ВХОД', 'R2.КОНТЕКСТ', 'R2.ВОПРОС']),
        ],
      },
      {
        id: 'base-grimdark-3',
        title: 'Полный банк реакций ИИ-Лорда',
        kind: 'reactions',
        items: groups.map(g => ({
          type: 'reactionGroup',
          title: g.title,
          items: pick(g.ids),
        })).filter(g => g.items.length > 0),
      },
      {
        id: 'base-grimdark-4',
        title: 'Общее продолжение (после любого исхода)',
        kind: 'story',
        items: [
          { type: 'screen', label: 'ЭКРАН R2', text: 'Табло сменяется подлинным скриншотом #fun с ответом Вики и комментарием Максима Мамусина.' },
          ...pick(['R2.ИСТОРИЯ']),
        ],
      },
    ],
  };
}

const data = {
  'base-grimdark': parseBaseGrimdark(path.join(root, 'repo/src/chronicles/universe-explorer-project.md')),
  'blue-light': parseUniverseMarkdown(path.join(ueDir, 'scripts/01_blue_light_script.md'), 'blue-light'),
  'office-sitcom': parseUniverseMarkdown(path.join(ueDir, 'scripts/02_office_sitcom_script.md'), 'office-sitcom'),
  'soviet-fairytale': parseUniverseMarkdown(path.join(ueDir, 'scripts/03_soviet_fairytale_script.md'), 'soviet-fairytale'),
  'claude-changes-profession': parseUniverseMarkdown(path.join(ueDir, 'scripts/04_claude_profession_script.md'), 'claude-changes-profession'),
};

const banner = `// Auto-generated by universe_explorer/build_scripts_data.mjs — do not edit manually.\n`;
fs.writeFileSync(outPath, `${banner}export const UNIVERSE_SCRIPTS = ${JSON.stringify(data, null, 2)};\n`, 'utf8');

for (const [id, s] of Object.entries(data)) {
  const speechCount = s.acts.reduce((sum, a) => {
    return sum + a.items.reduce((n, item) => n + (item.type === 'speech' ? 1 : item.type === 'reactionGroup' ? item.items.length : 0), 0);
  }, 0);
  console.log(`${id}: ${s.acts.length} acts, ${speechCount} voice blocks, ${s.meta.length} meta rows`);
}
