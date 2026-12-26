// src/b3d/adapter.js — слой 5: дерево записей B3D → модель вьюера (структура model.xml).
//
// ПАНЕЛИ МОДЕЛИ. Отбор полностью структурный (см. roles.js):
//   1) ветка модели = ПЯТЫЙ ребёнок корня (инвариант контейнера XBS); имя свойства
//      пляшет (Trans / Value / AngleY / Thick / …), поэтому ориентируемся на индекс,
//      а не на имя. Остальные ветки — журнал операций (Front/CuttingInfo), каталог
//      фурнитуры (DrillMode), таблицы и КОПИИ панелей с отверстиями (Holes/Limit/
//      MoveX); копии и порождали «ложные» панели в прежней реализации;
//   2) запись-панель = позиция {Rx,Ry,Rz} + имя + blob-геометрия контура;
//   3) класс-метка: числовое поле со значением 4002 (имя поля per-file:
//      Edges / Fixed / Model / Holes / …); в ветке модели 4002 — это и есть панель;
//   4) дедуп по (имя, позиция) — на случай повторов.
//
// МЕТАДАННЫЕ ПАНЕЛИ. Имена полей в словаре payload'а переставлены относительно
// семантики, но ПОРЯДОК сериализации класса стабилен (roles.js), поэтому роли
// берутся по порядку, а не по имени:
//   name      — первое строковое поле после метки класса;
//   artPos    — первая «числовая» строка после имени;
//   desig     — вторая числовая строка, иначе первая нечисловая (код изделия);
//   mat       — первая строка ПОСЛЕ позиции (материал);
//   thickness — первое число 1..200 после материала (у панели — сразу за ним);
//   uid       — первое int32- поле после имени (не позиция);
//   front/tex — u8-поля-носители, найденные по ФАЙЛУ (roles.frontTexCarriers):
//      среди u8-листьев, идущих ПОСЛЕ строки материала: front — единственное
//      с значениями ⊆{0,1} (не чисто {1}) и САМОЕ ПОЗДНЕЕ по индексу, tex —
//      ⊆{1,2} (не чисто {1}) и САМОЕ РАННЕЕ. У файла ровно один кандидат каждого
//      вида (проверено: 46 файлов, 2409 эталонных панелей — 0 расхождений).
//      Поля НЕТ ⇒ значение по умолчанию (XBS default не сериализует): front=2,
//      tex=0. Имя носителя в разных файлах разное (StartName / BazisFlags /
//      Thickness / ClipPlanes / AnimType / Document / Elastic / ParData / …).
//
// КОНТУРЫ. Prim → элемент model.xml: line {t,p1,p2}; arc {t,c,p1,p2,dir,r,a1,a2} —
// a1/a2 СТРОКИ в ГРАДУСАХ, CCW-нормализованная пара (dir=1 → a1=angle(p1), dir=0 →
// переставлены) — правило arcXmlAngles из src/contour.js. Координаты округляются до
// 3 знаков (как в XML-выгрузке Базиса). ccw — знак ориентированной площади ≥ 0
// (contourArea); площадь считается ПО ЦЕПОЧКЕ (chainElems): элементы в blob'е могут
// лежать не по обходу (у кармана «Выборка 3» дуга хранится как D→C между C и D) —
// нецепочечная сумма даёт неверный знак.
//
// ДЕРЕВО. children корня — только панели модели (b3d — журнал операций, а не сцена;
// полная реконструкция сцены — задача S1.8). Прочие именованные записи считаются
// в extras.unknown. Итеративный обход (рекурсии нет — глубина дерева 14+).
//
// Модуль — чистый ESM без node:-API: работает в браузере и в node-тестах.

import { primExtent } from './geom.js';
import { profileIsCutter } from '../opgeom.js';
import {
  selectModelPanels, nameKid, posKid, posComponents, quatOf, propsOf, uidOf,
  objectType, childListKid, edgeListKid, edgeOf, classCodeOf,
  modelRootIndex, buildPanel, modelMeta, PANEL_CLASS_CODE, NON_MODEL_ROOTS,
  fastenerCatalog, formPartsOf, weightOf, FASTENER_CLASS_CODE, bodyOf, trajBodyOf,
  limitsDims, sizeDims, linePoints, visibleAttr, contourBlobOf,
  frontTexCarriers, frontTexOf, materialKid, colorOf, furnTypeOf, salonTypeOf,
} from './roles.js';
import { arcXmlAngles, arcSweepRad, chainElems, contourArea } from '../contour.js';
import { applyPanelScale, localBBox, elasticPlanesOf } from './elastic.js';
import { quatMul, quatRot, quatConj, quatArr, contourPolygon, pointInPolygon, linePolygon, distToPolygon } from './xform.js';
import { applyViewerMeta } from './viewer-meta.js';
import { freezeRec } from './forms-lib.js';

const THICK_MAX = 200;      // верхняя граница правдоподобной толщины, мм
const THICK_DEF = 16;       // толщина по умолчанию (как в panelops.addHole)
/** Допуск «касание края выемки»: ось, идущая по грани выемки, отверстия не даёт. */
const VOID_EDGE_EPS = 0.01;
const NUM_RE = /^-?\d+(\.\d+)?$/;  // строка целиком — число (артикул «4», обозначение «04»)

const round3 = (v) => Math.round(v * 1000) / 1000;
const degStr = (d) => String(round3(d));

/**
 * Примитив blob'а → элемент model.xml.
 *
 * КООРДИНАТЫ НЕ округляются: blob хранит точность самого Базиса (шум ~1e-13),
 * и округление до 3 знаков превращало номинал в ровное «.685» — границу
 * округления. Дальнейшая арифметика (вычитание границ в скрипте выгрузки)
 * уводила значение за границу, и DXF получал -319.69 вместо -319.68
 * (АР270-2, панель 1). Округление до 3 знаков остаётся при ВЫГРУЗКЕ model.xml
 * (src/modelxml.js) — там формат файла требует ровных чисел.
 *
 * Углы дуг (a1/a2) — по-прежнему строкой с 3 знаками (degStr): это формат
 * model.xml, а не геометрия.
 */
function primToElem(pr) {
  if (pr.t === 'line') {
    return {
      t: 'line',
      p1: { x: pr.x1, y: pr.y1 },
      p2: { x: pr.x2, y: pr.y2 },
    };
  }
  if (pr.t === 'arc') {
    const e = {
      c: { x: pr.cx, y: pr.cy },
      p1: { x: pr.x1, y: pr.y1 },
      p2: { x: pr.x2, y: pr.y2 },
      dir: !!pr.dir,
      r: pr.r,
    };
    const { a1, a2 } = arcXmlAngles(e);
    return { t: 'arc', ...e, a1: degStr(a1), a2: degStr(a2) };
  }
  return { t: 'circle', c: { x: pr.cx, y: pr.cy }, r: pr.r };
}

/** Знак ориентированной площади по цепочке (элементы в blob'е могут быть не по обходу). */
function ccwOf(elems) {
  let best = 0;
  for (const ch of chainElems(elems)) {
    const a = contourArea(ch.elems);
    if (Math.abs(a) > Math.abs(best)) best = a;
  }
  return best >= 0;
}

/** Примитивы → контур model.xml: { ccw, elems } (elems — в порядке blob'а, как в XML). */
function contourFromPrims(prims) {
  const elems = (prims || []).map(primToElem);
  return { ccw: ccwOf(elems), elems };
}

/**
 * Длина элемента контура — как ObjLength в Базисе (атрибут len у <butt>):
 * прямая — длина, дуга — r·угол обхода, круг — 2πr.
 */
function elemLength(el) {
  if (!el) return undefined;
  if (el.t === 'line') return round3(Math.hypot(el.p2.x - el.p1.x, el.p2.y - el.p1.y));
  if (el.t === 'arc') {
    const { a1, a2, r } = arcSweepRad(el);
    return round3(Math.abs(a2 - a1) * r);
  }
  if (el.t === 'circle') return round3(2 * Math.PI * el.r);
  return undefined;
}

/**
 * w/d паза — из габарита профиля (X- и Y-протяжённость).
 *
 * Выгружаются ТОЛЬКО для ПАРАМЕТРИЧЕСКИХ пазов (ptype=1 или 2). У остальных
 * (выборка, произвольный паз без под-объекта параметров) Базис атрибуты w/d
 * не пишет вовсе — значит 0. У «фрезы из файла» (ptype=10) параметров
 * Width/Depth тоже нет ⇒ 0.
 * Замерено по корпусу: 179 параметрических пазов — w/d совпадают точно,
 * 267 непараметрических — в эталоне w/d отсутствуют.
 */
function cutDims(cut) {
  const pt = cut.ptype;
  if (!(pt === 1 || pt === 2)) return { w: 0, d: 0 };
  if (!cut.prof || !cut.prof.length) return { w: 0, d: 0 };
  const bb = primExtent(cut.prof);
  return { w: round3(bb.x1 - bb.x0), d: round3(bb.y1 - bb.y0) };
}

/**
 * Имена полей, значение которых в КАЖДОМ файле корпуса равно толщине панели
 * (замерено: FastID, AngleY, Height, Camera, ArtPos, Author — по 100 % панелей
 * своего файла; других имён с таким свойством нет). Имя поля пляшет, но эти
 * шесть — устойчивые роли толщины.
 */
const THICK_FIELDS = new Set(['FastID', 'AngleY', 'Height', 'Camera', 'ArtPos', 'Author']);

/**
 * Толщина: приоритет — поле-толщина по имени, затем число из порядковой роли
 * (roles.buildPanel), иначе числовое поле 1..200; при пазах предпочитается
 * значение, совпадающее с максимальным Y профилей (ось толщины в профилях
 * торцевых пазов).
 */
