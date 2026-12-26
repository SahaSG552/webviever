// src/scripts/api/model.js — API модели Базиса поверх модели вьюера (фаза Ф1)
//
// Здесь живут глобалы, которыми скрипты Sudden читают модель: Model, Action,
// currentFileData, NewContour, и обёртки узлов (панель, крепёж, паз, отверстие,
// кромка, пласти).
//
// РЕШЕНИЯ, зафиксированные замером по скриптам (Sudden/DXF_to_CNC.js и др.),
// а не догадками:
//
// * Обёртки стабильны по идентичности: скрипт складывает их в OrigSel (:1776) и
//   потом сравнивает `OrigSel[si0].UID === AllPanels[pi0].UID` (:1892) — а
//   `partKeyOf` ищет переопределения по `panel.UID`. Новый объект на каждый
//   getter сломал бы и сверку, и кэш.
// * Коллекции модели — ОБЫКНОВЕННЫЕ объекты с доступорными индексами, а НЕ Proxy.
//   Причина: `itemAt` (:3136-3142) перебирает ветки `collection[index]` →
//   `.Objects[index]` → `.Butts[index]` → `.Cuts[index]` → `.Holes[index]` →
//   `.Plastics[index]` через `safe()`. У Proxy любая ветка «оживает» и даёт
//   не тот объект. Обёртка контура при этом остаётся Proxy — она в `itemAt` не
//   попадает.
// * Индексы навешиваются лениво при первом чтении `Count`/`Items`/`Objects`,
//   поэтому голый `p.Cuts[3]` работает и без предварительного `Count`.
// * `GMin/GMax` — габарит в ЛСК узла, `GabMin/GabMax` — мировой. Трижды сверено
//   с боевым `MEBCOM1221.model.xml` (uid 705/706/707): 8 углов `gmin/gmax`,
//   прогнанных через `pos + quat(q, ·)`, дают ровно эталонные `gabmin/gabmax`.
// * `ToGlobal/ToObject` — точка, `NToObject` — НАПРАВЛЕНИЕ без переноса
//   (верbatim-нужда: `p.NToObject(h.Direction)` :1852).
// * `AsPanel` — СВОЙСТВО (:1776, :5020, :5203 читают его как истинность), а
//   `IsFastener` — МЕТОД (`isFastenerObject` :3979-3986 в третьей ветке вызывает
//   `value.IsFastener()`).
// * `MaterialName` — полное имя материала «Имя\rАртикул» (d.ts:852-853), читается
//   и пишется из полей записи `mat`/`matArt`; `panelMaterial` (:305-312) читает
//   `p.MaterialName` и пишет его же через `sanitize()`.
// * `PositionX/Y/Z` — и геттеры, и СЕТТЕРЫ (Фасады_мастер.js:358-360, :1370-1375).
// * Числа и строки: XML-путь хранит строки (`src/parse.js → attrs`), `.b3d` —
//   числа ⇒ обёртка приводит каждое поле по его смыслу. `ArtPos` отдаётся КАК
//   ЕСТЬ — скрипт сам делает `String(p.ArtPos)`. Исключение — перечисления
//   `FrontFace`/`TextureOrientation`: их `enumVal()` числовизует (см. комментарий
//   у функции), иначе `faceIsHighZ` сравнивает строку "2" с числом по идентичности.
// * Мерило «нужно ли это имя»: весь скриптовый корпус `Bazis8\Скрипты` (не только
//   Sudden: Lite_Check, АФ-СОФТ/ИКОС, скрипты БазисЦентра), плюс
//   `bazis-api.d.ts` и `export_model_xml.js`. Считать только обращения вида
//   `.Имя` (`\.Name\b`) — подстрока обманывает: 56 находок `MatArt` оказались
//   `MatArticle`. Сам `bazis-api.d.ts` не полон: `Model.UpdateScene`/`FullBuild`
//   в нём нет, а боевые скрипты их зовут ⇒ оставлены (см. комментарий у Model).
// * Снято по тому же мерилу — ни в `bazis-api.d.ts`, ни в скриптовом корпусе:
//   `IsPanel` (в API-описании это свободная функция `ObjectIsPanel`, :11668), у
//   кромки — `MatArt`, `ArtPos` и `Length` (обращений `.Length` к кромке в
//   корпусе — 0), `Over` переименовано по API-описанию в `Overhung` — экспортёр
//   Базиса пишет его как `over`: `A('over', f3(b.Overhung))`. Наружу модуль
//   отдаёт Model, Action, currentFileData, NewContour, reset **и механизм для
//   Ф2** (`mkCollection`, `merge`, `objectOf`, `nodeByUid`, `descendants`,
//   `allNodes`, трансформы, `holeObject`, `connectedFasteners`): мост движка
//   сверления (`./drilling.js`) строит свои коллекции на тех же помощниках —
//   иначе два словаря обёрток разойдутся, а стабильная идентичность обёртки
//   требуется скриптам (`Map<TFastener, …>` в SelectedObjectInfo20.js:243).
//
// Модуль — чистый ESM без node:-API и без DOM: работает в браузере и в node-тестах.

import { quatConj, quatRot } from '../../b3d/xform.js';
import { arcSweepRad, chainElems, chainArea } from '../../contour.js';
import { sampleChain, sweep, sweepExtent } from '../../b3d/sweep.js';
import { findParentOf, worldFrame } from '../../treeops.js';
import { materialsCache } from '../../materials.js';
import { createContourFactory } from './contour.js';
import { throwIfCancelled } from './execution.js';

const TAU = Math.PI * 2;
const QUADS = [0, Math.PI / 2, Math.PI, 1.5 * Math.PI];

/** Здесь, в отличие от src/treeops.js, num() обязан есть и строки: XML-путь их даёт. */
function num(v, d = 0) { const n = Number(v); return Number.isFinite(n) ? n : d; }
function str(v) { return v === undefined || v === null ? '' : String(v); }
/**
 * Перечисление Базиса (FrontFace, TextureOrientation): число — числом, а строка
 * вида "2" — ЧИСЛОМ. Причина — `DXF_to_CNC.js → faceIsHighZ/ffIsSpecified`
 * (:1688, :1703) после проверки `'front'|'back'|'default'` сравнивают значение с
 * `Number(fm.frontHighZ)` **по идентичности**: строка "2" из `model.xml`
 * (`src/parse.js → attrs` не числовизрует `front`/`tex`) не проходит проверку и
 * скрипт уходит в ветку «лицевая не указана по маппингу». Настоящие строковые
 * значения API (`faceType`) не трогаются.
 */
function enumVal(v, d) {
  if (v === undefined || v === null || v === '') return d;
  const n = Number(v);
  return Number.isFinite(n) && String(v).trim() !== '' ? n : v;
}
/**
 * front: строки API Базиса («front»/«back»/«default») → число носителя .b3d.
 * Замер DXF_to_CNC.js:43-44, 4405-4407 и docs/agents/front-tex.md: 0 — лицевая
 * грань HighZ, 1 — LowZ, 2 — не назначена (поле в .b3d отсутствует ⇒ 2).
 */
function frontVal(v, d = 2) {
  if (v === undefined || v === null || v === '') return d;
  const s = String(v).trim().toLowerCase();
  if (s === 'front') return 0;
  if (s === 'back') return 1;
  if (s === 'default') return 2;
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}
/** Численное значение DrillMode в записи отверстия (то, что пишет Базис в mode=). */
export const DRILL_MODE_NUM = { auto: 0, through: 1, blind: 2 };
/** Имя по числу — для двусторонней конверсии. */
export const DRILL_MODE_NAME = { 0: 'auto', 1: 'through', 2: 'blind' };
/**
 * Тип узла вьювера → КЛАСС Базиса (`TFurnPanel`, `TModel3D`, …).
 *
 * Зачем: боевой скрипт выгрузки (`export_model_xml.js`) определяет тип узла
 * через `'' + obj` — в Базисе это «[object TTurnPanel]». Во вьювере обёртка была
 * обычным объектом ⇒ «[object Object]» ⇒ блоки/сборки/тела выгружались как
 * `type="object"` вместо `block`/`asm`/`extrusion`. `Symbol.toStringTag` даёт
 * честный «[object TTurnPanel]» без подмены `toString` (его читают скрипты).
 */
const BAZIS_CLASS = {
  model: 'TModel3D',
  panel: 'TFurnPanel',
  fastener: 'TFastener',
  fast: 'TFastener',
  asm: 'TFurnAsm',
  asmkit: 'TAsmKit',
  paramasm: 'TFurnAsm',
  block: 'TFurnBlock',
  draft: 'TDraftBlock',
  layer: 'TLayer3D',
  animblock: 'TAnimBlock3D',
  extrusion: 'TExtrusionBody',
  rotbody: 'T2DRotationBody',
  trajbody: 'T2DTrajectoryBody',
  contour3d: 'TContour3D',
  groove: 'TCustomGroove',
  importmesh: 'TImportedMesh',
  limits: 'TModelLimits',
  line3d: 'TLine3D',
  size3d: 'TSize3D',
  pyramid: 'TPyramid3D',
  sphere: 'TSphere3D',
  plane: 'TPlane3DObject',
  csg: 'TCSGOperation',
  auxline: 'TAuxLine3D',
};
/** Цвет материала по умолчанию в Базисе (выгрузка: matColor=«7fb6f6»). */
const DEFAULT_MATERIAL_COLOR = 0x7fb6f6;
/** Синтетический материал габаритной рамки в Базисе. */
const LIMITS_MATERIAL = '~$$$ModelLimits';
const LIMITS_MATERIAL_COLOR = 0xff00;
/** Цвет материала тела (extrusion) в Базисе: выгрузка пишет у ВСЕХ тел matColor=«ff00». */
const BODY_MATERIAL_COLOR = 0xff00;

/**
 * Корень каталога текстур на диске — ОДНА константа (решение владельца 21.12.2026).
 * Правило сопоставления префиксов: поле TEXTURE в БД материалов
 * («ЛАЙТ\<путь>» или «Текстура\<путь>») → диск «…\Кабанизм\#_Текстуры Материалов\ЛАЙТ\<путь>».
 * Сверено с `public/materials-tex.json` (карта, которую строит tools/mat-tex.mjs
 * из LITE_MAIN.FDB): 4216 из 4297 строк с текстурой дают ровно тот же абсолютный
 * путь (остаток — специальные случаи зеркал, где файл найден в другом каталоге).
 * Переопределить корень можно через `createScriptRuntime({ textureRoot })`.
 */
const TEXTURE_DISK_ROOT = 'E:\\Работа\\YandexDisk\\Bazis8\\Кабанизм\\#_Текстуры Материалов\\ЛАЙТ\\';

/** Строка БД материалов по правилу Базиса: материал найден ТОЛЬКО при точном
 *  совпадении NAME (артикул той же строки должен совпадать, если задан).
 *  Совпадение только по артикулу недостаточно — MEBCOM1169: 59 панелей AGT
 *  с art=1,name=0 в эталоне без matTex и с matColor="ff00". */
function materialRow(db, art, name) {
  if (!db || !db.rows || !db.F) return null;
  const F = db.F;
  const artS = str(art), nameS = str(name);
  if (!nameS || F.NAME === undefined) return null;
  const row = db.rows.find((r) => str(r[F.NAME]) === nameS);
  if (!row) return null;
  if (artS && F.ARTICLE !== undefined && str(row[F.ARTICLE]) !== artS) return null;
  return row;
}

/** Относительный путь текстуры материала из БД (поле TEXTURE), '' если текстуры нет. */
function materialTextureRel(db, art, name) {
  const row = materialRow(db, art, name);
  if (!row || db.F.TEXTURE === undefined) return '';
  return str(row[db.F.TEXTURE]);
}

/** Абсолютный путь текстуры: префикс БД («ЛАЙТ\»/`«Текстура\») заменяется корнем диска. */
function materialTextureAbs(db, art, name, root) {
  const rel = materialTextureRel(db, art, name);
  if (!rel) return '';
  const base = root || TEXTURE_DISK_ROOT;
  return base + rel.replace(/^(Текстура|ЛАЙТ)\\/i, '');
}

function bazisClass(node) {
  return BAZIS_CLASS[node && node.type] || 'TObject3D';
}
/** DrillMode: строка API («through»/«blind»/«auto») → число записи. */
function drillModeVal(v, d = 0) {
  if (v === undefined || v === null || v === '') return d;
  const s = String(v).trim().toLowerCase();
  if (DRILL_MODE_NUM[s] !== undefined) return DRILL_MODE_NUM[s];
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}
/**
 * Полное имя материала Базиса — «Наименование\rАртикул».
 *
 * Замер-основание: bazis-api.d.ts:852-853 — `TFurnPanel.MaterialName: string`,
 * «Наименование материала (с артикулом)»; формат полного имени — d.ts:11507-11509
 * («Excel_to_Bazis.js»:280; наш `Article.NameWithCode()`). Разбор — как в боевом
 * «FastenerMaterialUpdater20.js»:16-25: делить по /\r\n|\n|\r/, брать
 * parts[0]/parts[1], trim.
 */
function splitMaterialName(full) {
  const parts = str(full).split(/\r\n|\n|\r/);
  return { name: (parts[0] || '').trim(), art: (parts[1] || '').trim() };
}

/**
 * Части имени материала из полей записи `mat`/`matArt`.
 *
 * `mat` уже содержит полное имя (сохранённое ДО появления раздельных полей —
 * model.xml с `mat="Имя\rАртикул"`) ⇒ разбираем его, иначе берём `mat`/`matArt`.
 */
function materialParts(p) {
  const raw = str(p.mat);
  if (/[\r\n]/.test(raw)) {
    const m = splitMaterialName(raw);
    return { name: m.name, art: m.art };
  }
  return { name: raw, art: str(p.matArt) };
}

/** Геттер `MaterialName`: полное имя «Имя\rАртикул» из частей записи. */
function materialNameOf(p) {
  const { name, art } = materialParts(p);
  return art ? `${name}\r${art}` : name;
}

function point(v) { return { x: num(v && v.x), y: num(v && v.y), z: num(v && v.z) }; }
/** Направление: скрипт отдаёт и {dx,dy,dz}, и {x,y,z} (Direction у отверстия пишется объектом). */
function dirOf(v) {
  const d = v || {};
  const pick = (a, b) => num(a === undefined || a === null ? b : a);
  return { x: pick(d.dx, d.x), y: pick(d.dy, d.y), z: pick(d.dz, d.z) };
}

/* ---------------- геометрия узла ---------------- */

/** Точка дуги, принадлежащая её обходу (сектор может быть > 180° и в −направлении). */
function inSweep(a1, a2, q) {
  const ccw = a2 >= a1;
  let off = ccw ? (q - a1) % TAU : (a1 - q) % TAU;
  if (off < 0) off += TAU;
  return off <= Math.abs(a2 - a1) + 1e-9;
}

/** Габарит контура {ccw, elems} в его собственной СК; null — если элементов нет. */
function contourBBox(c) {
  const elems = (c && c.elems) || [];
  if (!elems.length) return null;
  let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
  const add = (p) => {
    if (!p) return;
    const x = num(p.x), y = num(p.y);
    if (x < xmin) xmin = x;
    if (y < ymin) ymin = y;
    if (x > xmax) xmax = x;
    if (y > ymax) ymax = y;
  };
  for (const e of elems) {
    if (!e) continue;
    if (e.t === 'list') { const b = contourBBox(e.contour); if (b) { add(b.min); add(b.max); } continue; }
    if (e.t === 'circle') {
      const r = num(e.r); add({ x: num(e.c && e.c.x) - r, y: num(e.c && e.c.y) - r });
      add({ x: num(e.c && e.c.x) + r, y: num(e.c && e.c.y) + r }); continue;
    }
    add(e.p1); add(e.p2);
    if (e.t === 'arc' && e.c) {
      const { a1, a2, r } = arcSweepRad(e);
      const cx = num(e.c.x), cy = num(e.c.y);
      for (const q of QUADS) if (inSweep(a1, a2, q)) add({ x: cx + r * Math.cos(q), y: cy + r * Math.sin(q) });
    }
  }
  if (!(xmax > xmin)) return null;
  return { min: { x: xmin, y: ymin }, max: { x: xmax, y: ymax } };
}

