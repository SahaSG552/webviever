import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import { primExtent } from '../src/b3d/geom.js';
import { findPanels, isPanelRec, roleMap, edgeListKid, visibleAttr } from '../src/b3d/roles.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const buf = new Uint8Array(fs.readFileSync(path.join(here, '..', 'public', 'samples', 'Test.b3d')));
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const { roots } = parseRecords(payload);

const EPS = 0.01;
const near = (a, b) => Math.abs(a - b) <= EPS;
const maxSideOf = (prims) => {
  const e = primExtent(prims);
  return Math.max(e.x1 - e.x0, e.y1 - e.y0);
};

// Все кандидаты структурного правила. Правило НЕ отделяет панели модели от копий
// журнала операций (раздел Front) и заготовок каталога — на Test.b3d их 189
// (4 панели модели + 185 прочих). Сверка с эталоном ниже — по имени+позиции:
// первая копия в DFS-порядке — панель модели (Value идёт раньше Front).
const candidates = findPanels(roots);

// --- эталон: Test.model.xml (windows-1251; DOMParser в node нет) ---
const xml = new TextDecoder('windows-1251')
  .decode(fs.readFileSync(path.join(here, '..', 'public', 'samples', 'Test.model.xml')));

/** Панели эталона: uid, name, pos, число элементов контура, пазы (prof/traj, эл.). */
function xmlPanels() {
  const out = [];
  for (const m of xml.matchAll(/<node\b([^>]*)>([\s\S]*?)<\/node>/g)) {
    if (!/<panel\b/.test(m[2])) continue;
    const na = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) na[a[1]] = a[2];
    const [x, y, z] = na.pos.split(';').map(Number);
    const cm = /<contour\b[^>]*>([\s\S]*?)<\/contour>/.exec(m[2]);
    const cuts = [];
    for (const cc of m[2].matchAll(/<cut\b([^>]*)>([\s\S]*?)<\/cut>/g)) {
      const ca = {};
      for (const a of cc[1].matchAll(/([\w-]+)="([^"]*)"/g)) ca[a[1]] = a[2];
      const cnt = (tag) => {
        const mm = new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)</' + tag + '>').exec(cc[2]);
        return mm ? (mm[1].match(/<e\b/g) || []).length : 0;
      };
      cuts.push({ name: ca.name, prof: cnt('prof'), traj: cnt('traj') });
    }
    out.push({
      uid: na.uid, name: na.name, pos: { x, y, z },
      contourElems: (cm[1].match(/<e\b/g) || []).length, cuts,
    });
  }
  return out;
}
const refPanels = xmlPanels();

// --- запись панели по эталону (имя + позиция) ---
const recName = (r) => {
  const k = r.kids.find((k2) => (k2.name === 'name' || k2.name === 'Name') && k2.type === 6);
  return k ? k.v : null;
};
const recPos = (r) => {
  const k = r.kids.find((k2) => k2.type === 0 && k2.kids.some((f) => f.name === 'Rx'));
  if (!k) return null;
  const g = (n) => k.kids.find((f) => f.name === n);
  return { x: g('Rx')?.v, y: g('Ry')?.v, z: g('Rz')?.v };
};
/** Первый isPanelRec-кандидат с именем+позицией эталона = панель модели. */
function panelRec(ref) {
  const stack = [...roots].reverse();
  while (stack.length) {
    const r = stack.pop();
    if (isPanelRec(r) && recName(r) === ref.name) {
      const p = recPos(r);
      if (near(p.x, ref.pos.x) && near(p.y, ref.pos.y) && near(p.z, ref.pos.z)) return r;
    }
    for (let i = r.kids.length - 1; i >= 0; i--) stack.push(r.kids[i]);
  }
  return null;
}
const panelOf = (ref) => {
  const r = panelRec(ref);
  return r ? findPanels([r])[0] : null;
};

test('Test.b3d: 4 панели найдены структурно, контуры совпадают с эталоном', () => {
  assert.ok(candidates.length >= 4, `кандидатов: ${candidates.length}`);
  const matched = [];
  for (const ref of refPanels) {
    const p = panelOf(ref);
    assert.ok(p, `панель «${ref.name}» uid=${ref.uid} найдена структурно (pos ${ref.pos.x};${ref.pos.y})`);
    matched.push(p);
    assert.equal(p.name, 'Фронтальная1');
    assert.equal(p.contour.length, ref.contourElems, `contour.length=${p.contour.length}`);
    const w = p.contourBB.x1 - p.contourBB.x0;
    const h = p.contourBB.y1 - p.contourBB.y0;
    assert.ok(near(w, 1100) && near(h, 2000), `bbox ${w.toFixed(2)}×${h.toFixed(2)}`);
  }
  assert.equal(matched.length, 4, 'все 4 панели эталона найдены');
});