function thicknessOf(rec, cuts, ordered) {
  const cands = rec.kids
    .filter((k) => (k.type === 4 || k.type === 5 || k.type === 10) && typeof k.v === 'number' && k.v >= 1 && k.v <= THICK_MAX)
    .map((k) => k.v);
  // поле-толщина по имени: надёжнее порядковой роли (в МЕБКОМ1228 между
  // материалом и толщиной стоит постороннее число Estimate=150, а Camera=13).
  for (const k of rec.kids) {
    if (THICK_FIELDS.has(k.name) && typeof k.v === 'number' && k.v >= 1 && k.v <= THICK_MAX) return k.v;
  }
  let maxY = -Infinity;
  for (const c of cuts) {
    if (!c.prof || !c.prof.length) continue;
    const bb = primExtent(c.prof);
    if (bb && bb.y1 > maxY) maxY = bb.y1;
  }
  if (maxY > -Infinity) {
    // габарит профилей на дугах консервативен (центр+концы) — допуск 0.5 мм
    const hit = cands.find((v) => Math.abs(v - maxY) <= 0.5);
    if (hit !== undefined) return hit;
  }
  if (ordered && typeof ordered === 'number') return ordered;
  if (!cands.length) return THICK_DEF;
  return cands[0];
}

/**
 * Имя объекта — как у API Базиса (matSplit): до первого \r или \n,
 * хвостовые пробелы срезаются. В .b3d хранится полное многострочное имя.
 */
function splitNameArt(s) {
  if (!s) return { name: '', art: '' };
  const i = String(s).search(/[\r\n]/);
  if (i < 0) return { name: String(s).replace(/\s+$/, ''), art: '' };
  return { name: s.substring(0, i), art: s.substring(i + 1).replace(/[\r\n].*/, '') };
}

/**
 * Имя объекта. У ФУРНИТУРЫ API применяет matSplit (имя до первого \r/\n,
 * арт — хвост); у остальных типов имя берётся как есть, с переводами строк.
 */
function nameOf(rec, type) {
  const nk = nameKid(rec);
  if (!nk) return '';
  const s = String(nk.v);
  if (type !== 'fastener') return s;
  return splitNameArt(s).name;
}

/** artPos/desig: строковые поля после поля имени; числа — артикул/обозначение. */
function metaOf(rec) {
  const nk = nameKid(rec);
  if (!nk) return {};                     // у объекта нет имени — нет и метаданных
  const strs = (rec.kids || []).filter((k) => k.type === 6 && typeof k.v === 'string');
  const ni = strs.indexOf(nk);
  const rest = ni >= 0 ? strs.slice(ni + 1) : strs;
  const nums = [];
  const words = [];
  for (const s of rest) (NUM_RE.test(s.v) ? nums : words).push(s);
  // материал обозначением не является: в моделях без обозначения первой
  // строкой после artPos идёт материал (АР269: desig пуст, ключ DXF = ArtPos)
  const mk = materialKid(rec);
  let desig;
  if (nums[1] && nums[1] !== mk) desig = nums[1].v;
  else if (words[0] && words[0] !== mk) desig = words[0].v;
  return { artPos: nums[0] ? nums[0].v : undefined, desig };
}

/** Сигнатура полей записи для per-file classmap (S1.8): «имя:тип» через «|». */
function signatureOf(rec) {
  return rec.kids.map((k) => (k.name || '?') + ':' + k.type).join('|');
}

/**
 * Узел-панель вьюера из записи + B3dPanel (слой 4).
 * Панель — узел ДЕРЕВА: у неё есть дети (фурнитура на этой панели).
 */
function panelNode(rec, panel, classmap, children, carriers) {
  const meta = metaOf(rec);
  const thickness = thicknessOf(rec, panel.cuts, panel.thickness);
  const bb = panel.contourBB;
  const gsize = bb
    ? { x: round3(bb.x1 - bb.x0), y: round3(bb.y1 - bb.y0), z: thickness }
    : { x: 0, y: 0, z: thickness };
  const node = {
    type: (classmap && classmap[signatureOf(rec)]) || 'panel',
    name: nameOf(rec, 'panel'),
    pos: { x: round3(panel.pos.x), y: round3(panel.pos.y), z: round3(panel.pos.z) },
    quat: quatOf(rec),
    color: colorOf(rec),
    salonType: SALON_TYPES.has('panel') ? salonTypeOf(rec) : '',
    gsize,
    panel: {
      thickness,
      contour: contourFromPrims(panel.contour),
      cuts: panel.cuts.map((c) => {
        const pr = c.params || null;
        // w/d: для ptype 1|2 — ГАБАРИТ профиля (прежний проверенный путь;
        // замерено: он совпадает с pr.Width/pr.Depth у всех 182 таких пазов
        // корпуса). Для прочих параметрических типов (ptype 3 — «паз под
        // профиль», ptype 10 — фреза из файла) — pr.Width/pr.Depth: у ptype 3
        // габарит профиля ПЕРЕПУТАН (10×3 против pr 3×10, эталон 3×10).
        const { w, d } = (c.ptype === 1 || c.ptype === 2 || !pr)
          ? cutDims(c)
          : { w: round3(pr.w), d: round3(pr.d) };
        const cut = {
          name: c.name,
          sign: c.sign || '',
          w,
          d,
          // признаки записи паза: type — CutType, thick — Thickness (знак важен),
          // front — FrontSide (1 — лицевая грань). В model.xml type строка, front/thick числа.
          type: String(c.type ?? 0),
          thick: c.thick ?? 0,
          front: c.front ?? 0,
          ...(c.ptype !== undefined ? { ptype: String(c.ptype) } : {}),
          traj: c.traj && c.traj.length ? contourFromPrims(c.traj) : null,
          prof: c.prof && c.prof.length ? contourFromPrims(c.prof) : null,
        };
        // параметры паза (pr.*): экспортёр пишет их только при наличии Params
        if (pr) {
          cut.ang = round3(pr.ang);
          cut.r = round3(pr.r);
          cut.off = round3(pr.off);
          cut.off2 = round3(pr.off2);
          // строковые поля пишутся только если не пусты (экспортёр опускает пустые)
          if (pr.pname) cut.pname = pr.pname;
          if (pr.psign) cut.psign = pr.psign;
          if (pr.signformula) cut.signformula = pr.signformula;
          if (pr.frag) cut.frag = pr.frag;
        }
        return cut;
      }),
      holes: [],
    },
    children: children || [],
  };
  // видимость: атрибут visible есть у КАЖДОГО узла model.xml (см. roles.visibleAttr)
  node.visible = visibleAttr(rec, node.type);
  if (meta.artPos !== undefined) node.artPos = meta.artPos;
  if (meta.desig !== undefined) node.desig = meta.desig;
  // материал: в .b3d марка и арт склеены через \r (matSplit в API Базиса)
  if (panel.mat !== undefined) {
    const m = splitNameArt(String(panel.mat));
    node.panel.mat = m.name;
    if (m.art) node.panel.matArt = m.art;
  }
  const uid = uidOf(rec);
  if (uid !== undefined) node.uid = uid;
  // Цвет объекта и тип фурнитуры — из записи (см. roles.js → colorOf/furnTypeOf).
  node.color = colorOf(rec);
  // salonType — признак СТРУКТУРНЫХ и фурнитурных объектов (блок, сборка,
  // набор крепежа, крепёж). У панелей/рамок/тел его нет — в выгрузке Базиса
  // атрибута salonType у них тоже нет (замер по корпусу: MEBCOM1217, MEBCOM1169).
  node.salonType = SALON_TYPES.has(node.type) ? salonTypeOf(rec) : '';
  const ftype = furnTypeOf(rec);
  if (ftype) node.furnType = ftype;
  // front/tex панели — носители полей найдены по ФАЙЛУ (roles.frontTexCarriers):
  // u8-листья после строки материала, front ⊆{0,1} самое позднее, tex ⊆{1,2}
  // самое раннее; отсутствие поля = default (XBS default не сериализует) ⇒ 2 / 0.
  const ft = frontTexOf(rec, carriers);
  node.panel.front = ft.front;
  node.panel.tex = ft.tex;
  // кромки (butts) — из списка кромок панели
  const ek = edgeListKid(rec);
  if (ek) {
    const elems = node.panel.contour.elems;
    const butts = [];
    for (const e of ek.kids) {
      const b = edgeOf(e);
      if (!b) continue;
      // len — длина элемента контура, на котором стоит кромка
      const len = elemLength(elems[b.elem]);
      if (len !== undefined) b.len = len;
      butts.push(b);
    }
    if (butts.length) node.panel.butts = butts;
  }
  return node;
}

/**
 * Режим сверления детали (9-е поле записи формы, u8).
 *
 * Измерено по корпусу (tools/b3d-missing-forensics.mjs, 30 файлов с эталоном):
 *   1 — СКВОЗНОЕ: отверстие идёт насквозь, глубина = толщина панели
 *       (1408/1408 эталонных отверстий имеют depth = толщина панели);
 *   2 — ГЛУХОЕ: глубина = длина сверла (owner), сверлится только если сверло
 *       достаёт до материала;
 *   поля нет — АВТО: решает геометрия (глубина = owner − расстояние до грани).
 *
 * В API Базиса тип holeDrillMode = "auto" | "blind" | "through"
 * (bazis-api.d.ts); в файле значения записаны в порядке auto=0/through=1/blind=2.
 */
export const DRILL_THROUGH = 1;

/**
 * Перпендикулярная присадка: грань входа, направление сверла и глубина.
 *
 * ГЕОМЕТРИЯ (выведено по корпусу, tools/b3d-missing-forensics.mjs):
 *   деталь формы задаёт ОСЬ сверла (x,y в СК панели) и НАПРАВЛЕНИЕ (знак флага).
 *   Сверло идёт ОТ детали, и его длина = owner. Отсюда:
 *     • грань входа задаётся знаком направления:
 *         dz > 0 (сверло вверх) → вход снизу  (z = 0);
 *         dz < 0 (сверло вниз)  → вход сверху (z = толщина);
 *     • расстояние d от детали до грани входа (d > 0 — деталь глубже грани,
 *       т.е. внутри материала) может быть ЛЮБЫМ: крепёж бывает приподнят над
 *       панелью или висеть за ней;
 *     • в материал сверло уходит на reach = owner − |d|;
 *     • отверстие существует ТОЛЬКО если сверло реально достаёт до материала:
 *         reach > 0.5 мм ⇒ сверлится; reach ≤ 0.5 мм ⇒ не сверлится
 *         (замерено: при reach ≤ 0.5 отверстия нет ни в одном из 124 случаев
 *          корпуса, при reach ≥ 0.7 — в 100 % случаев).
 *       Прежнее правило («деталь стоит на грани, допуск 4 мм наружу») было
 *       неверным: теряло отверстия у приподнятого крепежа и давало лишние там,
 *       где сверло до материала не достаёт;
 *     • деталь, СТОЯЩАЯ В ТОЛЩЕ МАТЕРИАЛА (d > epsIn), не сверлится: сверло
 *       начато в материале (МЕБКОМ1228 «База под шуруп»). Исключение —
 *       сквозной режим: такое отверстие идёт насквозь.
 *
 * Возвращает {z, dz, depth} — грань входа, направление и глубину — либо null.
 */