/* ---------------- фабрика ---------------- */

export function createModelApi(host = {}, getState = () => ({}), getSceneRoot = null) {
  const contours = createContourFactory(host);
  const wrap = contours.wrap;

  /** БД материалов для API текстур: инъекция из `createScriptRuntime({materialDb})`,
   *  иначе кэш, загруженный приложением (`src/materials.js → loadMaterials()`). */
  const scriptMaterialsDb = () => host.materialDb || materialsCache() || null;

  const cache = new Map();          // узел → обёртка (идентичность, см. шапку)
  /* Обратная карта: обёртка → узел. Нужна для объектов, которых НЕТ в дереве
     модели (панель/крепёж, созданные скриптом: `objects3d.NewPanel`): их uid
     не находится в индексе дерева, и без этой карты `nodeOfArg` их терял. */
  const nodeOfWrapper = new WeakMap();
  let selOverride = null;           // Set<string> | null — null ⇒ читать из состояния
  let hiSet = null;                 // Set<string> — подсветка (пишет скрипт)
  let actionHint = '';
  let actionFile = null;            // переопределение Action.ModelFilename
  // Интерактивный режим `Action`: точка/объект под курсором и оверлеи.
  let actionPos = { x: 0, y: 0, z: 0 };
  let actionObj = null;
  let actionShowPoints = false;
  let actionShowEdges = false;
  let actionOnMove = null;
  let actionOnClick = null;
  /** Отмена незакоммиченных изменений (`Action.Cancel`) — подключается движком. */
  let cancelHook = null;
  /** Жизненный цикл операции (`Action.Continue/Finish/Commit`) — движок. */
  let actionHooks = null;

  const state = () => getState() || {};
  const root = () => state().root || null;

  /** Полный корень сцены (включает created-объекты) для поиска родителей скрипт-созданных узлов. */
  const sceneRoot = () => getSceneRoot ? getSceneRoot() : root();

  function frameOf(node) {
    try { return worldFrame(node, sceneRoot()); } catch (e) { return { pos: [0, 0, 0], quat: [0, 0, 0, 1] }; }
  }
  function toGlobal(node, v) {
    const f = frameOf(node), p = v || {};
    const r = quatRot(f.quat, [num(p.x), num(p.y), num(p.z)]);
    return { x: f.pos[0] + r[0], y: f.pos[1] + r[1], z: f.pos[2] + r[2] };
  }
  function toObject(node, w) {
    const f = frameOf(node), p = w || {};
    const r = quatRot(quatConj(f.quat), [num(p.x) - f.pos[0], num(p.y) - f.pos[1], num(p.z) - f.pos[2]]);
    return { x: r[0], y: r[1], z: r[2] };
  }
  /** Направление: только поворот, без переноса начала. */
  function nToObject(node, d) {
    const f = frameOf(node), p = d || {};
    const r = quatRot(quatConj(f.quat), [num(p.x), num(p.y), num(p.z)]);
    return { x: r[0], y: r[1], z: r[2] };
  }
  /** Обратное к nToObject (`NToGlobal` в API, :803): нужно Ф2 — мировые векторы отверстия. */
  function nToGlobal(node, d) {
    const f = frameOf(node), p = d || {};
    const r = quatRot(f.quat, [num(p.x), num(p.y), num(p.z)]);
    return { x: r[0], y: r[1], z: r[2] };
  }
  /**
   * Поворот узла вокруг оси (в его ЛСК): угол — ГРАДУСЫ.
   * Кватернион узла умножается на поворот вокруг оси (в порядке «сначала
   * вокруг оси, затем свой поворот» — как в Базисе).
   */
  function rotateNode(node, axis, angleDeg) {
    const a = axis || { x: 0, y: 0, z: 1 };
    let ax = num(a.x), ay = num(a.y), az = num(a.z);
    const len = Math.hypot(ax, ay, az);
    if (!(len > 1e-12) || !(Math.abs(num(angleDeg)) > 1e-12)) return false;
    ax /= len; ay /= len; az /= len;
    const half = (num(angleDeg) * Math.PI / 180) / 2;
    const s = Math.sin(half);
    const q = { x: ax * s, y: ay * s, z: az * s, w: Math.cos(half) };
    const cur = node.quat || { x: 0, y: 0, z: 0, w: 1 };
    // q * cur (кватернионы в порядке применения — как в transform'ах Базиса).
    node.quat = {
      x: q.w * cur.x + q.x * cur.w + q.y * cur.z - q.z * cur.y,
      y: q.w * cur.y - q.x * cur.z + q.y * cur.w + q.z * cur.x,
      z: q.w * cur.z + q.x * cur.y - q.y * cur.x + q.z * cur.w,
      w: q.w * cur.w - q.x * cur.x - q.y * cur.y - q.z * cur.z,
    };
    return true;
  }

  /**
   * Пользовательские свойства объекта: список `{name, value}`.
   * Доступ по ИМЕНИ (как пишут боевые скрипты) и по ИНДЕКСУ (как в d.ts).
   */
  function userProps(node) {
    if (!Array.isArray(node.userProps)) node.userProps = [];
    const items = node.userProps;
    const values = new Proxy(Object.create(null), {
      get(_t, key) {
        if (typeof key === 'symbol') return undefined;
        // JS приводит индекс к строке ⇒ числовой ключ распознаём по строке.
        if (/^\d+$/.test(String(key))) {
          const it = items[Number(key)];
          return it ? it.value : undefined;
        }
        const hit = items.find((it) => it.name === String(key));
        return hit ? hit.value : undefined;
      },
      set(_t, key, value) {
        const name = String(key);
        const hit = items.find((it) => it.name === name);
        if (hit) hit.value = value;
        else items.push({ name, value });
        return true;
      },
      has(_t, key) {
        return items.some((it) => it.name === String(key));
      },
    });
    const names = new Proxy(Object.create(null), {
      get(_t, key) {
        if (typeof key === 'symbol') return undefined;
        const i = /^\d+$/.test(String(key))
          ? Number(key)
          : items.findIndex((it) => it.name === String(key));
        return i >= 0 && items[i] ? items[i].name : undefined;
      },
    });
    return { items, values, names };
  }

  /** Индекс узла среди детей его владельца (-1 — владельца нет). */
  function ownerIndexOf(node) {
    if (node.ownerIndex !== undefined) return num(node.ownerIndex);
    const parent = sceneRoot() ? findParentOf(sceneRoot(), node) : null;
    if (!parent || !Array.isArray(parent.children)) return -1;
    const i = parent.children.indexOf(node);
    return i >= 0 ? i : -1;
  }

  function setPos(node, axis, value) {
    if (!node.pos || typeof node.pos !== 'object') node.pos = { x: 0, y: 0, z: 0 };
    node.pos[axis] = num(value);
  }

  function thicknessOf(node) {
    const p = node.panel || {};
    return num(p.thickness, 16);
  }
  function zLow(node) { const p = node.panel || {}; return num(p.lowZ); }
  function zHigh(node) {
    const p = node.panel || {}, lo = num(p.lowZ), hi = num(p.highZ);
    return hi > lo ? hi : lo + thicknessOf(node);
  }

  /** Кватернион узла — нормализованный массив [x,y,z,w]. */
  function quatArrOf(q) {
    const a = [num(q && q.x), num(q && q.y), num(q && q.z), q && q.w !== undefined ? num(q.w, 1) : 1];
    const l = Math.hypot(a[0], a[1], a[2], a[3]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l, a[3] / l];
  }
  /** 8 углов bbox, обратное преобразование из ЛСК родителя в ЛСК узла
      (инверс pos/quat узла) — габарит CSG-операнда в его собственном кадре. */
  function invBox(box, pos, quat) {
    const qc = quatConj(quatArrOf(quat));
    const p = pos || { x: 0, y: 0, z: 0 };
    const px = num(p.x), py = num(p.y), pz = num(p.z);
    let min = { x: Infinity, y: Infinity, z: Infinity };
    let max = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const r = quatRot(qc, [x - px, y - py, z - pz]);
      min = { x: Math.min(min.x, r[0]), y: Math.min(min.y, r[1]), z: Math.min(min.z, r[2]) };
      max = { x: Math.max(max.x, r[0]), y: Math.max(max.y, r[1]), z: Math.max(max.z, r[2]) };
    }
    return { min, max };
  }
  /**
   * CSG-контейнер, первым ребёнком (операндом) которого является узел, — иначе null.
   * Замер по эталонам: габарит ПЕРВОГО операнда CSG в Базисе — габарит контейнера,
   * выраженный в ЛСК операнда (MEBCOM1169: 76/76, включая quat≠identity uid 67980;
   * LERCOM1059: 4/4), остальные операнды отдают свою геометрию (114/114 и 12/12).
   * Потомки глубже прямых детей CSG габарит контейнера не наследуют (в MEBCOM1169
   * их нет вообще; во вложенном CSG операнды отдают свою геометрию, uid 3091/3114).
   * Вложенный CSG (родитель контейнера — тоже CSG) исключён: в Базисе его габарит
   * не вычисляется (дефолт 1;1;1, uid 3090/3113), правило на его операндов не действует.
   */
  function csgOperandContainer(node) {
    if (node.type === 'csg') return null;
    const sr = sceneRoot();
    if (!sr) return null;
    const p = findParentOf(sr, node);
    if (!p || p.type !== 'csg') return null;
    const kids = (p.children || []).filter((c) => c && typeof c === 'object');
    if (kids[0] !== node) return null;
    const gp = findParentOf(sr, p);
    if (gp && gp.type === 'csg') return null;
    return p;
  }
  /** Структурные контейнеры (без своей геометрии): их габарит — объединение
      детей. Тела (extrusion/trajbody/rotbody/importmesh) в этот набор НЕ
      входят: у них габарит — своя геометрия, а fallback без неё — отдельная
      (незакрытая) проблема читателя, не «пустой контейнер». */
  const CONTAINER_TYPES = new Set(['model', 'block', 'layer', 'csg', 'asm', 'asmkit', 'draft', 'paramasm']);
  /** Пустой контейнер: структурный узел без детей и без своей геометрии.
      В Базисе габарит такого узла не вычисляется — выгрузка даёт дефолт
      1;1;1 (NOR518 uid 15081/15139 «Присадка», LERCOM1058 uid 4121,
      MEBKOM1249 uid 1146/3078/1101 «Цоколь плитный материал»; вложенный CSG —
      uid 3090/3113, см. csgOperandContainer), а в объединение РОДИТЕЛЯ он НЕ
      входит: NOR518 uid 15079 «Направляющие» — gmax.z = 0, а не 1 (бокс
      ребёнка 1;1;1 в ЛСК родителя дал бы z max = 1). */
  function isEmptyContainer(node) {
    if (!CONTAINER_TYPES.has(node.type)) return false;
    if (node.children && node.children.length) return false;
    if (node.gmin && node.gmax) return false;   // сохранённый габарит имеет приоритет
    // Геометрия — по фактическому содержимому, а не по наличию ключей:
    // otherNode создаёт node.body = {} при обёртке узла (model.js:1519),
    // поэтому «node.body есть» не означает «у узла есть тело».
    if (node.fast && node.fast.box) return false;
    if (node.body && (node.body.contour || node.body.w !== undefined
      || node.body.h !== undefined || node.body.d !== undefined)) return false;
    if (node.panel && node.panel.contour) return false;
    return true;
  }
  /** Объединение габаритов детей boxOf(child) в ЛСК узла (8 углов через pos/quat ребёнка). */
  function unionChildrenBox(node, boxOf) {
    let min = { x: Infinity, y: Infinity, z: Infinity };
    let max = { x: -Infinity, y: -Infinity, z: -Infinity };
    let hasAny = false;
    for (const child of node.children) {
      if (isEmptyContainer(child)) continue;   // пустой контейнер в объединение не входит
      const cb = boxOf(child);
      if (cb) {
        hasAny = true;
        // Преобразуем 8 углов габарита ребёнка из ЛСК ребёнка в ЛСК узла
        const childFrame = { pos: child.pos || { x: 0, y: 0, z: 0 }, quat: child.quat || { x: 0, y: 0, z: 0, w: 1 } };
        for (const cx of [cb.min.x, cb.max.x]) {
          for (const cy of [cb.min.y, cb.max.y]) {
            for (const cz of [cb.min.z, cb.max.z]) {
              const local = { x: cx, y: cy, z: cz };
              // child -> node: quat * local + pos
              const r = quatRot([childFrame.quat.x, childFrame.quat.y, childFrame.quat.z, childFrame.quat.w],
                                [local.x, local.y, local.z]);
              const wx = childFrame.pos.x + r[0];
              const wy = childFrame.pos.y + r[1];
              const wz = childFrame.pos.z + r[2];
              min.x = Math.min(min.x, wx);
              min.y = Math.min(min.y, wy);
              min.z = Math.min(min.z, wz);
              max.x = Math.max(max.x, wx);
              max.y = Math.max(max.y, wy);
              max.z = Math.max(max.z, wz);
            }
          }
        }
      }
    }
    if (hasAny) return { min, max };
    return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  }
  /** Габарит «своей» геометрии узла: рамка, крепёж, тело, панель — без детей и без CSG-правил. */
  function ownGeomBox(node) {
    // Габаритная рамка (TModelLimits): её размеры — w/h/d из тела, а не
    // «толщина 16» из общего откакта. Раньше рамка давала пустой габарит
    // 0;0;0..0;0;16 ⇒ мировые габариты рамки и её владельцев не совпадали
    // с выгрузкой Базиса.
    if (node.type === 'limits' && node.body) {
      return {
        min: { x: 0, y: 0, z: 0 },
        max: { x: num(node.body.w), y: num(node.body.h), z: num(node.body.d) },
      };
    }
    // Чертёжные сущности (draughts) — замер по эталонам model.xml:
    // line3d — bbox = AABB(p1,p2) с допуском 0.001 с каждой стороны
    // (MEBKOMS1001: gmin=min-0.001, gmax=max+0.001, 5/5 узлов). p1/p2 лежат
    // в ЛСК узла; мировой габарит считается worldBox через цепочку родителей.
    if (node.type === 'line3d' && node.body && node.body.line) {
      const ln = node.body.line;
      const a = { x: num(ln.p1 && ln.p1.x), y: num(ln.p1 && ln.p1.y), z: num(ln.p1 && ln.p1.z) };
      const b = { x: num(ln.p2 && ln.p2.x), y: num(ln.p2 && ln.p2.y), z: num(ln.p2 && ln.p2.z) };
      return {
        min: { x: Math.min(a.x, b.x) - 0.001, y: Math.min(a.y, b.y) - 0.001, z: Math.min(a.z, b.z) - 0.001 },
        max: { x: Math.max(a.x, b.x) + 0.001, y: Math.max(a.y, b.y) + 0.001, z: Math.max(a.z, b.z) + 0.001 },
      };
    }
    // auxline — геометрии в записи нет (только pos/quat узла): бокс-точка в
    // начале ЛСК (эталон: gmin=gmax="0;0;0", gsize="0;0;0", gabmin=gabmax=pos,
    // 5/5 узлов). Мировой габарит — worldBox через родителей (тоGlobal начала
    // ЛСК узла).
    if (node.type === 'auxline') {
      return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
    }
    // size3d — bbox НЕ выводится из .b3d полностью: Базис пересчитывает геометрию
    // размера по кромкам, в записи только size/len/val+pos/quat. Из записи
    // выводится: x ∈ [0;size] (151/151 эталонных узлов), z ∈ [-0.1;0.1] (151/151),
    // y начинается в 0 и идёт в сторону sign(len). В эталоне длина по y равна
    // |len|+C, где C = gsize.y-|len| ∈ {50…111.474} — параметр СТИЛЯ РАЗМЕРА, в
    // записи его НЕТ ⇒ ОТКРЫТАЯ КОНВЕНЦИЯ: ниже y берётся без C (|len| вместо
    // |len|+C); константу C не выдумываем, она требует замера по стилям размеров.
    if (node.type === 'size3d' && node.body) {
      const size = num(node.body.size), len = num(node.body.len);
      const ay = Math.abs(len);
      return {
        min: { x: Math.min(0, size), y: len < 0 ? -ay : 0, z: -0.1 },
        max: { x: Math.max(0, size), y: len < 0 ? 0 : ay, z: 0.1 },
      };
    }
    // Крепёж: локальный габарит = габарит ТЕЛА ФОРМЫ (Min/Max справочника) —
    // в Базисе это gmin/gmax крепежа (выгрузка: «0;-4;-4»..«50;4;4»).
    const fb = node.fast && node.fast.box;
    if (fb) return { min: { x: num(fb.min && fb.min.x), y: num(fb.min && fb.min.y), z: num(fb.min && fb.min.z) }, max: { x: num(fb.max && fb.max.x), y: num(fb.max && fb.max.y), z: num(fb.max && fb.max.z) } };
    // ТЕЛО ПО ТРАЕКТОРИИ/ЭКСТРУЗИЯ: контур сечения лежит в body.contour, а
    // высота — толщина тела (выгрузка Базиса: gmin=«25;1911;428» gmax=«1754;1911.5;441»).
    // Толщина может быть ОТРИЦАТЕЛЬНОЙ (выдавливание вниз, thick=-720):
    // тогда габарит по Z — [th, 0], а не [0, th] (иначе gmin.z > gmax.z
    // и gsize.z отрицательный — расхождение с эталоном Базиса).
    const bodyC = node.body && node.body.contour;
    if (bodyC) {
      const cb = contourBBox(bodyC);
      const th = num(node.body.thick);
      const z0 = Math.min(0, th), z1 = Math.max(0, th);
      if (!cb) return { min: { x: 0, y: 0, z: z0 }, max: { x: 0, y: 0, z: z1 } };
      return { min: { x: cb.min.x, y: cb.min.y, z: z0 }, max: { x: cb.max.x, y: cb.max.y, z: z1 } };
    }
    // ТЕЛО ПО ТРАЕКТОРИИ (trajbody, класс 2001/4006): габарит — результат
    // протяжки профиля по траектории (src/b3d/sweep.js → sweepExtent).
    // Правило выведено по эталону LMRF191D1 «Уплотнитель» (uid 3629):
    // профиль.x → нормаль траектории в плоскости XY, профиль.y → Z.
    // В .b3d это два blob'а: Contour (профиль) и Trajectory.
    if ((node.type === 'trajbody' || node.type === 'groove') && node.body && node.body.prof && node.body.traj) {
      const pickChain = (elems, byArea) => {
        const chains = chainElems(elems || []);
        if (!chains.length) return elems || [];
        let best = chains[0];
        for (const ch of chains) {
          const better = byArea
            ? Math.abs(chainArea(ch.elems)) > Math.abs(chainArea(best.elems))
            : ch.elems.length > best.elems.length;
          if (better) best = ch;
        }
        return best.elems;
      };
      const profPts = sampleChain(pickChain(node.body.prof.elems, true), { closed: true });
      const trajPts = sampleChain(pickChain(node.body.traj.elems, false), { closed: false });
      if (profPts.length >= 3 && trajPts.length >= 2) {
        const sw = sweep(profPts, trajPts);
        const ext = sweepExtent(sw);
        if (ext) return { min: ext.gmin, max: ext.gmax };
      }
    }
    const bb = contourBBox((node.panel || {}).contour);
    const lo = zLow(node), hi = zHigh(node);
    if (!bb) {
      // Пустой контейнер: габарит в Базисе не вычисляется ⇒ дефолт 1;1;1
      // (а не «толщина 16» из общего откакта — он портил габариты родителей).
      if (isEmptyContainer(node)) return { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } };
      return { min: { x: 0, y: 0, z: lo }, max: { x: 0, y: 0, z: hi } };
    }
    return { min: { x: bb.min.x, y: bb.min.y, z: lo }, max: { x: bb.max.x, y: bb.max.y, z: hi } };
  }
  /** Габарит «своей» геометрии узла БЕЗ правила CSG-операнда: для контейнеров —
      объединение intrinsic-боксов детей. Нужен, чтобы габарит CSG-контейнера не
      зависел от отчётных боксов своих операндов (иначе был бы цикл). */
  function intrinsicBox(node) {
    if (node.gmin && node.gmax) return { min: point(node.gmin), max: point(node.gmax) };
    if (node.children && node.children.length) return unionChildrenBox(node, intrinsicBox);
    return ownGeomBox(node);
  }
  /** Локальный габарит: эталонные gmin/gmax, иначе — по контуру и толщине.
     * Контейнеры ЛЮБОГО типа (блок, слой, сборка, сама модель): габарит —
     * объединение габаритов детей в СК узла. Раньше ветка была
     * только для `type === 'block'`, и у слоёв (TLayer3D) габарит выходил
     * пустым (0;0;0..0;0;16) ⇒ мировые габариты модели и её габариты в
     * выгрузке Базиса не совпадали.
     * CSG-контейнер объединяет intrinsic-боксы детей (отчётный бокс первого
     * операнда уже содержит габарит контейнера ⇒ был бы цикл), а его первый
     * операнд отдаёт габарит контейнера в своём ЛСК (см. csgOperandContainer). */
  function localBox(node) {
    if (node.gmin && node.gmax) return { min: point(node.gmin), max: point(node.gmax) };
    // CSG-операнд (первый ребёнок верхнеуровневого CSG): габарит контейнера
    // в ЛСК операнда. Контейнер считается по intrinsic-боксам детей — цикла нет.
    const csg = csgOperandContainer(node);
    if (csg) return invBox(localBox(csg), node.pos, node.quat);
    if (node.children && node.children.length) {
      return unionChildrenBox(node, node.type === 'csg' ? intrinsicBox : localBox);
    }
    return ownGeomBox(node);
  }
  /** Мировой габарит: 8 углов локального через ToGlobal (проект не «коробка по центру»). */
  function worldBox(node) {
    if (node.gabmin && node.gabmax) return { min: point(node.gabmin), max: point(node.gabmax) };
    const b = localBox(node);
    let min = { x: Infinity, y: Infinity, z: Infinity }, max = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      const w = toGlobal(node, { x, y, z });
      min = { x: Math.min(min.x, w.x), y: Math.min(min.y, w.y), z: Math.min(min.z, w.z) };
      max = { x: Math.max(max.x, w.x), y: Math.max(max.y, w.y), z: Math.max(max.z, w.z) };
    }
    return { min, max };
  }

  /* ---------------- коллекции ---------------- */

  function mkCollection(getItems, wrapItem, addItem) {
    const cells = [];
    const self = {};
    const list = () => { const a = getItems(); return Array.isArray(a) ? a : []; };
    const at = (i) => {
      throwIfCancelled();   // внешняя отмена: доступ по индексу (отверстия/пазы/кромки) — точка проверки
      const raw = list()[i];
      if (raw === undefined) return undefined;
      if (cells[i] && cells[i].raw === raw) return cells[i].w;
      const w = wrapItem ? wrapItem(raw, i) : raw;
      cells[i] = { raw, w };
      return w;
    };
    function install() {
      const n = list().length;
      for (let i = 0; i < n; i++) {
        if (!Object.prototype.hasOwnProperty.call(self, i)) {
          Object.defineProperty(self, i, { get: () => at(i), enumerable: false, configurable: true });
        }
      }
      if (cells.length > n) cells.length = n;
    }
    Object.defineProperty(self, 'Count', { get: () => { install(); return list().length; }, enumerable: true, configurable: true });
    Object.defineProperty(self, 'Items', { get: () => { install(); return self; }, enumerable: false, configurable: true });
    Object.defineProperty(self, 'Objects', { get: () => { install(); return self; }, enumerable: false, configurable: true });
    self.$list = list;
    /* `Add` — для коллекций, которые скрипт наполняет сам (`panel.Butts.Add()`,
       «НОВ/obl в b3d.js»:88-115; `panel.Cuts.Add()`, «ОБУЧЕНИЕ/Низ/…»:110).
       Обёртка отдаётся из `at()` — та же, что и при чтении по индексу, иначе
       скрипт получил бы два разных объекта на одну запись. */
    if (addItem) {
      self.Add = (...args) => {
        const raw = addItem(...args);
        install();
        const idx = list().length - 1;
        return wrapItem ? at(idx) : raw;
      };
    }
    install();
    /* Доступоры ставятся и ЗДЕСЬ, а не только в геттерах: в Базисе коллекция
       доступна по индексу сразу, и скрипт вправе написать `info.Holes[0]`, не трогая
       `Count` (замер Ф2: без этого `list[i]` на свежей коллекции давал
       `undefined`, и потребитель спотыкался уже в чужом коде). Геттеры зовут
       `install()` по-прежнему: список живёт в модели и мог вырасти после создания. */
    return self;
  }

  /* ---------------- обёртки узлов ---------------- */

  const baseFields = (node) => ({
    UID: num(node.uid),
    get Name() { return str(node.name); },
    set Name(v) { node.name = str(v); },
    // `ArtPos` — СТРОКА (d.ts:714). В .b3d артикул лежит числом («числовая
    // строка после имени»), но скрипты зовут `panel.ArtPos.indexOf('(')`.
    get ArtPos() { return node.artPos === undefined || node.artPos === null ? '' : String(node.artPos); },
    set ArtPos(v) { node.artPos = v; },
    /**
     * Пользовательские свойства (d.ts:753-757): `UserProperty` (значения),
     * `UserPropertyName` (имена), `HasUserProperty(name)`.
     * Замер: «НОВ/Пользовательское св-во (Присадка шт.).js»:10 —
     * `obj.UserProperty['Присадка шт.'] = 5;` (доступ ПО ИМЕНИ, не по индексу).
     */
    get UserProperty() { return userProps(node).values; },
    get UserPropertyName() { return userProps(node).names; },
    HasUserProperty(name) {
      const key = String(name == null ? '' : name);
      return userProps(node).items.some((it) => it.name === key);
    },
    get Designation() { return str(node.desig); },
    set Designation(v) { node.desig = str(v); },
    /**
     * `Visible` — видимость узла (d.ts). Раньше геттера не было вовсе ⇒
     * `o.Visible` был `undefined`, и выгрузка Базиса писала visible="1" у ВСЕХ
     * узлов, включая скрытые (limits с Vis-полем записи ⇒ visible="0" в эталоне).
     * Признак видимости — поле записи: число 0 / строка «0» / false ⇒ скрыт.
     */
    get Visible() {
      const v = node.visible;
      return !(v === 0 || v === '0' || v === false);
    },
    /**
     * Сборочная единица (asmUnit=1 в выгрузке Базиса). Замер по MEBCOM1217:
     * asmUnit="1" стоит ровно у 9 блоков, У КОТОРЫХ есть обозначение (desig,
     * «MEBCOM1217.NN.00»); у панелей desig есть, но asmUnit нет — признак
     * относятся к СТРУКТУРНЫМ объектам с обозначением СЕ, не к типу узла.
     */
    get IsAssemblyUnit() {
      return (node.type === 'block' || node.type === 'asm' || node.type === 'asmkit') && !!str(node.desig);
    },
    /**
     * Цвет объекта (из записи .b3d). Базис: 0x1FFFFFFF (536870911) — дефолт.
     * Раньше цвета в модели не было ⇒ выгрузка Базиса писала у всех узлов
     * «color=0», а сцена красилась одним цветом.
     */
    get Color() { return num(node.color, 536870911); },
    /**
     * Тип изделия (`FurnType`) — в Базисе он ОБЩИЙ для модели (поле ExtraInfo
     * заголовка), и выгрузка пишет его каждому узлу. Поэтому берём из статьи,
     * а из записи узла — только если он там есть.
     */
    /**
     * Флаги использования объекта (в Базисе по умолчанию включены; в выгрузке
     * это cutting/docs/estimate/cnc). Носитель — поле `BazisFlags` нативной
     * записи Obj (src/b3d/native-doc.js → node.bazisFlags), битовая маска:
     * бит 1 (2) ⇔ estimate=0, бит 2 (4) ⇔ cutting=0, бит 3 (8) ⇔ cnc=0,
     * бит 4 (16) ⇔ docs=0. Замер корпуса (REA, все .b3d со stage model.xml):
     * 488 узлов TP / 0 FP / 0 FN. Узел БЕЗ bazisFlags (поля нет в записи,
     * напр. операнды CSG в LERCOM1059) ⇒ флаги true — дефолт Базиса.
     * Явный `node.useInX === false` (ридер ставит его по тем же битам)
     * сохраняется.
     *
     * Раньше геттеры ИЛИ с `node.visible !== 0`: скрытый объект (limits с Vis=0)
     * выключался из cutting/docs/estimate/cnc. Но эталон Базиса (MEBCOM1217)
     * показывает обратное для limits: visible="0" при cutting/docs/estimate="1"
     * и без атрибута cnc (UseInCNC=true). Флаги независимы от видимости —
     * условие по visible убраны (у не-limits узлов visible всегда 1, поведение
     * не меняется).
     *
     * Прокси «потомок CSG» (inCsgAncestor) удалён: он давал 0 там, где в
     * эталоне флаги 1 (LERCOM1059: 14 узлов CSG/операндов без BazisFlags).
     */
    get UseInCutting() { return !(node.bazisFlags & 4) && node.useInCutting !== false; },
    get UseInDocs() { return !(node.bazisFlags & 16) && node.useInDocs !== false; },
    get UseInEstimate() { return !(node.bazisFlags & 2) && node.useInEstimate !== false; },
    get UseInCNC() { return !(node.bazisFlags & 8) && node.useInCnc !== false; },
    get FurnType() {
      const a = state().article || {};
      return str(node.furnType) || str(a.furnType);
    },
    /**
     * `DatumMode` крепежа — в Базисе это «система отсчёта присадки» (1/2).
     * В .b3d её нет ⇒ пустая строка, и выгрузка Базиса атрибут datum не пишет
     * (иначе скрипт писал бы «datum="undefined"»).
     */
    get DatumMode() {
      const d = node.fastDatum !== undefined ? node.fastDatum : (node.fast && node.fast.datum);
      return d === undefined || d === null ? '' : String(d);
    },
    /**
     * «Салонный тип» объекта: 0 или 1 (из записи .b3d); у панелей, тел и СЛОЁВ
     * его нет — пустая строка, и выгрузка Базиса такой атрибут не пишет.
     * Раньше `num('')` давал 0 ⇒ у слоёв писалось лишнее salonType="0".
     */
    get SalonType() {
      const v = node.salonType;
      return v === undefined || v === null || v === '' ? '' : num(v);
    },
    /**
     * Анимация дверей (группа `Anim` записи .b3d, читается native-doc.js).
     * `HasAnimation()` — false, если группы нет, нет `AnimType` или ось
     * вырождена (AxisStart==AxisEnd): в таком случае Базис атрибут `anim` в
     * выгрузке НЕ пишет (замер корпуса: 92 из 689 групп — «лишние»).
     * `Animation` — дефолты API Базиса: door=75 / shift=18, если поля
     * Limit/Shift в записи нет; dur=1 всегда (поля Duration в файле нет).
     * Имена полей — по animAttr боевого скрипта export_model_xml.js.
     */
    HasAnimation() {
      const a = node.anim;
      if (!a || a.type === undefined || !a.axisStart || !a.axisEnd) return false;
      return !(a.axisStart.x === a.axisEnd.x && a.axisStart.y === a.axisEnd.y && a.axisStart.z === a.axisEnd.z);
    },
    get Animation() {
      const a = node.anim || {};
      const vec = (v) => (v ? { x: num(v.x), y: num(v.y), z: num(v.z) } : { x: 0, y: 0, z: 0 });
      return {
        DoorAngle: a.limit !== undefined ? num(a.limit) : 75,
        DoorShift: a.shift !== undefined ? num(a.shift) : 18,
        AxisStart: vec(a.axisStart),
        AxisEnd: vec(a.axisEnd),
        Duration: 1,
      };
    },
    get Owner() { const parent = sceneRoot() ? findParentOf(sceneRoot(), node) : null; return parent ? objectOf(parent) : null; },
    /**
     * `OwnerIndex` — индекс объекта внутри структурного объекта (d.ts:723).
     * Скрипт его задаёт при сортировке («_Сортировка эл-тов в модели.js»:83).
     */
    get OwnerIndex() { return ownerIndexOf(node); },
    set OwnerIndex(v) { node.ownerIndex = num(v); },
    /**
     * `Build()` — перестроить объект (d.ts:767 и далее). В вьювере геометрия
     * считается по записям ⇒ успешный no-op для ЛЮБОГО типа объекта
     * («_Сортировка эл-тов в модели.js»:85 зовёт его у всех элементов списка).
     */
    Build: () => true,
    /**
     * `TranslateLCS(V)` — переместить объект по вектору в ЛСК (d.ts:849 и др.).
     * Замер: «Определение ориентации панели относительно другой СК.js».
     */
    TranslateLCS(v) {
      if (!node.pos || typeof node.pos !== 'object') node.pos = { x: 0, y: 0, z: 0 };
      node.pos.x += num(v && v.x);
      node.pos.y += num(v && v.y);
      node.pos.z += num(v && v.z);
    },
    /** `TranslateGCS(V)` — переместить объект по вектору в ГСК (d.ts:850). */
    TranslateGCS(v) {
      const cur = toGlobal(node, { x: 0, y: 0, z: 0 });
      const local = toObject(node, { x: cur.x + num(v && v.x), y: cur.y + num(v && v.y), z: cur.z + num(v && v.z) });
      if (!node.pos || typeof node.pos !== 'object') node.pos = { x: 0, y: 0, z: 0 };
      node.pos.x = num(local.x);
      node.pos.y = num(local.y);
      node.pos.z = num(local.z);
    },
    set Owner(v) {
      const newParent = nodeOfArg(v);
      const oldParent = sceneRoot() ? findParentOf(sceneRoot(), node) : null;
      if (!newParent || !newParent.children) return;
      if (oldParent) {
        const idx = oldParent.children.indexOf(node);
        if (idx >= 0) oldParent.children.splice(idx, 1);
      }
      // Сохраняем мировую позицию: пересчитываем локальную в новом родителе
      const wPos = toGlobal(node, { x: 0, y: 0, z: 0 });
      const newFrame = worldFrame(newParent, sceneRoot());
      const inv = quatConj(newFrame.quat);
      const d = [wPos.x - newFrame.pos[0], wPos.y - newFrame.pos[1], wPos.z - newFrame.pos[2]];
      const r = quatRot(inv, d);
      node.pos = { x: r[0], y: r[1], z: r[2] };
      newParent.children.push(node);
    },
    get AsPanel() { return false; },
    get Selected() { return selected().has(String(node.uid)); },
    set Selected(v) { select(String(node.uid), !!v); },
    get Highlighted() { return highlighted().has(String(node.uid)); },
    set Highlighted(v) { highlight(String(node.uid), !!v); },
    ToGlobal: (v) => toGlobal(node, v),
    ToObject: (v) => toObject(node, v),
    NToObject: (v) => nToObject(node, v),
    NToGlobal: (v) => nToGlobal(node, v),
    GlobalToObject: (v) => toObject(node, v),
    ObjectToGlobal: (v) => toGlobal(node, v),
    ObjectToObject: (srcObj, v) => {
      const srcNode = nodeOfArg(srcObj);
      if (!srcNode) return { x: 0, y: 0, z: 0 };
      // Точка v в ЛСК srcObj -> мировой -> ЛСК this
      const w = toGlobal(srcNode, v);
      return toObject(node, w);
    },
    ObjectToLocal: (v) => {
      // Точка v в ЛСК this -> ЛСК владельца
      const parent = sceneRoot() ? findParentOf(sceneRoot(), node) : null;
      if (!parent) return { x: 0, y: 0, z: 0 };
      const w = toGlobal(node, v);
      return toObject(parent, w);
    },
    /**
     * `NObjectToObject(SrcObj, N)` — перевод ВЕКТОРА из ЛСК другого объекта в
     * ЛСК объекта (d.ts:801): только поворот, без переноса начала.
     */
    NObjectToObject: (srcObj, n) => {
      const srcNode = nodeOfArg(srcObj);
      if (!srcNode) return { x: 0, y: 0, z: 0 };
      const dir = nToGlobal(srcNode, n);
      return nToObject(node, dir);
    },
    /** `NObjectToLocal(N)` — вектор из ЛСК объекта в ЛСК владельца (d.ts:799). */
    NObjectToLocal: (n) => {
      const parent = sceneRoot() ? findParentOf(sceneRoot(), node) : null;
      if (!parent) return { x: 0, y: 0, z: 0 };
      return nToObject(parent, nToGlobal(node, n));
    },
    /**
     * `RotateY(Angle)` — поворот объекта вокруг оси Y в ЛСК владельца
     * (d.ts:831). Угол — ГРАДУСЫ (как у `Rotate`/`RotateX`/`RotateZ`).
     */
    RotateY: (angle) => rotateNode(node, { x: 0, y: 1, z: 0 }, angle),
    ReTransform: (oldOwner, newOwner) => {
      const oldNode = nodeOfArg(oldOwner);
      const newNode = nodeOfArg(newOwner);
      if (!oldNode || !newNode) return;
      // Мировая позиция узла перед сменой
      const wPos = toGlobal(node, { x: 0, y: 0, z: 0 });
      // Перевешиваем на нового владельца
      const oldParent = sceneRoot() ? findParentOf(sceneRoot(), node) : null;
      if (oldParent) {
        const idx = oldParent.children.indexOf(node);
        if (idx >= 0) oldParent.children.splice(idx, 1);
      }
      // Сохраняем мировую позицию: пересчитываем локальную в новом родителе
      const newFrame = worldFrame(newNode, sceneRoot());
      const inv = quatConj(newFrame.quat);
      const d = [wPos.x - newFrame.pos[0], wPos.y - newFrame.pos[1], wPos.z - newFrame.pos[2]];
      const r = quatRot(inv, d);
      node.pos = { x: r[0], y: r[1], z: r[2] };
      newNode.children.push(node);
    },
    /**
     * `Transformation` — положение объекта в СК ВЛАДЕЛЬЦА: `Position` (точка)
     * и `Rotation` (кватернион: векторная часть `ImagPart`, скалярная `RealPart`).
     *
     * Замер: боевой скрипт выгрузки `export_model_xml.js` читает
     * `o.Transformation.Position` и `o.Transformation.Rotation.ImagPart/RealPart`
     * ⇒ без этого выгрузка из вьювера теряла положение ВСЕХ узлов (модель
     * «сплющивалась»). Значения — те же `node.pos`/`node.quat`, что пишет
     * `src/modelxml.js` в атрибуты `pos`/`quat` (локальные кадры узла).
     */
    get Transformation() {
      const p = node.pos || { x: 0, y: 0, z: 0 };
      const q = node.quat || { x: 0, y: 0, z: 0, w: 1 };
      return {
        Position: { x: num(p.x), y: num(p.y), z: num(p.z) },
        Rotation: {
          ImagPart: { x: num(q.x), y: num(q.y), z: num(q.z) },
          RealPart: num(q.w),
        },
      };
    },
    /**
     * `'' + obj` → «[object TTurnPanel]» — как в Базисе: боевой скрипт
     * выгрузки определяет тип узла именно так (`typeOf`). Обёртки собраны на
     * `Object.create(null)` ⇒ `Symbol.toStringTag` там не работает, нужен
     * собственный `toString`.
     */
    toString() { return '[object ' + bazisClass(node) + ']'; },
    /**
     * `Count`/`List` — контейнер ли список. В Базисе `Model` и структурные
     * объекты — СПИСКИ: `o.List` истинно, `o.Count` даёт число детей.
     * Боевой скрипт выгрузки (`export_model_xml.js`) обходит дерево по
     * `o.List`/`o.Count`/`o[i]` ⇒ без этого слои и сборки теряли детей.
     */
    get Count() { return node.children && node.children.length ? node.children.length : 0; },
    get List() { return !!(node.children && node.children.length); },
    get PositionX() { return num(node.pos && node.pos.x); },
    set PositionX(v) { setPos(node, 'x', v); },
    get PositionY() { return num(node.pos && node.pos.y); },
    set PositionY(v) { setPos(node, 'y', v); },
    get PositionZ() { return num(node.pos && node.pos.z); },
    set PositionZ(v) { setPos(node, 'z', v); },
    /**
     * Габариты для ЛЮБОГО объекта (d.ts: TObject3D.GabMin/GabMax у всех).
     * До этого их давали только панель и блок — скрипты вида
     * «Преобразование object TImportedMesh» падали на limits/auxline
     * («Cannot read properties of undefined (reading 'GabMax')»).
     * Панель/блок перекрывают своими (merge поверх baseFields).
     */
    get GMin() { return localBox(node).min; },
    get GMax() { return localBox(node).max; },
    /**
     * `GSize` — размер габарита в ЛСК (d.ts: TModel3D.GSize). У панели и
     * блока своё (по контуру / по детям), у остальных — из локального
     * габарита. Раньше GSize был только у панели и блока ⇒ в выгрузке Базиса
     * у слоёв и рамки пропадали gmin/gmax/gsize (скрипт пишет их одной строкой
     * в try/catch — ошибка по GSize убирала и gmin с gmax).
     */
    get GSize() {
      const b = localBox(node);
      return { x: b.max.x - b.min.x, y: b.max.y - b.min.y, z: b.max.z - b.min.z };
    },
    get GabMin() { return worldBox(node).min; },
    get GabMax() { return worldBox(node).max; },
    /** `Position` — точка ЛСК объекта (d.ts). «Двери купе.js»:241. */
    get Position() {
      const p = node.pos || { x: 0, y: 0, z: 0 };
      return { x: num(p.x), y: num(p.y), z: num(p.z) };
    },
    set Position(v) {
      if (!node.pos || typeof node.pos !== 'object') node.pos = { x: 0, y: 0, z: 0 };
      node.pos.x = num(v && v.x);
      node.pos.y = num(v && v.y);
      node.pos.z = num(v && v.z);
    },
    /**
     * `Rotate(axis, angleDeg)` и покоординатные формы (d.ts). До этого их не
     * было ни у одного объекта: «Двери купе.js»:239 зовёт `BotNap.Rotate(AxisY, -90)`.
     */
    Rotate(axis, angle) { return rotateNode(node, axis, angle); },
    RotateX(angle) { return rotateNode(node, { x: 1, y: 0, z: 0 }, angle); },
    RotateZ(angle) { return rotateNode(node, { x: 0, y: 0, z: 1 }, angle); },
  });

  /* Копируются ДЕСКРИПТОРЫ, а не значения: `Object.entries` вызывает каждый
     геттер — обёртка превратилась бы в снимок (`p.Selected = true` писал бы своё
     поле вместо выбора, `Owner` зависал бы на моменте сборки, а `Model.Count`
     считался бы до готовности индекса). */
  function merge(target, extras) {
    for (const k of Reflect.ownKeys(extras)) {
      const d = Object.getOwnPropertyDescriptor(extras, k);
      if (d.get || d.set) Object.defineProperty(target, k, { get: d.get, set: d.set, enumerable: true, configurable: true });
      else Object.defineProperty(target, k, { value: d.value, enumerable: true, writable: true, configurable: true });
    }
    return target;
  }

  /** Габарит модели в мировых координатах (объединение по объектам). */
  function modelBox() {
    let min = { x: Infinity, y: Infinity, z: Infinity };
    let max = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const n of nodeItems()) {
      const b = worldBox(n);
      if (!b) continue;
      min = { x: Math.min(min.x, b.min.x), y: Math.min(min.y, b.min.y), z: Math.min(min.z, b.min.z) };
      max = { x: Math.max(max.x, b.max.x), y: Math.max(max.y, b.max.y), z: Math.max(max.z, b.max.z) };
    }
    if (min.x === Infinity) return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
    return { min, max };
  }

  /* ---------------- objectTypeChecker, StartEditing ---------------- */

  /**
   * Тип объекта по API Базиса — `objectTypeChecker` (bazis-api.d.ts:11644-11694).
   *
   * Пространство имён СВОБОДНЫМ глобалом: `Lite_Check:1135` —
   * `objectTypeChecker.ObjectIsPanel(obj)`; в корпусе `Bazis8\Скрипты` —
   * 62 обращения к `ObjectIsPanel`, 17 к `ObjectTypeValue`, 10 к
   * `ObjectIsFastener`, 8 к `ObjectIsExtrusionBody`, 7 к `ObjectIsTrajectoryBody`.
   *
   * Идентификация — по узлу вьювера: панель (`node.panel`), крепёж (`node.fast`),
   * тело-экструзия (`type: 'extrusion'`), тело по траектории (`type: 'trajbody'`),
   * габаритная рамка (`type: 'limits'`), объект-размер (`type: 'size3d'`),
   * чертёжный контур (`type: 'contour3d'`), блок (`type: 'block'`), сборка
   * (`type: 'asm'`/`'asmkit'`). Значения — строки `ObjectTypeValue`.
   */
  const OBJECT_TYPE_VALUES = {
    contour: 'contour', draftBlock: 'draftBlock', extrusion: 'extrusion',
    fastener: 'fastener', furnAsm: 'furnAsm', furnBlock: 'furnBlock',
    importedMesh: 'importedMesh', layer: 'layer', limits: 'limits',
    panel: 'panel', rotationBody: 'rotationBody', size: 'size',
    structObject: 'structObject', trajectoryBody: 'trajectoryBody',
  };

  /** Тип объекта скрипта ⇒ строка `ObjectTypeValue` ('' — тип не распознан). */
  function typeOfObject(obj) {
    const node = nodeOfArg(obj);
    if (node) {
      if (node.panel) return OBJECT_TYPE_VALUES.panel;
      if (node.fast) return OBJECT_TYPE_VALUES.fastener;
      const t = str(node.type);
      if (t === 'extrusion') return OBJECT_TYPE_VALUES.extrusion;
      if (t === 'trajbody' || t === 'groove') return OBJECT_TYPE_VALUES.trajectoryBody;
      if (t === 'limits') return OBJECT_TYPE_VALUES.limits;
      if (t === 'size3d') return OBJECT_TYPE_VALUES.size;
      if (t === 'contour3d' || t === 'line3d' || t === 'auxline') return OBJECT_TYPE_VALUES.contour;
      if (t === 'block') return OBJECT_TYPE_VALUES.structObject; // блок — структурный объект
      if (t === 'asm' || t === 'asmkit') return OBJECT_TYPE_VALUES.furnAsm;
      if (t === 'importmesh') return OBJECT_TYPE_VALUES.importedMesh;
      if (t === 'model') return OBJECT_TYPE_VALUES.structObject;
      if (Array.isArray(node.children) && node.children.length) return OBJECT_TYPE_VALUES.structObject;
      return '';
    }
    // Объект без узла — по признакам обёртки (панель отдаёт `AsPanel`,
    // крепёж — метод `IsFastener`).
    if (obj && typeof obj === 'object') {
      if (obj.AsPanel) return OBJECT_TYPE_VALUES.panel;
      if (typeof obj.IsFastener === 'function') return OBJECT_TYPE_VALUES.fastener;
    }
    return '';
  }

  /** Структурный объект (списком вложенных объектов) — блок/сборка/модель. */
  function isStructObject(obj) {
    const node = nodeOfArg(obj);
    if (!node) return false;
    const t = str(node.type);
    if (t === 'block' || t === 'asm' || t === 'asmkit' || t === 'model') return true;
    return Array.isArray(node.children) && node.children.length > 0;
  }

  const objectTypeChecker = {
    ObjectTypeValue: OBJECT_TYPE_VALUES,
    /** Проверить, что объект — одного из типов (список или множество). */
    ObjectIsAnyTypeOf(obj, types) {
      const t = typeOfObject(obj);
      if (!t) return false;
      const list = types instanceof Set ? [...types]
        : (Array.isArray(types) ? types : (types === undefined || types === null ? [] : [types]));
      return list.some((x) => String(x) === t);
    },
    ObjectIsBlock: (obj) => str((nodeOfArg(obj) || {}).type) === 'block',
    ObjectIsContour3D: (obj) => typeOfObject(obj) === OBJECT_TYPE_VALUES.contour,
    ObjectIsCustomGroove: () => false,          // многофункциональный вырез в модели нет
    ObjectIsDraftBlock: () => false,            // полуфабрикатов в модели нет
    ObjectIsExtrusionBody: (obj) => typeOfObject(obj) === OBJECT_TYPE_VALUES.extrusion,
    ObjectIsFastener: (obj) => typeOfObject(obj) === OBJECT_TYPE_VALUES.fastener,
    ObjectIsFurnAsm: (obj) => {
      const t = str((nodeOfArg(obj) || {}).type);
      return t === 'asm' || t === 'asmkit';
    },
    // Импортированный полигональный меш (узел importmesh класса 10000, в т.ч.
    // созданный OBJ-импортом скрипта; d.ts:11650-рядом, `TImportedMesh`).
    ObjectIsImportedMesh: (obj) => str((nodeOfArg(obj) || {}).type) === 'importmesh',
    ObjectIsLayer: () => false,                 // слоёв в модели нет
    ObjectIsLimits: (obj) => typeOfObject(obj) === OBJECT_TYPE_VALUES.limits,
    ObjectIsPanel: (obj) => typeOfObject(obj) === OBJECT_TYPE_VALUES.panel,
    ObjectIsRotationBody: () => false,          // тел вращения в модели нет
    ObjectIsSize3D: (obj) => typeOfObject(obj) === OBJECT_TYPE_VALUES.size,
    ObjectIsStructObject: (obj) => isStructObject(obj),
    ObjectIsTrajectoryBody: (obj) => typeOfObject(obj) === OBJECT_TYPE_VALUES.trajectoryBody,
  };

  /**
   * `StartEditing(obj)` — глобаль Базиса: перевести объект в режим редактирования.
   *
   * Замер по корпусу (`Bazis8\Скрипты`): `StartEditing(Model)` — Lite_Check:17353,
   * `StartEditing(Panel)` — «Редактирование контура панели.js»:46, «Облицовка
   * кромкой.js»:68, `StartEditing(p)` — «Изменение размера выделенных панелей.js»:71.
   * Возвращаемое значение нигде не используется, парного `StopEditing` в корпусе
   * нет ⇒ контракт «вызвать и продолжить».
   *
   * В Базисе объект на время правки блокируется. В движке модель ЖИВАЯ: панели и
   * крепёж правятся сразу, блокировки нет ⇒ вызов ничего не меняет, но и не
   * ломает скрипт.
   */
  function StartEditing() {
    return true;
  }

  /* ---------------- коллекции узлов ---------------- */

  /* Коллекция отдаётся ОДИН раз на (узел, имя). `mkCollection` навешивает
     числовые доступоры лениво — только на тот экземпляр, с которого прочитали
     `Count`/`Items`/`Objects`. Геттер, который пересоздаёт коллекцию на каждое
     обращение, поэтому ломает штатный цикл скрипта:

       for (var ic = 0; ic < p.Cuts.Count; ic++) { var cut = p.Cuts[ic]; … }
                                              ↑ экземпляр №1   ↑ экземпляр №2

     на втором индексов нет ⇒ `cut === undefined`, а `cutAnalysis` падает на
     `cut.CutType` (DXF_to_CNC.js:783). Кэш живёт вместе с обёртками и снимается
     в `reset()`. */
  const collCache = new Map();          // узел/Model → Map<имя, коллекция>
  function coll(owner, key, getItems, wrapItem, addItem) {
    let byKey = collCache.get(owner);
    if (!byKey) { byKey = new Map(); collCache.set(owner, byKey); }
    let c = byKey.get(key);
    if (!c) { c = mkCollection(getItems, wrapItem, addItem); byKey.set(key, c); }
    return c;
  }

  function panelNode(node) {
    const p = node.panel || (node.panel = { contour: null, cuts: [], butts: [], holes: [], plastics: [] });
    /* `Plastics` — ТОЛЬКО реальные записи панели. Раньше для панели без
       `<plastics>` в файле создавалась СИНТЕТИЧЕСКАЯ пласть ⇒ Count был 1 у
       каждой панели: выгрузка Базиса писала `<plastics>` у всех 137 панелей
       MEBCOM1217 (в эталоне — ни одного), а скрипт «Выделение панелей с
       облицовкой пласти.js» (`obj.Plastics.Count > 0`) считал пласть у всех.
       В Базисе у панели без пласти Count = 0. `Add()` по-прежнему создаёт
       запись (addPlastic). */
    const plasticsItems = () => (Array.isArray(p.plastics) ? p.plastics : []);
    /* Новые записи для `Add()` — те же поля, что читает .b3d-ридер
       (roles.js → buildPanel: панель → пазы/кромки/пластины). */
    const addCut = () => {
      if (!Array.isArray(p.cuts)) p.cuts = [];
      const c = { name: '', sign: '', type: '0', thick: 0, front: 0, w: 0, d: 0, ptype: '0', prof: { ccw: true, elems: [] } };
      p.cuts.push(c);
      return c;
    };
    const addButt = () => {
      if (!Array.isArray(p.butts)) p.butts = [];
      const b = { mat: str(p.mat), sign: '', thick: 0, width: -1, elem: -1, over: 0, allow: 0, clip: false, cutIndex: -1 };
      p.butts.push(b);
      return b;
    };
    const addPlastic = () => {
      if (!Array.isArray(p.plastics)) p.plastics = [];
      const pl = { thickness: thicknessOf(node), side: 1, mat: str(p.mat) };
      p.plastics.push(pl);
      return pl;
    };
    const src = {
      get AsPanel() { return this; },              // свойство, НЕ метод (:1776, :5020, :5203)
      get Type() { return str(p.type || node.type); },
      get FrontFace() { return enumVal(p.front, 2); },                 // default Базиса — 2
      set FrontFace(v) { p.front = frontVal(v); },
      get TextureOrientation() { return enumVal(p.tex, 0); },
      set TextureOrientation(v) { p.tex = v; },
      /* `MaterialName` — ПОЛНОЕ имя материала «Имя\rАртикул» (d.ts:852-853).
         Сеттер понимает и полное имя («Изменение параметров материала.js»:130),
         и только наименование («Изменить материал v.9.js»:139-141) — во втором
         случае артикул очищается: имя материала задаётся целиком. */
      get MaterialName() { return materialNameOf(p); },
      set MaterialName(v) {
        const m = splitMaterialName(v);
        p.mat = m.name;
        p.matArt = m.art;
      },
      /* `Material.Name` — наименование БЕЗ артикула (DXF_to_CNC.js:3220),
         `Material.MaterialName` — полное имя (d.ts `TMaterial`:8473-8486;
         fallback Lite_Check:1212-1217). */
      /**
       * `Material` панели — имя, артикул, толщина и ЦВЕТ материала.
       *
       * В Базисе цвет материала по умолчанию — 0x7FB6F6 (выгрузка пишет
       * matColor=«7fb6f6»); в самом `.b3d` цвета нет, кроме локального
       * `panel.matColor` панели (он важнее, если задан). Ширины листа в Базисе
       * тут нет ⇒ 0.
       */
      get Material() {
        const m = materialParts(p);
        const local = p.matColor ? parseInt(String(p.matColor), 16) : NaN;
        return {
          Name: m.name,
          Article: m.art,
          Thickness: thicknessOf(node),
          MaterialName: materialNameOf(p),
          /* Неизвестный материал (NAME не совпал с БД) в Базисе даёт
             matColor="ff00", а не дефолт 0x7FB6F6 (MEBCOM1169, 59 панелей). */
          DiffuseColor: Number.isFinite(local) && local !== 0 ? local
            : (materialRow(scriptMaterialsDb(), m.art, m.name) ? DEFAULT_MATERIAL_COLOR : BODY_MATERIAL_COLOR),
          Width: 0,
          /* Путь к текстуре материала (BД материалов → диск). В Базисе
             `Material.Path` — относительный путь из БД (TEXTURE), а
             `PathAbsolute()` — абсолютный: префикс БД («ЛАЙТ\»/`«Текстура\»)
             заменяется корнем каталога текстур на диске (TEXTURE_DISK_ROOT,
             переопределяется opts.textureRoot). Без БД/текстуры — ''. */
          Path() { return materialTextureRel(scriptMaterialsDb(), m.art, m.name); },
          PathAbsolute() { return materialTextureAbs(scriptMaterialsDb(), m.art, m.name, host.textureRoot); },
        };
      },
      /** Ширина материала панели (`MtWidth` в нативной записи .b3d, поле стоит
          между `Mat` и `Thick`; читается нативным читателем в panel.matWidth —
          в старом контейнере позиционное поле адаптер не захватывает, см.
          follow-up). Рулонные материалы («Коврик противоскользящий 480*1»):
          эталонные выгрузки NOR518/NOR475 дают matWidth=480; у листовых
          материалов поля нет ⇒ 0 (как было). */
      get MaterialWidth() { return num(p.matWidth, 0); },
      get Thickness() { return thicknessOf(node); },
      set Thickness(v) { p.thickness = num(v); },
      get ZThickness() { const v = num(p.zthick, 0); return v > 0 ? v : thicknessOf(node); },
      get LowZ() { return zLow(node); },
      set LowZ(v) { p.lowZ = num(v); },
      get HighZ() { return zHigh(node); },
      set HighZ(v) { p.highZ = num(v); },
      /* Контур привязывается к панели ПЕРВЫМ ЖЕ обращением: контур, созданный
         вне панели (`NewContour()`), иначе терялся бы — обёртка пишет в объект,
         а панель его не видит. */
      get Contour() { if (!p.contour) p.contour = { ccw: true, elems: [] }; return wrap(p.contour); },
      /**
       * `Contours` — список контуров панели (d.ts). Во вьювере контур один
       * (наружный; вырезы — элементами того же контура) ⇒ Count всегда 1.
       * Замер: «Проверка на вогнутость панелей.js»:74 (`panel.Contours.Count`).
       */
      get Contours() {
        if (!p.contour) p.contour = { ccw: true, elems: [] };
        return coll(node, 'Contours', () => [p.contour], (c) => wrap(c));
      },
      get ContourWidth() { const b = localBox(node); return b.max.x - b.min.x; },
      get ContourHeight() { const b = localBox(node); return b.max.y - b.min.y; },
      get GSize() { return { x: this.ContourWidth, y: this.ContourHeight, z: zHigh(node) - zLow(node) }; },
      get GMin() { return localBox(node).min; },
      get GMax() { return localBox(node).max; },
      get GabMin() { return worldBox(node).min; },
      get GabMax() { return worldBox(node).max; },
      get Cuts() { return coll(node, 'Cuts', () => p.cuts, cutObject, addCut); },
      /**
       * `Holes` — СВОИ отверстия панели (запись в панели), как в Базисе:
       * там `p.Holes` не содержит отверстий движка сверления (их отдаёт
       * `FindBodyInfo`), и выгрузка Базиса пишет их двумя списками. У нас
       * движок кладёт свои отверстия в `p.holes` ⇒ без фильтра выгрузка
       * писала каждое отверстие дважды (1782 лишних тегов в MEBCOM1217).
       */
      get Holes() {
        return coll(node, 'Holes', () => (p.holes || []).filter((h) => !h || h.src !== 'engine'), holeObject);
      },
      get Butts() { return coll(node, 'Butts', () => p.butts, buttObject, addButt); },
      /**
       * `IsButtVisible(elemIndex, distance)` — видна ли облицовка на ЭЛЕМЕНТЕ
       * контура (номер элемента) — метод, а не флаг.
       * Замер: «Выделение откр. кромок.js»:25 —
       * `if ((!YesButt) && (panel.IsButtVisible(i, Distance)))`.
       */
      IsButtVisible(elemIndex, distance) {
        const i = num(elemIndex, -1);
        const list = Array.isArray(p.butts) ? p.butts : [];
        if (!list.length) return false;
        return list.some((b) => num(b.elem, -1) === i);
      },
      /**
       * `panel.AddButt(materialData, elemIndex)` — LEGACY-форма (в d.ts её нет):
       * нанести кромку на элемент контура. Замер: «Двери купе.js»:430
       * (`DSP.AddButt(Uplotnitel, k)`), «Шкаф Даната4.js»:1158
       * (`Dno.AddButt(KrKorp, 0)`), «НОВ/Текущая кромка по периметру.js»:19.
       * Аргументы — в обратном порядке относительно
       * `panelOperations.AddButt(panel, elemIndex, materialData)`.
       */
      AddButt(materialData, elemIndex) {
        const b = addButt();
        if (!Array.isArray(p.butts)) p.butts = [];
        const md = materialData;
        b.elem = num(elemIndex, -1);
        if (md && typeof md === 'object') {
          b.mat = str(md.name);
          b.sign = str(md.sign);
          b.thick = num(md.thickness);
          b.width = md.width !== undefined ? num(md.width) : -1;
          b.over = num(md.overhung);
          b.allow = num(md.allowance);
          b.clip = !!md.doClipPanel;
        } else if (md !== undefined && md !== null) {
          b.mat = str(md);
        }
        return buttObject(b);
      },
      /**
       * `panel.AddCut(name)` — LEGACY-форма: создать паз-выемку с именем.
       * Замер: «Кухонная тумба.js»:264 (`LeftPanel.AddCut('Паз 16 (4х6)')`,
       * дальше `Cut1.Trajectory.AddLine(...)`, `Cut1.Contour.AddRectangle(...)`).
       * Современная форма — `panelOperations.AddCut(panel, cutType, name, sign)`.
       */
      AddCut(name) {
        const c = addCut();
        c.name = str(name);
        c.type = '1';
        return cutObject(c);
      },
      get Plastics() { return coll(node, 'Plastics', plasticsItems, plasticObject, addPlastic); },
      // Ф2: крепёж, сверлящийся в панель. Вызывается ДВУМЯ способами
      // (DXF_to_CNC.js:4063-4064, CNC DXF.js:450-451, CNC EXC.js:1008-1009):
      // `panel.FindConnectedFasteners(panel)` и, если пусто,
      // `panel.FindConnectedFasteners()` ⇒ без аргументов принимаем саму панель.
      FindConnectedFasteners: (...args) => mkCollection(() => connectedFasteners(args, node), objectOf),
      /* Геометрия панели в записи собирается из контура/толщины при записи .b3d,
         отдельного пересчёта не требуется ⇒ Build — успешный no-op. */
      Build: () => true,
    };
    return merge(merge(Object.create(null), baseFields(node)), src);
  }

  function fastenerNode(node) {
    const f = node.fast || {};
    /* Список отверстий — САМА деталь формы (`f.drill` в .b3d, `f.holes` в
       model.xml): список стабилен по ссылке, а обёртка правит деталь НА МЕСТЕ.
       Раньше детали копировались, и правка отверстия скриптом терялась —
       «Фасады_мастер.js»:374-380 правит существующее отверстие. */
    const xmlHoles = () => Array.isArray(f.holes);
    const holes = () => (xmlHoles() ? f.holes : (Array.isArray(f.drill) ? f.drill : []));
    const addHole = () => {
      if (!Array.isArray(f.drill)) f.drill = [];
      const d = { x: 0, y: 0, z: 0, r: 1.5, depth: 1, axis: 2, sign: 1, mode: 0 };
      f.drill.push(d);
      return d;
    };
    const src = {
      IsFastener: () => true,                       // МЕТОД: isFastenerObject (:3979-3986)
      get Holes() {
        const c = coll(node, 'Holes', holes, xmlHoles() ? holeObject : drillDetailObject, addHole);
        /* `NewHole()` — как в боевом скрипте (Sudden/Фасады_мастер.js:374:
           `if (!hole) hole = fast.Holes.NewHole();`). Открытое отверстие создаётся
           тем же способом, что и через Add(). */
        if (!c.NewHole) c.NewHole = (...args) => c.Add(...args);
        return c;
      },
      get Type() { return str(node.type); },
      /**
       * `MaterialName` крепежа — в Базисе ПУСТОЙ: материал крепежа лежит в
       * каталоге форм, а имя объекта — это название крепежа. Поэтому выгрузка
       * Базиса пишет в `<fast>` только `datum`, без `mat`/`matArt`.
       */
      get MaterialName() { return ''; },
      set MaterialName(v) { f.mat = str(v); },
      get ArtPos() { return node.artPos === undefined ? str(f.art) : node.artPos; },
      get UseInCNC() { return f.useInCnc !== false; },
      set UseInCNC(v) { f.useInCnc = !!v; },
      get UseInCutting() { return f.useInCutting !== false; },
      set UseInCutting(v) { f.useInCutting = !!v; },
      get UseInDocs() { return f.useInDocs !== false; },
      set UseInDocs(v) { f.useInDocs = !!v; },
      /* Хеш формы считает писатель .b3d при записи (model-writer.js → formHash),
         отдельного пересчёта в движке нет. */
      Build: () => true,
      GenerateNewId: () => true,
    };
    return merge(merge(Object.create(null), baseFields(node)), src);
  }

  /** Деталь формы сверления (`.b3d`): направление хранится парой axis/sign. */
  function drillDetailObject(d) {
    const src = {
      get Position() { return { x: num(d.x), y: num(d.y), z: num(d.z) }; },
      set Position(v) { d.x = num(v && v.x); d.y = num(v && v.y); d.z = num(v && v.z); },
      get Direction() {
        const ax = num(d.axis, -1), sg = num(d.sign, 1) < 0 ? -1 : 1;
        return ax === 0 ? { x: sg, y: 0, z: 0 } : ax === 1 ? { x: 0, y: sg, z: 0 }
          : ax === 2 ? { x: 0, y: 0, z: sg } : { x: 0, y: 0, z: -1 };
      },
      set Direction(v) {
        const dir = dirOf(v);
        const ax = Math.abs(dir.x) >= Math.abs(dir.y) && Math.abs(dir.x) >= Math.abs(dir.z) ? 0
          : Math.abs(dir.y) >= Math.abs(dir.z) ? 1 : 2;
        d.axis = ax;
        d.sign = (ax === 0 ? dir.x : ax === 1 ? dir.y : dir.z) < 0 ? -1 : 1;
      },
      get Diameter() { return num(d.r) * 2; },
      set Diameter(v) { d.r = num(v) / 2; },
      get Radius() { return num(d.r); },
      set Radius(v) { d.r = num(v); },
      get Depth() { return num(d.depth); },
      set Depth(v) { d.depth = num(v); },
      get DrillMode() { return d.mode === undefined ? '' : d.mode; },
      set DrillMode(v) { d.mode = drillModeVal(v, 0); },
      get Contour() { return d.contour ? wrap(d.contour) : null; },
      get Owner() { return null; },
    };
    return merge(Object.create(null), src);
  }

  function otherNode(node) {
    const base = merge(merge(Object.create(null), baseFields(node)), { get Type() { return str(node.type); } });
    if (node.type === 'extrusion') {
      // Тело выдавливания (d.ts: TExtrusionBody): контур сечения + толщина
      // выдавливания + материал. Замер: «Двери купе.js»:234-243
      // (`BotNap.MaterialName=…; BotNap.Contour.Load(File); BotNap.Thickness=…`).
      if (!node.body || typeof node.body !== 'object') node.body = {};
      const body = node.body;
      return merge(base, {
        get Contour() {
          if (!body.contour) body.contour = { ccw: true, elems: [] };
          return wrap(body.contour);
        },
        get Thickness() { return num(body.thick); },
        set Thickness(v) { body.thick = num(v); },
        /* Материал тела — ПОЛНОЕ имя «Имя\rАртикул» (артикул читается из записи
           .b3d в `body.matArt`, native-doc.js). Раньше отдавалось только `body.mat`
           ⇒ matArt тела терялся в выгрузке Базиса. */
        get MaterialName() { return materialNameOf(body); },
        set MaterialName(v) { const m = splitMaterialName(v); body.mat = m.name; body.matArt = m.art; },
        /* `Material` тела: имя, артикул, толщина, цвет и путь текстуры из записи
           .b3d. Цвет материала тела в Базисе — 0xFF00 (выгрузка пишет matColor=«ff00»
           у ВСЕХ тел); если в записи появится свое поле цвета — оно важнее дефолта.
           Ширина профиля (`body.matWidth`) читается format-keeper из .b3d. */
        get Material() {
          const m = materialParts(body);
          return {
            Name: m.name,
            Article: m.art,
            Thickness: num(body.thick),
            MaterialName: materialNameOf(body),
            DiffuseColor: body.color !== undefined && body.color !== null ? num(body.color) : BODY_MATERIAL_COLOR,
            Width: body.matWidth === undefined ? 0 : num(body.matWidth),
            /* У тел в эталонах matTex нет и matColor всегда «ff00» — материал
               тела не резолвится в БД (BODY-MATTEX=0 в MEBCOM1169/1217). */
            Path() { return ''; },
            PathAbsolute() { return ''; },
          };
        },
        get MaterialWidth() { return num(body.matWidth); },
        set MaterialWidth(v) { body.matWidth = num(v); },
      });
    }
    if (node.type === 'importmesh') {
      // Импортированный меш (TriData, 10000): материал по умолчанию в Базисе —
      // «Noname» цвета 0xFF00, текстуры нет (MEBCOM1169: 84 узла, эталон
      // пишет <body mat="Noname" matColor="ff00">).
      if (!node.body || typeof node.body !== 'object') node.body = {};
      const ib = node.body;
      return merge(base, {
        get MaterialName() { return ib.mat ? materialNameOf(ib) : 'Noname'; },
        set MaterialName(v) { const m = splitMaterialName(v); ib.mat = m.name; ib.matArt = m.art; },
        get Material() {
          return {
            Name: ib.mat || 'Noname',
            Article: ib.matArt || '',
            DiffuseColor: BODY_MATERIAL_COLOR,
            Width: 0,
            Path() { return ''; },
            PathAbsolute() { return ''; },
          };
        },
        get MaterialWidth() { return undefined; },
      });
    }
    // Чертёжные тела: габаритная рамка (limits), размер (size3d), линия
    // (line3d), параллельная линия (auxline) — экспорт Базиса пишет для них
    // <body w/h/d, size/val/len, p1/p2> БЕЗ mat/matWidth/thick (замер эталона:
    // у size3d/line3d в body только size/val/len либо <line>, у auxline body
    // вообще нет) ⇒ материальные заглушки здесь undefined, как у limits.
    const body = node.body || (node.body = {});
    if (node.type === 'limits') {
      return merge(base, {
        get Width() { return num(body.w); },
        get Height() { return num(body.h); },
        get Depth() { return num(body.d); },
        // У рамки в Базисе НЕТ толщины и ширины материала (выгрузка пишет
        // только mat/matColor/w/h/d) ⇒ эти свойства не заданы.
        get Thickness() { return undefined; },
        // Габаритная рамка в Базисе — СИНТЕТИЧЕСКИЙ материал «~$$$ModelLimits»
        // зелёного цвета (выгрузка: mat=«~$$$ModelLimits» matColor=«ff00»).
        get MaterialName() { return LIMITS_MATERIAL; },
        get Material() { return { Name: LIMITS_MATERIAL, Article: '', DiffuseColor: LIMITS_MATERIAL_COLOR }; },
        get MaterialWidth() { return undefined; },
      });
    }
    if (node.type === 'size3d') {
      return merge(base, {
        get Size() { return num(body.size); },
        get Value() { return num(body.val); },
        get Length() { return num(body.len); },
        // У объекта-размера в Базисе НЕТ толщины и ширины материала (в эталоне
        // body пишет только size/val/len) ⇒ свойства не заданы.
        get Thickness() { return undefined; },
        get MaterialName() { return str(body.mat); },
        get Material() { return null; },
        get MaterialWidth() { return undefined; },
      });
    }
    if (node.type === 'line3d') {
      const ln = body.line || { p1: { x: 0, y: 0, z: 0 }, p2: { x: 0, y: 0, z: 0 } };
      return merge(base, {
        get Pos1() { return { x: num(ln.p1.x), y: num(ln.p1.y), z: num(ln.p1.z) }; },
        get Pos2() { return { x: num(ln.p2.x), y: num(ln.p2.y), z: num(ln.p2.z) }; },
        // У отрезка в Базисе НЕТ толщины и ширины материала (в эталоне body
        // пишет только <line p1/p2>) ⇒ свойства не заданы.
        get Thickness() { return undefined; },
        get MaterialName() { return str(body.mat); },
        get Material() { return null; },
        get MaterialWidth() { return undefined; },
      });
    }
    if (node.type === 'auxline') {
      // Параллельная линия: геометрии в записи нет, материала/толщины нет
      // (как у limits) ⇒ свойства не заданы, выгрузка body для неё не пишет.
      return merge(base, {
        get Thickness() { return undefined; },
        get MaterialName() { return str(body.mat); },
        get Material() { return null; },
        get MaterialWidth() { return undefined; },
      });
    }
    if (node.type === 'trajbody' || node.type === 'groove') {
      // Тело по траектории (d.ts): сечение Contour2D и траектория Trajectory2D.
      // Замер: «Создание тела по траектории.js»:11-15 (`contour.Clear()`).
      // Материал тела читается из нативной записи (Mat → body.mat/matArt,
      // MtWidth → body.matWidth, native-doc.js). Геттеры MaterialName и
      // MaterialWidth пробрасывают эти поля в выгрузку Базиса (mat/matArt/
      // matWidth в <body>). Material и Thickness не задаём: у trajbody в
      // эталонах нет matColor/matTex/thick — чтобы не менять глобальный
      // вопрос материалов (matColor/matTex), оставляем их undefined.
      if (!node.body || typeof node.body !== 'object') node.body = {};
      const body = node.body;
      return merge(base, {
        get Contour2D() {
          if (!body.prof) body.prof = { ccw: true, elems: [] };
          return wrap(body.prof);
        },
        get Trajectory2D() {
          if (!body.traj) body.traj = { ccw: true, elems: [] };
          return wrap(body.traj);
        },
        get MaterialName() { return materialNameOf(body); },
        set MaterialName(v) { const m = splitMaterialName(v); body.mat = m.name; body.matArt = m.art; },
        get MaterialWidth() { return body.matWidth === undefined ? undefined : num(body.matWidth); },
        set MaterialWidth(v) { body.matWidth = num(v); },
      });
    }
    // Контейнеры-списки: блок (structObject) и сборка (TFurnAsm — результат
    // `ImportModelMeshFormat`, скрипт читает `imported.Objects[0]`).
    if (node.type !== 'block' && node.type !== 'asm') return base;

    // Block-specific fields - use getter for children to always get current array
    const getKids = () => node.children || [];
    let childrenCollection = null;
    const mkCollection = (getItems) => {
      const self = {};
      const list = () => Array.isArray(getItems()) ? getItems() : [];
      const at = (i) => {
        const raw = list()[i];
        if (raw === undefined) return undefined;
        return objectOf(raw);
      };
      function install() {
        const n = list().length;
        for (let i = 0; i < n; i++) {
          if (!Object.prototype.hasOwnProperty.call(self, i)) {
            Object.defineProperty(self, i, { get: () => at(i), enumerable: false, configurable: true });
          }
        }
      }
      Object.defineProperty(self, 'Count', { get: () => { install(); return list().length; }, enumerable: true, configurable: true });
      Object.defineProperty(self, 'Items', { get: () => { install(); return self; }, enumerable: false, configurable: true });
      Object.defineProperty(self, 'Objects', { get: () => { install(); return self; }, enumerable: false, configurable: true });
      install();
      return self;
    };

    // Create collection lazily so it always uses current children
    const makeChildrenCollection = () => {
      if (!childrenCollection) {
        childrenCollection = mkCollection(getKids);
      }
      return childrenCollection;
    };

    const blockExtras = {
      get List() { return true; },
      get Type() { return node.type === 'asm' ? OBJECT_TYPE_VALUES.furnAsm : 'structObject'; }, // ObjectTypeValue для структурных объектов / сборок
      get GMin() { const b = localBox(node); return { x: b.min.x, y: b.min.y, z: b.min.z }; },
      get GMax() { const b = localBox(node); return { x: b.max.x, y: b.max.y, z: b.max.z }; },
      get GabMin() { const b = worldBox(node); return { x: b.min.x, y: b.min.y, z: b.min.z }; },
      get GabMax() { const b = worldBox(node); return { x: b.max.x, y: b.max.y, z: b.max.z }; },
      get GSize() { const b = localBox(node); return { x: b.max.x - b.min.x, y: b.max.y - b.min.y, z: b.max.z - b.min.z }; },
      get GCenter() { const b = localBox(node); return { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 }; },
      get Count() { return makeChildrenCollection().Count; },
      get Objects() { return makeChildrenCollection().Objects; },
      AsList: () => objectOf(node), // сам блок является списком
      Build: () => { /* no-op для блока */ },
      IsOwner: (obj) => {
        const other = nodeOfArg(obj);
        if (!other || other === node) return false; // не владеет самим собой
        let cur = other;
        while (cur) {
          const parent = sceneRoot() ? findParentOf(sceneRoot(), cur) : null;
          if (parent === node) return true;
          cur = parent;
        }
        return false;
      },
    };
    return merge(base, blockExtras);
  }

  /**
   * Обёртка объекта с ИНДЕКСИРОВАННЫМ доступом к детям (`block[0]`) — в Базисе
   * структурный объект является списком (d.ts:761 `AsList(): T3DObjectList`).
   * Замер: «_Сортировка эл-тов в модели.js»:9-13 (`const elem = list[i];`).
   */
  function withIndexedAccess(w, node) {
    return new Proxy(w, {
      get(target, prop, recv) {
        if (typeof prop === 'string' && /^\d+$/.test(prop)) {
          const kids = node && Array.isArray(node.children) ? node.children : [];
          const child = kids[Number(prop)];
          return child ? objectOf(child) : undefined;
        }
        return Reflect.get(target, prop, recv);
      },
    });
  }

  function objectOf(node) {
    if (!node) return null;
    throwIfCancelled();   // внешняя отмена: цикл по панелям/объектам (Model[i], forEach*) — точка проверки
    const hit = cache.get(node);
    if (hit) return hit;
    const w = node.type === 'panel' ? panelNode(node)
      : node.type === 'fastener' ? fastenerNode(node)
        : otherNode(node);
    const wrapped = withIndexedAccess(w, node);
    cache.set(node, wrapped);
    nodeOfWrapper.set(wrapped, node);
    return wrapped;
  }

  /* ---------------- обёртки операций ---------------- */

  function cutObject(c) {
    const src = {
      get Name() { return str(c.name); },
      set Name(v) { c.name = str(v); },
      get Sign() { return str(c.sign); },
      set Sign(v) { c.sign = str(v); },
      get CutType() { return num(c.type); },
      set CutType(v) { c.type = num(v); },
      get Thickness() { return num(c.thick); },
      set Thickness(v) { c.thick = num(v); },
      get Width() { return num(c.w); },
      set Width(v) { c.w = num(v); },
      get Depth() { return num(c.d); },
      set Depth(v) { c.d = num(v); },
      get FrontSide() { return !!num(c.front); },
      set FrontSide(v) { c.front = v ? 1 : 0; },
      /* Профиль и траектория привязываются к пазу первым же обращением — иначе
         контур, созданный скриптом, терялся бы (обёртка пишет в объект, а паз
         его не видит). */
      get Contour() { if (!c.prof) c.prof = { ccw: true, elems: [] }; return wrap(c.prof); },
      get Trajectory() { if (!c.traj) c.traj = { ccw: true, elems: [] }; return wrap(c.traj); },
      get Params() {
        return {
          get CutType() { return num(c.ptype); },
          set CutType(v) { c.ptype = num(v); },
          get Depth() { return num(c.d); },
          set Depth(v) { c.d = num(v); },
          get Width() { return num(c.w); },
          set Width(v) { c.w = num(v); },
          get Angle() { return num(c.ang); },
          set Angle(v) { c.ang = num(v); },
          get R() { return num(c.r); },
          get Radius() { return num(c.r); },
          set Radius(v) { c.r = num(v); },
          get Offset() { return num(c.off); },
          set Offset(v) { c.off = num(v); },
          get Offset2() { return num(c.off2); },
          set Offset2(v) { c.off2 = num(v); },
        };
      },
    };
    return merge(Object.create(null), src);
  }

  function holeObject(h) {
    const src = {
      get Position() { return { x: num(h.x), y: num(h.y), z: num(h.z) }; },
      set Position(v) { h.x = num(v && v.x); h.y = num(v && v.y); h.z = num(v && v.z); },
      get Direction() { return { x: num(h.dx), y: num(h.dy), z: num(h.dz) }; },
      set Direction(v) { const d = dirOf(v); h.dx = d.x; h.dy = d.y; h.dz = d.z; },
      get Diameter() { return num(h.d); },
      set Diameter(v) { h.d = num(v); },
      get Radius() { return num(h.r, num(h.d) / 2); },
      set Radius(v) { h.r = num(v); },
      get Depth() { return num(h.depth); },
      set Depth(v) { h.depth = num(v); },
      get DrillMode() { return h.mode === undefined ? '' : h.mode; },
      set DrillMode(v) { h.mode = drillModeVal(v, 0); },
      get Contour() { return h.contour ? wrap(h.contour) : null; },   // отверстие может нести контур (:1325)
      get Owner() { return null; },
    };
    return merge(Object.create(null), src);
  }

  function buttObject(b) {
    const src = {
      get ElemIndex() { return num(b.elem); },
      set ElemIndex(v) { b.elem = num(v); },
      get ElementIndex() { return num(b.elem); },
      set ElementIndex(v) { b.elem = num(v); },
      get CutIndex() { return num(b.cutIndex, -1); },
      set CutIndex(v) { b.cutIndex = num(v, -1); },
      get Thickness() { return num(b.thick); },
      set Thickness(v) { b.thick = num(v); },
      get Width() { return num(b.width); },
      set Width(v) { b.width = num(v); },
      get Allowance() { return num(b.allow); },
      set Allowance(v) { b.allow = num(v); },
      get Overhung() { return num(b.over); },
      set Overhung(v) { b.over = num(v); },
      get ClipPanel() { return !!b.clip; },
      set ClipPanel(v) { b.clip = !!v; },
      get Clip() { return !!b.clip; },
      set Clip(v) { b.clip = !!v; },
      /* Материал кромки — ПОЛНОЕ имя «Имя\rАртикул» (как в Базисе: выгрузка
         разбирает его matSplit'ом на mat/matArt; артикул лежит в записи `b.matArt`).
         Раньше отдавалось только `b.mat` ⇒ matArt кромки терялся в выгрузке. */
      get Material() { return materialNameOf(b); },
      set Material(v) { const m = splitMaterialName(v); b.mat = m.name; b.matArt = m.art; },
      get MaterialName() { return materialNameOf(b); },
      set MaterialName(v) { const m = splitMaterialName(v); b.mat = m.name; b.matArt = m.art; },
      get Sign() { return str(b.sign); },
      set Sign(v) { b.sign = str(v); },
    };
    return merge(Object.create(null), src);
  }

  function plasticObject(pl) {
    const src = {
      get Thickness() { return num(pl.thickness ?? pl.t); },
      set Thickness(v) { pl.thickness = num(v); },
      get Side() { return num(pl.side, 1); },
      set Side(v) { pl.side = num(v); },
      /* Материал пласти — полное имя «Имя\rАртикул» (как у остальных обёрток);
         выгрузка Базиса разбирает его matSplit'ом на mat/matArt. */
      get Material() { return materialNameOf(pl); },
      set Material(v) { const m = splitMaterialName(v); pl.mat = m.name; pl.matArt = m.art; },
      /* Ширина/ориентация текстуры: если поля в записи нет — undefined/'',
         чтобы выгрузка АTRИБУТ НЕ ПИСАЛА (иначе `'' + undefined` даёт
         tex="undefined" — было у всех синтетических пластей). */
      get MaterialWidth() { return pl.matWidth === undefined ? undefined : num(pl.matWidth); },
      get TextureOrientation() { return pl.tex === undefined ? '' : enumVal(pl.tex, 0); },
    };
    return merge(Object.create(null), src);
  }

  /* ---------------- выделение ---------------- */

  function selected() {
    if (selOverride) return selOverride;
    return new Set((state().selected || []).map(String));
  }
  function select(uid, on) {
    if (!selOverride) selOverride = new Set(selected());
    if (on) selOverride.add(uid); else selOverride.delete(uid);
  }
  function highlighted() { return hiSet || new Set(); }
  function highlight(uid, on) {
    if (!hiSet) hiSet = new Set();
    if (on) hiSet.add(uid); else hiSet.delete(uid);
  }

  /* ---------------- обход дерева ---------------- */

  function walk(node, visit) {
    if (!node) return;
    throwIfCancelled();   // внешняя отмена: обход дерева (allNodes/Model.Count) — точка проверки
    visit(node);
    for (const c of (node.children || [])) walk(c, visit);
  }
  /**
   * Объекты модели — ВСЕ, кроме корня.
   *
   * Замер: корень вьювера имеет `type: 'root'` (старый контейнер) или
   * `type: 'model'` (нативный) — это САМА модель, а не объект ⇒ раньше корень
   * попадал в список и `Model[0]` отдавал корень вместо первого объекта.
   */
  function isRootNode(n) { return n.type === 'model' || n.type === 'root'; }

  function allNodes() {
    const out = [];
    walk(root(), (n) => { if (!isRootNode(n)) out.push(n); });
    return out;
  }

  /** Поддерево узла (включая сам узел) — для рекурсивных `AddBodies`/`AddFasteners` (Ф2). */
  function descendants(node) {
    const out = [];
    walk(node, (n) => { if (!isRootNode(n)) out.push(n); });
    return out;
  }

  /* ---------------- индекс uid → узел ---------------- */

  // Ключ — строка: uid в `.b3d` число, в `model.xml` строка, а Map различает типы
  // (тот же класс ошибок, что разбирался в AGENTS §22 про `objByUid`).
  let uidIndex = null;
  let uidIndexRoot = null;
  function buildUidIndex() {
    const r = root();
    if (!r) { uidIndex = new Map(); uidIndexRoot = null; return uidIndex; }
    if (uidIndex !== null && uidIndexRoot === r) return uidIndex;
    uidIndex = new Map();
    uidIndexRoot = r;
    walk(r, (n) => {
      if (n.type === 'model' || n.uid === undefined || n.uid === null) return;
      const k = String(n.uid);
      if (!uidIndex.has(k)) uidIndex.set(k, n);        // первый узел выигрывает: uid в дереве уникален
    });
    return uidIndex;
  }
  function nodeByUid(uid) {
    if (uid === undefined || uid === null || uid === '') return null;
    return buildUidIndex().get(String(uid)) || null;
  }
  /** Аргумент скрипта — обёртка, uid или сырой узел вьюера → узел. */
  function nodeOfArg(arg) {
    if (!arg || typeof arg !== 'object') {
      return (arg === 0 || arg) ? nodeByUid(String(arg)) : null;
    }
    const wrapped = nodeOfWrapper.get(arg);
    if (wrapped) return wrapped;
    if (arg.type && (arg.panel || arg.fast || arg.children)) return arg;
    const uid = arg.UID;
    if (uid !== undefined && uid !== null && uid !== '') return nodeByUid(String(uid));
    return null;
  }

  /* ---------------- крепёж, сверлящийся в заданные узлы (Ф2) ---------------- */

  /**
   * Привязка «фурнитура → панель» в `.b3d` НЕ хранится (AGENTS §5.5.1: ни одно
   * числовое поле записи крепёжа не равно uid панели), но она есть в самих
   * отверстиях: запись `<h fast="…">` и `mkHole(…, fp.uid)` (`adapter.js:877`).
   * Поэтому список крепежа панели строим по полю `fast` её отверстий — это ровно
   * те пары, которые эталонный экспорт даёт в `<holes>`.
   */
  function fastenersInto(nodes) {
    const sets = [];
    for (const n of nodes) {
      const s = new Set();
      for (const h of ((n.panel || {}).holes) || []) {
        const k = h && h.fast !== undefined && h.fast !== null && h.fast !== '' ? String(h.fast) : '';
        if (!k) continue;
        const f = nodeByUid(k);
        if (f && f.type === 'fastener') s.add(f);
      }
      sets.push(s);
    }
    if (!sets.length) return [];
    let out = [...sets[0]];
    // «сверлятся во ВСЕ заданные объекты» (bazis-api.d.ts:11300) — пересечение
    for (let i = 1; i < sets.length; i++) out = out.filter((n) => sets[i].has(n));
    return out;
  }
  function connectedFasteners(args, self) {
    const nodes = [];
    for (const a of (args || [])) { const n = nodeOfArg(a); if (n) nodes.push(n); }
    if (!nodes.length && self) nodes.push(self);
    return fastenersInto(nodes);
  }

  /* ---------------- Model ---------------- */

  /**
   * `Model` — список объектов ВЕРХНЕГО уровня (как в Базисе: TModel3D —
   * список объектов модели; дети блоков/слоёв — их собственные списки).
   * Раньше здесь был ПЛОСКИЙ список всех узлов ⇒ выгрузка из вьювера теряла
   * иерархию (модель «сплющивалась»).
   */
  const nodeItems = () => {
    const r = root();
    return r && Array.isArray(r.children) ? r.children : [];
  };

  /**
   * `Model.DS` — TDesigner3D (d.ts: у каждого объекта есть DS; у модели —
   * свойства дизайнера пространства). Скрипты поворотов камеры пишут
   * `Model.DS.AngleX = Model.DS.AngleX + 10` («Повороты модели/Вниз + 10.js»:1).
   * Камера вьювера углами не вращается (только `SetCamera`-виды) ⇒ значения
   * ХРАНЯТСЯ (скрипт читает обратно свои же записи), а первая запись честно
   * предупреждает, что вид не повернулся. Не тихая ложь, не падение.
   */
  const designerAngles = { x: 0, y: 0, warned: false };
  const designerCamera = {
    get AngleX() { return designerAngles.x; },
    set AngleX(v) { designerAngles.x = num(v); warnCameraAngle(); },
    get AngleY() { return designerAngles.y; },
    set AngleY(v) { designerAngles.y = num(v); warnCameraAngle(); },
  };
  function warnCameraAngle() {
    if (designerAngles.warned) return;
    designerAngles.warned = true;
    if (host && host.warn) host.warn('Model.DS.AngleX/AngleY: угол камеры хранится, но вид не поворачивается (SetCamera принимает только p3d*-виды)');
  }
  const designer3D = {
    get AngleX() { return designerAngles.x; },
    set AngleX(v) { designerAngles.x = num(v); warnCameraAngle(); },
    get AngleY() { return designerAngles.y; },
    set AngleY(v) { designerAngles.y = num(v); warnCameraAngle(); },
    Camera: designerCamera,
    Repaint() { return true; },
    ViewAll() { return true; },
    FindObject(id) { const n = nodeByUid(String(id)); return n ? objectOf(n) : null; },
    GetObjectByID(id) { const n = nodeByUid(String(id)); return n ? objectOf(n) : null; },
  };

  const Model = merge(Object.create(null), {
    /**
     * Свойства КОРНЯ модели: в Базисе `Model` — объект TModel3D (UID 1,
     * имя «Model»), а не только список. Боевой скрипт выгрузки читает
     * `Model.UID`, `Model.Name`, `Model.Transformation`, `Model.GMin/GMax`.
     */
    UID: 1,
    get Name() { return 'Model'; },
    get Type() { return 'model'; },
    get Visible() { return true; },
    /** Корневая модель — сборочная единица (asmUnit=1 в выгрузке Базиса) ТОЛЬКО
        для файлов-проектов: в нативном header'е у них есть
        `Article → ExtraInfo → Drawings` (проверено 12/12 по корпусу:
        MEBCOM1217/1169/1222, LERCOM1055/1058, LMRF191D1, MEBKOM1249/MEBKOMS1001
        — asmUnit есть; NOR518/NOR475/LERCOM1059/LPPF012OBR без Drawings —
        asmUnit нет). Читатель .b3d отдаёт флаг как model.rootAsmUnit
        (src/b3d/native-doc.js); хост пробрасывает его в article как
        `_rootAsmUnit` (runtime setModel копирует article целиком, другие
        ключи состояния отбрасывает). Отсутствие флага — поведение по
        умолчанию (asmUnit=1, как было). */
    get IsAssemblyUnit() {
      const a = state().article || {};
      const v = a._rootAsmUnit;
      return v === undefined ? true : !!v;
    },
    /** Обозначение модели: код заказа + «.00.00» (как у Базиса). */
    get Designation() {
      const a = state().article || {};
      const code = str(a.code || a.name || '');
      return code ? `${code}.00.00` : '';
    },
    get ArtPos() { return ''; },
    /** Цвет модели — дефолт Базиса (0x1FFFFFFF). */
    get Color() { return 536870911; },
    get Transformation() {
      const r = root();
      const p = (r && r.pos) || { x: 0, y: 0, z: 0 };
      const q = (r && r.quat) || { x: 0, y: 0, z: 0, w: 1 };
      return {
        Position: { x: num(p.x), y: num(p.y), z: num(p.z) },
        Rotation: {
          ImagPart: { x: num(q.x), y: num(q.y), z: num(q.z) },
          RealPart: num(q.w),
        },
      };
    },
    /** Габарит модели — объединение мировых габаритов объектов верхнего уровня. */
    get GMin() { return modelBox().min; },
    get GMax() { return modelBox().max; },
    get GabMin() { return modelBox().min; },
    get GabMax() { return modelBox().max; },
    get GSize() {
      const b = modelBox();
      return { x: b.max.x - b.min.x, y: b.max.y - b.min.y, z: b.max.z - b.min.z };
    },
    /** `'' + Model` → «[object TModel3D]» (как в Базисе). */
    toString() { return '[object TModel3D]'; },
    /** TDesigner3D пространства (d.ts:8499 `DS`). */
    DS: designer3D,
    get Count() { const c = nodeItems(); indexInstall(c); return c.length; },
    get Objects() { return coll(Model, 'Objects', () => { const c = nodeItems(); indexInstall(c); return c; }, (n) => objectOf(n)); },
    get SelectionCount() { return selectionItems().length; },
    get Selections() { return coll(Model, 'Selections', selectionItems, (n) => objectOf(n)); },
    // `Selected`/`SelectedObj` по API-описанию — ОДИН объект, и только когда
    // выделен ровно один (:8677-8681 «Выделенный объект модели (если количество
    // выделенных объектов = 1)»); список — `Selections`. Замер по корпусу
    // подтверждает: `Model.Selected` везде читается как объект —
    // «Изменение размера детали.js:1» (`let pan = Model.Selected`),
    // NormalizeSelectedObjectPosition20.js:45, MoveTrajectoryBody…:19,
    // пример БазисЦентра :51 (`AddBody(selectedObject)`). Прежняя коллекция
    // ломала бы и то, и другое: `if (selectedObject)` было бы истинно всегда.
    get Selected() { const c = selectionItems(); return c.length === 1 ? objectOf(c[0]) : null; },
    get SelectedObj() { const c = selectionItems(); return c.length === 1 ? objectOf(c[0]) : null; },
    get HighlightCount() { const c = highlightItems(); return c.length; },
    get HighlightedObj() { const c = highlightItems(); return c.length === 1 ? objectOf(c[0]) : null; },
    get Highlights() { return coll(Model, 'Highlights', highlightItems, (n) => objectOf(n)); },
    forEachPanel(cb) { for (const n of allNodes()) if (n.type === 'panel') { throwIfCancelled(); cb(objectOf(n), n); } },
    /** `SelectAll()` — выделить все объекты модели (скрипты зовут глобально). */
    SelectAll() {
      selOverride = new Set(allNodes().map((n) => String(n.uid)));
    },
    forEach(cb) { for (const n of allNodes()) { throwIfCancelled(); cb(objectOf(n), n); } },
    /** Сбросить выделение; `ExceptObj` — не сбрасывать выделение этого объекта (:8691). */
    UnSelectAll(except) {
      const keep = except ? nodeOfArg(except) : null;
      selOverride = keep ? new Set([String(keep.uid)]) : new Set();
    },
    // В bazis-api.d.ts нет, но зовут боевые скрипты: пример БазисЦентра
    // «Работа с объектом для сверления отверстий.js» (:14/:43/:53/:72 — сброс
    // выделения перед выбором крепежа) и AF-Soft/FindObjectByUID20.js:53.
    // По описанию TModel3D (`UnPickAll` :8689) снимает и выделение, и подсветку.
    UnPickAll(except) {
      const keep = except ? nodeOfArg(except) : null;
      selOverride = keep ? new Set([String(keep.uid)]) : new Set();
      hiSet = new Set();
    },
    UnHighlightAll() { hiSet = new Set(); },
    // В bazis-api.d.ts их НЕТ, но боевые скрипты их зовут: UpdateScene —
    // РедактПарКрепежа.js:220, FullBuild — Lite_Check_7.3.6_by_kaban21.js:4380/17392/17458.
    // FullBuild обязан НЕ бросать: Lite_Check помечает проверку провалом, если вызов упал.
    UpdateScene() { return undefined; },
    FullBuild() { return undefined; },
    /**
     * `Model.Build()` — пересчёт модели после правок («Изменить толщину.js»,
     * «материалов и толщин.js»). В Базисе это пересборка геометрии; вьювер
     * считает её по записям сам ⇒ успешный no-op (как `FullBuild`).
     */
    Build() { return undefined; },
  });

  let modelIndex = null;
  function indexInstall(items) {
    if (modelIndex === items) return;
    modelIndex = items;
    for (let i = 0; i < items.length; i++) {
      const idx = i;
      Object.defineProperty(Model, i, { get: () => objectOf(items[idx]), enumerable: false, configurable: true });
    }
  }

  function selectionItems() {
    const sel = selected();
    return allNodes().filter((n) => sel.has(String(n.uid)));
  }

  function highlightItems() {
    const hi = highlighted();
    return allNodes().filter((n) => hi.has(String(n.uid)));
  }

  /* ---------------- Action, currentFileData, article ---------------- */

  /**
   * Параметры изделия (TFurnArticle) — ЖИВОЙ объект.
   *
   * Замер по боевым скриптам (папка `Bazis8\Скрипты`):
   * * `Lite_Check_7.3.6_by_kaban21.js:13793` читает `Article[...]` как
   *   СВОБОДНЫЙ глобал (не `currentFileData.article`) — глобал в Базисе есть;
   * * `Lite_Check:13650` (`setArticleTextParam`) его ПИШЕТ: `Article[prop] = v`;
   * * `Фасады_мастер.js:410-436` берёт `article = currentFileData.article` и
   *   пишет в него `article.Name/Code/OrderName/OrderNumber/Order/ArticleNumber`
   *   ⇒ `currentFileData.article` обязан быть живым объектом, иначе запись
   *   теряется (снимок её не сохраняет);
   * * `ModelNameSyncFromFilename20.js:28-31` зовёт `article.NameWithCode()` —
   *   функцию; результат разбирается `materialData.ExtractMaterialName`
   *   (делит по \r) ⇒ формат «Имя\rАртикул».
   *
   * Источник значений — `state().article` (его задаёт хост через `setModel`).
   * Ключи состояния — нижний регистр (`name`/`code`/`order`/`shortSign`/…),
   * прописные тоже принимаются. Чтение по цепочке `??`, а не `||`: явно
   * записанная пустая строка — это ЗНАЧЕНИЕ, иначе запись `Article.Name = ''`
   * не читалась бы обратно (а `Фасады_мастер.js` пишет имена пакетами).
   */
  const ARTICLE_FIELDS = {
    Name: ['name', 'Name', 'order', 'Order', 'code', 'Code'],
    Code: ['code', 'Code', 'name', 'Name'],
    ArticleNumber: ['articleNumber', 'ArticleNumber', 'code', 'Code', 'name', 'Name'],
    Order: ['order', 'Order', 'name', 'Name'],
    OrderNumber: ['orderNumber', 'OrderNumber', 'order', 'Order', 'name', 'Name'],
    OrderName: ['orderName', 'OrderName', 'order', 'Order', 'name', 'Name'],
    ShortSign: ['shortSign', 'ShortSign', 'name', 'Name'],
    FileType: ['fileType', 'FileType'],
  };
  /** Ключ состояния, в который пишет сеттер (первый в цепочке чтения). */
  const ARTICLE_STATE_KEY = {
    Name: 'name', Code: 'code', ArticleNumber: 'articleNumber', Order: 'order',
    OrderNumber: 'orderNumber', OrderName: 'order', ShortSign: 'shortSign',
    FileType: 'fileType',
  };

  function articleState() {
    const st = state();
    if (!st.article || typeof st.article !== 'object') st.article = {};
    return st.article;
  }

  function articleValue(field) {
    const a = articleState();
    for (const key of ARTICLE_FIELDS[field]) {
      const v = a[key];
      if (v !== undefined && v !== null) return str(v);
    }
    return '';
  }

  const Article = Object.create(null);
  for (const field of Object.keys(ARTICLE_FIELDS)) {
    Object.defineProperty(Article, field, {
      enumerable: true,
      configurable: true,
      get() { return articleValue(field); },
      set(v) {
        articleState()[ARTICLE_STATE_KEY[field]] = str(v);
        // явная установка заказа снимает пометку «синтетический» у ридера
        if (field === 'Order' || field === 'OrderName' || field === 'OrderNumber') {
          delete articleState()._orderSynthetic;
        }
      },
    });
  }
  /** «Имя\rАртикул» — полное имя в формате Базиса (его разбирает ExtractMaterialName). */
  Object.defineProperty(Article, 'NameWithCode', {
    enumerable: true,
    configurable: true,
    writable: true,
    value() {
      const name = Article.Name;
      const code = Article.Code;
      return code ? `${name}\r${code}` : name;
    },
  });

  const Hint = (v) => { if (typeof v === 'string') actionHint = v; return actionHint; };
  /** Обновить состояние интерактивной операции (зовёт движок из main). */
  function setActionPointer(point, node) {
    if (point && typeof point === 'object') {
      actionPos = { x: num(point.x), y: num(point.y), z: num(point.z) };
    }
    actionObj = node || null;
    return actionPos;
  }
  const Action = merge(Object.create(null), {
    /** `Action.Pos3` — точка под курсором в ГСК (интерактивный OnMove/OnClick). */
    get Pos3() { return actionPos; },
    set Pos3(v) { if (v && typeof v === 'object') actionPos = { x: num(v.x), y: num(v.y), z: num(v.z) }; },
    /** `Action.Get3DObject()` — объект под курсором (TFurnPanel/TFastener/…). */
    Get3DObject() { return actionObj ? objectOf(actionObj) : null; },
    get OnMove() { return actionOnMove; },
    set OnMove(fn) { actionOnMove = typeof fn === 'function' ? fn : null; },
    get OnClick() { return actionOnClick; },
    set OnClick(fn) { actionOnClick = typeof fn === 'function' ? fn : null; },
    get ShowPoints() { return actionShowPoints; },
    set ShowPoints(v) { actionShowPoints = !!v; },
    get ShowEdges() { return actionShowEdges; },
    set ShowEdges(v) { actionShowEdges = !!v; },
    get ModelFilename() { return actionFile !== null ? actionFile : str(state().file); },
    set ModelFilename(v) { actionFile = str(v); },      // $$FileName читается СРАЗУ (:238-243)
    get Hint() { return Hint; },
    set Hint(v) { actionHint = v == null ? '' : str(v); },  // присваивание свойства (:5039)
    Finish() { return actionHooks && actionHooks.finish ? actionHooks.finish() : undefined; },
    Continue() { return actionHooks && actionHooks.continue ? actionHooks.continue() : undefined; },
    Commit() { return actionHooks && actionHooks.commit ? actionHooks.commit() : undefined; },
    /**
     * `Action.Cancel()` — отменить незакоммиченные изменения (как отмена
     * операции в Базисе). Откат делает история (`historyOperations`), а
     * модель-обёртка не знает про неё ⇒ действие подключается из движка
     * (`runtime.js` навешивает `model.Action.Cancel`).
     */
    Cancel() {
      if (actionHooks && actionHooks.cancel) return actionHooks.cancel();
      return cancelHook ? cancelHook() : undefined;
    },
    get Control() { return { Owner: { get Article() { return Article; } } }; },
  });

  // `Model` — СПИСОК объектов модели (в Базисе модель является списком):
  // скрипты обходят её как `Model[i]` («_Сортировка эл-тов в модели.js»:106 —
  // `forEachInList(Model)`, где функция читает `list.Count` и `list[i]`).
  // Прокси — ЕДИНСТВЕННЫЙ объект модели: и `Model`, и `currentFileData.model`
  // (иначе проверка личности в `batchProcessing` перестаёт работать).
  const ModelList = new Proxy(Model, {
    get(target, prop, recv) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        const c = nodeItems();
        indexInstall(c);
        const n = c[Number(prop)];
        return n ? objectOf(n) : undefined;
      }
      return Reflect.get(target, prop, recv);
    },
  });

  const currentFileData = merge(Object.create(null), {
    get article() { return Article; },
    // `filename` — имя поля по спеке (:11245); в скриптах корпуса `.filename` 25
    // вхождений против 1 `.fileName` ⇒ читают оба, отдаём одно и то же.
    get filename() { return str(state().file); },
    get fileName() { return str(state().file); },
    get model() { return ModelList; },
  });

  /** Сброс кэшей при смене модели (обёртки замыкаются на узлы конкретного дерева). */
  function reset() {
    cache.clear();
    collCache.clear();
    selOverride = null;
    hiSet = null;
    modelIndex = null;
    uidIndex = null;
    uidIndexRoot = null;
  }

  return {
    Model: ModelList,
    Action,
    currentFileData,
    Article,
    objectTypeChecker,
    StartEditing,
    NewContour: contours.NewContour,
    reset,
    /**
     * Namespace `objectTransformation` (d.ts:11632-11640): поворот/отражение
     * объектов. Замер: «Определение ориентации панели относительно другой СК.js».
     */
    objectTransformation: {
      RotateObject(obj, axis, angle, isDegAngle) {
        const node = nodeOfArg(obj);
        if (!node) return false;
        return rotateNode(node, axis, isDegAngle === false ? num(angle) * Math.PI / 180 : num(angle));
      },
      RotateObjectAroundPointGCS(obj, point, axis, angle, isDegAngle) {
        const node = nodeOfArg(obj);
        if (!node) return false;
        // Поворот вокруг точки в ГСК: смещаем объект в начало, поворачиваем,
        // возвращаем на место.
        const p = point || { x: 0, y: 0, z: 0 };
        const before = toGlobal(node, { x: 0, y: 0, z: 0 });
        const ok = rotateNode(node, axis, isDegAngle === false ? num(angle) * Math.PI / 180 : num(angle));
        const after = toGlobal(node, { x: 0, y: 0, z: 0 });
        const delta = { x: before.x - after.x, y: before.y - after.y, z: before.z - after.z };
        node.pos.x += delta.x; node.pos.y += delta.y; node.pos.z += delta.z;
        return ok;
      },
      ReflectObject(obj, rpPos, rpDir) {
        const node = nodeOfArg(obj);
        if (!node) return null;
        // Отражение относительно плоскости через rpPos с нормалью rpDir:
        // зеркалим локальное смещение узла.
        const dir = rpDir || { x: 0, y: 0, z: 1 };
        const len = Math.hypot(num(dir.x), num(dir.y), num(dir.z)) || 1;
        const nx = num(dir.x) / len, ny = num(dir.y) / len, nz = num(dir.z) / len;
        const o = node.pos || { x: 0, y: 0, z: 0 };
        const d = o.x * nx + o.y * ny + o.z * nz;
        node.pos = { x: o.x - 2 * d * nx, y: o.y - 2 * d * ny, z: o.z - 2 * d * nz };
        return objectOf(node);
      },
    },
    /** Подключить отмену изменений: `Action.Cancel()` (движок знает историю). */
    setCancelHook(fn) { cancelHook = typeof fn === 'function' ? fn : null; },
    /** Подключить жизненный цикл операции (`Continue/Finish/Commit/Cancel`). */
    setActionHooks(hooks) { actionHooks = hooks && typeof hooks === 'object' ? hooks : null; },
    /** Точка/объект под курсором — для интерактивного `Action.OnMove`. */
    setActionPointer,
    actionPointerState() {
      return {
        pos: { ...actionPos },
        hasObject: !!actionObj,
        showPoints: actionShowPoints,
        showEdges: actionShowEdges,
      };
    },
    // Механизм для Ф2 (`./drilling.js`) — те же помощники, что у Ф1, иначе
    // два словаря обёрток разойдутся (идентичность нужна `Map<TFastener, …>`).
    mkCollection,
    merge,
    objectOf,
    allNodes,
    descendants,
    nodeByUid,
    nodeOfArg,
    // Тип объекта (`ObjectTypeValue`) — нужен классам Базиса (§instanceof)
    // и фильтру типов в `batchProcessing.ForEachObjectInList`.
    typeOfObject,
    // Корень дерева модели — `batchProcessing.ForEachObjectInList(Model, …)`
    // обходит модель целиком, а `Model` в движке — не узел, а API-объект.
    rootNode: () => root(),
    // Выделенные объекты (узлы) — источник для `GetObject`.
    selectionItems,
    toGlobal,
    toObject,
    nToGlobal,
    nToObject,
    holeObject,
    cutObject,
    buttObject,
    plasticObject,
    drillDetailObject,
    wrapContour: wrap,
    connectedFasteners,
  };
}
