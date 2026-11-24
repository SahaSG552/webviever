// src/furn/scheme.js — СХЕМА КРЕПЕЖА.
//
// Схема — блок, внутри которого лежит набор fastener-узлов (шканты,
// эксцентрики, конфирматы…), а не панелей. Такой блок задаёт рисунок
// присадки: основной крепёж + сопутствующие детали.
//
// Параметры схемы:
//   • отступ основного крепежа от начала/конца блока;
//   • максимальный шаг (по нему считается количество: 500/50+50 → 2,
//     700/50+50 → 3 при шаге 300);
//   • режим шага: равные доли или кратно 32 мм.
//
// Функции чистые (кроме layoutScheme, которая меняет дерево): их можно
// прогонять в тестах без сцены и DOM.

import { nextUid } from '../treeops.js';

const clone = (o) => JSON.parse(JSON.stringify(o));

function descendants(node, out = []) {
  for (const c of node.children || []) { out.push(c); descendants(c, out); }
  return out;
}

function directFasteners(node) {
  return (node.children || []).filter(c => c && c.type === 'fastener');
}

function hasPanel(node) {
  return descendants(node).some(c => c && c.panel);
}

/** Блок-схема: есть fastener-дети и ни одной панели внутри. */
export function isFastenerScheme(node) {
  if (!node || node.type !== 'block' || !node.children) return false;
  return directFasteners(node).length > 0 && !hasPanel(node);
}

/**
 * Разметка схем в модели: каждому блоку-схеме ставится node.scheme.kind:
 *   • 'linear' — крепёж лежит ВДОЛЬ ОДНОЙ ЛИНИИ (растяжение — только по ней);
 *   • 'kit'    — без выраженной линии (петли+ручка): не растягивается вовсе.
 * Линия — ось наибольшего разброса позиций прямых fastener-детей; поперечный
 * разброс не должен превышать 60 мм (крепёж одного стыка разнесён по толщине
 * панели: эксцентрик 16 + шкант 8 мм — это поперечник, а не вторая ось).
 * Вызывается один раз при импорте (.b3d/XML) и после установки схемы —
 * дальше все проверки опираются на метку, а не на эвристику по позициям.
 * @returns {number} сколько блоков помечено
 */
export function markSchemes(root) {
  if (!root) return 0;
  let n = 0;
  (function walk(node) {
    if (!node) return;
    if (isFastenerScheme(node) && !(node.scheme && node.scheme.kind)) {
      const fs = directFasteners(node);
      const spread = [0, 1, 2].map(a =>
        Math.max(...fs.map(f => Number([f.pos?.x, f.pos?.y, f.pos?.z][a]) || 0))
        - Math.min(...fs.map(f => Number([f.pos?.x, f.pos?.y, f.pos?.z][a]) || 0)));
      const line = spread.indexOf(Math.max(...spread));
      const cross = Math.max(...spread.filter((_, i) => i !== line));
      node.scheme = { ...(node.scheme || {}) };
      node.scheme.kind = cross <= 60 ? 'linear' : 'kit';
      if (node.scheme.kind === 'linear') node.scheme.axis = line;
      else delete node.scheme.axis;
      n++;
    }
    for (const c of node.children || []) walk(c);
  })(root);
  return n;
}

/** Габарит схемы в её ЛСК по limits-детям (pos + body w/h/d). */
export function schemeSpan(node) {
  if (!node) return null;
  const lims = descendants(node).filter(c => c && c.type === 'limits' && c.body);
  const cand = [];
  for (const l of lims) {
    const pos = l.pos || {};
    const b = l.body || {};
    const dims = [Math.abs(Number(b.w) || 0), Math.abs(Number(b.h) || 0), Math.abs(Number(b.d) || 0)];
    for (let ax = 0; ax < 3; ax++) {
      const len = dims[ax];
      if (!(len > 0)) continue;
      const p = Number([pos.x, pos.y, pos.z][ax]) || 0;
      cand.push({ axis: ax, len, min: Math.min(p, p + len), max: Math.max(p, p + len) });
    }
  }
  if (!cand.length) {
    const fs = directFasteners(node);
    if (!fs.length) return null;
    const pts = [0, 1, 2].map(ax => fs.map(f => Number([f.pos?.x, f.pos?.y, f.pos?.z][ax]) || 0));
    let best = 0, bestSpan = -Infinity;
    for (let ax = 0; ax < 3; ax++) {
      const s = Math.max(...pts[ax]) - Math.min(...pts[ax]);
      if (s > bestSpan) { bestSpan = s; best = ax; }
    }
    return { axis: best, min: Math.min(...pts[best]), max: Math.max(...pts[best]), length: bestSpan };
  }
  // Осей может быть несколько (плоская схема); берём самую длинную.
  cand.sort((a, b) => b.len - a.len);
  const ax = cand[0].axis;
  const same = cand.filter(c => c.axis === ax);
  const min = Math.min(...same.map(c => c.min));
  const max = Math.max(...same.map(c => c.max));
  return { axis: ax, min, max, length: max - min };
}

