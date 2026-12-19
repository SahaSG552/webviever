// src/b3d/save.js — сохранение модели в .b3d и проверка round-trip.
//
// Зачем отдельный слой: UI («Сохранить»), движок скриптов и тесты должны
// получать один и тот же результат. Здесь же — правило «не меняли — отдаём
// исходные байты» и семантическая сверка «импорт == сохранение» по мировым
// рамкам панелей/крепежа (writer разворачивает блоки в плоскую ветку модели).
//
// Модуль чистый ESM: браузер + node-тесты.

import { writeTemplateB3d } from './template-save.js';
import { readB3dSync } from './readb3d.js';
import { writeNativeB3d, nativeToViewerModel, isNativeContainer } from './native-doc.js';
import { quatArr, quatMul, quatRot } from './xform.js';
import { sketchToJson } from '../sketch/persist.js';

const EPS = 1e-4;

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function fmt(v) {
  return Math.abs(v) < 1e-9 ? '0' : String(Math.round(v * 10000) / 10000);
}

/**
 * Байты .b3d для модели.
 *
 * @param {object} model {root, file, article}
 * @param {object} [opts]
 * @param {Uint8Array|null} [opts.template] исходный .b3d (шапка/превью/журнал)
 * @param {Array|null} [opts.journal] записи истории для Front/CuttingInfo
 * @param {string} [opts.name] имя для шапки синтезированного контейнера
 * @param {boolean} [opts.dirty=true] false + template ⇒ исходный файл байт-в-байт
 * @param {Uint8Array|null} [opts.thumb] PNG-превью изделия (кадр сцены) —
 *   подменяет превью шаблона, иначе в файле остаётся картинка чужой модели
 * @returns {{bytes: Uint8Array, reused: boolean, panelCount: number|null, fastenerCount: number|null, forms: number|null}}
 */
/**
 * Что теряется при записи выбранным путём — посчитать ДО записи и честно
 * показать пользователю/агенту, а не писать молча (аудит: нативный writer
 * терял параметры пазов, пластики, привязку кромок к граням).
 * Патч-путь сохраняет записи шаблона как есть ⇒ потерь из этого списка нет.
 */
export function collectSaveLosses(model, mode = 'native') {
  if (mode !== 'native') return [];
  const losses = [];
  const root = model && model.root;
  if (!root) return losses;
  const { panels } = flatten(root);
  const tagOf = (n) => `«${n.artPos || ''} ${n.name || ''}`.trim() + '»';
  const walkAll = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.notes) losses.push(`узел ${tagOf(n)}: примечания не записаны`);
    if (Array.isArray(n.props) && n.props.length) losses.push(`узел ${tagOf(n)}: свойства (${n.props.length}) не записаны`);
    if (Array.isArray(n.addm) && n.addm.length) losses.push(`узел ${tagOf(n)}: доп. материалы (${n.addm.length}) не записаны`);
    if (n.bend) losses.push(`узел ${tagOf(n)}: загиб не записан`);
    for (const c of n.children || []) walkAll(c);
  };
  walkAll(root);
  for (const { node } of panels) {
    const p = node.panel;
    const tag = `панель ${tagOf(node)}`;
    if (Array.isArray(p.plastics) && p.plastics.length) {
      losses.push(`${tag}: пластики (${p.plastics.length}) не записаны`);
    }
    if (p.bend) losses.push(`${tag}: загиб панели не записан`);
    const cutIdx = (p.butts || []).filter((b) => b && num(b.cutIndex, -1) >= 0);
    if (cutIdx.length) losses.push(`${tag}: кромок с привязкой к грани (контур выреза) — ${cutIdx.length}`);
    for (const c of p.cuts || []) {
      if (!c) continue;
      const fields = [];
      for (const f of ['pname', 'psign', 'signformula', 'frag']) {
        if (c[f]) fields.push(f);
      }
      for (const f of ['off', 'off2', 'ang', 'r']) {
        if (num(c[f]) !== 0) fields.push(f);
      }
      if (c.ptype != null && num(c.ptype) !== 0) fields.push('ptype');
      if (fields.length) {
        losses.push(`${tag}: паз «${c.name || c.sign || '?'}» — параметры не записаны (${fields.join(', ')})`);
      }
    }
  }
  return losses;
}

