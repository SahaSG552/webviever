// tools/b3d.trajbody-bbox.test.mjs — габарит тела по траектории (trajbody,
// класс 2001/4006) в API модели (ownGeomBox → localBox → GMin/GMax).
//
// Правило выведено по эталону LMRF191D1 «Уплотнитель» (uid 3629):
//   профиль.x → нормаль траектории в плоскости XY,
//   профиль.y → высота Z.
// Габарит = sweepExtent(sweep(sampleChain(prof), sampleChain(traj)))
// (src/b3d/sweep.js). До fiksa ownGeomBox не знал про body.prof/body.traj
// и отдавал fallback «0;0;0..0;0;16».

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createModelApi } from '../src/scripts/api/model.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };
const P = (x, y, z) => ({ x, y, z });
const L = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });

// Профиль «Уплотнителя» (LMRF191D1, uid=3629) — 4.5×6.1, x ≤ 0.
const PROF_UP = [
  L(0, -6.1, 0, 0), L(0, 0, -1, 0), L(-1, 0, -1, -5.1), L(-1, -5.1, -3.346, -5.1),
  L(-3.346, -5.1, -2.5, -4), L(-2.5, -4, -3.5, -4), L(-3.5, -4, -4.5, -5.3),
  L(-4.5, -5.3, -4.5, -6.1), L(-4.5, -6.1, 0, -6.1),
];
// Траектория «Уплотнителя» — замкнутый прямоугольник 419×409.
const TRAJ_UP = [
  L(-37.717, -4.7, -37.717, 404.3), L(-37.717, 404.3, 381.283, 404.3),
  L(381.283, 404.3, 381.283, -4.7), L(381.283, -4.7, -37.717, -4.7),
];

const near = (a, b, eps = 0.002) => Math.abs(a - b) < eps;
const nearVec = (v, e, msg) => {
  assert.ok(near(v.x, e.x) && near(v.y, e.y) && near(v.z, e.z),
    `${msg}: получено ${JSON.stringify(v)}, ожидалось ${JSON.stringify(e)}`);
};

function apiOf(root) {
  const st = { root, file: 'E:/model.b3d', article: null, selected: [] };
  return createModelApi({}, () => st);
}

function byUid(api, uid) {
  const M = api.Model;
  const walk = (o) => {
    if (String(o.UID) === String(uid)) return o;
    const n = o.Count || 0;
    for (let i = 0; i < n; i++) {
      const hit = walk(o[i]);
      if (hit) return hit;
    }
    return null;
  };
  return walk(M);
}

test('trajbody: габарит — протяжка профиля по траектории (эталон LMRF191D1 uid 3629)', () => {
  const trajbody = {
    uid: 3629, type: 'trajbody', name: 'Уплотнитель',
    pos: P(53.217, 20.2, 19.1), quat: IDENT,
    body: {
      prof: { ccw: true, elems: PROF_UP },
      traj: { ccw: false, elems: TRAJ_UP },
      mat: 'INTEGRO Уплотнитель', matArt: 'КП 80 203 ПР',
    },
    children: [],
  };
  const root = { uid: 1, type: 'model', name: 'Model', pos: P(0, 0, 0), quat: IDENT, children: [trajbody] };
  const api = apiOf(root);
  const o = byUid(api, 3629);
  // Эталон LMRF191D1: gmin="-37.717;-4.7;-6.1" gmax="381.283;404.3;0"
  nearVec(o.GMin, P(-37.717, -4.7, -6.1), 'GMin trajbody');
  nearVec(o.GMax, P(381.283, 404.3, 0), 'GMax trajbody');
  nearVec(o.GSize, P(419, 409, 6.1), 'GSize trajbody');
});

test('trajbody: без геометрии (профиль/траектория пустые) — fallback не падает', () => {
  const trajbody = {
    uid: 9999, type: 'trajbody', name: 'Пустое тело',
    pos: P(0, 0, 0), quat: IDENT,
    body: { prof: { ccw: true, elems: [] }, traj: { ccw: true, elems: [] } },
    children: [],
  };
  const root = { uid: 1, type: 'model', name: 'Model', pos: P(0, 0, 0), quat: IDENT, children: [trajbody] };
  const api = apiOf(root);
  const o = byUid(api, 9999);
  // fallback: 0;0;0..0;0;16 (как и раньше, геометрии нет)
  nearVec(o.GMin, P(0, 0, 0), 'GMin пустого trajbody');
  nearVec(o.GMax, P(0, 0, 16), 'GMax пустого trajbody — fallback thickness');
});