function faceHole(part, rel, dir, th, R, mirror) {
  const owner = Math.abs(part.depth);
  const mode = part.mode ?? 0;
  const through = mode === DRILL_THROUGH;
  const dz0 = dir[2] > 0 ? 1 : -1;         // направление сверла по флагу детали
  const relZ = rel[2];
  const eps = R.faceEpsIn;

  // Сверло — отрезок: от детали в направлении dz0 на длину owner.
  // Плица занимает по толщине отрезок [0, th]. Сверло попадает в плиту,
  // если отрезок пересекается с [0, th] на ненулевую длину.
  const span = (dz) => {
    const end = relZ + dz * owner;
    const lo = Math.max(0, Math.min(relZ, end));
    const hi = Math.min(th, Math.max(relZ, end));
    return { len: hi - lo, end, lo, hi };
  };
  let dz = dz0;
  let s = span(dz);
  if (s.len <= 1e-6) {
    // Сверло смотрит ОТ панели (деталь стоит на грани, а флаг смотрит наружу).
    // Тогда отверстие в панели сверлится С ОБРАТНОЙ стороны той же грани —
    // так работает скрытый навес «LIBRA H2» (MEBCOM1169): деталь формы на
    // верхней грани смотрит вверх, а её «зеркальный» конец лежит ниже панели;
    // Базис сверлит от верхней грани вниз на 13 мм.
    const onFace = Math.abs(relZ) <= eps || Math.abs(relZ - th) <= eps;
    if (!(R.flip && onFace && mirror)) return null;
    dz = -dz;
    s = span(dz);
    if (s.len <= 1e-6) return null;
  }
  if (s.len <= R.minReach + 1e-6) return null;   // сверло не достаёт до материала

  // сверло, начатое В ТОЛЩЕ материала, Базис не сверлит
  if (relZ > eps && relZ < th - eps) {
    if (!through) return null;
    // Сквозной режим — исключение только если сверло РЕАЛЬНО проходит панель:
    // кончик должен выйти за дальнюю грань. Иначе (LERCOM1065: деталь на 3 мм
    // выше нижней грани, owner=3 ⇒ кончик ровно на грани) отверстия нет.
    const tip = relZ + dz * owner;
    const past = dz > 0 ? tip - th : -tip;      // насколько кончик вышел за дальнюю грань
    if (past <= R.faceThroughEps) return null;
  }

  // грань входа: та, с которой сверло входит в плиту
  let z0;
  if (relZ <= eps) z0 = 0;
  else if (relZ >= th - eps) z0 = th;
  else z0 = dz > 0 ? 0 : th;

  // ГЛУБИНА — ОТ ГРАНИ ВХОДА ДО КОНЧИКА СВЕРЛА (так меряет Базис, а не по
  // длине сверла в материале): деталь крепежа может стоять чуть ВНУТРИ
  // материала, и тогда к длине сверла добавляется смещение детали от грани
  // (АР270-2, панель 12: 35 + 0.0169). Сквозной случай — толщина панели.
  const tip = relZ + dz * owner;
  let depth;
  if (through) depth = th;
  else if (dz > 0) depth = Math.min(tip, th) - z0;      // вход снизу (z0 = 0)
  else depth = z0 - Math.max(tip, 0);                  // вход сверху (z0 = th)
  if (R.clipDepth) depth = Math.min(depth, th);
  if (!(depth > 0.01)) return null;
  return { z: z0, dz, depth };
}

/**
 * ДВИЖОК СВЕРЛЕНИЯ (реконструкция).
 *
 * В .b3d отверстий нет — Базис считает их движком сверления при экспорте.
 * Но в файле есть всё, чтобы их восстановить:
 *   * каталог форм фурнитуры (ветка DrillMode): у формы крепежа перечислены
 *     детали-отверстия (Scale → Name): позиция в системе крепежа (Rx,Ry,Rz),
 *     радиус (Drawing), глубина сверления (Owner) и ФЛАГ НАПРАВЛЕНИЯ
 *     (MaxZ / MinX / MinY — знак оси сверления в системе крепежа);
 *   * крепёж ссылается на форму по хешу поля Weight;
 *   * дерево модели с локальными pos/quat ⇒ мировая рамка каждого узла.
 *
 * ГЕОМЕТРИЯ СВЕРЛЕНИЯ (выведено по корпусу, см. tools/b3d-drill-hyp.mjs):
 *   Направление сверления ЗАДАЁТСЯ ФЛАГАМИ детали (не геометрией панели!):
 *     флаг[0] ≠ 0 → сверло идёт вдоль продольной оси крепежа (его X);
 *     флаг[1] ≠ 0 → вдоль Y крепежа;  флаг[2] ≠ 0 → вдоль Z крепежа;
 *     знак флага = направление сверления.
 *     Флаги читаются ПО ПОЗИЦИИ записи (слоты 3,4,5): имена пляшут
 *     (MaxZ/MinX/MinY, MaxY/MaxZ/MinX, MinX/MinY/MinZ — по файлам).
 *   Далее — куда сверло входит в панель:
 *   • сверло перпендикулярно панели → вход ЧЕРЕЗ ГРАНЬ: деталь стоит на той
 *     грани, откуда идёт сверло (z = 0 или z = толщина), точка входа —
 *     проекция детали; глубина = Owner; если Owner больше толщины панели —
 *     отверстие уходит в соседнюю деталь и здесь не сверлится;
 *   • сверло параллельно панели → вход В КРОМКУ: точка входа — пересечение
 *     луча сверления с контуром, глубина = Owner − (расстояние от детали до
 *     точки входа): глубина отсчитывается от точки крепежа.
 */
/**
 * «Зеркальная» деталь той же формы: конец того же отверстия, но с обратным
 * знаком направления. У формы, у которой есть такая пара, отверстие в панели
 * сверлится ОДНО — из того конца, который стоит на грани панели.
 *
 * Пара ищется среди деталей того же крепежа: та же ось сверла, обратный знак,
 * тот же радиус и та же длина сверла, расстояние между концами ≤ mirrorMax.
 *
 * Дополнительное условие mirrorAcross: зеркало должно лежать ПО ДРУГУЮ
 * СТОРОНУ панели (для детали на верхней грани — ниже нижней грани, и наоборот).
 * Именно так отличить скрытый навес «LIBRA H2» (MEBCOM1169), где отверстие
 * сверлится, от «своего» отверстия фурнитуры (МЕБКОМ1228, MEBCOM1217),
 * где зеркало лежит с той же стороны и панель не сверлится.
 *
 * ctx: { th, eps, across } — геометрия панели и режим проверки.
 */
function mirrorOf(fp, group, maxDist, ctx) {
  const p = fp.part;
  const axis = p.flags.findIndex((v) => Math.abs(v) > 0.5);
  if (axis < 0) return null;
  const sign = p.flags[axis] > 0 ? 1 : -1;
  const relZ0 = ctx && ctx.relZ ? ctx.relZ() : null;
  const onTop = ctx && relZ0 !== null ? relZ0 >= ctx.th - ctx.eps : true;
  for (const other of group) {
    if (other === fp) continue;
    const q = other.part;
    const oaxis = q.flags.findIndex((v) => Math.abs(v) > 0.5);
    if (oaxis !== axis) continue;
    if ((q.flags[oaxis] > 0 ? 1 : -1) === sign) continue;
    if (Math.abs(q.r - p.r) > 0.01) continue;
    if (Math.abs(Math.abs(q.depth) - Math.abs(p.depth)) > 0.01) continue;
    const d = Math.hypot(other.p[0] - fp.p[0], other.p[1] - fp.p[1], other.p[2] - fp.p[2]);
    if (d > maxDist) continue;
    if (ctx && ctx.across) {
      // зеркало — по другую сторону панели
      const rel = ctx.relOf ? ctx.relOf(other) : null;
      if (!rel) continue;
      if (onTop ? rel[2] > -ctx.eps : rel[2] < ctx.th + ctx.eps) continue;
    }
    return other;
  }
  return null;
}

/**
 * ВЫЕМКА ПАЗА (кромки) — полоса, снятая с панели пазом: профиль, протянутый
 * вдоль траектории. Для сверления это ВОЗДУХ: сверло, начатое в выемке,
 * входит в материал позже ⇒ отверстие начинается в материале, а глубина
 * короче на длину выемки.
 *
 * ЗАМЕРЕНО (АР270-2, деталь «Мод_4_Полка»): кромка «Zero+2мм» срезает 12 мм
 * края полки; шкант 8×45 (owner 45) ⇒ Базис даёт отверстие 33 мм ОТ
 * фрезерованной кромки (эталон DXF: слой D8_33MM_TSV), а не 45 мм от края.
 *
 * КОНВЕНЦИЯ ПРОФИЛЯ — как в brep-worker (profileExtrude):
 *   локальный X профиля → нормаль N = (−D.y, D.x) от направления траектории D,
 *   начало профиля — в точке траектории; локальный Y профиля → Z панели.
 * ВЫЕМКА СЧИТАЕТСЯ ПО ФОРМЕ ПРОФИЛЯ, а не по его габариту: на высоте отверстия
 * инструмент снимает ПОЛОСУ [u0..u1] — сечение профиля на этой высоте, —
 * протянутую вдоль траектории. По габариту нельзя: «Скругление» R50 (профиль
 * — четверть-круг) по габариту накрыл бы полосу 50 мм и убил торцевое
 * отверстие у края (АР270-2, панель «Тумба_Пр_Ст»: эталон DXF D8_35MM_TSV).
 * Z-полоса — по правилам brep-worker (см. ниже).
 *
 * @param {Array} cuts пазы панели (записи модели: prof/traj/front/type)
 * @param {number} th толщина панели
 * @returns {Array<{poly: Array<{x,y}>, z0: number, z1: number}>} полосы выемок
 */
