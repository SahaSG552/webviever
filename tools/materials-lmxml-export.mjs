// tools/materials-lmxml-export.mjs — M0: LM.xml (экспорт Basis) → JSON.
//
// Источник: LM.xml из папки базы материалов (E:/Работа/YandexDisk/Bazis8/Кабанизм/
// #_База Материалов/LM.xml). LM.xml — это экспорт Basis из LITE_MAIN.FDB,
// в UTF-8 с полными путями групп (Group_Name = «ветка/подветка/группа»).
// Используем LM.xml вместо прямого чтения FDB через isql.exe: isql на Windows
// искажает кириллицу, а LM.xml — корректный UTF-8 от самого Basis.
//
// Выход: public/db/materials.json в формате, который читает src/materials.js:
//   { format: 2, fields: [...], rows: [[...]], groups: [...], total, stamp }
//
// Группы строятся из полных путей Group_Name: уникальные пути → ID → дерево.
//
// Запуск:
//   node tools/materials-lmxml-export.mjs [--xml PATH] [--out PATH]

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const has = (k) => argv.includes(k);

const XML = arg('--xml', 'E:/Работа/YandexDisk/Bazis8/Кабанизм/#_База Материалов/LM.xml');
const OUT = arg('--out', path.join(ROOT, 'public', 'db', 'materials.json'));

// Порядок полей — как в прежнем materials.json (src/materials.js читает по имени).
export const MATERIAL_FIELDS = [
  'ID_M', 'ARTICLE', 'NAME', 'PRICE', 'ALT_PRICE', 'COEF_EXC', 'COEF_CUT',
  'WEIGHT', 'NOAVAIL', 'ROUND_MODE', 'MEASURE', 'ID_GRM', 'GROUP_NAME',
  'GROUP_TYPE', 'THICKNESS', 'LENGTH', 'WIDTH', 'EDGE_LABEL', 'OVERHANG',
  'ISTAPE', 'TEXTURE', 'COLOR', 'COMMENT', 'SYNC',
  'TYPE_NAME', 'HAS_TEXTURE', 'TEXTURE_ORIENTATION', 'COEF_MEASURE', 'PREVIEW',
  'PROFILE_EDGE', 'GROOVE_EDGE', 'MIN_LENGTH', 'MIN_WIDTH', 'COLOR_USE',
];

const TYPE_NAMES = {
  1: 'Прочие материалы',
  2: 'Листовой и погонный материалы',
  3: 'Кромочный материал',
  4: 'Фурнитура',
};

/** Формат чисел как в прежней выгрузке UI. */
const NUM_DECIMALS = {
  PRICE: 2, COEF_EXC: 4, COEF_CUT: 4, WEIGHT: 3, ROUND_MODE: 4,
  THICKNESS: 2, LENGTH: 2, WIDTH: 2, OVERHANG: 2, COLOR: 0,
  COLOR_USE: 0, COEF_MEASURE: 4, MIN_LENGTH: 2, MIN_WIDTH: 2,
};

function fmtNum(v, dec) {
  if (v == null || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(dec) : String(v).trim();
}

/** Разбор XML без внешних зависимый (регулярное извлечение тегов). */
function parseXml(xml) {
  const materials = [];
  const re = /<Material>([\s\S]*?)<\/Material>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const body = m[1];
    const fields = {};
    const fieldRe = /<([A-Za-z_]+)>([\s\S]*?)<\/\1>|<([A-Za-z_]+)\/>/g;
    let f;
    while ((f = fieldRe.exec(body)) !== null) {
      const tag = f[1] || f[3];
      const val = f[2] != null ? f[2] : '';
      // Декодируем XML-сущности
      fields[tag] = val
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
        .trim();
    }
    materials.push(fields);
  }
  return materials;
}