export function saveB3dBytes(model, opts = {}) {
  const template = opts.template || null;
  const dirty = opts.dirty !== false;
  if (template && !dirty) {
    return {
      bytes: template,
      reused: true,
      mode: 'patch',
      losses: [],
      panelCount: null,
      fastenerCount: null,
      forms: null,
    };
  }
  // Путь записи: 'patch' — патч исходного payload шаблона (verbatim-сохранение
  // всего, что writer не моделирует); без шаблона патч недоступен — честно
  // падаем в нативный путь и говорим об этом в losses.
  const wantPatch = opts.mode === 'patch';
  const mode = wantPatch && template ? 'patch' : 'native';
  const losses = collectSaveLosses(model, mode);
  if (wantPatch && !template) {
    losses.push('патч недоступен без исходного .b3d — записан нативным путём');
  }
  if (mode === 'patch') {
    const res = writeTemplateB3d(model, template, { journal: opts.journal || null, thumb: opts.thumb || null });
    // writeTemplateB3d возвращает исходный контейнер, если payload не изменился
    // (правки только в полях, которых в .b3d нет) — это и есть reused.
    return { ...res, forms: res.forms ?? null, reused: res.bytes === template, mode, losses };
  }
  // Нативный документ (контракт InsightBazis, подтверждён живым Базисом):
  // панель Obj/4002 с пазами/кромками, присадка Obj/3001 с отверстиями,
  // def в FurnList с габаритами. Это единственный путь, при котором Базис
  // видит machining и габариты фурнитуры (шаблонный патч их терял).
  // Без шаблона — ВСЕГДА нативный writer: writeModelB3d пишет присадку только
  // формами из библиотеки (совпадение по хешу), теряя drill остального крепежа
  // (эталон AB2: модель из model.xml, 37 присадок → 2 defs).
  const nat = writeNativeB3d(model, { name: opts.name || 'model.b3d', thumb: opts.thumb || null });
  return {
    bytes: nat.bytes,
    warnings: nat.warnings || [],
    reused: false,
    mode,
    losses,
    panelCount: null,
    fastenerCount: null,
    forms: null,
  };
}

/** Мировые рамки + плоский список объектов — та же конвенция, что у writer. */
function flatten(root) {
  const panels = [];
  const fasteners = [];
  const meshes = [];
  const walk = (node, parentQ, parentP) => {
    if (!node || typeof node !== 'object') return;
    const q = quatMul(parentQ, quatArr(node.quat));
    const lp = node.pos || {};
    const p = quatRot(parentQ, [num(lp.x), num(lp.y), num(lp.z)]).map((v, i) => v + parentP[i]);
    const world = {
      pos: { x: p[0], y: p[1], z: p[2] },
      quat: { x: q[0], y: q[1], z: q[2], w: q[3] },
    };
    if (node.panel && node.panel.contour) panels.push({ node, world });
    else if (node.type === 'fastener' || (node.fast && node.fast.drill)) fasteners.push({ node, world });
    if (node.type === 'importmesh' && node.body) meshes.push(node.body);
    for (const c of node.children || []) walk(c, q, p);
  };
  walk(root, [0, 0, 0, 1], [0, 0, 0]);
  return { panels, fasteners, meshes };
}

function sameNum(errors, tag, a, b, eps = EPS) {
  if (Math.abs(num(a) - num(b)) > eps) {
    errors.push(`${tag}: ${fmt(num(a))} → ${fmt(num(b))}`);
  }
}

function samePose(errors, tag, a, b, posEps = EPS) {
  for (const k of ['x', 'y', 'z']) sameNum(errors, `${tag}.pos.${k}`, a.pos[k], b.pos[k], posEps);
  for (const k of ['x', 'y', 'z', 'w']) sameNum(errors, `${tag}.quat.${k}`, a.quat[k], b.quat[k], 1e-6);
}

