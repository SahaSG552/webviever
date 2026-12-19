// src/scripts/api/writing.js — запись модели (фаза Ф6).
//
// Здесь живут namespace'ы, которыми скрипт СОЗДАЁТ объекты и сохраняет модель:
// `objects3d`, `panelOperations`, `modelIOOperations`, `historyOperations`,
// `materialData`.
//
// Контракт снят с боевых скриптов (не догадками):
//   * `objects3d.NewPanel(w, h, objects3d.PanelOrientation.front)` — пример
//     БазисЦентра «Создание панелей.js»;
//   * `objects3d.NewFastener(name, owner)` + `fast.Holes.NewHole()` +
//     `hole.Diameter/Radius/Depth/Position/Direction/DrillMode` + `fast.Build()` +
//     `fast.GenerateNewId()` — «Фасады_мастер.js»:355-390 (каждый отверстие —
//     отдельный объект фурнитуры);
//   * `panelOperations.AddCut(panel, panelOperations.cutType.extrusion, name, sign)`
//     + `cut.Contour.AddRectangle(...)` + `cut.Thickness = -10` — пример
//     БазисЦентра «Добавление пазов на панель.js»;
//   * `panel.Butts.Add()` + `Butt.ElemIndex/Material/Sign/Thickness/ClipPanel` —
//     «НОВ/obl в b3d.js»:88-115 и «Фасады_мастер.js»:283-295;
//   * `panelOperations.AddPlastic(panel, isFront, material)` — пример
//     БазисЦентра «Добавление облицовки пласти на панель.js»;
//   * `modelIOOperations.SaveModelToFile(path)` — «Стандартные форматы системы
//     Базис.js»: возвращает false при ошибке (так проверяет «Фасады_сохранить.js»:98);
//   * `historyOperations.RegisterObjectChanging(obj)` / `CommitCurrentChanges(desc)` /
//     `RevertCurrentChanges()` / `ClearHistory()` — примеры БазисЦентра
//     «Работа с историей» и «Фасады_сохранить.js»:94-97.
//
// ЗНАЧЕНИЯ ПЕРЕЧИСЛЕНИЙ — из тех же скриптов:
//   `panelOperations.faceType.front|back` (строковый API Базиса),
//   `panelOperations.textureOrientation.none|vertical|horizontal|custom`,
//   `panelOperations.cutType.freeForm|extrusion`.
//
// ЧИСЛОВЫЕ ЗНАЧЕНИЯ front/tex — по правилам §front-tex и замеру
// «DXF_to_CNC.js»:43-44, 4405-4407: front = 0 (лицевая = HighZ), back = 1
// (лицевая = LowZ), default = 2 (не назначена; в .b3d поле отсутствует ⇒ 2).
//
// Модуль — чистый ESM без node:-API: работает и в браузере, и в node-тестах.

import { writeModelB3d } from '../../b3d/model-writer.js';
import { saveB3dBytes } from '../../b3d/save.js';
import { readB3dSync } from '../../b3d/readb3d.js';
import { normalizePath } from '../paths.js';
import { drillCreated } from '../adopt-drill.js';
import { mountDrills, mountQuat, mountName, normalizeMountInfo } from '../../furn/mount.js';
import { planScheme, layoutScheme } from '../../furn/plan.js';
import { findJoints, panelsOfModel } from '../../furn/joints.js';
import { applyFurnitureReplacement } from '../../furn/replace.js';
import { checkPlacement, bodyRadius, conflictNotes } from '../../furn/placement.js';
import { markSchemes } from '../../furn/scheme.js';
import { worldFrame } from '../../geom/world.js';
import { arcXmlAngles, isCcw } from '../../contour.js';
import { parseObj, objFromMesh } from '../../geom/objmesh.js';
import { triExtent } from '../../b3d/tridata.js';

const DEFAULT_THICKNESS = 16;

function num(v, d = 0) { const n = Number(v); return Number.isFinite(n) ? n : d; }
function str(v) { return v === undefined || v === null ? '' : String(v); }

/**
 * Полное имя материала Базиса — «Наименование\rАртикул»
 * (bazis-api.d.ts:11507-11509; формат подтверждён «Excel_to_Bazis.js»:280 —
 * «ExtractMaterialName/Code делят по \r» — и нашим `Article.NameWithCode()`).
 *
 * Делим по ЛЮБОМУ переводу строки (\r\n, \n, \r) и убираем окружающие
 * пробелы — так же, как это делает боевой скрипт
 * «FastenerMaterialUpdater20.js»:16-25 (его `extractMatName/extractMatCode`).
 */
function splitMaterialName(full) {
  const parts = str(full).split(/\r\n|\n|\r/);
  return { name: (parts[0] || '').trim(), art: (parts[1] || '').trim() };
}

function quatAxis(axis, angle) {
  const s = Math.sin(angle / 2), c = Math.cos(angle / 2);
  return { x: axis === 'x' ? s : 0, y: axis === 'y' ? s : 0, z: axis === 'z' ? s : 0, w: c };
}

/**
 * Ориентация панели → кватернион (локальные оси панели → мировые):
 *   front    — панель в плоскости XY, нормаль +Z (кватернион единичный);
 *   vertical — стоит вертикально, нормаль +X (поворот +90° вокруг Y);
 *   horizont — лежит горизонтально, нормаль −Y (поворот +90° вокруг X).
 * Числа ориентаций — свои (в Базисе это enum, скрипты используют ИМЕНА).
 */
const ORIENTATION_QUAT = {
  front: { x: 0, y: 0, z: 0, w: 1 },
  vertical: quatAxis('y', Math.PI / 2),
  horizont: quatAxis('x', Math.PI / 2),
};

const ORIENTATION_INDEX = { front: 0, vertical: 1, horizont: 2 };

function rectElems(x1, y1, x2, y2) {
  const p = (x, y) => ({ x, y });
  return [
    { t: 'line', p1: p(x1, y1), p2: p(x2, y1) },
    { t: 'line', p1: p(x2, y1), p2: p(x2, y2) },
    { t: 'line', p1: p(x2, y2), p2: p(x1, y2) },
    { t: 'line', p1: p(x1, y2), p2: p(x1, y1) },
  ];
}

/* ---- математика отражения (AddSymmetry) ---- */

/** Матрица поворота 3×3 (строки) из кватерниона {x,y,z,w} (нормализуется). */
function quatToMat(q) {
  const n = Math.hypot(num(q && q.x), num(q && q.y), num(q && q.z), num(q && q.w)) || 1;
  const x = num(q && q.x) / n, y = num(q && q.y) / n, z = num(q && q.z) / n, w = num(q && q.w) / n;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
}

/** Кватернион (единичный) из матрицы поворота 3×3 (строки). */
function matToQuat(m) {
  const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
  const tr = a + e + i;
  let x, y, z, w;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = s / 4; x = (h - f) / s; y = (c - g) / s; z = (b - d) / s;
  } else if (a > d && a > i) {
    const s = Math.sqrt(1 + a - e - i) * 2;
    w = (h - f) / s; x = s / 4; y = (b + d) / s; z = (c + g) / s;
  } else if (e > i) {
    const s = Math.sqrt(1 + e - a - i) * 2;
    w = (c - g) / s; x = (b + d) / s; y = s / 4; z = (f + h) / s;
  } else {
    const s = Math.sqrt(1 + i - a - e) * 2;
    w = (b - d) / s; x = (c + g) / s; y = (f + h) / s; z = s / 4;
  }
  const n = Math.hypot(x, y, z, w) || 1;
  return { x: x / n, y: y / n, z: z / n, w: w / n };
}