test('пазы: prof — маленький blob, traj — большой', () => {
  let total = 0;
  for (const ref of refPanels) {
    const p = panelOf(ref);
    assert.equal(p.cuts.length, ref.cuts.length, `пазов у uid=${ref.uid}: ${p.cuts.length}≠${ref.cuts.length}`);
    p.cuts.forEach((cut, i) => {
      const rc = ref.cuts[i];
      assert.equal(cut.name.split(/\r?\n/)[0], rc.name, `имя паза ${i} uid=${ref.uid}: «${cut.name}»≠«${rc.name}»`);
      assert.equal(cut.prof.length, rc.prof, `prof эл. ${i} uid=${ref.uid}`);
      assert.equal(cut.traj ? cut.traj.length : 0, rc.traj, `traj эл. ${i} uid=${ref.uid}`);
      // prof может быть пуст ([], «траектория без профиля») — габарит сравниваем только когда есть оба
      if (cut.traj && cut.prof.length) {
        assert.ok(maxSideOf(cut.prof) < maxSideOf(cut.traj), `prof < traj у «${cut.name}» uid=${ref.uid}`);
      }
      total++;
    });
  }
  assert.equal(total, 15, 'всего пазов по 4 панелям');

  // traj паза «Goove in slot 4x10» №1 панели 3985 = прямая (0,2000)→(0,0)
  const p3985 = panelOf(refPanels.find((r) => r.uid === '3985'));
  const cut0 = p3985.cuts[0];
  assert.equal(cut0.name, 'Goove in slot 4x10');
  const t = cut0.traj[0];
  assert.equal(t.t, 'line');
  assert.ok(near(t.x1, 0) && near(t.y1, 2000) && near(t.x2, 0) && near(t.y2, 0), `traj=${JSON.stringify(t)}`);
});

test('панель без пазов не теряется', () => {
  // Синтетическая панель без контейнера операций (в Test.b3d у всех панелей есть пазы):
  // name + Author(Rx/Ry/Rz) + замкнутый blob-контур, контейнера нет.
  const lineBlob = (lines) => {
    const blob = new Uint8Array(4 + lines.length * 33);
    new DataView(blob.buffer).setUint32(0, lines.length, true);
    lines.forEach(([x1, y1, x2, y2], i) => {
      const o = 4 + i * 33;
      blob[o] = 0x10;
      const v = new DataView(blob.buffer);
      v.setFloat64(o + 1, x1, true);
      v.setFloat64(o + 9, y1, true);
      v.setFloat64(o + 17, x2, true);
      v.setFloat64(o + 25, y2, true);
    });
    return blob;
  };
  const kid = (name, type, v) => ({ at: 0, idx: 0, name, type, v: v ?? null, raw: null, kids: [] });
  const kidBlob = (name, raw) => ({ at: 0, idx: 0, name, type: 7, v: null, raw, kids: [] });
  const rec = {
    at: 0, idx: 0, name: 'Test', type: 0, v: null, raw: null,
    kids: [
      kid('name', 6, 'Тестовая панель'),
      { at: 0, idx: 0, name: 'Author', type: 0, v: null, raw: null, kids: [kid('Rx', 5, 10), kid('Ry', 5, 20), kid('Rz', 5, 0)] },
      kidBlob('Drawings', lineBlob([[0, 0, 1100, 0], [1100, 0, 1100, 2000], [1100, 2000, 0, 2000], [0, 2000, 0, 0]])),
    ],
  };
  assert.equal(isPanelRec(rec), true, 'панель без контейнера операций — панель');
  const found = findPanels([rec]);
  assert.equal(found.length, 1);
  assert.equal(found[0].cuts.length, 0, 'cuts пустой');
  assert.equal(found[0].contour.length, 4);
  assert.ok(near(found[0].pos.x, 10) && near(found[0].pos.y, 20) && near(found[0].pos.z, 0));

  // «Траектория без профиля»: паз с одним незамкнутым крупным blob'ом (габарит >= 100)
  // → traj, prof = [] (регрессия: пустой prof не должен ронять сравнение габаритов).
  const recPathOnly = {
    at: 0, idx: 0, name: 'Test2', type: 0, v: null, raw: null,
    kids: [
      kid('name', 6, 'Панель с путём'),
      { at: 0, idx: 0, name: 'Author', type: 0, v: null, raw: null, kids: [kid('Rx', 5, 1), kid('Ry', 5, 2), kid('Rz', 5, 0)] },
      kidBlob('Drawings', lineBlob([[0, 0, 100, 0], [100, 0, 100, 200], [100, 200, 0, 200], [0, 200, 0, 0]])),
      {
        at: 0, idx: 0, name: 'MaxY', type: 0, v: null, raw: null,
        kids: [{
          at: 0, idx: 0, name: 'Op', type: 0, v: null, raw: null,
          kids: [kid('name', 6, 'паз-путь'), kidBlob('F1', lineBlob([[0, 0, 500, 0]]))],
        }],
      },
    ],
  };
  assert.equal(isPanelRec(recPathOnly), true);
  const found2 = findPanels([recPathOnly]);
  assert.equal(found2.length, 1);
  assert.equal(found2[0].cuts.length, 1);
  assert.equal(found2[0].cuts[0].prof.length, 0, 'prof пустой (только траектория)');
  assert.equal(found2[0].cuts[0].traj.length, 1, 'traj = незамкнутый крупный blob');
  const roles2 = roleMap(recPathOnly);
  assert.equal(roles2.opTraj, 'F1', 'роль opTraj выставляется и без prof');
  assert.equal(roles2.opProf, undefined, 'opProf не выдумывается');

  // На реальном дереве findPanels не бросает и возвращает всех кандидатов,
  // среди которых есть записи без пазов (заготовки/копии журнала).
  assert.ok(candidates.length >= 4, `кандидатов: ${candidates.length}`);
  assert.ok(candidates.some((p) => p.cuts.length === 0), 'в выборке есть кандидаты без пазов');
});

