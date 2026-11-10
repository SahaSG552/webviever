// src/scripts/api/drilling.js — мост движка сверления в API Базиса (фаза Ф2)
//
// Что это: `NewHoleDrilling()` из Базиса (`fastenerOperations.NewHoleDrilling`,
// bazis-api.d.ts :11305 и свободный глобал :11305-й же namespace) — объект,
// который по фурнитуре модели считает отверстия в панелях. Во вьювере отверстия
// **уже посчитаны** движком `src/b3d/adapter.js → drillHoles` (полнота по
// корпусу 100 %, AGENTS §5.5/§5.1.2), поэтому Ф2 — это НЕ новый солвер, а
// мост: тот же результат в форме `THoleDrilling`.
//
// РЕШЕНИЯ, зафиксированные замером, а не догадками:
//
// * **Не пересчитывать.** `DrillHoles()` ничего не считает — он перестраивает
//   индексы и сбрасывает кэш обёрток. Дублировать движок сверления Means два
//   источника истины, которые разойдутся при первой правке правил (§5.3/§5.3.1/
//   §5.3.2 — каждый шаг стоил корпусного замера).
// * **Позиция и направление просверлённого отверстия — МИРОВЫЕ.** Доказано
//   четырежды: экспортёр Базиса (`export_model_xml.js → serHoles`) для
//   `src="engine"` делает `pos = p.ToObject(h.Position)` (а для собственных
//   отверстий читает `h2.Position` как есть); `Скрипты/Sudden/AGENTS.md:73`
//   дословно: «`TDrilledHole.Position/Direction` — уже глобальные»; потребитель
//   (`DXF_to_CNC.js:1851-1852`, `:1284-1285`) трансформирует `ToObject`; и
//   `appendFastenerWorldHoles` (`:4000-4007`) для `owner.Holes` зовёт
//   `owner.ToGlobal(start)` — то есть там координаты ЛОКАЛЬНЫЕ. Значит запись
//   панели (у вьювера она локальная, `adapter.js → mkHole`) при выдаче через
//   HoleDrilling обязана быть переведена в мир, а `panel.Holes` — остаться
//   локальной (Ф1 так и делает).
// * **`DrillMode` — число** (0 auto / 1 through / 2 blind). Эталонный
//   `model.xml` несёт `mode="0|1|2"` (замер по корпусу: только такие значения),
//   экспортёр пишет `A('mode', '' + h.DrillMode)`. Потребители защищают обе
//   формы: `DXF_to_CNC.js:1291-1293` (`Number(h.DrillMode) === 0 || === 1`
//   ИЛИ `h.DrillMode === hm.through`), `CleanModelForProduction20.js:200-201`
//   (`dm === HM.through || dm === HM.auto || dm === 0 || dm === 1`). При этом
//   сам `fastenerOperations.holeDrillMode` — СТРОКИ по API-описанию (:11326),
//   поэтому строковую форму принимает СЕТТЕР, а отдаёт мост число.
// * **Отбор отверстий тела:** всё, что не «своё» отверстие фурнитуры
//   (`src="furn"` — у вьювера их и нет, `adapter.js → mkHole` пишет
//   `src: 'engine'`). Запись без `src` включаем: так пишет 2D-редактор
//   (`src/sketch/opassign.js`), и иначе присадка, нарисованная в чертеже,
//   пропала бы из DXF-выгрузки.
// * **`FindBodyInfo` — стабильный и по UID.** `objectOf` кэширует узел→обёртку и
//   не даёт обратного хода (`api/model.js:400-409`), а аргумент — обёртка.
//   `DXF_to_CNC.js:1901-1902` зовёт его ДВАЖДЫ в одном выражении и ждёт тот же
//   набор отверстий ⇒ индекс по узлу, живёт на всё время жизни hd.
// * **`Bodies`/`Fasteners`/`Holes` — коллекции из `mkCollection`** (обычные
//   объекты с ленивыми числовыми доступорами), НЕ Proxy: потребитель читает
//   `list.Items ? list.Items[i] : list[i]` (`:1283`, `:1849`, `:3014`) и
//   `itemAt` (`:3136-3142`) перебирает ветки `.Objects[i]`/`.Holes[i]` — у Proxy
//   оживает каждая ветка.
// * **`Fastener` — обёртка постоянной идентичности:** `SelectedObjectInfo20.js:243-249`
//   и пример БазисЦентра кладут её ключом в `Map<TFastener, TDrilledHole[]>` ⇒
//   два отверстия одного крепежа обязаны дать ОДНУ и ту же обёртку (`objectOf`).
// * **`OldHole`** (`TDrilledHole` :6119, «Параметры оригинального отверстия») —
//   та же запись панели, обёрнутая Ф1-шным `holeObject`: правка через OldHole
//   меняет запись, а значит и отверстие в теле (в Базисе так и есть).
// * **Оба соглашения о вызове** (замер по корпусу): массовый
//   `AddBodiesAndFasteners(модель) + DrillHoles()` (`DXF_to_CNC.js:1882-1884`,
//   `:5135-5137`, `export_model_xml.js:106-107`, `выгрузка DXF v2.js:238`) и
//   точечный `AddBody(панель) + AddFasteners(модель) + DrillHoles()`
//   (`SelectedObjectInfo20.js:229-238`, пример БазисЦентра :55-61).
//
// Модуль — чистый ESM без node:-API и без DOM: работает в браузере и в node-тестах.