const matMul = (A, B) => A.map((r) => B[0].map((_, j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const matT = (A) => [[A[0][0], A[1][0], A[2][0]], [A[0][1], A[1][1], A[2][1]], [A[0][2], A[1][2], A[2][2]]];
const matVec = (A, v) => A.map((r) => r[0] * v.x + r[1] * v.y + r[2] * v.z);

/** Зеркало элемента контура в ЛСК (x → −x) с разворотом обхода: порядок
 *  элементов обращается, концы меняются местами; дуга: отражение точек и
 *  замена p1↔p2 дважды инвертируют ориентацию ⇒ dir сохраняется. Итог —
 *  тот же ccw-обход, что у исходной панели (геометрия та же при любом
 *  выборе; индексы кромок перенумеровывает вызывающий). */
function mirrorContour(contour) {
  if (!contour || !Array.isArray(contour.elems)) return { ccw: true, elems: [] };
  const mx = (p) => ({ x: -num(p && p.x), y: num(p && p.y) });
  const one = (e) => {
    if (!e) return e;
    if (e.t === 'line') return { t: 'line', p1: mx(e.p2), p2: mx(e.p1) };
    if (e.t === 'arc') {
      const m = {
        t: 'arc', p1: mx(e.p2), p2: mx(e.p1), c: mx(e.c), dir: isCcw(e),
        r: num(e.r) > 0 ? num(e.r) : Math.hypot(num(e.p1 && e.p1.x) - num(e.c && e.c.x), num(e.p1 && e.p1.y) - num(e.c && e.c.y)),
      };
      if (e.a1 !== undefined || e.a2 !== undefined) {
        const a = arcXmlAngles(m);
        m.a1 = a.a1.toFixed(3); m.a2 = a.a2.toFixed(3);
      }
      return m;
    }
    if (e.t === 'circle') return { t: 'circle', c: mx(e.c), r: num(e.r) };
    if (e.t === 'list') return { t: 'list', contour: mirrorContour(e.contour) };
    return JSON.parse(JSON.stringify(e));
  };
  return { ccw: contour.ccw !== false, elems: contour.elems.slice().reverse().map(one) };
}

function defaultDrill() {
  return { x: 0, y: 0, z: 0, r: 1.5, depth: 1, axis: 2, sign: 1, mode: 0 };
}

function snapshotNode(node) {
  try {
    return JSON.stringify({
      name: node.name,
      pos: node.pos,
      quat: node.quat,
      artPos: node.artPos,
      desig: node.desig,
      panel: node.panel,
      fast: node.fast,
    });
  } catch (e) {
    return null;
  }
}

function restoreNode(node, snap) {
  let data;
  try { data = JSON.parse(snap); } catch (e) { return false; }
  for (const k of ['name', 'pos', 'quat', 'artPos', 'desig', 'panel', 'fast']) {
    if (data[k] === undefined) continue;
    if (k === 'panel' || k === 'fast') {
      const cur = node[k] || {};
      for (const key of Object.keys(cur)) delete cur[key];
      Object.assign(cur, data[k]);
      node[k] = cur;
    } else {
      node[k] = data[k];
    }
  }
  return true;
}

/**
 * Фабрика API записи.
 * @param {object} host — хост движка (log/warn/writeFileBytes)
 * @param {object} model — API модели Ф1 (обёртки узлов, nodeOfArg, objectOf)
 * @param {Function} getState — состояние модели {root, file, article, selected}
 */
export function createWritingApi(host = {}, model = null, getState = () => ({})) {
  const created = [];            // объекты, созданные скриптом (ещё не в дереве)
  const adopted = [];            // объекты, созданные скриптом и уже вложенные в дерево
  let uidSeq = 900000;          // uid новых объектов (не пересекаются с базовыми)
  const history = [];           // незакоммиченные изменения: [{node, snap}]

  // Фабрики обёрток живут в ./model.js (там же, где читаются узлы) — берём их
  // оттуда. Раньше эти имена использовались здесь как свои ⇒ `ReferenceError`
  // в боевом скрипте «Добавление облицовки пласти на панель.js».
  const cutObject = (model && model.cutObject) || ((c) => c);
  const buttObject = (model && model.buttObject) || ((b) => b);
  const plasticObject = (model && model.plasticObject) || ((pl) => pl);

  const state = () => getState() || {};

  /* ---------------- сцена ---------------- */

  /**
   * Ветка модели в дереве вьювера.
   *
   * Тип корня — `model` (старый контейнер, `adapter.js`) или `root`
   * (нативный контейнер, `native-doc.js`). Раньше `root` не считался веткой
   * модели ⇒ для нативных .b3d сцена скрипта была ПУСТОЙ: мировые координаты
   * (`ToGlobal`, `GabMin/GabMax`) считались от нуля, положение панелей в
   * выгрузке получалось неверным.
   */
  function findModelBranch(node) {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'model' || node.type === 'root') return node;
    for (const c of node.children || []) {
      const hit = findModelBranch(c);
      if (hit) return hit;
    }
    return null;
  }

  /** Узел по uid (для API замены, где аргумент — число/строка). */
  function findNodeByUid(root, uid) {
    if (!root || uid == null) return null;
    if (String(root.uid) === String(uid)) return root;
    for (const c of root.children || []) {
      const hit = findNodeByUid(c, uid);
      if (hit) return hit;
    }
    return null;
  }

  /**
   * Дерево для записи: ветка модели вьюера + объекты, созданные скриптом.
   * База берётся как есть (правки скрипта — в её узлах), созданное — рядом.
   */
  function sceneTree() {
    const base = findModelBranch(state().root || null);
    const kids = base ? [...(base.children || [])] : [];
    kids.push(...created);
    return { type: 'model', children: kids };
  }

  function fileName() {
    const st = state();
    const a = st.article || {};
    return str(a.name || a.order || a.code) || 'Model';
  }

  /**
   * Вложить созданное скриптом в дерево модели — как в Базисе: панель,
   * построенная скриптом, сразу живёт в модели (и видна в сцене вьювера).
   * @returns {number} число вложенных объектов
   */
  function adoptCreated() {
    if (!created.length) return 0;
    const base = findModelBranch(state().root || null);
    if (!base) return 0;
    // Сверления созданного: у фурнитуры скрипта свои записи fast.drill
    // (r/depth/mode/axis/sign — через API отверстий). Считаем по ним
    // отверстия панелей тем же движком, что при загрузке .b3d (§drilling),
    // чтобы панели получили <h>-записи, как в Базисе. Считаем ДО вложения:
    // created-узлы лежат на уровне ветки модели (родитель — единичный
    // перенос), их мировые рамки — pos/quat самих узлов. Панели и фурнитура
    // — соседи по списку, поэтому движение ОДНО на весь created-список.
    try { drillCreated(created); } catch (e) { /* сверление не роняет построение */ }
    const kids = base.children || (base.children = []);
    for (const node of created) kids.push(node);
    adopted.push(...created);
    // Схемы, созданные скриптом (MountScheme монтирует крепёж стыка
    // отдельными fastener-ами): размечаем линейность здесь — один раз при
    // установке, как при импорте файла.
    try { markSchemes(base); } catch (e) { /* разметка не роняет построение */ }
    const n = created.length;
    created.length = 0;
    return n;
  }

  /** Убрать узел из дерева модели (по родителю). */
  function removeFromTree(node) {
    const walk = (n) => {
      const kids = n && n.children;
      if (!kids) return false;
      const i = kids.indexOf(node);
      if (i >= 0) { kids.splice(i, 1); return true; }
      for (const c of kids) if (walk(c)) return true;
      return false;
    };
    return walk(state().root || null);
  }

  function sceneBytes() {
    const st = state();
    const res = writeModelB3d(
      { root: sceneTree(), file: st.file || '', article: st.article || null },
      { header: { name: fileName() } },
    );
    return { bytes: res.bytes, panelCount: res.panelCount, fastenerCount: res.fastenerCount, forms: res.forms };
  }

  /* ---------------- objects3d ---------------- */

  /** Добавить узел в владельца (или в список созданного скриптом). */
  function addOwned(node, owner) {
    if (owner) {
      const ownerNode = model.nodeOfArg(owner);
      // Владельца не разобрали (например, `Model` — не узел, а API-объект):
      // узел НЕ теряем, кладём его в верхний уровень модели.
      if (ownerNode && ownerNode.children) { ownerNode.children.push(node); return; }
    }
    created.push(node);
  }

  /**
   * Узел нового блока (структурный объект-контейнер).
   */
  function makeBlock(name) {
    return {
      type: 'block',
      name: str(name),
      uid: ++uidSeq,
      pos: { x: 0, y: 0, z: 0 },
      quat: { x: 0, y: 0, z: 0, w: 1 },
      children: [],
    };
  }

  /**
   * Узел новой панели: прямоугольный контур (0,0)-(w,h) в локальных осях,
   * толщина 16 мм, положение/ориентация — по аргументам.
   */
  function makePanel(w, h, orientKey, pos) {
    const key = orientKey || 'front';
    // Панель наследует АКТИВНЫЙ материал (как в Базисе): `Mat.SetActive()` →
    // `AddHorizPanel` берёт толщину/имя/артикул из `ActiveMaterial`.
    const am = activeMaterial || {};
    const thick = num(am.thickness) > 0 ? num(am.thickness) : DEFAULT_THICKNESS;
    return {
      type: 'panel',
      name: '',
      uid: ++uidSeq,
      visible: 1,
      pos: pos ? { x: num(pos.x), y: num(pos.y), z: num(pos.z) } : { x: 0, y: 0, z: 0 },
      quat: Object.assign({}, ORIENTATION_QUAT[key] || ORIENTATION_QUAT.front),
      // gsize — как у панелей из файла (адаптер): габарит контура, z = толщина
      gsize: { x: Math.abs(num(w)), y: Math.abs(num(h)), z: thick },
      panel: {
        thickness: thick,
        contour: { ccw: true, elems: rectElems(0, 0, w, h) },
        contourBB: {
          x0: Math.min(0, num(w)), y0: Math.min(0, num(h)),
          x1: Math.max(0, num(w)), y1: Math.max(0, num(h)),
        },
        cuts: [],
        butts: [],
        holes: [],
        plastics: [],
        mat: str(am.name),
        matArt: str(am.article),
        front: 2,
        tex: 0,
        lowZ: 0,
        highZ: thick,
      },
      children: [],
    };
  }

  /** Имя ориентации по её числу (в Базисе это enum, скрипты ставят ИМЕНА). */
  function orientKeyOf(orientation) {
    if (typeof orientation === 'number') {
      return Object.keys(ORIENTATION_INDEX).find((k) => ORIENTATION_INDEX[k] === orientation) || 'front';
    }
    const s = str(orientation).toLowerCase();
    return ORIENTATION_QUAT[s] ? s : 'front';
  }

  const objects3d = {
    /** Ориентация панели: front (в XY, нормаль +Z), vertical, horizont. */
    PanelOrientation: { front: 0, vertical: 1, horizont: 2 },

    /**
     * Новая панель: прямоугольный контур (0,0)-(width,height), толщина 16 мм.
     * @returns обёртка панели (тот же объект, что у панели из файла)
     */
    NewPanel(width, height, orientation, owner) {
      const node = makePanel(num(width), num(height), orientKeyOf(orientation), null);
      addOwned(node, owner);
      return model.objectOf(node);
    },

    /**
     * Новый крепёж с отверстием по умолчанию (Ø3 × 1 мм, ось Z, глухое).
     * `owner` — объект-владелец (в Базисе — блок/панель); у нас — только
     * признак «создан в этой модели», положение ставит скрипт.
     */
    NewFastener(name, owner) {
      const node = {
        type: 'fastener',
        name: str(name),
        uid: ++uidSeq,
        pos: { x: 0, y: 0, z: 0 },
        quat: { x: 0, y: 0, z: 0, w: 1 },
        fast: { mat: str(name), art: '', drill: [defaultDrill()], owner: owner ? true : false },
        children: [],
      };
      addOwned(node, owner);
      return model.objectOf(node);
    },

    /**
     * Новый блок (структурный объект-контейнер).
     * @param {string} name — имя блока
     * @param {object} [owner] — объект-владелец (блок/панель/модель); если не указан — верхний уровень
     * @returns обёртка блока
     */
    NewBlock(name, owner) {
      const node = makeBlock(str(name));
      addOwned(node, owner);
      return model.objectOf(node);
    },

    /**
     * Структурные объекты Базиса (d.ts:11594-11622) — «Создание основных
     * структурных объектов.js»:
     *   * `NewAssembly(name, owner?)` — покупное изделие (сборка);
     *   * `NewDraftBlock(name, owner?)` — полуфабрикат;
     *   * `NewExtrusionBody(width, height, length, owner?)` — тело выдавливания;
     *   * `NewTrajectoryBody(owner?)` — тело по траектории.
     * Обёртка — общая (`otherNode`), геометрия считается по записям.
     */
    NewAssembly(name, owner) {
      const node = makeBlock(str(name));
      node.type = 'asm';
      addOwned(node, owner);
      return model.objectOf(node);
    },
    NewDraftBlock(name, owner) {
      const node = makeBlock(str(name));
      node.type = 'draftblock';
      addOwned(node, owner);
      return model.objectOf(node);
    },
    NewExtrusionBody(width, height, length, owner) {
      const node = {
        type: 'extrusion',
        name: '',
        uid: ++uidSeq,
        pos: { x: 0, y: 0, z: 0 },
        quat: { x: 0, y: 0, z: 0, w: 1 },
        body: { contour: { ccw: true, elems: rectElems(0, 0, num(width), num(height)) }, thick: num(length) },
        children: [],
      };
      addOwned(node, owner);
      return model.objectOf(node);
    },
    NewTrajectoryBody(owner) {
      const node = {
        type: 'trajbody',
        name: '',
        uid: ++uidSeq,
        pos: { x: 0, y: 0, z: 0 },
        quat: { x: 0, y: 0, z: 0, w: 1 },
        body: { prof: { ccw: true, elems: [] } },
        children: [],
      };
      addOwned(node, owner);
      return model.objectOf(node);
    },

    /** Удалить объект сцены (созданный скриптом). */
    DeleteObject(obj) {
      const node = model.nodeOfArg(obj);
      if (!node) return false;
      const i = created.indexOf(node);
      if (i >= 0) { created.splice(i, 1); return true; }
      const j = adopted.indexOf(node);
      if (j >= 0) { adopted.splice(j, 1); removeFromTree(node); return true; }
      return false;
    },

    /** Клонировать объект сцены (копия встаёт рядом). */
    CloneObject(obj) {
      const node = model.nodeOfArg(obj);
      if (!node) return null;
      const copy = JSON.parse(JSON.stringify(node));
      copy.uid = ++uidSeq;
      copy.children = [];
      created.push(copy);
      return model.objectOf(copy);
    },
  };

  /* ---------------- глобальные помощники Базиса ---------------- */

  /*
   * `AddFrontPanel/AddVertPanel/AddHorizPanel` — ГЛОБАЛЬНЫЕ функции Базиса
   * (в скриптах вызываются без namespace: «НОВ/obl в b3d.js»:88,
   * «Фасады_мастер.js»:258). Значения — по контуру в мировых координатах:
   *   AddFrontPanel(x1, y1, x2, y2, z)  — панель в плоскости XY;
   *   AddVertPanel(z1, y1, z2, y2, x)   — вертикальная, нормаль +X;
   *   AddHorizPanel(x1, z1, x2, z2, y)  — горизонтальная, нормаль −Y.
   * Контур панели локальный (0,0)-(w,h), положение — в мировых координатах.
   */
  const panelHelpers = {
    AddFrontPanel(x1, y1, x2, y2, z) {
      const node = makePanel(Math.abs(num(x2) - num(x1)), Math.abs(num(y2) - num(y1)), 'front',
        { x: Math.min(num(x1), num(x2)), y: Math.min(num(y1), num(y2)), z: num(z) });
      created.push(node);
      return model.objectOf(node);
    },
    AddVertPanel(z1, y1, z2, y2, x) {
      const node = makePanel(Math.abs(num(z2) - num(z1)), Math.abs(num(y2) - num(y1)), 'vertical',
        { x: num(x), y: Math.min(num(y1), num(y2)), z: Math.max(num(z1), num(z2)) });
      created.push(node);
      return model.objectOf(node);
    },
    AddHorizPanel(x1, z1, x2, z2, y) {
      const node = makePanel(Math.abs(num(x2) - num(x1)), Math.abs(num(z2) - num(z1)), 'horizont',
        { x: Math.min(num(x1), num(x2)), y: num(y), z: Math.min(num(z1), num(z2)) });
      created.push(node);
      return model.objectOf(node);
    },

    /**
     * `AddPanel(width, height)` — ГЛОБАЛЬНАЯ функция Базиса (в d.ts её нет):
     * создаёт панель во «временной области модели» (как `objects3d.NewPanel`
     * без владельца). Замер: «Выделение прямоугольных панелей с вырезами
     * внутри.js»:2 (`Temp = AddPanel(10, 10)`), «Панели по списку.js»:39.
     */
    AddPanel(width, height) {
      const node = makePanel(num(width), num(height), 'front', null);
      created.push(node);
      return model.objectOf(node);
    },

    /**
     * `AddExtrusion()` — ГЛОБАЛЬНАЯ функция Базиса (в d.ts её нет): тело
     * выдавливания во «временной области» — контур/толщину/материал скрипт
     * задаёт после создания. Замер: «Двери купе.js»:234,244,343
     * (`BotNap = AddExtrusion(); BotNap.MaterialName = …; BotNap.Contour.Load(File)`).
     */
    AddExtrusion() {
      const body = objects3d.NewExtrusionBody(0, 0, 0);
      body.Contour.Clear();   // сечение задаст скрипт (обычно Contour.Load из .frw)
      return body;
    },

    /**
     * `AddSymmetry(obj, point, axis)` — СВОБОДНЫЙ глобал Базиса (в d.ts его
     * нет; есть парный `objectTransformation.ReflectObject`, d.ts:11634):
     * зеркальная копия объекта относительно плоскости через точку `point`
     * с нормалью `axis` (знак нормали не важен: `AxisX` и `Axis_X` — одна
     * плоскость). Замер: «Шкаф кухонный нижний.js.js»:125
     * (`PravBok = AddSymmetry(LevBok, NewVector(Dl.Value/2,0,0), AxisX)`),
     * «Aventos HF.js»:540,562,698 (полки/рамки дверей).
     *
     * Реализовано для ПАНЕЛИ: узел неизменяем-инвариант «quat единичный»
     * сохраняется — отражение (det −1) раскладывается в собственное
     * вращение `R' = M·R·S` (M — зеркало плоскости, S — зеркало локальной
     * оси x панели, det −1): контур панели зеркалится в своей ЛСК
     * (x → −x, порядок обращается), позиция — через отражение мировой.
     * Кромки перенумеровываются под развёрнутый порядок, пазы — зеркалятся,
     * отверстия — зеркалятся по x (привязка `_part` к чужой фурнитуре
     * сбрасывается). Для прочих типов и панели с детьми-деталями —
     * честный отказ с фазой, как в заглушках движка.
     */
    AddSymmetry(obj, point, axis) {
      const node = model.nodeOfArg(obj);
      if (!node) {
        throw new Error('API «AddSymmetry» ещё не реализован (фаза Ф6): объект не найден');
      }
      if (node.type !== 'panel' || !node.panel || (node.children && node.children.length)) {
        throw new Error(`API «AddSymmetry» для объекта типа «${node.type || '?'}» ещё не реализован (фаза Ф6)`);
      }
      const nRaw = { x: num(axis && axis.x), y: num(axis && axis.y), z: num(axis && axis.z) };
      const nl = Math.hypot(nRaw.x, nRaw.y, nRaw.z);
      if (!(nl > 1e-12)) throw new Error('AddSymmetry: нулевой вектор оси зеркала');
      const n = { x: nRaw.x / nl, y: nRaw.y / nl, z: nRaw.z / nl };
      const P0 = { x: num(point && point.x), y: num(point && point.y), z: num(point && point.z) };
      const mirrorPt = (p) => {
        const d = (p.x - P0.x) * n.x + (p.y - P0.y) * n.y + (p.z - P0.z) * n.z;
        return { x: p.x - 2 * d * n.x, y: p.y - 2 * d * n.y, z: p.z - 2 * d * n.z };
      };
      // Мировая матрица зеркала M = I − 2nnᵀ; локальное S = diag(−1,1,1).
      const M = [[1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z],
                 [-2 * n.y * n.x, 1 - 2 * n.y * n.y, -2 * n.y * n.z],
                 [-2 * n.z * n.x, -2 * n.z * n.y, 1 - 2 * n.z * n.z]];
      const S = [[-1, 0, 0], [0, 1, 0], [0, 0, 1]];
      // Мировые рамки — через помощники модели (тот же sceneRoot, что у Ф1):
      // столбцы мировой матрицы = образы базисных векторов.
      const worldMat = (nd) => {
        const cx = model.nToGlobal(nd, { x: 1, y: 0, z: 0 });
        const cy = model.nToGlobal(nd, { x: 0, y: 1, z: 0 });
        const cz = model.nToGlobal(nd, { x: 0, z: 1 });
        return [[cx.x, cy.x, cz.x], [cx.y, cy.y, cz.y], [cx.z, cy.z, cz.z]];
      };
      const NOTFOUND = {};
      const findParent = (target) => {
        const walk = (cur, parent) => {
          if (cur === target) return parent;
          for (const c of cur.children || []) {
            const hit = walk(c, cur);
            if (hit !== NOTFOUND) return hit;
          }
          return NOTFOUND;
        };
        for (const r of [state().root, ...created]) {
          if (!r) continue;
          const hit = walk(r, null);
          if (hit !== NOTFOUND) return hit;
        }
        return null;
      };
      const parent = findParent(node);
      const Pw = model.toGlobal(node, { x: 0, y: 0, z: 0 });
      const Rw = worldMat(node);
      const Rw2 = matMul(M, matMul(Rw, S));
      const Pw2 = mirrorPt(Pw);
      let parentMat = null, parentPos = null;
      if (parent) {
        parentMat = worldMat(parent);
        parentPos = model.toGlobal(parent, { x: 0, y: 0, z: 0 });
      }
      const copy = JSON.parse(JSON.stringify(node));
      copy.uid = ++uidSeq;
      copy.children = [];
      const p = copy.panel;
      const nElems = (node.panel.contour && node.panel.contour.elems || []).length;
      p.contour = mirrorContour(node.panel.contour);
      for (const cut of p.cuts || []) {
        if (cut.prof) cut.prof = mirrorContour(cut.prof);
        if (cut.traj) cut.traj = mirrorContour(cut.traj);
      }
      for (const h of p.holes || []) {
        h.x = -num(h.x); h.dx = -num(h.dx);
        delete h._part;
      }
      for (const b of p.butts || []) {
        if (num(b.elem) >= 0 && b.elem < nElems) b.elem = nElems - 1 - b.elem;
      }
      if (parentMat) {
        const rel = matVec(matT(parentMat), { x: Pw2.x - parentPos.x, y: Pw2.y - parentPos.y, z: Pw2.z - parentPos.z });
        copy.pos = { x: rel.x, y: rel.y, z: rel.z };
        copy.quat = matToQuat(matMul(matT(parentMat), Rw2));
      } else {
        copy.pos = Pw2;
        copy.quat = matToQuat(Rw2);
      }
      if (parent) {
        parent.children.push(copy);
        adopted.push(copy);   // уже в дереве — DeleteNewObjects должен его убрать
      } else {
        created.push(copy);   // подхватит adoptCreated в конце прогона
      }
      return model.objectOf(copy);
    },

    /**
     * `DeleteNewObjects()` — ГЛОБАЛЬНАЯ функция Базиса (в d.ts её нет):
     * удаляет объекты, созданные скриптом (панели, крепёж, блоки), чтобы
     * пересчитать сцену с нуля. Панели исходной модели не трогает.
     * Замер: «Полки.js»:33, «Труба.js»:92, «Установка ножек.js»:62.
     */
    DeleteNewObjects() {
      const removed = created.length + adopted.length;
      for (const node of adopted) removeFromTree(node);
      created.length = 0;
      adopted.length = 0;
      return removed;
    },
  };

  /* ---------------- modelIOOperations ---------------- */

  const modelIOOperations = {
    SaveModelToFile(path) {
      try {
        const st = state();
        const template = host.modelTemplate ? host.modelTemplate() : null;
        const modelTree = { root: sceneTree(), file: st.file || '', article: st.article || null };
        // Превью изделия: движок рендерера не имеет — кадр отдаёт вьювер
        // (window.__modelPreviewPng собирает по дереву скрипта временную сцену).
        let thumb = null;
        try {
          if (typeof window !== 'undefined' && window.__modelPreviewPng) {
            thumb = window.__modelPreviewPng(modelTree) || null;
          }
        } catch (e) { /* без превью файл всё равно годен */ }
        // Всегда через saveB3dBytes: при dirty он пишет НАТИВНЫЙ документ
        // (writeNativeB3d, контракт InsightBazis) — и с шаблоном, и без.
        // Раньше без шаблона (пустая модель + скрипт) уходили в writeModelB3d
        // (seed-схема): формы только из библиотеки доноров («сверления только
        // 5x13»), старая сигнатура пазов — «пазы не на местах».
        const res = saveB3dBytes(modelTree, {
          template,
          dirty: true,
          name: fileName(),
          journal: host.historyJournal ? host.historyJournal() : null,
          thumb,
        });
        if (host.writeFileBytes) {
          host.writeFileBytes(path, res.bytes);
        }
        return true;
      } catch (e) {
        if (host.warn) host.warn('SaveModelToFile: ' + e.message);
        return false;
      }
    },

    /**
     * Загрузить содержимое модели из файла в текущую модель (Ф7).
     *
     * Файл берётся из ВИРТУАЛЬНОЙ ФС (его мог положить скрипт или он лежит
     * там после подключения папки), читается СИНХРОННЫМ распаковщиком
     * (`readB3dSync` — движок синхронный, браузерный DecompressionStream
     * асинхронен) и отдаётся хосту: он подменяет сцену вьювера, движок
     * переключается на новое дерево (см. `runtime.js` → `host.loadModel`).
     *
     * Ошибка (нет файла, мусор, не .b3d) ⇒ `false` и запись в журнал —
     * НЕ исключение (так проверяет боевой скрипт «Фасады_сохранить.js»:98).
     */
    /**
     * `ExportModelMeshFormat(obj, filename, textureFolderName)` — экспорт
     * объекта в полигональный формат (d.ts:11527). Реализован для
     * ПРЯМОУГОЛЬНОЙ панели (габаритный бокс 0…thickness по контуру, в мировых
     * координатах) — боевой пример «Сторонние форматы.js» экспортирует именно
     * `NewPanel(1000,1000)` и тут же импортирует обратно. Вырезы/пазы в бокс
     * не переносятся (предупреждаем); прочая геометрия — честный `false`.
     */
    ExportModelMeshFormat(obj, filename) {
      const node = model.nodeOfArg(obj);
      const warn = (m) => { if (host.warn) host.warn('ExportModelMeshFormat: ' + m); };
      if (!node || node.type !== 'panel' || !node.panel) { warn('поддерживается только панель'); return false; }
      const elems = (node.panel.contour && node.panel.contour.elems) || [];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, rect = elems.length > 0;
      const corners = new Set();
      for (const e of elems) {
        if (!e || e.t !== 'line' || !e.p1 || !e.p2) { rect = false; break; }
        for (const p of [e.p1, e.p2]) {
          x0 = Math.min(x0, num(p.x)); x1 = Math.max(x1, num(p.x));
          y0 = Math.min(y0, num(p.y)); y1 = Math.max(y1, num(p.y));
          corners.add(`${num(p.x)},${num(p.y)}`);
        }
      }
      if (!rect || corners.size !== 4 || !(x1 > x0) || !(y1 > y0)) {
        warn('поддерживается только прямоугольная панель');
        return false;
      }
      if ((node.panel.cuts && node.panel.cuts.length) || (node.panel.holes && node.panel.holes.length)) {
        if (host.log) host.log('ExportModelMeshFormat: вырезы/отверстия панели не переносятся (экспорт по габариту)');
      }
      const T = num(node.panel.thickness) > 0 ? num(node.panel.thickness) : 16;
      const A = { x: x0, y: y0, z: 0 }, B = { x: x1, y: y0, z: 0 }, C = { x: x1, y: y1, z: 0 }, D = { x: x0, y: y1, z: 0 };
      const E = { ...A, z: T }, F = { ...B, z: T }, G = { ...C, z: T }, H = { ...D, z: T };
      const faces = [
        E, F, G, E, G, H,        // верх +Z
        A, C, B, A, D, C,        // низ −Z
        A, F, B, A, E, F,        // передняя грань y0 −Y
        D, H, G, D, G, C,        // задняя грань y1 +Y
        A, E, D, D, E, H,        // левая грань x0 −X
        B, C, G, B, G, F,        // правая грань x1 +X
      ];
      const tris = new Float32Array(faces.length * 3);
      const norms = new Float32Array(faces.length * 3);
      for (let t = 0; t < faces.length; t += 3) {
        const p = faces.slice(t, t + 3).map((q) => model.toGlobal(node, q));
        const ux = p[1].x - p[0].x, uy = p[1].y - p[0].y, uz = p[1].z - p[0].z;
        const vx = p[2].x - p[0].x, vy = p[2].y - p[0].y, vz = p[2].z - p[0].z;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        for (let i = 0; i < 3; i++) {
          tris[(t + i) * 3] = p[i].x; tris[(t + i) * 3 + 1] = p[i].y; tris[(t + i) * 3 + 2] = p[i].z;
          norms[(t + i) * 3] = nx / l; norms[(t + i) * 3 + 1] = ny / l; norms[(t + i) * 3 + 2] = nz / l;
        }
      }
      const text = objFromMesh(tris, norms);
      try {
        if (host.writeTextFile) host.writeTextFile(filename, text);
        else if (host.writeFileBytes) host.writeFileBytes(filename, new TextEncoder().encode(text));
        else { warn('хост не умеет писать файлы'); return false; }
      } catch (e) { warn(String(e && e.message)); return false; }
      return true;
    },

    /**
     * `ImportModelMeshFormat(filename, owner?, scale?)` — импорт меша
     * (d.ts:11529, возвращает TFurnAsm). Читает Wavefront OBJ из виртуальной
     * ФС (относительный путь — от папки скрипта, как `LoadModelFromFile`) и
     * создаёт сборку `asm` с единственным importmesh-ребёнком (трисы/нормали
     * как у TriData, src/b3d/tridata.js) — меш живёт в модели, рендерится
     * (`build.js`) и сохраняется в .b3d (энкодер TriData в native-doc).
     * Нет файла / нет граней ⇒ warn + `undefined` (скрипт проверяет возврат).
     */
    ImportModelMeshFormat(filename, owner, scale) {
      const p = normalizePath(filename);
      let bytes = null;
      try {
        bytes = host.readFileBytes ? host.readFileBytes(p) : null;
      } catch (e) {
        if (host.warn) host.warn('ImportModelMeshFormat: файла нет — ' + (e && e.message));
        return undefined;
      }
      if (!bytes || !bytes.length) {
        if (host.warn) host.warn('ImportModelMeshFormat: файла нет — ' + p);
        return undefined;
      }
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch (e) { text = new TextDecoder('windows-1251').decode(bytes); }
      const mesh = parseObj(text, scale === undefined ? 1 : scale);
      if (!mesh) {
        if (host.warn) host.warn('ImportModelMeshFormat: в «' + p + '» нет граней (не OBJ?)');
        return undefined;
      }
      const base = String(filename).replace(/\\/g, '/').split('/').pop().replace(/\.[^.]*$/, '');
      const ext = triExtent(mesh.tris);
      const meshNode = {
        type: 'importmesh',
        name: mesh.name || base,
        uid: ++uidSeq,
        pos: { x: 0, y: 0, z: 0 },
        quat: { x: 0, y: 0, z: 0, w: 1 },
        body: { tris: mesh.tris, norms: mesh.norms, nTri: mesh.nTri },
        gmin: ext ? ext.gmin : undefined,
        gsize: ext ? ext.gsize : undefined,
        children: [],
      };
      const asmNode = {
        type: 'asm',
        name: base,
        uid: ++uidSeq,
        pos: { x: 0, y: 0, z: 0 },
        quat: { x: 0, y: 0, z: 0, w: 1 },
        children: [meshNode],
      };
      addOwned(asmNode, owner);
      return model.objectOf(asmNode);
    },

    LoadModelFromFile(path) {
      const p = normalizePath(path);
      let bytes = null;
      try {
        bytes = host.readFileBytes ? host.readFileBytes(p) : null;
      } catch (e) {
        if (host.warn) host.warn('LoadModelFromFile: файла нет — ' + (e && e.message));
        return false;
      }
      if (!bytes || !bytes.length) {
        if (host.warn) host.warn('LoadModelFromFile: файла нет — ' + p);
        return false;
      }
      try {
        const b3d = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        const { model } = readB3dSync(b3d);
        if (!model || !model.root) {
          if (host.warn) host.warn('LoadModelFromFile: в файле нет модели — ' + p);
          return false;
        }
        if (!host.loadModel) {
          if (host.warn) host.warn('LoadModelFromFile: хост не умеет загружать модель');
          return false;
        }
        // Байты .b3d — третьим аргументом: хост ставит их шаблоном сохранения
        // (b3dBuf), иначе SaveModelToFile патчит чужой/пустой шаблон.
        host.loadModel(model, p, b3d);
        return true;
      } catch (e) {
        if (host.warn) host.warn('LoadModelFromFile: ' + (e && e.message));
        return false;
      }
    },
  };

  /* ---------------- historyOperations ---------------- */

  const historyOperations = {
    RegisterObjectChanging(obj) {
      const node = model.nodeOfArg(obj);
      if (!node) return false;
      history.push({ node, snap: snapshotNode(node) });
      return true;
    },
    CommitCurrentChanges(desc) {
      history.length = 0;
      return true;
    },
    RevertCurrentChanges() {
      for (const h of history) {
        restoreNode(h.node, h.snap);
      }
      history.length = 0;
      return true;
    },
    ClearHistory() {
      history.length = 0;
      return true;
    },
  };

  /* ---------------- panelOperations ---------------- */

  // Активные материалы (d.ts:11507-11521): скрипт задаёт материал кромки,
  // потом наносит её на панели через `panelOperations.AddButt` без материала.
  let activeMaterial = { name: '', article: '', thickness: 16, width: 0 };  // { name, article, thickness }
  let activeButt = null;          // { name, thickness, width, isTape, sign, … }

  const panelOperations = {
    faceType: { front: 'front', back: 'back' },
    textureOrientation: { none: 'none', vertical: 'vertical', horizontal: 'horizontal', custom: 'custom' },
    /**
     * Тип паза. Значения — ЧИСЛОВЫЕ, как `cut.CutType` в Базис:
     *   * 2 — extrusion (выемка): именно это значение Базис пишет в u8-поле
     *     записи паза у пазов, созданных `panelOperations.cutType.extrusion`
     *     («Фасады_мастер.js»:320). Замер по корпусу: у 351 паза с
     *     матрицей размещения u8 = 2 либо поля нет вовсе, значения 1 нет
     *     ни одного; в XML-выгрузке тоже только `cut type="0|2"`
     *     (§cuts, «Служебные blob'ы записи операции»).
     *   * 0 — freeForm (паз по произвольному контуру): «Lite_Check»:12121
     *     сравнивает `cut.CutType === panelOperations.cutType.freeForm`, а
     *     «DXF_to_CNC.js»:783 по `Number(cut.CutType) === 2` относит паз
     *     к «viborka» (сечение — готовый контур).
     */
    cutType: { extrusion: 2, freeForm: 0 },

    AddCut(panel, cutType, name, sign) {
      const node = model.nodeOfArg(panel);
      if (!node || !node.panel) return null;
      const cut = {
        name: str(name),
        sign: str(sign),
        type: num(cutType),
        thick: 0,
        w: 0, d: 0, ang: 0, r: 0, off: 0, off2: 0,
        pname: '', psign: '', signformula: '', frag: '',
        front: 0, ptype: 0,
        prof: { ccw: true, elems: [] },
        traj: { ccw: true, elems: [] },
      };
      node.panel.cuts.push(cut);
      return cutObject(cut);
    },

    /**
     * Добавить облицовку пласти на панель:
     * `AddPlastic(panel, frontSide?, materialData?)` (d.ts:11703).
     * Материал может быть ОБЪЕКТОМ `materialData.CreateMaterialData(…)`
     * (боевой пример «Добавление облицовки пласти на панель.js»:4-7) или
     * строкой — тогда берём её как есть.
     */
    AddPlastic(panel, isFront, material) {
      const node = model.nodeOfArg(panel);
      if (!node || !node.panel) return null;
      let mat = '';
      if (material && typeof material === 'object') {
        const { name: n, art } = splitMaterialName(str(material.name));
        mat = art ? `${n}\r${art}` : n;
      } else {
        mat = str(material);
      }
      const pl = { mat, front: isFront ? 1 : 0 };
      node.panel.plastics.push(pl);
      return plasticObject(pl);
    },

    /**
     * Добавить облицовку кромки на элемент контура панели:
     * `AddButt(panel, elemIndex, materialData?)` (d.ts:11699).
     * Без материала берётся АКТИВНЫЙ материал кромки (`materialData`), иначе —
     * материал самой панели (как в Базисе: кромка без профиля).
     */
    AddButt(panel, elemIndex, materialData) {
      const node = model.nodeOfArg(panel);
      if (!node || !node.panel) return null;
      if (!Array.isArray(node.panel.butts)) node.panel.butts = [];
      const md = materialData || activeButt;
      const b = {
        mat: str(md && md.name !== undefined ? md.name : (md ? md : node.panel.mat)),
        sign: str(md && md.sign),
        thick: num(md && md.thickness),
        width: md && md.width !== undefined ? num(md.width) : -1,
        elem: num(elemIndex, -1),
        over: num(md && md.overhung),
        allow: num(md && md.allowance),
        clip: !!(md && md.doClipPanel),
        cutIndex: -1,
      };
      node.panel.butts.push(b);
      return buttObject(b);
    },

    AddEdgeBand(panel, elemIndex, material, side, thickness, allowance, overhung, clipPanel) {
      const node = model.nodeOfArg(panel);
      if (!node || !node.panel) return null;
      const butt = {
        elem: num(elemIndex),
        mat: str(material),
        sign: str(side),
        thick: num(thickness),
        width: 0,
        allow: num(allowance),
        over: num(overhung),
        clip: !!clipPanel,
      };
      node.panel.butts.push(butt);
      return buttObject(butt);
    },
  };

  /* ---------------- materialData ---------------- */

  const materialData = {
    SetupObjectMaterial(obj, name, article) {
      const node = model.nodeOfArg(obj);
      if (!node) return false;
      if (node.type === 'panel' && node.panel) {
        const p = node.panel;
        let n, art;
        if (name && typeof name === 'object') {
          // Объект от CreateMaterialData: { name, article, thickness }
          n = str(name.name);
          art = str(name.article);
        } else {
          // Строка — полное имя или только наименование
          const full = str(name);
          const parts = splitMaterialName(full);
          n = parts.name;
          art = str(article) || parts.art;
        }
        p.mat = n;
        p.matArt = art;
        if (!art) p.matArt = '';
        return true;
      }
      if (node.type === 'fastener' && node.fast) {
        node.fast.mat = str(name);
        node.fast.art = str(article);
        return true;
      }
      return false;
    },

    // Создать объект материала из полного имени «Имя\rАртикул» и толщины.
    // Боевой вызов: «Excel_to_Bazis.js»:319-320 —
    //   materialData.SetupObjectMaterial(p, materialData.CreateMaterialData(full_i, it.t))
    CreateMaterialData(fullName, thickness, width) {
      const full = str(fullName);
      const { name: n, art } = splitMaterialName(full);
      const thk = num(thickness);
      const w = num(width);
      // Поля объекта материала — СТРОЧНЫЕ (d.ts:10880-10888: `name`, `thickness`,
      // `width`), но боевые скрипты и приёмка Ф6 читают и ВЕРХНИЙ регистр
      // (`mat.Name`, `mat.Thickness`) ⇒ отдаём оба набора имён.
      return {
        name: n, article: art, thickness: thk, width: w,
        Name: n, Article: art, Thickness: thk, Width: w,
      };
    },

    /**
     * Создать параметры материала КРОМКИ (d.ts:11503):
     * `CreateButtMaterialData(name, thickness, width, isTape, sign, overhung,
     *  clipPanel, allowance)`.
     * Боевой вызов: «Excel_to_Bazis.js»:340-344 — материал кромки уходит в
     * `panelOperations.AddButt(p, ei, bData)`.
     */
    CreateButtMaterialData(name, thickness, width, isTape, sign, overhung, clipPanel, allowance) {
      const n = str(name);
      const thk = num(thickness);
      const w = num(width);
      const sg = str(sign);
      const ov = num(overhung);
      const al = num(allowance);
      const tape = !!isTape;
      const clip = !!clipPanel;
      // Поля — строчные (d.ts:10812-10835); верхний регистр — для совместимости
      // с чтением вида `md.Name` (как у `panel.Material.Name`).
      return {
        name: n, thickness: thk, width: w, isTape: tape, sign: sg,
        overhung: ov, doClipPanel: clip, allowance: al,
        cutName: '', edging: '',
        Name: n, Thickness: thk, Width: w, Sign: sg,
      };
    },

    /** Задать активный материал детали (d.ts:11520). */
    SetupActiveMaterial(materialName, thickness, width) {
      const full = str(materialName);
      const { name: n, art } = splitMaterialName(full);
      activeMaterial = { name: n, article: art, thickness: num(thickness), width: num(width) };
      return activeMaterial;
    },

    /** Задать активный материал кромки (d.ts:11519). */
    SetupActiveButtMaterial(name, thickness, width, isTape, sign, overhung, clipPanel, allowance) {
      activeButt = {
        name: str(name),
        thickness: num(thickness),
        width: num(width),
        isTape: !!isTape,
        sign: str(sign),
        overhung: num(overhung),
        doClipPanel: !!clipPanel,
        allowance: num(allowance),
        cutName: '',
        edging: '',
      };
      return activeButt;
    },

    /** Выбрать активный материал детали (в браузере — без диалога). */
    ChooseActiveFurnMaterial() {
      if (host.log) host.log('ChooseActiveFurnMaterial — выбор материала недоступен, оставлен активный');
      return activeMaterial;
    },

    /** Выбрать активный материал кромки (в браузере — без диалога). */
    ChooseActiveButtMaterial() {
      if (host.log) host.log('ChooseActiveButtMaterial — выбор материала кромки недоступен, оставлен активный');
      return activeButt;
    },

    /** Активный материал детали. */
    GetActiveMaterial() {
      return activeMaterial;
    },

    /** Активный материал кромки. */
    GetActiveButtMaterial() {
      return activeButt || {
        name: '', thickness: 0, width: 0, isTape: false, sign: '',
        overhung: 0, doClipPanel: false, allowance: 0, cutName: '', edging: '',
      };
    },

    ChooseActiveFurnMaterial(material) {
      return { name: str(material), art: '' };
    },

    // Форматирование имени материала для отображения: «Имя (Артикул Код)»
    FormatMaterialName(full) {
      const parts = splitMaterialName(full);
      return parts.art ? `${parts.name} (Артикул ${parts.art})` : parts.name;
    },

    // Разбор полного имени материала — СВОБОДНЫЕ глобалы Базиса
    // (`ExtractMatName`/`ExtractMatCode`): Lite_Check:16961,16968,
    // «Изменение параметров материала.js»:23. Правило — то же, что у
    // `materialData.ExtractMaterialName/Code` («Наименование\rАртикул»).
    ExtractMaterialName(full) {
      const parts = splitMaterialName(full);
      return parts.name;
    },
    ExtractMaterialCode(full) {
      const parts = splitMaterialName(full);
      return parts.art;
    },

    // Алиасы для совместимости (глобалы Базиса — без "Material")
    ExtractMatName(full) {
      return this.ExtractMaterialName(full);
    },
    ExtractMatCode(full) {
      return this.ExtractMaterialCode(full);
    },
  };

  /* ---------------- fastenerOperations ---------------- */

  /** `MountFurniture(info, params)` — узел крепежа + отверстия по паспорту info. */
  function mountFurniture(info, params = {}) {
    const mi = normalizeMountInfo(info);
    const p = params && typeof params === 'object' ? params : {};
    const pos = p.position && typeof p.position === 'object'
      ? { x: num(p.position.x), y: num(p.position.y), z: num(p.position.z) }
      : { x: num(p.x), y: num(p.y), z: num(p.z) };
    const node = {
      type: 'fastener',
      name: mountName(mi),
      uid: ++uidSeq,
      pos,
      quat: mountQuat(p.rotationAngle || p.angle),
      fast: {
        mat: mountName(mi),
        art: (mi && (mi.article || mi.key)) || '',
        info: mi,
        params: p,
        drill: mountDrills(mi, p),
        owner: true,
      },
      children: [],
    };
    // Форм сверления нет — присадки нет (без «дыры-заглушки» Ø3×1, как в UI).
    if (!node.fast.drill.length && host.warn) host.warn(`MountFurniture: у «${mountName(mi)}» нет форм сверления — присадка не выполнена`);
    created.push(node);
    // Панели могут быть уже в модели (Mount(panel1,panel2,...)) — сверлим их
    // вместе с созданным крепежом тем же движком, что и при загрузке .b3d.
    const panels = [p.panel1, p.panel2]
      .map((x) => (x ? model.nodeOfArg(x) : null))
      .filter((n) => n && n.type === 'panel');
    try { if (panels.length) drillCreated([node, ...panels]); } catch (e) { /* сверление не роняет монтаж */ }
    return model.objectOf(node);
  }

  /**
   * Схема крепежа на стык: `planScheme` → `layoutScheme` → несколько узлов.
   * Если стык не найден — один монтаж в `params.position` (лучше явная
   * установка, чем молчаливое отсутствие).
   */
  function mountScheme(info, params = {}) {
    const mi = normalizeMountInfo(info);
    const p = params && typeof params === 'object' ? params : {};
    const n1 = p.panel1 ? model.nodeOfArg(p.panel1) : null;
    const n2 = p.panel2 ? model.nodeOfArg(p.panel2) : null;
    const root = state().root;
    const panels = root ? panelsOfModel(root, worldFrame) : [];
    const id1 = n1 && n1.uid != null ? String(n1.uid) : null;
    const id2 = n2 && n2.uid != null ? String(n2.uid) : null;
    const joint = panels.length ? findJoints(panels, { maxJoints: 200 }).find(j =>
      (id1 && id2) ? (j.panels[0] === id1 && j.panels[1] === id2) || (j.panels[0] === id2 && j.panels[1] === id1)
        : (id1 && j.panels.includes(id1)) || (id2 && j.panels.includes(id2))) : null;
    if (!joint) {
      if (p.position) return mountFurniture(info, p);
      return null;
    }
    const plan = planScheme(info, joint);
    const positions = layoutScheme(plan, joint);
    if (!positions.length) {
      // Схема неприменима/пустая таблица — монтаж в явной точке, если она есть.
      return p.position ? mountFurniture(info, p) : null;
    }
    // G5: CheckIntersection — отбрасываем точки, попавшие в соседнюю деталь
    // или дублирующие уже стоящий крепёж. Полного булеана не делаем.
    const checks = plan.checkIntersection
      ? checkPlacement(positions, joint, panels, { radius: bodyRadius(info), minGap: 1 })
      : { ok: true, conflicts: [], excluded: 0 };
    const bad = new Set(checks.conflicts.map(c => c.index));
    const safe = positions.map((pos, i) => ({ pos, i })).filter(x => !bad.has(x.i));
    if (!safe.length) return null;
    const out = [];
    const raws = [];
    for (const { pos } of safe) {
      const node = mountFurniture(info, { ...p, position: pos.point });
      const raw = node && model && model.nodeOfArg ? model.nodeOfArg(node) : null;
      if (raw && raw.fast) {
        raw.fast.placement = { excluded: checks.excluded, conflicts: checks.conflicts, notes: conflictNotes(checks.conflicts) };
      }
      if (raw) raws.push(raw);
      out.push(node);
    }
    // Крепёж одного стыка — СХЕМА: группируем в блок (как в .b3d), чтобы
    // вьюер видел её как единое целое и размечал линейность при установке
    // (markSchemes в adoptCreated). Блок прилипает к началу стыка.
    if (raws.length > 1) {
      const host = raws[0];
      const parentPos = host.pos || { x: 0, y: 0, z: 0 };
      const block = {
        type: 'block',
        name: mi && mi.name ? mi.name : (info && info.name) || 'Схема крепежа',
        uid: ++uidSeq,
        pos: { ...parentPos },
        quat: { x: 0, y: 0, z: 0, w: 1 },
        children: [],
        visible: true,
      };
      // children в ЛСК блока: позиции относительно его pos
      for (const r of raws) {
        r.pos = { x: (r.pos?.x || 0) - parentPos.x, y: (r.pos?.y || 0) - parentPos.y, z: (r.pos?.z || 0) - parentPos.z };
        block.children.push(r);
      }
      created.length = created.filter(c => !raws.includes(c));
      created.push(block);
    }
    return out[0] || null;
  }

  /**
   * `ReplaceFurniture(uid, info, params?)` — заменить позицию на узле,
   * сохранив pos/quat; старые отверстия по `fast` снимаются, новые строятся
   * по паспорту info. Скрипт целиком и так одна запись истории.
   */
  function replaceFurniture(uid, info, params = {}) {
    const mi = normalizeMountInfo(info);
    if (!mi) return null;
    const root = state().root;
    let node = (model && model.nodeOfArg ? model.nodeOfArg(uid) : null) || findNodeByUid(root, uid);
    if (!node) {
      for (const c of created) { node = findNodeByUid(c, uid); if (node) break; }
    }
    if (!node || node.type !== 'fastener') return null;
    const sel = {
      fastenerName: mountName(mi),
      fastenerId: mi.key || mi.article || '',
      schemeName: params.schemeName || '',
      params: params && typeof params === 'object' ? params : {},
      info: mi,
      groupName: mi.group || mi.groupName || '',
    };
    applyFurnitureReplacement(root, node, sel);
    return model.objectOf(node);
  }

  const fastenerOperations = {
    MountFurniture: (info, params = {}) => {
      const mi = normalizeMountInfo(info);
      const role = mi && (mi.role || (mi.mount && mi.mount.fastType));
      if (role === 'scheme') return mountScheme(mi, params);
      return mountFurniture(mi, params);
    },
    MountScheme: mountScheme,
    ReplaceFurniture: replaceFurniture,
    basePlaneMount: Object.freeze({
      down: 0, inside: 1, invisible: 2, outside: 3, up: 4, visible: 5,
    }),
    datumMode: Object.freeze({
      box: 0, face: 1, faceButt: 2, faceEdge: 3, faceFace: 4, joint: 5, parallelFaces: 6,
    }),
  };

  return {
    objects3d,
    panelOperations,
    fastenerOperations,
    modelIOOperations,
    historyOperations,
    materialData,
    panelHelpers,
    sceneTree,
    sceneBytes,
    adoptCreated,
    reset() {
      created.length = 0;
      adopted.length = 0;
      history.length = 0;
    },
  };
}