// src/catalog/lmxml-import.js — импорт LM.xml (экспорт Basis) в локальный каталог.
//
// LM.xml — это экспорт Basis из LITE_MAIN.FDB, в UTF-8 с полными путями групп
// (Group_Name = «ветка/подветка/группа»). Парсим в браузере и конвертируем
// в формат локального каталога (src/catalog/local.js).

const TYPE_NAMES = {
  1: 'Прочие материалы',
  2: 'Листовой и погонный материалы',
  3: 'Кромочный материал',
  4: 'Фурнитура',
};

/** Декодировать XML-сущности. */
function decodeXml(s) {
  return String(s || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .trim();
}

/** Разобрать LM.xml → массив материалов (поля как в XML). */
export function parseLmXml(xmlText) {
  const materials = [];
  const re = /<Material>([\s\S]*?)<\/Material>/g;
  let m;
  while ((m = re.exec(xmlText)) !== null) {
    const body = m[1];
    const fields = {};
    const fieldRe = /<([A-Za-z_]+)>([\s\S]*?)<\/\1>|<([A-Za-z_]+)\/>/g;
    let f;
    while ((f = fieldRe.exec(body)) !== null) {
      const tag = f[1] || f[3];
      fields[tag] = f[2] != null ? decodeXml(f[2]) : '';
    }
    materials.push(fields);
  }
  return materials;
}

/** Формат числа как в публикации (2 знака после точки для денег/размеров). */
function fmtNum(v, dec = 2) {
  if (v == null || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(dec) : String(v).trim();
}

/** Нормализация TEXTURE-пути: «ЛАЙТ\» → «Текстура\». */
function normalizeTexture(t) {
  const s = String(t || '');
  return s.startsWith('ЛАЙТ\\') ? 'Текстура\\' + s.slice('ЛАЙТ\\'.length) : s;
}

/**
 * Конвертировать материал LM.xml → объект локального каталога (поля как в публикации).
 * @param {object} mat поле тегов из LM.xml
 * @returns {object} объект с полями NAME, ARTICLE, ID_M, …
 */
export function lmxmlMaterialToItem(mat) {
  const groupType = String(mat.Type_Group_Material || '1');
  const typeName = TYPE_NAMES[groupType] || TYPE_NAMES[1];
  const article = mat.Article || '';
  return {
    ID_M: article,           // ID по артикулу (уникальный в LM.xml)
    ARTICLE: article,
    NAME: mat.Name || '',
    PRICE: fmtNum(mat.Price, 2),
    ALT_PRICE: fmtNum(mat.Alt_Price, 2),
    COEF_EXC: fmtNum(mat.Coef_Exc_Cutting, 4),
    COEF_CUT: fmtNum(mat.Coef, 4),
    WEIGHT: fmtNum(mat.Weight, 3),
    NOAVAIL: mat.NoAvailable === 'Y' ? '1' : '0',
    ROUND_MODE: fmtNum(mat.Round_Mode, 4),
    MEASURE: mat.Unit_Measure || '',
    ID_GRM: '',              // будет заполнен при загрузке по GROUP_NAME
    GROUP_NAME: mat.Group_Name || '',
    GROUP_TYPE: groupType,
    TYPE_NAME: typeName,
    THICKNESS: fmtNum(mat.Thickness, 2),
    LENGTH: fmtNum(mat.Length, 2),
    WIDTH: fmtNum(mat.Width, 2),
    EDGE_LABEL: mat.Sign || '',
    OVERHANG: fmtNum(mat.Overhang, 2),
    ISTAPE: mat.IsTape === 'Y' ? '1' : '0',
    TEXTURE: normalizeTexture(mat.Texture),
    COLOR: fmtNum(mat.Color, 0),
    COMMENT: mat.Comment || '',
    SYNC: mat.Sync_External || '',
    HAS_TEXTURE: mat.Texture ? '1' : '0',
    TEXTURE_ORIENTATION: '',
    COEF_MEASURE: fmtNum(mat.Coef, 4),
    PREVIEW: '',
    PROFILE_EDGE: '',
    GROOVE_EDGE: '',
    MIN_LENGTH: fmtNum(mat.Length, 2),
    MIN_WIDTH: fmtNum(mat.Width, 2),
    COLOR_USE: '0',
  };
}

/**
 * Импорт LM.xml → объект локального каталога.
 * @param {string} xmlText содержимое LM.xml
 * @param {object} [db] текущая база материалов (для резолва ID_GRM по GROUP_NAME)
 * @returns {{version:number, baseStamp:string, items:object, deleted:Array}}
 */
export function lmxmlToCatalog(xmlText, db = null) {
  const materials = parseLmXml(xmlText);
  const items = {};
  // LM.xml не содержит ID_M — используем Article как ID.
  // Дубликаты Article получают суффикс #N, пустые — синтетический ID.
  const seen = new Map();
  let noArticleCounter = 0;
  // Карта GROUP_NAME (полный путь) → ID_GRM из текущей базы
  const groupIdByPath = new Map();
  if (db && db.groups) {
    for (const g of db.groups) {
      if (g.path) groupIdByPath.set(g.path, g.id);
      else groupIdByPath.set(g.name, g.id);
    }
  }
  for (const mat of materials) {
    const item = lmxmlMaterialToItem(mat);
    // Резолв ID_GRM по полному пути группы
    const fullPath = mat.Group_Name || '';
    if (fullPath && groupIdByPath.has(fullPath)) {
      item.ID_GRM = groupIdByPath.get(fullPath);
    } else if (fullPath) {
      // Группа не найдена — берём последнюю компоненту пути
      const lastPart = fullPath.split('/').pop();
      item.GROUP_NAME = lastPart;
    }
    let baseId = item.ID_M || '';
    if (!baseId) {
      noArticleCounter++;
      baseId = '_noarticle_' + noArticleCounter;
      item.ID_M = baseId;
    } else {
      const count = seen.get(baseId) || 0;
      seen.set(baseId, count + 1);
      if (count > 0) {
        baseId = baseId + '#' + count;
        item.ID_M = baseId;
      }
    }
    items[baseId] = item;
  }
  return {
    version: 1,
    baseStamp: 'lmxml:' + materials.length,
    items,
    deleted: [],
  };
}