function samePt(errors, tag, a, b) {
  if (!a || !b) { errors.push(`${tag}: нет точки`); return; }
  sameNum(errors, `${tag}.x`, a.x, b.x);
  sameNum(errors, `${tag}.y`, a.y, b.y);
}

function sameContour(errors, tag, a, b, fillOk = false) {
  const ea = (a && a.elems) || [];
  const eb = (b && b.elems) || [];
  if (ea.length !== eb.length) {
    // Заполнение (0 → N) — не потеря: writer материализует траекторию паза
    // из прямоугольника, контур сечения — из под-объекта параметров. Потеря —
    // только когда элементы ИСЧЕЗАЮТ.
    if (fillOk && ea.length === 0) return;
    errors.push(`${tag}: элементов ${ea.length} → ${eb.length}`);
    return;
  }
  for (let i = 0; i < ea.length; i++) {
    const x = ea[i], y = eb[i];
    const et = `${tag}[${i}]`;
    if (x.t !== y.t) { errors.push(`${et}: тип ${x.t} → ${y.t}`); continue; }
    // КООРДИНАТЫ сверяем всегда. Раньше проверялись только тип и число
    // элементов — сдвиг контура на 5 мм проходил как «ok», и потеря геометрии
    // при сохранении оставалась незамеченной.
    // Радиус и углы дуги НЕ сверяем: ридер выводит их из центра и концов
    // (r = |p1 − c|, a1/a2 — строкой с 3 знаками), это производные величины.
    if (x.t === 'line' || x.t === 'arc') {
      samePt(errors, `${et}.p1`, x.p1, y.p1);
      samePt(errors, `${et}.p2`, x.p2, y.p2);
    }
    if (x.t === 'arc' || x.t === 'circle') samePt(errors, `${et}.c`, x.c, y.c);
    if (x.t === 'circle') sameNum(errors, `${et}.r`, x.r, y.r);
    if (x.t === 'arc' && !!x.dir !== !!y.dir) errors.push(`${et}: направление дуги`);
  }
}