/**
 * Габарит элементов контура вьювера ({t, p1, p2, c, r}).
 * primExtent() — для ПРИМИТИВОВ (x1/y1/x2/y2); у разрезов модели другой формат.
 */
function elemExtent(elems) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const put = (x, y) => {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  };
  for (const e of elems || []) {
    if (e.t === 'circle') {
      put(e.c.x - e.r, e.c.y - e.r);
      put(e.c.x + e.r, e.c.y + e.r);
    } else if (e.t === 'arc') {
      put(e.p1.x, e.p1.y); put(e.p2.x, e.p2.y);
      put(e.c.x - e.r, e.c.y - e.r);
      put(e.c.x + e.r, e.c.y + e.r);
    } else {
      put(e.p1.x, e.p1.y); put(e.p2.x, e.p2.y);
    }
  }
  if (!(x1 > x0)) return null;
  return { x0, y0, x1, y1 };
}

export function voidBands(cuts, th) {
  const out = [];
  for (const cut of cuts || []) {
    if (String(cut.type) === '2') continue;             // «выборка» — область в ЛСК панели
    const prof = (cut.prof && cut.prof.elems) || [];
    const traj = (cut.traj && cut.traj.elems) || [];
    if (!prof.length || !traj.length) continue;
    if (traj.length !== 1 || traj[0].t !== 'line') continue;   // только прямая траектория
    const profPoly = contourPolygon({ chains: chainElems(prof) }, contourArea);
    if (!profPoly) continue;
    const bb = elemExtent(prof);
    if (!bb) continue;
    const a = traj[0].p1; const b = traj[0].p2;
    const dx = b.x - a.x; const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 1e-9)) continue;
    const D = [dx / len, dy / len];
    const N = [-D[1], D[0]];
    // (выемка строится по ФОРМЕ профиля — см. polySection/voidsAt ниже)
    // Z-полоса выемки — по правилам brep-worker (cutSolid → cutterBBox):
    //   профиль Y ВНУТРИ толщины ⇒ ПРИЗМОВЫЙ паз: сечение, Y профиля = Z панели
    //   напрямую (0 — LowZ), флаг front игнорируется (он врёт, probe8);
    //   профиль Y ВНЕ толщины ⇒ «фреза из файла»: верх профиля (ymax) — на
    //   обрабатываемой грани (front=1 → HighZ), кончик — вглубь.
    const cutter = profileIsCutter(bb, th);
    const faceZ = String(cut.front) === '1' ? th : 0;
    const zoff = cutter ? faceZ - bb.y1 : 0;
    const z0 = cutter ? faceZ - bb.y1 + bb.y0 : bb.y0;
    const z1 = cutter ? faceZ : bb.y1;
    const cz0 = Math.max(0, z0);
    const cz1 = Math.min(th, z1);
    if (!(cz1 > cz0)) continue;
    out.push({ a: { x: a.x, y: a.y }, D, N, len, prof: profPoly, zoff, z0: cz0, z1: cz1 });
  }
  return out;
}

/**
 * Сечение многоугольника горизонтальной прямой (по Y) — интервалы по X.
 * Пересечения сортируются, пары (0-1, 2-3, …) дают интервалы внутри.
 */
function polySection(pts, v) {
  const xs = [];
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j]; const b = pts[i];
    if ((a.y > v) === (b.y > v)) continue;
    const t = (v - a.y) / (b.y - a.y);
    xs.push(a.x + t * (b.x - a.x));
  }
  xs.sort((p, q) => p - q);
  const out = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] > xs[i]) out.push([xs[i], xs[i + 1]]);
  }
  return out;
}

/**
 * Выемки, затрагивающие высоту отверстия (ось сверла в Z-полосе выемки).
 * Каждая выемка на этой высоте — ПРЯМОУГОЛЬНИК в СК панели: сечение профиля
 * [u0..u1] по нормали, протянутое вдоль траектории.
 */
function voidsAt(R, z) {
  const out = [];
  for (const v of R.sideVoids || []) {
    if (!(z >= v.z0 - 1e-6 && z <= v.z1 + 1e-6)) continue;
    for (const [u0, u1] of polySection(v.prof, z - v.zoff)) {
      const poly = [
        { x: v.a.x + v.N[0] * u0, y: v.a.y + v.N[1] * u0 },
        { x: v.a.x + v.D[0] * v.len + v.N[0] * u0, y: v.a.y + v.D[1] * v.len + v.N[1] * u0 },
        { x: v.a.x + v.D[0] * v.len + v.N[0] * u1, y: v.a.y + v.D[1] * v.len + v.N[1] * u1 },
        { x: v.a.x + v.N[0] * u1, y: v.a.y + v.N[1] * u1 },
      ];
      out.push({ poly, u0, u1 });
    }
  }
  return out;
}

/**
 * Точка в МАТЕРИАЛЕ панели: внутри контура и НЕ в выемке паза.
 * Выемка считается строго: точка должна быть внутри полосы и НЕ на её границе —
 * ось, КАСАЮЩАЯСЯ края выемки, отверстия не даёт (АР270-2: шкант 8×30 у края
 * полки — Базис даёт полные 21 мм).
 */
function inMaterial(poly, voids, x, y) {
  if (!pointInPolygon(poly, x, y)) return false;
  for (const v of voids || []) {
    if (!pointInPolygon(v.poly, x, y)) continue;
    if (distToPolygon(v.poly, x, y) > VOID_EDGE_EPS) return false;
  }
  return true;
}

/**
 * Ось сверла и МАТЕРИАЛ вдоль неё: пересечения оси с контуром и выемками
 * (по возрастанию t) и интервалы материала.
 * @returns {{hits: Array, ivals: Array<{t0:number,t1:number}>}}
 */
function axisMaterial(poly, voids, ox, oy, dx, dy) {
  const EPS = 0.05;
  const hits = [];
  for (const h of linePolygon(poly, ox, oy, dx, dy)) hits.push(h);
  for (const v of voids || []) {
    for (const h of linePolygon(v.poly, ox, oy, dx, dy)) hits.push(h);
  }
  hits.sort((a, b) => a.t - b.t);
  const ivals = [];
  let state = inMaterial(poly, voids, ox - 1e4 * EPS * dx, oy - 1e4 * EPS * dy);
  let cur = null;
  for (const h of hits) {
    const after = inMaterial(poly, voids, h.x + EPS * dx, h.y + EPS * dy);
    if (after !== state) {
      if (after) cur = { t0: h.t, t1: Infinity };
      else if (cur) { cur.t1 = h.t; ivals.push(cur); cur = null; }
      state = after;
    }
  }
  if (cur) ivals.push(cur);
  return { hits, ivals };
}

/**
 * Боковое отверстие: сверло идёт ВДОЛЬ панели (в кромку).
 *
 * ГЕОМЕТРИЯ (выведено по корпусу, tools/b3d-side-forensics.mjs + b3d-side-probe.mjs):
 *   сверло — отрезок от детали в направлении флага на длину owner;
 *   материал — контур панели, спроецированный на плоскость, МИНУС выемок пазов
 *   (кромок): см. voidBands — снятая пазом полоса = воздух, сверло входит в
 *   материал позже, глубина короче (АР270-2: 45 ⇒ 33);
 *   отверстие бывает двух видов:
 *     1) деталь стоит НА КРОМКЕ (вход = сама деталь): сверло входит в материал
 *        по ходу флага — отверстие от детали, глубина = owner;
 *     2) деталь ВНУТРИ материала, а сверло пришло снаружи (ось пересекает
 *        контур Позади детали): отверстие от детали, глубина = owner
 *        (пример: MEBCOM1169, панель 53801 — деталь (378;719) в 20 мм от
 *        кромки, сверло вглубь на 13 мм).
 *   Если деталь снаружи, а сверло смотрит на панель: отверстие от точки входа
 *   (пересечение оси с контуром), глубина = owner − расстояние до входа.
 *   Если сверло смотрит ОТ панели (деталь у кромки, флаг наружу) — отверстия нет.
 */
function sideHole(part, rel, dir, poly, R) {
  if (R.sideRule === 'new') {
    const res = sideHoleNew(part, rel, dir, poly, R);
    if (res !== undefined) return res;      // null — отверстия нет (решение принято)
  }
  // ОСНОВНОЕ ПРАВИЛО (прежнее, замерено по корпусу): точка входа — пересечение
  // оси сверла с контуром панели, глубина = owner − расстояние до входа.
  const legacy = legacySide(part, rel, dir, poly, R);
  if (legacy) return legacy;
  if (!R.sideNear) return null;

  const owner = Math.abs(part.depth);
  const dx = dir[0];
  const dy = dir[1];
  const voids = voidsAt(R, rel[2]);
  const { hits, ivals } = axisMaterial(poly, voids, rel[0], rel[1], dx, dy);
  if (!hits.length) return null;
  // деталь внутри материала, материал впереди
  const inside = ivals.find((v) => v.t0 <= 1e-6 && v.t1 > 1e-6);
  if (!inside) return null;
  const behind = -inside.t0;
  if (!(behind > 1e-6)) return null;
  // сверло должно входить в панель через БЛИЖАЙШУЮ к детали кромку:
  // сверло, идущее ВДОЛЬ кромки (LMRF191D1: деталь в 1 мм от кромки, ось
  // параллельна ей), отверстия не даёт.
  const dNear = distToPolygon(poly, rel[0], rel[1]);
  if (behind > dNear + R.sideNearTol) return null;
  const depth = Math.min(owner, inside.t1);
  if (!(depth > 0.01)) return null;
  return { x: rel[0], y: rel[1], depth };
}