/** Численное значение DrillMode в записи отверстия (то, что пишет Базис в mode=) —
    константа живёт в слое модели (api/model.js), мост сверления её переиспользует. */
import { DRILL_MODE_NUM, DRILL_MODE_NAME } from './model.js';
export { DRILL_MODE_NUM, DRILL_MODE_NAME };
/** `fastenerOperations.holeDrillMode` по API-описанию (:11326) — строки. */
export const holeDrillMode = Object.freeze({ auto: 'auto', blind: 'blind', through: 'through' });

function num(v, d = 0) { const n = Number(v); return Number.isFinite(n) ? n : d; }

/** DrillMode записи: отсутствующее поле = auto = 0; строка «blind» тоже понимается. */
function modeOf(h) {
  const v = h && h.mode;
  if (v === undefined || v === null || v === '') return 0;
  if (typeof v === 'string' && DRILL_MODE_NUM[v] !== undefined) return DRILL_MODE_NUM[v];
  return num(v, 0);
}
/** Что записал скрипт (число или имя API) — приводим к числу записи. */
function modeTo(v) {
  if (typeof v === 'string' && DRILL_MODE_NUM[v] !== undefined) return DRILL_MODE_NUM[v];
  return num(v, 0);
}

/** Признак «отверстие присадки», а не «своё» отверстие фурнитуры. */
function isDrilledRecord(h) {
  if (!h) return false;
  return h.src === undefined || h.src === null || h.src === '' || h.src === 'engine';
}