function samePanels(errors, warnings, a, b, native = false, posEps = EPS) {
  if (!a || !b) {
    errors.push('панель отсутствует после перезаписи');
    return;
  }
  const na = a.node, nb = b.node;
  const tag = `панель «${na.name || ''}»`;
  if (nb.name !== na.name) errors.push(`${tag}: имя «${na.name}» → «${nb.name}»`);
  if ((nb.panel.mat || '') !== (na.panel.mat || '')) errors.push(`${tag}: материал`);
  sameNum(errors, `${tag}.thickness`, na.panel.thickness, nb.panel.thickness);
  // front/tex в модели из model.xml приходят СТРОКАМИ (атрибуты XML) —
  // сверяем численно, иначе «front 2 → 2» ложно блокирует сохранение.
  if (num(na.panel.front, 2) !== num(nb.panel.front, 2)) errors.push(`${tag}: front ${na.panel.front} → ${nb.panel.front}`);
  // tex теперь пишется в нативный .b3d полем TexDir (домен fto*, сверён по
  // RTTI LibKernel3D 0x1766baa и кластеру полей 0x1773bb4: Thick→TexDir→
  // TexAngle→FrontFace) — расхождение блокирует сохранение, как остальные.
  if (num(na.panel.tex, 0) !== num(nb.panel.tex, 0)) {
    errors.push(`${tag}: ориентация текстуры ${na.panel.tex} → ${nb.panel.tex}`);
  }
  // мета вьюера: matColor/visible восстанавливаются каналом ViewerMeta
  if ((na.panel.matColor || '') !== (nb.panel.matColor || '')) {
    errors.push(`${tag}: matColor «${na.panel.matColor || ''}» → «${nb.panel.matColor || ''}»`);
  }
  if ((num(na.visible, 1) === 0) !== (num(nb.visible, 1) === 0)) {
    errors.push(`${tag}: видимость ${na.visible} → ${nb.visible}`);
  }
  samePose(errors, tag, a.world, b.world, posEps);
  sameContour(errors, `${tag}.contour`, na.panel.contour, nb.panel.contour);

  // Мета вьюера (viewer-meta.js): suppression обработок и эскиз панели
  // восстанавливаются из анонимной записи — тоже часть round-trip.
  const supOf = (n) => (n.features && Array.isArray(n.features.suppressed) ? n.features.suppressed : []).map(String).join(',');
  const sa = supOf(na), sb = supOf(nb);
  if (sa !== sb) errors.push(`${tag}: suppressed «${sa}» → «${sb}»`);
  const ska = na.panel.sketch ? sketchToJson(na.panel.sketch) : '';
  const skb = nb.panel.sketch ? sketchToJson(nb.panel.sketch) : '';
  if (ska !== skb) errors.push(`${tag}: sketch потерян при сохранении`);

  const ca = na.panel.cuts || [];
  const cb = nb.panel.cuts || [];
  if (ca.length !== cb.length) errors.push(`${tag}: пазов ${ca.length} → ${cb.length}`);
  for (let i = 0; i < Math.min(ca.length, cb.length); i++) {
    const x = ca[i], y = cb[i];
    const ct = `${tag}.паз[${i}]`;
    if ((y.name || '') !== (x.name || '')) errors.push(`${ct}: имя`);
    if ((y.sign || '') !== (x.sign || '')) errors.push(`${ct}: знак`);
    sameNum(errors, `${ct}.thick`, x.thick, y.thick);
    // w/d: у пазов БЕЗ под-объекта параметров ридер даёт 0/0 (габарит живёт
    // в профиле — adapter.cutDims требует ptype 1|2). Seed-запись приносит
    // параметры из шаблона ⇒ «0 → 4/8» — заполнение, а не потеря; потеря —
    // только X → 0. Проверяем несимметрично.
    // w/d у нативного контракта не пишутся — Базис строит паз по профилю,
    // а w/d вьюера могут приходить из поля-толщины ⇒ на нативном пути
    // расхождение — предупреждение.
    const wdErrors = native ? warnings : errors;
    if (num(x.w) !== 0 || num(y.w) === 0) sameNum(wdErrors, `${ct}.w`, x.w, y.w);
    if (num(x.d) !== 0 || num(y.d) === 0) sameNum(wdErrors, `${ct}.d`, x.d, y.d);
    sameContour(errors, `${ct}.prof`, x.prof, y.prof);
    sameContour(errors, `${ct}.traj`, x.traj, y.traj, true);
  }

  const ba = na.panel.butts || [];
  const bb = nb.panel.butts || [];
  if (ba.length !== bb.length) errors.push(`${tag}: кромок ${ba.length} → ${bb.length}`);
  for (let i = 0; i < Math.min(ba.length, bb.length); i++) {
    const x = ba[i], y = bb[i];
    const bt = `${tag}.кромка[${i}]`;
    if ((y.mat || '') !== (x.mat || '')) errors.push(`${bt}: материал`);
    if ((y.sign || '') !== (x.sign || '')) errors.push(`${bt}: знак`);
    sameNum(errors, `${bt}.thick`, x.thick, y.thick);
    sameNum(errors, `${bt}.width`, x.width, y.width);
    if (num(y.elem) !== num(x.elem)) errors.push(`${bt}: элемент`);
    if (num(y.cutIndex, -1) !== num(x.cutIndex, -1)) {
      // У нативного Butt нет слота грани (контракт InsightBazis: Elem задаёт
      // элемент контура) — потеря cutIndex на нативном пути неустранима.
      (native ? warnings : errors).push(`${bt}: грань ${fmt(num(x.cutIndex, -1))} → ${fmt(num(y.cutIndex, -1))}`);
    }
  }
}

/** Сверление в мире: позиция = якорь + M(quat)·p, направление = M(quat)·ось·знак. */
function holeWorld(world, h) {
  const ax = Math.round(num(h.axis, -1));
  const dir = [0, 0, 0];
  if (ax >= 0 && ax < 3) dir[ax] = num(h.sign, 1) < 0 ? -1 : 1;
  const q = quatArr(world.quat);
  const p = quatRot(q, [num(h.x), num(h.y), num(h.z)]).map((v, i) => v + [world.pos.x, world.pos.y, world.pos.z][i]);
  return { p, d: quatRot(q, dir) };
}