/**
 * НОВОЕ ПРАВИЛО бокового сверления (измерено на корпусе):
 *
 *   1) ось сверла должна лежать СТРОГО внутри толщины панели (0 < z < th) —
 *      сверло в плоскости грани — это не отверстие (материала там нет);
 *   2) деталь ВНУТРИ материала и сверло смотрит ВГЛУБЬ ⇒ отверстие ОТ ДЕТАЛИ,
 *      глубина = owner (сверло начато в материале — это и есть присадка);
 *   3) деталь СНАРУЖИ ⇒ точка входа = пересечение оси с контуром «снаружи→внутрь»
 *      по ходу сверла; отверстие есть, только если сверло досягает материала
 *      (owner − расстояние до входа ≥ minReach); глубина = owner.
 *
 * Флаги (перебираются инструментом tools/b3d-side-sweep.mjs):
 *   sideRule='new' — включить правило; sideNeedInsideZ — п.1;
 *   sideInside='detail' — п.2; sideInsideAhead — сколько материала впереди нужно;
 *   sideReach — п.3 (досягаемость); sideEntryBack — допустить вход «против хода»;
 *   sideClipFar — обрезать глубину по дальней грани материала.
 */
function sideHoleNew(part, rel, dir, poly, R) {
  const owner = Math.abs(part.depth);
  const dx = dir[0];
  const dy = dir[1];
  const EPS = 0.05;
  const voids = voidsAt(R, rel[2]);
  // интервалы материала вдоль оси сверла (контур МИНУС выемки пазов)
  const { hits, ivals } = axisMaterial(poly, voids, rel[0], rel[1], dx, dy);
  if (!hits.length) return null;
  // ось сверла строго внутри толщины панели
  if (R.sideNeedInsideZ) {
    const th = R.sideTh || 0;
    if (!(rel[2] > R.sideZIn && rel[2] < th - R.sideZIn)) return null;
  }
  // деталь ВНУТРИ материала (интервал содержит точку детали)
  const inner = ivals.find((v) => v.t0 <= EPS && v.t1 > EPS);
  if (inner) {
    // сверло началось ВНУТРИ материала. Если сверло короче расстояния до кромки
    // (owner < расстояние до входа), Базис сверлит ОТ САМОЙ ДЕТАЛИ (глубина =
    // owner); иначе отверстие идёт от кромки (старое правило).
    const toEntry = -inner.t0;                   // расстояние до кромки сзади
    if (R.sideInside === 'detail' && owner < toEntry - 0.01) {
      const dEdge = distToPolygon(poly, rel[0], rel[1]);
      if (dEdge > R.sideInsideMinEdge
        && owner >= R.sideInsideMinOwner
        && !(R.sideInsideMaxEdge > 0 && dEdge > R.sideInsideMaxEdge)
        && !(R.sideInsideNeedSingle && R.sideSibs > 0)) {
        const depth = R.sideClipFar ? Math.min(owner, inner.t1) : owner;
        if (depth > 0.01) return { x: rel[0], y: rel[1], depth };
      }
      if (R.sideInsideStrict) return null;
    }
    return undefined;                            // кромка — по старому правилу
  }
  // деталь СНАРУЖИ: вход в материал по ходу сверла
  const isEntry = (h) =>
    !inMaterial(poly, voids, h.x - EPS * dx, h.y - EPS * dy) &&
    inMaterial(poly, voids, h.x + EPS * dx, h.y + EPS * dy);
  let entry = null;
  for (const h of hits) if (isEntry(h)) { entry = h; break; }
  if (!entry) return undefined;                  // сверло смотрит от панели
  if (R.sideReach) {
    const toEntry = entry.t;
    if (!(owner - toEntry > R.minReach + 1e-6)) return null;   // не досягает
  }
  return undefined;                              // вход найден — по старому правилу
}

/**
 * Прежнее правило бокового отверстия (для перебора): точка входа — первое
 * пересечение оси с контуром «снаружи→внутрь», при неудаче — последнее
 * обратное пересечение; глубина = owner − расстояние до входа.
 * Именно обратное пересечение давало 79 лишних отверстий.
 */
function legacySide(part, rel, dir, poly, R) {
  const entry = R.sideEntry(poly, rel, dir, voidsAt(R, rel[2]));
  if (!entry) return null;
  if (R.sideOnEdge) {
    const dEdge = Math.hypot(entry.x - rel[0], entry.y - rel[1]);
    if (dEdge > R.sideEdgeEps) return null;
  }
  const depth = R.sideDepth(part.depth, entry, rel, dir, poly);
  if (depth <= 0.01) return null;
  return { x: entry.x, y: entry.y, depth };
}

function drillHoles(panels, parts, rules) {
  const R = { ...DEFAULT_DRILL_RULES, ...(rules || {}) };
  const EPS_SIDE = 0.5;      // допуск «деталь стоит на грани», мм
  const EPS_IN = 0.5;        // шаг проверки «внутри ли панель», мм
  // группы деталей по крепежу — для поиска «зеркальной» пары
  const groups = new Map();
  for (const fp of parts) {
    if (!groups.has(fp.uid)) groups.set(fp.uid, []);
    groups.get(fp.uid).push(fp);
  }
  for (const panel of panels) {
    const th = Math.abs(panel.node.panel.thickness || 16);
    const elems = (panel.node.panel.contour && panel.node.panel.contour.elems) || [];
    const poly = contourPolygon({ chains: chainElems(elems) }, contourArea);
    if (!poly) continue;
    const inv = quatConj(panel.q);
    const holes = [];
    // ВЫЕМКИ ПАЗОВ (кромок) панели — для бокового сверления это воздух:
    // сверло входит в материал позже, глубина короче (АР270-2: 45 ⇒ 33).
    R.sideVoids = voidBands(panel.node.panel.cuts, th);
    for (const fp of parts) {
      const rel = quatRot(inv, fp.p.map((v, i) => v - panel.p[i]));
      if (!(fp.part.r > 0) || !(Math.abs(fp.part.depth) > 0)) continue;   // вырожденная деталь
      const dir = drillDirOf(fp, inv);
      if (dir) {
        const dz = dir[2];
        if (Math.abs(dz) > 0.9) {
          // --- сверление ПЕРПЕНДИКУЛЯРНО панели: через грань ---
          if (R.modeMin && !(fp.part.mode >= R.modeMin)) continue;   // деталь не «сверлит»
          const grp = groups.get(fp.uid) || [fp];
          const mirror = R.mirrorMax ? mirrorOf(fp, grp, R.mirrorMax, {
            th,
            eps: R.faceEpsIn,
            across: !!R.mirrorAcross,
            relZ: () => rel[2],
            relOf: (other) => quatRot(inv, other.p.map((v, i) => v - panel.p[i])),
          }) : null;
          const hole = R.faceHole(fp.part, rel, dir, th, R, mirror);
          if (!hole) continue;
          if (!pointInPolygon(poly, rel[0], rel[1])) {
            // Центр сверла вне контура, но круг радиуса r частично заходит на
            // панель — отверстие частично вычитается (BREP режет пересечение).
            const dEdge = distToPolygon(poly, rel[0], rel[1]);
            if (!(dEdge <= fp.part.r)) continue;
          }
          holes.push(mkHole(rel, 0, 0, hole.dz, fp, hole.z, hole.depth, th));
        } else if (Math.abs(dz) < 0.1) {
          // --- сверление ВДОЛЬ панели: вход В КРОМКУ ---
          if (rel[2] < -EPS_SIDE || rel[2] > th + EPS_SIDE) continue;  // не в толще панели
          R.sideTh = th;
          const grp = groups.get(fp.uid) || [fp];
          R.sideSibs = grp.length - 1;               // прочие детали той же формы
          const side = R.sideHole
            ? R.sideHole(fp.part, rel, dir, poly, R)
            : legacySide(fp.part, rel, dir, poly, R);
          if (!side) continue;
          holes.push(mkHole([side.x, side.y, rel[2]], dir[0], dir[1], 0, fp, rel[2], side.depth, 0));
        }
        continue;
      }
      // --- флагов направления нет: определяем направление геометрически ---
      // сверло идёт вдоль продольной оси крепежа, в ту сторону, где материал
      const axisX = quatRot(inv, quatRot(fp.q, [1, 0, 0]));
      const sx = sideSign(poly, rel, axisX);
      if (sx) {
        const c = drillIntoPanel([axisX[0] * sx, axisX[1] * sx, axisX[2] * sx], poly, rel, th, fp);
        if (c) holes.push(c);
      }
    }
    if (holes.length) {
      panel.node.panel.holes = R.append
        ? (panel.node.panel.holes || []).concat(holes)
        : holes;
    }
  }
}

/**
 * Правила движка сверления (переопределяются в инструментах перебора).
 * В production используются значения по умолчанию — они выведены по корпусу
 * (tools/b3d-missing-forensics.mjs + tools/b3d-drill-rules-sweep.mjs).
 */