/** Построить дерево групп из полных путей. */
function buildGroups(materials) {
  const pathSet = new Map(); // path → { id, name, entry, type, path, children: [] }
  const roots = [];

  // Сначала собираем все уникальные пути
  for (const mat of materials) {
    const fullPath = mat.Group_Name || '';
    if (!fullPath) continue;
    const parts = fullPath.split('/').map(p => p.trim()).filter(Boolean);
    let currentPath = '';
    let parentId = '';
    for (let i = 0; i < parts.length; i++) {
      currentPath = parts.slice(0, i + 1).join('/');
      if (!pathSet.has(currentPath)) {
        const id = String(pathSet.size + 1);
        pathSet.set(currentPath, {
          id,
          name: parts[i],
          entry: parentId,
          type: '', // будет заполнен ниже
          path: currentPath,
          children: [],
        });
        if (parentId) {
          const parent = [...pathSet.values()].find(g => g.id === parentId);
          if (parent) parent.children.push(pathSet.get(currentPath));
        } else {
          roots.push(pathSet.get(currentPath));
        }
      }
      parentId = pathSet.get(currentPath).id;
    }
  }

  // Назначаем типы групп по материалам, затем вычисляем EFFECTIVE type
  // через иерархию: если тип группы = 1 (дефолт), поднимаемся к предкам,
  // пока не найдём 2/3/4. Это то же правило, что в materials-fdb-export.mjs
  // (effectiveGroupType).
  const groupTypes = new Map(); // id → Set of types от материалов
  for (const mat of materials) {
    const fullPath = mat.Group_Name || '';
    if (!fullPath) continue;
    const type = mat.Type_Group_Material || '1';
    const g = [...pathSet.values()].find(x => x.path === fullPath);
    if (g) {
      if (!groupTypes.has(g.id)) groupTypes.set(g.id, new Set());
      groupTypes.get(g.id).add(type);
    }
  }
  // Сначала назначаем прямой тип группы (из материалов)
  for (const [id, g] of pathSet) {
    const types = groupTypes.get(g.id);
    if (types && types.size) {
      // Берём тип 2/3/4 если есть, иначе первый
      const meaningful = [...types].find(t => t === '2' || t === '3' || t === '4');
      g.type = meaningful || [...types][0];
    } else {
      g.type = '1';
    }
  }
  // Затем вычисляем effective type: поднимаемся к предкам
  const byId = new Map([...pathSet.values()].map(g => [g.id, g]));
  const effectiveType = (gid) => {
    const seen = new Set();
    let cur = gid;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const g = byId.get(cur);
      if (!g) break;
      if (g.type === '2' || g.type === '3' || g.type === '4') return g.type;
      cur = g.entry;
    }
    return '1';
  };
  for (const g of pathSet.values()) {
    g.type = effectiveType(g.id);
  }

  // Плоский список групп (как в старом формате)
  const groups = [...pathSet.values()].map(g => ({
    id: g.id,
    name: g.name,
    entry: g.entry || '',
    type: String(g.type || '1'),
    path: g.path,
  }));

  return { groups, roots };
}

