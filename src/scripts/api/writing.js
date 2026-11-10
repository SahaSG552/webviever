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
import { readB3dSync } from '../../b3d/readb3d.js';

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
  const created = [];            // объекты, созданные скриптом
  let uidSeq = 900000;          // uid новых объектов (не пересекаются с базовыми)
  const history = [];           // незакоммиченные изменения: [{node, snap}]

  const state = () => getState() || {};

  /* ---------------- сцена ---------------- */

  function findModelBranch(node) {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'model') return node;
    for (const c of node.children || []) {
      const hit = findModelBranch(c);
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

  function sceneBytes() {
    const st = state();
    const res = writeModelB3d(
      { root: sceneTree(), file: st.file || '', article: st.article || null },
      { header: { name: fileName() } },
    );
    return { bytes: res.bytes, panelCount: res.panelCount, fastenerCount: res.fastenerCount, forms: res.forms };
  }

  /* ---------------- objects3d ---------------- */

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
    return {
      type: 'panel',
      name: '',
      uid: ++uidSeq,
      pos: pos ? { x: num(pos.x), y: num(pos.y), z: num(pos.z) } : { x: 0, y: 0, z: 0 },
      quat: Object.assign({}, ORIENTATION_QUAT[key] || ORIENTATION_QUAT.front),
      panel: {
        thickness: DEFAULT_THICKNESS,
        contour: { ccw: true, elems: rectElems(0, 0, w, h) },
        cuts: [],
        butts: [],
        holes: [],
        plastics: [],
        mat: '',
        matArt: '',
        front: 2,
        tex: 0,
        lowZ: 0,
        highZ: DEFAULT_THICKNESS,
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
      if (owner) {
        const ownerNode = model.nodeOfArg(owner);
        if (ownerNode && ownerNode.children) {
          ownerNode.children.push(node);
        }
      } else {
        created.push(node);
      }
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
      if (owner) {
        const ownerNode = model.nodeOfArg(owner);
        if (ownerNode && ownerNode.children) {
          ownerNode.children.push(node);
        }
      } else {
        created.push(node);
      }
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
      if (owner) {
        const ownerNode = model.nodeOfArg(owner);
        if (ownerNode && ownerNode.children) {
          ownerNode.children.push(node);
        }
      } else {
        created.push(node);
      }
      return model.objectOf(node);
    },

    /** Удалить объект сцены (созданный скриптом). */
    DeleteObject(obj) {
      const node = model.nodeOfArg(obj);
      if (!node) return false;
      const i = created.indexOf(node);
      if (i < 0) return false;
      created.splice(i, 1);
      return true;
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
  };

  /* ---------------- modelIOOperations ---------------- */

  const modelIOOperations = {
    SaveModelToFile(path) {
      try {
        const st = state();
        const res = writeModelB3d(
          { root: sceneTree(), file: st.file || '', article: st.article || null },
          { header: { name: fileName() } },
        );
        if (host.writeFileBytes) {
          host.writeFileBytes(path, res.bytes);
        }
        return true;
      } catch (e) {
        if (host.warn) host.warn('SaveModelToFile: ' + e.message);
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

  const panelOperations = {
    faceType: { front: 'front', back: 'back' },
    textureOrientation: { none: 'none', vertical: 'vertical', horizontal: 'horizontal', custom: 'custom' },
    cutType: { freeForm: 1, extrusion: 2 },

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

    AddPlastic(panel, isFront, material) {
      const node = model.nodeOfArg(panel);
      if (!node || !node.panel) return null;
      const pl = { mat: str(material), front: isFront ? 1 : 0 };
      node.panel.plastics.push(pl);
      return plasticObject(pl);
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
    CreateMaterialData(fullName, thickness) {
      const full = str(fullName);
      const { name: n, art } = splitMaterialName(full);
      return { name: n, article: art, thickness: num(thickness) };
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

  return {
    objects3d,
    panelOperations,
    modelIOOperations,
    historyOperations,
    materialData,
    panelHelpers,
    sceneTree,
    sceneBytes,
    reset() {
      created.length = 0;
      history.length = 0;
    },
  };
}