export const DEFAULT_DRILL_RULES = {
  /** Точка входа бокового отверстия (сверло вдоль панели) — прежнее правило. */
  sideEntry: entryPoint,
  /** Боковое отверстие: сверло вглубь материала (см. sideHole). */
  sideHole,
  /**
   * Максимальное расстояние от детали до входа сверла в материал для
   * бокового отверстия «от детали», мм (0 — без ограничения).
   */
  sideBehindMax: 0,
  /**
   * Боковое отверстие «от детали»: сверло входит в панель через БЛИЖАЙШУЮ
   * к детали кромку (расстояние от детали до контура сравнивается с
   * расстоянием до точки входа сверла). Сверло, идущее ВДОЛЬ кромки, отверстия
   * не даёт.
   *
   * Замерено по корпусу: правило чинит 20 отверстий MEBCOM1169, но добавляет
   * 46 лишних — поэтому выключено (см. tools/b3d-side-forensics.mjs).
   */
  sideNear: false,
  /** Допуск сравнения «вход через ближайшую кромку», мм. */
  sideNearTol: 1,
  /**
   * Правило бокового сверления: 'legacy' (прежнее) или 'new'.
   * Новое (замерено на корпусе): деталь ВНУТРИ материала + сверло вглубь ⇒
   * отверстие ОТ ДЕТАЛИ; деталь снаружи ⇒ вход по ходу сверла с проверкой
   * досягаемости; ось сверла — строго внутри толщины панели.
   */
  sideRule: 'new',
  /** Новое правило: отверстие от детали, когда деталь внутри материала. */
  sideInside: 'detail',
  /** Новое правило: сколько материала впереди нужно (0 — не проверять), мм. */
  sideInsideAhead: 0,
  /** Новое правило: минимальное расстояние от детали до кромки (0 — не проверять). */
  sideInsideMinEdge: 0,
  /** Новое правило: максимальное расстояние от детали до кромки (0 — не проверять). */
  sideInsideMaxEdge: 0,
  /** Новое правило: минимальная длина сверла для «отверстия от детали», мм. */
  sideInsideMinOwner: 2,
  /** Новое правило: отверстие от детали — только для формы из ОДНОЙ детали. */
  sideInsideNeedSingle: true,
  /** Новое правило: если условия «отверстие от детали» не выполнены — отверстия нет. */
  sideInsideStrict: false,
  /** Новое правило: ось сверла строго внутри толщины панели. */
  sideNeedInsideZ: false,
  /** Допуск «ось сверла внутри толщины», мм. */
  sideZIn: 0.01,
  /** Новое правило: сверло должно досягать материала (minReach). */
  sideReach: true,
  /** Новое правило: допустить вход «против хода сверла». */
  sideEntryBack: false,
  /** Новое правило: обрезать глубину по дальней грани материала. */
  sideClipFar: false,
  /** Перпендикулярная присадка: грань входа, направление и глубина (см. faceHole). */
  faceHole,
  /**
   * Минимальная ДОСЯГАЕМОСТЬ сверла (мм): сверло должно реально дойти до
   * материала. Замерено по корпусу: при reach ≤ 0.5 мм отверстия нет ни в одном
   * случае, при reach ≥ 0.7 мм — в 100 % случаев (MEBKOM1247: reach=0.7 мм —
   * отверстие ЕСТЬ, глубина 0.7). Сравнение строгое: reach > minReach ⇒ есть.
   * Порог 0.9 мм был слишком строгим; 0.5 мм даёт на корпусе 100 % полноты
   * без единого лишнего отверстия.
   */
  minReach: 0.5,
  /**
   * Насколько кончик сверла должен ВЫЙТИ за дальнюю грань панели, мм, чтобы
   * сквозной режим (DrillMode=1) дал отверстие при детали ВНУТРИ материала.
   * Замерено: MEBCOM1197 — кончик выходит на 1 мм (отверстие есть);
   * LERCOM1065 — кончик ровно на грани (отверстия нет).
   */
  faceThroughEps: 0.01,
  /**
   * Разворачивать сверло, если оно смотрит ОТ панели, а деталь стоит ровно
   * на грани и у формы есть «зеркальная» пара (второй конец того же
   * отверстия — по другую сторону панели).
   *
   * Механизм найден на скрытом навесе «LIBRA H2» (MEBCOM1169): деталь формы
   * стоит на верхней грани и смотрит вверх, а её зеркальный конец — на 39 мм
   * ниже панели; Базис сверлит от верхней грани вниз на 13 мм.
   * Замерено по корпусу: чинит 80 отверстий, не добавляя ни одного лишнего
   * (204 → 124 не найденных при неизменных 103 лишних).
   */
  flip: true,
  /** Сквозной режим детали: отверстие насквозь (глубина = толщина панели). */
  throughInside: true,
  /** Сквозной режим: сверло должно дойти до дальней грани плиты. */
  throughSpan: true,
  /** Грань входа = БЛИЖАЙШАЯ к детали (знак флага не учитывается). */
  nearFace: false,
  /** Максимальное расстояние между концами «зеркальной» пары, мм (0 — не искать). */
  mirrorMax: 60,
  /**
   * «Зеркальная» пара должна лежать ПО ДРУГУЮ СТОРОНУ панели: деталь на
   * верхней грани — зеркало ниже нижней грани (и наоборот). Именно так
   * отличается присадочное отверстие скрытого навеса «LIBRA H2» (сверлится)
   * от «своего» отверстия фурнитуры (не сверлится).
   */
  mirrorAcross: true,
  /** Сверлить только детали с 9-м полем (DrillMode) — прочие = свои отверстия. */
  requireMode: false,
  /** Допуск «деталь стоит на грани панели», мм (внутрь материала). */
  faceEpsIn: 0.25,
  /** Минимальный DrillMode детали, который сверлится (0 — не фильтровать). */
  modeMin: 0,
  /** То же для бокового (в кромку) сверления. */
  sideModeMin: 0,
  /** Боковое отверстие — только если деталь стоит на контуре панели. */
  sideOnEdge: false,
  /** Допуск «деталь на контуре», мм. */
  sideEdgeEps: 0.6,
  /** Обрезать глубину по толщине панели (true), а не отбрасывать деталь. */
  clipDepth: true,
  /**
   * Глубина бокового отверстия: сверло должно дойти до точки входа (иначе
   * отверстия нет), а глубина отсчитывается ОТ ТОЧКИ ВХОДА и равна owner.
   * Замерено: 173 расхождения глубины боковых отверстий в корпусе — все по
   * этому правилу (Базис глубину по дальней грани не обрезает).
   */
  sideDepth: (owner, entry, rel, dir, poly) => {
    const own = Math.abs(owner);
    const dxe = entry.x - rel[0];
    const dye = entry.y - rel[1];
    const toEntry = Math.hypot(dxe, dye);
    // Вход ВПЕРЕДИ детали по ходу сверла ⇒ сверло начато СНАРУЖИ материала:
    // отверстие идёт от точки входа до кончика ⇒ глубина = owner − toEntry.
    // Замерено: MEBCOM1217 (owner=39, до входа 0.25 ⇒ Базис 38.75),
    // LPPF503 (owner=10, до входа 3.5 ⇒ Базис 6.5).
    if (dxe * dir[0] + dye * dir[1] > 0) return own - toEntry;
    // Вход ПОЗАДИ ⇒ сверло начато ВНУТРИ материала: прежнее правило (вход сзади,
    // сверло до него не достаёт ⇒ отверстия нет; иначе глубина = owner).
    if (!(own - toEntry > 0.01)) return own - toEntry;
    // Отверстие идёт ОТ ВХОДА (кромки) ДО КОНЧИКА сверла ⇒ глубина = owner +
    // расстояние от входа до детали: деталь стоит чуть ВНУТРИ материала, а
    // Базис меряет глубину от поверхности, а не от детали (АР270-2, панель 12:
    // owner 35, деталь на 0.0169 мм от кромки ⇒ Базис 35.0169).
    return own + toEntry;
  },
};

/**
 * Точка входа бокового отверстия (вариант «снаружи→внутрь»): пересечение,
 * на котором материал переходит извне внутрь по ходу сверла; если деталь
 * внутри панели — последнее такое пересечение против хода.
 * Материал = контур МИНУС выемок пазов (кромок): сверло, начатое в выемке,
 * входит в материал позже (АР270-2: шкант 8×45 ⇒ вход на 12 мм глубже края).
 */
function entryPoint(poly, rel, dir, voids) {
  const hits = [];
  for (const h of linePolygon(poly, rel[0], rel[1], dir[0], dir[1])) hits.push(h);
  for (const v of voids || []) {
    for (const h of linePolygon(v.poly, rel[0], rel[1], dir[0], dir[1])) hits.push(h);
  }
  hits.sort((a, b) => a.t - b.t);
  const EPS = 0.05;
  const isEntry = (h) =>
    !inMaterial(poly, voids, h.x - EPS * dir[0], h.y - EPS * dir[1]) &&
    inMaterial(poly, voids, h.x + EPS * dir[0], h.y + EPS * dir[1]);
  for (const h of hits) if (isEntry(h)) return h;
  for (let i = hits.length - 1; i >= 0; i--) if (isEntry(hits[i])) return hits[i];
  return null;
}

/**
 * Отверстие по заданному направлению сверления: перпендикулярно панели —
 * через грань, параллельно — в кромку. null, если сверло не входит в материал.
 */
function drillIntoPanel(dir, poly, rel, th, fp) {
  const EPS_SIDE = 0.5;
  const EPS_IN = 0.5;
  const dz = dir[2];
  if (Math.abs(dz) > 0.9) {
    const z0 = dz > 0 ? 0 : th;
    if (Math.abs(rel[2] - z0) > EPS_SIDE) return null;
    if (!pointInPolygon(poly, rel[0], rel[1])) return null;
    const depth = Math.abs(fp.part.depth);
    if (depth > th + 0.01) return null;
    return mkHole(rel, 0, 0, dz > 0 ? 1 : -1, fp, z0, depth, th);
  }
  if (Math.abs(dz) >= 0.1) return null;                 // не вдоль и не поперёк панели
  if (rel[2] < -EPS_SIDE || rel[2] > th + EPS_SIDE) return null;
  const entry = entryPoint(poly, rel, dir);
  if (!entry) return null;
  const depth = Math.abs(fp.part.depth);
  return mkHole([entry.x, entry.y, rel[2]], dir[0], dir[1], 0, fp, rel[2], depth, 0);
}

/**
 * Знак направления сверления вдоль оси крепежа: в какую сторону от детали
 * лежит материал панели. Возвращает +1 / −1 либо 0, если определить нельзя.
 */
function sideSign(poly, rel, axis) {
  const inside = (s) => pointInPolygon(poly, rel[0] + s * 0.5 * axis[0], rel[1] + s * 0.5 * axis[1]);
  if (inside(1)) return 1;
  if (inside(-1)) return -1;
  const hits = linePolygon(poly, rel[0], rel[1], axis[0], axis[1]);
  const fwd = hits.find((h) => h.t > 0.01);
  const back = hits.find((h) => h.t < -0.01);
  if (fwd && !back) return 1;
  if (back && !fwd) return -1;
  return 0;
}

/**
 * Направление сверления детали формы в системе панели.
 *
 * Флаги детали кодируют ОСЬ и ЗНАК сверления в системе крепежа, причём
 * строго ПОЗИЦИОННО (см. roles.js → catalogParts):
 *   флаг[0] → ось X крепежа (продольная), флаг[1] → ось Y, флаг[2] → ось Z.
 * Знак флага = знак направления. Имена флагов плящут по файлам, поэтому
 * ориентируемся на позицию, а не на имя.
 */