/** Преобразовать материал LM.xml → ряд materials.json. */
function materialToRow(mat, groupId, groupName, groupType) {
  const row = [];
  for (const field of MATERIAL_FIELDS) {
    let v = '';
    switch (field) {
      case 'ID_M': v = mat.Article || ''; break; // ID по артикулу (уникальный)
      case 'ARTICLE': v = mat.Article || ''; break;
      case 'NAME': v = mat.Name || ''; break;
      case 'PRICE': v = fmtNum(mat.Price, 2); break;
      case 'ALT_PRICE': v = fmtNum(mat.Alt_Price, 2); break;
      case 'COEF_EXC': v = fmtNum(mat.Coef_Exc_Cutting, 4); break;
      case 'COEF_CUT': v = fmtNum(mat.Coef, 4); break;
      case 'WEIGHT': v = fmtNum(mat.Weight, 3); break;
      case 'NOAVAIL': v = mat.NoAvailable === 'Y' ? '1' : '0'; break;
      case 'ROUND_MODE': v = fmtNum(mat.Round_Mode, 4); break;
      case 'MEASURE': v = mat.Unit_Measure || ''; break;
      case 'ID_GRM': v = groupId; break;
      case 'GROUP_NAME': v = groupName || ''; break;
      case 'GROUP_TYPE': v = String(groupType || '1'); break;
      case 'THICKNESS': v = fmtNum(mat.Thickness, 2); break;
      case 'LENGTH': v = fmtNum(mat.Length, 2); break;
      case 'WIDTH': v = fmtNum(mat.Width, 2); break;
      case 'EDGE_LABEL': v = mat.Sign || ''; break;
      case 'OVERHANG': v = fmtNum(mat.Overhang, 2); break;
      case 'ISTAPE': v = mat.IsTape === 'Y' ? '1' : '0'; break;
      case 'TEXTURE': {
        let t = mat.Texture || '';
        // Нормализация: «ЛАЙТ\» → «Текстура\»
        if (t.startsWith('ЛАЙТ\\')) t = 'Текстура\\' + t.slice('ЛАЙТ\\'.length);
        v = t;
        break;
      }
      case 'COLOR': v = fmtNum(mat.Color, 0); break;
      case 'COMMENT': v = mat.Comment || ''; break;
      case 'SYNC': v = mat.Sync_External || ''; break;
      case 'TYPE_NAME': v = TYPE_NAMES[groupType] || TYPE_NAMES[1]; break;
      case 'HAS_TEXTURE': v = mat.Texture ? '1' : '0'; break;
      case 'TEXTURE_ORIENTATION': v = ''; break;
      case 'COEF_MEASURE': v = fmtNum(mat.Coef, 4); break;
      case 'PREVIEW': v = ''; break;
      case 'PROFILE_EDGE': v = ''; break;
      case 'GROOVE_EDGE': v = ''; break;
      case 'MIN_LENGTH': v = fmtNum(mat.Length, 2); break;
      case 'MIN_WIDTH': v = fmtNum(mat.Width, 2); break;
      case 'COLOR_USE': v = '0'; break;
      default: v = '';
    }
    row.push(v);
  }
  return row;
}

function main() {
  if (has('--help') || has('-h')) {
    console.log('usage: node tools/materials-lmxml-export.mjs [--xml PATH] [--out PATH]');
    return;
  }
  if (!fs.existsSync(XML)) {
    console.error('Нет файла: ' + XML);
    process.exit(1);
  }

  const xml = fs.readFileSync(XML, 'utf8');
  const materials = parseXml(xml);
  console.log('Прочитано материалов из LM.xml: ' + materials.length);

  const { groups, roots } = buildGroups(materials);
  console.log('Построено групп: ' + groups.length);

  // Карта path → group info
  const pathMap = new Map();
  for (const g of groups) pathMap.set(g.path, g);

  // Строим ряды. LM.xml не содержит ID_M — используем Article,
  // но добавляем суффикс #N для дубликатов Article.
  // Материалы без Article получают синтетический ID по имени/индексу.
  const rows = [];
  const seenArticle = new Map();
  let noArticleCounter = 0;
  for (const mat of materials) {
    const fullPath = mat.Group_Name || '';
    const g = pathMap.get(fullPath);
    const groupId = g ? g.id : '';
    const groupName = g ? g.name : '';
    const groupType = g ? Number(g.type) || 1 : 1;
    const row = materialToRow(mat, groupId, groupName, groupType);
    // ID_M — поле 0. Дубликаты Article получают суффикс #N.
    // Пустой Article — синтетический ID «_noarticle_N».
    let baseId = row[0] || '';
    if (!baseId) {
      noArticleCounter++;
      baseId = '_noarticle_' + noArticleCounter;
      row[0] = baseId;
      row[1] = row[1] || ''; // ARTICLE остаётся пустым
    } else {
      const count = seenArticle.get(baseId) || 0;
      seenArticle.set(baseId, count + 1);
      if (count > 0) row[0] = baseId + '#' + count;
    }
    rows.push(row);
  }

  const total = rows.length;
  const price = rows.reduce((s, r) => s + (Number(r[3]) || 0), 0);
  const db = {
    format: 2,
    generated: new Date().toISOString(),
    source: XML,
    stamp: `${total};${total};${price.toFixed(2)}`,
    fields: MATERIAL_FIELDS.slice(),
    rows,
    groups,
    total,
  };

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const json = JSON.stringify(db);
  fs.writeFileSync(OUT, json, 'utf8');
  console.log(`Записано: ${OUT} (${(json.length / 1048576).toFixed(2)} МБ, строк ${db.total}, групп ${groups.length})`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) main();