test('поле pos распознаётся по Rx/Ry/Rz', () => {
  const ref = refPanels.find((r) => r.uid === '3985');
  assert.ok(ref, 'панель uid=3985 в эталоне XML');
  const p = panelOf(ref);
  assert.ok(p, 'кандидат найден');
  assert.ok(
    near(p.pos.x, ref.pos.x) && near(p.pos.y, ref.pos.y) && near(p.pos.z, ref.pos.z),
    `pos=${JSON.stringify(p.pos)} vs ${JSON.stringify(ref.pos)}`,
  );
  // роли полей панели 3985 (имена — per-file, роли — структурные)
  const roles = roleMap(panelRec(ref));
  assert.equal(roles.name, 'name');
  assert.equal(roles.pos, 'Rx/Ry/Rz');
  assert.equal(roles.contour, 'Drawings');
  assert.equal(roles.ops, 'MaxY');
  assert.equal(roles.opProf, 'Drawings');
  assert.equal(roles.opTraj, 'F1068184183');
});

// --- СПИСОК КРОМОК: запись кромки имеет ДВЕ строки (марка\rарт и знак) ---
// Замер по корпусу: 9618 записей кромок — у всех ровно 2 строковых поля.
// Ложный носитель (АР267, 23 панели) — «Drawings»: 1 строка + 3 числа.
test('edgeListKid: список кромок — только из записей с двумя строками', () => {
  const S = (name, v) => ({ name, type: 6, v });
  const N = (name, v) => ({ name, type: 5, v });
  const U = (name, v) => ({ name, type: 3, v });
  const B = (name, v) => ({ name, type: 2, v });
  const o = (name, kids) => ({ name, type: 0, kids });

  const butt = (name) => o(name, [
    S('mat', 'Кромка Egger 1х19 U767 ST9\rU767_ST9_1х19мм'),
    N('t', 1), N('w', 19), U('elem', 0),
    S('sign', 'U767_ST9_1х19мм'), N('over', 0), N('allow', 0), B('clip', true),
  ]);
  // ложный: Clip=".Ламинат." + три числа, строка одна
  const drawings = o('Drawings', [S('Clip', '.Ламинат.'), N('ArtPos', 0), U('Color', 1), U('Drawing', 2)]);

  assert.equal(edgeListKid(o('panel', [o('List', [drawings])])), null,
    'список из записей с одной строкой не считается кромками');

  const real = o('List', [butt('Hole'), butt('Made')]);
  assert.equal(edgeListKid(o('panel', [o('Drawings', [drawings]), real])), real,
    'ложный список стоит раньше настоящего — берётся настоящий');
});

// --- ВИДИМОСТЬ узла ---------------------------------------------------------
// Замерено по корпусу: атрибут visible есть у КАЖДОГО узла model.xml.
// Невидимые узлы бывают только среди limits — там признак видимости задан
// bool-полем записи; у прочих типов bool-поля — чужие динамические поля формы.

test('visible: limits — по bool-полю записи, прочие узлы — всегда 1', () => {
  const boolRec = (type) => ({ name: 'x', type: 0, v: null, kids: [{ name: 'Flag', type, v: type === 2 }] });

  assert.equal(visibleAttr(boolRec(1), 'limits'), '0', 'limits с bool-полем false → 0');
  assert.equal(visibleAttr(boolRec(2), 'limits'), '1', 'limits с bool-полем true → 1');
  assert.equal(visibleAttr({ name: 'x', type: 0, v: null, kids: [] }, 'limits'), '1',
    'limits без bool-поля → 1');
  assert.equal(visibleAttr(boolRec(1), 'panel'), '1', 'у панели bool-поля — чужие поля формы');
  assert.equal(visibleAttr(boolRec(1), 'fastener'), '1', 'у крепежа bool-поля — чужие поля формы');
});