function drillDirOf(fp, inv) {
  const flags = fp.part.flags;
  let axis = null; let sign = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(flags[i]) > 0.5) { axis = i; sign = flags[i] > 0 ? 1 : -1; break; }
  }
  if (axis === null) return null;
  const a = quatRot(inv, quatRot(fp.q, [axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0]));
  return [a[0] * sign, a[1] * sign, a[2] * sign];
}

/**
 * Запись отверстия в формате model.xml (<h>).
 *
 * КООРДИНАТЫ (x, y, z) и ВЕКТОР НАПРАВЛЕНИЯ (dx, dy, dz) НЕ округляются:
 * Базис отдаёт скрипту полную точность (проверено по его model.xml — координаты
 * отверстий пишутся с точностью до 2 знаков, а не до 3). Округление до 3 знаков
 * ломало значения на границе «.xx5»: 1288.1249841647 → 1288.125, и последующее
 * округление скрипта (DXF_to_CNC.js, f2 = 2 знака) давало 1288.13 вместо
 * 1288.12 — расхождение 0,01 мм в готовом DXF (АР270-2, панели 41/42).
 * Длины (d, r, depth) округляются — это величины из каталога форм и вычислений
 * по выемкам, там шум float'а не влияет на результат.
 */
function mkHole(rel, dx, dy, dz, fp, z0, depth, rest) {
  return {
    x: rel[0],
    y: rel[1],
    z: z0,
    dx,
    dy,
    dz,
    d: round3(fp.part.r * 2),
    depth: round3(depth),
    r: round3(fp.part.r),
    mode: dz !== 0 && depth >= rest - 0.5 ? 1 : 2,
    src: 'engine',
    fast: fp.uid,
    name: fp.name,
    _part: fp.partIndex,
  };
}

/**
 * Данные фурнитуры для отрисовки (тип 'fastener').
 *
 * В .b3d геометрии самой фурнитуры нет — она лежит в библиотеке .fr3d; зато
 * есть ФОРМА СВЕРЛЕНИЯ: у каждого крепежа одна или несколько деталей (ось
 * сверла, радиус, глубина). Это и есть точная посадка крепежа ⇒ по ней
 * вьювер рисует условное тело (цилиндр по оси сверла).
 *
 * drill[i] = { x, y, z — точка детали в системе крепежа; r — радиус;
 *              depth — глубина сверления; axis — ось сверла (0=X,1=Y,2=Z);
 *              sign — направление; mode — режим (1 сквозной, 2 глухой) }
 */
function fastenerFast(node, parts) {
  const drill = (parts || []).map((p) => {
    let axis = -1, sign = 1;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(p.flags[i]) > 0.5) { axis = i; sign = p.flags[i] > 0 ? 1 : -1; break; }
    }
    return {
      x: round3(p.x), y: round3(p.y), z: round3(p.z),
      r: round3(p.r), depth: round3(p.depth),
      axis, sign, mode: p.mode || 0,
    };
  });
  const out = { mat: node.name, art: node.artPos || '', drill };
  // Исходная запись формы (замороженная в JSON-безопасное дерево) + снимок
  // сверления на момент чтения: seed-писатель вставит запись ЦЕЛИКОМ с родным
  // ключом (ключ = хеш содержимого — синтез в Базисе мёртв), а снимок отличит
  // «правки сверления не было» от правки.
  if (parts && parts.formRec) {
    out.formRec = freezeRec(parts.formRec);
    out.drill0 = drill.map((d) => ({ ...d }));
  }
  return out;
}

/** Типы узлов, у которых в Базисе есть «салонный тип» (salonType). */
const SALON_TYPES = new Set(['block', 'asm', 'asmkit', 'fastener']);

/**
 * Общий узел дерева (не панель): тип по коду класса, локальные pos/quat,
 * uid/artPos/desig по порядковым ролям, пользовательские свойства, дети.
 */
function plainNode(rec, classmap, plan) {
  const type = (classmap && classmap[signatureOf(rec)]) || objectType(rec) || 'object';
  const meta = metaOf(rec);
  const node = {
    type,
    name: nameOf(rec, type),
    pos: (() => { const p = posComponents(posKid(rec)); return { x: round3(p.x), y: round3(p.y), z: round3(p.z) }; })(),
    quat: quatOf(rec),
    children: [],
  };
  const uid = uidOf(rec);
  if (uid !== undefined) node.uid = uid;
  // ресайз эластичного блока: локальный сдвиг узла (в системе родителя)
  if (plan && uid !== undefined) {
    const sh = plan.shift.get(String(uid));
    if (sh) {
      node.pos = {
        x: round3(node.pos.x + sh[0]),
        y: round3(node.pos.y + sh[1]),
        z: round3(node.pos.z + sh[2]),
      };
    }
  }
  if (meta.artPos !== undefined) node.artPos = meta.artPos;
  if (meta.desig !== undefined) node.desig = meta.desig;
  // ЭЛАСТИЧНЫЙ ОБЪЕКТ: секущие плоскости.
  // Плоскость = {axis:0=X|1=Y|2=Z, pos:мм (в ЛОКАЛЬНОЙ системе объекта,
  // вдоль его локальной оси), weight}.
  // Эластичными могут быть не только блоки: в эталоне <elastic> встречается
  // у block, asm и asmkit (замерено по корпусу) — поэтому проверяем все три.
  // В .b3d вес плоскости не сериализуется ⇒ 1 (в model.xml — атрибут w).
  if (type === 'block' || type === 'asm' || type === 'asmkit') {
    const planes = elasticPlanesOf(rec);
    if (planes.length) {
      node.elastic = {
        planes: planes.map((p) => ({
          axis: p.axis, pos: round3(p.pos), recurse: p.recurse, weight: 1,
        })),
      };
    }
  }
  // тело-экструзия (профиль): сечение + длина протяжки (знак — направление)
  if (type === 'extrusion') {
    const body = bodyOf(rec);
    if (body) {
      node.body = {
        contour: contourFromPrims(body.prims),
        thick: round3(body.length),
      };
      if (body.mat !== undefined) {
        const m = splitNameArt(String(body.mat));
        node.body.mat = m.name;
        if (m.art) node.body.matArt = m.art;
      }
    }
  }
  // ТЕЛО ПО ТРАЕКТОРИИ (класс 2001): профиль + траектория (два blob'а записи).
  // Разделение — по габариту, материал — строка с «\r» (roles.js → trajBodyOf).
  if (type === 'trajbody' || type === 'groove') {
    const body = trajBodyOf(rec);
    if (body) {
      if (type === 'groove') node.typeCode = 4006;
      node.body = {
        prof: contourFromPrims(body.prof),
        traj: contourFromPrims(body.traj),
      };
      if (body.mat !== undefined) {
        const m = splitNameArt(String(body.mat));
        node.body.mat = m.name;
        if (m.art) node.body.matArt = m.art;
      }
    }
  }
  // ТЕЛО ВРАЩЕНИЯ (класс 2002 «Вращение»): единственный blob — профиль;
  // рендер — build.js → bodyMesh('rotbody') LatheGeometry вокруг Y.
  if (type === 'rotbody') {
    const body = bodyOf(rec);
    if (body) {
      node.body = { contour: contourFromPrims(body.prims) };
      if (body.mat !== undefined) {
        const sp = splitNameArt(String(body.mat));
        node.body.mat = sp.name;
        if (sp.art) node.body.matArt = sp.art;
      }
    }
  }
  // ЧЕРТЁЖНЫЕ тела: габаритная рамка/линия (limits), размер (size3d),
  // отрезок (line3d), контур-текст (contour3d).
  // Правила — по ПОЗИЦИИ полей (names пляшут), см. roles.js → limitsDims/sizeDims/linePoints.
  if (type === 'limits') {
    const d = limitsDims(rec);
    if (d) {
      node.body = { w: round3(d.w), h: round3(d.h), d: round3(d.d) };
      // ресайз: габаритная рамка растёт на дельту по своей оси
      if (plan && uid !== undefined) {
        const g = plan.grow.get(String(uid));
        if (g) {
          node.body[g.dim] = round3(node.body[g.dim] + g.delta);
          if (g.origin && (g.origin[0] || g.origin[1] || g.origin[2])) {
            node.pos = {
              x: round3(node.pos.x + g.origin[0]),
              y: round3(node.pos.y + g.origin[1]),
              z: round3(node.pos.z + g.origin[2]),
            };
          }
        }
      }
      node.draft = 'limits';
    }
  } else if (type === 'size3d') {
    const d = sizeDims(rec);
    if (d) {
      node.body = { size: round3(d.size), len: round3(d.len), val: round3(d.val) };
      node.draft = 'size3d';
    }
  } else if (type === 'line3d') {
    const p = linePoints(rec);
    if (p) {
      node.body = {
        line: {
          p1: { x: round3(p.p1.x), y: round3(p.p1.y), z: round3(p.p1.z) },
          p2: { x: round3(p.p2.x), y: round3(p.p2.y), z: round3(p.p2.z) },
        },
      };
      node.draft = 'line3d';
    }
  } else if (type === 'contour3d') {
    const prims = contourBlobOf(rec);
    if (prims && prims.length) {
      node.body = { contour: contourFromPrims(prims) };
      node.draft = 'contour3d';
    }
  }
  // видимость: атрибут visible есть у КАЖДОГО узла model.xml (см. roles.visibleAttr)
  node.visible = visibleAttr(rec, type);
  const props = propsOf(rec);
  if (props.length) node.props = props;
  return node;
}

/**
 * Сбор модели: дерево узлов + контекст движка сверления.
 *
 * Возвращает узлы дерева и — для инструментов анализа — панели и детали
 * форм крепежа в МИРОВЫХ рамках (те же, что считает движок сверления).
 * Вынесено из toViewerModel, чтобы сверка отверстий с эталоном
 * (tools/b3d-hole-relation.mjs) работала с production-геометрией,
 * а не с её копией.
 */