export function createDrillingApi(model) {
  const {
    Model, mkCollection, merge, objectOf, allNodes, nodeByUid, nodeOfArg, descendants,
    toGlobal, toObject, nToGlobal, nToObject, holeObject, wrapContour, connectedFasteners,
  } = model;

  /* ---------------- аргумент → узел ---------------- */

  // Один разбор аргумента на весь слой Ф1+Ф2: обёртка, сырой узел вьюера или uid.
  const asNode = nodeOfArg;

  /** Список/коллекция/модель/узел → узлы, которыми аргумент задан. */
  function rootsFrom(arg) {
    if (!arg) return [];
    if (arg === Model) return allNodes();                 // currentFileData.model — сама модель
    if (Array.isArray(arg)) {
      const out = [];
      for (const a of arg) out.push(...rootsFrom(a));
      return out;
    }
    const n = asNode(arg);
    if (n) return [n];
    const items = arg.$list ? arg.$list()                 // наша коллекция — сырые узлы/обёртки
      : (typeof arg.Count === 'number' && (arg.Objects || arg.Items))
        ? Array.from({ length: arg.Count }, (_, i) => (arg.Items ? arg.Items[i] : arg[i]))
        : null;
    if (!items) return [];
    const out = [];
    for (const it of items) out.push(...rootsFrom(it));
    return out;
  }

  /* ---------------- просверленное отверстие (TDrilledHole, :6103-6126) ---------------- */

  function drilledHole(h, node) {
    const src = {
      get Position() { return toGlobal(node, h); },                       // мир ← ЛСК панели
      set Position(v) { const l = toObject(node, v); h.x = l.x; h.y = l.y; h.z = l.z; },
      get Direction() { return nToGlobal(node, { x: num(h.dx), y: num(h.dy), z: num(h.dz) }); },
      set Direction(v) {
        const d = v || {};
        const l = nToObject(node, { x: num(d.dx === undefined ? d.x : d.dx), y: num(d.dy === undefined ? d.y : d.dy), z: num(d.dz === undefined ? d.z : d.dz) });
        h.dx = l.x; h.dy = l.y; h.dz = l.z;
      },
      get Diameter() { return num(h.d, num(h.r) * 2); },
      set Diameter(v) { h.d = num(v); },
      get Radius() { return num(h.r, num(h.d) / 2); },
      set Radius(v) { h.r = num(v); },
      get Depth() { return num(h.depth); },
      set Depth(v) { h.depth = num(v); },
      get DrillMode() { return modeOf(h); },
      set DrillMode(v) { h.mode = modeTo(v); },
      // Профиль отверстия: в данных панели его нет (круг) ⇒ null — скрипт сам идёт
      // в ветку `con.AddCircle(pos.x, pos.y, h.Radius)` (:1329).
      get Contour() { return h.contour ? wrapContour(h.contour) : null; },
      get Body() { return objectOf(node); },
      get Fastener() {
        const k = h.fast === undefined || h.fast === null || h.fast === '' ? '' : String(h.fast);
        if (!k) return null;
        const f = nodeByUid(k);
        return f ? objectOf(f) : null;
      },
      get Owner() { return objectOf(node); },                              // THole-наследник
      get OldHole() { return holeObject(h); },
      get src() { return h.src === undefined ? '' : String(h.src); },
    };
    return merge(Object.create(null), src);
  }

  /* ---------------- экземпляр THoleDrilling (:7664-7685) ---------------- */

  function NewHoleDrilling() {
    const bodyNodes = [];
    const bodySeen = new Set();
    const fastNodes = [];
    const fastSeen = new Set();
    const infoByNode = new Map();          // узел панели → TBodyDrillInfo (стабильный)
    let link = null;                       // uid крепежа → [{node, h}] — строится при DrillHoles

    const holesOf = (node) => (((node.panel || {}).holes) || []).filter(isDrilledRecord);

    function addBody(node) {
      if (!node || node.type !== 'panel') return;
      const k = String(node.uid);
      if (bodySeen.has(k)) return;
      bodySeen.add(k);
      bodyNodes.push(node);
      version++;
    }
    function addFastener(node) {
      if (!node || node.type !== 'fastener') return;
      const k = String(node.uid);
      if (fastSeen.has(k)) return;
      fastSeen.add(k);
      fastNodes.push(node);
      version++;
    }
    function addFrom(arg, recursive, visit) {
      for (const r of rootsFrom(arg)) {
        if (recursive) for (const n of descendants(r)) visit(n);
        else visit(r);
      }
    }

    function buildLink() {
      link = new Map();
      for (const node of bodyNodes) {
        for (const h of holesOf(node)) {
          const k = h.fast === undefined || h.fast === null || h.fast === '' ? '' : String(h.fast);
          if (!k) continue;
          let arr = link.get(k);
          if (!arr) { arr = []; link.set(k, arr); }
          arr.push({ node, h });
        }
      }
    }
    const holesForFastener = (node) => (link || new Map()).get(String(node.uid)) || [];

    function infoFor(node) {
      if (!node || node.type !== 'panel') return null;
      let info = infoByNode.get(node);
      if (!info) {
        info = {
          Body: objectOf(node),
          Holes: mkCollection(() => holesOf(node), (h) => drilledHole(h, node)),
        };
        infoByNode.set(node, info);
      }
      return info;
    }

    /* Коллекции — ЖИВОЙ view. `mkCollection` навешивает индексные доступоры при
       создании, а `NewHoleDrilling()` создаёт их НАМНОГО раньше, чем скрипт
       наполнит список (`NewHoleDrilling(); AddBodiesAndFasteners(model);
       DrillHoles();` — DXF_to_CNC.js:1882-1884), поэтому `hd.Bodies[0]` без
       предварительного `Count` был бы `undefined`. Коллекция пересобирается по
       версии списка ⇒ доступоры всегда соответствуют содержимому, а между
       правками объект НЕ меняется (стабильность обёрток — см. шапку модуля). */
    let version = 0;
    const live = (getItems, wrapItem, decorate) => {
      let coll = null;
      let collVersion = -1;
      return () => {
        if (!coll || collVersion !== version) {
          coll = mkCollection(getItems, wrapItem);
          if (decorate) decorate(coll);
          collVersion = version;
        }
        return coll;
      };
    };
    const bodiesOf = live(
      () => bodyNodes,
      (n) => infoFor(n),
      (c) => {
        /** Найти информацию о сверлении тела (:1520). Тело, которого не добавляли, —
            тоже находится: панель живёт в модели, а движок вьювера уже посчитал её
            отверстия. Для не-панели — null, как в Базисе. */
        c.FindBodyInfo = (body) => infoFor(asNode(body));
      },
    );
    const fastenersOf = live(
      () => fastNodes,
      (n) => ({
        Fastener: objectOf(n),
        Holes: mkCollection(() => holesForFastener(n), (pair) => drilledHole(pair.h, pair.node)),
      }),
    );

    return {
      get Bodies() { return bodiesOf(); },
      get Fasteners() { return fastenersOf(); },
      AddBodies: (root) => { addFrom(root, true, addBody); },
      AddBodiesAndFasteners: (root) => { addFrom(root, true, addBody); addFrom(root, true, addFastener); },
      AddFasteners: (root) => { addFrom(root, true, addFastener); },
      AddBody: (body) => addBody(asNode(body)),
      AddFastener: (f) => addFastener(asNode(f)),
      /** Расчёт сверления (:7684): индексы заново, обёртки — свежие. */
      DrillHoles() {
        buildLink();
        infoByNode.clear();
        version++;
        return undefined;
      },
      /** Прямой доступ к списку — полезен тестам и Ф6 (не часть API Базиса). */
      $bodies: () => bodyNodes.slice(),
    };
  }

  /** `fastenerOperations.FindConnectedFasteners(obj1, obj2?)` (:11301). */
  function FindConnectedFasteners(obj1, obj2) {
    const args = [obj1, obj2].filter((a) => a !== undefined && a !== null);
    const node = asNode(obj1);
    if (!node) return null;
    // Возврат — коллекция `mkCollection`, а не массив: потребитель считает через
    // `countOf` (сначала `.Count`, потом `.length` — `DXF_to_CNC.js:3128-3133`) и
    // перебирает `itemAt` (`:3135-3143`).
    return mkCollection(() => connectedFasteners(args, node), objectOf);
  }

  return {
    NewHoleDrilling,
    FindConnectedFasteners,
    holeDrillMode,
    DRILL_MODE_NUM,
    DRILL_MODE_NAME,
  };
}