function sameFasteners(errors, warnings, a, b, posEps = EPS) {
  if (!a || !b) {
    errors.push('крепёж отсутствует после перезаписи');
    return;
  }
  const na = a.node, nb = b.node;
  const tag = `крепёж «${na.name || ''}»`;
  if (nb.name !== na.name) errors.push(`${tag}: имя «${na.name}» → «${nb.name}»`);
  const da = (na.fast && na.fast.drill) || [];
  const db = (nb.fast && nb.fast.drill) || [];
  if (da.length !== db.length) {
    if (db.length === 0) {
      // Честный отказ writer'а: донора формы в библиотеке/каталоге нет —
      // крепёж пишется без ссылки на форму и в Базисе не сверлит. Это
      // предупреждение, а не потеря: геометрия в модели осталась.
      if (warnings) warnings.push(`${tag}: сверлений ${da.length} не записано — форма сверления не найдена (в Базисе без сверления)`);
    } else {
      errors.push(`${tag}: деталей формы ${da.length} → ${db.length}`);
    }
  }
  // Сверления сверяем В МИРЕ: якорь скриптового крепежа может быть
  // перепривязан под донора формы (ригидный подбор), тогда локальные
  // координаты/поза закономерно меняются — физика сверления нет.
  let holesWorldOk = da.length === db.length;
  for (let i = 0; i < Math.min(da.length, db.length); i++) {
    const x = da[i], y = db[i];
    const dt = `${tag}.форма[${i}]`;
    sameNum(errors, `${dt}.r`, x.r, y.r);
    sameNum(errors, `${dt}.depth`, x.depth, y.depth);
    // режим 0/undefined («не задан») == глухое (2): нативный writer пишет
    // DrillMode 1/2, источник может нести 0
    const xm = num(x.mode) === 1 ? 1 : 2;
    const ym = num(y.mode) === 1 ? 1 : 2;
    if (ym !== xm) errors.push(`${dt}: режим ${x.mode} → ${y.mode}`);
    const wa = holeWorld(a.world, x), wb = holeWorld(b.world, y);
    for (let j = 0; j < 3; j++) {
      if (Math.abs(wa.p[j] - wb.p[j]) > EPS) errors.push(`${dt}: позиция (мир) ${fmt(wa.p[j])} → ${fmt(wb.p[j])}`);
      if (Math.abs(wa.d[j] - wb.d[j]) > EPS) errors.push(`${dt}: направление (мир) ${fmt(wa.d[j])} → ${fmt(wb.d[j])}`);
    }
    if (holesWorldOk && (Math.abs(wa.p[0] - wb.p[0]) > EPS || Math.abs(wa.p[1] - wb.p[1]) > EPS || Math.abs(wa.p[2] - wb.p[2]) > EPS
      || Math.abs(wa.d[0] - wb.d[0]) > EPS || Math.abs(wa.d[1] - wb.d[1]) > EPS || Math.abs(wa.d[2] - wb.d[2]) > EPS)) holesWorldOk = false;
  }
  if (da.length !== db.length) holesWorldOk = false;
  // Позу сверяем, только если сверления в мире не совпали «сами» — иначе это
  // наш перепривязанный якорь (ригидный донор), а не расхождение.
  if (!holesWorldOk) samePose(errors, tag, a.world, b.world, posEps);
}

/**
 * Прочитать сохранённые байты и сверить семантику с моделью-источником.
 * Сравниваются все поддерживаемые writer'ом сущности: панели (контур, пазы,
 * кромки, материал, толщина, front/tex, мировые рамки) и крепёж (форма
 * сверления + мировые рамки). Крепёж/панели сравниваются по порядку DFS —
 * writer сохраняет его.
 *
 * @returns {{ok: boolean, errors: string[], panels: number, fasteners: number, bytes: number}}
 */