export function collectModel(roots, opts = {}) {
  const classmap = opts.classmap || null;
  const ulog = opts.unknownLog || null;      // журнал неизвестных сущностей
  const fileName = opts.fileName || '';
  const rootKids = ((roots && roots[0] && roots[0].kids) || []);
  const mi = modelRootIndex(roots, opts);
  const branch = mi >= 0 ? rootKids[mi] : null;

  // журнал: корневые ветки, которых ридер не знает (не ветка модели и не
  // служебная из NON_MODEL_ROOTS) — кандидаты на исследование. Имя ветки —
  // собственное (rec.name); первая строка-ребёнок (nameKid) —fallback: у
  // «DateTimeLastSaved» ребёнок Model="Model" давал ложное «model».
  // Безымянные скаляры (счётчики, bigint) и формульные ветки F<hash> —
  // служебные, не журналируются (замер корпуса report4: 100 % таких веток).
  if (ulog) {
    const branchName = (rec) => {
      const n = rec.name || '';
      if (n) return String(n).toLowerCase();
      const nk = nameKid(rec);
      return String((nk && nk.v) || '').toLowerCase();
    };
    const isServiceBranch = (rec) => {
      const n = branchName(rec);
      if (!n) return !((rec.kids || []).length);   // безымянный скаляр — служебный
      return NON_MODEL_ROOTS.has(n) || /^f\d+$/.test(n);
    };
    rootKids.forEach((rec, i) => {
      if (i === mi) return;
      if (isServiceBranch(rec)) return;
      const n = branchName(rec);
      ulog.add('rootBranch', '#' + i + (n ? ' «' + n + '»' : ''), { file: fileName, name: n || ('#' + i), parent: 'root' });
    });
  }

  // Носители front/tex по ФАЙЛУ: имена u8-полей пляшут от файла к файлу,
  // поэтому их подбирает статистика записей-панелей модели (roles.js).
  const carriers = frontTexCarriers(roots, opts);

  // План ресайза эластичного блока (src/b3d/elastic.js): сдвиг плоскостей,
  // локальные сдвиги узлов, рост габаритов limits, растяжение контуров панелей.
  const plan = opts.elastic || null;
  if (plan && plan.planes) {
    for (const p of plan.planes) if (p.cutsKid) p.cutsKid.v = p.newPos;
  }

  const counters = { panels: 0, cuts: 0, nodes: 0, butts: 0, fasteners: 0, holes: 0 };
  let preCounter = 0;           // индекс узла в порядке обхода «до детей» (pre-order)

  // --- движок сверления: каталог форм крепежа + мировые рамки ---
  const catalog = fastenerCatalog(roots);
  const fastParts = [];     // детали форм в мире: {uid, part, p, q}
  const panelList = [];     // панели с мировыми рамками: {node, q, p}

  /** Рекурсивная сборка узла: дети — из поля-списка. */
  const build = (rec, parentQ, parentP, parentType) => {
    const type = objectType(rec);
    if (!type) return null;
    // журнал: код класса вне CLASS_TYPES — неизвестная сущность
    if (ulog && type === 'object') {
      const nk = nameKid(rec);
      ulog.add('objType', String(classCodeOf(rec)), {
        file: fileName,
        name: (nk && nk.v) || rec.name || '',
        parent: parentType || 'root',
      });
    }
    const pre = preCounter++;
    counters.nodes++;
    // мировая рамка узла (для движка сверления)
    const q = quatMul(parentQ, quatArr(quatOf(rec)));
    const pp = posComponents(posKid(rec));
    const p = quatRot(parentQ, [pp.x, pp.y, pp.z]).map((v, i) => v + parentP[i]);
    // детали объекта
    const lk = childListKid(rec);
    const kidNodes = [];
    if (lk) {
      for (const c of lk.kids) {
        const n = build(c, q, p, type);
        if (n) kidNodes.push(n);
      }
    }
    if (type === 'panel') {
      const panel = buildPanel(rec);
      // растяжение контура панели по правилу ресайза («за плоскостью — +delta»)
      const puid = uidOf(rec);
      if (plan && puid !== undefined) {
        const sc = plan.scale.get(String(puid));
        if (sc) {
          panel.contour = applyPanelScale(panel.contour, sc);
          const bb = localBBox(panel.contour);
          panel.contourBB = { x0: bb.x0, y0: bb.y0, x1: bb.x1, y1: bb.y1 };
        }
        const sh = plan.shift.get(String(puid));
        if (sh) {
          panel.pos = { x: panel.pos.x + sh[0], y: panel.pos.y + sh[1], z: panel.pos.z + sh[2] };
        }
      }
      counters.panels++;
      counters.cuts += panel.cuts.length;
      const node = panelNode(rec, panel, classmap, kidNodes, carriers);
      if (node.panel.butts) counters.butts += node.panel.butts.length;
      panelList.push({ node, q, p, pre });
      return node;
    }
    let drillParts = null;
    if (type === 'fastener') {
      counters.fasteners++;
      // форма крепежа: по хеш-ссылке (Weight/Contour) либо по имени
      const parts = formPartsOf(catalog, rec, opts.formLink);
      drillParts = (parts && parts.length) ? parts : null;
      if (parts && parts.length) {
        const uid = uidOf(rec);
        const fName = nameOf(rec, type);
        parts.forEach((part, partIndex) => {
          const wp = quatRot(q, [part.x, part.y, part.z]).map((v, i) => v + p[i]);
          // p0 — мировое положение крепежа (начало его СК): движок сверления
          // строит сверло по ОСИ детали, а точка крепления задаёт грань входа.
          // partIndex — обратная связь отверстия с fast.drill[partIndex]:
          // правка глубины/диаметра отверстия меняет форму фурнитуры.
          fastParts.push({ uid, name: fName, part, partIndex, p: wp, q, p0: p.slice() });
        });
      }
    }
    const node = plainNode(rec, classmap, plan);
    if (type === 'fastener') node.fast = fastenerFast(node, drillParts);
    node.children = kidNodes;
    return node;
  };

  const children = [];
  if (branch) {
    for (const c of branch.kids || []) {
      const n = build(c, [0, 0, 0, 1], [0, 0, 0], 'model');
      if (n) children.push(n);
    }
  }

  return { children, panelList, fastParts, counters, catalog, branch };
}

/**
 * Дерево записей → модель вьюера (структура parse.js/model.xml).
 *
 * ДЕРЕВО. Модель — не плоский список панелей, а дерево объектов: ветка
 * модели (ребёнок корня № 4) содержит записи-объекты, чьи дети лежат в
 * поле-списке (имя пляшет: sign / Data / …). Тип узла — по коду класса
 * (4002=панель, 1005=блок, 1001=ограничение, 1002=слой, 3001=фурнитура,
 * 2004=экструзия, 4004/4001=сборки). Позиции и повороты — ЛОКАЛЬНЫЕ
 * (как в XML-выгрузке): мировое положение собирает three.js при вложении
 * узлов друг в друга (build.js: THREE.Group на каждый узел).
 *
 * opts.classmap — per-file карта «сигнатура полей → тип узла» (S1.8);
 * opts.modelRoot — индекс ребёнка корня с деревом модели (по умолчанию 4);
 * opts.drillRules — переопределение правил движка сверления (инструменты
 *   перебора вариантов; по умолчанию DEFAULT_DRILL_RULES).
 */
export function toViewerModel(roots, opts = {}) {
  let records = 0;
  let named = 0;
  const stack = [];
  for (let i = roots.length - 1; i >= 0; i--) stack.push(roots[i]);
  while (stack.length) {
    const r = stack.pop();
    records++;
    const kids = r.kids || [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    if (nameKid(r)) named++;
  }

  const { children, panelList, fastParts, counters } = collectModel(roots, opts);

  // отверстия: считаем движком сверления (в .b3d их нет)
  if (fastParts.length && panelList.length) {
    drillHoles(panelList, fastParts, opts.drillRules);
    for (const pl of panelList) counters.holes += (pl.node.panel.holes || []).length;
  }

  // габарит модели — по восстановленным панелям (в локальных координатах узла)
  let gmin = { x: 0, y: 0, z: 0 };
  let gmax = { x: 0, y: 0, z: 0 };
  if (children.length) {
    gmin = { x: Infinity, y: Infinity, z: Infinity };
    gmax = { x: -Infinity, y: -Infinity, z: -Infinity };
    const visit = (n) => {
      if (n.gsize) {
        gmin = {
          x: Math.min(gmin.x, n.pos.x), y: Math.min(gmin.y, n.pos.y), z: Math.min(gmin.z, n.pos.z),
        };
        gmax = {
          x: Math.max(gmax.x, n.pos.x + n.gsize.x), y: Math.max(gmax.y, n.pos.y + n.gsize.y), z: Math.max(gmax.z, n.pos.z + n.gsize.z),
        };
      }
      for (const c of n.children || []) visit(c);
    };
    for (const n of children) visit(n);
  }

  const rootRec = roots[0] || null;
  const meta = modelMeta(roots);
  const rootName = meta ? meta.name : (rootRec ? (nameKid(rootRec) ? nameKid(rootRec).v : rootRec.name) : 'Model');
  // Мета вьюера из анонимной записи (viewer-meta.js): suppression обработок,
  // эскиз панели — Базис её не читает, наш reader восстанавливает по uid.
  applyViewerMeta(rootRec, children);
  return {
    root: {
      type: 'model',
      name: rootName,
      uid: 1, // uid корня в b3d не выражен; в XML-выгрузке он всегда 1
      pos: { x: 0, y: 0, z: 0 },
      quat: { x: 0, y: 0, z: 0, w: 1 },
      gmin,
      gmax,
      children,
      // видимость: атрибут visible есть у КАЖДОГО узла model.xml, включая корень
      visible: visibleAttr(rootRec, 'model'),
      ...(meta && meta.desig ? { desig: meta.desig } : {}),
    },
    extras: {
      records,
      panels: counters.panels,
      nodes: counters.nodes,
      fasteners: counters.fasteners,
      holes: counters.holes,
      butts: counters.butts,
      cuts: counters.cuts,
      unknown: Math.max(0, named - counters.nodes),
    },
  };
}

export { PANEL_CLASS_CODE, contourFromPrims, faceHole, drillDirOf, thicknessOf, drillHoles, entryPoint, sideHole };