function posOf(f, axis) {
  return Number([f.pos?.x, f.pos?.y, f.pos?.z][axis]) || 0;
}

function setPosAxis(f, axis, v) {
  f.pos = f.pos || { x: 0, y: 0, z: 0 };
  if (axis === 0) f.pos.x = v;
  else if (axis === 1) f.pos.y = v;
  else f.pos.z = v;
}

/** Основной крепёж: fastener-ы с самой богатой формой сверления. */
export function schemeMainFasteners(node) {
  const fs = directFasteners(node);
  if (!fs.length) return [];
  const want = node && node.scheme ? node.scheme.mainName : null;
  if (want) {
    const named = fs.filter(f => f.name === want);
    if (named.length) return named;
  }
  const score = f => (f.fast && Array.isArray(f.fast.drill)) ? f.fast.drill.length : 0;
  const max = Math.max(...fs.map(score));
  let main = fs.filter(f => score(f) === max);
  // Все формы пустые (крышки/кронштейны) — берём первый тип, чтобы схема
  // всё равно имела опорный крепёж.
  if (!main.length) main = fs.slice(0, 1);
  return main;
}

/** Текущие/заданные параметры схемы (без мутаций). */
export function schemeInfo(node) {
  if (!isFastenerScheme(node)) return null;
  const span = schemeSpan(node);
  const main = schemeMainFasteners(node);
  if (!span || !main.length) return null;
  const cfg = node.scheme || {};
  let ax = span.axis;
  if (Number.isInteger(cfg.axis) && cfg.axis >= 0 && cfg.axis < 3) {
    // ось размечена при импорте (markSchemes): линии крепежа доверяем
    // больше, чем габариту limits (у «фас» с петлями limits длиннее поперёк)
    ax = cfg.axis;
    if (ax !== span.axis) {
      const ps = directFasteners(node).map(f => posOf(f, ax));
      span.axis = ax;
      span.min = Math.min(...ps);
      span.max = Math.max(...ps);
      span.length = span.max - span.min;
    }
  }
  const sorted = main.slice().sort((a, b) => posOf(a, ax) - posOf(b, ax));
  const count = sorted.length;
  const first = posOf(sorted[0], ax);
  const last = posOf(sorted[count - 1], ax);
  const offsetStart = Number.isFinite(Number(cfg.offsetStart)) ? Number(cfg.offsetStart) : (first - span.min);
  const offsetEnd = Number.isFinite(Number(cfg.offsetEnd)) ? Number(cfg.offsetEnd) : (span.max - last);
  const curStep = count > 1 ? (last - first) / (count - 1) : 0;
  // Без явного «шага» берём не текущий пролёт (иначе 500→700 при шаге 400
  // количество не менялось), а разумный максимум: не больше 300 мм.
  const autoStep = curStep > 0 ? Math.min(curStep, 300) : 300;
  const step = Number.isFinite(Number(cfg.step)) && Number(cfg.step) > 0 ? Number(cfg.step) : autoStep;
  const countParam = Number.isFinite(Number(cfg.count)) && Number(cfg.count) >= 1 ? Math.round(Number(cfg.count)) : null;
  const names = [...new Set(directFasteners(node).map(f => f.name).filter(Boolean))];
  const mainName = sorted[0].name || '';
  return {
    axis: ax, span, main: sorted, count, countParam, autoCount: count,
    kind: cfg.kind || 'linear',
    mainName, auxNames: names.filter(n => n !== mainName),
    offsetStart: Math.max(0, offsetStart),
    offsetEnd: Math.max(0, offsetEnd),
    step, stepMode: cfg.stepMode === 'grid32' ? 'grid32' : 'equal',
    curStep,
  };
}