export function verifyB3dRoundTrip(model, bytes, opts = {}) {
  const errors = [];
  const warnings = [];
  let back;
  let native = false;
  try {
    // Нативный контейнер читается своим ридером (дерево потоков, не записи);
    // префикс магии общий со старым BZ85 (<256 полей ⇒ байт 8 = 0x00) — при
    // неудаче честно падаем в старый разбор.
    if (opts.native === false) {
      back = readB3dSync(bytes, { native: false }).model;
    } else if (isNativeContainer(bytes)) {
      try {
        back = nativeToViewerModel(bytes).model;
        native = true;
      } catch (e) {
        back = readB3dSync(bytes).model;
      }
    } else {
      back = readB3dSync(bytes).model;
    }
  } catch (e) {
    return { ok: false, errors: ['не удалось прочитать сохранённый .b3d: ' + (e && e.message ? e.message : e)], warnings: [], panels: 0, fasteners: 0, bytes: bytes.length };
  }
  const A = flatten(model && model.root);
  const B = flatten(back && back.root);
  if (A.panels.length !== B.panels.length) {
    errors.push(`панелей ${A.panels.length} → ${B.panels.length}`);
  }
  if (A.fasteners.length !== B.fasteners.length) {
    errors.push(`крепежа ${A.fasteners.length} → ${B.fasteners.length}`);
  }
  const n = Math.min(A.panels.length, B.panels.length);
  // Шаблонный writer квантует позиции до 0.001 мм (round3) — для патч-пути
  // вызывающий передаёт posEps=1e-3, иначе сравнение 1e-4 блокировало бы
  // каждое патч-сохранение на микронном шуме.
  const posEps = Number(opts.posEps) > 0 ? Number(opts.posEps) : EPS;
  for (let i = 0; i < n; i++) samePanels(errors, warnings, A.panels[i], B.panels[i], native, posEps);
  const m = Math.min(A.fasteners.length, B.fasteners.length);
  for (let i = 0; i < m; i++) sameFasteners(errors, warnings, A.fasteners[i], B.fasteners[i], posEps);
  // importmesh (10000): TriData/Edges — сырые блобы, обязаны переживать
  // round-trip байт-в-байт (§b3d/tridata.js)
  if (A.meshes.length !== B.meshes.length) {
    errors.push(`importmesh ${A.meshes.length} → ${B.meshes.length}`);
  }
  const k = Math.min(A.meshes.length, B.meshes.length);
  for (let i = 0; i < k; i++) {
    const a = A.meshes[i], b = B.meshes[i];
    const cmp = (x, y, what) => {
      if (!x && !y) return;
      if (!x || !y || x.length !== y.length || Buffer.compare(Buffer.from(x), Buffer.from(y)) !== 0) {
        errors.push(`importmesh[${i}]: ${what} не совпал байт-в-байт`);
      }
    };
    cmp(a.blobRaw, b.blobRaw, 'TriData');
    cmp(a.edgesRaw, b.edgesRaw, 'Edges');
  }
  // Параметры изделия (§header.js): name — наименование, code — артикул,
  // order — заказ, fileType. Нативный writer пишет их в Article
  // (TFurnArticleB: Name/Code/ShortSign/OrderName/FileType).
  const aa = (model && model.article) || {};
  const ba = (back && back.article) || {};
  const an = String(aa.name || ''), bn = String(ba.name || '');
  if (an && bn && an !== bn) errors.push(`article.name «${an}» → «${bn}»`);
  const ac = String(aa.code || ''), bc = String(ba.code || '');
  if (ac && ac !== bc) errors.push(`article.code «${ac}» → «${bc}»`);
  const ao = String(aa.order || aa.orderName || aa.OrderName || aa.orderNumber || aa.OrderNumber || aa.Order || ''), bo = String(ba.order || '');
  if (ao && ao !== an && ao !== bo) errors.push(`article.order «${ao}» → «${bo}»`);
  const af = String(aa.fileType || ''), bf = String(ba.fileType || '');
  if (af && bf && af !== bf) errors.push(`article.fileType «${af}» → «${bf}»`);
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    panels: B.panels.length,
    fasteners: B.fasteners.length,
    bytes: bytes.length,
  };
}