/**
 * Смещения сопутствующих деталей относительно их основного крепежа ДО
 * упругого ресайза: после деформации их нужно вернуть к тем же offset-ам.
 * @returns {Object<string, Array<{uid:string, off:number[]}>>}
 */
export function schemeOffsets(node) {
  const info = schemeInfo(node);
  if (!info) return {};
  const ax = info.axis;
  const mainSet = new Set(info.main);
  const out = {};
  for (const m of info.main) out[String(m.uid)] = [];
  for (const f of directFasteners(node)) {
    if (mainSet.has(f)) continue;
    let bi = 0, bd = Infinity;
    for (let i = 0; i < info.main.length; i++) {
      const d = Math.abs(posOf(f, ax) - posOf(info.main[i], ax));
      if (d < bd) { bd = d; bi = i; }
    }
    const m = info.main[bi];
    out[String(m.uid)].push({
      uid: String(f.uid),
      off: [posOf(f, 0) - posOf(m, 0), posOf(f, 1) - posOf(m, 1), posOf(f, 2) - posOf(m, 2)],
    });
  }
  return out;
}

/** Целевые позиции основного крепежа по длине схемы. */
export function schemeTargets(info) {
  if (!info || !info.span) return [];
  const { span, offsetStart, offsetEnd, step, stepMode } = info;
  const start = span.min + Math.max(0, offsetStart);
  const end = span.max - Math.max(0, offsetEnd);
  const avail = end - start;
  if (!(avail > 0.001)) return [start];
  const maxStep = Math.max(1, Number(step) || 300);
  const forced = Number.isFinite(Number(info.countParam)) && Number(info.countParam) >= 1 ? Math.round(Number(info.countParam)) : null;
  let n = forced != null ? Math.max(1, forced) : Math.max(2, Math.round(avail / maxStep) + 1);
  // слишком большой шаг для короткой схемы — оставляем два крепежа по краям
  if (n < 2 && forced == null) n = 2;
  if (n === 1) return [start];
  if (stepMode === 'grid32') {
    const raw = avail / (n - 1);
    const st = Math.max(32, Math.round(raw / 32) * 32);
    const out = [];
    for (let i = 0; i < n; i++) out.push(start + i * st);
    // последний не должен выйти за пределы; если вылез — уменьшаем шаг
    if (out[out.length - 1] > end + 0.001 && n > 2) {
      n -= 1;
      const st2 = Math.max(32, Math.floor((avail / (n - 1)) / 32) * 32);
      out.length = 0;
      for (let i = 0; i < n; i++) out.push(start + i * st2);
    }
    return out;
  }
  const st = avail / (n - 1);
  return Array.from({ length: n }, (_, i) => start + i * st);
}

/**
 * Разложить схему: подвинуть основные fastener-ы и связанные с ними
 * сопутствующие детали, добавить/убрать группы при изменении количества.
 * @returns {{added:string[],removed:string[],positions:number[],count:number}|null}
 */
export function layoutScheme(root, node, opts = {}) {
  // КОМПЛЕКТ (петли + ручка, «фас») не растягивается: у него нет линии,
  // раскладка сломала бы позиции петель. Возвращаем null — вызывающий
  // оставляет крепёж как есть.
  if (node && node.scheme && node.scheme.kind === 'kit') return null;
  const info = schemeInfo(node);
  if (!info) return null;
  const cfg = { ...(node.scheme || {}), ...opts };
  const merged = { ...info, ...cfg };
  const targets = schemeTargets(merged);
  const ax = info.axis;
  const fs = directFasteners(node);
  const mainSet = new Set(info.main);
  const groups = info.main.map(m => ({ main: m, secondary: [], offsets: [] }));
  const captured = opts.offsetsByUid || null;
  for (const f of fs) {
    if (mainSet.has(f)) continue;
    // сопутствующая деталь едет со своим основным крепежом; для клонов
    // принадлежность зафиксирована маркером _schemeMain (иначе после
    // повторного layout клон прилипает к соседней группе).
    let bi = -1;
    if (f._schemeMain != null) {
      const mi = info.main.findIndex(m => String(m.uid) === String(f._schemeMain));
      if (mi >= 0) bi = mi;
    }
    if (bi < 0) {
      let bd = Infinity;
      for (let i = 0; i < info.main.length; i++) {
        const d = Math.abs(posOf(f, ax) - posOf(info.main[i], ax));
        if (d < bd) { bd = d; bi = i; }
      }
    }
    groups[bi].secondary.push(f);
    const main = info.main[bi];
    const cap = captured && captured[String(main.uid)]
      ? captured[String(main.uid)].find(x => x.uid === String(f.uid))
      : null;
    groups[bi].offsets.push(cap ? cap.off.slice() : null);
  }

  const added = [], removed = [];
  const want = targets.length;

  // лишние группы — с конца (внешний край), чтобы сохранить начало схемы
  while (groups.length > want) {
    const g = groups.pop();
    for (const f of [g.main, ...g.secondary]) {
      const i = (node.children || []).indexOf(f);
      if (i >= 0) node.children.splice(i, 1);
      if (f.uid != null) removed.push(String(f.uid));
    }
  }

  // недостающие — клонируем последнюю группу; uid выдаём последовательно,
  // пока клоны ещё не в дереве (иначе main и secondary получают один uid).
  while (groups.length < want) {
    const tpl = groups[groups.length - 1] || groups[0];
    if (!tpl) break;
    let next = nextUid(root);
    const copy = (src) => {
      const c = clone(src);
      c.uid = next++;
      delete c._health;
      delete c._fastHealth;
      delete c._lostParts;
      return c;
    };
    const mainCopy = copy(tpl.main);
    mainCopy._schemeMain = String(mainCopy.uid);
    // offset клона — из шаблона ДО перемещения (captured может отсутствовать
    // для деталей, добавленных в этой же операции).
    const flatCap = (uid) => {
      for (const arr of Object.values(captured || {})) {
        const hit = (arr || []).find(x => x.uid === String(uid));
        if (hit) return hit.off;
      }
      return null;
    };
    const cloneOffsets = tpl.secondary.map((f, si) => {
      const cap = flatCap(f.uid) || (tpl.offsets && tpl.offsets[si]);
      if (cap) return cap.slice();
      return [posOf(f, 0) - posOf(tpl.main, 0), posOf(f, 1) - posOf(tpl.main, 1), posOf(f, 2) - posOf(tpl.main, 2)];
    });
    const g = { main: mainCopy, secondary: tpl.secondary.map(copy), offsets: cloneOffsets };
    for (const sec of g.secondary) sec._schemeMain = String(mainCopy.uid);
    node.children = node.children || [];
    node.children.push(mainCopy, ...g.secondary);
    added.push(String(mainCopy.uid));
    groups.push(g);
  }

  // После добавления в конец порядок мог перестать соответствовать оси —
  // сортируем группы по текущей позиции, чтобы цели шли слева направо.
  groups.sort((a, b) => posOf(a.main, ax) - posOf(b.main, ax));

  // перемещаем группы на целевые позиции
  for (let i = 0; i < groups.length && i < targets.length; i++) {
    const g = groups[i];
    const old = posOf(g.main, ax);
    const delta = targets[i] - old;
    const mp = [posOf(g.main, 0), posOf(g.main, 1), posOf(g.main, 2)];
    setPosAxis(g.main, ax, targets[i]);
    mp[ax] = targets[i];
    g.secondary.forEach((f, si) => {
      const off = g.offsets && g.offsets[si];
      if (off) {
        f.pos = f.pos || { x: 0, y: 0, z: 0 };
        f.pos.x = mp[0] + off[0]; f.pos.y = mp[1] + off[1]; f.pos.z = mp[2] + off[2];
      } else setPosAxis(f, ax, posOf(f, ax) + delta);
    });
  }

  node.scheme = {
    ...(node.scheme || {}),
    offsetStart: Math.max(0, Number(merged.offsetStart) || 0),
    offsetEnd: Math.max(0, Number(merged.offsetEnd) || 0),
    step: Math.max(1, Number(merged.step) || 300),
    stepMode: merged.stepMode === 'grid32' ? 'grid32' : 'equal',
  };
  return { added, removed, positions: targets, count: groups.length, axis: ax };
}
